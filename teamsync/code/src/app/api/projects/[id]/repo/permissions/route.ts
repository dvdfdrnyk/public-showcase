/**
 * GET /api/projects/[id]/repo/permissions?branch=<branch>&path=<path> — v2
 * write-path permissions probe.
 *
 * Drives the editor-mode gating UX (D-15) — the client uses the response to:
 *   - Disable the in-app editor when `canPush === false` (the user is a
 *     repo viewer, not a contributor).
 *   - Show the "open in GitHub web editor" affordance via `requiredPrUrl`
 *     when `branchProtected === true` (D-15 + RESEARCH Q7).
 *
 * Two GitHub API calls per cache miss:
 *   1. `GET /repos/{owner}/{repo}/collaborators/{username}/permission` →
 *      permission level. `canPush = ['admin', 'write', 'maintain'].includes(p)`.
 *   2. (only when canPush) `GET /repos/{owner}/{repo}/branches/{branch}/protection`
 *      → 200 = protected, 404 = unprotected. Any other error → treat as
 *      protected (fail-safe per RESEARCH Q7).
 *
 * `requiredPrUrl` (when protected) is the GitHub web-editor URL pattern
 * `https://github.com/{owner}/{repo}/edit/{branch}/{path}` — NOT the compare
 * URL. The web editor lets a viewer queue a PR with a fork/branch behind the
 * scenes (RESEARCH Q7).
 *
 * **In-process cache (RESEARCH Q18):** module-level Map keyed by
 * `{projectId}:{branch}`. 5-minute TTL; restart-on-deploy invalidation.
 * App Runner currently min=max=1 (Phase 13), so the per-process boundary is
 * moot. If we ever scale horizontally, swap for a Mongo TTL collection or
 * accept per-instance cache duplication.
 *
 * Returns: `{ canPush, branchProtected, requiredPrUrl? }`.
 *
 * Error paths mirror /repo/file/write: 401 (auth / no_github_token /
 * session_expired), 403 (no_repo_access), 404 (project_not_found),
 * 412 (not_v2_mode), 502 (permissions_check_failed for upstream GitHub error).
 *
 * Decisions covered: D-15, D-18, RESEARCH Q7, Q18.
 */

import { publicErrorDetail } from '@/lib/http-errors';
import { hasGitHubToken } from '@/lib/github-tokens';
import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import Project from '@/models/Project';
import { makeGitHubClient } from '@/lib/github/client';
import { withFreshToken, checkRepoAccess } from '@/lib/github-app';
import { encryptToken } from '@/lib/encryption';
import { getCachedAccess, refreshAccess } from '@/lib/github/access-cache';
import type { AccountDocument } from '@/models/Account';
import mongoose from 'mongoose';
import {
  PERMISSIONS_CACHE,
  CACHE_TTL_MS,
  cacheKey,
  sweepExpiredPermissions,
  type PermissionsResponse,
} from './_cache';
import { isDemoMode } from '@/lib/demo';
import { isSafeRepoPath } from '@/lib/github/repo-name';

// ─────────────────────────────────────────────────────────────────────────────
// Handler
// ─────────────────────────────────────────────────────────────────────────────

const BRANCH_NAME = /^(?!-)[A-Za-z0-9._/-]{1,255}$/;

export const GET = withAuth(async (req, ctx, user) => {
  await connectDB();
  const { id } = await ctx.params;
  // A malformed id would throw a CastError in findById: it names no project.
  if (!mongoose.isObjectIdOrHexString(id)) {
    return NextResponse.json({ error: 'project_not_found' }, { status: 404 });
  }

  const project = await Project.findById(id).lean();
  if (!project) {
    return NextResponse.json({ error: 'project_not_found' }, { status: 404 });
  }
  if (!project.github_repos || project.github_repos.length !== 1) {
    return NextResponse.json({ error: 'not_v2_mode' }, { status: 412 });
  }
  // The demo copy's repos are read-only snapshots.
  if (isDemoMode()) return NextResponse.json({ canPush: false, branchProtected: false });
  if (!(await hasGitHubToken(user))) {
    return NextResponse.json({ error: 'no_github_token' }, { status: 401 });
  }

  const repo = project.github_repos[0];
  const account_id = user._id as mongoose.Types.ObjectId;

  // Query params: branch (default to repo default), path (used to build the
  // requiredPrUrl deep-link when protected).
  const url = new URL(req.url);
  const branch = url.searchParams.get('branch') ?? repo.default_branch;
  const path = url.searchParams.get('path') ?? '';
  // A plain git ref name (it keys the cache and goes into a GitHub API path
  // and the web-editor link), and a bounded file path.
  if (typeof branch !== 'string' || !BRANCH_NAME.test(branch) || branch.includes('..')) {
    return NextResponse.json({ error: 'invalid_branch' }, { status: 400 });
  }
  // A repo path (lib/github/repo-name.ts): relative, no dot segments,
  // backslashes or control characters, at most TEXT.repoPath characters.
  if (!isSafeRepoPath(path)) {
    return NextResponse.json({ error: 'invalid_path' }, { status: 400 });
  }

  // Repo-access check (same shape as /repo/structure, /repo/file/write).
  const cachedAccess = getCachedAccess(account_id, repo.owner, repo.name);
  if (cachedAccess !== null) {
    if (!cachedAccess.access) {
      return NextResponse.json({ error: 'no_repo_access' }, { status: 403 });
    }
  } else {
    try {
      const accessCheck = await withFreshToken(user as AccountDocument, async (accessToken) => {
        return await checkRepoAccess(accessToken, repo.owner, repo.name);
      });
      refreshAccess(account_id, repo.owner, repo.name, accessCheck);
      if (!accessCheck.access) {
        return NextResponse.json({ error: 'no_repo_access' }, { status: 403 });
      }
    } catch (err) {
      const e = err as Error;
      if (e.message?.includes('GitHub OAuth refresh failed')) {
        return NextResponse.json({ error: 'session_expired' }, { status: 401 });
      }
      throw err;
    }
  }

  // Cache hit short-circuit. We rebuild the requiredPrUrl with the current
  // `path` query so the deep-link points at the file the user is trying to
  // edit, even though the {canPush, branchProtected} part of the response is
  // path-agnostic. Cache key intentionally excludes `path` — branch
  // protection state is per-branch, not per-file.
  const key = cacheKey(String(account_id), String(project._id), branch);
  const cached = PERMISSIONS_CACHE.get(key);
  if (cached && cached.expires_at > Date.now()) {
    const response: PermissionsResponse = { ...cached.response };
    if (response.branchProtected) {
      response.requiredPrUrl = buildWebEditorUrl(repo.owner, repo.name, branch, path);
    }
    return NextResponse.json(response);
  }

  // Cache miss — fetch from GitHub. Wrap in withFreshToken so an expired
  // access token transparently refreshes.
  try {
    const result = await withFreshToken(user as AccountDocument, async (accessToken) => {
      const octokit = makeGitHubClient(encryptToken(accessToken));

      // (1) Collaborator permission level. username comes from
      // account.github_login (the OAuth-canonical handle, D-NEW-5).
      const permRes = await octokit.rest.repos.getCollaboratorPermissionLevel({
        owner: repo.owner,
        repo: repo.name,
        username: user.github_login,
      });
      const permission = (permRes.data as { permission?: string }).permission ?? 'none';
      // GitHub's permission ladder for write access. 'maintain' is not strictly
      // documented for OSS repos but appears for org-owned repos — treat it as
      // a push-capable role for robustness.
      const canPush = permission === 'admin' || permission === 'write' || permission === 'maintain';

      // (2) Branch protection state — only meaningful when canPush is true.
      // For canPush:false users, the protected/unprotected distinction is
      // moot (they can't push regardless) — return false to keep the
      // response surface minimal.
      let branchProtected = false;
      if (canPush) {
        try {
          await octokit.rest.repos.getBranchProtection({
            owner: repo.owner,
            repo: repo.name,
            branch,
          });
          // 200 → branch is protected.
          branchProtected = true;
        } catch (err) {
          const e = err as { status?: number };
          if (e?.status === 404) {
            branchProtected = false;
          } else {
            // Any other error (network blip, secondary rate limit, etc.) →
            // fail safe by assuming protection so we don't grant push-edit
            // UI to a possibly-protected branch (RESEARCH Q7).
            branchProtected = true;
          }
        }
      }

      const response: PermissionsResponse = { canPush, branchProtected };
      if (branchProtected) {
        response.requiredPrUrl = buildWebEditorUrl(repo.owner, repo.name, branch, path);
      }
      return response;
    });

    sweepExpiredPermissions();
    PERMISSIONS_CACHE.set(key, {
      response: { canPush: result.canPush, branchProtected: result.branchProtected },
      expires_at: Date.now() + CACHE_TTL_MS,
    });
    return NextResponse.json(result);
  } catch (err) {
    const e = err as Error;
    if (e.message?.includes('GitHub OAuth refresh failed')) {
      return NextResponse.json({ error: 'session_expired' }, { status: 401 });
    }
    return NextResponse.json(
      { error: 'permissions_check_failed', detail: publicErrorDetail(err, '/api/projects/[id]/repo/permissions') },
      { status: 502 },
    );
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// Web-editor URL builder (RESEARCH Q7)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Constructs the GitHub web-editor URL pattern that lets a non-pusher view
 * & propose changes via the in-browser editor (which forks behind the scenes).
 * NOT the compare URL — RESEARCH Q7 specifically chose `/edit/{branch}/{path}`
 * because it lands the user inside the editor with the file open and the PR
 * flow primed by the GitHub UI itself.
 */
function buildWebEditorUrl(owner: string, name: string, branch: string, path: string): string {
  const encodedPath = path
    .split('/')
    .map(encodeURIComponent)
    .join('/');
  return `https://github.com/${owner}/${name}/edit/${branch}/${encodedPath}`;
}
