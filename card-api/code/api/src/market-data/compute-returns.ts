// Ports refactor-v1's log-return / drift / vol math
// (4. Code/risk-engine/backend/src/utils/computeReturns.js).
// Beta-6 ref: SBLOC_Portfolio_Risk_Engine_Beta_6.html lines 3167-3173.
// Annualisation uses 252 trading days — matches Beta 6 + frontend lib/risk/var.js.

const TRADING_DAYS = 252;

export interface ReturnsResult {
  drift: number;
  vol: number;
  logReturns: number[];
}

export function computeReturns(closes: number[]): ReturnsResult {
  const logReturns: number[] = [];
  for (let i = 1; i < closes.length; i++) {
    logReturns.push(Math.log(closes[i] / closes[i - 1]));
  }
  const n = logReturns.length;
  const mu = logReturns.reduce((s, v) => s + v, 0) / n;
  const variance = logReturns.reduce((s, v) => s + (v - mu) ** 2, 0) / (n - 1);
  return {
    drift: mu * TRADING_DAYS,
    vol: Math.sqrt(variance * TRADING_DAYS),
    logReturns,
  };
}
