/**
 * Folder-private shared helpers for the project-scoped wikilink API routes
 * (Plan 19-03). The backlinks / resolve / rebuild routes import from here so the
 * project-mode + repo-access guard, the withFreshToken-wrapped getOrFetch
 * closures, the path-traversal guard, and the lib-error → HTTP-status mapper
 * live in exactly one place.
 *
 * `validateProjectAndRepo` is a port of the inbox `_shared.ts` helper (Plan
 * 17-03), keeping `default_branch` on the returned `repo` (the wikilink lib-gate
 * keys on `{owner, name, ref}` where `ref === default_branch`). Same auth /
 * v2-mode / repo-access-cache guarantees.
 *
 * `makeWikilinkClosures` returns the `{ fetchTree, fetchFile }` capability the
 * 19-02 `ensureIndexFresh`/`buildIndex` expect — each wraps the Phase 11
 * `getOrFetchTree`/`getOrFetchBlob` lib-gate inside `withFreshToken` (LM8 /
 * LM-LIBGATE). No bare Octokit is ever constructed in any wikilinks route.
 *
 * **LM8:** every GitHub read flows through `withFreshToken` here.
 * **LM-LIBGATE:** GitHub access is via `@/lib/github/cache` only.
 */

import { publicErrorDetail } from '@/lib/http-errors';
import { hasGitHubToken } from '@/lib/github-tokens';
import { NextResponse } from 'next/server';
import mongoose from 'mongoose';
import { connectDB } from '@/lib/db';
import Project, { type ProjectDocument } from '@/models/Project';
import { withFreshToken, checkRepoAccess } from '@/lib/github-app';
import { getCachedAccess, refreshAccess } from '@/lib/github/access-cache';
import { getOrFetchTree, getOrFetchBlob } from '@/lib/github/cache';
import { RateLimitError, ForbiddenError, NotFoundError } from '@/lib/github/client';
import type { AccountDocument } from '@/models/Account';
import { isDemoMode } from '@/lib/demo';
import { demoRepoAccess } from '@/lib/demo-github';
import { cacheToken, withTokenOrDemo } from '@/lib/github/demo-aware';
import { TEXT } from '@/lib/limits';

// ─────────────────────────────────────────────────────────────────────────────
// validateProjectAndRepo — port of inbox/_shared.ts (keeps default_branch)
// ─────────────────────────────────────────────────────────────────────────────

export type WikilinkRepo = { owner: string; name: string; default_branch: string };

type ValidateOk = {
  ok: true;
  project: ProjectDocument & { _id: mongoose.Types.ObjectId };
  repo: WikilinkRepo;
};
type ValidateErr = { ok: false; error: NextResponse };

/**
 * connectDB → project exists → v2 mode (exactly one linked repo) → user has
 * OAuth token → user has live repo access (short-TTL access-cache, refreshed
 * via `withFreshToken` on miss). Returns the resolved project + repo on
 * success, or a pre-built NextResponse on any guard failure.
 *
 * T-19-09 (EoP): the repo-access check enforces that a user without access to
 * the backing repo gets 403 before any index data is served.
 */
export async function validateProjectAndRepo(
  ctx: { params: Promise<Record<string, string>> },
  user: AccountDocument,
): Promise<ValidateOk | ValidateErr> {
  await connectDB();
  const { id } = await ctx.params;

  const project = mongoose.isObjectIdOrHexString(id) ? await Project.findById(id) : null;
  if (!project) {
    return {
      ok: false,
      error: NextResponse.json({ error: 'project_not_found' }, { status: 404 }),
    };
  }
  if (!project.github_repos || project.github_repos.length !== 1) {
    return {
      ok: false,
      error: NextResponse.json({ error: 'not_v2_mode' }, { status: 412 }),
    };
  }
  if (!isDemoMode() && !(await hasGitHubToken(user))) {
    return {
      ok: false,
      error: NextResponse.json({ error: 'no_github_token' }, { status: 401 }),
    };
  }

  const repo = project.github_repos[0] as WikilinkRepo;
  const account_id = user._id as mongoose.Types.ObjectId;

  // Repo-access check via short-TTL cache (mirrors inbox/_shared.ts).
  // #28: GitHub OAuth refresh failure surfaces as session_expired.
  const cachedAccess = isDemoMode()
    ? await demoRepoAccess(repo.owner, repo.name)
    : getCachedAccess(account_id, repo.owner, repo.name);
  if (cachedAccess !== null) {
    if (!cachedAccess.access) {
      return {
        ok: false,
        error: NextResponse.json({ error: 'no_repo_access' }, { status: 403 }),
      };
    }
  } else {
    try {
      const accessCheck = await withFreshToken(user, async (accessToken) => {
        return await checkRepoAccess(accessToken, repo.owner, repo.name);
      });
      refreshAccess(account_id, repo.owner, repo.name, accessCheck);
      if (!accessCheck.access) {
        return {
          ok: false,
          error: NextResponse.json({ error: 'no_repo_access' }, { status: 403 }),
        };
      }
    } catch (err) {
      const e = err as Error;
      if (e.message?.includes('GitHub OAuth refresh failed')) {
        return {
          ok: false,
          error: NextResponse.json({ error: 'session_expired' }, { status: 401 }),
        };
      }
      throw err;
    }
  }

  return { ok: true, project: project as ValidateOk['project'], repo };
}

// ─────────────────────────────────────────────────────────────────────────────
// makeWikilinkClosures — withFreshToken(getOrFetchTree/getOrFetchBlob) (LM8)
// ─────────────────────────────────────────────────────────────────────────────

export interface WikilinkClosures {
  /** Resolves the repo tree as `{ sha, entries }` (shape buildIndex expects). */
  fetchTree: () => Promise<{
    sha: string;
    entries: { path: string; sha: string; type: 'blob' | 'tree' }[];
  }>;
  /** Resolves a single blob's UTF-8 content by repo-relative path. */
  fetchFile: (path: string) => Promise<string>;
}

/**
 * Build the `{ fetchTree, fetchFile }` capability for `repo`, each wrapping the
 * Phase 11 lib-gate inside `withFreshToken` so an expired OAuth access token
 * auto-refreshes (LM8). The injected closures are the ONLY GitHub-fetch path the
 * wikilink libs ever touch — no Octokit is constructed (LM-LIBGATE).
 */
export function makeWikilinkClosures(
  user: AccountDocument,
  repo: WikilinkRepo,
): WikilinkClosures {
  const account_id = user._id as mongoose.Types.ObjectId;

  const fetchTree: WikilinkClosures['fetchTree'] = async () =>
    withTokenOrDemo(user, async (accessToken) => {
      const tree = await getOrFetchTree({
        encryptedToken: cacheToken(accessToken),
        account_id,
        owner: repo.owner,
        name: repo.name,
        ref: repo.default_branch,
      });
      return {
        sha: tree.sha,
        entries: tree.entries.map((e) => ({ path: e.path, sha: e.sha, type: e.type })),
      };
    });

  const fetchFile: WikilinkClosures['fetchFile'] = async (path: string) =>
    withTokenOrDemo(user, async (accessToken) => {
      const blob = await getOrFetchBlob({
        encryptedToken: cacheToken(accessToken),
        account_id,
        owner: repo.owner,
        name: repo.name,
        path,
        ref: repo.default_branch,
      });
      return blob.content;
    });

  return { fetchTree, fetchFile };
}

// ─────────────────────────────────────────────────────────────────────────────
// validatePathParam — path-traversal guard (T-19-08)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Reject `..` segments + leading `/` (clone of repo/file/route.ts 64-66). The
 * `?path=` / `?target=` query params are untrusted; the resolver is a pure map
 * lookup but we guard at the route entry anyway (defense-in-depth, T-19-08).
 */
export function validatePathParam(path: string): boolean {
  return !(path.includes('..') || path.startsWith('/'));
}

/**
 * A wikilink target as the resolver takes it (`[[target]]`): the same guard,
 * and at most TEXT.contextPath characters (an issue's context-file entry).
 */
export function validateTargetParam(target: string): boolean {
  return target.length <= TEXT.contextPath && validatePathParam(target);
}

// ─────────────────────────────────────────────────────────────────────────────
// mapWikilinkError — lib/GitHub-client error → HTTP NextResponse
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Map a GitHub-client error to a typed HTTP NextResponse. Mirrors inbox
 * `mapInboxError`: RateLimitError→429, ForbiddenError→403, NotFoundError→404,
 * session_expired→401, else 500.
 */
export function mapWikilinkError(err: unknown): NextResponse {
  if (err instanceof RateLimitError) {
    return NextResponse.json(
      { error: 'rate_limited', resets_at: err.resets_at ?? null },
      { status: 429 },
    );
  }
  if (err instanceof ForbiddenError) {
    return NextResponse.json({ error: 'no_repo_access' }, { status: 403 });
  }
  if (err instanceof NotFoundError) {
    return NextResponse.json({ error: 'not_found' }, { status: 404 });
  }
  const e = err as Error;
  if (e?.name === 'ForbiddenError') {
    return NextResponse.json({ error: 'no_repo_access' }, { status: 403 });
  }
  if (e?.name === 'NotFoundError') {
    return NextResponse.json({ error: 'not_found' }, { status: 404 });
  }
  if (e?.message?.includes('GitHub OAuth refresh failed')) {
    return NextResponse.json({ error: 'session_expired' }, { status: 401 });
  }
  return NextResponse.json(
    { error: 'wikilink_failed', detail: publicErrorDetail(err, '/api/projects/[id]/wikilinks/_shared') },
    { status: 500 },
  );
}
