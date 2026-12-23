'use client';

/**
 * useMyInbox — cross-project "My Inbox" data hook (Plan 17-06, INBOX-02).
 *
 * Fetches `/api/inbox/search` (account-scoped via the auth cookie — the route
 * reads the session, so this hook takes no args). Backs the CrossProjectInbox
 * section embedded ABOVE v1 NotificationList on the /inbox page (D-PP-08).
 *
 * The route is a thin proxy over the Plan 17-02 lib-gate; it returns
 * `{ items, total_count, truncated, source, rate_limit }` (Plan 17-04). When
 * `total_count > 100` the lib-gate sets `truncated: true` so the UI can show
 * a "Showing newest 100 of X" overflow notice (D-PP-01/LM7).
 *
 * Error contract mirrors the route:
 *   - 401 `no_github_token` → `error: 'no_github'` (the account has no
 *     GitHub connection: the demo account, for one; signing in again won't help)
 *   - any other 401 → `error: 'session_expired'` (client should redirect to login)
 *   - any other non-200 / network failure → `error: 'load_failed'`
 *
 * LM8: no Octokit in the browser — all GitHub access is server-side via the
 * route + lib-gate.
 */

import { useCallback, useEffect, useRef, useState } from 'react';

/** GitHub Search API issue item — only the fields the UI reads are typed. */
export interface InboxIssueItem {
  id: number;
  title: string;
  html_url: string;
  repository_url: string;
  updated_at: string;
  labels?: Array<{ id?: number; name?: string; color?: string } | string>;
}

export interface MyInboxData {
  items: InboxIssueItem[];
  total_count: number;
  truncated: boolean;
  source: string;
}

export interface UseMyInboxResult {
  data: MyInboxData | null;
  loading: boolean;
  error: string | null;
  refresh: () => void;
}

/**
 * @param initialData Optional SSR seed (Tier-3 perf: /inbox is now a server
 *   component that pre-fetches the inbox via the `searchMyInbox` lib-gate and
 *   hands the result in here). When present, the hook paints it immediately and
 *   SKIPS the first client fetch — mirroring the useInboxIssues seed pattern.
 *   `refresh()` and any subsequent re-renders still hit `/api/inbox/search`.
 */
export function useMyInbox(initialData?: MyInboxData | null): UseMyInboxResult {
  const [data, setData] = useState<MyInboxData | null>(initialData ?? null);
  // When seeded we have data to paint, so we are not in a loading state.
  const [loading, setLoading] = useState(!initialData);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  // Skip the very first client fetch when SSR seeded us. Cleared after the
  // initial effect run so explicit refresh()/tick changes always refetch.
  const seeded = useRef<boolean>(Boolean(initialData));

  const refresh = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => {
    if (seeded.current) {
      seeded.current = false;
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);

    fetch('/api/inbox/search')
      .then(async (res) => {
        if (cancelled) return;
        if (res.status === 401) {
          const body = (await res.json().catch(() => null)) as { error?: unknown } | null;
          if (cancelled) return;
          setError(body?.error === 'no_github_token' ? 'no_github' : 'session_expired');
          setData(null);
          setLoading(false);
          return;
        }
        if (!res.ok) {
          setError('load_failed');
          setData(null);
          setLoading(false);
          return;
        }
        const body = (await res.json()) as MyInboxData;
        if (cancelled) return;
        setData({
          items: Array.isArray(body.items) ? body.items : [],
          total_count: body.total_count ?? 0,
          truncated: Boolean(body.truncated),
          source: body.source ?? 'fresh',
        });
        setLoading(false);
      })
      .catch(() => {
        if (cancelled) return;
        setError('load_failed');
        setData(null);
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [tick]);

  return { data, loading, error, refresh };
}
