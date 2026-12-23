import { Module } from '@nestjs/common';
import { ParseJobsController } from './parse-jobs.controller';
import { ParseJobsService } from './parse-jobs.service';

/**
 * ParseJobsModule (Plan 10-06, Task 2 — D-07). The DB-backed parse-queue enqueue
 * side + the org-scoped status REST read. Exports ParseJobsService so DealsModule
 * (the upload path) can enqueue a parse_job per statement. PrismaModule +
 * AuditModule are @Global so they inject without an explicit import.
 */
@Module({
  controllers: [ParseJobsController],
  providers: [ParseJobsService],
  exports: [ParseJobsService],
})
export class ParseJobsModule {}
