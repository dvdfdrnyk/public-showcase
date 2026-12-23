// Real holdings hook (Phase 08 resume — Step 3).
//
// Reads the cardholder's REAL Plaid-ingested holdings from GET /portfolio/holdings
// so the Invest page can render real positions + allocation instead of the mock
// dataset. Mirrors useVerdict's auth model: bearer in the Authorization header,
// safe no-op when no token is configured (pure-mock session).
//
// Per-position %-over-time would need per-ticker historical series (the chart
// endpoint aggregates to portfolio level), so Stage 1 surfaces a cost-basis total
// return per position instead; timeframe-coupled per-position % is a follow-up.
import { useQuery } from "@tanstack/react-query";
import { API_BASE, authHeader, getBearerToken, getUserId } from "@/lib/apiConfig";

interface RawHolding {
  quantity: string | number;
  institutionValue: string | number | null;
  institutionPrice: string | number | null;
  costBasis: string | number | null;
  plaidItemId: string;
  plaidAccountId: string;
  security: { tickerSymbol: string | null; name: string | null; type: string | null };
  item: { itemId: string; institutionName: string | null };
}

export interface RealPosition {
  symbol: string;
  name: string;
  shares: number;
  value: number;
  costBasis: number | null;
  /** Total return vs cost basis, % (0 when no cost basis). */
  returnPct: number;
  brokerage: string;
  itemId: string;
  type: string;
}

function num(v: string | number | null | undefined): number {
  return v == null ? 0 : Number(v);
}

async function fetchHoldings(): Promise<RawHolding[]> {
  const res = await fetch(`${API_BASE}/portfolio/holdings`, { headers: { ...authHeader() } });
  if (!res.ok) throw new Error(`holdings read failed (${res.status})`);
  return (await res.json()) as RawHolding[];
}

export function useHoldings() {
  const userId = getUserId();
  const hasAuth = Boolean(getBearerToken() && userId);

  const query = useQuery({
    queryKey: ["holdings", userId],
    queryFn: fetchHoldings,
    enabled: hasAuth,
    staleTime: 30_000,
  });

  const positions: RealPosition[] = (query.data ?? []).map((h) => {
    const value = num(h.institutionValue);
    const costBasis = h.costBasis == null ? null : num(h.costBasis);
    const returnPct = costBasis && costBasis > 0 ? ((value - costBasis) / costBasis) * 100 : 0;
    return {
      symbol: h.security.tickerSymbol ?? h.security.name ?? "—",
      name: h.security.name ?? h.security.tickerSymbol ?? "—",
      shares: num(h.quantity),
      value,
      costBasis,
      returnPct,
      brokerage: h.item?.institutionName ?? "—",
      itemId: h.item?.itemId ?? h.plaidItemId,
      type: h.security.type ?? "equity",
    };
  });

  return {
    positions,
    /** True only when the live read returned at least one holding. */
    hasRealHoldings: positions.length > 0,
    isLoading: hasAuth && query.isLoading,
    isError: query.isError,
  };
}
