'use client';

/**
 * useFilePermissions — client-side caching hook for /api/projects/[id]/repo/permissions
 * (Phase 12 Plan 12-03 T6 — D-15 + RESEARCH Q18).
 *
 * Two-tier cache:
 *   Tier 1 (this hook): module-scoped Map keyed by `${projectId}:${branch}`
 *     with a 5-minute TTL. Shared across all hook instances in the window,
 *     so multiple components for the same project see the same answer.
 *   Tier 2 (server-side, in /api/.../permissions route): 5-minute in-process
 *     cache keyed by (project_id, branch). Implemented in Plan 12-02.
 *
 * BroadcastChannel('permissions_changed') invalidates Tier 1 on cross-tab
 * notice (e.g. user re-authenticates in tab B → tab A's editor refetches).
 * The channel is feature-detected; unsupported browsers silently no-op
 * (matches the useRepoRefresh pattern from Plan 11-04).
 *
 * Return shape is a discriminated union — the hook never throws; errors
 * surface as `{ state: 'error', error }`. The `refetch` callback is always
 * present so callers can imperatively re-validate.
 */

import { useCallback, useEffect, useState } from 'react';

interface PermissionsData {
  canPush: boolean;
  branchProtected: boolean;
  requiredPrUrl?: string;
}

export type FilePermissionsState =
  | { state: 'loading' }
  | {
      state: 'ready';
      canPush: boolean;
      branchProtected: boolean;
      requiredPrUrl?: string;
    }
  | { state: 'error'; error: string };

export type FilePermissionsReturn = FilePermissionsState & {
  refetch: () => void;
};

interface CacheEntry {
  data: PermissionsData;
  expires_at: number;
}

// Module-scoped cache — shared across all hook instances in the same window.
// Reset on full page reload (which is fine — server cache + fresh fetch).
const CACHE = new Map<string, CacheEntry>();
const CACHE_TTL_MS = 5 * 60 * 1000;

// Exported for tests only — DO NOT call from production code.
// Tests use this to reset cache between renderHook invocations.
export function __clearPermissionsCacheForTests(): void {
  CACHE.clear();
}

export function useFilePermissions(
  projectId: string,
  branch: string,
): FilePermissionsReturn {
  const [state, setState] = useState<FilePermissionsState>({ state: 'loading' });
  const cacheKey = `${projectId}:${branch}`;

  const fetchPermissions = useCallback(async () => {
    setState({ state: 'loading' });
    try {
      const res = await fetch(
        `/api/projects/${projectId}/repo/permissions?branch=${encodeURIComponent(branch)}`,
      );
      if (!res.ok) {
        setState({ state: 'error', error: `HTTP ${res.status}` });
        return;
      }
      const data = (await res.json()) as PermissionsData;
      CACHE.set(cacheKey, { data, expires_at: Date.now() + CACHE_TTL_MS });
      setState({ state: 'ready', ...data });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setState({ state: 'error', error: message });
    }
  }, [projectId, branch, cacheKey]);

  // Read cache or fetch on mount / key change.
  useEffect(() => {
    const cached = CACHE.get(cacheKey);
    if (cached && cached.expires_at > Date.now()) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- hydrate from the module-level cache on mount/key change, else fetch (async data load); genuine effect
      setState({ state: 'ready', ...cached.data });
      return;
    }
    void fetchPermissions();
  }, [cacheKey, fetchPermissions]);

  // BroadcastChannel cross-tab cache invalidation.
  // Feature-detect: silently no-op on browsers that don't expose BroadcastChannel
  // (Safari < 15.4 and some sandboxed contexts). Matches Phase 11's useRepoRefresh.
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const channel = new BroadcastChannel('permissions_changed');
    channel.onmessage = (ev: MessageEvent) => {
      const data = ev.data as { projectId?: string } | undefined;
      if (data?.projectId === projectId) {
        CACHE.delete(cacheKey);
        void fetchPermissions();
      }
    };
    return () => channel.close();
  }, [projectId, cacheKey, fetchPermissions]);

  return { ...state, refetch: fetchPermissions };
}
