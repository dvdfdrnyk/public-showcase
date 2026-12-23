// Value-at-Risk computations — parametric, Monte Carlo, historical simulation.
// Ports 4. Code/risk-engine/frontend/src/lib/risk/var.js (Beta-6 lines 6580-6768).
//
// The frontend file ends with a `computeVaR(equityMV)` orchestrator that reads
// from useStore and writes back through setState. That belongs to a different
// life cycle (sim tick loop) — 23-street's request-response orchestrator lives in
// risk-compute.service.ts and replaces it. This file is the math-only subset:
// parametric, MC, historical VaR as pure functions.
//
// Beta-6 imported jStat solely for normal.inv + normal.pdf evaluated at fixed
// quantiles. Since those are constants we hardcode them to 16 digits and drop
// the runtime dependency.

import { correlatedNormals } from '../math/correlation';
import { portVol } from '../math/volatility';
import { randN01 } from '../math/prng';

// ── NORMAL-DISTRIBUTION CONSTANTS ───────────────────────────────────────
const Z90 = 1.2815515655446004;
const Z95 = 1.6448536269514722;
const Z99 = 2.3263478740408408;
const Z995 = 2.5758293035489004;
const Z999 = 3.0902323061678132;
const PHI99 = 0.026652102607426108;
const ES99_FACTOR = PHI99 / 0.01; // ≈ 2.6652

const TRADING_DAYS = 252;
const MC_PATHS = 10_000; // Beta-6 line 6672
const HAIRCUT_CAP = 0.5; // Beta-6 line 6609 (12d.1)

const clamp = (v: number, lo: number, hi: number): number =>
  Math.max(lo, Math.min(hi, v));

// ── COMMON TYPES ────────────────────────────────────────────────────────
export interface VarParams {
  corrMatrix: number[][] | null;
  rho: number;
}

export interface ParametricVarResult {
  v90: number;
  v95: number;
  v99: number;
  v995: number;
  v999: number;
  v99p: number; // daily 99% VaR as a fraction of MV
  es99: number;
  es99pct: number;
  portVolAnn: number;
}

export interface MonteCarloVarResult {
  v90: number;
  v95: number;
  v99: number;
  v995: number;
  v999: number;
  es99: number;
}

export type HistoricalVarResult = MonteCarloVarResult;

export interface HistVarPosition {
  csvReturns: Float64Array | null;
}

// ── PARAMETRIC VAR ──────────────────────────────────────────────────────

/**
 * Parametric (variance-covariance) VaR. All values are dollar losses except
 * `v99p`, which is the daily 99% VaR as a fraction of MV. Beta-6 lines 6588-6620.
 */
export function parametricVaR(
  weights: number[],
  sigmas: number[],
  params: VarParams,
  mv: number,
): ParametricVarResult {
  const pv = portVol(weights, sigmas, params.corrMatrix, params.rho);
  const pvDaily = pv / Math.sqrt(TRADING_DAYS);

  return {
    v90: Z90 * pvDaily * mv,
    v95: Z95 * pvDaily * mv,
    v99: Z99 * pvDaily * mv,
    v995: Z995 * pvDaily * mv,
    v999: Z999 * pvDaily * mv,
    v99p: Z99 * pvDaily,
    es99: ES99_FACTOR * pvDaily * mv,
    es99pct: ES99_FACTOR * pvDaily, // 10.3 — used as haircut
    portVolAnn: pv,
  };
}

/**
 * 10-day haircut derived from parametric ES99%, capped at 50%. Beta-6 line 6609.
 * Lifted out as a helper because the credit pipeline (computeBlendedCredit)
 * needs it as one input.
 */
export function haircut10dFromParametric(parametric: ParametricVarResult): number {
  return Math.min(parametric.es99pct * Math.sqrt(10), HAIRCUT_CAP);
}

// ── MONTE CARLO VAR ─────────────────────────────────────────────────────

/**
 * Monte Carlo VaR — 10,000 simple-return paths over a 1-day horizon.
 * Beta-6 line 6671.
 */
export function mcVaR(
  weights: number[],
  sigmas: number[],
  params: VarParams,
  mv: number,
): MonteCarloVarResult {
  const N = MC_PATHS;
  const n = weights.length;
  const losses = new Float64Array(N);

  for (let s = 0; s < N; s++) {
    const Z = correlatedNormals(n, params.corrMatrix, params.rho);
    let pr = 0;
    for (let i = 0; i < n; i++) {
      const vd = sigmas[i] / Math.sqrt(TRADING_DAYS);
      const logRet = -0.5 * vd * vd + vd * Z[i];
      pr += weights[i] * (Math.exp(logRet) - 1); // simple return
    }
    losses[s] = -pr * mv;
  }
  losses.sort();

  const i90 = Math.floor(0.9 * N);
  const i95 = Math.floor(0.95 * N);
  const i99 = Math.floor(0.99 * N);
  const i995 = Math.floor(0.995 * N);
  const i999 = Math.floor(0.999 * N);

  let tailSum = 0;
  for (let i = i99; i < N; i++) tailSum += losses[i];
  const es99 = tailSum / (N - i99);

  return {
    v90: losses[i90],
    v95: losses[i95],
    v99: losses[i99],
    v995: losses[i995],
    v999: losses[i999],
    es99,
  };
}

// ── HISTORICAL SIMULATION VAR ───────────────────────────────────────────

/**
 * Historical-simulation VaR. For each scenario:
 *   - Positions with `csvReturns` use the historical daily log return at
 *     `s % csvReturns.length`.
 *   - Positions without CSV data fall back to a synthetic shock:
 *       n=1:               t(4) draw from `embeddedReturns`
 *       corrMatrix or ρ<0: Cholesky/neg-rho correlated normals
 *       otherwise:         single-factor (ρ-weighted) systematic + idiosyncratic
 *
 * Beta-6 line 6718.
 */
export function histVaR(
  weights: number[],
  sigmas: number[],
  positions: HistVarPosition[],
  params: VarParams,
  mv: number,
  embeddedReturns: Float64Array,
): HistoricalVarResult {
  const N = embeddedReturns.length;
  const n = weights.length;
  const rho = params.rho;
  const corrMat = params.corrMatrix;
  const losses = new Float64Array(N);

  for (let s = 0; s < N; s++) {
    const sys = embeddedReturns[s];
    const Zcorr =
      n > 1 && (corrMat || rho < 0) ? correlatedNormals(n, corrMat, rho) : null;

    let pr = 0;
    for (let i = 0; i < n; i++) {
      const csv = positions[i].csvReturns;
      let ret: number;

      if (csv && csv.length > 0) {
        ret = csv[s % csv.length];
      } else {
        const vdI = sigmas[i] / Math.sqrt(TRADING_DAYS);
        let rStd: number;
        if (n === 1) {
          rStd = sys;
        } else if (corrMat || rho < 0) {
          rStd = Zcorr![i];
        } else {
          const r = clamp(rho, 0, 0.999);
          rStd = Math.sqrt(r) * sys + Math.sqrt(1 - r) * randN01();
        }
        ret = rStd * vdI;
      }
      pr += weights[i] * ret;
    }
    losses[s] = -pr * mv;
  }
  losses.sort();

  const i90 = Math.floor(0.9 * N);
  const i95 = Math.floor(0.95 * N);
  const i99 = Math.floor(0.99 * N);
  const i995 = Math.floor(0.995 * N);
  const i999 = Math.floor(0.999 * N);

  let tailSum = 0;
  for (let i = i99; i < N; i++) tailSum += losses[i];
  const es99 = tailSum / (N - i99);

  return {
    v90: losses[i90],
    v95: losses[i95],
    v99: losses[i99],
    v995: losses[i995],
    v999: losses[i999],
    es99,
  };
}
