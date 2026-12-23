// Live deal-status hook (Plan 10-08, D-02). Mirrors standard-card useVerdict.ts 1:1.
//
// Push-then-read over the DB-as-bus (10-08 SSE emit side, D-07):
//   1. Subscribe to the SSE stream `GET /deals/stream` for `deal_updated` /
//      `file_parsed` events scoped to the bearer's org (the server filters by the
//      JWT's orgId — useDealStream never sends an org/deal in the URL).
//   2. On an event, invalidate the React-Query query that REST-reads the full deal
//      snapshot from `GET /deals/:id`. The fresh read surfaces the new parse
//      status / reconciliation / canonical results. The SSE event is an
//      INVALIDATION SIGNAL, not a data carrier (D-02) — it carries no row data.
//
// SSE auth is LOCKED to the Authorization HEADER (T-10-39): we use
// `@microsoft/fetch-event-source` because the native browser `EventSource` cannot
// set request headers, and a `?token=` URL query param would leak the bearer into
// server/proxy access logs. The token NEVER appears in the stream URL.
//
// Graceful degradation (D-02): `onerror` RETURNS (does not throw) so
// fetch-event-source schedules a reconnect with backoff; throwing would abort the
// stream permanently. If the initial connect fails, the `.catch` swallows it and
// React Query still serves the last REST read — a dropped stream falls back to the
// snapshot, never a crash.

import { useEffect, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { fetchEventSource } from "@microsoft/fetch-event-source";
import { API_BASE, authHeader, hasAuth as hasAuthToken } from "./apiConfig";
import { fetchDeal } from "./api";
import type { DealProcessing } from "@/seed/seedData";

/** Stable query key for one deal's snapshot. */
export function dealQueryKey(dealId: string | null) {
  return ["deal", dealId] as const;
}

export interface DealStream {
  deal: DealProcessing | null;
  isLoading: boolean;
  isError: boolean;
}

/**
 * Subscribe to the live snapshot for one deal. Returns the current deal plus
 * loading/error flags. Safe to call with no token (pure-seed session) — it stays
 * in a non-loading empty state and opens no stream.
 */
export function useDealStream(dealId: string | null): DealStream {
  const queryClient = useQueryClient();
  const authed = hasAuthToken() && Boolean(dealId);

  const query = useQuery({
    queryKey: dealQueryKey(dealId),
    queryFn: () => fetchDeal(dealId as string),
    enabled: authed,
    // staleTime 0 so each SSE-driven invalidation forces a genuinely fresh read
    // (the snapshot, not a cached copy) — the heart of push-then-read (D-02).
    staleTime: 0,
  });

  // SSE subscription — opens once while authenticated, re-reads on each event.
  const abortRef = useRef<AbortController | null>(null);
  useEffect(() => {
    if (!authed) return;
    const controller = new AbortController();
    abortRef.current = controller;

    void fetchEventSource(`${API_BASE}/deals/stream`, {
      // Authorization HEADER — never a ?token= query param (T-10-39).
      headers: { ...authHeader() },
      signal: controller.signal,
      openWhenHidden: true,
      onmessage(ev) {
        // A `deal_updated` / `file_parsed` event (scoped server-side to this org)
        // means a fresh snapshot is persisted — invalidate so React Query re-reads
        // it. The event payload is an invalidation signal; we never read row data
        // off it (D-02).
        if (!ev.data) return;
        void queryClient.invalidateQueries({ queryKey: dealQueryKey(dealId) });
      },
      onerror() {
        // Let fetch-event-source retry (do NOT throw — throwing aborts the stream
        // permanently; returning schedules a reconnect with backoff).
        return undefined as unknown as number | void;
      },
    }).catch(() => {
      // Initial connect failed — React Query still serves the last REST read; the
      // effect re-runs on auth/deal change. No crash (graceful fallback, D-02).
    });

    return () => controller.abort();
  }, [authed, dealId, queryClient]);

  return {
    deal: query.data ?? null,
    isLoading: authed && query.isLoading,
    isError: query.isError,
  };
}
