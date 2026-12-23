// Correlated-normal sampling + portfolio correlation matrix builder.
// Ports 4. Code/risk-engine/frontend/src/lib/math/correlation.js verbatim (TS).
// Beta-6 source: lines 6229-6303 (sampling), 6255-6270 (matrix).

import { randN01 } from './prng';
import { cholesky, pearson } from './stats';

const clamp = (v: number, lo: number, hi: number): number =>
  Math.max(lo, Math.min(hi, v));

/** Vector of n IID standard normals. */
function iidNormals(n: number): number[] {
  const out = new Array<number>(n);
  for (let i = 0; i < n; i++) out[i] = randN01();
  return out;
}

/**
 * Sample n correlated standard normals.
 * - If `corrMat` is provided, uses Cholesky decomposition (preferred path). The
 *   PSD-repairing `cholesky` (math/stats.ts) returns a finite L for ANY
 *   correlation matrix — well-conditioned or near-singular — so this path now
 *   handles rank-deficient / concentrated portfolios directly, PRESERVING their
 *   true pairwise correlation structure (a near-singular ρ≈0.9 book draws normals
 *   whose realised correlation reflects the TRUE high structure, NOT the generic
 *   `fallbackRho`).
 * - The equicorrelation approximation (parameterised by `fallbackRho`) is now a
 *   LAST-RESORT path: it fires when `corrMat` is null, or — effectively never,
 *   with the PSD repair in place — if the Cholesky draw still came out non-finite
 *   (the residual safety guard so a pathological input can never propagate NaN
 *   into prices → equityMV → VaR).
 *
 * Beta-6 line 6272.
 */
export function correlatedNormals(
  n: number,
  corrMat: number[][] | null,
  fallbackRho: number,
): number[] {
  if (n === 1) return [randN01()];

  if (corrMat) {
    try {
      const L = cholesky(corrMat);
      const z = iidNormals(n);
      const x = new Array(n).fill(0) as number[];
      for (let i = 0; i < n; i++) {
        for (let k = 0; k <= i; k++) x[i] += L[i][k] * z[k];
      }
      // LAST-RESORT finite guard. With the PSD-repairing `cholesky` this is
      // effectively dead code — the repair guarantees a finite L for every
      // |ρ|≤1, unit-diagonal correlation matrix, so `x` is always finite here.
      // Kept as a defensive backstop: a truly pathological input must never
      // propagate ±Infinity / NaN downstream (it would serialise to `null` over
      // JSON and silently kill the sim). On the never-expected non-finite draw
      // we fall through to the equicorrelation fallback below.
      let finite = true;
      for (let i = 0; i < n; i++) {
        if (!Number.isFinite(x[i])) {
          finite = false;
          break;
        }
      }
      if (finite) return x;
      // else: fall through to equicorrelation fallback (residual safety net).
    } catch (_e) {
      // Fall through to equicorrelation fallback.
    }
  }

  const rho = fallbackRho;
  if (rho >= 0) {
    const r = clamp(rho, 0, 0.999);
    const a = Math.sqrt(r);
    const b = Math.sqrt(1 - r);
    const W = randN01();
    const out = new Array<number>(n);
    for (let i = 0; i < n; i++) out[i] = a * W + b * randN01();
    return out;
  }

  // Negative-rho construction. Floor at -1/(n-1) (the smallest valid value).
  const floor = -1 / (n - 1);
  const rClamped = Math.max(rho, floor * 0.9999);
  const t = rClamped / floor;
  const Z = iidNormals(n);
  const Zbar = Z.reduce((s, z) => s + z, 0) / n;
  const scale = Math.sqrt(n / (n - 1));
  const V = Z.map((z) => (z - Zbar) * scale);
  const U = iidNormals(n);
  const sqT = Math.sqrt(t);
  const sq1T = Math.sqrt(1 - t);
  return V.map((v, i) => sqT * v + sq1T * U[i]);
}

/**
 * Build an N×N pairwise correlation matrix from per-position historical log
 * returns. Where any pair lacks fetched returns, the (i,j) cell falls back to
 * `fallbackRho`. Diagonal is always 1.
 *
 * The lookup is called as `getLogReturns(ticker, index)`. The index is supplied
 * so callers that key returns positionally (e.g. a correlation heatmap, where
 * each position object carries its own returns series) can disambiguate without
 * relying on ticker uniqueness. By-ticker callers (the sim-start path) simply
 * ignore the second argument — backward-compatible.
 *
 * Beta-6 line 6255.
 */
export function buildCorrMatrix(
  positions: Array<{ ticker: string }>,
  getLogReturns: (ticker: string, index: number) => number[] | null,
  fallbackRho: number,
): number[][] | null {
  const n = positions.length;
  if (n === 0) return null;
  const series = positions.map((p, i) => getLogReturns(p.ticker, i) ?? null);

  const mat: number[][] = Array.from({ length: n }, () => new Array(n).fill(0));
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      if (i === j) {
        mat[i][j] = 1.0;
        continue;
      }
      mat[i][j] = series[i] && series[j] ? pearson(series[i]!, series[j]!) : fallbackRho;
    }
  }
  return mat;
}
