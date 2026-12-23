// Parity specs for the compute lifted/un-scoped to restore the 08-11 dev/ops
// monitor's `/api/analytics/*` + `/api/portfolio/generate-*` surface (08-05
// ported only `/api/sim/*`). Pure functions — exact for deterministic ones,
// invariant-based for the Math.random generators.

import { computeCorrHeatmapData } from '../analytics/correlation';
import { computeSBLOCUtil, computeVarTermScaling } from '../compute/sensitivity';
import { generateTickers, generateWeights, SectorPool } from '../compute/generation';

describe('computeCorrHeatmapData', () => {
  it('returns null for an empty portfolio', () => {
    expect(computeCorrHeatmapData({ positions: [], params: { corrMatrix: null, rho: 0.3 } })).toBeNull();
  });

  it('falls back to equicorrelation (1 on diagonal, rho off-diagonal)', () => {
    const out = computeCorrHeatmapData({
      positions: [{ ticker: 'AAPL' }, { ticker: 'MSFT' }],
      params: { corrMatrix: null, rho: 0.4 },
    })!;
    expect(out.tickers).toEqual(['AAPL', 'MSFT']);
    expect(out.z).toEqual([
      [1, 0.4],
      [0.4, 1],
    ]);
    expect(out.showFallbackNote).toBe(true);
    expect(out.showAnnotations).toBe(true);
  });

  it('passes a provided corrMatrix through verbatim', () => {
    const m = [
      [1, 0.2],
      [0.2, 1],
    ];
    const out = computeCorrHeatmapData({
      positions: [{ ticker: 'A' }, { ticker: 'B' }],
      params: { corrMatrix: m, rho: 0.9 },
    })!;
    expect(out.z).toEqual(m);
  });
});

describe('computeSBLOCUtil', () => {
  it('computes carry cost + utilisation', () => {
    const r = computeSBLOCUtil({
      outstanding: 60000,
      ratePct: 12,
      portfolioMV: 200000,
      haircut10d: 0.1,
      cash: 0,
      smoothedCredit: 100000,
    });
    expect(r.annualInt).toBeCloseTo(7200, 6);
    expect(r.monthlyInt).toBeCloseTo(600, 6);
    expect(r.breakeven).toBeCloseTo(7200 / 200000, 9);
    expect(r.sblocUtil).toBeCloseTo(0.6, 9);
    expect(r.callMV).not.toBeNull();
  });

  it('clears call fields when haircut is null (no VaR yet)', () => {
    const r = computeSBLOCUtil({
      outstanding: 60000,
      ratePct: 12,
      portfolioMV: 200000,
      haircut10d: null,
      cash: 0,
      smoothedCredit: 100000,
    });
    expect(r.callMV).toBeNull();
    expect(r.gaugeColor).toBeNull();
    expect(r.sblocUtil).toBeCloseTo(0.6, 9);
  });
});

describe('computeVarTermScaling', () => {
  it('returns null when varValues is null', () => {
    expect(computeVarTermScaling(null, 10)).toBeNull();
  });

  it('scales each method by sqrt(horizon)', () => {
    const out = computeVarTermScaling(
      { p: { v95: 100, v99: 200, v995: null, v99p: null, es99: 300 } },
      4,
    )!;
    // sqrt(4) = 2
    expect(out.p!.v95).toBeCloseTo(200, 6);
    expect(out.p!.v99).toBeCloseTo(400, 6);
    expect(out.p!.es99).toBeCloseTo(600, 6);
    expect(out.p!.v995).toBeNull();
    expect(out.mc).toBeFalsy();
  });
});

describe('generateTickers', () => {
  const pool: SectorPool[] = [
    { sector: 'Tech', tickers: [{ ticker: 'AAPL' }, { ticker: 'MSFT' }, { ticker: 'NVDA' }] },
    { sector: 'Bank', tickers: [{ ticker: 'JPM' }, { ticker: 'GS' }] },
  ];

  it('selects exactly T tickers, none duplicated, none from the existing set', () => {
    const existing = new Set(['AAPL']);
    const { selected } = generateTickers(3, pool, existing);
    expect(selected).toHaveLength(3);
    const tickers = selected.map((s) => s.ticker);
    expect(new Set(tickers).size).toBe(3); // no dupes
    expect(tickers).not.toContain('AAPL'); // existing skipped
  });
});

describe('generateWeights', () => {
  it('returns normalised weights (sum ~1), shares >= 1, one per position', () => {
    const prices = [{ fetchedPrice: 170 }, { fetchedPrice: 400 }, { fetchedPrice: 90 }];
    const { weights, shares, actualGMV } = generateWeights(prices, 100000);
    expect(shares).toHaveLength(prices.length);
    expect(weights).toHaveLength(prices.length);
    expect(shares.every((s) => s >= 1)).toBe(true);
    // actualWeights are share-derived → sum to exactly 1 by construction.
    expect(weights.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6);
    expect(actualGMV).toBeGreaterThan(0);
  });
});
