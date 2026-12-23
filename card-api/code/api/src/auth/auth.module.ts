import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { BearerAuthGuard } from './auth.guard';
import { TokenRegistry } from './token-registry';

/**
 * Demo auth (Req 11): bearer-token guard + scoped roles. ConfigModule is
 * already global (app.module.ts) but imported here for standalone testability.
 * Exports the guard so app.module.ts can register it as the APP_GUARD.
 */
@Module({
  imports: [ConfigModule],
  providers: [TokenRegistry, BearerAuthGuard],
  exports: [BearerAuthGuard, TokenRegistry],
})
export class AuthModule {}
