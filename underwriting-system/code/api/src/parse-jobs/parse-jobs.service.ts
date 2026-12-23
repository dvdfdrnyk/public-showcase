import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

/**
 * ParseJobsService — the NestJS enqueue side of the DB-backed parse queue
 * (Plan 10-06, Task 2 — D-07, RESEARCH Pattern 1). Adapted from the b2b-api
 * jobs.service SHAPE but with the BROKER MECHANISM REMOVED (D-04 — no import):
 *
 *   THE ROW IS THE QUEUE. enqueue() writes ONE parse_job row status 'queued' and
 *   returns the job id immediately — there is NO boss.send / Redis / Celery call
 *   (D-07; do NOT pull a broker forward). The Python worker (Wave 1) claims the
 *   row via FOR UPDATE SKIP LOCKED and writes the terminal status.
 *
 * Tenant scope (orgId) is IN the WHERE clause of the status read (BOLA, D-19):
 * a cross-tenant / unknown id resolves to null and the controller maps it to 403.
 */

export interface EnqueueParseJobInput {
  orgId: string;
  dealId: string;
  dealFileId: string;
  filePath: string;
}

@Injectable()
export class ParseJobsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Enqueue a parse job for one uploaded statement: write a parse_job row
   * (status 'queued') and return its id. NO broker call — the row IS the enqueue.
   * The filePath is recorded as a parse-metadata warning blob is NOT set here;
   * the worker fills latencyMs / resourceProxy / warnings on completion (req 13).
   */
  async enqueue(input: EnqueueParseJobInput): Promise<{ jobId: string; status: string }> {
    const job = await this.prisma.parseJob.create({
      data: {
        orgId: input.orgId,
        dealId: input.dealId,
        dealFileId: input.dealFileId,
        status: 'queued',
      },
    });
    // No broker call (D-07): the row is the queue. The Python worker claims it.
    return { jobId: job.id, status: job.status };
  }

  /**
   * Record the SYNCHRONOUS application-parse outcome as a TERMINAL parse_job row. Applications are
   * parsed INLINE at upload (DealsService.uploadFiles -> ApplicationParseService), NOT by the worker,
   * so the row is created already-terminal (status 'complete' on a clean parse, 'needs_attention' on
   * a parse failure — the recoverable re-upload / manual-entry state). It is NEVER 'queued', so the
   * FOR UPDATE SKIP LOCKED worker (claim.py: WHERE status='queued' OR a timed-out in_progress) never
   * claims it. This persists the outcome so a later deal snapshot (GET /deals/:id) reflects a failed
   * application parse as a "needs review" file status instead of the blanket "complete" non-statement
   * files used to show.
   *
   * The `warnings` blob carries only PII-SAFE markers (the ok flag + the matched variant id) — never
   * applicant text or the error detail — so the session-bound-PII "zero PII at rest" invariant holds.
   */
  async recordApplicationOutcome(input: {
    orgId: string;
    dealId: string;
    dealFileId: string;
    ok: boolean;
    variantId?: string | null;
  }): Promise<{ jobId: string; status: string }> {
    const status = input.ok ? 'complete' : 'needs_attention';
    const job = await this.prisma.parseJob.create({
      data: {
        orgId: input.orgId,
        dealId: input.dealId,
        dealFileId: input.dealFileId,
        status,
        completedAt: new Date(),
        warnings: { applicationParse: { ok: input.ok, variantId: input.variantId ?? null } },
      },
    });
    return { jobId: job.id, status: job.status };
  }

  /**
   * Org-scoped parse-job status read (BOLA, D-19). orgId is IN the WHERE clause —
   * never a fetch-then-compare. Returns the row or null; the controller maps null
   * -> 403 so a cross-tenant / unknown id leaks no existence.
   */
  async getOwnedJob(scope: { id: string; orgId: string }) {
    return this.prisma.parseJob.findFirst({
      where: { id: scope.id, orgId: scope.orgId },
    });
  }
}
