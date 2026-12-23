import { Module } from '@nestjs/common';
import { DiscrepanciesController } from './discrepancies.controller';
import { DiscrepanciesService } from './discrepancies.service';

/**
 * DiscrepanciesModule (Plan 10.5-05, REQ-4). Wires the per-deal Discrepancy Review surface:
 * the kind-agnostic list + countUnresolved + resolve (approve / disqualify, append-only audited).
 *
 * PrismaModule + AuditModule are @Global (Wave 0 / 10-04) so PrismaService + AuditService inject
 * without an explicit import. DiscrepanciesService is EXPORTED so:
 *   - the §9 CrossReferenceService (ProfileModule) can `create` consistency rows, and
 *   - ReviewService (ReviewModule) can call `countUnresolved` for the third send-gate.
 */
@Module({
  controllers: [DiscrepanciesController],
  providers: [DiscrepanciesService],
  exports: [DiscrepanciesService],
})
export class DiscrepanciesModule {}
