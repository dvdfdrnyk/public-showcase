/**
 * Req 13 — Plaid cancel / failed-exchange transactional integrity (plan 08-08).
 *
 * A cancelled or failed token-exchange MUST leave NO `plaidItem` row and NO
 * partial `riskAssessment` row for that user — the exchange is all-or-nothing
 * (threat T-08-25). `PortfolioService.exchangePublicToken` (08-08) wraps the
 * item-create + initial holdings ingest in a SINGLE `prisma.$transaction`, so a
 * failure anywhere along the chain rolls back to zero persisted rows.
 *
 * This is a LIVE integration test: it bootstraps PortfolioService against the
 * real PrismaService + dev Postgres (DATABASE_URL), drives a FAILED
 * `exchange-token` through a mocked Plaid client, then queries Prisma and
 * asserts 0 `plaidItem` + 0 `riskAssessment` rows for the user.
 *
 * Two failure modes are exercised, both of which previously could leave an
 * orphan `plaidItem` row (the regression this spec guards):
 *   (a) holdings fetch throws AFTER a successful token exchange — the pre-persist
 *       Plaid round-trip fails, so nothing is written.
 *   (b) the holdings INSERT fails INSIDE the transaction (a holding referencing
 *       a security the securities-upsert never produced) — the item-create that
 *       already ran inside the same tx is ROLLED BACK. This is the real
 *       transactional guarantee, not just a pre-persist guard.
 *
 * THREAT NOTE (T-08-02, accept): synthetic seeded user + mocked Plaid tokens.
 *
 * Requires a live Postgres + exported DATABASE_URL (docker `23-street-db`,
 * localhost:5432). Skips cleanly if DATABASE_URL is unset so CI without a DB
 * does not hard-fail (the demo/parity gate runs it with the DB up).
 */
import { Test } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { PortfolioService } from '../portfolio.service';
import { PrismaService } from '../../prisma/prisma.service';
import { PLAID_CLIENT } from '../plaid/plaid-client.provider';
import { PlaidSecretsService } from '../secrets/plaid-secrets.service';

const CANCEL_USER_EMAIL = 'seed-plaid-cancel-user@example.test';
const FAKE_ACCESS_TOKEN = 'access-sandbox-cancel-test';
const FAKE_ITEM_ID = 'item-cancel-test-0001';

const hasDb = !!process.env.DATABASE_URL;
const describeDb = hasDb ? describe : describe.skip;

describeDb('Plaid cancel / failed-exchange leaves no rows (Req 13, transactional)', () => {
  let prisma: PrismaService;
  let userId: string;

  // A stored access token tracker so we can assert the failed exchange does not
  // leave a dangling credential either (the service invalidates on rollback).
  const storedTokens = new Set<string>();

  // Mocked Plaid client: exchange + itemGet succeed; the holdings call is what
  // we vary per test to drive the two failure modes.
  let investmentsHoldingsGet: jest.Mock;

  const buildPlaidMock = () => ({
    itemPublicTokenExchange: jest.fn(async () => ({
      data: { access_token: FAKE_ACCESS_TOKEN, item_id: FAKE_ITEM_ID },
    })),
    itemGet: jest.fn(async () => ({
      data: { item: { institution_id: null } },
    })),
    investmentsHoldingsGet,
    // ACATS capture is best-effort post-commit; never reached on a failed exchange.
    investmentsAuthGet: jest.fn(async () => ({ data: { numbers: { acats: [] }, owners: [] } })),
  });

  const secretsMock = {
    putAccessToken: jest.fn(async (_u: string, _i: string, token: string) => {
      storedTokens.add(token);
    }),
    invalidate: jest.fn(async (_u: string, _i: string) => {
      storedTokens.delete(FAKE_ACCESS_TOKEN);
    }),
    getAccessToken: jest.fn(async () => FAKE_ACCESS_TOKEN),
  };

  async function bootService(): Promise<PortfolioService> {
    const moduleRef = await Test.createTestingModule({
      providers: [
        PortfolioService,
        PrismaService,
        { provide: PLAID_CLIENT, useValue: buildPlaidMock() },
        { provide: PlaidSecretsService, useValue: secretsMock },
        { provide: ConfigService, useValue: { get: jest.fn(() => undefined) } },
      ],
    }).compile();
    prisma = moduleRef.get(PrismaService);
    await prisma.$connect();
    return moduleRef.get(PortfolioService);
  }

  async function rowCountsFor(uid: string) {
    const [plaidItemRows, riskAssessmentRows] = await Promise.all([
      prisma.plaidItem.count({ where: { userId: uid } }),
      prisma.riskAssessment.count({ where: { userId: uid } }),
    ]);
    return { plaidItemRows, riskAssessmentRows };
  }

  beforeAll(async () => {
    investmentsHoldingsGet = jest.fn();
    const svc = await bootService();
    // Seed the FK-required user.
    const user = await prisma.user.upsert({
      where: { email: CANCEL_USER_EMAIL },
      update: {},
      create: { email: CANCEL_USER_EMAIL },
    });
    userId = user.id;
    // Clean any residue from a prior run.
    await prisma.plaidItem.deleteMany({ where: { userId } });
    await prisma.riskAssessment.deleteMany({ where: { userId } });
    (svc as unknown as { __test?: true }).__test = true;
  });

  afterEach(() => {
    storedTokens.clear();
    jest.clearAllMocks();
  });

  afterAll(async () => {
    if (!prisma) return;
    await prisma.portfolioHolding.deleteMany({ where: { userId } }).catch(() => undefined);
    await prisma.plaidItem.deleteMany({ where: { userId } }).catch(() => undefined);
    await prisma.riskAssessment.deleteMany({ where: { userId } }).catch(() => undefined);
    await prisma.user.delete({ where: { id: userId } }).catch(() => undefined);
    await prisma.$disconnect();
  });

  it('(a) holdings-fetch failure after token exchange persists NO rows', async () => {
    investmentsHoldingsGet = jest.fn(async () => {
      throw new Error('PLAID_HOLDINGS_FETCH_FAILED (simulated cancel/failure)');
    });
    const svc = await bootService();

    await expect(svc.exchangePublicToken(userId, 'public-sandbox-cancel')).rejects.toThrow();

    const counts = await rowCountsFor(userId);
    expect(counts.plaidItemRows).toBe(0);
    expect(counts.riskAssessmentRows).toBe(0);
  });

  it('(b) holdings INSERT failure inside the tx ROLLS BACK the item-create (all-or-nothing)', async () => {
    // Holdings reference a security_id that the (empty) securities upsert never
    // produces → securityIdMap.get(...) is undefined → the in-tx createMany
    // throws → the plaidItem.upsert that already ran in the SAME tx rolls back.
    investmentsHoldingsGet = jest.fn(async () => ({
      data: {
        securities: [], // no securities → the holding's securityId is unresolved
        accounts: [{ account_id: 'acct-1' }],
        holdings: [
          {
            account_id: 'acct-1',
            security_id: 'sec-never-upserted',
            quantity: 10,
            institution_value: 1000,
            institution_price: 100,
          },
        ],
      },
    }));
    const svc = await bootService();

    await expect(svc.exchangePublicToken(userId, 'public-sandbox-cancel')).rejects.toThrow();

    // The transactional guarantee: even though the item-create ran inside the
    // tx, the holdings-insert failure rolled it back → zero rows.
    const counts = await rowCountsFor(userId);
    expect(counts.plaidItemRows).toBe(0);
    expect(counts.riskAssessmentRows).toBe(0);

    // And no dangling credential — the service invalidated the access token on
    // rollback (a failed exchange truly persisted nothing).
    expect(storedTokens.has(FAKE_ACCESS_TOKEN)).toBe(false);
  });
});
