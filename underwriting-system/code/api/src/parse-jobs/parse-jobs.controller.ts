import { Controller, Get, Param } from '@nestjs/common';
import { ParseJobsService } from './parse-jobs.service';
import { AuditService } from '../audit/audit.service';
import { CurrentUser, type AuthPrincipal } from '../auth/current-user.decorator';
import { notFoundOrForbidden } from '../common/owned.repository';

/** The client view of a parse job: status and metering, never the worker's internals. */
export interface ParseJobView {
  id: string;
  dealId: string;
  dealFileId: string;
  status: string;
  attempts: number;
  latencyMs: number | null;
  createdAt: Date;
  completedAt: Date | null;
  /** Present on a terminal job: whether the file needs a person, and whether manual entry is offered. */
  outcome: { state: string; manualEntryAvailable: boolean } | null;
}

/**
 * Project a parse_job row to the client view. The raw row also carries the worker id, the lease
 * time and the worker's failure reason, which can include server file paths and parser stderr;
 * none of that leaves the API.
 */
export function toParseJobView(job: {
  id: string;
  dealId: string;
  dealFileId: string;
  status: string;
  attempts: number;
  latencyMs: number | null;
  createdAt: Date;
  completedAt: Date | null;
  warnings: unknown;
}): ParseJobView {
  const raw = (job.warnings as { outcome?: { state?: unknown; manual_entry_available?: unknown } } | null)
    ?.outcome;
  return {
    id: job.id,
    dealId: job.dealId,
    dealFileId: job.dealFileId,
    status: job.status,
    attempts: job.attempts,
    latencyMs: job.latencyMs,
    createdAt: job.createdAt,
    completedAt: job.completedAt,
    outcome:
      raw && typeof raw.state === 'string'
        ? { state: raw.state, manualEntryAvailable: raw.manual_entry_available === true }
        : null,
  };
}

/**
 * ParseJobsController (Plan 10-06, Task 2). The REST "read" half of the parse
 * pipeline status surface: GET /parse-jobs/:id returns the org-scoped per-file
 * parse status. NOT @Public() — the global JwtAuthGuard requires a verified JWT;
 * orgId comes from the token (D-19). A cross-tenant / unknown id -> 403
 * (findFirst -> null -> notFoundOrForbidden, no existence leak).
 */
@Controller('parse-jobs')
export class ParseJobsController {
  constructor(
    private readonly parseJobs: ParseJobsService,
    private readonly audit: AuditService,
  ) {}

  @Get(':id')
  async get(@CurrentUser() user: AuthPrincipal, @Param('id') id: string): Promise<ParseJobView> {
    const job = await this.parseJobs.getOwnedJob({ id, orgId: user.orgId });
    if (!job) notFoundOrForbidden();
    await this.audit.record({
      actorId: user.userId,
      action: 'view',
      targetType: 'parse_job',
      targetId: id,
      orgId: user.orgId,
    });
    return toParseJobView(job);
  }
}
