import { describe, it, expect } from 'vitest';
import { portVol, portVolSubperiod } from './portVol.js';

describe('portVol', () => {
  it('returns 0 for empty inputs', () => {
    expect(portVol([], [], null, 0.3)).toBe(0);
  });

  it('returns the single sigma for a 1-position portfolio', () => {
    expect(portVol([1.0], [0.25], null, 0.3)).toBe(0.25);
  });

  it('matches the textbook 2-asset variance with an explicit corrMat', () => {
    // var = w1²σ1² + w2²σ2² + 2 w1 w2 σ1 σ2 ρ
    // Production path: buildCorrMatrix always sets diagonals to 1, so this
    // is the formula portVol actually evaluates after a sim start.
    const w1 = 0.6, w2 = 0.4, s1 = 0.20, s2 = 0.30, rho = 0.5;
    const corr = [[1, rho], [rho, 1]];
    const expected = Math.sqrt(
      w1 * w1 * s1 * s1 + w2 * w2 * s2 * s2 + 2 * w1 * w2 * s1 * s2 * rho,
    );
    expect(portVol([w1, w2], [s1, s2], corr, 0)).toBeCloseTo(expected, 10);
  });

  it('uses fallbackRho on the diagonal when corrMat is null (Beta 6 line 6332 quirk)', () => {
    // Without a corrMat, every (i, j) pair — including i == j — multiplies
    // by fallbackRho. variance collapses to ρ × (Σ wᵢ σᵢ)². In production
    // this only fires before buildCorrMatrix has run; afterwards portVol
    // always has explicit diagonals = 1.
    const w1 = 0.6, w2 = 0.4, s1 = 0.20, s2 = 0.30, rho = 0.5;
    const expected = Math.sqrt(rho * (w1 * s1 + w2 * s2) ** 2);
    expect(portVol([w1, w2], [s1, s2], null, rho)).toBeCloseTo(expected, 10);
  });

  it('uses corrMat over fallbackRho when supplied', () => {
    const corr = [[1, 0], [0, 1]];      // uncorrelated overrides any rho
    const w1 = 0.5, w2 = 0.5, s1 = 0.2, s2 = 0.2;
    const expected = Math.sqrt(w1 * w1 * s1 * s1 + w2 * w2 * s2 * s2);
    expect(portVol([w1, w2], [s1, s2], corr, 0.99)).toBeCloseTo(expected, 10);
  });

  it('floors negative variance at 0 (numerical safety)', () => {
    // Construct a (mathematically impossible but numerically reachable)
    // negative-variance setup. portVol should not return NaN.
    const corr = [[1, -2], [-2, 1]];     // not PSD; var becomes negative
    const v = portVol([0.5, 0.5], [0.2, 0.2], corr, 0);
    expect(Number.isFinite(v)).toBe(true);
    expect(v).toBeGreaterThanOrEqual(0);
  });
});

describe('portVolSubperiod', () => {
  it('uses histVol fallback when no historical returns are available', () => {
    const positions = [{ ticker: 'A', vol: 0.20 }, { ticker: 'B', vol: 0.30 }];
    const eye = [[1, 0], [0, 1]];        // explicit identity → textbook formula applies
    const v = portVolSubperiod(positions, [0.5, 0.5], 252, () => null, eye, 0);
    // Uncorrelated, equal weights, vols 0.20/0.30 → sqrt(0.25*(0.04 + 0.09)) ≈ 0.1803
    expect(v).toBeCloseTo(Math.sqrt(0.25 * 0.04 + 0.25 * 0.09), 10);
  });

  it('computes annualised vol from the trailing nObs subperiod when returns exist', () => {
    // 252 zero returns → variance 0 → portVol 0.
    const flat = new Array(252).fill(0);
    const positions = [{ ticker: 'A', vol: 0.25 }];
    const v = portVolSubperiod(positions, [1], 252, () => flat, null, 0);
    expect(v).toBe(0);
  });
});
