// jobs.worker.ts — the pg-boss worker for the async-bulk underwrite job class
// (Plan 10, Req 2 / D-21). Binds boss.work(BULK_UNDERWRITE_QUEUE, handler) at app
// boot; each job runs the SHARED UnderwriteService tail (one compute path for sync
// AND bulk — no duplicated engine), writes the report (no raw input, audit-once,
// meter-once is enforced inside that tail), then marks the JobState done with the
// reportId. On error the job is marked failed with the safe-error discipline (no
// internals leaked — T-09-41).

import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { JobsService, BULK_UNDERWRITE_QUEUE, type BulkJobPayload } from './jobs.service';
import { UnderwriteService } from '../underwrite/underwrite.service';
import type { ModeARequestDto } from '../underwrite/dto/mode-a.dto';
import type { ApiKeyPrincipal } from '../auth/api-key.decorator';

/**
 * The principal reconstructed for a queued bulk job. A queued job is NOT a live
 * request — the enqueuing key's apiKeyId/tier are carried on the payload's
 * principal so the SHARED tail still audits + meters under the right key. The
 * worker reuses underwriteFromPortfolio (self-reported provenance, unconnected_30pct
 * — bulk is raw-holdings, matching Mode A).
 */
@Injectable()
export class JobsWorker implements OnModuleInit {
  private readonly logger = new Logger(JobsWorker.name);

  constructor(
    private readonly jobs: JobsService,
    private readonly underwrite: UnderwriteService,
  ) {}

  async onModuleInit(): Promise<void> {
    const boss = this.jobs.getBoss();
    if (typeof boss.work !== 'function') return; // unit-test mock without work()
    await boss.work(BULK_UNDERWRITE_QUEUE, async (jobs: unknown) => {
      // pg-boss 12 hands the handler an ARRAY of jobs (batch). Process each.
      const batch = Array.isArray(jobs) ? jobs : [jobs];
      for (const job of batch) {
        const { id, data } = job as { id: string; data: BulkJobPayload };
        await this.handle(data);
        // The job's data is the raw request, positions included. The report is
        // stored now (or the job is marked failed), so drop the queue row rather
        // than keep the holdings in the database (compute-then-discard, Req 8).
        await this.jobs.discardQueuedJob(id);
      }
    });
  }

  /**
   * Compute one bulk job through the SHARED tail and record the result. Exposed
   * (not private) so the spec can drive the handler directly with a mock boss.
   */
  async handle(data: BulkJobPayload): Promise<void> {
    try {
      const { dto, principal } = this.toRequest(data);
      // SAME engine tail as the sync path → no-raw-input persist + audit-once +
      // meter-once-per-item are all enforced inside underwriteFromPortfolio.
      const report = await this.underwrite.underwriteFromPortfolio(
        dto,
        principal,
        'unconnected_30pct',
        'bulk-worker',
      );
      await this.jobs.markDone(data.jobStateId, report.report_id);
    } catch (err) {
      // Safe-error discipline (T-09-41): mark failed, log server-side only.
      await this.jobs.markFailed(data.jobStateId, err);
    }
  }

  /** Reconstruct the DTO + a principal from the queued payload. */
  private toRequest(data: BulkJobPayload): { dto: ModeARequestDto; principal: ApiKeyPrincipal } {
    const body = (data.payload ?? {}) as Record<string, unknown>;
    const principalIn = (body.__principal ?? {}) as Partial<ApiKeyPrincipal>;
    const principal: ApiKeyPrincipal = {
      accountId: data.accountId,
      env: data.env,
      outputTier: (principalIn.outputTier as ApiKeyPrincipal['outputTier']) ?? 'base',
      rateTier: (principalIn.rateTier as ApiKeyPrincipal['rateTier']) ?? 'base',
      apiKeyId: (principalIn.apiKeyId as string) ?? 'bulk',
    };
    const dto = (body.request ?? body) as ModeARequestDto;
    return { dto, principal };
  }
}
