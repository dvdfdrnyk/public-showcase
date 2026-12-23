import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ApiKeyGuard } from './api-key.guard';
import { ApiKeyRegistry } from './api-key.registry';

/**
 * B2B API-key auth (Plan 03, Req 5). Exports the registry + guard so the keys
 * module (Plan 03) can mint via the registry and Plan 08's app.module can
 * register ApiKeyGuard as the APP_GUARD (ordered BEFORE the throttler).
 *
 * NOTE: the API_KEY_REPO provider (the in-memory fake for tests, the Prisma
 * impl for runtime) is bound by the consuming module / Plan 08 — this module
 * intentionally does not bind it, to stay persistence-agnostic.
 */
@Module({
  imports: [ConfigModule],
  providers: [ApiKeyRegistry, ApiKeyGuard],
  exports: [ApiKeyRegistry, ApiKeyGuard],
})
export class AuthModule {}
