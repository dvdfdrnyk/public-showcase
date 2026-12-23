/**
 * Bearer guard role-scoping integration test (Req 11) — GREEN (08-03).
 *
 * Was a Wave-0 RED scaffold (08-01, Task 2). 08-03 lands the real guard under
 * `apps/api/src/auth/` and replaces the stub helper with a supertest call
 * against a bootstrapped Nest app carrying real demo bearer tokens.
 *
 * Two role tiers (D-08 / D-24, NO Cognito):
 *   - `cardholder` — own-scope only: reads its OWN risk snapshot (200); denied
 *     (403) on another user's `GET /risk/:otherUserId`.
 *   - `devops`     — all-scope: reads ANY user's snapshot (cross-portfolio
 *     dev/ops monitoring frontend).
 *
 * Also covers: missing/invalid token → 401; `@Roles('devops')` handler hit by
 * a cardholder token → 403.
 *
 * Drift note (08-03): the original RED scaffold imported the guard from
 * `../bearer-auth.guard`. The plan's authoritative filename is `auth.guard.ts`
 * (must_haves.artifacts), so the import is corrected to `../auth.guard`.
 */
import {
  Controller,
  Get,
  INestApplication,
  Param,
  Req,
} from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { BearerAuthGuard } from '../auth.guard';
import { TokenRegistry } from '../token-registry';
import { Roles, assertOwnScope, type AuthedRequest } from '../roles.decorator';

const CARDHOLDER_OWN_ID = 'seed-cardholder-a';
const OTHER_USER_ID = 'seed-cardholder-b';

// Demo bearer tokens, fed to TokenRegistry via DEMO_BEARER_TOKENS env JSON.
const cardholderToken = 'bearer-cardholder-a';
const devopsToken = 'bearer-devops';

const DEMO_BEARER_TOKENS = JSON.stringify({
  [cardholderToken]: { userId: CARDHOLDER_OWN_ID, role: 'cardholder' },
  [devopsToken]: { userId: 'seed-devops', role: 'devops' },
});

/**
 * Minimal test controller standing in for the real risk REST route (08-04
 * lands `GET /risk/:userId`). Exercises the guard + own-scope helper exactly
 * as the production controllers will.
 */
@Controller('risk')
class TestRiskController {
  @Get(':userId')
  read(@Req() req: AuthedRequest, @Param('userId') userId: string) {
    assertOwnScope(req, userId);
    return { userId, role: req.userRole };
  }
}

@Controller('sim')
class TestSimController {
  @Roles('devops')
  @Get('drive')
  drive(@Req() req: AuthedRequest) {
    return { driving: true, role: req.userRole };
  }
}

describe('bearer guard role scoping (Req 11)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    process.env.DEMO_BEARER_TOKENS = DEMO_BEARER_TOKENS;
    const moduleRef = await Test.createTestingModule({
      imports: [ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true })],
      controllers: [TestRiskController, TestSimController],
      providers: [
        TokenRegistry,
        { provide: APP_GUARD, useClass: BearerAuthGuard },
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
  });

  it('exposes a BearerAuthGuard', () => {
    expect(BearerAuthGuard).toBeDefined();
  });

  it('rejects a missing bearer token with 401', async () => {
    await request(app.getHttpServer()).get(`/risk/${CARDHOLDER_OWN_ID}`).expect(401);
  });

  it('rejects an unknown bearer token with 401', async () => {
    await request(app.getHttpServer())
      .get(`/risk/${CARDHOLDER_OWN_ID}`)
      .set('Authorization', 'Bearer not-a-real-token')
      .expect(401);
  });

  it('denies a cardholder token reading another user (GET /risk/:otherUserId → 403)', async () => {
    await request(app.getHttpServer())
      .get(`/risk/${OTHER_USER_ID}`)
      .set('Authorization', `Bearer ${cardholderToken}`)
      .expect(403);
  });

  it('allows a cardholder token reading its OWN risk snapshot (200)', async () => {
    const res = await request(app.getHttpServer())
      .get(`/risk/${CARDHOLDER_OWN_ID}`)
      .set('Authorization', `Bearer ${cardholderToken}`)
      .expect(200);
    expect(res.body).toEqual({ userId: CARDHOLDER_OWN_ID, role: 'cardholder' });
  });

  it('allows a devops token to read any user (all-scope, 200)', async () => {
    const res = await request(app.getHttpServer())
      .get(`/risk/${OTHER_USER_ID}`)
      .set('Authorization', `Bearer ${devopsToken}`)
      .expect(200);
    expect(res.body.role).toBe('devops');
  });

  it('denies a cardholder token on a @Roles("devops") route (403)', async () => {
    await request(app.getHttpServer())
      .get('/sim/drive')
      .set('Authorization', `Bearer ${cardholderToken}`)
      .expect(403);
  });

  it('allows a devops token on a @Roles("devops") route (200)', async () => {
    await request(app.getHttpServer())
      .get('/sim/drive')
      .set('Authorization', `Bearer ${devopsToken}`)
      .expect(200);
  });
});
