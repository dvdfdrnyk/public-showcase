// Hermetic E2E test for the post-MVP risk engine path. Seeds a user with
// 5 clean USD-equity holdings via Prisma, overrides MarketDataService with
// deterministic ticker payloads (no live Yahoo dependency), hits
// /portfolio/summary via supertest, and asserts that:
//
//   - response shape matches the LendAPI seam (PLAID-LENDAPI-BOUNDARY §3.1)
//   - engine_v1_blended_ltv reason code lands (engine ran cleanly, no fallback)
//   - APR tier is connected_12pct (1200 bps)
//   - creditLimitRecommendation is at least the $1K floor (no upper cap)
//   - persisted risk_assessments row carries the same data
//
// Pairs with apps/api/tools/test-engine-live.mjs which exercises the same path
// with real Yahoo data. This spec is the regression gate (deterministic, CI-safe);
// the script is the smoke test (live but flaky).

import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import {
  MarketDataService,
  type TickerPayload,
} from '../src/market-data/market-data.service';

process.env.DATABASE_URL =
  process.env.DATABASE_URL ??
  'postgresql://test:test@localhost:5432/test?connection_limit=5';

// 08-03 replaced the `x-user-id` shortcut with a global bearer guard that
// derives `req.userId` from the token's principal. This e2e test authenticates
// as a cardholder via a pre-seeded demo bearer token whose userId is the fixed
// E2E user created in the test below. Set before the Nest app boots so
// TokenRegistry picks it up at construction.
const E2E_USER_ID = 'e2e-engine-user';
const E2E_BEARER = 'bearer-e2e-engine-cardholder';
// Hermetic: force THIS test's own token map regardless of any DEMO_BEARER_TOKENS
// already in the environment. `.env` now ships demo bearer tokens for the manual
// sweep, and the prior `?? ` form let that real map (which lacks E2E_BEARER) win
// → 401. ConfigModule respects pre-set process.env, so TokenRegistry resolves
// this token. Unconditional assignment keeps the e2e test self-contained.
process.env.DEMO_BEARER_TOKENS = JSON.stringify({
  [E2E_BEARER]: { userId: E2E_USER_ID, role: 'cardholder' },
});

// Deterministic ticker payload — any holding looks the same to the engine.
// vol = 28% annualised (typical large-cap equity).
// logReturns: 252 trading days of sin-wave-shaped daily returns with stdev
// roughly matching vol. Enough variation that the correlation matrix +
// histVaR have non-degenerate inputs.
function makeTickerPayload(symbol: string): TickerPayload {
  const logReturns: number[] = [];
  for (let i = 0; i < 252; i++) {
    // Mix in symbol-derived offset so different tickers don't have identical
    // return series (would make correlation matrix degenerate).
    const offset = symbol.charCodeAt(0) / 100;
    logReturns.push(0.018 * Math.sin(i / 7 + offset) + 0.003);
  }
  return {
    drift: 0.10,
    vol: 0.28,
    lastClose: 200,
    logReturns,
    adjClose: logReturns.map((_, i) => 100 + i * 0.5),
    timestamps: logReturns.map((_, i) => 1_700_000_000 + i * 86400),
  };
}

const SEED_HOLDINGS = [
  { ticker: 'AAPL', quantity: 100, institutionValue: 20_000, costBasis: 15_000 },
  { ticker: 'MSFT', quantity: 50, institutionValue: 20_000, costBasis: 17_000 },
  { ticker: 'NVDA', quantity: 30, institutionValue: 20_000, costBasis: 12_000 },
  { ticker: 'GOOGL', quantity: 120, institutionValue: 20_000, costBasis: 16_000 },
  { ticker: 'AMZN', quantity: 100, institutionValue: 20_000, costBasis: 14_000 },
];

describe('Risk engine — synthetic portfolio (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let userId: string;
  let getTickerMock: jest.Mock;

  beforeAll(async () => {
    getTickerMock = jest.fn(async (symbol: string) => makeTickerPayload(symbol));

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(MarketDataService)
      .useValue({
        getTicker: getTickerMock,
        getRfr: jest.fn(async () => ({ rate: 0.05, asOf: new Date().toISOString() })),
      })
      .compile();

    app = moduleFixture.createNestApplication();
    await app.init();
    prisma = moduleFixture.get(PrismaService);
  }, 30_000);

  afterAll(async () => {
    if (userId) {
      // Cascade-deletes plaid_items + holdings + risk_assessments.
      await prisma.user.delete({ where: { id: userId } }).catch(() => undefined);
    }
    await app.close();
  });

  it('engine_v1_blended_ltv fires with 100% coverage on 5 USD-equity holdings', async () => {
    // 1. Seed user
    // Use the fixed id the bearer token resolves to (the guard derives userId
    // from the token, not a header). Defensively clear any leftover row from a
    // prior aborted run (cascades to holdings / risk_assessments).
    await prisma.user.delete({ where: { id: E2E_USER_ID } }).catch(() => undefined);
    const user = await prisma.user.create({
      data: { id: E2E_USER_ID, email: `engine-test-${Date.now()}@local.test` },
    });
    userId = user.id;

    // 2. Seed synthetic plaid_item + securities + holdings via the dev endpoint
    //    (exercises the same seam the live script uses).
    const seedRes = await request(app.getHttpServer())
      .post('/dev/seed-portfolio')
      .send({ userId, holdings: SEED_HOLDINGS })
      .expect(201);

    expect(seedRes.body.holdingIds).toHaveLength(SEED_HOLDINGS.length);

    // 3. Hit /portfolio/summary — assess() runs inline
    const summaryRes = await request(app.getHttpServer())
      .get('/portfolio/summary')
      .set('Authorization', `Bearer ${E2E_BEARER}`)
      .expect(200);

    const { summary, assessment } = summaryRes.body;

    // Summary shape — totalValue is securities only because cash fetch fails
    // silently (no real plaid access_token in the secret store).
    expect(summary.securitiesValue).toBe(100_000);
    expect(summary.cashValue).toBe(0);
    expect(summary.activeItemCount).toBe(1);

    // Engine path ran cleanly — every reason code below indicates a successful
    // engine pass (no fallback, no coverage miss, no market-data failure).
    expect(assessment.reasonCodes).toContain('engine_v1_blended_ltv');
    expect(assessment.reasonCodes).toContain('plaid_connected');
    expect(assessment.reasonCodes).toContain('portfolio_present');
    expect(assessment.reasonCodes).not.toContain('engine_fallback_placeholder');
    expect(assessment.reasonCodes).not.toContain('coverage_below_80pct');
    expect(assessment.reasonCodes).not.toContain('market_data_fetch_failed');
    expect(assessment.reasonCodes).not.toContain('holding_excluded_no_ticker');

    expect(assessment.aprTier).toBe('connected_12pct');
    expect(assessment.aprBps).toBe(1200);

    // Credit limit is floor-clamped ($1K floor); no upper cap.
    expect(assessment.creditLimitRecommendation).toBeGreaterThanOrEqual(1_000);
    expect(Number.isFinite(assessment.creditLimitRecommendation)).toBe(true);

    // MarketDataService.getTicker called once per ticker (5 total).
    expect(getTickerMock).toHaveBeenCalledTimes(SEED_HOLDINGS.length);
    for (const h of SEED_HOLDINGS) {
      expect(getTickerMock).toHaveBeenCalledWith(h.ticker, '2y');
    }

    // 4. Persisted assessment row matches the response
    const persisted = await prisma.riskAssessment.findFirst({
      where: { userId },
      orderBy: { computedAt: 'desc' },
    });
    expect(persisted).not.toBeNull();
    expect(persisted!.aprTier).toBe('connected_12pct');
    expect(persisted!.aprBps).toBe(1200);
    expect(persisted!.reasonCodes).toContain('engine_v1_blended_ltv');
    expect(persisted!.creditLimitRecommendation).toBe(assessment.creditLimitRecommendation);
  }, 30_000);

  it('resilient fetch: one un-priceable holding is excluded — engine still runs (no fallback)', async () => {
    // ③ 2026-06-16 market-data fix: a single un-priceable holding (delisted
    // ticker, expired option, transient Yahoo blip) must NOT null the whole batch
    // and silently drop the user to the placeholder ladder. It folds into the
    // coverage report; the existing 80% gate still passes here (97.5% covered).
    await prisma.user.delete({ where: { id: E2E_USER_ID } }).catch(() => undefined);
    await prisma.user.create({
      data: { id: E2E_USER_ID, email: `engine-resilient-${Date.now()}@local.test` },
    });

    // getTicker rejects ONLY for the delisted ticker; clean ones price normally —
    // exactly the Promise.allSettled scenario the fix is for.
    getTickerMock.mockImplementation(async (symbol: string) => {
      if (symbol === 'ACHN') throw new Error('Yahoo 404 for ACHN (delisted)');
      return makeTickerPayload(symbol);
    });

    // 4 clean @ $20k + ACHN @ $2k → excluding ACHN leaves 80k/82k = 97.5% ≥ 80%.
    const MIXED = [
      { ticker: 'AAPL', quantity: 100, institutionValue: 20_000, costBasis: 15_000 },
      { ticker: 'MSFT', quantity: 50, institutionValue: 20_000, costBasis: 17_000 },
      { ticker: 'GOOGL', quantity: 120, institutionValue: 20_000, costBasis: 16_000 },
      { ticker: 'AMZN', quantity: 100, institutionValue: 20_000, costBasis: 14_000 },
      { ticker: 'ACHN', quantity: 1000, institutionValue: 2_000, costBasis: 5_000 },
    ];
    await request(app.getHttpServer())
      .post('/dev/seed-portfolio')
      .send({ userId: E2E_USER_ID, holdings: MIXED })
      .expect(201);

    const res = await request(app.getHttpServer())
      .get('/portfolio/summary')
      .set('Authorization', `Bearer ${E2E_BEARER}`)
      .expect(200);

    const { assessment } = res.body;
    // Engine ran on the 4 priceable holdings; ACHN was excluded, not fatal.
    expect(assessment.reasonCodes).toContain('engine_v1_blended_ltv');
    expect(assessment.reasonCodes).toContain('holding_excluded_market_data');
    expect(assessment.reasonCodes).not.toContain('market_data_fetch_failed');
    expect(assessment.reasonCodes).not.toContain('engine_fallback_placeholder');
    expect(assessment.aprTier).toBe('connected_12pct');
    expect(assessment.creditLimitRecommendation).toBeGreaterThanOrEqual(1_000);
  }, 30_000);
});
