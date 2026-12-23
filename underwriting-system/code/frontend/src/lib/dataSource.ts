// The D-01 seed-first / live-API switch (Plan 10-15).
//
// One seam swaps the WHOLE app between two data sources:
//   - VITE_SUS_DATA_SOURCE === 'live'  -> the data-bearing screens read the real NestJS
//     API (via the 10-08 typed client + TanStack Query).
//   - anything else (default, incl. 'seed') -> the screens read the customizable seed file
//     (src/seed/seedData.ts), so the app renders pixel-faithfully with no backend (the
//     default for testing + the visual-fidelity checkpoint).
//
// The seed shapes MIRROR the live API response shapes (10-03 + 10-08), so flipping the env
// var is a SOURCE change, never a SHAPE change — every screen's render code is identical in
// both modes. The live fetchers come from src/lib/api.ts; the seed objects from the seed file.

import { useQuery, type UseQueryOptions } from "@tanstack/react-query";
import * as seed from "@/seed/seedData";

/** The seed object map keyed by name. The keys the screens pass to useDataSource. */
const SEED_DATA = {
  dashboardSummary: seed.dashboardSummary,
  deals: seed.deals,
  dealProcessing: seed.dealProcessing,
  dealRecord: seed.dealRecord,
  discrepancies: seed.discrepancies,
  sendGates: seed.sendGates,
  merchantProfile: seed.merchantProfile,
  matches: seed.matches,
  offers: seed.offers,
  lenders: seed.lenders,
  settings: seed.settings,
} as const;

export type SeedKey = keyof typeof SEED_DATA;

/** True when the app should read the live API rather than the seed file. */
export function isLiveMode(): boolean {
  return (import.meta.env.VITE_SUS_DATA_SOURCE as string | undefined) === "live";
}

/** The current data-source mode, for display + tests. */
export function dataSourceMode(): "live" | "seed" {
  return isLiveMode() ? "live" : "seed";
}

/**
 * The shape every data-bearing screen consumes — a minimal slice of the TanStack Query
 * result so seed and live look identical to the caller.
 */
export interface DataResult<T> {
  data: T | undefined;
  isLoading: boolean;
  isError: boolean;
  source: "live" | "seed";
}

/**
 * Read a piece of screen data from the active source (D-01).
 *
 * Seed mode returns the seed object SYNCHRONOUSLY (no loading state) so the screens render
 * instantly for the visual sweep. Live mode delegates to TanStack Query with the matching
 * fetcher; the query is gated on live mode so seed sessions open no network calls.
 *
 * @param key     which seed object to fall back to (seed mode)
 * @param fetcher the live fetcher (api.ts) to call in live mode
 * @param options extra TanStack Query options (e.g. a queryKey suffix for per-deal reads)
 */
export function useDataSource<T>(
  key: SeedKey,
  fetcher: () => Promise<T>,
  options?: { queryKeySuffix?: readonly unknown[] } & Partial<
    Omit<UseQueryOptions<T>, "queryKey" | "queryFn">
  >,
): DataResult<T> {
  const live = isLiveMode();
  const { queryKeySuffix, ...queryOptions } = options ?? {};

  const query = useQuery<T>({
    queryKey: ["data-source", key, ...(queryKeySuffix ?? [])],
    queryFn: fetcher,
    // Only fetch in live mode; seed mode never opens a request.
    enabled: live,
    staleTime: 0,
    ...queryOptions,
  });

  if (!live) {
    // Seed mode: the typed seed object, synchronously, no loading/error.
    return {
      data: SEED_DATA[key] as unknown as T,
      isLoading: false,
      isError: false,
      source: "seed",
    };
  }

  return {
    data: query.data,
    isLoading: query.isLoading,
    isError: query.isError,
    source: "live",
  };
}
