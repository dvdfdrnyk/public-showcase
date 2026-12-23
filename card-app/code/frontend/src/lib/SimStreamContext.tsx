// Chart Stage 2 (S2-5): the cardholder's live-simulation feed.
//
// A single provider owns ONE poll + ONE SSE for the whole app so every consumer
// (OverlayGraph's chart append + usePortfolioData's headline verdict override)
// shares the same stream instead of each opening its own connection.
//
// Mechanism:
//   - Poll GET /portfolio/sim-state every 4s (React Query). This reliably tells
//     us whether a sim is ACTIVE (the operator flips the account to simulated-
//     time on the monitor) and carries the full forward segment as a fallback /
//     initial seed. start/stop are detected within one poll tick.
//   - While active, open the header-authenticated SSE GET /portfolio/sim-stream
//     (same fetchEventSource pattern as useVerdict's /risk/stream — native
//     EventSource can't send the Authorization header). It replays the
//     accumulated forward frames then pushes each new per-day 'verdict' frame.
//   - lifecycle(stopped)/sim_inactive are handled implicitly: the next poll
//     flips active=false, which closes the SSE and clears the forward segment.

import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useQuery } from "@tanstack/react-query";
import { fetchEventSource } from "@microsoft/fetch-event-source";
import { API_BASE, authHeader, getBearerToken, getUserId } from "@/lib/apiConfig";

/** Per-sim-day verdict frame — mirrors the backend SimVerdictFrame (S2-2). */
export interface SimVerdictFrame {
  day: number;
  simDate: string;
  mv: number;
  equityMV: number;
  creditLimit: number;
  smoothedCreditLimit: number;
  ltv: number | null;
  aprTier: string | null;
  aprBps: number | null;
}

/** Sub-day intraday point for the 1D view — mirrors the backend SimIntradayFrame (S3-5b). */
export interface SimIntradayFrame {
  kind: "intraday";
  day: number;
  ts: string;
  mv: number;
  equityMV: number;
  creditLimit: number;
  ltv: number | null;
}

const INTRADAY_CAP = 120;

interface SimStateResponse {
  active: boolean;
  sessionId: string | null;
  speed: number | null;
  day: number | null;
  latestVerdict: SimVerdictFrame | null;
  forward: SimVerdictFrame[];
  intraday: SimIntradayFrame[];
}

export interface SimStreamValue {
  /** Whether the account is currently in simulated-time mode. */
  active: boolean;
  /** Ordered (by day) forward verdict frames — the projected chart segment. */
  forward: SimVerdictFrame[];
  /** Sub-day intraday points (rolling ~24h window) — drives the 1D view. */
  intraday: SimIntradayFrame[];
  /** Most recent forward frame (drives the live headline), or null. */
  latestVerdict: SimVerdictFrame | null;
  /** Current sim speed multiplier, or null. */
  speed: number | null;
}

const EMPTY: SimStreamValue = { active: false, forward: [], intraday: [], latestVerdict: null, speed: null };

const SimStreamContext = createContext<SimStreamValue>(EMPTY);

/** Merge a frame into the series by day (replace same-day, else append; keep sorted). */
function mergeByDay(prev: SimVerdictFrame[], frame: SimVerdictFrame): SimVerdictFrame[] {
  const idx = prev.findIndex((f) => f.day === frame.day);
  const next = idx >= 0 ? prev.slice() : [...prev, frame];
  if (idx >= 0) next[idx] = frame;
  return next.sort((a, b) => a.day - b.day);
}

/** Append an intraday point, dedup by ts (replay-safe), keep sorted + capped. */
function mergeIntraday(prev: SimIntradayFrame[], point: SimIntradayFrame): SimIntradayFrame[] {
  if (prev.some((p) => p.ts === point.ts)) return prev;
  const next = [...prev, point].sort((a, b) => a.ts.localeCompare(b.ts));
  return next.length > INTRADAY_CAP ? next.slice(next.length - INTRADAY_CAP) : next;
}

async function fetchSimState(): Promise<SimStateResponse> {
  const res = await fetch(`${API_BASE}/portfolio/sim-state`, { headers: { ...authHeader() } });
  if (!res.ok) throw new Error(`sim-state read failed (${res.status})`);
  return (await res.json()) as SimStateResponse;
}

export function SimStreamProvider({ children }: { children: ReactNode }) {
  const userId = getUserId();
  const hasAuth = !!getBearerToken() && !!userId;
  const [forward, setForward] = useState<SimVerdictFrame[]>([]);
  const [intraday, setIntraday] = useState<SimIntradayFrame[]>([]);
  const abortRef = useRef<AbortController | null>(null);

  const { data: state } = useQuery({
    queryKey: ["sim-state", userId],
    queryFn: fetchSimState,
    enabled: hasAuth,
    refetchInterval: 4000, // detect activation + provide fallback/catch-up; cheap
    staleTime: 0,
  });

  const polledActive = state?.active ?? false;
  // Capture the latest poll's forward + intraday as the SSE seed without
  // retriggering the effect every 4s (which would reopen the stream).
  const seedRef = useRef<SimVerdictFrame[]>([]);
  seedRef.current = state?.forward ?? [];
  const intradaySeedRef = useRef<SimIntradayFrame[]>([]);
  intradaySeedRef.current = state?.intraday ?? [];

  useEffect(() => {
    if (!hasAuth || !polledActive) {
      abortRef.current?.abort();
      abortRef.current = null;
      if (!polledActive) {
        setForward([]);
        setIntraday([]);
      }
      return;
    }

    // Seed immediately from the poll so the chart has the forward + intraday
    // segments before the SSE replay arrives.
    setForward((prev) => (prev.length ? prev : seedRef.current));
    setIntraday((prev) => (prev.length ? prev : intradaySeedRef.current));

    const controller = new AbortController();
    abortRef.current = controller;
    void fetchEventSource(`${API_BASE}/portfolio/sim-stream`, {
      headers: { ...authHeader() },
      signal: controller.signal,
      openWhenHidden: true,
      onmessage(ev) {
        if (!ev.data) return;
        if (ev.event === "verdict") {
          try {
            setForward((prev) => mergeByDay(prev, JSON.parse(ev.data) as SimVerdictFrame));
          } catch {
            /* ignore a malformed frame */
          }
        } else if (ev.event === "sim-intraday") {
          try {
            setIntraday((prev) => mergeIntraday(prev, JSON.parse(ev.data) as SimIntradayFrame));
          } catch {
            /* ignore a malformed frame */
          }
        }
      },
      onerror() {
        // Let fetch-event-source retry; never throw (keeps the poll-driven
        // fallback intact). Returning undefined = default backoff retry.
        return undefined as unknown as number | void;
      },
    }).catch(() => {
      /* initial connect failed — the poll still drives state */
    });

    return () => controller.abort();
  }, [hasAuth, polledActive, userId]);

  const value: SimStreamValue = {
    active: polledActive,
    forward: forward.length ? forward : state?.forward ?? [],
    intraday: intraday.length ? intraday : state?.intraday ?? [],
    latestVerdict:
      (forward.length ? forward[forward.length - 1] : state?.latestVerdict) ?? null,
    speed: state?.speed ?? null,
  };

  return <SimStreamContext.Provider value={value}>{children}</SimStreamContext.Provider>;
}

export function useSimStream(): SimStreamValue {
  return useContext(SimStreamContext);
}
