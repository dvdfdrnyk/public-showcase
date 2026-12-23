/**
 * GET /risk/:userId own-scope + ltv-present HTTP integration (Req 4 + Req 11).
 *
 * Boots the full app graph (AppModule) with demo bearer tokens and asserts the
 * production scope contract over HTTP:
 *   - cardholder reads its OWN snapshot (200) — payload INCLUDES ltv (W3).
 *   - cardholder reading another user → 403 (T-08-06 / assertOwnScope).
 *   - devops reads any user (all-scope, 200).
 *   - unconnected user's snapshot carries ltv: null.
 *
 * Requires a live Postgres (dev `23-street-db`, localhost:5432) + DATABASE_URL +
 * DEMO_BEARER_TOKENS env (set before app boot — bearer-guard.spec pattern).
 *
 * THREAT NOTE (T-08-02, accept): synthetic seeded user ids only — no real PII.
 */
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../prisma/prisma.service';

const CARDHOLDER_ID = 'seed-read-cardholder';
const OTHER_ID = 'seed-read-other';
const UNCONNECTED_ID = 'seed-read-unconnected';

const cardholderToken = 'bearer-read-cardholder';
const devopsToken = 'bearer-read-devops';

const baseInputs = {
  totalPortfolioValue: 0,
  activeItemCount: 0,
  lastPortfolioRefresh: null as string | null,
};

describe('GET /risk/:userId own-scope + ltv presence (Req 4 + Req 11)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  beforeAll(async () => {
    process.env.DEMO_BEARER_TOKENS = JSON.stringify({
      [cardholderToken]: { userId: CARDHOLDER_ID, role: 'cardholder' },
      [devopsToken]: { userId: 'seed-read-devops', role: 'devops' },
    });
    process.env.DEMO_CORS_ORIGINS = 'http://localhost:5173';

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);

    for (const id of [CARDHOLDER_ID, OTHER_ID, UNCONNECTED_ID]) {
      await prisma.user.upsert({
        where: { id },
        update: {},
        create: { id, email: `${id}@example.test` },
      });
    }
    await prisma.riskAssessment.deleteMany({
      where: { userId: { in: [CARDHOLDER_ID, OTHER_ID, UNCONNECTED_ID] } },
    });
    // connected snapshots carry a non-null ltv; unconnected carries null.
    for (const id of [CARDHOLDER_ID, OTHER_ID]) {
      await prisma.riskAssessment.create({
        data: {
          userId: id,
          aprTier: 'connected_12pct',
          aprBps: 1200,
          creditLimitRecommendation: 25_000,
          ltv: 0.37,
          reasonCodes: ['engine_v1_blended_ltv', 'plaid_connected'],
          inputs: { ...baseInputs, totalPortfolioValue: 90_000, activeItemCount: 4 },
        },
      });
    }
    await prisma.riskAssessment.create({
      data: {
        userId: UNCONNECTED_ID,
        aprTier: 'unconnected_30pct',
        aprBps: 3000,
        creditLimitRecommendation: 1_500,
        ltv: null,
        reasonCodes: ['plaid_not_connected'],
        inputs: { ...baseInputs },
      },
    });
  });

  afterAll(async () => {
    await prisma?.user.deleteMany({
      where: { id: { in: [CARDHOLDER_ID, OTHER_ID, UNCONNECTED_ID] } },
    });
    await app?.close();
  });

  it('cardholder reads its OWN snapshot (200) incl. ltv as a non-null number', async () => {
    const res = await request(app.getHttpServer())
      .get(`/risk/${CARDHOLDER_ID}`)
      .set('Authorization', `Bearer ${cardholderToken}`)
      .expect(200);
    expect(res.body.userId).toBe(CARDHOLDER_ID);
    expect(res.body.ltv).toEqual(expect.any(Number));
    expect(res.body.ltv).not.toBeNull();
  });

  it('cardholder reading another user → 403', async () => {
    await request(app.getHttpServer())
      .get(`/risk/${OTHER_ID}`)
      .set('Authorization', `Bearer ${cardholderToken}`)
      .expect(403);
  });

  it('devops reads any user (all-scope, 200)', async () => {
    const res = await request(app.getHttpServer())
      .get(`/risk/${OTHER_ID}`)
      .set('Authorization', `Bearer ${devopsToken}`)
      .expect(200);
    expect(res.body.userId).toBe(OTHER_ID);
  });

  it('unconnected user snapshot carries ltv: null', async () => {
    const res = await request(app.getHttpServer())
      .get(`/risk/${UNCONNECTED_ID}`)
      .set('Authorization', `Bearer ${devopsToken}`)
      .expect(200);
    expect(res.body.ltv).toBeNull();
  });
});
