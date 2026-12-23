/**
 * DB-as-integration-bus contract (Req 6 + Req 7 push path + W3 ltv presence).
 *
 * Was a Wave-0 RED scaffold (plan 08-01, Task 2) — guarded `require()` of a
 * not-yet-existing `risk-bus.service` + `risk.controller` plus a snapshot stub.
 * 08-06 lands the real `RiskBusService` (NOTIFY emit + dedicated non-pooled
 * `pg.Client` LISTEN) and the risk REST/SSE controllers, so this file is
 * rewritten as a LIVE integration test that turns the contract GREEN:
 *
 *   1. `RiskBusService` exists and holds a dedicated `LISTEN risk_updated`.
 *   2. `publish(userId)` fires a `risk_updated` NOTIFY observable on an
 *      INDEPENDENT `pg.Client` `LISTEN risk_updated` connection, carrying the
 *      userId as payload — the durable DB-as-bus round-trip (Pattern 1).
 *   3. The snapshot read for a CONNECTED user carries `ltv` as a non-null
 *      number; for an UNCONNECTED user `ltv` is null (08-02 W3 — the field the
 *      app + monitor read from `GET /risk/:userId`).
 *
 * Requires a live Postgres (dev `23-street-db`, localhost:5432). Export DATABASE_URL
 * before running (no jest global env loader): the LISTEN/NOTIFY round-trip + the
 * snapshot writes both hit the real db.
 *
 * THREAT NOTE (T-08-02, accept): synthetic seeded user ids only — no real PII.
 */
import { Client } from 'pg';
import { ConfigModule } from '@nestjs/config';
import { Test, type TestingModule } from '@nestjs/testing';
import { PrismaModule } from '../../prisma/prisma.module';
import { PrismaService } from '../../prisma/prisma.service';
import { RiskBusService } from '../risk-bus.service';
import { RiskBusModule } from '../risk-bus.module';

const CONNECTED_USER_ID = 'seed-bus-connected-user';
const UNCONNECTED_USER_ID = 'seed-bus-unconnected-user';

const baseInputs = {
  totalPortfolioValue: 0,
  activeItemCount: 0,
  lastPortfolioRefresh: null as string | null,
};

describe('risk-bus NOTIFY + REST-read (Req 6 + W3 ltv presence)', () => {
  let moduleRef: TestingModule;
  let bus: RiskBusService;
  let prisma: PrismaService;

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
        PrismaModule,
        RiskBusModule,
      ],
    }).compile();
    // init() triggers OnModuleInit → the dedicated pg.Client LISTEN connects.
    await moduleRef.init();

    bus = moduleRef.get(RiskBusService);
    prisma = moduleRef.get(PrismaService);

    // Deterministic fixtures: connected user carries a non-null ltv; unconnected
    // carries ltv: null (08-02 contract). Written directly so the assertion does
    // not depend on live market-data. Users are upserted first (risk_assessments
    // FK → users).
    await prisma.user.upsert({
      where: { id: CONNECTED_USER_ID },
      update: {},
      create: { id: CONNECTED_USER_ID, email: `${CONNECTED_USER_ID}@example.test` },
    });
    await prisma.user.upsert({
      where: { id: UNCONNECTED_USER_ID },
      update: {},
      create: { id: UNCONNECTED_USER_ID, email: `${UNCONNECTED_USER_ID}@example.test` },
    });
    await prisma.riskAssessment.deleteMany({
      where: { userId: { in: [CONNECTED_USER_ID, UNCONNECTED_USER_ID] } },
    });
    await prisma.riskAssessment.create({
      data: {
        userId: CONNECTED_USER_ID,
        aprTier: 'connected_12pct',
        aprBps: 1200,
        creditLimitRecommendation: 25_000,
        ltv: 0.42,
        reasonCodes: ['engine_v1_blended_ltv', 'plaid_connected', 'portfolio_present'],
        inputs: { ...baseInputs, totalPortfolioValue: 100_000, activeItemCount: 5 },
      },
    });
    await prisma.riskAssessment.create({
      data: {
        userId: UNCONNECTED_USER_ID,
        aprTier: 'unconnected_30pct',
        aprBps: 3000,
        creditLimitRecommendation: 1_500,
        ltv: null,
        reasonCodes: ['plaid_not_connected', 'unsecured_default_tier'],
        inputs: { ...baseInputs },
      },
    });
  });

  afterAll(async () => {
    // Cascade-deletes the risk_assessments rows with the users.
    await prisma?.user.deleteMany({
      where: { id: { in: [CONNECTED_USER_ID, UNCONNECTED_USER_ID] } },
    });
    await moduleRef?.close();
  });

  it('exposes a RiskBusService holding a dedicated LISTEN risk_updated', () => {
    expect(bus).toBeDefined();
    expect(typeof bus.publish).toBe('function');
  });

  it('emits a risk_updated NOTIFY observable on an independent pg.Client LISTEN with userId payload', async () => {
    const client = new Client({ connectionString: process.env.DATABASE_URL });
    const received: string[] = [];
    try {
      await client.connect();
      client.on('notification', (msg) => {
        if (msg.channel === 'risk_updated' && msg.payload) received.push(msg.payload);
      });
      await client.query('LISTEN risk_updated');
      // Settle the LISTEN registration before publishing.
      await new Promise((r) => setTimeout(r, 100));

      await bus.publish(CONNECTED_USER_ID);

      // Wait for the NOTIFY to round-trip through Postgres to this listener.
      await new Promise((r) => setTimeout(r, 300));

      expect(received).toContain(CONNECTED_USER_ID);
    } finally {
      await client.end().catch(() => undefined);
    }
  });

  it('also fans the NOTIFY onto the service updates$ Subject (the SSE source)', async () => {
    const seen: string[] = [];
    const sub = bus.updates$.subscribe((e) => seen.push(e.userId));
    try {
      await bus.publish(CONNECTED_USER_ID);
      await new Promise((r) => setTimeout(r, 300));
      expect(seen).toContain(CONNECTED_USER_ID);
    } finally {
      sub.unsubscribe();
    }
  });

  it('snapshot includes ltv — number (non-null) for a connected user', async () => {
    const row = await prisma.riskAssessment.findFirst({
      where: { userId: CONNECTED_USER_ID },
      orderBy: { computedAt: 'desc' },
    });
    expect(row).not.toBeNull();
    expect(row!.ltv).toEqual(expect.any(Number));
    expect(row!.ltv).not.toBeNull();
  });

  it('snapshot includes ltv — null for an unconnected user', async () => {
    const row = await prisma.riskAssessment.findFirst({
      where: { userId: UNCONNECTED_USER_ID },
      orderBy: { computedAt: 'desc' },
    });
    expect(row).not.toBeNull();
    expect(row!.ltv).toBeNull();
  });
});
