import { Test } from '@nestjs/testing';
import { PrismaService } from '../prisma/prisma.service';
import { RiskInputAdapter, MIN_COVERAGE_PCT } from './risk-input.adapter';

// The adapter coerces every numeric column via Number(...), which works
// identically for Prisma's Decimal and for plain JS numbers — no need to
// pull in Decimal here just for fixtures.
type HoldingRow = {
  id: string;
  quantity: number;
  institutionValue: number | null;
  costBasis: number | null;
  isoCurrencyCode: string | null;
  security: {
    tickerSymbol: string | null;
    closePrice: number | null;
    isoCurrencyCode: string | null;
    name: string | null;
  };
};

const ctx = { cashValue: 5_000, asOf: new Date('2026-05-08T00:00:00Z') };

function makeHolding(overrides: Partial<HoldingRow> = {}): HoldingRow {
  // Spread merges so explicit `null` overrides (e.g., institutionValue: null)
  // are honored — `??` defaults would silently swallow them.
  const baseSecurity: HoldingRow['security'] = {
    tickerSymbol: 'AAPL',
    closePrice: 100,
    isoCurrencyCode: 'USD',
    name: 'Apple Inc.',
  };
  const base: HoldingRow = {
    id: 'h1',
    quantity: 10,
    institutionValue: 1_000,
    costBasis: null,
    isoCurrencyCode: null,
    security: baseSecurity,
  };
  return {
    ...base,
    ...overrides,
    security: { ...baseSecurity, ...(overrides.security ?? {}) },
  };
}

async function buildAdapter(holdings: HoldingRow[]): Promise<RiskInputAdapter> {
  const moduleRef = await Test.createTestingModule({
    providers: [
      RiskInputAdapter,
      {
        provide: PrismaService,
        useValue: {
          portfolioHolding: { findMany: jest.fn().mockResolvedValue(holdings) },
        },
      },
    ],
  }).compile();
  return moduleRef.get(RiskInputAdapter);
}

describe('RiskInputAdapter', () => {
  it('happy path: USD + ticker + institutionValue → included', async () => {
    const adapter = await buildAdapter([makeHolding()]);

    const { input, coverage } = await adapter.buildInput('u1', ctx);

    expect(input.holdings).toEqual([
      { symbol: 'AAPL', quantity: 10, marketValue: 1_000 },
    ]);
    expect(input.totalValue).toBe(6_000); // 1_000 covered + 5_000 cash
    expect(input.cashValue).toBe(5_000);
    expect(coverage.coveredValueUsd).toBe(1_000);
    expect(coverage.excludedValueUsd).toBe(0);
    expect(coverage.coveragePct).toBe(1);
    expect(coverage.meetsThreshold).toBe(true);
    expect(coverage.thresholdPct).toBe(MIN_COVERAGE_PCT);
    expect(coverage.excluded).toHaveLength(0);
  });

  it('null ticker → excluded with holding_excluded_no_ticker', async () => {
    const adapter = await buildAdapter([
      makeHolding({
        id: 'mutual',
        security: {
          tickerSymbol: null,
          closePrice: Number(50),
          isoCurrencyCode: 'USD',
          name: 'Some Mutual Fund',
        },
      }),
    ]);

    const { input, coverage } = await adapter.buildInput('u1', ctx);

    expect(input.holdings).toHaveLength(0);
    expect(coverage.excluded).toEqual([
      {
        holdingId: 'mutual',
        securityName: 'Some Mutual Fund',
        symbol: null,
        marketValue: 1_000,
        reasonCode: 'holding_excluded_no_ticker',
      },
    ]);
    expect(coverage.coveragePct).toBe(0);
    expect(coverage.meetsThreshold).toBe(false);
  });

  it('non-USD currency → excluded with holding_excluded_non_usd (even with ticker)', async () => {
    const adapter = await buildAdapter([
      makeHolding({
        id: 'gbp',
        isoCurrencyCode: 'GBP',
        security: {
          tickerSymbol: 'BARC.L',
          closePrice: Number(2),
          isoCurrencyCode: 'GBP',
          name: 'Barclays',
        },
      }),
    ]);

    const { coverage } = await adapter.buildInput('u1', ctx);

    expect(coverage.excluded[0].reasonCode).toBe('holding_excluded_non_usd');
    expect(coverage.excluded[0].symbol).toBe('BARC.L');
  });

  it('null institutionValue with valid closePrice → falls back to quantity * closePrice', async () => {
    const adapter = await buildAdapter([
      makeHolding({
        institutionValue: null,
        quantity: Number(7),
        security: {
          tickerSymbol: 'MSFT',
          closePrice: Number(420),
          isoCurrencyCode: 'USD',
          name: 'Microsoft',
        },
      }),
    ]);

    const { input, coverage } = await adapter.buildInput('u1', ctx);

    expect(input.holdings[0].marketValue).toBe(2_940); // 7 * 420
    expect(coverage.coveredValueUsd).toBe(2_940);
    expect(coverage.meetsThreshold).toBe(true);
  });

  it('null institutionValue + null closePrice → excluded with holding_excluded_no_value', async () => {
    const adapter = await buildAdapter([
      makeHolding({
        id: 'private',
        institutionValue: null,
        security: {
          tickerSymbol: null,
          closePrice: null,
          isoCurrencyCode: 'USD',
          name: 'Private Co',
        },
      }),
    ]);

    const { coverage } = await adapter.buildInput('u1', ctx);

    expect(coverage.excluded[0].reasonCode).toBe('holding_excluded_no_value');
    expect(coverage.excludedValueUsd).toBe(0); // unknown value can't be added to excluded total
  });

  it('mixed coverage above threshold (90% USD, 10% non-USD) → meetsThreshold=true', async () => {
    const adapter = await buildAdapter([
      makeHolding({ id: 'a', institutionValue: Number(9_000) }),
      makeHolding({
        id: 'b',
        institutionValue: Number(1_000),
        isoCurrencyCode: 'EUR',
        security: {
          tickerSymbol: 'SAP',
          closePrice: Number(100),
          isoCurrencyCode: 'EUR',
          name: 'SAP',
        },
      }),
    ]);

    const { coverage } = await adapter.buildInput('u1', ctx);

    expect(coverage.coveredValueUsd).toBe(9_000);
    expect(coverage.excludedValueUsd).toBe(1_000);
    expect(coverage.coveragePct).toBeCloseTo(0.9);
    expect(coverage.meetsThreshold).toBe(true);
  });

  it('mixed coverage below threshold (70% USD) → meetsThreshold=false', async () => {
    const adapter = await buildAdapter([
      makeHolding({ id: 'a', institutionValue: Number(7_000) }),
      makeHolding({
        id: 'b',
        institutionValue: Number(3_000),
        security: {
          tickerSymbol: null,
          closePrice: Number(50),
          isoCurrencyCode: 'USD',
          name: 'Untradeable',
        },
      }),
    ]);

    const { coverage } = await adapter.buildInput('u1', ctx);

    expect(coverage.coveragePct).toBeCloseTo(0.7);
    expect(coverage.meetsThreshold).toBe(false);
  });

  it('empty portfolio → coverage 100% (no securities to cover)', async () => {
    const adapter = await buildAdapter([]);

    const { input, coverage } = await adapter.buildInput('u1', ctx);

    expect(input.holdings).toHaveLength(0);
    expect(input.totalValue).toBe(5_000); // cash only
    expect(coverage.securitiesValueUsd).toBe(0);
    expect(coverage.coveragePct).toBe(1);
    expect(coverage.meetsThreshold).toBe(true);
  });

  it('costBasis passes through when present, omitted when null', async () => {
    const adapter = await buildAdapter([
      makeHolding({ id: 'with', costBasis: Number(800) }),
      makeHolding({ id: 'without', costBasis: null }),
    ]);

    const { input } = await adapter.buildInput('u1', ctx);

    expect(input.holdings[0]).toHaveProperty('costBasis', 800);
    expect(input.holdings[1]).not.toHaveProperty('costBasis');
  });
});

describe('RiskInputAdapter — excludeHoldingIds (Phase 5.1 D-10 Option ii)', () => {
  it('drops holdings whose id is in options.excludeHoldingIds and records reasonCode holding_excluded_eligibility', async () => {
    const h1 = makeHolding({ id: 'h1', institutionValue: 1_000 });
    const h2 = makeHolding({ id: 'h2', institutionValue: 2_000 });
    const h3 = makeHolding({ id: 'h3', institutionValue: 3_000 });
    const adapter = await buildAdapter([h1, h2, h3]);

    const { input, coverage } = await adapter.buildInput('u1', ctx, {
      excludeHoldingIds: new Set(['h1']),
    });

    expect(input.holdings).toHaveLength(2);
    expect(coverage.excluded.find((e) => e.holdingId === 'h1')?.reasonCode).toBe(
      'holding_excluded_eligibility',
    );
    expect(coverage.excludedValueUsd).toBeGreaterThanOrEqual(1_000);
  });

  it('no-ops when options.excludeHoldingIds is undefined (back-compat)', async () => {
    const h1 = makeHolding({ id: 'h1', institutionValue: 1_000 });
    const h2 = makeHolding({ id: 'h2', institutionValue: 2_000 });
    const adapter = await buildAdapter([h1, h2]);

    const { input, coverage } = await adapter.buildInput('u1', ctx);

    expect(input.holdings).toHaveLength(2);
    expect(coverage.excluded).toHaveLength(0);
  });

  it('no-ops when options.excludeHoldingIds is an empty Set (back-compat)', async () => {
    const h1 = makeHolding({ id: 'h1', institutionValue: 1_000 });
    const adapter = await buildAdapter([h1]);

    const { input } = await adapter.buildInput('u1', ctx, {
      excludeHoldingIds: new Set<string>(),
    });

    expect(input.holdings).toHaveLength(1);
  });
});
