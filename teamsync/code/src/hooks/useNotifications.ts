'use client';

import { useState, useEffect, useCallback, useRef } from 'react';

// How long to keep polling after the last notification-generating event (ms)
const BURST_WINDOW_MS = 10_000;
// Interval between polls during a burst window (ms)
const BURST_INTERVAL_MS = 2_000;

/**
 * Signals that a notification-generating event just occurred.
 * The notification hook will burst-poll for BURST_WINDOW_MS milliseconds,
 * then go idle. No polling happens unless this is called.
 *
 * Call immediately after any client action that creates a notification:
 * posting a reply, creating a thread, approving an account, etc.
 */
export function expectNotification() {
  window.dispatchEvent(new CustomEvent('notification:expect'));
}

/**
 * Checks the `_notif` field returned by notification-generating API routes.
 * If any server-side notification writes failed (distinct from preference skips),
 * emits a console warning with the context so developers can correlate with
 * server logs.
 *
 * Usage: call immediately after a successful API response, before expectNotification().
 *   checkNotifErrors(data, 'reply posted');
 */
export function checkNotifErrors(result: { _notif?: { errors: number } }, context: string) {
  const errors = result._notif?.errors ?? 0;
  if (errors > 0) {
    console.warn(
      `[notifications] ${errors} notification(s) failed to send after "${context}". Check server logs for details.`,
    );
  }
}

export type NotificationTab = 'all' | 'unread' | 'mentions' | 'dismissed';

export interface NotificationItem {
  _id: string;
  type: string;
  title: string;
  body: string;
  read: boolean;
  dismissed: boolean;
  action_url: string | null;
  created_at: string;
  actor_id: string | null;
  project_id: string | null;
}

interface UseNotificationsResult {
  notifications: NotificationItem[];
  unreadCount: number;
  tab: NotificationTab;
  setTab: (tab: NotificationTab) => void;
  markRead: (notificationId: string) => Promise<void>;
  dismiss: (notificationId: string) => Promise<void>;
  markAllRead: () => Promise<void>;
  isLoading: boolean;
  refetch: () => void;
}

export function useNotifications(
  accountId: string,
  onCountChange?: (count: number) => void,
  options?: { enabled?: boolean },
): UseNotificationsResult {
  // `enabled` gates the on-mount count + list fetches (and burst polling) so the
  // always-mounted NotificationDrawer no longer fetches the count AND the full
  // list while it's closed (perf-leftovers item 2 — 2 wasted requests per hard
  // load). AppShell owns the badge count via its own 30s poll; this hook only
  // pushes its count upward once it has actually loaded (on first drawer open),
  // so it AUGMENTS that badge and never clobbers it back to 0. Defaults to true
  // to preserve behavior for any other caller.
  const enabled = options?.enabled ?? true;

  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [tab, setTab] = useState<NotificationTab>('all');
  const [fetchTick, setFetchTick] = useState(0);
  // Which list `notifications` holds (account and tab). Loading means it
  // doesn't hold the current one yet: on the first load and on a tab change.
  // A refetch (after mark read, dismiss, or a burst poll) keeps the list on
  // screen instead of swapping it for "Loading…" (v2.0.10 row 5c), so a
  // card that leaves can fade out.
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const listKey = `${accountId}|${tab}`;
  const isLoading = loadedFor !== listKey;
  const listKeyRef = useRef(listKey);
  useEffect(() => {
    listKeyRef.current = listKey;
  }, [listKey]);

  const refetch = useCallback(() => setFetchTick((t) => t + 1), []);

  // Refs so the interval callback can read/write without stale closures
  const burstUntilRef = useRef<number>(0);
  const burstIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  // Latches true after this hook's first successful count fetch. Guards the
  // upward count sync so a not-yet-loaded hook (drawer never opened) can't push
  // its initial `0` over AppShell's polled badge value.
  const countLoadedRef = useRef(false);

  // Burst polling: idle by default; activates for BURST_WINDOW_MS after each
  // expectNotification() call; resets the window if called again mid-burst.
  useEffect(() => {
    if (!accountId || !enabled) return;

    function startBurst() {
      // Extend (or start) the burst window
      burstUntilRef.current = Date.now() + BURST_WINDOW_MS;

      // Kick off an immediate fetch
      setFetchTick((t) => t + 1);

      // Only create one interval at a time
      if (burstIntervalRef.current !== null) return;

      burstIntervalRef.current = setInterval(() => {
        if (Date.now() >= burstUntilRef.current) {
          // Window expired — stop polling
          clearInterval(burstIntervalRef.current!);
          burstIntervalRef.current = null;
          return;
        }
        setFetchTick((t) => t + 1);
      }, BURST_INTERVAL_MS);
    }

    window.addEventListener('notification:expect', startBurst);

    return () => {
      window.removeEventListener('notification:expect', startBurst);
      if (burstIntervalRef.current !== null) {
        clearInterval(burstIntervalRef.current);
        burstIntervalRef.current = null;
      }
    };
  }, [accountId, enabled]);

  // Sync unread count up to parent (e.g. AppShell badge) whenever it changes.
  // Gated on `enabled` + `countLoadedRef` so a closed/never-opened drawer's
  // initial `0` never overrides AppShell's polled count; once this hook has
  // fetched (first open) its optimistic markRead/dismiss/markAllRead updates
  // still propagate to the badge.
  useEffect(() => {
    if (!enabled || !countLoadedRef.current) return;
    onCountChange?.(unreadCount);
  }, [enabled, unreadCount, onCountChange]);

  // Fetch unread count
  useEffect(() => {
    if (!accountId || !enabled) return;
    fetch(`/api/accounts/${accountId}/notifications/count`)
      .then((r) => r.json())
      .then((data) => {
        countLoadedRef.current = true;
        setUnreadCount(data.count ?? 0);
      })
      .catch(() => {});
  }, [accountId, enabled, fetchTick]);

  // Fetch notifications based on active tab. A reply for a tab (or account)
  // that is no longer current is dropped, so a slow answer for the last tab
  // never replaces the list of this one.
  useEffect(() => {
    if (!accountId || !enabled) return;
    const key = `${accountId}|${tab}`;

    const params = new URLSearchParams();
    if (tab === 'unread') params.set('read', 'false');
    if (tab === 'mentions') params.set('type', 'thread_mention');
    if (tab === 'dismissed') params.set('tab', 'dismissed');

    fetch(`/api/accounts/${accountId}/notifications?${params.toString()}`)
      .then((r) => r.json())
      .then((data) => {
        if (listKeyRef.current !== key) return;
        setNotifications(data.notifications ?? []);
        setLoadedFor(key);
      })
      .catch(() => {
        if (listKeyRef.current === key) setLoadedFor(key);
      });
  }, [accountId, enabled, tab, fetchTick]);

  const markRead = useCallback(
    async (notificationId: string) => {
      // Optimistic update. On the Unread tab a card marked read leaves the
      // list at once (and fades out, row 5c); elsewhere it stays, as read.
      setNotifications((prev) =>
        tab === 'unread'
          ? prev.filter((n) => n._id !== notificationId)
          : prev.map((n) => (n._id === notificationId ? { ...n, read: true } : n)),
      );
      setUnreadCount((c) => Math.max(0, c - 1));

      await fetch(`/api/notifications/${notificationId}/read`, { method: 'PATCH' });
      refetch();
    },
    [refetch, tab],
  );

  const dismiss = useCallback(
    async (notificationId: string) => {
      // Optimistic update — remove from current list
      setNotifications((prev) => prev.filter((n) => n._id !== notificationId));

      await fetch(`/api/notifications/${notificationId}/dismiss`, { method: 'PATCH' });
      refetch();
    },
    [refetch],
  );

  const markAllRead = useCallback(async () => {
    // On the Unread tab every card leaves together; elsewhere they stay, as read.
    setNotifications((prev) => (tab === 'unread' ? [] : prev.map((n) => ({ ...n, read: true }))));
    setUnreadCount(0);

    await fetch(`/api/accounts/${accountId}/notifications/read-all`, { method: 'POST' });
    refetch();
  }, [accountId, refetch, tab]);

  return { notifications, unreadCount, tab, setTab, markRead, dismiss, markAllRead, isLoading, refetch };
}
