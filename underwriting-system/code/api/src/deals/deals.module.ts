import { Module } from '@nestjs/common';
import { DealsController } from './deals.controller';
import { DealsService } from './deals.service';
import { DealsRepository } from './deals.repository';
import { DuplicateDetectionService } from './duplicate-detection.service';
import { ApplicationParseService } from './application-parse.service';
import { ParseJobsModule } from '../parse-jobs/parse-jobs.module';

/**
 * DealsModule (Plan 10-06, req 4). Wires the deal-intake controller + service +
 * org-scoped repository. PrismaModule + AuditModule are @Global (Wave 0 / 10-04)
 * so PrismaService + AuditService inject without an explicit import.
 *
 * Imports ParseJobsModule so the upload path can enqueue a parse_job per
 * statement (the row IS the queue — D-07). The multi-file upload, per-file type
 * tagging, and the server-side consent hard-gate live on this module's controller
 * + service (Task 2).
 */
@Module({
  imports: [ParseJobsModule],
  controllers: [DealsController],
  providers: [DealsService, DealsRepository, DuplicateDetectionService, ApplicationParseService],
  exports: [DealsService, DealsRepository, DuplicateDetectionService],
})
export class DealsModule {}
