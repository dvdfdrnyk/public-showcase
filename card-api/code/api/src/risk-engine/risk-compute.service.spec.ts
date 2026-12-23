import { Test } from '@nestjs/testing';
import { RiskComputeService, type RiskComputeHolding } from './risk-compute.service';
import { setRng, resetRng, makeMulberry32 } from '@23-street/risk-core/math/prng';

// Deterministic seed makes mcVaR + histVaR comparisons stable.
const SEED = 0x1ce_5eed;

async function buildService(): Promise<RiskComputeService> {
  const moduleRef = await Test.createTestingModule({
    providers: [RiskComputeService],
  }).compile();
  return moduleRef.get(RiskComputeService);
}

describe('RiskComputeService', () => {
  beforeEach(() => setRng(makeMulberry32(SEED)));
  afterAll(() => resetRng());

  it('empty portfolio → credit is just cash, all VaR bands zeroed', async () => {
    const svc = await buildService();

    const result = svc.compute({ holdings: [], cashValue: 50_000 });

    expect(result.meta.equityMV).toBe(0);
    expect(result.parametric.v99).toBe(0);
    expect(result.mc.v99).toBe(0);
    expect(result.hist).toBeNull();
    expect(result.concentration).toBeNull();
    expect(result.credit.effColl).toBe(50_000); // cash only
    // No equity → blendedLTV is 0 → creditLim ends at 0 even with cash.
    // (Cash-only collateral is post-MVP scope; placeholder semantics.)
    expect(result.credit.creditLim).toBe(0);
  });

  it('single AAPL position runs the full pipeline cleanly', async () => {
    const svc = await buildService();
    const holdings: RiskComputeHolding[] = [
      {
        id: 'h1',
        symbol: 'AAPL',
        quantity: 100,
        marketValue: 20_000,
        vol: 0.28,
      },
    ];

    const result = svc.compute({ holdings, cashValue: 5_000 });

    expect(result.meta.equityMV).toBe(20_000);
    expect(result.meta.weights).toEqual([1]);
    expect(result.parametric.v99).toBeGreaterThan(0);
    expect(result.parametric.v99p).toBeGreaterThan(0);
    expect(result.haircut10d).toBeGreaterThan(0);
    expect(result.haircut10d).toBeLessThanOrEqual(0.5);
    expect(result.concentration).not.toBeNull();
    expect(result.concentration!.maxWeight).toBe(1);
    expect(result.concentration!.maxTicker).toBe('AAPL');
    expect(result.credit.creditLim).toBeGreaterThan(0);
    // Blended credit ≤ effective collateral (sanity check on the LTV pipeline).
    expect(result.credit.creditLim).toBeLessThanOrEqual(result.credit.effColl);
  });

  it('two-position portfolio: weights + concentration are correct', async () => {
    const svc = await buildService();
    const holdings: RiskComputeHolding[] = [
      { id: 'a', symbol: 'AAPL', quantity: 100, marketValue: 30_000, vol: 0.28 },
      { id: 'b', symbol: 'MSFT', quantity: 50, marketValue: 20_000, vol: 0.22 },
    ];

    const result = svc.compute({ holdings, cashValue: 0 });

    expect(result.meta.equityMV).toBe(50_000);
    expect(result.meta.weights[0]).toBeCloseTo(0.6);
    expect(result.meta.weights[1]).toBeCloseTo(0.4);
    expect(result.concentration!.hhi).toBeCloseTo(0.6 ** 2 + 0.4 ** 2);
    expect(result.concentration!.maxTicker).toBe('AAPL');
    expect(result.credit.creditLim).toBeGreaterThan(0);
  });

  it('high-vol single position gets a tighter posVolTier than a low-vol one', async () => {
    const svc = await buildService();
    const lowVol = svc.compute({
      holdings: [
        { id: '1', symbol: 'BND', quantity: 100, marketValue: 10_000, vol: 0.08 },
      ],
      cashValue: 0,
    });
    const highVol = svc.compute({
      holdings: [
        { id: '1', symbol: 'TSLA', quantity: 100, marketValue: 10_000, vol: 0.6 },
      ],
      cashValue: 0,
    });

    // posVolTier: vol<0.15 → 0.60; vol>=0.50 → 0.30.
    expect(lowVol.credit.blendedLTV).toBeGreaterThan(highVol.credit.blendedLTV);
    expect(lowVol.credit.creditLim).toBeGreaterThan(highVol.credit.creditLim);
  });

  it('concentrated single name gets penalised vs diversified at same MV', async () => {
    const svc = await buildService();
    const concentrated = svc.compute({
      holdings: [
        { id: '1', symbol: 'NVDA', quantity: 50, marketValue: 100_000, vol: 0.45 },
      ],
      cashValue: 0,
    });
    const diversified = svc.compute({
      holdings: [
        { id: '1', symbol: 'A', quantity: 50, marketValue: 25_000, vol: 0.25 },
        { id: '2', symbol: 'B', quantity: 50, marketValue: 25_000, vol: 0.25 },
        { id: '3', symbol: 'C', quantity: 50, marketValue: 25_000, vol: 0.25 },
        { id: '4', symbol: 'D', quantity: 50, marketValue: 25_000, vol: 0.25 },
      ],
      cashValue: 0,
    });

    // Concentrated runs into posConcPenalty (weight 1.0 → 0.15) AND high-vol
    // tier (vol 0.45 → 0.40). Net per-position LTV: max(0, 0.40 - 0.15) = 0.25.
    // Diversified: each position weight 0.25 → no penalty; vol 0.25 → posVolTier
    // = 0.50. Net per-position LTV: 0.50 (then clipped by mvCeiling for $100k).
    expect(diversified.credit.blendedLTV).toBeGreaterThan(concentrated.credit.blendedLTV);
  });

  it('correlation matrix builds when log returns are provided', async () => {
    const svc = await buildService();
    // Mildly anti-correlated noise — non-pathological so portfolio vol > 0.
    const seriesA = Array.from(
      { length: 50 },
      (_, i) => Math.sin(i / 5) * 0.01 + (i % 3 === 0 ? 0.005 : 0),
    );
    const seriesB = Array.from(
      { length: 50 },
      (_, i) => -Math.sin(i / 5) * 0.01 + (i % 4 === 0 ? 0.003 : 0),
    );

    const result = svc.compute({
      holdings: [
        { id: 'a', symbol: 'A', quantity: 100, marketValue: 10_000, vol: 0.2, logReturns: seriesA },
        { id: 'b', symbol: 'B', quantity: 100, marketValue: 10_000, vol: 0.2, logReturns: seriesB },
      ],
      cashValue: 0,
    });

    expect(result.meta.correlationCoverage).toBe(1);
    // Negatively-correlated holdings reduce port vol vs the equicorrelation
    // fallback (rho=0.45) that a no-log-returns version would use.
    const fallback = svc.compute({
      holdings: [
        { id: 'a', symbol: 'A', quantity: 100, marketValue: 10_000, vol: 0.2 },
        { id: 'b', symbol: 'B', quantity: 100, marketValue: 10_000, vol: 0.2 },
      ],
      cashValue: 0,
    });
    expect(result.parametric.portVolAnn).toBeLessThan(fallback.parametric.portVolAnn);
  });

  it('utilMultiplier applies the prevDayUtil drawdown to creditLim', async () => {
    const svc = await buildService();
    const holdings: RiskComputeHolding[] = [
      { id: 'h', symbol: 'AAPL', quantity: 100, marketValue: 20_000, vol: 0.28 },
    ];
    const fresh = svc.compute({ holdings, cashValue: 0, prevDayUtil: 0 });
    const heavy = svc.compute({ holdings, cashValue: 0, prevDayUtil: 0.92 });

    // util=0 → multiplier 1.0; 0.90 ≤ util < 0.95 → 0.75 per the credit ladder.
    expect(heavy.credit.creditLim).toBeLessThan(fresh.credit.creditLim);
    expect(heavy.credit.adjustedLTV / fresh.credit.adjustedLTV).toBeCloseTo(0.75);
  });
});
