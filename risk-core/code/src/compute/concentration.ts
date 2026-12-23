// Concentration risk metrics — Herfindahl, Effective N, largest weight,
// component VaR.
// Ports 4. Code/risk-engine/frontend/src/lib/analytics/concentration.js
// (Beta-6 line 8853 — updateConcentrationCard). Drops the store-coupled
// updateConcentration() orchestrator; the orchestrator role moves to
// risk-compute.service.ts (Tier 2 #5) which threads pVar99 through
// explicitly instead of reading from cache.

import { portVol } from '../math/volatility';

// Z99 — same constant used in compute/var.ts. Hardcoded to avoid jStat.
const Z99 = 2.3263478740408408;
const SQRT_252 = Math.sqrt(252);

export interface ConcentrationPosition {
  ticker: string;
  vol: number;
  shares: number;
  entryPrice: number;
  /** Stable id used as componentVaR keys; falls back to ticker when missing. */
  _id?: string | number;
}

export interface ConcentrationParams {
  corrMatrix: number[][] | null;
  rho: number;
}

export interface ConcentrationResult {
  weights: number[];
  equityMV: number;
  hhi: number;
  effectiveN: number;
  maxWeight: number;
  maxTicker: string;
  componentVaR: Record<string | number, number> | null;
  maxComponentVaR: { ticker: string; value: number; pctOfVaR: number | null } | null;
}

export interface ComputeConcentrationArgs {
  positions: ConcentrationPosition[];
  prices: number[] | null; // live prices when available, else null → entryPrice
  params: ConcentrationParams;
  pVar99: number | null;
}

/**
 * Pure concentration compute. Returns null if the portfolio is empty or has
 * zero MV (nothing meaningful to display). Beta-6 line 8853.
 */
export function computeConcentration({
  positions,
  prices,
  params,
  pVar99,
}: ComputeConcentrationArgs): ConcentrationResult | null {
  if (!positions.length) return null;

  const px =
    prices && prices.length === positions.length ? prices : positions.map((p) => p.entryPrice);

  let equityMV = 0;
  for (let i = 0; i < positions.length; i++) equityMV += px[i] * positions[i].shares;
  if (equityMV <= 0) return null;

  // Weights, HHI, Effective N
  const weights = positions.map((p, i) => (px[i] * p.shares) / equityMV);
  let hhi = 0;
  for (const w of weights) hhi += w * w;
  const effectiveN = hhi > 0 ? 1 / hhi : 0;

  // Largest single weight
  let maxWeight = 0;
  let maxTicker = '';
  for (let i = 0; i < weights.length; i++) {
    if (weights[i] > maxWeight) {
      maxWeight = weights[i];
      maxTicker = positions[i].ticker;
    }
  }

  // Component VaR — only meaningful once parametric VaR has run.
  let componentVaR: Record<string | number, number> | null = null;
  let maxComponentVaR: ConcentrationResult['maxComponentVaR'] = null;
  if (pVar99 != null) {
    const sigmas = positions.map((p) => p.vol);
    const sigP = portVol(weights, sigmas, params.corrMatrix, params.rho);
    if (sigP > 0) {
      const rho = params.rho;
      const cv = new Array<number>(weights.length);
      for (let i = 0; i < weights.length; i++) {
        let crossSum = 0;
        for (let j = 0; j < weights.length; j++) {
          if (j !== i) crossSum += weights[j] * sigmas[j];
        }
        const crossTerm = rho * sigmas[i] * crossSum;
        cv[i] =
          ((weights[i] * (weights[i] * sigmas[i] * sigmas[i] + crossTerm)) / sigP) *
          (Z99 / SQRT_252) *
          equityMV;
      }
      componentVaR = {};
      for (let i = 0; i < positions.length; i++) {
        const key = positions[i]._id ?? positions[i].ticker;
        componentVaR[key] = cv[i];
      }

      let maxIdx = 0;
      let maxCV = -Infinity;
      for (let i = 0; i < cv.length; i++) {
        if (cv[i] > maxCV) {
          maxCV = cv[i];
          maxIdx = i;
        }
      }
      maxComponentVaR = {
        ticker: positions[maxIdx].ticker,
        value: Math.max(0, maxCV),
        pctOfVaR: pVar99 > 0 ? (maxCV / pVar99) * 100 : null,
      };
    }
  }

  return { weights, equityMV, hhi, effectiveN, maxWeight, maxTicker, componentVaR, maxComponentVaR };
}
