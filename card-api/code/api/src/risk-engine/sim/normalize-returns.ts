// Coerce a transport-shaped historical-returns field into a plain number[] (or
// null). The frontend stores per-position returns as a Float64Array; depending
// on the path they can arrive over JSON as a plain array OR as the
// Float64Array-serialized object form (`{"0":x,"1":y,…}`). Anything shorter than
// 2 finite observations is treated as "no data" (pearson / histVaR need len ≥ 2).
//
// Ported from the v1 backend analytics/correlation.js normalizeReturns. Used by
// the 2026-06-18 reconstruction to honor CUSTOM CSV-uploaded returns: a position
// that carries its own series (CSV upload, which the frontend still ships) wins
// over the by-ticker market-data fetch; ticker-fetched positions ship nothing
// and are reconstructed server-side.
export function normalizeReturns(raw: unknown): number[] | null {
  if (raw == null) return null;
  let arr: unknown[];
  if (Array.isArray(raw)) {
    arr = raw;
  } else if (typeof raw === 'object') {
    // Float64Array-serialized-as-object: preserve numeric-key order.
    arr = Object.keys(raw as Record<string, unknown>)
      .filter((k) => /^\d+$/.test(k))
      .sort((a, b) => Number(a) - Number(b))
      .map((k) => (raw as Record<string, unknown>)[k]);
  } else {
    return null;
  }
  const nums = arr.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  return nums.length >= 2 ? nums : null;
}
