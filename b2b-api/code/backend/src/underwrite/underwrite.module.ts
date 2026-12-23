import { forwardRef, Module } from '@nestjs/common';
import { UnderwriteController } from './underwrite.controller';
import { UnderwriteService } from './underwrite.service';
import { EligibilityAdapter } from './eligibility.adapter';
import { RiskInputAdapter } from './risk-input.adapter';
import { ReportsModule } from '../reports/reports.module';
import { AuditModule } from '../audit/audit.module';
import { MeteringModule } from '../metering/metering.module';
import { PlaidModule } from '../plaid/plaid.module';
import { JobsModule } from '../jobs/jobs.module';

/**
 * UnderwriteModule (Plan 06, Req 1/2/8/11 / D-17/18/29) — the Mode-A sync
 * underwrite surface.
 *
 *   - ReportsModule  — exports ReportsRepository for the persist path (no raw input).
 *   - AuditModule    — one append-only audit row per underwrite (Req 9).
 *   - MeteringModule — REQUIRED so MeteringService injects; the service meters once
 *     per underwrite on EVERY path (Req 11 call-site wiring; closes Warning W3).
 *
 * AuthModule is intentionally NOT imported: the controller reads the principal
 * the GLOBAL ApiKeyGuard attaches to the request (req.account / {apiKeyId,
 * outputTier}) via @Req() and uses type-only imports for the principal shape — it
 * injects nothing from AuthModule. The global ApiKeyGuard + the API_KEY_REPO
 * binding are registered in Plan 08 (APP_GUARD, ordered before the throttler).
 * Importing AuthModule here would pull the not-yet-bound API_KEY_REPO into the
 * AppModule graph and break compilation before Plan 08.
 *
 * PrismaModule is @Global (Plan 01) so the repository/audit services inject without
 * an explicit import here.
 */
@Module({
  // forwardRef(PlaidModule): the Mode B/C endpoints in UnderwriteController inject
  // HostedLinkService + IngestService (PlaidModule), while PlaidModule's webhook
  // controller injects UnderwriteService (this module) — a deliberate mutual
  // reference resolved with forwardRef on both sides (all three modes share one
  // engine; Plan 09).
  //
  // forwardRef(JobsModule): the Mode-A sync controller now injects JobsService so a
  // >SYNC_POSITION_LIMIT portfolio is transparently enqueued onto the async bulk
  // lane (2026-06-17). JobsModule already depends on UnderwriteModule (its worker
  // reuses UnderwriteService) — the mutual reference is resolved with forwardRef on
  // both sides (mirrors the PlaidModule pattern above).
  imports: [
    ReportsModule,
    AuditModule,
    MeteringModule,
    forwardRef(() => PlaidModule),
    forwardRef(() => JobsModule),
  ],
  controllers: [UnderwriteController],
  providers: [UnderwriteService, EligibilityAdapter, RiskInputAdapter],
  exports: [UnderwriteService],
})
export class UnderwriteModule {}
