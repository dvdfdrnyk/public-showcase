// jobs.module.ts — the async-bulk job class (Plan 10, Req 2/10 / D-21).
//
//   - JobsService  — manages the pg-boss instance (start/stop) + enqueue +
//                    tenant-scoped JobState lookup + done/failed transitions.
//   - JobsWorker   — binds boss.work() and runs each job through the SHARED
//                    UnderwriteService tail (one compute path for sync + bulk).
//   - JobsController — POST /v1/underwrite/bulk + GET /v1/jobs/:id.
//
// UnderwriteModule  — exports UnderwriteService (the shared engine tail the worker
//                     reuses). ReportsModule — the BOLA findOwned + report row for
//                     the serialized poll. AuditModule — one audit row per enqueue +
//                     per poll. PrismaModule is @Global (Plan 01) so JobState/
//                     PrismaService inject without an explicit import.

import { forwardRef, Module } from '@nestjs/common';
import { JobsService } from './jobs.service';
import { JobsWorker } from './jobs.worker';
import { JobsController } from './jobs.controller';
import { UnderwriteModule } from '../underwrite/underwrite.module';
import { ReportsModule } from '../reports/reports.module';
import { AuditModule } from '../audit/audit.module';

@Module({
  // forwardRef(UnderwriteModule): JobsModule depends on UnderwriteModule (the worker
  // reuses UnderwriteService's shared engine tail) AND UnderwriteModule now depends
  // on JobsModule (the sync controller enqueues >SYNC_POSITION_LIMIT overflow onto
  // the bulk lane via JobsService, 2026-06-17). The cycle is resolved with forwardRef
  // on both sides.
  imports: [forwardRef(() => UnderwriteModule), ReportsModule, AuditModule],
  controllers: [JobsController],
  providers: [JobsService, JobsWorker],
  exports: [JobsService],
})
export class JobsModule {}
