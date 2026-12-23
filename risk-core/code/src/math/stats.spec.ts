// Regression specs for the Cholesky PSD repair (adaptive ridge regularisation).
// Mirrors the v1 Express tree's backend/src/math/stats.test.js "PSD repair"
// suite, ported to jest. The repair lives at math/stats.ts::cholesky and was
// backported from Express commit 386927c (supersedes the floored-pivot hack).

import { cholesky, pearson } from './stats';
import { buildCorrMatrix } from './correlation';

// Reconstruct A from a lower-triangular L (A = L·Lᵀ).
function reconstruct(L: number[][]): number[][] {
  const n = L.length;
  const out = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      for (let k = 0; k < n; k++) out[i][j] += L[i][k] * L[j][k];
    }
  }
  return out;
}

// Build an N×N correlation matrix with a uniform off-diagonal `rho`.
function equicorr(n: number, rho: number): number[][] {
  const m = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) m[i][j] = i === j ? 1 : rho;
  }
  return m;
}

// The OLD Beta-6 / floored-pivot behaviour, for explicit contrast below: the
// epsilon-floored recursion that overflows on a near-singular matrix.
function flooredCholesky(A: number[][]): number[][] {
  const n = A.length;
  const L = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      let s = A[i][j];
      for (let k = 0; k < j; k++) s -= L[i][k] * L[j][k];
      L[i][j] = j === i ? Math.sqrt(Math.max(s, 1e-12)) : s / L[j][j];
    }
  }
  return L;
}

describe('cholesky — PSD repair (adaptive ridge regularisation)', () => {
  it('well-conditioned matrix: output is UNCHANGED (λ→0 no-op, byte-identical to floored)', () => {
    // A strictly positive-definite correlation matrix. The repair must be a
    // no-op: the new cholesky output must match the unfloored textbook
    // recursion exactly (and, since every pivot exceeds 1e-12, also matches the
    // Beta-6 floored output bit-for-bit).
    const A = [
      [1.0, 0.5, 0.3],
      [0.5, 1.0, 0.4],
      [0.3, 0.4, 1.0],
    ];
    const L = cholesky(A);
    const flo = flooredCholesky(A);
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) {
        // Exact equality — well-conditioned path is byte-identical, no ridge.
        expect(L[i][j]).toBe(flo[i][j]);
      }
    }
    const recon = reconstruct(L);
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) expect(recon[i][j]).toBeCloseTo(A[i][j], 10);
    }
  });

  it('1x1 identity decomposes to [[1]]', () => {
    expect(cholesky([[1]])).toEqual([[1]]);
  });

  it('high-correlation 5×5 at ρ=0.95: finite L, structure PRESERVED (~0.95, NOT collapsed)', () => {
    // A clean equicorrelation matrix at ρ=0.95 is still strictly PD (smallest
    // eigenvalue = 1−ρ = 0.05), so the strict decomposition succeeds with NO
    // ridge — proving the repair preserves a high-correlation structure exactly.
    const rho = 0.95;
    const A = equicorr(5, rho);

    const L = cholesky(A);
    for (let i = 0; i < 5; i++) {
      for (let j = 0; j < 5; j++) expect(Number.isFinite(L[i][j])).toBe(true);
    }

    const recon = reconstruct(L);
    for (let i = 0; i < 5; i++) {
      expect(recon[i][i]).toBeCloseTo(1, 10); // unit diagonal preserved
      for (let j = 0; j < 5; j++) {
        if (i !== j) {
          expect(recon[i][j]).toBeCloseTo(rho, 10); // ~0.95 preserved (no ridge)
          expect(recon[i][j]).toBeGreaterThan(0.9);
        }
      }
    }
  });

  it('rank-deficient buildCorrMatrix (near-collinear series): OLD floored recursion overflows; repair stays finite + preserves strong pairwise correlations', () => {
    // The genuine production failure mode: a 10-position correlation matrix
    // built from near-collinear historical series spans a low-dimensional space
    // → numerically rank-deficient. The OLD floored recursion divides
    // sub-diagonal residuals by a tiny floored pivot and cascades to
    // ±Infinity/NaN. The repair stays finite AND keeps the strong pairwise
    // correlations (it does NOT collapse them to a flat rho).
    const series: number[][] = [];
    for (let i = 0; i < 10; i++) {
      const len = 180 + i * 25;
      const r: number[] = [];
      for (let k = 0; k < len; k++) {
        r.push(Math.sin((k + i) * 0.11) * 0.012 + Math.cos(k * 0.07) * 0.004);
      }
      series.push(r);
    }
    const positions = series.map((_, i) => ({ ticker: `T${i}` }));
    const A = buildCorrMatrix(positions, (t) => series[Number(t.slice(1))], 0.3)!;

    // OLD floored recursion overflows on this rank-deficient input.
    const old = flooredCholesky(A);
    let oldFinite = true;
    for (let i = 0; i < 10; i++) {
      for (let j = 0; j <= i; j++) {
        if (!Number.isFinite(old[i][j])) oldFinite = false;
      }
    }
    expect(oldFinite).toBe(false); // documents the overflow bug the repair fixes.

    // The repaired cholesky succeeds and is finite everywhere.
    const L = cholesky(A);
    for (let i = 0; i < 10; i++) {
      for (let j = 0; j < 10; j++) expect(Number.isFinite(L[i][j])).toBe(true);
    }

    // L·Lᵀ reconstructs the input within a modest tolerance (a genuinely
    // rank-deficient matrix needs a slightly larger ridge); the STRONG pairwise
    // correlations clearly survive.
    const recon = reconstruct(L);
    for (let i = 0; i < 10; i++) {
      expect(recon[i][i]).toBeCloseTo(1, 3);
      for (let j = 0; j < 10; j++) {
        expect(Math.abs(recon[i][j] - A[i][j])).toBeLessThan(0.12);
      }
    }
    // The strongly-correlated pair |T0,T1| is preserved, NOT flattened.
    expect(Math.abs(recon[0][1])).toBeGreaterThan(0.78);
    expect(Math.abs(A[0][1])).toBeGreaterThan(0.85);
  });

  it('20-name same-sector block at ρ=0.9: finite L, off-diagonals ≈0.9 survive', () => {
    const rho = 0.9;
    const A = equicorr(20, rho);

    const L = cholesky(A);
    for (let i = 0; i < 20; i++) {
      for (let j = 0; j < 20; j++) expect(Number.isFinite(L[i][j])).toBe(true);
    }

    const recon = reconstruct(L);
    const pairs = [
      [0, 1],
      [0, 19],
      [5, 12],
      [10, 11],
      [18, 19],
    ];
    for (const [i, j] of pairs) {
      expect(recon[i][j]).toBeCloseTo(rho, 4); // ~0.9, NOT collapsed to a low rho
      expect(recon[i][j]).toBeGreaterThan(0.85);
    }
    for (let i = 0; i < 20; i++) expect(recon[i][i]).toBeCloseTo(1, 6);
  });

  it('determinism: identical input → bit-identical output (no random jitter)', () => {
    const A = equicorr(8, 0.92);
    const L1 = cholesky(A);
    const L2 = cholesky(A.map((row) => row.slice())); // fresh copy, same values
    for (let i = 0; i < 8; i++) {
      for (let j = 0; j < 8; j++) expect(L1[i][j]).toBe(L2[i][j]);
    }
  });

  it('repairs an exactly rank-deficient matrix (two identical rows) to a finite L', () => {
    // Perfectly collinear: rows 0 and 1 identical → rank-deficient, singular.
    const A = [
      [1.0, 1.0, 0.3],
      [1.0, 1.0, 0.3],
      [0.3, 0.3, 1.0],
    ];
    const L = cholesky(A);
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) expect(Number.isFinite(L[i][j])).toBe(true);
    }
    // The perfect collinearity survives: recon[0][1] stays ≈1, NOT pushed to rho.
    const recon = reconstruct(L);
    expect(recon[0][1]).toBeCloseTo(1, 4);
    expect(recon[0][1]).toBeGreaterThan(0.95);
  });
});

describe('pearson (sanity — used by the correlation specs)', () => {
  it('returns 1 for an identical series', () => {
    const xs = [1, 2, 3, 4, 5];
    expect(pearson(xs, xs)).toBeCloseTo(1, 10);
  });
});
