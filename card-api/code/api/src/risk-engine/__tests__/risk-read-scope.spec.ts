/**
 * RiskReadController role-scoped response test (Req 12 / D-14, with Req 11).
 *
 * `GET /risk/:userId` must NOT expose `reasonCodes` to a cardholder — not even
 * on their own snapshot (reason codes are monitor/devops-only). `ltv` + the
 * verdict fields stay for both roles. 08-08 stripped reason codes client-side;
 * this asserts the SERVER contract also honors Req 12 (the gap the phase
 * verifier flagged). Mirrors the bearer-guard.spec bootstrapping pattern.
 */
import { INestApplication } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { BearerAuthGuard } from '../../auth/auth.guard';
import { TokenRegistry } from '../../auth/token-registry';
import { RiskReadController } from '../risk-read.controller';
import { RiskEngineService, type RiskAssessment } from '../risk-engine.service';

const CARDHOLDER_ID = 'seed-cardholder-a';
const cardholderToken = 'bearer-cardholder-a';
const devopsToken = 'bearer-devops';

const SNAPSHOT = {
  userId: CARDHOLDER_ID,
  aprTier: 'connected_12pct',
  aprBps: 1200,
  creditLimitRecommendation: 15000,
  reasonCodes: ['engine_v1_blended_ltv', 'plaid_connected', 'portfolio_present'],
  ltv: 0.42,
} as unknown as RiskAssessment;

describe('RiskReadController role-scoped reasonCodes (Req 12 / D-14)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    process.env.DEMO_BEARER_TOKENS = JSON.stringify({
      [cardholderToken]: { userId: CARDHOLDER_ID, role: 'cardholder' },
      [devopsToken]: { userId: 'seed-devops', role: 'devops' },
    });
    const moduleRef = await Test.createTestingModule({
      imports: [ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true })],
      controllers: [RiskReadController],
      providers: [
        TokenRegistry,
        { provide: APP_GUARD, useClass: BearerAuthGuard },
        {
          provide: RiskEngineService,
          useValue: { findLatest: async () => SNAPSHOT },
        },
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
  });

  it('omits reasonCodes for a cardholder reading its OWN snapshot, keeps ltv + verdict', async () => {
    const res = await request(app.getHttpServer())
      .get(`/risk/${CARDHOLDER_ID}`)
      .set('Authorization', `Bearer ${cardholderToken}`)
      .expect(200);
    expect(res.body.reasonCodes).toBeUndefined();
    expect(res.body.ltv).toBe(0.42);
    expect(res.body.aprTier).toBe('connected_12pct');
    expect(res.body.creditLimitRecommendation).toBe(15000);
  });

  it('includes reasonCodes for a devops reader (the monitor reason-code surface)', async () => {
    const res = await request(app.getHttpServer())
      .get(`/risk/${CARDHOLDER_ID}`)
      .set('Authorization', `Bearer ${devopsToken}`)
      .expect(200);
    expect(res.body.reasonCodes).toEqual(
      expect.arrayContaining(['engine_v1_blended_ltv']),
    );
    expect(res.body.ltv).toBe(0.42);
  });
});
