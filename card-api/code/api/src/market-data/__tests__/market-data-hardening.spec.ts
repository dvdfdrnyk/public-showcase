/**
 * The market-data routes need a bearer token (they used to be @Public(), an
 * open proxy to the upstream feed), and a ticker is checked before any
 * upstream fetch or cache write.
 */
import { HttpException, INestApplication } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { BearerAuthGuard } from '../../auth/auth.guard';
import { TokenRegistry } from '../../auth/token-registry';
import { MarketDataController } from '../market-data.controller';
import { MarketDataService, isValidSymbol } from '../market-data.service';

describe('market-data routes require a bearer token', () => {
  let app: INestApplication;
  const service = {
    getRfr: jest.fn(async () => ({ rate: 0.05, asOf: '2026-01-02T00:00:00.000Z' })),
    getTicker: jest.fn(async () => ({ lastClose: 1 })),
  };

  beforeAll(async () => {
    process.env.DEMO_BEARER_TOKENS = JSON.stringify({
      'tok-card': { userId: 'alice', role: 'cardholder' },
    });
    const moduleRef = await Test.createTestingModule({
      imports: [ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true })],
      controllers: [MarketDataController],
      providers: [
        TokenRegistry,
        { provide: APP_GUARD, useClass: BearerAuthGuard },
        { provide: MarketDataService, useValue: service },
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('401s without a token and never reaches the feed', async () => {
    await request(app.getHttpServer()).get('/market/rfr').expect(401);
    await request(app.getHttpServer()).get('/market/tickers/AAPL').expect(401);
    expect(service.getRfr).not.toHaveBeenCalled();
    expect(service.getTicker).not.toHaveBeenCalled();
  });

  it('answers any authenticated principal', async () => {
    await request(app.getHttpServer())
      .get('/market/rfr')
      .set('Authorization', 'Bearer tok-card')
      .expect(200);
  });
});

describe('ticker validation', () => {
  it('accepts the shapes the feeds use', () => {
    for (const s of ['AAPL', 'BRK.B', 'BTC-USD', 'ES=F', '^GSPC', 'AAPL261218C00200000', 'VTI']) {
      expect(isValidSymbol(s)).toBe(true);
    }
  });

  it('rejects anything else', () => {
    for (const s of ['', '../ETC', 'A B', 'AAPL?X=1', 'A/B', '%2E%2E', 'X'.repeat(33), '^', '.A']) {
      expect(isValidSymbol(s)).toBe(false);
    }
  });

  it('getTicker 400s on a bad symbol before touching the feed or the cache', async () => {
    const yahoo = { fetchChart: jest.fn() };
    const cache = { get: jest.fn(), set: jest.fn(), clear: jest.fn() };
    const svc = new MarketDataService(yahoo as any, cache as any);
    await expect(svc.getTicker('../../admin', '2y')).rejects.toBeInstanceOf(HttpException);
    await expect(svc.getTicker('../../admin', '2y')).rejects.toMatchObject({ status: 400 });
    expect(cache.get).not.toHaveBeenCalled();
    expect(yahoo.fetchChart).not.toHaveBeenCalled();
  });
});
