/**
 * POST /api/projects/[id]/repo/refresh[?force=true] — v2 read-path cache
 * refresh trigger.
 *
 * Two modes (D-13 + D-16):
 *   - Background refresh (`force=false`, the default): re-fetches the tree
 *     via `cache.getOrFetchTree` using the stored ETag for conditional
 *     fetching. GitHub returns 304 when content is unchanged (free of rate
 *     limit budget per READ-05). Driven by `useRepoRefresh` hook (Plan 11-04).
 *   - Manual refresh (`force=true`): calls `cache.purgeCache` to delete all
 *     cached rows for `{owner, name, default_branch}` THEN calls
 *     `getOrFetchTree` with `force_bypass=true` so we always hit GitHub.
 *     Driven by the section-header refresh button (Plan 11-04).
 *
 * Returns:
 *   - `updated`: true iff a prior cache row existed AND its sha differs from
 *     the freshly-fetched sha. First-time fetches (no prior row) return
 *     `updated: false` — the client just got the initial data; nothing to
 *     "update" yet (drives the BroadcastChannel signal in Plan 11-04).
 *   - `new_sha`: the fetched tree sha.
 *   - `fetched_at`: timestamp of the underlying GitHub fetch.
 *   - `source`: cache source enum.
 *   - `rate_limit`: rate-limit state when served stale, null otherwise.
 *
 * Error paths mirror /repo/structure: 401 (no token | session_expired),
 * 403 (no repo access), 404 (project / repo not found), 412 (not v2 mode).
 *
 * #28 follow-up (audit todo 2026-05-23-v21-audit-github-routes-withfreshtoken-coverage):
 * the `getOrFetchTree` call below is wrapped in `withFreshToken` (Phase 10
 * D-NEW-3) so an expired GitHub OAuth access token auto-refreshes via the
 * stored refresh token instead of bubbling 401 → 500 → Refresh-button error.
 * Refresh-also-failed surfaces as `{ error: 'session_expired' }` 401 so the
 * client can redirect to /login. Symmetric with the /structure fix (bb7dc94).
 *
 * Decisions covered: D-13, D-16, READ-03, READ-05.
 */

import { hasGitHubToken } from '@/lib/github-tokens';
import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import Project from '@/models/Project';
import { getOrFetchTree, getOrFetchBlob, purgeCache } from '@/lib/github/cache';
import { ensureIndexFresh } from '@/lib/wikilink/index-cache';
import { withFreshToken } from '@/lib/github-app';
import { requireRepoAccess } from '@/lib/github/repo-access-guard';
import { encryptToken } from '@/lib/encryption';
import type { AccountDocument } from '@/models/Account';
import mongoose from 'mongoose';
import { isDemoMode } from '@/lib/demo';
import { demoTree } from '@/lib/demo-github';
import { rateLimitResponse } from '@/lib/rate-limit';

export const POST = withAuth(async (req, ctx, user) => {
  await connectDB();
  const { id } = await ctx.params;
  // A malformed id would throw a CastError in findById: it names no project.
  if (!mongoose.isObjectIdOrHexString(id)) {
    return NextResponse.json({ error: 'not_found' }, { status: 404 });
  }
  const url = new URL(req.url);
  const force = url.searchParams.get('force') === 'true';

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

  // The caches are shared per repository: only a caller who can read the repo
  // may purge them or be served from them.
  const access = await requireRepoAccess(user, owner, name);
  // The demo copy's repos are fixed snapshots: there is never anything new.
  if (isDemoMode() && access.ok) {
    const tree = await demoTree(owner, name);
    return NextResponse.json({ updated: false, new_sha: tree.sha, fetched_at: tree.fetched_at, source: 'cache_hit', rate_limit: null });
  }
  if (!access.ok) return access.response;

  // A forced refresh purges the shared cache and refetches from GitHub: it is
  // counted per account. A background refresh (a conditional fetch) is not.
  if (force) {
    const limited = await rateLimitResponse('repoForceRefresh', user._id);
    if (limited) return limited;
  }

  // Capture prior sha BEFORE the fetch so we can detect whether the refresh
  // produced new content. We peek the RepoCache row directly (read-only, no
  // network) rather than calling getOrFetchTree first — that would always
  // succeed with `cache_hit` if the row is within TTL, masking the prior
  // state we need for the `updated` flag.
  let priorSha: string | null = null;
  try {
    const RepoCache = (await import('@/models/RepoCache')).default;
    const priorRow = await RepoCache.findOne({
      repo_owner: owner,
      repo_name: name,
      path: '',
      ref: default_branch,
    }).lean();
    priorSha = priorRow?.sha ?? null;
  } catch {
    // Peek failure is non-fatal — we just lose the ability to set updated:true
    // for this round-trip. The refresh itself can still proceed.
  }

  // D-16: manual refresh purges the cache so the next read always fetches.
  // Background refresh keeps the cache and uses the stored ETag for a 304
  // conditional fetch.
  if (force) {
    await purgeCache(owner, name, default_branch);
  }

  try {
    // #28 follow-up: wrap the GitHub call in withFreshToken so an expired OAuth
    // access token auto-refreshes via the stored refresh token (D-NEW-3). The
    // closure re-encrypts the fresh access token before passing into the cache
    // layer (cosmetic encrypt/decrypt round-trip; v2.1 cleanup tracked in the
    // audit todo). Refresh failure surfaces as session_expired 401 below.
    const tree = await withFreshToken(user as AccountDocument, async (accessToken) => {
      return await getOrFetchTree({
        encryptedToken: encryptToken(accessToken),
        account_id,
        owner,
        name,
        ref: default_branch,
        force_bypass: force,
      });
    });

    // `updated` is true iff a prior row existed (priorSha !== null) AND its
    // sha differs from the freshly-fetched sha. First-time fetches (no prior
    // row) return updated=false — the client just got the initial data;
    // there is nothing to "update" yet.
    const updated = priorSha !== null && priorSha !== tree.sha;

    // Phase 19 (WIKI-05): best-effort wikilink-index self-refresh on manual
    // refresh. BEST-EFFORT (RESEARCH Pitfall 6 / T-19-06) — wrapped in try/catch
    // so an index failure can NEVER alter or break the refresh response. Purely
    // additive: the returned shape below is unchanged. fetchTree resolves the
    // already-fetched `tree`; fetchFile wraps getOrFetchBlob in withFreshToken.
    try {
      await ensureIndexFresh({
        owner,
        name,
        ref: default_branch,
        currentSha: tree.sha,
        fetchTree: () => Promise.resolve({ sha: tree.sha, entries: tree.entries }),
        fetchFile: async (path) => {
          const blob = await withFreshToken(user as AccountDocument, async (accessToken) => {
            return await getOrFetchBlob({
              encryptedToken: encryptToken(accessToken),
              account_id,
              owner,
              name,
              path,
              ref: default_branch,
            });
          });
          return blob.content;
        },
      });
    } catch (e) {
      console.error('[19] wikilink index refresh failed (non-fatal)', e);
    }

    return NextResponse.json({
      updated,
      new_sha: tree.sha,
      fetched_at: tree.fetched_at,
      source: tree.source,
      rate_limit: tree.rate_limit,
    });
  } catch (err) {
    const e = err as Error;
    if (e.name === 'ForbiddenError') {
      return NextResponse.json({ error: 'no_repo_access' }, { status: 403 });
    }
    if (e.name === 'NotFoundError') {
      return NextResponse.json({ error: 'repo_not_found' }, { status: 404 });
    }
    if (e.message?.includes('GitHub OAuth refresh failed')) {
      return NextResponse.json({ error: 'session_expired' }, { status: 401 });
    }
    throw err;
  }
});
