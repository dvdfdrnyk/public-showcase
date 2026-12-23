// Wave-0 stub turned GREEN by Plan 07 (hybrid rate limiting, D-11).
// See 09-VALIDATION.md test map (Req 6, T-09-26/27). The exhaustive behavioral assertions live
// in api-key-throttler.guard.spec.ts; this file pins the two Wave-0 acceptance anchors:
//   1. D-11 is the FULL hybrid algorithm (per-min tiers + rolling daily 86_400_000 + burst + per-IP).
//   2. over-limit -> 429 + Retry-After + {error,limit,remaining,reset} + a limit-hit alert.
import { ExecutionContext, HttpException, Logger } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ThrottlerStorageService } from '@nestjs/throttler';
import { ApiKeyThrottlerGuard } from './api-key-throttler.guard';
import { throttlerConfig, DAY_MS, PER_MIN_LIMITS } from './throttler.config';

describe('hybrid rate limiting [Plan 07]', () => {
  afterEach(() => jest.restoreAllMocks());

  it('per-min tier caps (6/30/60) + rolling daily quota (86_400_000ms) + burst + per-IP', () => {
    const names = throttlerConfig.map((t) => t.name);
    // Per-min tiers (D-12 numbers).
    expect(PER_MIN_LIMITS).toEqual({ base: 6, standard: 30, full: 60 });
    // Rolling DAILY quota — the piece a fixed-window-only reduction would drop.
    const daily = throttlerConfig.filter((t) => t.name?.startsWith('daily-'));
    expect(daily).toHaveLength(3);
    expect(daily.every((t) => t.ttl === DAY_MS)).toBe(true);
    expect(DAY_MS).toBe(86_400_000);
    // Small burst + coarse per-IP safety cap.
    expect(names).toEqual(expect.arrayContaining(['burst', 'per-ip']));
  });

  it('over-limit → 429 + Retry-After + {error,limit,remaining,reset} + alert signal', async () => {
    const storage = new ThrottlerStorageService();
    const guard = new ApiKeyThrottlerGuard(
      throttlerConfig,
      storage,
      new Reflector(),
    );
    await guard.onModuleInit();
    const warnSpy = jest
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);

    // Seed the base per-min counter to its cap so the next request is over-limit.
    for (let i = 0; i < PER_MIN_LIMITS.base; i++) {
      await storage.increment('base:k1', 60_000, PER_MIN_LIMITS.base, 60_000, 'base');
    }

    const headers: Record<string, string> = {};
    const req = { apiKeyId: 'k1', rateTier: 'base', ip: '10.0.0.1' };
    const res = {
      header: (k: string, v: string | number) => {
        headers[k] = String(v);
      },
    };
    const context = {
      switchToHttp: () => ({ getRequest: () => req, getResponse: () => res }),
      getHandler: () => function h() {},
      getClass: () => class C {},
    } as unknown as ExecutionContext;

    let thrown: HttpException | undefined;
    try {
      await guard.canActivate(context);
    } catch (e) {
      thrown = e as HttpException;
    }
    expect(thrown).toBeInstanceOf(HttpException);
    expect(thrown!.getStatus()).toBe(429);
    expect(thrown!.getResponse()).toMatchObject({
      error: 'rate_limited',
      remaining: 0,
    });
    expect(thrown!.getResponse()).toHaveProperty('limit');
    expect(thrown!.getResponse()).toHaveProperty('reset');
    expect(headers['Retry-After']).toBeDefined();
    expect(warnSpy).toHaveBeenCalled();
  });
});
