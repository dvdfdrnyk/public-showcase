import { Module } from '@nestjs/common';
import { DevController } from './dev.controller';
import { StandInController } from './standin.controller';
import { AuthModule } from '../auth/auth.module';
import { PlaidModule } from '../plaid/plaid.module';

/**
 * DevModule (Plan 08, D-15) — the NODE_ENV-gated subscriber-roster seeding
 * surface. Registered in the AppModule graph ONLY outside production so the
 * destructive seed/reset routes never reach a live build (the controller's
 * requireDev() gate is the runtime belt-and-suspenders).
 *
 *   - AuthModule  — provides ApiKeyRegistry so the seed mints hash-at-rest keys.
 *   - PlaidModule — provides the Plaid client for the portfolio copy's
 *     stand-in route (finishing a Hosted Link session offline).
 *   - PrismaModule is @Global (Plan 01) so PrismaService injects without an
 *     explicit import; the controller writes accounts + api_keys directly.
 */
@Module({
  imports: [AuthModule, PlaidModule],
  controllers: [DevController, StandInController],
})
export class DevModule {}
