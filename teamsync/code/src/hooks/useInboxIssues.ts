'use client';

/**
 * useInboxIssues — list + refresh hook for project-scoped Issues
 * (Phase 17 PC-03, Plan 17-05).
 *
 * Mirrors the SSR-then-refresh pattern used across the v2 surface: the page
 * SSRs an initial list via the `/inbox` route fetcher and hands it in as
 * `initial`; this hook seeds `items` from `initial` so the first paint needs
 * no client fetch. State changes (open ↔ closed) and explicit `refresh()`
 * calls re-fetch `/api/projects/{id}/inbox?state=...`.
 *
 * LM8: browser-side ONLY hits the Plan 17-03 route — never Octokit directly.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { HasDueDate } from '@/lib/inbox/due-date';

/**
 * Normalized Issue summary shape returned by GET /api/projects/[id]/inbox.
 * Mirrors `IssueSummary` in `@/lib/inbox/issues` (kept in sync at the type
 * level — the route is a Next.js Route Handler with no exported shape).
 */
export interface InboxIssue {
  issue_number: number;
  state: 'open' | 'closed';
  title: string;
  html_url: string;
  id: number;
  labels: Array<{ name: string; color?: string }>;
  assignees: Array<{ login: string; avatar_url?: string }>;
  created_at: string;
  updated_at: string;
  closed_at: string | null;
  /** Present on the detail GET; parsed YAML frontmatter from the Issue body. */
  frontmatter?: Record<string, unknown>;
  body?: string;
}

export interface InboxListResponse {
  items: InboxIssue[];
  total: number;
}

interface UseInboxIssuesArgs {
  project_id: string;
  state: 'open' | 'closed' | 'all';
  initial?: InboxListResponse;
}

interface UseInboxIssuesResult {
  items: InboxIssue[];
  total: number;
  isLoading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  /**
   * Show a just-created issue IMMEDIATELY, ahead of the server list. GitHub's
   * issues LIST endpoint is eventually consistent (lags a few seconds after a
   * create), so a plain refresh right after create would return the pre-create
   * list. The optimistic entry is reconciled away automatically once a refresh
   * returns the real issue.
   */
  addOptimistic: (issue: InboxIssue) => void;
  /**
   * E-13: optimistically merge a partial patch into an already-listed issue
   * (e.g. an inline due-date edit) so the row updates in place — and, because
   * `items` gets a new reference, any active sort (InboxPanel's due-date sort)
   * re-runs. Analogous to `addOptimistic`: the patch is held in a ref and
   * re-applied on refresh until the (eventually-consistent) list endpoint
   * reflects it, so a concurrent refresh can't clobber the edit. Pass the prior
   * value back through this same call to roll back a failed write.
   */
  updateOptimistic: (
    issueNumber: number,
    patch: Partial<InboxIssue & HasDueDate>,
  ) => void;
}

export function useInboxIssues({
  project_id,
  state,
  initial,
}: UseInboxIssuesArgs): UseInboxIssuesResult {
  const [items, setItems] = useState<InboxIssue[]>(initial?.items ?? []);
  const [total, setTotal] = useState<number>(initial?.total ?? 0);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Whether the seeded `initial` data still matches the current `state`. The
  // first effect run for the initial state skips the fetch (we already have
  // SSR data); switching state away invalidates the seed and forces a fetch.
  const seededState = useRef<string | null>(initial ? state : null);

  // Optimistic issues created this session that the (eventually-consistent)
  // GitHub list endpoint may not return yet. Kept in a ref so refresh() can
  // reconcile: an entry is dropped once the fetched list includes its number.
  const optimisticRef = useRef<InboxIssue[]>([]);

  // E-13: optimistic in-place patches (keyed by issue number) for edits to
  // already-listed issues — e.g. inline due-date changes. Held in a ref so
  // refresh() can re-apply a still-pending patch (the list endpoint lags the
  // issue-body write) and drop it once the fetched row already reflects it.
  const pendingUpdatesRef = useRef<Map<number, Partial<InboxIssue & HasDueDate>>>(
    new Map(),
  );

  const refresh = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/projects/${project_id}/inbox?state=${state}&per_page=100`,
      );
      if (!res.ok) {
        setError(`inbox_fetch_failed_${res.status}`);
        return;
      }
      const data = (await res.json()) as InboxListResponse;
      const fetched = data.items ?? [];
      // Reconcile: drop any optimistic entry the server now returns.
      const fetchedNums = new Set(fetched.map((i) => i.issue_number));
      optimisticRef.current = optimisticRef.current.filter(
        (o) => !fetchedNums.has(o.issue_number),
      );
      // E-13: reconcile optimistic in-place patches. Drop a pending patch once
      // the fetched row already reflects every patched key; otherwise re-apply
      // it below so this refresh doesn't clobber an edit the (eventually-
      // consistent) list endpoint hasn't caught up to yet.
      for (const [num, patch] of pendingUpdatesRef.current) {
        const row = fetched.find((f) => f.issue_number === num) as
          | (InboxIssue & Record<string, unknown>)
          | undefined;
        if (!row) continue; // not in this (state-filtered) list — keep pending
        const reflected = Object.keys(patch).every(
          (k) => row[k] === (patch as Record<string, unknown>)[k],
        );
        if (reflected) pendingUpdatesRef.current.delete(num);
      }
      const patchedFetched = fetched.map((f) => {
        const patch = pendingUpdatesRef.current.get(f.issue_number);
        return patch ? ({ ...f, ...patch } as InboxIssue) : f;
      });
      // Keep still-pending optimistic issues (matching this list's state) on top.
      const pending = optimisticRef.current.filter(
        (o) => state === 'all' || o.state === state,
      );
      setItems([...pending, ...patchedFetched]);
      setTotal((data.total ?? fetched.length) + pending.length);
    } catch {
      setError('inbox_fetch_network_error');
    } finally {
      setIsLoading(false);
    }
  }, [project_id, state]);

  const addOptimistic = useCallback((issue: InboxIssue) => {
    optimisticRef.current = [
      issue,
      ...optimisticRef.current.filter((o) => o.issue_number !== issue.issue_number),
    ];
    setItems((prev) => [
      issue,
      ...prev.filter((i) => i.issue_number !== issue.issue_number),
    ]);
    setTotal((t) => t + 1);
  }, []);

  const updateOptimistic = useCallback(
    (issueNumber: number, patch: Partial<InboxIssue & HasDueDate>) => {
      // Accumulate successive edits into one pending patch; refresh() drops it
      // once every patched key is reflected by the server row.
      const prev = pendingUpdatesRef.current.get(issueNumber) ?? {};
      pendingUpdatesRef.current.set(issueNumber, { ...prev, ...patch });
      // Reflect immediately in the live list…
      setItems((items) =>
        items.map((i) =>
          i.issue_number === issueNumber ? ({ ...i, ...patch } as InboxIssue) : i,
        ),
      );
      // …and in any still-pending optimistic-create entry, so a later refresh
      // that re-seeds from optimisticRef carries the edit too.
      optimisticRef.current = optimisticRef.current.map((o) =>
        o.issue_number === issueNumber ? ({ ...o, ...patch } as InboxIssue) : o,
      );
    },
    [],
  );

  useEffect(() => {
    // Skip the very first fetch when SSR seeded this exact state.
    if (seededState.current === state) {
      seededState.current = null;
      return;
    }
    void refresh();
  }, [state, refresh]);

  return { items, total, isLoading, error, refresh, addOptimistic, updateOptimistic };
}
