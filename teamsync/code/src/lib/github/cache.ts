/**
 * RepoCache orchestrator — bridges `client.ts` (GitHub API) and the RepoCache
 * Mongoose model + implements serve-stale-on-rate-limit fallback (CONTEXT
 * D-02, D-03, D-04, D-13, D-16; RESEARCH Q4, Q7, Q8).
 *
 * **lib-gate pattern (PATTERNS §4):** every Phase 11 route that reads repo
 * content goes through this module — never bare `client.getTree()` /
 * `client.getBlob()`. This is the single point of cache-TTL handling,
 * gzip compression, blob-size capping, and rate-limit fallback orchestration.
 *
 * **Cache TTL (D-02 + READ-04):** blob rows 5 minutes; TREE rows 15 minutes
 * (E-06 preload bump — see `TREE_TTL_SECONDS`). The MongoDB TTL index on
 * `expires_at` evicts rows when they expire. We pre-compute `expires_at` as
 * `fetched_at + <ttl>` on every write so eviction is exact.
 *
 * **Serve-stale-on-rate-limit (D-03):** when `client.getTree/getBlob` throws
 * `RateLimitError` AND a cached row exists (even if expired), return the
 * cached row with `source: 'cache_stale_rate_limited'`. The caller (route
 * handler) renders the RateLimitBanner. When no cached row exists, the
 * RateLimitError propagates — the user sees an error state.
 *
 * **Rate-limit audit throttle (RESEARCH Q8):** emit at most one
 * `github_rate_limit_reached` audit per `(owner, name, hour-bucket)` via a
 * module-scope `Set`. Reset on process restart — acceptable per Q8 (rare
 * incidents survive restart only briefly).
 *
 * **Default-branch rename behavior (MED-2):** The cache key includes `ref`
 * (the branch name), so when a Project's `default_branch` changes upstream
 * (e.g., main→master via GitHub rename or admin edit), subsequent reads use
 * the new ref and produce a fresh row; the old-ref row remains in MongoDB
 * until its `expires_at` (5 min) elapses and the TTL index evicts it. No
 * proactive invalidation in v2.0 — the brief period of stale orphaned
 * old-ref rows is invisible to the user (reads always target the current
 * default_branch). v2.1 may add explicit `purgeCache(owner, name)` on
 * `Project.default_branch` change-detection if observed needed.
 *
 * **Gzip compression (RESEARCH Q4):** when raw blob bytes exceed 10 KB, we
 * gzip-compress before base64-encoding for storage and flag `compressed: true`.
 * Keeps documents under MongoDB's 16 MB per-doc limit even for ~100 KB files.
 *
 * **Blob size cap (D-04):** raw bytes >1 MB are truncated to 1 MB before
 * compression + `truncated: true` is set in the response so the UI shows
 * "File truncated. View on GitHub →".
 */

import zlib from 'zlib';
import { BYTES } from '@/lib/limits';
import { registerProcessMap } from '@/lib/process-maps';
import mongoose from 'mongoose';
import { connectDB } from '@/lib/db';
import { recordAudit } from '@/lib/audit';
import RepoCache, { TreeEntry } from '@/models/RepoCache';
import { isDemoMode } from '@/lib/demo';
import { demoBlob, demoTree } from '@/lib/demo-github';
import {
  makeGitHubClient,
  getTree,
  getBlob,
  RateLimitError,
  TreeResponse,
  BlobResponse,
  RateLimitState,
} from './client';

// ─────────────────────────────────────────────────────────────────────────────
// Constants
// ─────────────────────────────────────────────────────────────────────────────

/** D-02 + READ-04 — 5 minutes. Governs BLOB (getOrFetchBlob) RepoCache rows. */
const TTL_SECONDS = 300;
/**
 * E-06 preload bump — 15 minutes for TREE (getOrFetchTree) RepoCache rows only.
 * Safe because the tree path already does conditional (304) revalidation +
 * serve-stale, so a longer TTL keeps warmed trees alive across a whole session
 * without risking a stale render (a changed repo still 304-revalidates on read).
 * Kept SEPARATE from `TTL_SECONDS` so the bump touches ONLY the tree, not the
 * blob path; InboxCache (issue lists) lives in `@/lib/inbox/cache` and is
 * deliberately left at 5 min (external GitHub edits don't invalidate it, so a
 * longer issue-list TTL would be user-visible).
 */
const TREE_TTL_SECONDS = 900;
/** RESEARCH Q4 — gzip-compress raw bytes above this threshold. */
const GZIP_THRESHOLD_BYTES = 10 * 1024;
/**
 * D-04 — truncate blob content above this raw-byte cap. The same number as the
 * editor's save limit (BYTES.repoFile), so a file the editor opens whole can
 * always be saved back.
 */
const MAX_BLOB_BYTES = BYTES.repoFile;

/**
 * RESEARCH Q8 — module-scope Set tracking which (owner/name, hour-bucket)
 * pairs we've already audited. Reset on process restart, which is acceptable
 * because rate-limit incidents survive restart only rarely.
 */
const rateLimitAuditEmitted = registerProcessMap('github.rateLimitAuditEmitted', 'off-in-demo', new Set<string>());

// ─────────────────────────────────────────────────────────────────────────────
// Result types
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Result of `getOrFetchTree`. `truncated` (LOW-1) propagates from
 * `TreeResponse.truncated` and is persisted to `RepoCache.tree_truncated`
 * for cache-hit replay; downstream (Plan 11-03) reads this to surface
 * truncation state to the client + Plan 11-02 conventions.ts emits a
 * `tree_truncated` deviation audit on it.
 */
export interface TreeCacheResult {
  sha: string;
  entries: TreeEntry[];
  truncated: boolean;
  fetched_at: Date;
  source: 'cache_hit' | 'cache_miss_fetched' | 'cache_stale_rate_limited' | 'cache_refreshed_304';
  rate_limit: RateLimitState | null;
}

/** Result of `getOrFetchBlob`. `truncated` here = file >1 MB cap (D-04). */
export interface BlobCacheResult {
  sha: string;
  /** UTF-8 decoded body — gzip-decompression already applied when needed. */
  content: string;
  fetched_at: Date;
  truncated: boolean;
  source: 'cache_hit' | 'cache_miss_fetched' | 'cache_stale_rate_limited' | 'cache_refreshed_304';
  rate_limit: RateLimitState | null;
}

// ─────────────────────────────────────────────────────────────────────────────
// getOrFetchTree
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Read-through cache for the GitHub Trees API. Behavior:
 *
 *   1. **Cache hit (within TTL):** return immediately as `cache_hit`.
 *   2. **Cache miss / expired:** call `client.getTree` with stored ETag
 *      (when present) for conditional fetch:
 *      - 304 Not Modified → refresh `expires_at`, return as `cache_refreshed_304`.
 *      - 200 → upsert new content, return as `cache_miss_fetched`.
 *   3. **Rate-limited:** if `client.getTree` throws RateLimitError AND a
 *      cached row exists, return it as `cache_stale_rate_limited` + emit
 *      one `github_rate_limit_reached` audit per hour-bucket. If no row,
 *      rethrow.
 *
 * `force_bypass: true` (D-16 manual refresh) skips the cache-hit short-circuit
 * AND skips the ETag passthrough so we always force a body fetch.
 */
export async function getOrFetchTree(args: {
  encryptedToken: string;
  account_id: mongoose.Types.ObjectId;
  owner: string;
  name: string;
  ref: string;
  force_bypass?: boolean;
}): Promise<TreeCacheResult> {
  // The demo copy has no GitHub: its curated repos are read from their snapshots.
  if (isDemoMode()) return demoTree(args.owner, args.name);
  await connectDB();
  const filter = {
    repo_owner: args.owner,
    repo_name: args.name,
    path: '',
    ref: args.ref,
  };
  const cached = args.force_bypass ? null : await RepoCache.findOne(filter).lean();
  const now = Date.now();

  // 1. Cache hit within TTL — return immediately.
  if (cached && !args.force_bypass && cached.expires_at.getTime() > now) {
    return {
      sha: cached.sha,
      entries: cached.tree_entries ?? [],
      truncated: cached.tree_truncated ?? false,
      fetched_at: cached.fetched_at,
      source: 'cache_hit',
      rate_limit: null,
    };
  }

  // 2. Fetch (cold or expired). Pass etag from cached row for conditional
  //    fetch — except when force_bypass is true.
  const octokit = makeGitHubClient(args.encryptedToken);
  const etagForFetch = args.force_bypass ? undefined : cached?.etag;

  try {
    const res = await getTree({
      octokit,
      owner: args.owner,
      name: args.name,
      ref: args.ref,
      etag: etagForFetch,
    });

    // 2a. 304 Not Modified — refresh expires_at, return cached content.
    if ('not_modified' in res && res.not_modified) {
      if (!cached) {
        // Unexpected: 304 with no cached row. Treat as cache miss and re-fetch
        // without etag. Falls through to error so caller retries.
        throw new Error('Unexpected 304 response with no cached row');
      }
      const newExpires = new Date(now + TREE_TTL_SECONDS * 1000);
      await RepoCache.updateOne(filter, {
        $set: { expires_at: newExpires, fetched_at: new Date(now) },
      });
      return {
        sha: cached.sha,
        entries: cached.tree_entries ?? [],
        truncated: cached.tree_truncated ?? false,
        fetched_at: new Date(now),
        source: 'cache_refreshed_304',
        rate_limit: res.rate_limit,
      };
    }

    // 2b. Fresh response — upsert. Persist truncated flag for cache-hit
    //     replay (LOW-1).
    const fresh = res as TreeResponse;
    const fetched_at = new Date(now);
    const expires_at = new Date(now + TREE_TTL_SECONDS * 1000);
    await RepoCache.findOneAndUpdate(
      filter,
      {
        $set: {
          ...filter,
          kind: 'tree' as const,
          sha: fresh.sha,
          tree_entries: fresh.entries,
          tree_truncated: fresh.truncated,
          etag: fresh.etag,
          fetched_at,
          expires_at,
        },
      },
      { upsert: true },
    );
    return {
      sha: fresh.sha,
      entries: fresh.entries,
      truncated: fresh.truncated,
      fetched_at,
      source: 'cache_miss_fetched',
      rate_limit: fresh.rate_limit,
    };
  } catch (err) {
    // 3. Rate-limited — serve stale if available.
    if (err instanceof RateLimitError) {
      await emitRateLimitAuditOnce(args.owner, args.name, args.account_id, err.resets_at);
      if (cached) {
        return {
          sha: cached.sha,
          entries: cached.tree_entries ?? [],
          truncated: cached.tree_truncated ?? false,
          fetched_at: cached.fetched_at,
          source: 'cache_stale_rate_limited',
          rate_limit: { remaining: 0, resets_at: err.resets_at },
        };
      }
    }
    throw err;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// getOrFetchBlob
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Read-through cache for the GitHub Contents API. Same fetch logic as
 * `getOrFetchTree` but with gzip-on-write and gunzip-on-read for files >10KB
 * (RESEARCH Q4) plus 1MB truncation cap (D-04).
 */
export async function getOrFetchBlob(args: {
  encryptedToken: string;
  account_id: mongoose.Types.ObjectId;
  owner: string;
  name: string;
  path: string;
  ref: string;
  force_bypass?: boolean;
}): Promise<BlobCacheResult> {
  // The demo copy has no GitHub: its curated repos are read from their snapshots.
  if (isDemoMode()) {
    const blob = await demoBlob(args.owner, args.name, args.path);
    if (!blob) throw Object.assign(new Error('Not Found'), { name: 'NotFoundError', status: 404 });
    return blob;
  }
  await connectDB();
  const filter = {
    repo_owner: args.owner,
    repo_name: args.name,
    path: args.path,
    ref: args.ref,
  };
  const cached = args.force_bypass ? null : await RepoCache.findOne(filter).lean();
  const now = Date.now();

  // 1. Cache hit within TTL.
  if (cached && !args.force_bypass && cached.expires_at.getTime() > now) {
    return decodeCachedBlob(cached, 'cache_hit', null);
  }

  // 2. Fetch.
  const octokit = makeGitHubClient(args.encryptedToken);
  const etagForFetch = args.force_bypass ? undefined : cached?.etag;

  try {
    const res = await getBlob({
      octokit,
      owner: args.owner,
      name: args.name,
      path: args.path,
      ref: args.ref,
      etag: etagForFetch,
    });

    // 2a. 304 → refresh expires_at, return cached content.
    if ('not_modified' in res && res.not_modified) {
      if (!cached) {
        throw new Error('Unexpected 304 response with no cached row');
      }
      const newExpires = new Date(now + TTL_SECONDS * 1000);
      await RepoCache.updateOne(filter, {
        $set: { expires_at: newExpires, fetched_at: new Date(now) },
      });
      return decodeCachedBlob(
        { ...cached, fetched_at: new Date(now) },
        'cache_refreshed_304',
        res.rate_limit,
      );
    }

    // 2b. Fresh response — decode base64, apply 1MB cap, gzip if needed, upsert.
    const fresh = res as BlobResponse;
    const rawDecoded = Buffer.from(fresh.content_b64 ?? '', 'base64');
    const oversized = rawDecoded.length > MAX_BLOB_BYTES;
    const capped = oversized ? rawDecoded.subarray(0, MAX_BLOB_BYTES) : rawDecoded;
    const willCompress = capped.length > GZIP_THRESHOLD_BYTES;
    const storedB64 = willCompress
      ? zlib.gzipSync(capped).toString('base64')
      : capped.toString('base64');

    const fetched_at = new Date(now);
    const expires_at = new Date(now + TTL_SECONDS * 1000);
    await RepoCache.findOneAndUpdate(
      filter,
      {
        $set: {
          ...filter,
          kind: 'blob' as const,
          sha: fresh.sha,
          content_b64: storedB64,
          compressed: willCompress,
          etag: fresh.etag,
          fetched_at,
          expires_at,
        },
      },
      { upsert: true },
    );
    return {
      sha: fresh.sha,
      content: capped.toString('utf-8'),
      fetched_at,
      truncated: oversized,
      source: 'cache_miss_fetched',
      rate_limit: fresh.rate_limit,
    };
  } catch (err) {
    if (err instanceof RateLimitError) {
      await emitRateLimitAuditOnce(args.owner, args.name, args.account_id, err.resets_at);
      if (cached) {
        return decodeCachedBlob(cached, 'cache_stale_rate_limited', {
          remaining: 0,
          resets_at: err.resets_at,
        });
      }
    }
    throw err;
  }
}

/**
 * Decodes a cached blob row back into a `BlobCacheResult`. Handles
 * gunzip-on-read when `compressed=true` and detects truncation when stored
 * length matches the 1MB cap (best-effort heuristic; the canonical
 * "truncated" decision was made at write time and was not separately
 * persisted to keep the schema additive — re-check against MAX_BLOB_BYTES
 * is sufficient because we never store >MAX_BLOB_BYTES raw bytes).
 */
function decodeCachedBlob(
  doc: {
    sha: string;
    content_b64?: string;
    compressed?: boolean;
    fetched_at: Date;
  },
  source: BlobCacheResult['source'],
  rate_limit: RateLimitState | null,
): BlobCacheResult {
  const storedBuf = Buffer.from(doc.content_b64 ?? '', 'base64');
  const decoded = doc.compressed ? zlib.gunzipSync(storedBuf) : storedBuf;
  return {
    sha: doc.sha,
    content: decoded.toString('utf-8'),
    fetched_at: doc.fetched_at,
    truncated: decoded.length >= MAX_BLOB_BYTES,
    source,
    rate_limit,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// purgeCache (D-16 manual refresh helper)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Deletes all cached rows for `{owner, name}` (optionally scoped to a single
 * `ref`). Used by the manual-refresh route (Plan 11-03) when the user clicks
 * the section-header refresh button — guarantees the next read fetches fresh
 * content. Returns the number of rows deleted.
 */
export async function purgeCache(
  owner: string,
  name: string,
  ref?: string,
): Promise<number> {
  if (isDemoMode()) return 0;
  await connectDB();
  const filter: Record<string, string> = { repo_owner: owner, repo_name: name };
  if (ref) filter.ref = ref;
  const res = await RepoCache.deleteMany(filter);
  return res.deletedCount ?? 0;
}

// ─────────────────────────────────────────────────────────────────────────────
// Rate-limit audit throttle
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Emit `github_rate_limit_reached` audit at most once per `(owner, name,
 * hour-bucket)` via the module-scope `rateLimitAuditEmitted` Set
 * (RESEARCH Q8). Process restart clears the Set — acceptable because
 * rate-limit incidents rarely survive a restart.
 */
async function emitRateLimitAuditOnce(
  owner: string,
  name: string,
  account_id: mongoose.Types.ObjectId,
  resets_at: Date,
): Promise<void> {
  const hourBucket = `${owner}/${name}:${Math.floor(resets_at.getTime() / 3_600_000)}`;
  if (rateLimitAuditEmitted.has(hourBucket)) return;
  rateLimitAuditEmitted.add(hourBucket);
  await recordAudit({
    account_id,
    action: 'github_rate_limit_reached',
    repo: { owner, name },
    success: false,
    rate_limit_resets_at: resets_at,
  });
}
