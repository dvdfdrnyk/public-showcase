'use client';

/**
 * useRepoRefresh — client-side background-refresh + cross-tab signaling hook
 * (CONTEXT D-13, D-14; PATTERNS §18; RESEARCH Q5).
 *
 * On mount:
 *   1. POSTs to /api/projects/[id]/repo/refresh — non-blocking background
 *      refresh. If the response indicates the upstream repo updated, calls
 *      onUpdated(new_sha) so the caller can show the "Updated" toast.
 *   2. When an update is detected, also broadcasts the same message on a
 *      same-origin BroadcastChannel('project_repo:{owner}/{name}') so that
 *      other tabs viewing the same project receive the notification.
 *   3. Subscribes to that BroadcastChannel — when ANY tab broadcasts an
 *      update, this hook also fires onUpdated so the local tab can react.
 *
 * BroadcastChannel feature-detect: per RESEARCH Q5, silently no-op on
 * browsers without BroadcastChannel support (pre-iOS-15 Safari etc.). Hook
 * still does its background-refresh fetch; just skips the cross-tab signal.
 *
 * Cleanup: aborts pending fetch + closes BroadcastChannel on unmount.
 */

import { useEffect } from 'react';

export interface UseRepoRefreshArgs {
  project_id: string;
  owner: string;
  name: string;
  /** Called when the upstream repo's SHA has changed since cache. */
  onUpdated: (new_sha: string) => void;
}

interface RefreshResponse {
  updated?: boolean;
  new_sha?: string;
}

/**
 * Broadcast message shapes accepted on the project_repo:{owner}/{name} channel.
 *
 * - 'updated' (Phase 11): another tab detected an upstream repo change via
 *   /repo/refresh and is asking siblings to surface the Updated toast.
 * - 'self_pushed' (Phase 12, D-04): a sibling tab just pushed a write-path
 *   commit (Save & push, Merge, New file, Rename, Delete). Same UX as
 *   'updated' — show the Updated toast in OTHER tabs so they re-fetch.
 *   Same-tab is suppressed by browser BroadcastChannel semantics (RESEARCH
 *   Q13 — the originating channel instance never receives its own postMessage).
 */
interface BroadcastUpdate {
  kind?: 'updated' | 'self_pushed';
  new_sha?: string;
}

// StrictMode-fire dedup: React's dev StrictMode invokes effects twice (mount →
// unmount → remount) to surface non-idempotent effects. The POST /refresh call
// hits the GitHub API in cache-miss cases — we don't want to burn rate-limit
// budget on a duplicate fire that the user didn't ask for. Module-level map
// keyed by project+repo, 1s dedup window; genuine remounts (deps change /
// user navigation) happen further apart than this.
const _refreshFiredAt = new Map<string, number>();
const _DEDUP_WINDOW_MS = 1000;

function shouldSkipDuplicateRefresh(key: string): boolean {
  const now = Date.now();
  if (_refreshFiredAt.size > 32) {
    for (const [k, t] of _refreshFiredAt) {
      if (now - t > 60_000) _refreshFiredAt.delete(k);
    }
  }
  const lastAt = _refreshFiredAt.get(key) ?? 0;
  if (now - lastAt < _DEDUP_WINDOW_MS) return true;
  _refreshFiredAt.set(key, now);
  return false;
}

export function useRepoRefresh({
  project_id,
  owner,
  name,
  onUpdated,
}: UseRepoRefreshArgs) {
  useEffect(() => {
    let aborted = false;
    const dedupKey = `${project_id}:${owner}/${name}`;
    const skipDuplicate = shouldSkipDuplicateRefresh(dedupKey);

    // 1. Fire background refresh on mount. Best-effort; silent on failure.
    //    Skipped on StrictMode's second invocation (within 1s of the first).
    if (!skipDuplicate) {
      (async () => {
        try {
          const res = await fetch(`/api/projects/${project_id}/repo/refresh`, {
            method: 'POST',
          });
          if (aborted) return;
          if (!res.ok) return;
          const data = (await res.json()) as RefreshResponse;
          if (aborted) return;
          if (data.updated && typeof data.new_sha === 'string') {
            onUpdated(data.new_sha);
            // Broadcast to other tabs viewing the same project.
            if (typeof BroadcastChannel !== 'undefined') {
              const ch = new BroadcastChannel(`project_repo:${owner}/${name}`);
              ch.postMessage({ kind: 'updated', new_sha: data.new_sha });
              ch.close();
            }
          }
        } catch {
          // silent — background refresh is best-effort
        }
      })();
    }

    // 2. Subscribe to cross-tab updates from sibling tabs.
    let channel: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      channel = new BroadcastChannel(`project_repo:${owner}/${name}`);
      channel.onmessage = (event: MessageEvent<BroadcastUpdate>) => {
        const { kind, new_sha } = event.data ?? {};
        // Phase 12 D-04 / RESEARCH Q13: 'updated' and 'self_pushed' both
        // surface the Updated toast in receiving tabs. Same-tab is naturally
        // suppressed — a BroadcastChannel never echoes a postMessage back to
        // the instance that sent it. Unknown kinds are forward-compat noise
        // (v2.1+ may add more); log + ignore.
        switch (kind) {
          case 'updated':
          case 'self_pushed':
            if (typeof new_sha === 'string') onUpdated(new_sha);
            break;
          default:
             
            console.debug('[useRepoRefresh] Ignoring unknown BC kind:', kind);
        }
      };
    }

    return () => {
      aborted = true;
      channel?.close();
    };
  }, [project_id, owner, name, onUpdated]);
}
