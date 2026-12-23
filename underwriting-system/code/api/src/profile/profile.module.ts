import { Module } from '@nestjs/common';
import { CrossReferenceService } from './cross-reference.service';
import { CrossReferenceController } from './cross-reference.controller';
import { MerchantProfileService } from './merchant-profile.service';
import { MerchantProfileController } from './merchant-profile.controller';
import { DiscrepanciesModule } from '../discrepancies/discrepancies.module';
import { LendersModule } from '../lenders/lenders.module';

/**
 * ProfileModule (Plan 10.5-05 §9 + Plan 10.5-07 §11/§12 surface, REQ-3/REQ-6/REQ-7).
 *
 * Wires:
 *   - CrossReferenceService (§9 identity/consistency, plan 05): the six checks emit
 *     kind='consistency' rows through DiscrepanciesService.
 *   - MerchantProfileService (§11 consolidated profile, plan 07): assembles the per-account
 *     scrub -> per-merchant aggregate (provenance-tagged, transfer-netted), merging §9 + §12.
 *     It exports buildScrubSnapshot so MatchingService reads the PROFILE (REQ-6) instead of raw
 *     ScrubMetric rows, and surfaces the §12 per-lender capacity on each MatchResult (REQ-7).
 *
 * Imports DiscrepanciesModule (DiscrepanciesService) + LendersModule (LenderCriteriaService, for
 * the §12 per-lender capacity). PrismaModule + AuditModule are @Global (Wave 0 / 10-04) so
 * PrismaService injects without an explicit import. MerchantProfileService is EXPORTED so
 * MatchingModule can inject it.
 */
@Module({
  imports: [DiscrepanciesModule, LendersModule],
  controllers: [CrossReferenceController, MerchantProfileController],
  providers: [CrossReferenceService, MerchantProfileService],
  exports: [CrossReferenceService, MerchantProfileService],
})
export class ProfileModule {}
