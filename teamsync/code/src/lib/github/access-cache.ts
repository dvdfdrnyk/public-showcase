/**
 * Short-TTL access-check cache for `/api/projects/[id]/repo/structure`.
 *
 * **Why this exists.** The #37 fix (bb7dc94 → ff4ce3b at `repo/structure/route.ts`)
 * calls `checkRepoAccess` on every request before serving cached tree data. This
 * is correct for security (closes the cache-hit access-revocation bypass) but
 * adds one GitHub API roundtrip per request — ~100-200ms latency + 1 unit of
 * the user's per-hour rate-limit budget. For active users hitting the same
 * project repeatedly within a short window (reloads, polling, RSC re-renders),
 * every request hits GitHub even though the access state rarely changes
 * mid-session.
 *
 * **Strategy.** In-memory `Map<key, entry>` with 300s (5-min) TTL. Key is
 * `${account_id}:${owner}/${name}`. The cache stores both the boolean access
 * flag and the `default_branch` returned by GitHub, so the calling route can
 * use the cached pair without a tree-cache miss requiring a follow-up
 * `checkRepoAccess` call.
 *
 * **TTL choice (300s / 5 min).** Raised from 60s (v2.1 nav-latency pass, P1a) —
 * see `.planning/NAV-LATENCY-INVESTIGATION.md`. The D-18/#37 access check runs
 * SERIALLY before the tree fetch on every `/projects/[id]` render; at a 60s TTL
 * virtually every human-paced navigation paid a live GitHub round-trip
 * (~100-200ms) that the 5-min tree cache then hid nothing of.
 *   - Aligns with `TTL_SECONDS = 300` in `@/lib/github/cache` — the ≤5-min
 *     access-revocation lag is the SAME tradeoff the codebase already accepts
 *     for repo CONTENT (serve-stale-on-rate-limit); access and content now
 *     expire on the same clock instead of the access check thrashing under it.
 *   - Explicit invalidation still gives an immediate recovery path: the
 *     page-level Refresh-access button calls `invalidateAccess` so a user who
 *     just lost/gained access doesn't wait out the TTL.
 *   - Predictable for users — the longest a stale `access: true` can live is
 *     ~5 min (down from "cache-lifetime" pre-#37, up from 60s).
 *
 * **Multi-instance gotcha.** This is an in-memory Map — per-process cache.
 * App Runner currently runs `min=max=1` instance (Phase 13), so the boundary
 * is moot. If we ever scale horizontally, we'll need to swap this for a
 * Mongo-backed cache with a TTL index OR accept that each instance does its
 * own access check on first request. Tracked as a follow-up if/when Phase 13
 * relaxes the min=max=1 constraint.
 *
 * **Invalidation hooks.**
 *   - `invalidateAccess(account_id, owner, name)` — drop a single entry.
 *     Used by `/api/projects/[id]/github/check-access` so the page-level
 *     Refresh-access button forces a fresh check.
 *   - `refreshAccess(account_id, owner, name, result)` — write/update an
 *     entry with a fresh result. Also used by the check-access route so the
 *     side effect of a successful re-check populates the cache.
 *
 * **Audit / observability.** The cache emits no audit rows. `cache_hit` vs
 * `cache_miss` is logged via the structured route audit row's `source` field
 * (separate from this module). The cache itself is invisible to the audit
 * stream — it only ever skips a GitHub API call that would otherwise be made
 * and would not have produced an audit row anyway (D-10 read-scope exclusion).
 */

import type mongoose from 'mongoose';
import { registerProcessMap } from '@/lib/process-maps';

const TTL_MS = 300_000; // 300 seconds (5 min) — aligned with the tree/content cache TTL (P1a)

interface CacheEntry {
  access: boolean;
  default_branch: string | null;
  expires_at: number; // epoch millis
}

/**
 * Module-scope cache. Keyed by `${account_id}:${owner}/${name}` (lowercase).
 *
 * NOTE: Not exported. All access flows through the helper functions below so
 * the key construction stays canonical (always lowercase owner/name) and so
 * future migration to a Mongo-backed store is a single-file change.
 */
const _cache = registerProcessMap('github.accessCache', 'off-in-demo', new Map<string, CacheEntry>());

/**
 * Soft cap on map size — once exceeded, an opportunistic sweep of expired
 * entries runs. Keeps the map bounded even if the process serves many distinct
 * (account, repo) pairs. 1024 entries × ~120 bytes each = ~125 KB cap; tiny
 * but enough to handle a typical multi-user instance for the 60s window.
 */
const MAX_ENTRIES_BEFORE_SWEEP = 1024;

function keyFor(account_id: mongoose.Types.ObjectId | string, owner: string, name: string): string {
  return `${String(account_id)}:${owner.toLowerCase()}/${name.toLowerCase()}`;
}

function sweepExpired(now: number): void {
  for (const [k, v] of _cache) {
    if (v.expires_at <= now) _cache.delete(k);
  }
}

/**
 * Returns the cached access result if a non-expired entry exists; null otherwise.
 *
 * Callers must treat `null` as "no cached entry" — make the live `checkRepoAccess`
 * call and then write the result back via `refreshAccess` to populate the cache.
 */
export function getCachedAccess(
  account_id: mongoose.Types.ObjectId | string,
  owner: string,
  name: string,
): { access: boolean; default_branch: string | null } | null {
  const now = Date.now();
  const entry = _cache.get(keyFor(account_id, owner, name));
  if (!entry) return null;
  if (entry.expires_at <= now) {
    _cache.delete(keyFor(account_id, owner, name));
    return null;
  }
  return { access: entry.access, default_branch: entry.default_branch };
}

/**
 * Writes (or overwrites) a cache entry with a fresh TTL.
 *
 * Called by:
 *   - `/repo/structure` after a successful `checkRepoAccess` (cache miss path).
 *   - `/github/check-access` to refresh the entry as a side effect of the
 *     user clicking the page-level Refresh-access button.
 */
export function refreshAccess(
  account_id: mongoose.Types.ObjectId | string,
  owner: string,
  name: string,
  result: { access: boolean; default_branch: string | null },
): void {
  const now = Date.now();
  if (_cache.size >= MAX_ENTRIES_BEFORE_SWEEP) sweepExpired(now);
  _cache.set(keyFor(account_id, owner, name), {
    access: result.access,
    default_branch: result.default_branch,
    expires_at: now + TTL_MS,
  });
}

/**
 * Drops a single cache entry. No-op if the entry doesn't exist.
 *
 * Intended for explicit-invalidation hooks (e.g., contributor-revoke routes
 * that want the next /structure request to do a live check).
 */
export function invalidateAccess(
  account_id: mongoose.Types.ObjectId | string,
  owner: string,
  name: string,
): void {
  _cache.delete(keyFor(account_id, owner, name));
}

/**
 * Test-only: drop the entire cache. Exported for unit tests that need a
 * clean slate between cases. NOT for use in production code paths — use
 * `invalidateAccess` for targeted invalidation.
 */
export function _resetForTests(): void {
  _cache.clear();
}

/** Test-only: current entry count (for assertions). */
export function _sizeForTests(): number {
  return _cache.size;
}
