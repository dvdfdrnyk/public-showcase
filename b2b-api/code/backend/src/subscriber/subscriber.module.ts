import { Module } from '@nestjs/common';
import { KeysModule } from '../keys/keys.module';
import { AccountsModule } from '../accounts/accounts.module';
import { MeteringModule } from '../metering/metering.module';
import { ReportsModule } from '../reports/reports.module';
import { SubscriberController } from './subscriber.controller';
import { SubscriberAuthGuard } from './subscriber-auth.guard';

/**
 * SubscriberModule (Plan 13, Req 11/12 / D-15/16) — the self-service developer
 * dashboard backend surface.
 *
 *   - SubscriberAuthGuard is the SEPARATE dashboard auth (pre-seeded demo
 *     subscriber session), distinct from the global B2B ApiKeyGuard (D-15).
 *   - The controller reuses the existing domain services for every mutation:
 *       KeysModule     — generate/rotate/revoke/disable/reactivate lifecycle.
 *       AccountsModule — setSubscriptionTier + cap (the downgrade-disable rule).
 *       MeteringModule — the persisted usage rows for the cost summary and list.
 *       ReportsModule  — listForAccount (the env-isolated report browser).
 *   - PrismaService injects via the @Global PrismaModule for the dashboard read
 *     views (list keys incl. disabled, access groups) and the BOLA ownership
 *     checks — every query scoped to the session accountId.
 */
@Module({
  imports: [KeysModule, AccountsModule, MeteringModule, ReportsModule],
  controllers: [SubscriberController],
  providers: [SubscriberAuthGuard],
  exports: [SubscriberAuthGuard],
})
export class SubscriberModule {}
