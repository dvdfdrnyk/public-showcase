import { Module } from '@nestjs/common';
import { DemoController } from './demo.controller';
import { DemoService } from './demo.service';
import { DealsModule } from '../deals/deals.module';
import { ParseJobsModule } from '../parse-jobs/parse-jobs.module';
import { LendersModule } from '../lenders/lenders.module';
import { MatchingModule } from '../matching/matching.module';
import { TrackingModule } from '../tracking/tracking.module';
import { ReviewModule } from '../review/review.module';
import { DiscrepanciesModule } from '../discrepancies/discrepancies.module';

/**
 * DemoModule (Workstream B) — the NODE_ENV/flag-gated "rich demo book" surface.
 *
 * Registered in the AppModule graph ONLY outside production AND when a dev/demo flag is set
 * (app.module conditional), so the heavyweight populate/reset routes never reach a live build;
 * the controller's requireDemo() gate is the runtime belt-and-suspenders.
 *
 * REUSE-FIRST: it builds the book by injecting the EXISTING feature services (so the data goes
 * through real logic), importing each owning module for its exported provider:
 *   - DealsModule          -> DealsService + DealsRepository (intake + the real upload path)
 *   - ParseJobsModule      -> ParseJobsService (enqueue + the org-scoped status read for polling)
 *   - LendersModule        -> LendersRepository + LenderCriteriaService (lender + versioned criteria)
 *   - MatchingModule       -> MatchingService (run/latest the knockout-then-fit match)
 *   - TrackingModule       -> TrackingService (log lender responses / offers)
 *   - ReviewModule         -> ReviewService (assemble package + write the send record)
 *   - DiscrepanciesModule  -> DiscrepanciesService (seed/resolve the open-issue + flag states)
 * PrismaModule + AuditModule are @Global (Wave 0 / 10-04) so they inject without an explicit import.
 */
@Module({
  imports: [
    DealsModule,
    ParseJobsModule,
    LendersModule,
    MatchingModule,
    TrackingModule,
    ReviewModule,
    DiscrepanciesModule,
  ],
  controllers: [DemoController],
  providers: [DemoService],
})
export class DemoModule {}
