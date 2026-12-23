// Statistical primitives.
// Ports 4. Code/risk-engine/frontend/src/lib/math/stats.js verbatim (TS).
// Beta-6 source: lines 6232-6253, 6706-6716.

import { randN01 } from './prng';

/**
 * Pairwise Pearson correlation. If the series have different lengths, only the
 * trailing min(a.length, b.length) observations are used.
 * Beta-6 line 6232.
 */
export function pearson(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  if (len < 2) return 0;
  const ax = a.slice(a.length - len);
  const bx = b.slice(b.length - len);
  let ma = 0;
  let mb = 0;
  for (let i = 0; i < len; i++) {
    ma += ax[i];
    mb += bx[i];
  }
  ma /= len;
  mb /= len;
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < len; i++) {
    const ai = ax[i] - ma;
    const bi = bx[i] - mb;
    num += ai * bi;
    da += ai * ai;
    db += bi * bi;
  }
  return da > 0 && db > 0 ? num / Math.sqrt(da * db) : 0;
}

/**
 * Lower-triangular Cholesky factor of a symmetric matrix `A`, computed WITHOUT
 * any pivot floor. Returns L (such that L·Lᵀ = A) when `A` is strictly
 * positive-definite, or `null` when the standard recursion hits a non-positive
 * pivot (the signal that `A` has lost rank / is not PD). This is the exact
 * textbook recursion — for a genuinely PD matrix the result is bit-for-bit what
 * Beta-6's floored version produced, because every pivot exceeds the 1e-12 floor
 * so `Math.max(s, 1e-12)` was already a no-op.
 *
 * Bailing to `null` on a non-positive pivot (instead of flooring it) is what
 * lets the PSD-repair loop in `cholesky` below detect a degenerate input and
 * regularise it, rather than silently dividing by a tiny floored pivot and
 * cascading sub-diagonal entries to ±Infinity / NaN.
 */
function choleskyStrict(A: number[][]): number[][] | null {
  const n = A.length;
  const L: number[][] = Array.from({ length: n }, () => new Array(n).fill(0));
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      let s = A[i][j];
      for (let k = 0; k < j; k++) s -= L[i][k] * L[j][k];
      if (j === i) {
        // A non-positive (or non-finite) pivot means A is not positive-definite.
        if (!(s > 0) || !Number.isFinite(s)) return null;
        L[i][j] = Math.sqrt(s);
      } else {
        const lij = s / L[j][j];
        if (!Number.isFinite(lij)) return null;
        L[i][j] = lij;
      }
    }
  }
  return L;
}

// Ridge-regularisation schedule for the PSD repair: smallest λ first, escalating
// ×10 per retry. 1e-12 … 1e-1 spans twelve orders of magnitude — far more than a
// real (1.0-diagonal, |ρ|≤1) correlation matrix ever needs (a 20-name, ρ=0.9
// near-singular block becomes PD at λ≈1e-9), so the loop converges in a couple of
// retries at most and the largest λ is only ever reached by a pathological input.
const RIDGE_LAMBDAS = [
  1e-12, 1e-11, 1e-10, 1e-9, 1e-8, 1e-7, 1e-6, 1e-5, 1e-4, 1e-3, 1e-2, 1e-1,
];

/**
 * Cholesky decomposition with deterministic, structure-preserving positive-
 * semidefinite repair. Returns lower-triangular L such that L·Lᵀ ≈ A.
 * Beta-6 line 6242 (Beta-6 floored the diagonal pivots at 1e-12; this port
 * replaces that hack with ridge regularisation — see the v1 Express tree's
 * DEVIATIONS.md "Cholesky PSD repair — adaptive ridge regularisation").
 *
 * Strategy:
 *   1. Try the strict (unfloored) decomposition. If `A` is already positive-
 *      definite — every realistic, well-conditioned portfolio — this succeeds
 *      and L is returned UNCHANGED (byte-identical to Beta-6's output, since a
 *      PD matrix never tripped the 1e-12 floor). λ→0 no-op.
 *   2. If it fails (a near-singular / rank-deficient correlation matrix — e.g.
 *      20 same-sector names at ρ≈0.9, or fewer return observations than
 *      positions), nudge `A` toward PD by adding a small ridge λ to the diagonal
 *      and renormalising back to unit diagonal:  A' = (A + λI) / (1 + λ).
 *      This keeps the diagonal at 1 and shrinks every off-diagonal by only
 *      1/(1+λ) — a 0.9 correlation stays ≈0.9 (NOT collapsed to the generic ρ
 *      knob the way the equicorrelation fallback would). λ escalates ×10 from
 *      1e-12 until the decomposition succeeds — deterministic (no random jitter)
 *      and adaptive (the smallest λ that works).
 *   3. LAST-RESORT safety net: if even the largest ridge somehow fails (a truly
 *      pathological input), fall back to the original floored recursion so a
 *      non-finite L can never escape this function and poison downstream
 *      prices → equityMV → VaR. With the ridge loop in place this branch is
 *      effectively dead code (no real |ρ|≤1, unit-diagonal matrix reaches it).
 */
export function cholesky(A: number[][]): number[][] {
  // Step 1 — strict decomposition; unchanged result for PD inputs.
  const strict = choleskyStrict(A);
  if (strict) return strict;

  // Step 2 — adaptive ridge regularisation, structure-preserving.
  const n = A.length;
  for (const lambda of RIDGE_LAMBDAS) {
    const denom = 1 + lambda;
    const Areg: number[][] = new Array(n);
    for (let i = 0; i < n; i++) {
      const row = new Array<number>(n);
      for (let j = 0; j < n; j++) {
        row[j] = (A[i][j] + (i === j ? lambda : 0)) / denom;
      }
      Areg[i] = row;
    }
    const L = choleskyStrict(Areg);
    if (L) return L;
  }

  // Step 3 — last-resort floored recursion (effectively dead with the ridge
  // loop above). Guarantees a finite L for any input.
  const L: number[][] = Array.from({ length: n }, () => new Array(n).fill(0));
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      let s = A[i][j];
      for (let k = 0; k < j; k++) s -= L[i][k] * L[j][k];
      L[i][j] = j === i ? Math.sqrt(Math.max(s, 1e-12)) : s / L[j][j];
    }
  }
  return L;
}

/**
 * 2520 samples from an approximate Student-t(4) distribution, used as the
 * "embedded" empirical-fat-tail return distribution when no historical CSV
 * data has been loaded. Beta-6 line 6706.
 *
 * t(4) ≈ Z / sqrt(chi²_4 / 4), with chi²_4 = sum of 4 squared standard normals.
 */
export function buildEmbeddedReturns(): Float64Array {
  const n = 2520;
  const arr = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const z = randN01();
    const chi = randN01() ** 2 + randN01() ** 2 + randN01() ** 2 + randN01() ** 2;
    arr[i] = z / Math.sqrt(chi / 4);
  }
  return arr;
}
