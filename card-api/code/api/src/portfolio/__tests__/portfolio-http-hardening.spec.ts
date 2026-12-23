/**
 * The cardholder portfolio routes over HTTP, with the production wiring: the
 * global bearer guard, the API-wide validation pipe, and the refresh route's
 * own throttler (same ThrottlerModule config as PortfolioModule). The
 * services are mocked; what is tested is what reaches them.
 *
 *   - The four-hour refresh cooldown is per cardholder. Every supertest
 *     request comes from the same IP, which is exactly the case the stock
 *     IP-keyed guard got wrong: the first cardholder's refresh locked out all
 *     the others.
 *   - Request bodies are validated before a handler runs: a missing or
 *     wrongly typed field is a 400 and the service is never called; unknown
 *     fields are dropped.
 */
import { INestApplication } from '@nestjs/common';
import { APP_GUARD, APP_PIPE } from '@nestjs/core';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { ThrottlerModule } from '@nestjs/throttler';
import request from 'supertest';
import { BearerAuthGuard } from '../../auth/auth.guard';
import { TokenRegistry } from '../../auth/token-registry';
import { buildValidationPipe } from '../../common/validation';
import { PortfolioController } from '../portfolio.controller';
import { PortfolioService } from '../portfolio.service';
import { PortfolioChartService } from '../chart/portfolio-chart.service';
import { RiskEngineService } from '../../risk-engine/risk-engine.service';
import { EligibilityService } from '../../eligibility/eligibility.service';

const TOKENS = {
  'tok-alice': { userId: 'alice', role: 'cardholder' },
  'tok-bob': { userId: 'bob', role: 'cardholder' },
};

describe('portfolio routes: per-cardholder refresh cooldown and body validation', () => {
  let app: INestApplication;
  let portfolioMock: Record<string, jest.Mock>;

  beforeEach(async () => {
    process.env.DEMO_BEARER_TOKENS = JSON.stringify(TOKENS);
    portfolioMock = {
      refreshHoldings: jest.fn(async () => ({ holdingsCount: 3 })),
      exchangePublicToken: jest.fn(async () => ({ itemId: 'item-1', institutionName: 'Demo' })),
      getSummary: jest.fn(async () => ({
        userId: 'alice',
        totalValue: 0,
        cashValue: 0,
        securitiesValue: 0,
        itemCount: 1,
        activeItemCount: 1,
        lastRefreshedAt: null,
      })),
    };
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
        ThrottlerModule.forRoot([{ name: 'refresh', limit: 1, ttl: 4 * 60 * 60 * 1000 }]),
      ],
      controllers: [PortfolioController],
      providers: [
        TokenRegistry,
        { provide: APP_GUARD, useClass: BearerAuthGuard },
        { provide: APP_PIPE, useFactory: buildValidationPipe },
        { provide: PortfolioService, useValue: portfolioMock },
        { provide: PortfolioChartService, useValue: { getChart: jest.fn() } },
        { provide: RiskEngineService, useValue: { assess: jest.fn(async () => ({})) } },
        {
          provide: EligibilityService,
          useValue: { evaluate: jest.fn(async () => ({ publishEvent: null })) },
        },
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  const refresh = (token: string, itemId: unknown = 'item-1') =>
    request(app.getHttpServer())
      .post('/portfolio/refresh')
      .set('Authorization', `Bearer ${token}`)
      .send({ itemId });

  it('lets each cardholder refresh once, even from the same IP', async () => {
    await refresh('tok-alice').expect(201);
    // Bob shares Alice's IP; with the IP-keyed guard this was a 429.
    await refresh('tok-bob').expect(201);
    expect(portfolioMock.refreshHoldings).toHaveBeenCalledTimes(2);
  });

  it('still blocks the same cardholder for the cooldown window', async () => {
    await refresh('tok-alice').expect(201);
    await refresh('tok-alice').expect(429);
    expect(portfolioMock.refreshHoldings).toHaveBeenCalledTimes(1);
  });

  it('rejects a refresh whose itemId is not a string (no object reaches Prisma)', async () => {
    await refresh('tok-alice', { not: '' }).expect(400);
    expect(portfolioMock.refreshHoldings).not.toHaveBeenCalled();
  });

  it('rejects an exchange with no public token, or a non-string one', async () => {
    const server = app.getHttpServer();
    await request(server)
      .post('/portfolio/exchange-token')
      .set('Authorization', 'Bearer tok-alice')
      .send({})
      .expect(400);
    await request(server)
      .post('/portfolio/exchange-token')
      .set('Authorization', 'Bearer tok-alice')
      .send({ publicToken: ['public-standin-1'] })
      .expect(400);
    expect(portfolioMock.exchangePublicToken).not.toHaveBeenCalled();
  });

  it('accepts a valid exchange, for the caller only, and drops unknown fields', async () => {
    const res = await request(app.getHttpServer())
      .post('/portfolio/exchange-token')
      .set('Authorization', 'Bearer tok-alice')
      .send({ publicToken: 'public-standin-1', userId: 'bob' })
      .expect(201);
    expect(res.body).toEqual({ itemId: 'item-1', institutionName: 'Demo' });
    // The principal comes from the token; a userId in the body is ignored.
    expect(portfolioMock.exchangePublicToken).toHaveBeenCalledWith('alice', 'public-standin-1');
  });

  it('a 400 lists the field that failed, never the value sent', async () => {
    const res = await request(app.getHttpServer())
      .post('/portfolio/exchange-token')
      .set('Authorization', 'Bearer tok-alice')
      .send({ publicToken: 'x'.repeat(300) })
      .expect(400);
    expect(JSON.stringify(res.body)).not.toContain('x'.repeat(300));
    expect(JSON.stringify(res.body)).toContain('publicToken');
  });
});
