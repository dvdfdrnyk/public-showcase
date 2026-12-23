import { Module } from '@nestjs/common';
import { ReviewController } from './review.controller';
import { ReviewService } from './review.service';
import { PackageService } from './package.service';
import { EmailBodyService } from './email-body.service';
import { LendersModule } from '../lenders/lenders.module';
import { DealsModule } from '../deals/deals.module';
import { MatchingModule } from '../matching/matching.module';
import { DiscrepanciesModule } from '../discrepancies/discrepancies.module';

/**
 * ReviewModule (Plan 10-13, req 11). Wires the review + simulated-send surface: the review
 * queue + assignment (ReviewService), the submission-package assembly (PackageService), the
 * addressed-but-UNSENT email body (EmailBodyService), and the per-send record + the
 * no-transmission guarantee + the consent/dup re-check (the send path, Task 2). PrismaModule
 * + AuditModule are @Global (Wave 0 / 10-04) so PrismaService + AuditService inject without an
 * explicit import.
 *
 * Imports:
 *   - LendersModule  for its exported LendersRepository (the org-scoped lender lookup the
 *     email body + send path address to)
 *   - DealsModule    for its exported DealsService (the reusable consent hard-gate re-checked
 *     at send time — the 10-06 gate)
 *   - MatchingModule for its exported DupGuardService (the resubmission-window lock re-checked
 *     at send time so a locked lender is rejected, not merely flagged)
 *   - DiscrepanciesModule for its exported DiscrepanciesService (the THIRD send-gate:
 *     countUnresolved blocks the send while any §9/§10 discrepancy is open — 10.5-05, D-05)
 *
 * HARD CONSTRAINT (req 11): this module TRANSMITS NOTHING. No SMTP / email-API dependency is
 * pulled in; the send path writes a SendRecord and stops. Real email send is Phase 11.
 */
@Module({
  imports: [LendersModule, DealsModule, MatchingModule, DiscrepanciesModule],
  controllers: [ReviewController],
  providers: [ReviewService, PackageService, EmailBodyService],
  exports: [ReviewService, PackageService, EmailBodyService],
})
export class ReviewModule {}
