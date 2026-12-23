/**
 * Phase 17 PC-03 read-through cache for the Issues lib-gate.
 *
 * **Pattern:** mirrors `code/src/lib/github/cache.ts` (RepoCache pattern) —
 * peek the `InboxCache` row by `cache_key`; on hit AND within TTL return
 * `{ source: 'cache_hit', payload }`; on miss call the provided fetcher
 * and upsert a fresh row with `expires_at = fetched_at + TTL_SECONDS * 1000`.
 *
 * **Scope:** caches Issue READ payloads only (`kind: 'issue'` and `kind:
 * 'issue_list'`). Cache WRITES bypass — `createIssue` / `updateIssue` write
 * through directly to GitHub; the route layer (Plan 17-03) is responsible
 * for invalidating the affected cache keys after a successful write via
 * `invalidateInboxCache(cache_key)`.
 *
 * Notifications + Search use their own dedicated lib modules
 * (`notifications.ts` writes/reads InboxCache directly via `kind:
 * 'notifications'`; `search.ts` uses an in-process Map with push-invalidate
 * per D-PP-02).
 *
 * **TTL:** 5 minutes (300 seconds). The InboxCache model carries the TTL
 * index that lets MongoDB evict expired rows automatically; we still set
 * `expires_at` precisely on every write so eviction is exact.
 */

import { connectDB } from '@/lib/db';
import InboxCache from '@/models/InboxCache';
import { isDemoMode } from '@/lib/demo';

/** D-02 / Plan 17-02 — 5 minutes. */
export const TTL_SECONDS = 300;

interface CacheReadResult<T> {
  source: 'cache_hit' | 'cache_miss_fetched';
  payload: T;
  fetched_at: Date;
}

/**
 * Read-through cache for a single Issue (kind: 'issue').
 *
 * @param cache_key  composite key — recommended:
 *                   `'issue:owner/repo:42'` for an Issue at owner/repo#42.
 * @param fetcher    invoked on cache miss; the returned payload is upserted
 *                   into InboxCache with `expires_at = now + TTL`.
 */
export async function getOrFetchIssue<T>(args: {
  cache_key: string;
  repo_owner: string;
  repo_name: string;
  issue_number: number;
  fetcher: () => Promise<T>;
}): Promise<CacheReadResult<T>> {
  await connectDB();
  const now = Date.now();
  const cached = await InboxCache.findOne({ cache_key: args.cache_key }).lean();
  if (cached && cached.expires_at && cached.expires_at.getTime() > now) {
    return {
      source: 'cache_hit',
      payload: cached.payload as T,
      fetched_at: cached.fetched_at ?? new Date(now),
    };
  }
  const payload = await args.fetcher();
  const fetched_at = new Date(now);
  const expires_at = new Date(now + TTL_SECONDS * 1000);
  await InboxCache.findOneAndUpdate(
    { cache_key: args.cache_key },
    {
      $set: {
        cache_key: args.cache_key,
        kind: 'issue' as const,
        repo_owner: args.repo_owner,
        repo_name: args.repo_name,
        issue_number: args.issue_number,
        payload,
        fetched_at,
        expires_at,
      },
    },
    { upsert: true },
  );
  return { source: 'cache_miss_fetched', payload, fetched_at };
}

/**
 * Read-through cache for an Issue LIST (kind: 'issue_list').
 *
 * @param cache_key  composite key — recommended:
 *                   `'issue_list:owner/repo:state=open'` for an open-Issues
 *                   list at owner/repo.
 */
export async function getOrFetchIssueList<T>(args: {
  cache_key: string;
  repo_owner: string;
  repo_name: string;
  fetcher: () => Promise<T>;
}): Promise<CacheReadResult<T>> {
  // The demo copy keeps no GitHub cache: its lists come from its own snapshots.
  if (isDemoMode()) return { source: 'cache_miss_fetched', payload: await args.fetcher(), fetched_at: new Date() };
  await connectDB();
  const now = Date.now();
  const cached = await InboxCache.findOne({ cache_key: args.cache_key }).lean();
  if (cached && cached.expires_at && cached.expires_at.getTime() > now) {
    return {
      source: 'cache_hit',
      payload: cached.payload as T,
      fetched_at: cached.fetched_at ?? new Date(now),
    };
  }
  const payload = await args.fetcher();
  const fetched_at = new Date(now);
  // Do NOT cache an EMPTY list. GitHub's issues LIST endpoint is eventually
  // consistent — for a few seconds after an issue is created it can still return
  // [] — so a full 5-min TTL would lock that stale-empty in and a just-created
  // issue wouldn't surface until it expired (write-invalidation already ran at
  // create, so nothing re-clears it). Skipping the write on empty means the next
  // fetch re-checks GitHub (cheap for an empty list); non-empty lists cache
  // normally. Only issue_list is affected (single-issue reads are keyed by number).
  const isEmptyList = Array.isArray(payload) && payload.length === 0;
  if (!isEmptyList) {
    const expires_at = new Date(now + TTL_SECONDS * 1000);
    await InboxCache.findOneAndUpdate(
      { cache_key: args.cache_key },
      {
        $set: {
          cache_key: args.cache_key,
          kind: 'issue_list' as const,
          repo_owner: args.repo_owner,
          repo_name: args.repo_name,
          payload,
          fetched_at,
          expires_at,
        },
      },
      { upsert: true },
    );
  }
  return { source: 'cache_miss_fetched', payload, fetched_at };
}

/**
 * Push-invalidate a single InboxCache row by `cache_key`. Called by the
 * route layer (Plan 17-03) on every Issue create/close to keep stale list
 * views from lingering in cache between user actions.
 *
 * No-op if no row matches (idempotent). Returns the count of deleted rows
 * so callers can log a sentinel if surprising state is observed.
 */
export async function invalidateInboxCache(cache_key: string): Promise<number> {
  await connectDB();
  const res = await InboxCache.deleteOne({ cache_key });
  return res.deletedCount ?? 0;
}

/**
 * Push-invalidate EVERY `issue_list` row for a repo — all users and all query
 * variants at once. Called by the lib-gate (`createIssue` / `updateIssue`)
 * after a successful GitHub write, so no cached list can serve a pre-write
 * view. Matches on the lowercase `repo_owner`/`repo_name` that `listIssues`
 * stores (issue-list keys are per-account for access isolation, so a single
 * exact-key delete can't cover them).
 */
export async function invalidateIssueListsForRepo(
  owner: string,
  name: string,
): Promise<number> {
  if (isDemoMode()) return 0;
  await connectDB();
  const res = await InboxCache.deleteMany({
    kind: 'issue_list',
    repo_owner: owner.toLowerCase(),
    repo_name: name.toLowerCase(),
  });
  return res.deletedCount ?? 0;
}
