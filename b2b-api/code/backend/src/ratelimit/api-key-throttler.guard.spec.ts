import { ExecutionContext, HttpException, Logger } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  ThrottlerStorageService,
  type ThrottlerStorage,
} from '@nestjs/throttler';
import { ApiKeyThrottlerGuard } from './api-key-throttler.guard';
import {
  throttlerConfig,
  DAY_MS,
  MINUTE_MS as MINUTE_MS_FOR_TEST,
  PER_MIN_LIMITS,
  DAILY_LIMITS,
  BURST_LIMIT,
} from './throttler.config';
import type { Tier } from '../auth/api-key.decorator';

/**
 * Plan 07 Task 1 — D-11 FULL hybrid limiter. Turns the Wave-0 RED stub (ratelimit.spec.ts)
 * GREEN. The guard is exercised through its real canActivate path against the @nestjs/throttler
 * in-memory ThrottlerStorageService (no Redis). The daily case seeds the storage counter
 * directly rather than issuing hundreds of real requests.
 */

interface MockReq {
  apiKeyId?: string;
  rateTier?: Tier;
  ip?: string;
  ips?: string[];
  headers: Record<string, string>;
}

function makeContext(req: MockReq): {
  context: ExecutionContext;
  headers: Record<string, string>;
} {
  const headers: Record<string, string> = {};
  const res = {
    header: (k: string, v: string | number) => {
      headers[k] = String(v);
    },
  };
  const context = {
    switchToHttp: () => ({
      getRequest: () => req,
      getResponse: () => res,
    }),
    getHandler: () => function handler() {},
    getClass: () => class TestController {},
  } as unknown as ExecutionContext;
  return { context, headers };
}

/** Build a guard wired to a fresh in-memory storage + a reflector (no route overrides). */
async function buildGuard(): Promise<{
  guard: ApiKeyThrottlerGuard;
  storage: ThrottlerStorage & ThrottlerStorageService;
  warnSpy: jest.SpyInstance;
}> {
  const storage = new ThrottlerStorageService();
  const reflector = new Reflector();
  // The throttler module options are the array form; commonOptions resolves to {} and the
  // guard's own getTracker/generateKey overrides are bound in onModuleInit.
  const guard = new ApiKeyThrottlerGuard(throttlerConfig, storage, reflector);
  await guard.onModuleInit();
  const warnSpy = jest
    .spyOn(Logger.prototype, 'warn')
    .mockImplementation(() => undefined);
  return { guard, storage, warnSpy };
}

/** Run canActivate; resolve {ok:true} or capture the thrown 429 body. */
async function run(
  guard: ApiKeyThrottlerGuard,
  ctx: ExecutionContext,
): Promise<{ ok: true } | { ok: false; status: number; body: unknown }> {
  try {
    await guard.canActivate(ctx);
    return { ok: true };
  } catch (e) {
    if (e instanceof HttpException) {
      return { ok: false, status: e.getStatus(), body: e.getResponse() };
    }
    throw e;
  }
}

describe('ApiKeyThrottlerGuard — D-11 full hybrid algorithm', () => {
  afterEach(() => jest.restoreAllMocks());

  describe('config (D-11 not reduced)', () => {
    it('includes per-min tiers (6/30/60), rolling daily quota (ttl 86_400_000), burst, and per-ip', () => {
      const names = throttlerConfig.map((t) => t.name);
      expect(names).toEqual(
        expect.arrayContaining([
          'base',
          'standard',
          'full',
          'daily-base',
          'daily-standard',
          'daily-full',
          'burst',
          'per-ip',
        ]),
      );
      const daily = throttlerConfig.find((t) => t.name === 'daily-base');
      expect(daily?.ttl).toBe(DAY_MS);
      expect(DAY_MS).toBe(86_400_000);
      expect(PER_MIN_LIMITS).toEqual({ base: 6, standard: 30, full: 60 });
    });
  });

  describe('getTracker — per-key with per-IP fallback', () => {
    it('returns the apiKeyId when present', async () => {
      const { guard } = await buildGuard();
      const tracker = await (guard as any).getTracker({
        apiKeyId: 'key-abc',
        ip: '10.0.0.1',
      });
      expect(tracker).toBe('key-abc');
    });

    it('falls back to the IP when no apiKeyId', async () => {
      const { guard } = await buildGuard();
      const tracker = await (guard as any).getTracker({ ip: '10.0.0.9' });
      expect(tracker).toBe('10.0.0.9');
      const trackerIps = await (guard as any).getTracker({
        ips: ['203.0.113.5'],
      });
      expect(trackerIps).toBe('203.0.113.5');
    });
  });

  describe('per-min tier limit + 429 contract', () => {
    it('429s a base-tier request over its 6/min cap with Retry-After + {error,limit,remaining,reset} + alert', async () => {
      const { guard, storage, warnSpy } = await buildGuard();
      // Seed the per-min `base` counter to its limit directly so the per-min tier — not the
      // short-window burst guard (3/2s) — is the binding constraint when the next request runs.
      // generateKey -> `base:base-key-1`. Burst stays fresh (a single subsequent request only).
      const perMinKey = 'base:base-key-1';
      for (let i = 0; i < PER_MIN_LIMITS.base; i++) {
        await storage.increment(
          perMinKey,
          MINUTE_MS_FOR_TEST,
          PER_MIN_LIMITS.base,
          MINUTE_MS_FOR_TEST,
          'base',
        );
      }
      const req: MockReq = {
        apiKeyId: 'base-key-1',
        rateTier: 'base',
        ip: '10.0.0.1',
        headers: {},
      };
      const { context, headers } = makeContext(req);
      const r = await run(guard, context);
      expect(r.ok).toBe(false);
      if (r.ok === false) {
        expect(r.status).toBe(429);
        expect(r.body).toMatchObject({
          error: 'rate_limited',
          remaining: 0,
        });
        expect(r.body).toHaveProperty('limit');
        expect(r.body).toHaveProperty('reset');
      }
      expect(headers['Retry-After']).toBeDefined();
      expect(Number(headers['Retry-After'])).toBeGreaterThan(0);
      expect(warnSpy).toHaveBeenCalled();
    });

    it('lets a base-tier request through while under all four throttler caps', async () => {
      const { guard } = await buildGuard();
      const req: MockReq = {
        apiKeyId: 'fresh-base-key',
        rateTier: 'base',
        ip: '10.0.0.10',
        headers: {},
      };
      const { context } = makeContext(req);
      const r = await run(guard, context);
      expect(r.ok).toBe(true);
    });
  });

  describe('per-key isolation', () => {
    it('a full-tier key is unaffected by a base-tier key being at its per-min limit', async () => {
      const { guard, storage } = await buildGuard();
      // Seed the base key's per-min counter to its limit (per-key tracker `base:base-key-2`).
      for (let i = 0; i < PER_MIN_LIMITS.base; i++) {
        await storage.increment(
          'base:base-key-2',
          MINUTE_MS_FOR_TEST,
          PER_MIN_LIMITS.base,
          MINUTE_MS_FOR_TEST,
          'base',
        );
      }
      const baseReq: MockReq = {
        apiKeyId: 'base-key-2',
        rateTier: 'base',
        ip: '10.0.0.2',
        headers: {},
      };
      const { context: baseCtx } = makeContext(baseReq);
      expect((await run(guard, baseCtx)).ok).toBe(false); // base key throttled

      // A separate full-tier key with its own (fresh) per-key counters is still allowed —
      // proves per-key + per-tier isolation via getTracker + the tier-scoped named throttlers.
      const fullReq: MockReq = {
        apiKeyId: 'full-key-2',
        rateTier: 'full',
        ip: '10.0.0.3',
        headers: {},
      };
      const { context: fullCtx } = makeContext(fullReq);
      expect((await run(guard, fullCtx)).ok).toBe(true);
    });
  });

  describe('rolling daily quota', () => {
    it('429s when under the per-min cap but over the daily cap; Retry-After reflects the daily window', async () => {
      const { guard, storage } = await buildGuard();
      const req: MockReq = {
        apiKeyId: 'daily-key',
        rateTier: 'base',
        ip: '10.0.0.4',
        headers: {},
      };
      // Seed the daily-base counter to its limit directly (avoids issuing 60+ real calls and
      // keeps the per-min counter low). generateKey -> `daily-base:daily-key`.
      const dailyKey = 'daily-base:daily-key';
      for (let i = 0; i < DAILY_LIMITS.base; i++) {
        await storage.increment(
          dailyKey,
          DAY_MS,
          DAILY_LIMITS.base,
          DAY_MS,
          'daily-base',
        );
      }
      // Now a single request: per-min (base=6) is fresh, burst is fresh, but daily is exhausted.
      const { context, headers } = makeContext(req);
      const r = await run(guard, context);
      expect(r.ok).toBe(false);
      if (r.ok === false) {
        expect(r.status).toBe(429);
      }
      // Daily window Retry-After is on the order of the day window, not 60s.
      expect(Number(headers['Retry-After'])).toBeGreaterThan(60);
    });
  });

  describe('burst guard', () => {
    it('429s on a short-window flood even when the per-min cap is not reached', async () => {
      const { guard } = await buildGuard();
      // standard tier per-min = 30, so the per-min cap is not the binding constraint; the burst
      // (3 / 2s) fires first on a rapid flood.
      const req: MockReq = {
        apiKeyId: 'burst-key',
        rateTier: 'standard',
        ip: '10.0.0.5',
        headers: {},
      };
      let throttled = false;
      for (let i = 0; i < BURST_LIMIT + 2; i++) {
        const { context } = makeContext(req);
        const r = await run(guard, context);
        if (r.ok === false) {
          throttled = true;
          break;
        }
      }
      expect(throttled).toBe(true);
    });
  });

  describe('per-IP safety cap', () => {
    it('tracks by IP when no apiKeyId is present (falls back to the per-ip throttler)', async () => {
      const { guard, storage } = await buildGuard();
      // Seed the per-ip counter for an IP to its limit; an unauthenticated request from that IP
      // is then throttled regardless of key.
      const perIpThrottler = throttlerConfig.find((t) => t.name === 'per-ip')!;
      const ipKey = 'per-ip:198.51.100.7';
      for (let i = 0; i < (perIpThrottler.limit as number); i++) {
        await storage.increment(
          ipKey,
          perIpThrottler.ttl as number,
          perIpThrottler.limit as number,
          perIpThrottler.ttl as number,
          'per-ip',
        );
      }
      const req: MockReq = { ip: '198.51.100.7', rateTier: 'base', headers: {} };
      const { context } = makeContext(req);
      const r = await run(guard, context);
      expect(r.ok).toBe(false);
      if (r.ok === false) expect(r.status).toBe(429);
    });

    it('a keyless request (dashboard, dev routes) is held only to the per-IP floor, not a key tier', async () => {
      const { guard } = await buildGuard();
      // More requests than the base tier (6/min) and the burst (3/2s) allow, all from one IP
      // with no key: well under the per-IP cap, so every one passes.
      const req: MockReq = { ip: '198.51.100.9', headers: {} };
      const n = PER_MIN_LIMITS.base + BURST_LIMIT + 2;
      for (let i = 0; i < n; i++) {
        const { context } = makeContext(req);
        expect((await run(guard, context)).ok).toBe(true);
      }
    });

    it('CR-03: the per-IP floor aggregates AUTHENTICATED traffic by source IP, not by key', async () => {
      const { guard, storage } = await buildGuard();
      // Seed the per-ip counter for an IP to its limit under the IP key (NOT a key
      // id). Before the fix, an authenticated request keyed per-ip:<apiKeyId>, so
      // this seeded per-ip:<ip> bucket was never consulted and the request passed.
      const perIpThrottler = throttlerConfig.find((t) => t.name === 'per-ip')!;
      const ipKey = 'per-ip:198.51.100.8';
      for (let i = 0; i < (perIpThrottler.limit as number); i++) {
        await storage.increment(
          ipKey,
          perIpThrottler.ttl as number,
          perIpThrottler.limit as number,
          perIpThrottler.ttl as number,
          'per-ip',
        );
      }

      // Two DISTINCT authenticated keys from the SAME IP — both must hit the
      // already-exhausted per-IP floor (the floor cannot be multiplied by holding
      // more keys). Their per-min/daily/burst tiers are fresh, so only the per-ip
      // cap can throttle them here.
      const keyA: MockReq = {
        apiKeyId: 'ip-floor-key-A',
        rateTier: 'full',
        ip: '198.51.100.8',
        headers: {},
      };
      const keyB: MockReq = {
        apiKeyId: 'ip-floor-key-B',
        rateTier: 'full',
        ip: '198.51.100.8',
        headers: {},
      };
      const rA = await run(guard, makeContext(keyA).context);
      const rB = await run(guard, makeContext(keyB).context);
      expect(rA.ok).toBe(false);
      expect(rB.ok).toBe(false);
      if (rA.ok === false) expect(rA.status).toBe(429);
    });
  });
});
