// One simulation step for asset prices — GBM diffusion + Merton jump component.
//
// 1:1 port of `4. Code/risk-engine/backend/src/sim/prices.js` (Phase 8 engine
// lift). Beta 6 source: lines 6207-6227 (stepPrices).
//
// For each asset i:
//   logRet_i = (μ_i - λ·E[exp(J)-1] - 0.5·σ_i²) · dt  +  σ_i·√dt · Z_i  +  Σ J_k
// where Z is correlated across assets via params.corrMatrix (Cholesky path)
// or via the equicorrelation fallback using params.rho.
//
// The jump component (λ, μJ, σJ) is global — same for every asset — but the
// drift correction `λ·(E[exp(J)-1])` is subtracted per-asset so the diffusion
// remains a martingale once the jumps are added back in.

import { randN, poissonSample } from '@23-street/risk-core/math/prng';
import { correlatedNormals } from '@23-street/risk-core/math/correlation';

const PRICE_FLOOR = 0.001;

export interface StepPricesParams {
  rho: number;
  corrMatrix: number[][] | null;
  lambda: number;
  muJ: number;
  sigJ: number;
}

export interface StepPricesPosition {
  drift: number;
  vol: number;
}

export function stepPrices(
  prices: number[],
  n: number,
  dt: number,
  params: StepPricesParams,
  positions: StepPricesPosition[],
): number[] {
  const Z = correlatedNormals(n, params.corrMatrix, params.rho);

  // Martingale drift correction for the jump component (global — same λ, μJ, σJ).
  const jumpComp = params.lambda * (Math.exp(params.muJ + 0.5 * params.sigJ * params.sigJ) - 1);

  const next = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    const px = prices[i];
    const mu = positions[i].drift;
    const sigma = positions[i].vol;

    // Per-asset drift-corrected log diffusion.
    const driftAdj = mu - jumpComp - 0.5 * sigma * sigma;
    const logRet = driftAdj * dt + sigma * Math.sqrt(dt) * Z[i];

    // Poisson jumps — global params, drawn fresh per asset.
    const nJumps = poissonSample(params.lambda * dt);
    let jumpSum = 0;
    for (let k = 0; k < nJumps; k++) jumpSum += randN(params.muJ, params.sigJ);

    next[i] = Math.max(px * Math.exp(logRet + jumpSum), PRICE_FLOOR);
  }
  return next;
}
