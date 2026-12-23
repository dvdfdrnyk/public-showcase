// Portfolio volatility helpers — extracted from lib/math/volatility.js as
// part of Phase D.3b (the broader lib/math/ directory deletes with the rest
// of the in-tree backend lift). These two functions stay frontend because
// `lib/portfolio/generation.js:computeGeneratedVolRange` calls them
// synchronously during the GeneratePortfolioModal preview ("Generated
// portfolio vol: 12-15%"). Per-keystroke round-trip to backend would
// regress the UX, so the pure math lives here — same precedent as D.3a's
// lib/utils/{svg, ltvTiers}.js extracts.
//
// Beta 6 source: line 6332 (portVol with explicit rho), line 4358
// (portVolSubperiod). Note: blendedVol is intentionally NOT extracted —
// no surviving frontend consumer; backend owns the realised-vs-historical
// blend during sim.

const TRADING_DAYS_PER_YEAR = 252;

/**
 * Portfolio volatility (annualised) given position weights, per-position
 * volatilities, and an N×N correlation matrix. If `corrMat` is null, the
 * `fallbackRho` parameter applies pairwise.
 *
 * Beta 6 line 6332 (rho now an explicit parameter).
 */
export function portVol(weights, sigmas, corrMat, fallbackRho) {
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
 * Portfolio vol computed from a *subperiod* of historical log returns —
 * Beta 6 _portVolSubperiod (line 4358). Used by the Generate Portfolio modal
 * to display a vol range across full and 1-year lookbacks.
 *
 * @param {Array<{ticker:string, vol?:number}>} positions
 * @param {number[]} weights
 * @param {number} nObs                       number of trailing observations
 * @param {(ticker:string) => number[]|null} getLogReturns
 * @param {number[][] | null} corrMat
 * @param {number} fallbackRho
 */
export function portVolSubperiod(positions, weights, nObs, getLogReturns, corrMat, fallbackRho) {
  const sigmas = positions.map(pos => {
    const logRets = getLogReturns(pos.ticker);
    if (!logRets) return pos.vol ?? 0.25;
    const sub = logRets.slice(-nObs);
    let mean = 0;
    for (let i = 0; i < sub.length; i++) mean += sub[i];
    mean /= sub.length;
    let variance = 0;
    for (let i = 0; i < sub.length; i++) variance += (sub[i] - mean) ** 2;
    variance /= (sub.length - 1);
    return Math.sqrt(variance * TRADING_DAYS_PER_YEAR);
  });
  return portVol(weights, sigmas, corrMat, fallbackRho);
}
