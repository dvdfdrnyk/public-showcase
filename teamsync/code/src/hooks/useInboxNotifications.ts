'use client';

/**
 * useInboxNotifications — page-view-only notification polling hook
 * (Plan 17-06 Task 2, INBOX-06).
 *
 * Polls `/api/notifications/poll` ONLY when BOTH:
 *   1. the consuming surface passes `enabled: true` (the /inbox page or a
 *      project's Inbox tab sets this — D-PP-03), AND
 *   2. `document.visibilityState === 'visible'` (the tab is foregrounded).
 *
 * When either condition is false the timer is torn down — no background
 * polling on hidden tabs or inactive surfaces (T-17-20 runaway-poll DoS
 * mitigation; the server-side If-Modified-Since 304 short-circuit from Plan
 * 17-02 caps the residual rate-limit cost). The hook re-arms automatically on
 * `visibilitychange` when the tab is refocused.
 *
 * Cadence is driven by the response's `poll_interval_seconds` (GitHub's
 * advertised `x-poll-interval`, surfaced by the Plan 17-04 route), defaulting
 * to 60s. A 429 skips the next tick (simple backoff).
 *
 * The initial fetch fires immediately on mount (no wait for the first
 * interval). `unreadCount` counts items with `unread === true`.
 *
 * LM8: no Octokit in the browser — polling goes through the server route.
 */

import { useEffect, useRef, useState } from 'react';

const DEFAULT_POLL_INTERVAL_SECONDS = 60;

interface PollItem {
  unread?: boolean;
  reason?: string;
  [key: string]: unknown;
}

interface UseInboxNotificationsResult {
  items: PollItem[];
  unreadCount: number;
  pollIntervalSeconds: number;
  error: string | null;
}

export function useInboxNotifications({
  enabled,
}: {
  enabled: boolean;
}): UseInboxNotificationsResult {
  const [items, setItems] = useState<PollItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [pollIntervalSeconds, setPollIntervalSeconds] = useState(
    DEFAULT_POLL_INTERVAL_SECONDS,
  );
  const [error, setError] = useState<string | null>(null);

  // Mutable cadence + backoff state read by the scheduling callback without
  // re-arming the effect on every tick.
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const intervalMsRef = useRef<number>(DEFAULT_POLL_INTERVAL_SECONDS * 1000);
  const skipNextRef = useRef<boolean>(false);
  const stoppedRef = useRef<boolean>(false);

  useEffect(() => {
    if (!enabled) return;
    stoppedRef.current = false;

    function isVisible(): boolean {
      return typeof document === 'undefined'
        ? true
        : document.visibilityState === 'visible';
    }

    /** Chained setTimeout — re-reads the latest cadence each cycle. */
    function schedule(): void {
      if (timerRef.current !== null) return;
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        if (stoppedRef.current || !isVisible()) return;
        void poll().then(() => {
          if (!stoppedRef.current && isVisible()) schedule();
        });
      }, intervalMsRef.current);
    }

    async function poll(): Promise<void> {
      if (skipNextRef.current) {
        // Previous tick hit a 429 — skip exactly one cycle.
        skipNextRef.current = false;
        return;
      }
      try {
        const res = await fetch('/api/notifications/poll');
        if (res.status === 401) {
          setError('session_expired');
          return;
        }
        if (res.status === 429) {
          skipNextRef.current = true;
          return;
        }
        if (!res.ok) {
          setError('poll_failed');
          return;
        }
        const body = (await res.json()) as {
          items?: PollItem[];
          poll_interval_seconds?: number;
        };
        const nextItems = Array.isArray(body.items) ? body.items : [];
        setItems(nextItems);
        setUnreadCount(nextItems.filter((i) => i.unread === true).length);
        setError(null);
        const secs = body.poll_interval_seconds ?? DEFAULT_POLL_INTERVAL_SECONDS;
        setPollIntervalSeconds(secs);
        intervalMsRef.current = secs * 1000;
      } catch {
        setError('poll_failed');
      }
    }

    function startPolling(): void {
      // Immediate fetch on (re)start, then chained interval-driven polling.
      void poll().then(() => {
        if (!stoppedRef.current && isVisible()) schedule();
      });
    }

    function stopPolling(): void {
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    }

    function handleVisibilityChange(): void {
      if (isVisible()) {
        startPolling();
      } else {
        stopPolling();
      }
    }

    // Only begin polling if the surface is currently visible.
    if (isVisible()) {
      startPolling();
    }
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      stoppedRef.current = true;
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      stopPolling();
    };
  }, [enabled]);

  return { items, unreadCount, pollIntervalSeconds, error };
}
