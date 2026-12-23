// Real portfolio chart hook (Phase 08 resume — Step 3 / Chart Stage 1).
//
// Reads the REAL historical value curve from GET /portfolio/chart (reconstructed
// server-side from holdings × market-data closes) so OverlayGraph can plot real
// data instead of the bundled mock CSV. Same auth model as useVerdict; safe
// no-op without a token. `hasRealChart` gates the swap — empty (unconnected / no
// priceable holdings) falls back to the mock chart.
import { useQuery } from "@tanstack/react-query";
import { API_BASE, authHeader, getBearerToken, getUserId } from "@/lib/apiConfig";
import type { ChartPoint, TimeFrame } from "@/lib/mockData";

export type ChartSeries = Record<TimeFrame, ChartPoint[]>;

async function fetchChart(): Promise<ChartSeries> {
  const res = await fetch(`${API_BASE}/portfolio/chart`, { headers: { ...authHeader() } });
  if (!res.ok) throw new Error(`chart read failed (${res.status})`);
  return (await res.json()) as ChartSeries;
}

export function usePortfolioChart() {
  const userId = getUserId();
  const hasAuth = Boolean(getBearerToken() && userId);

  const query = useQuery({
    queryKey: ["portfolio-chart", userId],
    queryFn: fetchChart,
    enabled: hasAuth,
    staleTime: 60_000,
  });

  const data = query.data;
  // Real chart is usable only when the server returned a non-empty series.
  const hasRealChart = Boolean(data && Array.isArray(data.ALL) && data.ALL.length > 0);

  return {
    chartData: data,
    hasRealChart,
    isLoading: hasAuth && query.isLoading,
    isError: query.isError,
  };
}
