// Portfolio volatility + per-position blended (realised + historical) vol.
// Ports 4. Code/risk-engine/frontend/src/lib/math/volatility.js verbatim (TS).
// Beta-6 source: lines 6328-6345 (portVol), 6492-6504 (blendedVol),
// 4358-4368 (portVolSubperiod).

const TRADING_DAYS_PER_YEAR = 252;

// Beta-6 12d.4 — blendedVol parameters.
const BLEND_LOOKBACK_DAYS = 20; // need ≥20 daily returns to start blending
const BLEND_SIM_WEIGHT = 0.4; // 40% realised, 60% historical from day 20

/**
 * Portfolio volatility (annualised) given position weights, per-position
 * volatilities, and an N×N correlation matrix. If `corrMat` is null, the
 * `fallbackRho` parameter applies pairwise. Beta-6 line 6332.
 */
export function portVol(
  weights: number[],
  sigmas: number[],
  corrMat: number[][] | null,
  fallbackRho: number,
): number {
  const n = weights.length;
  if (!n) return 0;
  if (n === 1) return sigmas[0];
  let variance = 0;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const rij = corrMat ? corrMat[i][j] : fallbackRho;
      variance += weights[i] * weights[j] * sigmas[i] * sigmas[j] * rij;
    }
  }
  return Math.sqrt(Math.max(0, variance));
}

/**
 * Blended volatility for one position — Beta-6 _blendedVol (line 6495).
 * For the first 19 simulated days, returns histVol unchanged. From day 20
 * onward, mixes 40% realised vol (from trailing 20 daily log returns) with
 * 60% historical.
 */
export function blendedVol(histVol: number, dailyLogReturns?: number[]): number {
  if (!dailyLogReturns || dailyLogReturns.length < BLEND_LOOKBACK_DAYS) {
    return histVol;
  }
  const last = dailyLogReturns.slice(-BLEND_LOOKBACK_DAYS);
  const n = last.length;
  let mean = 0;
  for (let i = 0; i < n; i++) mean += last[i];
  mean /= n;
  let variance = 0;
  for (let i = 0; i < n; i++) variance += (last[i] - mean) ** 2;
  variance /= n - 1;
  const simVol = Math.sqrt(variance * TRADING_DAYS_PER_YEAR);
  return BLEND_SIM_WEIGHT * simVol + (1 - BLEND_SIM_WEIGHT) * histVol;
}

/**
 * Portfolio vol computed from a *subperiod* of historical log returns.
 * Beta-6 _portVolSubperiod (line 4358).
 */
export function portVolSubperiod(
  positions: Array<{ ticker: string; vol?: number }>,
  weights: number[],
  nObs: number,
  getLogReturns: (ticker: string) => number[] | null,
  corrMat: number[][] | null,
  fallbackRho: number,
): number {
  const sigmas = positions.map((pos) => {
    const logRets = getLogReturns(pos.ticker);
    if (!logRets) return pos.vol ?? 0.25;
    const sub = logRets.slice(-nObs);
    let mean = 0;
    for (let i = 0; i < sub.length; i++) mean += sub[i];
    mean /= sub.length;
    let variance = 0;
    for (let i = 0; i < sub.length; i++) variance += (sub[i] - mean) ** 2;
    variance /= sub.length - 1;
    return Math.sqrt(variance * TRADING_DAYS_PER_YEAR);
  });
  return portVol(weights, sigmas, corrMat, fallbackRho);
}
