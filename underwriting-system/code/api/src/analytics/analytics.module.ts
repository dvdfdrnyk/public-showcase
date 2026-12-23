import { Module } from '@nestjs/common';
import { AnalyticsController } from './analytics.controller';
import { AnalyticsService } from './analytics.service';

/**
 * AnalyticsModule (Plan 10-18, Task 1, req 1, refinement-wave; feature-list section 10).
 * Wires the org-scoped analytics dashboard: the headline summary (screen 1), per-lender
 * performance, and operational metrics, all computed over the spine's persisted rows
 * (Deal / SendRecord / Offer / ParseJob) with orgId IN every WHERE/groupBy (D-19).
 *
 * PrismaModule is @Global (Wave 0 / 10-04) so PrismaService injects without an explicit
 * import. Analytics is read-only (no mutations, no audit writes) — Cohort/CSV export +
 * Stripe billing are P2 (out of scope).
 */
@Module({
  controllers: [AnalyticsController],
  providers: [AnalyticsService],
  exports: [AnalyticsService],
})
export class AnalyticsModule {}
