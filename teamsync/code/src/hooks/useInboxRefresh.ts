'use client';

/**
 * useInboxRefresh — cross-tab inbox sync hook (Phase 17 PC-03, Plan 17-05).
 *
 * Mirrors `useRepoRefresh` (RESEARCH Pitfall 8): module-scope dedup map +
 * BroadcastChannel feature-detect. Subscribes to two same-origin channels:
 *   1. `project_repo:{owner}/{name}` — reused from Phase 11 so a repo-side
 *      push (e.g. file write) can also nudge the inbox to re-check.
 *   2. `inbox:{project_id}` — inbox-specific channel; create/close/reopen
 *      events fire here so other tabs viewing the same project's inbox
 *      refresh their list.
 *
 * On a known message kind (after dedupe), calls `onRefresh()`. Returns a
 * `broadcast(kind, payload)` function so InboxPanel can emit its own mutations
 * to sibling tabs (the originating channel instance never receives its own
 * postMessage — RESEARCH Q13, so same-tab is naturally suppressed).
 *
 * BroadcastChannel feature-detect: silently no-ops on browsers without
 * support (pre-iOS-15 Safari etc.).
 */

import { useCallback, useEffect, useRef } from 'react';

export type InboxBroadcastKind =
  | 'inbox_issue_created'
  | 'inbox_issue_closed'
  | 'inbox_issue_reopened'
  | 'inbox_issue_updated';

interface UseInboxRefreshArgs {
  project_id: string;
  owner: string;
  name: string;
  onRefresh: () => void;
}

interface InboxBroadcastMessage {
  kind?: InboxBroadcastKind;
  payload?: Record<string, unknown>;
}

// StrictMode-fire dedup: keyed by project, 1s window — same approach as
// useRepoRefresh so a double-mount in dev StrictMode doesn't double-refresh.
const _refreshFiredAt = new Map<string, number>();
const _DEDUP_WINDOW_MS = 1000;

function shouldSkipDuplicate(key: string): boolean {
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

const KNOWN_KINDS: ReadonlySet<string> = new Set<InboxBroadcastKind>([
  'inbox_issue_created',
  'inbox_issue_closed',
  'inbox_issue_reopened',
  'inbox_issue_updated',
]);

export function useInboxRefresh({
  project_id,
  owner,
  name,
  onRefresh,
}: UseInboxRefreshArgs) {
  // Keep the latest onRefresh without re-subscribing the channels each render.
  const onRefreshRef = useRef(onRefresh);
  useEffect(() => {
    onRefreshRef.current = onRefresh;
  }, [onRefresh]);

  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;

    const repoChannel = new BroadcastChannel(`project_repo:${owner}/${name}`);
    const inboxChannel = new BroadcastChannel(`inbox:${project_id}`);

    const handle = (event: MessageEvent<InboxBroadcastMessage>) => {
      const kind = event.data?.kind;
      if (!kind || !KNOWN_KINDS.has(kind)) return;
      if (shouldSkipDuplicate(`${project_id}:${kind}`)) return;
      onRefreshRef.current();
    };

    repoChannel.onmessage = handle;
    inboxChannel.onmessage = handle;

    return () => {
      repoChannel.close();
      inboxChannel.close();
    };
  }, [project_id, owner, name]);

  const broadcast = useCallback(
    (kind: InboxBroadcastKind, payload?: Record<string, unknown>) => {
      if (typeof BroadcastChannel === 'undefined') return;
      const ch = new BroadcastChannel(`inbox:${project_id}`);
      ch.postMessage({ kind, payload });
      ch.close();
    },
    [project_id],
  );

  return { broadcast };
}
