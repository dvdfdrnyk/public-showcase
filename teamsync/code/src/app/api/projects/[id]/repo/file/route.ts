/**
 * GET /api/projects/[id]/repo/file?path=<repo-relative-path> — v2 read-path
 * single-file fetch.
 *
 * Thin orchestrator over `@/lib/github/cache`. Validates inputs (path-traversal
 * guard, extension allowlist, project mode), calls `getOrFetchBlob`, and
 * shapes the response.
 *
 * Returns:
 *   - `content`: UTF-8 decoded file body (gzip already inflated by the cache layer).
 *   - `sha`: git sha of the file at the cached/fetched ref.
 *   - `size`: byte length of the returned content.
 *   - `fetched_at`: timestamp of the underlying GitHub fetch.
 *   - `truncated`: true when the file exceeded the 1MB cap (D-04).
 *   - `source`: cache source enum (drives staleness telemetry).
 *   - `rate_limit`: rate-limit state when served stale, null otherwise.
 *
 * Error paths:
 *   - 400 — `missing_path` (no `?path=` query param) or `invalid_path`
 *           (contains `..` or starts with `/`; path-traversal defense per D-04).
 *   - 401 — JWT failure (withAuth) OR user has no github_oauth_token_enc OR
 *           `session_expired` (refresh-also-failed; #28 follow-up).
 *   - 403 — ForbiddenError from GitHub (lost repo access; D-18).
 *   - 404 — project not found OR file not found in the repo.
 *   - 412 — `github_repos.length !== 1` (not a v2-mode project; D-05 + D-06).
 *   - 415 — file extension not in the v2.0 render allowlist (D-04 + RESEARCH Q14).
 *
 * #28 follow-up (audit todo 2026-05-23-v21-audit-github-routes-withfreshtoken-coverage):
 * the `getOrFetchBlob` call below is wrapped in `withFreshToken` (Phase 10
 * D-NEW-3) so an expired GitHub OAuth access token auto-refreshes via the
 * stored refresh token instead of bubbling 401 → 500 → file-pane crash.
 * Symmetric with the /structure fix (bb7dc94) and /refresh wrap.
 *
 * Decisions covered: D-01, D-04, D-18.
 */

import { hasGitHubToken } from '@/lib/github-tokens';
import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import Project from '@/models/Project';
import { getOrFetchBlob } from '@/lib/github/cache';
import { requireRepoAccess } from '@/lib/github/repo-access-guard';
import { isAllowedFile } from '@/lib/github/profile-schemas';
import { isSafeRepoPath } from '@/lib/github/repo-name';
import type { AccountDocument } from '@/models/Account';
import mongoose from 'mongoose';
import { isDemoMode } from '@/lib/demo';
import { cacheToken, withTokenOrDemo } from '@/lib/github/demo-aware';

export const GET = withAuth(async (req, ctx, user) => {
  await connectDB();
  const { id } = await ctx.params;
  // A malformed id would throw a CastError in findById: it names no project.
  if (!mongoose.isObjectIdOrHexString(id)) {
    return NextResponse.json({ error: 'not_found' }, { status: 404 });
  }

  // Parse + validate the path query param BEFORE any DB lookup — fail fast on
  // malformed input rather than wasting a Mongoose round trip.
  const url = new URL(req.url);
  const path = url.searchParams.get('path');
  if (!path) {
    return NextResponse.json({ error: 'missing_path' }, { status: 400 });
  }

  // Path-traversal guard (D-04 defense-in-depth). GitHub's Contents API would
  // reject these too, but failing here saves a request budget and prevents
  // any malformed path from reaching the lib-gate. Block both relative
  // traversal (`..`) and absolute paths (leading `/`).
  // isSafeRepoPath adds the length cap (TEXT.repoPath) and refuses backslashes
  // and control characters (lib/github/repo-name.ts).
  if (path.includes('..') || path.startsWith('/') || !isSafeRepoPath(path)) {
    return NextResponse.json({ error: 'invalid_path' }, { status: 400 });
  }

  // Extension allowlist (D-04 + RESEARCH Q14). The same allowlist is used by
  // `buildSectionsFromProfile` to filter section file lists — keeping the
  // gate consistent on both read paths.
  if (!isAllowedFile(path)) {
    return NextResponse.json(
      { error: 'unsupported_file_type' },
      { status: 415 },
    );
  }

  const project = await Project.findById(id).lean();
  if (!project) {
    return NextResponse.json({ error: 'not_found' }, { status: 404 });
  }
  if (!project.github_repos || project.github_repos.length !== 1) {
    return NextResponse.json({ error: 'not_v2_mode' }, { status: 412 });
  }
  if (!isDemoMode() && !(await hasGitHubToken(user))) {
    return NextResponse.json({ error: 'no_github_token' }, { status: 401 });
  }

  const { owner, name, default_branch } = project.github_repos[0];
  const account_id = user._id as mongoose.Types.ObjectId;

  // The blob cache is shared per repository, so a hit would skip GitHub
  // entirely: check this caller's own access first, as /structure does.
  const access = await requireRepoAccess(user, owner, name);
  if (!access.ok) return access.response;

  try {
    // #28 follow-up: wrap the GitHub call in withFreshToken so an expired OAuth
    // access token auto-refreshes via the stored refresh token (D-NEW-3). The
    // closure re-encrypts the fresh access token before passing into the cache
    // layer. Refresh failure surfaces as session_expired 401 below.
    const blob = await withTokenOrDemo(user as AccountDocument, async (accessToken) => {
      return await getOrFetchBlob({
        encryptedToken: cacheToken(accessToken),
        account_id,
        owner,
        name,
        path,
        ref: default_branch,
      });
    });
    return NextResponse.json({
      content: blob.content,
      sha: blob.sha,
      size: Buffer.byteLength(blob.content, 'utf-8'),
      fetched_at: blob.fetched_at,
      truncated: blob.truncated,
      source: blob.source,
      rate_limit: blob.rate_limit,
    });
  } catch (err) {
    const e = err as Error;
    if (e.name === 'NotFoundError') {
      return NextResponse.json({ error: 'file_not_found' }, { status: 404 });
    }
    if (e.name === 'ForbiddenError') {
      return NextResponse.json({ error: 'no_repo_access' }, { status: 403 });
    }
    if (e.message?.includes('GitHub OAuth refresh failed')) {
      return NextResponse.json({ error: 'session_expired' }, { status: 401 });
    }
    throw err;
  }
});
