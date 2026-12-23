'use client';

/**
 * useTimelineItems — list + refresh hook for the PC-05 Timeline (Phase 20,
 * Plan 20-02). A thin variant of `useInboxIssues` that requests the Plan 20-01
 * frontmatter-enriched branch of the inbox route so each item carries its
 * parsed `estimated_time` + `rollup` state (needed for the per-row estimate
 * column and the scope-at-a-glance aggregate).
 *
 * Mirrors the SSR-then-refresh pattern: the page SSRs an initial list and
 * hands it in as `initial`; this hook seeds `items` so the first paint needs
 * no client fetch. State changes (open ↔ closed ↔ all) and explicit
 * `refresh()` calls re-fetch with `&include=frontmatter`.
 *
 * LM8: browser-side ONLY hits the Plan 20-01 route — never Octokit directly.
 * The frontmatter enrichment happens server-side inside the lib-gate.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { InboxIssue } from '@/hooks/useInboxIssues';
import type { EstimateValue } from '@/lib/inbox/rollup';

/**
 * A timeline row: the inbox issue summary plus the frontmatter-derived estimate
 * fields surfaced by the `?include=frontmatter` route branch (Plan 20-01's
 * `IssueSummaryWithEstimate`). `estimated_time` is the typed `manual` tier;
 * `rollup` marks parent rows as auto-summed vs manually pinned.
 */
export type TimelineItem = InboxIssue & {
  estimated_time?: EstimateValue;
  rollup?: 'auto' | 'manual';
  /** Actual time recorded at close. */
  actual_time?: { value: number; unit: 'hours' | 'days' | 'weeks' | 'months' };
  /** Sub-issue numbers: a parent shows the sum of its children. */
  sub_issue_numbers?: number[];
};

export interface TimelineListResponse {
  items: TimelineItem[];
  total: number;
}

interface UseTimelineItemsArgs {
  project_id: string;
  state: 'open' | 'closed' | 'all';
  initial?: TimelineListResponse;
}

interface UseTimelineItemsResult {
  items: TimelineItem[];
  total: number;
  isLoading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
}

export function useTimelineItems({
  project_id,
  state,
  initial,
}: UseTimelineItemsArgs): UseTimelineItemsResult {
  const [items, setItems] = useState<TimelineItem[]>(initial?.items ?? []);
  const [total, setTotal] = useState<number>(initial?.total ?? 0);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Whether the seeded `initial` data still matches the current `state`. The
  // first effect run for the initial state skips the fetch (SSR data is
  // already in hand); switching state away invalidates the seed.
  const seededState = useRef<string | null>(initial ? state : null);

  const refresh = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/projects/${project_id}/inbox?state=${state}&include=frontmatter&per_page=100`,
      );
      if (!res.ok) {
        setError(`timeline_fetch_failed_${res.status}`);
        return;
      }
      const data = (await res.json()) as TimelineListResponse;
      setItems(data.items ?? []);
      setTotal(data.total ?? (data.items?.length ?? 0));
    } catch {
      setError('timeline_fetch_network_error');
    } finally {
      setIsLoading(false);
    }
  }, [project_id, state]);

  useEffect(() => {
    // Skip the very first fetch when SSR seeded this exact state.
    if (seededState.current === state) {
      seededState.current = null;
      return;
    }
    void refresh();
  }, [state, refresh]);

  return { items, total, isLoading, error, refresh };
}
