import { Module } from '@nestjs/common';
import { TrackingController } from './tracking.controller';
import { TrackingService } from './tracking.service';
import { TrackingRepository } from './tracking.repository';

/**
 * TrackingModule (Plan 10-14, req 12). Wires the submission-tracking surface: the per-deal
 * response timeline + manual response logging (TrackingService) and the org-scoped data layer
 * (TrackingRepository, extending the 10-04 OwnedRepository). PrismaModule + AuditModule are
 * @Global (Wave 0 / 10-04) so PrismaService + AuditService inject without an explicit import.
 *
 * This is the spine's final stage: it turns the 10-13 SendRecord (sent) events into tracked
 * outcomes (Offer rows) on one merged timeline, and surfaces the multi-offer comparison (the
 * fifth selling state). Everything is org-scoped (orgId IN every WHERE — D-19).
 */
@Module({
  controllers: [TrackingController],
  providers: [TrackingService, TrackingRepository],
  exports: [TrackingService, TrackingRepository],
})
export class TrackingModule {}
