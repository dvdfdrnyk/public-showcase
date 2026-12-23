import { Module } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';
import { ApiKeyThrottlerGuard } from './api-key-throttler.guard';
import { throttlerConfig } from './throttler.config';

/**
 * Rate-limiting module (Plan 07, Req 6 / D-11/12/13).
 *
 * Registers the D-11 FULL hybrid throttler array (per-min tiers + rolling daily quota + burst +
 * per-IP) and provides the custom ApiKeyThrottlerGuard.
 *
 * The guard is registered as an APP_GUARD in Plan 08's app.module wiring, AFTER ApiKeyGuard so
 * req.apiKeyId + req.rateTier are populated before the limiter's getTracker/handleRequest run.
 * It is exported here so app.module can reference it for that ordered APP_GUARD registration.
 */
@Module({
  imports: [ThrottlerModule.forRoot(throttlerConfig)],
  providers: [ApiKeyThrottlerGuard],
  exports: [ApiKeyThrottlerGuard, ThrottlerModule],
})
export class RatelimitModule {}
