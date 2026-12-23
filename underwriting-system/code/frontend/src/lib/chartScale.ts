// Shared logarithmic cash-flow bar scale (Underwriting "Revenue and reconciliation" chart).
//
// The chart shows one credits + debits bar pair per month, and months can differ by orders of
// magnitude (e.g. Feb $27k vs May $1.3M). A linear scale crushes the small month into a ~2% sliver;
// a per-month isolated scale loses the cross-month signal entirely (every month fills its own plot,
// so growth over time disappears). A shared LOGARITHMIC scale keeps both: the largest bar fills the
// plot, smaller months stay legible, and the rendered height still RISES with the actual cash flow so
// growth (or decline) over time reads at a glance. Equal ratios map to equal pixel gaps, so a near-
// equal credit/debit pair reads near-equal while a 10x month reads visibly taller than the one before.
//
// A minimum dynamic range (MIN_DECADES) keeps tightly-clustered months from being stretched apart:
// when every month is about the same size the bars sit together near the top (honest) instead of
// being blown out to fill the plot.
//
// The flip side of log compression is that the TWO bars WITHIN a month can be near-equal in size
// (e.g. May credits $1,310k vs debits $1,303k land within 0.1% of plot height), so you can't tell
// which is larger without reading the numbers. `pair` fixes that: the larger bar keeps its true log
// height (so cross-month growth still reads off the taller bars), and the smaller bar is dropped by a
// guaranteed MIN_PAIR_GAP so the larger one is always visibly larger. When a pair already differs by
// more than that, its real (larger) log gap is kept, so big differences aren't shrunk.

export interface BarScale {
  /** The largest value (top of the plot). */
  max: number;
  /** True when the data spans enough range (~5x+) that the log compression is actually doing work. */
  logScaled: boolean;
  /** Height percent (minVisible..maxBar) for a value on the shared log scale. */
  pct: (value: number) => number;
  /**
   * Heights for one month's [credits, debits] pair, returned in the SAME order as the arguments.
   * The larger value sits at its true log height; the smaller is dropped enough that the larger is
   * always visibly larger (close pairs are separated; already-distant pairs keep their real gap).
   * Equal values render at equal heights.
   */
  pair: (a: number, b: number) => [number, number];
}

/** Minimum log dynamic range (in decades) the plot spans, so similar months aren't stretched apart. */
const MIN_DECADES = 3;

/** Minimum height-% gap between a month's two bars, so the larger of credits/debits always reads clearly. */
export const MIN_PAIR_GAP = 7;

/**
 * Build a shared logarithmic vertical scale across every bar value (all months' credits + debits).
 *
 * The largest value maps to `maxBar`; smaller values fall off logarithmically, so a month an order of
 * magnitude smaller sits ~a third lower rather than collapsing to nothing. The plot spans at least
 * MIN_DECADES of range (more if the data is wider), which both keeps tiny months visible and stops
 * near-equal months from being exaggerated. Non-positive values render at 0.
 *
 * @param values every bar's value across all months
 * @param maxBar height % of the tallest bar (default 85, the design's plot fill)
 * @param minVisible smallest non-zero bar height % so a very small month never vanishes (default 8)
 */
export function logScale(values: number[], maxBar = 85, minVisible = 8): BarScale {
  const vals = values.filter((v) => Number.isFinite(v) && v > 0);
  const max = vals.length ? Math.max(...vals) : 1;
  const min = vals.length ? Math.min(...vals) : max;
  const rangeDecades = Math.log10(max / min); // 0 when every value is equal
  const decades = Math.max(MIN_DECADES, rangeDecades);
  const pct = (value: number) =>
    value <= 0
      ? 0
      : Math.max(
          minVisible,
          Math.min(maxBar, maxBar * (1 - (Math.log10(max) - Math.log10(value)) / decades)),
        );
  const pair = (a: number, b: number): [number, number] => {
    const ha = pct(a);
    const hb = pct(b);
    if (a <= 0 || b <= 0 || a === b) return [ha, hb]; // nothing to disambiguate
    const taller = Math.max(ha, hb);
    // Keep the real log gap when it's already clear; otherwise floor it so close pairs separate.
    const gap = Math.max(taller - Math.min(ha, hb), MIN_PAIR_GAP);
    const shorter = Math.max(minVisible, taller - gap);
    return a > b ? [taller, shorter] : [shorter, taller];
  };
  return {
    max,
    logScaled: rangeDecades > 0.7, // ~5x spread; below this the chart reads essentially linear
    pct,
    pair,
  };
}
