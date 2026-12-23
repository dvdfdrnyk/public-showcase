import { PortfolioChartService } from './portfolio-chart.service';

/**
 * Phase 08 resume — Chart Stage 1 reconstruction unit specs (no DB / no network).
 * Mocks Prisma holdings + verdict and MarketDataService daily closes, then asserts
 * the value curve = Σ(qty × close) per day and the credit overlay = effectiveLTV ×
 * portfolio (effectiveLTV = creditLimit / current MV → credit equals the headline
 * limit at the right edge).
 */
describe('PortfolioChartService.getChart', () => {
  // 3 aligned trading days.
  const TS = [1_700_000_000, 1_700_086_400, 1_700_172_800];
  const tickerData: Record<string, { adjClose: number[]; timestamps: number[] }> = {
    AAPL: { adjClose: [100, 110, 120], timestamps: TS },
    MSFT: { adjClose: [200, 210, 220], timestamps: TS },
  };

  function build(opts: {
    holdings: Array<{ ticker: string | null; type: string | null; quantity: number }>;
    creditLimit?: number | null;
  }) {
    const findMany = jest.fn(async () =>
      opts.holdings.map((h) => ({
        quantity: h.quantity,
        security: { tickerSymbol: h.ticker, type: h.type },
      })),
    );
    const findFirst = jest.fn(async () =>
      opts.creditLimit == null ? null : { creditLimitRecommendation: opts.creditLimit },
    );
    const prisma = {
      portfolioHolding: { findMany },
      riskAssessment: { findFirst },
    };
    const getTicker = jest.fn(async (sym: string) => {
      const d = tickerData[sym];
      if (!d) throw new Error(`no data for ${sym}`);
      return { drift: 0, vol: 0, lastClose: d.adjClose.at(-1)!, logReturns: [], ...d };
    });
    const service = new PortfolioChartService(prisma as any, { getTicker } as any);
    return { service, getTicker };
  }

  it('reconstructs Σ(qty×close) per day with a proportional credit overlay', async () => {
    // AAPL 10 sh + MSFT 5 sh; creditLimit 1150 → effectiveLTV = 1150/2300 = 0.5.
    const { service } = build({
      holdings: [
        { ticker: 'AAPL', type: 'equity', quantity: 10 },
        { ticker: 'MSFT', type: 'equity', quantity: 5 },
      ],
      creditLimit: 1150,
    });

    const series = await service.getChart('u1');

    expect(series.ALL.map((p) => p.portfolio)).toEqual([2000, 2150, 2300]);
    // credit = 0.5 × portfolio; right edge == headline limit (1150).
    expect(series.ALL.map((p) => p.credit)).toEqual([1000, 1075, 1150]);
    expect(series.ALL.at(-1)!.credit).toBe(1150);
    // dates are ISO strings derived from the (seconds) timestamps.
    expect(series.ALL[0].date).toBe(new Date(TS[0] * 1000).toISOString());
    // 1M window (22 trading days) clamps to the available 3 points.
    expect(series['1M']).toHaveLength(3);
    expect(series['1D']).toHaveLength(2); // last two days
  });

  it('aggregates the same ticker across accounts (multi-account → one curve)', async () => {
    const { service } = build({
      holdings: [
        { ticker: 'AAPL', type: 'equity', quantity: 6 },
        { ticker: 'AAPL', type: 'equity', quantity: 4 }, // second account, same ticker
      ],
      creditLimit: 600,
    });
    const series = await service.getChart('u1');
    // 10 AAPL total → [1000, 1100, 1200].
    expect(series.ALL.map((p) => p.portfolio)).toEqual([1000, 1100, 1200]);
  });

  it('returns empty series when there are no priceable holdings', async () => {
    const { service } = build({
      holdings: [
        // an option leg (derivative, OCC ticker) is not a priceable equity/etf.
        { ticker: 'AAPL261218C00200000', type: 'derivative', quantity: -1 },
      ],
      creditLimit: 0,
    });
    const series = await service.getChart('u1');
    expect(series.ALL).toEqual([]);
    expect(series['1M']).toEqual([]);
  });

  it('zero credit overlay when no verdict yet (credit line flat at 0)', async () => {
    const { service } = build({
      holdings: [{ ticker: 'AAPL', type: 'equity', quantity: 10 }],
      creditLimit: null,
    });
    const series = await service.getChart('u1');
    expect(series.ALL.map((p) => p.portfolio)).toEqual([1000, 1100, 1200]);
    expect(series.ALL.every((p) => p.credit === 0)).toBe(true);
  });
});
