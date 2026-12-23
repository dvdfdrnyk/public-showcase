// Live verdict hook (Phase 08-08, SPEC Req 4/5/7/12).
//
// Push-then-read over the DB-as-bus (08-06):
//   1. Subscribe to the SSE stream `GET /risk/stream` for `risk_updated` events
//      scoped to the cardholder (server filters by the bearer's userId).
//   2. On an event, invalidate the React-Query query that REST-reads the full
//      snapshot from `GET /risk/:userId`. The fresh read surfaces the new
//      verdict — credit limit, LTV, APR tier — within ~5s of the engine write.
//
// SSE auth is LOCKED to the Authorization HEADER (T-08-23): we use
// `@microsoft/fetch-event-source` because the native browser `EventSource`
// cannot set request headers, and a `?token=` URL query param would leak the
// bearer into server/proxy access logs (ASVS L1 V3). The token NEVER appears in
// the stream URL.
//
// Req 12 / D-14 (generic denial): the cardholder-facing API strips `reasonCodes`
// server-side (risk-read.controller.ts) and instead surfaces a single explicit
// `denied` boolean derived from the persisted reason codes (08 REVIEW CR-03).
// This hook reads that boolean directly — it never reads, stores, or exposes
// `reasonCodes`. The UI renders ONE generic "access denied" message with no rule
// detail.
//
// CR-03 (08 REVIEW): the previous client-side denial heuristic
// (`aprTier === 'unconnected_30pct' && creditLimitRecommendation === 0`) was
// DEAD CODE — no writer ever persists that magic shape (the engine floors
// connected limits at $1,000 and writes $1,500 for unconnected; the synthetic
// limit-0 hard-reject was returned only from GET /portfolio/summary and never
// persisted to the row GET /risk/:userId reads). Denial is now an explicit
// server-derived field that AGREES with the persisted denial shape.
import { useEffect, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { fetchEventSource } from "@microsoft/fetch-event-source";
import { API_BASE, authHeader, getBearerToken, getUserId } from "@/lib/apiConfig";

// APR tier → displayed annual rate (Req 5 flip ~30% → ~12% on connect).
const APR_DISPLAY: Record<string, string> = {
  connected_12pct: "~12%",
  unconnected_30pct: "~30%",
};

// Raw snapshot from GET /risk/:userId. We DELIBERATELY do not type/keep
// `reasonCodes` — they must never reach the cardholder (Req 12). `denied` is the
// explicit server-derived generic-denial flag (08 REVIEW CR-03).
interface RawVerdict {
  userId: string;
  aprTier: string;
  aprBps: number;
  creditLimitRecommendation: number;
  ltv: number | null;
  denied: boolean;
}

export interface Verdict {
  creditLimit: number | null;
  ltv: number | null;
  aprTier: string | null;
  aprBps: number | null;
  aprDisplay: string | null;
  isLoading: boolean;
  isError: boolean;
  /** Generic denial flag (Req 12) — no reason detail ever exposed. */
  isDenied: boolean;
}

function verdictQueryKey(userId: string | null) {
  return ["verdict", userId] as const;
}

async function fetchVerdict(userId: string): Promise<RawVerdict | null> {
  const res = await fetch(`${API_BASE}/risk/${encodeURIComponent(userId)}`, {
    headers: { ...authHeader() },
  });
  if (res.status === 404) return null; // no snapshot yet (e.g. brand-new user)
  if (!res.ok) throw new Error(`verdict read failed (${res.status})`);
  const json = (await res.json()) as RawVerdict & { reasonCodes?: unknown };
  // STRIP reasonCodes client-side (Req 12) — pick only the cardholder-safe fields.
  // `denied` is the explicit server-derived flag (CR-03); default false if a
  // legacy snapshot predates the field.
  return {
    userId: json.userId,
    aprTier: json.aprTier,
    aprBps: json.aprBps,
    creditLimitRecommendation: json.creditLimitRecommendation,
    ltv: json.ltv,
    denied: Boolean(json.denied),
  };
}

/**
 * Subscribe to the live verdict for the authenticated cardholder. Returns the
 * current verdict plus loading/denied flags. Safe to call when no API token is
 * configured (pure-mock session) — it simply stays in a non-loading empty state.
 */
export function useVerdict(): Verdict {
  const queryClient = useQueryClient();
  const userId = getUserId();
  const hasAuth = Boolean(getBearerToken() && userId);

  const query = useQuery({
    queryKey: verdictQueryKey(userId),
    queryFn: () => fetchVerdict(userId as string),
    enabled: hasAuth,
    staleTime: 0,
  });

  // SSE subscription — opens once while authenticated, re-reads on each event.
  const abortRef = useRef<AbortController | null>(null);
  useEffect(() => {
    if (!hasAuth) return;
    const controller = new AbortController();
    abortRef.current = controller;

    void fetchEventSource(`${API_BASE}/risk/stream`, {
      // Authorization HEADER — never a ?token= query param (T-08-23).
      headers: { ...authHeader() },
      signal: controller.signal,
      openWhenHidden: true,
      onmessage(ev) {
        // A `risk_updated` event (scoped server-side to this cardholder) means
        // a fresh verdict is persisted — invalidate so React Query re-reads it.
        if (!ev.data) return;
        void queryClient.invalidateQueries({ queryKey: verdictQueryKey(userId) });
      },
      onerror(err) {
        // Let fetch-event-source retry (do NOT throw — throwing aborts the
        // stream permanently; returning schedules a reconnect with backoff).
        return undefined as unknown as number | void;
      },
    }).catch(() => {
      // Initial connect failed — React Query polling/read still serves the
      // last verdict; the effect re-runs on auth change. No crash (D-09).
    });

    return () => controller.abort();
  }, [hasAuth, userId, queryClient]);

  const raw = query.data ?? null;
  const aprTier = raw?.aprTier ?? null;

  // Denial (Req 12 / CR-03): read the explicit server-derived `denied` flag.
  // We render ONE generic denial — no codes, no magic limit/tier sentinel.
  const isDenied = Boolean(raw?.denied);

  return {
    creditLimit: raw?.creditLimitRecommendation ?? null,
    ltv: raw?.ltv ?? null,
    aprTier,
    aprBps: raw?.aprBps ?? null,
    aprDisplay: aprTier ? (APR_DISPLAY[aprTier] ?? null) : null,
    isLoading: hasAuth && query.isLoading,
    isError: query.isError,
    isDenied,
  };
}

export { verdictQueryKey };
