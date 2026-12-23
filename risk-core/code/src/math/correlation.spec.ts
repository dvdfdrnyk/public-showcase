// Regression specs for correlatedNormals + buildCorrMatrix, covering the
// Cholesky PSD repair backport (Express commit 386927c) and the positional-
// index buildCorrMatrix variant (Express commit 0e9e7c3). Ported to jest from
// the v1 Express tree's backend/src/math/correlation.test.js.

import { correlatedNormals, buildCorrMatrix } from './correlation';
import { pearson } from './stats';
import { makeMulberry32, setRng, resetRng } from './prng';

afterEach(() => resetRng());

// Build an N×N correlation matrix with a uniform off-diagonal `rho`.
function equicorr(n: number, rho: number): number[][] {
  const m = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) m[i][j] = i === j ? 1 : rho;
  }
  return m;
}

// Draw `samples` correlated-normal vectors and return per-column series so the
// realised pairwise correlation can be measured.
function drawColumns(
  n: number,
  corrMat: number[][] | null,
  fallbackRho: number,
  samples: number,
  seed: number,
): number[][] {
  setRng(makeMulberry32(seed));
  const cols: number[][] = Array.from({ length: n }, () => []);
  for (let s = 0; s < samples; s++) {
    const x = correlatedNormals(n, corrMat, fallbackRho);
    for (let i = 0; i < n; i++) cols[i].push(x[i]);
  }
  return cols;
}

describe('correlatedNormals — PSD repair backport', () => {
  it('stays finite for a rank-deficient (near-singular) correlation matrix at N>5', () => {
    // Regression for the >5-position sim failure. Before the PSD repair,
    // `cholesky` floored its diagonal pivots so it never threw, but sub-diagonal
    // entries divided by the tiny floored pivot — for a rank-deficient matrix
    // they cascaded to ±Infinity/NaN. The PSD-repairing cholesky now produces a
    // finite L directly.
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
    const corrMat = buildCorrMatrix(positions, (t) => series[Number(t.slice(1))], 0.3);

    setRng(makeMulberry32(7));
    const out = correlatedNormals(10, corrMat, 0.3);

    expect(out).toHaveLength(10);
    for (const v of out) {
      expect(Number.isFinite(v)).toBe(true);
      expect(Math.abs(v)).toBeLessThan(50); // a magnitude > 50 = overflow signature
    }
  });

  it('near-singular ρ=0.95 matrix: realised correlation stays HIGH (~0.95), NOT collapsed to fallbackRho', () => {
    // The whole point of the PSD repair: a concentrated portfolio's near-
    // singular correlation matrix must still draw HIGHLY-correlated normals,
    // preserving the true pairwise structure. The OLD finite-guard fallback
    // would have substituted the generic `fallbackRho` (here a deliberately LOW
    // 0.10) and the realised correlation would have collapsed to ~0.10.
    const n = 5;
    const trueRho = 0.95;
    const lowFallback = 0.1;
    const corrMat = equicorr(n, trueRho);

    const cols = drawColumns(n, corrMat, lowFallback, 6000, 2024);

    const measured = [
      pearson(cols[0], cols[1]),
      pearson(cols[0], cols[4]),
      pearson(cols[2], cols[3]),
      pearson(cols[1], cols[4]),
    ];
    for (const r of measured) {
      expect(r).toBeCloseTo(trueRho, 1); // within 0.05 of 0.95
      expect(r).toBeGreaterThan(0.85);
      expect(r).toBeGreaterThan(lowFallback + 0.5); // nowhere near rho
    }
  });

  it('determinism: same seed + same matrix → identical draw', () => {
    const corrMat = equicorr(8, 0.9);
    setRng(makeMulberry32(99));
    const a = correlatedNormals(8, corrMat, 0.3);
    setRng(makeMulberry32(99));
    const b = correlatedNormals(8, corrMat, 0.3);
    expect(a).toEqual(b);
  });

  it('contrast — the equicorrelation fallback (corrMat=null) DOES collapse to fallbackRho', () => {
    // Documents exactly what the PSD repair avoids: with no matrix, the
    // equicorrelation path produces draws whose realised correlation equals the
    // (low) fallbackRho, NOT the high structure a concentrated book has.
    const n = 5;
    const lowFallback = 0.1;
    const cols = drawColumns(n, null, lowFallback, 6000, 2024);
    const r = pearson(cols[0], cols[1]);
    expect(r).toBeCloseTo(lowFallback, 1); // ~0.10 — the collapse the repair prevents
    expect(r).toBeLessThan(0.4);
  });
});

describe('buildCorrMatrix — positional-index lookup variant', () => {
  it('returns null for an empty positions array', () => {
    expect(buildCorrMatrix([], () => null, 0.3)).toBeNull();
  });

  it('passes the position index as a second lookup arg (positional keying)', () => {
    // Two positions share a ticker; a positional-keying caller can still return
    // a distinct series per position via the index argument.
    const positions = [{ ticker: 'DUP' }, { ticker: 'DUP' }, { ticker: 'DUP' }];
    const byIndex: number[][] = [
      [1, 2, 3, 4, 5],
      [5, 4, 3, 2, 1], // anti-correlated with index 0
      [1, 2, 3, 4, 5], // perfectly correlated with index 0
    ];
    const seenIndices: number[] = [];
    const mat = buildCorrMatrix(
      positions,
      (_ticker, index) => {
        seenIndices.push(index);
        return byIndex[index];
      },
      0.3,
    )!;

    // The lookup received each position's index in order.
    expect(seenIndices).toEqual([0, 1, 2]);
    // Pairwise correlations reflect the positionally-keyed series, NOT a single
    // by-ticker series shared across the three duplicates.
    expect(mat[0][1]).toBeCloseTo(-1, 10); // index 0 vs 1: anti-correlated
    expect(mat[0][2]).toBeCloseTo(1, 10); // index 0 vs 2: perfectly correlated
    for (let i = 0; i < 3; i++) expect(mat[i][i]).toBe(1);
  });

  it('by-ticker callers (ignoring the index arg) are unaffected — backward compatible', () => {
    const series: Record<string, number[]> = {
      A: [0.01, -0.02, 0.03, -0.01, 0.02],
      B: [0.01, -0.02, 0.03, -0.01, 0.02], // identical to A → corr 1
    };
    const positions = [{ ticker: 'A' }, { ticker: 'B' }];
    const mat = buildCorrMatrix(positions, (t) => series[t] ?? null, 0.3)!;
    expect(mat[0][0]).toBe(1);
    expect(mat[1][1]).toBe(1);
    expect(mat[0][1]).toBeCloseTo(1, 10);
  });

  it('falls back to fallbackRho per-pair when a series is missing', () => {
    const positions = [{ ticker: 'A' }, { ticker: 'B' }];
    const mat = buildCorrMatrix(positions, () => null, 0.42)!;
    expect(mat[0][1]).toBe(0.42);
    expect(mat[1][0]).toBe(0.42);
    expect(mat[0][0]).toBe(1);
  });
});
