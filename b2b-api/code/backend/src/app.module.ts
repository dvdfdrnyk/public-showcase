import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { LoggerModule } from 'nestjs-pino';
import { randomUUID } from 'crypto';
import { PrismaModule } from './prisma/prisma.module';
import { AuthModule } from './auth/auth.module';
import { ApiKeyGuard } from './auth/api-key.guard';
import { KeyRepoModule } from './auth/key-repo.module';
import { AccountsModule } from './accounts/accounts.module';
import { KeysModule } from './keys/keys.module';
import { ReportsModule } from './reports/reports.module';
import { AuditModule } from './audit/audit.module';
import { MeteringModule } from './metering/metering.module';
import { UnderwriteModule } from './underwrite/underwrite.module';
import { JobsModule } from './jobs/jobs.module';
import { IdempotencyModule } from './idempotency/idempotency.module';
import { PlaidModule } from './plaid/plaid.module';
import { RatelimitModule } from './ratelimit/ratelimit.module';
import { ApiKeyThrottlerGuard } from './ratelimit/api-key-throttler.guard';
import { DevModule } from './dev/dev.module';
import { SubscriberModule } from './subscriber/subscriber.module';
import { LOG_REDACT_CENSOR, LOG_REDACT_PATHS } from './common/log-redaction';

/**
 * AppModule — the Wave-2/3 integration point (Plan 08).
 *
 * Assembles the full B2B app graph and binds the live persistence + ordered
 * global guards:
 *
 *   - KeyRepoModule (@Global) binds API_KEY_REPO -> PrismaKeyRepo so the
 *     registry/keys/accounts layer runs against the live api_keys/accounts
 *     tables (the Plan-03 in-memory fake is now backed by Postgres).
 *   - TWO ordered APP_GUARDs: ApiKeyGuard FIRST (resolves the key -> principal,
 *     attaching req.apiKeyId/account/{outputTier,rateTier}), THEN
 *     ApiKeyThrottlerGuard (so per-key throttling has the principal to track by;
 *     if it ran first, limits would collapse to per-IP only — T-09-31). Nest
 *     runs APP_GUARDs in registration order.
 *   - Feature modules: Auth, Accounts, Keys, Underwrite, Reports, Audit,
 *     Metering, Ratelimit (ThrottlerModule.forRoot).
 *   - DevModule is registered ONLY outside production (the seed/reset surface
 *     must never exist in a live build); the controller's requireDev() gate is
 *     the runtime belt-and-suspenders.
 */
@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      // Precedence: first match wins. Machine-specific .env.local overrides .env.
      // NOTE (segregation): the B2B DATABASE_URL must point at a SEPARATE database
      // from the card API's. In this copy the Docker stack sets every value in
      // ../docker-compose.yml, so neither file is needed.
      envFilePath: ['.env.local', '.env'],
    }),
    LoggerModule.forRoot({
      pinoHttp: {
        // LOG_LEVEL overrides (the portfolio copy's stack sets warn to keep its console readable).
        level: process.env.LOG_LEVEL ?? (process.env.NODE_ENV === 'production' ? 'info' : 'debug'),
        // Secret redaction at scaffold time (T-09-03): authorization + cookies
        // are stripped from logs so no later B2B code can leak an API key or
        // session. Copied from apps/api/src/app.module.ts.
        // The dashboard's session token and Plaid's signed webhook JWT travel in
        // headers too, so they are censored the same way (log-redaction.ts).
        redact: {
          paths: LOG_REDACT_PATHS,
          censor: LOG_REDACT_CENSOR,
        },
        genReqId: (req: any) => req.headers['x-correlation-id'] || randomUUID(),
        transport:
          process.env.NODE_ENV !== 'production' ? { target: 'pino-pretty' } : undefined,
      },
    }),
    PrismaModule,
    KeyRepoModule,
    AuthModule,
    AccountsModule,
    KeysModule,
    UnderwriteModule,
    JobsModule,
    IdempotencyModule,
    PlaidModule,
    ReportsModule,
    AuditModule,
    MeteringModule,
    RatelimitModule,
    // SubscriberModule (D-15) — the dashboard backend surface, guarded by the
    // SEPARATE SubscriberAuthGuard (its routes are @Public() w.r.t. ApiKeyGuard).
    SubscriberModule,
    // DevModule (NODE_ENV-gated seed/reset surface) is registered only outside
    // production so the destructive routes never exist in a live build.
    ...(process.env.NODE_ENV === 'production' ? [] : [DevModule]),
  ],
  providers: [
    // ORDERED global guards. Nest applies APP_GUARDs in registration order, so
    // ApiKeyGuard (key -> principal) MUST precede ApiKeyThrottlerGuard (per-key
    // throttle). useExisting for the throttler so it shares the ThrottlerModule-
    // configured instance from RatelimitModule.
    { provide: APP_GUARD, useClass: ApiKeyGuard },
    { provide: APP_GUARD, useExisting: ApiKeyThrottlerGuard },
  ],
})
export class AppModule {}
