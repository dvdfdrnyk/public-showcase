import { registerProcessMap } from '@/lib/process-maps';

/**
 * In-process permissions cache for `/api/projects/[id]/repo/permissions`
 * (RESEARCH Q18 — 5-min TTL, restart invalidation).
 *
 * Extracted from `route.ts` into a sibling `_cache.ts` because Next.js 16's
 * strict route validator only accepts HTTP method + config exports from
 * `route.ts` files. The underscore-prefixed filename excludes this module
 * from Next.js's route generation while keeping it co-located with the
 * route that consumes it.
 *
 * App Runner currently min=max=1 (Phase 13), so the per-process boundary is
 * moot. If we ever scale horizontally, swap for a Mongo TTL collection or
 * accept per-instance cache duplication.
 */

export type PermissionsResponse = {
  canPush: boolean;
  branchProtected: boolean;
  requiredPrUrl?: string;
};

export const PERMISSIONS_CACHE = registerProcessMap('repo.permissionsCache', 'off-in-demo', new Map<
  string,
  { response: PermissionsResponse; expires_at: number }
>());

export const CACHE_TTL_MS = 5 * 60 * 1000;

/**
 * Keyed per ACCOUNT as well: `canPush` is the signed-in member's own
 * permission level, so one member's answer must never be served to another.
 */
export function cacheKey(accountId: string, projectId: string, branch: string): string {
  return `${accountId}:${projectId}:${branch}`;
}

const SWEEP_AT = 1000;
/**
 * The most entries the map keeps even when none has expired yet (each valid
 * branch name a request sends is its own key); the oldest go first. Not in
 * lib/limits.ts: an in-process cache size, not an input limit.
 */
const MAX_ENTRIES = 5_000;

/** Drop expired entries once the map grows, so it can't grow without bound. */
export function sweepExpiredPermissions(now: number = Date.now()): void {
  if (PERMISSIONS_CACHE.size < SWEEP_AT) return;
  for (const [key, entry] of PERMISSIONS_CACHE) {
    if (entry.expires_at <= now) PERMISSIONS_CACHE.delete(key);
  }
  // Still too many live entries: drop the oldest (a Map iterates in insertion order).
  for (const key of PERMISSIONS_CACHE.keys()) {
    if (PERMISSIONS_CACHE.size < MAX_ENTRIES) break;
    PERMISSIONS_CACHE.delete(key);
  }
}

/** Test-only: drop the cache so vitest cases start clean. Not for prod use. */
export function _resetPermissionsCacheForTests(): void {
  PERMISSIONS_CACHE.clear();
}
