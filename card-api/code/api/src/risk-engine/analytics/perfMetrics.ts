// Performance metrics — Beta 6 `_computePerfMetrics` + `_computeRolling`
// (lines 9605-9689). Pure compute returning all the values the perf dashboard
// cards + drawdown chart + rolling charts need.
//
// 1:1 port of `4. Code/risk-engine/backend/src/analytics/perfMetrics.js`
// (Phase 8 engine lift). This pure compute has no analog in the already-lifted
// `compute/` layer (which covers var/credit/concentration/sensitivity only), so
// it ports here alongside the analytics listener that consumes it.

const TRADING_DAYS = 252;

// Default rolling window (in days). Beta 6 module-scoped `_perfRollingWindow`.
export const DEFAULT_ROLLING_WINDOW = 20;

/**
 * Compute headline performance metrics from a series of day-close rows.
 * `dailyRows` is `sim.dailyRows`. Returns null when fewer than 2 rows.
 *
 * Drawdown reconciliation (Fix 4, backport of e57adbb): BOTH `maxDD` and
 * `currentDD` are measured over the SAME total-portfolio-MV series that
 * `dailyRows[].portfolioMV` (Beta-6 `closeMV`) carries and the underwater chart
 * plots. The cadence-tick handler in `analytics/listeners.ts` accumulates the
 * worst per-tick TOTAL-MV drawdown (`priorMaxDD`) and the latest live TOTAL-MV
 * current drawdown (`priorCurrentDD`) and passes them here:
 *   maxDD     = max(series maxDD, priorMaxDD, currentDD)   — running max
 *   currentDD = priorCurrentDD when finite (the live decline), else the
 *               day-close series currentDD (backward-compatible).
 * The `maxDD = max(…, currentDD)` fold guarantees `maxDD >= currentDD` at all
 * times. The day-close series alone can only observe troughs landing on a day
 * CLOSE, so an intraday dip that recovers before close is invisible to it —
 * folding the live values keeps both metrics monotonic + live. Both prior
 * values reset per run (see listeners.ts) and are pure over their inputs.
 *
 * @param priorMaxDD      session-accumulated running-max TOTAL-MV drawdown
 *                        (positive fraction); only ever RAISES maxDD.
 * @param priorCurrentDD  latest live TOTAL-MV current drawdown (positive
 *                        fraction); reported as currentDD when finite, else the
 *                        legacy day-close currentDD is kept (null default keeps
 *                        backward-compatible 3-arg callers unaffected).
 */
export function computePerfMetrics(
  dailyRows: Array<{ portfolioMV: number; calDate?: string }>,
  params: { benchmarkOn?: boolean; rfr?: number },
  benchDailyLogReturns: number[],
  priorMaxDD: number = 0,
  priorCurrentDD: number | null = null,
): any | null {
  if (!dailyRows || dailyRows.length < 2) return null;

  const N = dailyRows.length;
  const initMV = dailyRows[0].portfolioMV;
  const finalMV = dailyRows[N - 1].portfolioMV;
  const rfr = params.rfr ?? 0.05;

  // Daily log returns from the MV series.
  const pRets = new Array<number>(N - 1);
  for (let i = 1; i < N; i++)
    pRets[i - 1] = Math.log(dailyRows[i].portfolioMV / dailyRows[i - 1].portfolioMV);
  let pSum = 0;
  for (const r of pRets) pSum += r;
  const pMean = pSum / pRets.length;

  // Annualised return (CAGR — geometric annualisation).
  const totalReturn = (finalMV - initMV) / initMV;
  const annReturn = Math.pow(finalMV / initMV, TRADING_DAYS / N) - 1;

  // Annualised vol from sample variance of daily log returns.
  let pVarSum = 0;
  for (const r of pRets) pVarSum += (r - pMean) ** 2;
  const pVar = pVarSum / (pRets.length - 1);
  const annVol = Math.sqrt(pVar * TRADING_DAYS);

  // Downside vol (Sortino) — daily threshold = rfr / 252.
  const dailyRFR = rfr / TRADING_DAYS;
  const downside = pRets.filter((r) => r < dailyRFR);
  let dsVar = pVar; // fallback to total var if no downside days
  if (downside.length > 1) {
    let dsSum = 0;
    for (const r of downside) dsSum += (r - dailyRFR) ** 2;
    dsVar = dsSum / (downside.length - 1);
  }
  const annDownsideVol = Math.sqrt(dsVar * TRADING_DAYS);

  // Drawdown series (negative pct), max DD, current DD.
  let peak = -Infinity;
  let maxDD = 0;
  let currentDD = 0;
  const drawdownSeries = new Array<number>(N);
  for (let i = 0; i < N; i++) {
    const mv = dailyRows[i].portfolioMV;
    if (mv > peak) peak = mv;
    const dd = (peak - mv) / peak;
    if (dd > maxDD) maxDD = dd;
    currentDD = dd;
    drawdownSeries[i] = -(dd * 100); // negative percentage for underwater chart
  }

  // Reconcile with the session-accumulated live drawdown (same TOTAL-MV series
  // as `dailyRows[].portfolioMV`) — Fix 4, backport of e57adbb. `priorCurrentDD`,
  // when finite, is the live current decline and becomes the reported `currentDD`
  // so it survives the day-boundary recompute measured over the SAME series as
  // `maxDD` (the day-close series `currentDD` references the day-close peak, which
  // can lag the live all-time-high). `priorMaxDD` is the worst per-tick decline so
  // far. Both only ever RAISE `maxDD`; folding `currentDD` into `maxDD` guarantees
  // the `maxDD >= currentDD` invariant.
  if (Number.isFinite(priorCurrentDD as number)) currentDD = priorCurrentDD as number;
  if (Number.isFinite(priorMaxDD) && priorMaxDD > maxDD) maxDD = priorMaxDD;
  if (Number.isFinite(currentDD) && currentDD > maxDD) maxDD = currentDD;

  // Risk-adjusted ratios.
  const sharpe = annVol > 0 ? (annReturn - rfr) / annVol : null;
  const sortino = annDownsideVol > 0 ? (annReturn - rfr) / annDownsideVol : null;
  const calmar = maxDD > 0 ? annReturn / maxDD : null;

  // Market metrics (require benchmark on + ≥2 benchmark daily returns).
  let beta: number | null = null;
  let alpha: number | null = null;
  let ir: number | null = null;
  let te: number | null = null;
  let bmkAnnReturn: number | null = null;
  const bRets = benchDailyLogReturns ?? [];
  if (params.benchmarkOn && bRets.length >= 2) {
    const len = Math.min(pRets.length, bRets.length);
    const pR = pRets.slice(-len);
    const bR = bRets.slice(-len);

    let bSum = 0;
    for (const r of bR) bSum += r;
    const bMean = bSum / len;

    let bVarSum = 0;
    let covSum = 0;
    for (let i = 0; i < len; i++) {
      const dp = pR[i] - pMean;
      const db = bR[i] - bMean;
      bVarSum += db * db;
      covSum += dp * db;
    }
    const bVar = bVarSum / (len - 1);
    const cov = covSum / (len - 1);

    beta = bVar > 0 ? cov / bVar : null;

    let bRetSum = 0;
    for (const r of bR) bRetSum += r;
    bmkAnnReturn = Math.pow(Math.exp(bRetSum), TRADING_DAYS / len) - 1;

    alpha = beta != null ? annReturn - (rfr + beta * (bmkAnnReturn - rfr)) : null;

    // Tracking error / Information ratio.
    let exSum = 0;
    const excess = new Array<number>(len);
    for (let i = 0; i < len; i++) {
      excess[i] = pR[i] - bR[i];
      exSum += excess[i];
    }
    const exMean = exSum / len;
    let exVarSum = 0;
    for (const r of excess) exVarSum += (r - exMean) ** 2;
    const exVar = exVarSum / (len - 1);
    te = Math.sqrt(exVar * TRADING_DAYS);
    ir = te > 0 ? (annReturn - bmkAnnReturn) / te : null;
  }

  return {
    totalReturn,
    annReturn,
    annVol,
    maxDD,
    currentDD,
    sharpe,
    sortino,
    calmar,
    beta,
    alpha,
    ir,
    te,
    bmkAnnReturn,
    drawdownSeries,
    pRets, // exposed so the rolling computation can share it
  };
}

/**
 * Rolling Sharpe + Vol over a sliding window of `window` days.
 * Beta 6 `_computeRolling` (line 9675).
 */
export function computeRollingMetrics(
  pRets: number[],
  window: number,
  rfr: number,
  dailyRows: Array<{ calDate?: string }>,
): { sharpe: number[]; vol: number[]; dates: string[] } {
  const out: { sharpe: number[]; vol: number[]; dates: string[] } = {
    sharpe: [],
    vol: [],
    dates: [],
  };
  if (!pRets || pRets.length < window) return out;
  for (let i = window; i <= pRets.length; i++) {
    const slice = pRets.slice(i - window, i);
    let sum = 0;
    for (const r of slice) sum += r;
    const mean = sum / window;
    let vSum = 0;
    for (const r of slice) vSum += (r - mean) ** 2;
    const vari = vSum / (window - 1);
    const aVol = Math.sqrt(vari * TRADING_DAYS);
    const aRet = mean * TRADING_DAYS; // approximate annualised return over window
    out.sharpe.push(aVol > 0 ? (aRet - rfr) / aVol : 0);
    out.vol.push(aVol);
    out.dates.push(dailyRows?.[i]?.calDate ?? `D${i}`);
  }
  return out;
}
