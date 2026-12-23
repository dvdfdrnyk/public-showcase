// Display formatters for the SUS screens (Plan 10-15).
//
// Design-prompt "Sample data rules": dollar figures use $ with commas in tables; headline
// stats use abbreviations like $61.2k. Dates are m/d strings already (the seed convention),
// so they pass through unchanged. All figures render with tabular-nums at the call site.

/** Money with a leading $ and thousands separators, no decimals: 61200 -> "$61,200". */
export function money(value: number): string {
  return `$${Math.round(value).toLocaleString("en-US")}`;
}

/** Money keeping cents: 40626.62 -> "$40,626.62". Used in the reconciliation math. */
export function moneyCents(value: number): string {
  return `$${value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** A signed money figure keeping cents: -1250 -> "-1,250.00" (the recon variance display). */
export function signedCents(value: number): string {
  return value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** Abbreviated headline figure: 61200 -> "$61.2k", 38400 -> "$38.4k". */
export function moneyShort(value: number): string {
  if (Math.abs(value) >= 1000) {
    const k = value / 1000;
    return `$${k.toFixed(1)}k`;
  }
  return `$${Math.round(value)}`;
}

/** A plain number capped at two decimals, no trailing zeros, with separators: 17.6667 -> "17.67", 18 -> "18", 0 -> "0". */
export function num(value: number): string {
  return value.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

/**
 * Length-aware money for chart axes/bar labels so a value never overflows its slot:
 *   < $100,000   -> the FULL value with separators ("$44,929")
 *   $100k–<$1m   -> "$123.46k"  (k, 2 decimals)
 *   >= $1,000,000 -> "$1.235m"  (m, 3 decimals)
 */
export function moneyAxis(value: number): string {
  const sign = value < 0 ? "-" : "";
  const abs = Math.abs(value);
  if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(3)}m`;
  if (abs >= 100_000) return `${sign}$${(abs / 1_000).toFixed(2)}k`;
  return `${sign}$${Math.round(abs).toLocaleString("en-US")}`;
}

/** A 0..1 ratio as a whole-number percent: 0.38 -> "38%". */
export function percent(ratio: number): string {
  return `${Math.round(ratio * 100)}%`;
}

/** A factor rate to two decimals: 1.32 -> "1.32". */
export function factor(value: number): string {
  return value.toFixed(2);
}

/** The seven seed status codes -> their human-readable label (the design-prompt chip text). */
export const STATUS_LABEL: Record<string, string> = {
  Processing: "Processing",
  NeedsReview: "Needs review",
  Matched: "Matched",
  Sent: "Sent",
  Funded: "Funded",
  Declined: "Declined",
  Flagged: "Flagged",
};

/**
 * Map a status CODE to the CHIP_TONES key used by the design's <Chip> (sus.tsx). Identical to the
 * code except "NeedsReview" -> "Needs Review" (the tone table is keyed by the spaced human label).
 * Use as: <Chip status={STATUS_CHIP_KEY[code]}>{STATUS_LABEL[code]}</Chip>.
 */
export const STATUS_CHIP_KEY: Record<string, string> = {
  Processing: "Processing",
  NeedsReview: "Needs Review",
  Matched: "Matched",
  Sent: "Sent",
  Funded: "Funded",
  Declined: "Declined",
  Flagged: "Flagged",
};
