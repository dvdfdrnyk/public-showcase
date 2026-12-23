import { Module } from '@nestjs/common';
import { MatchingController } from './matching.controller';
import { MatchingService } from './matching.service';
import { DupGuardService } from './dup-guard.service';
import { LendersModule } from '../lenders/lenders.module';
import { ProfileModule } from '../profile/profile.module';

/**
 * MatchingModule (Plan 10-11, req 10). Wires the matching controller + the knockout-then-
 * fit orchestration service + the duplicate-submission guard. PrismaModule + AuditModule
 * are @Global (Wave 0 / 10-04) so PrismaService + AuditService inject without an explicit
 * import.
 *
 * Imports LendersModule for its exported LenderCriteriaService (getActiveCriteria + the
 * pinned versionId) — the matching engine reads the active criteria off it rather than
 * re-querying Prisma directly (10-10 contract).
 *
 * Imports ProfileModule (Plan 10.5-07, REQ-6) for its exported MerchantProfileService — the
 * matcher derives its ScrubSnapshot from the consolidated MerchantProfile (no raw scrub_metric
 * reads) and surfaces the §12 per-lender capacity on each MatchResult (REQ-7).
 *
 * The pure knockout + fit-score logic lives in knockouts.ts / fit-score.ts (Tasks 1-2) and
 * is imported directly by the service — no DI needed for the deterministic functions.
 */
@Module({
  imports: [LendersModule, ProfileModule],
  controllers: [MatchingController],
  providers: [MatchingService, DupGuardService],
  exports: [MatchingService, DupGuardService],
})
export class MatchingModule {}
