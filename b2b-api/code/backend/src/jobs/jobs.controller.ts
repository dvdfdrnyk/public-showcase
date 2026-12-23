// jobs.controller.ts — the async-bulk underwrite surface (Plan 10, Req 2/10 / D-21).
//
//   POST /v1/underwrite/bulk   — SIZE-UNCAPPED enqueue (own job lane, exempt from
//                                 the sync body cap); returns {jobId, status}.
//   GET  /v1/jobs/:id          — TENANT-SCOPED poll (BOLA, Req 10): a job id
//                                 resolves ONLY for the owning account+env; a
//                                 cross-tenant or unknown id → 403 (no existence
//                                 leak). When done, the tier-serialized report.
//
// FILE-OWNERSHIP NOTE (Wave 7): the bulk route lives HERE, NOT in
// underwrite.controller.ts — Plan 09 owns that file this wave. Both routes are
// guarded by the global ApiKeyGuard (APP_GUARD, Plan 08); the principal is read
// off the guard-attached request. Each enqueue + each poll writes one audit row.

import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Param,
  Post,
  Req,
} from '@nestjs/common';
import {
  ApiBody,
  ApiHeader,
  ApiOperation,
  ApiParam,
  ApiSecurity,
  ApiTags,
} from '@nestjs/swagger';
import { API_KEY_SECURITY_SCHEME } from '../docs/openapi.bootstrap';
import { JobsService } from './jobs.service';
import { ReportsRepository } from '../reports/reports.repository';
import { AuditService } from '../audit/audit.service';
import { serialize } from '../underwrite/report.serializer';
import { toFullReportRow } from '../underwrite/underwrite.service';
import { ModeARequestDto } from '../underwrite/dto/mode-a.dto';
import { readIdempotencyKey } from '../idempotency/idempotency-key';
import type { AuthedRequest, ApiKeyPrincipal } from '../auth/api-key.decorator';

@ApiTags('jobs')
@ApiSecurity(API_KEY_SECURITY_SCHEME)
@Controller('v1')
export class JobsController {
  constructor(
    private readonly jobs: JobsService,
    private readonly reports: ReportsRepository,
    private readonly audit: AuditService,
  ) {}

  /**
   * POST /v1/underwrite/bulk: enqueue a bulk underwrite. Returns a job id
   * immediately; the pg-boss worker computes asynchronously. The optional
   * Idempotency-Key header makes a retry return the same job (per account and
   * env, for 24 hours; JobsService.enqueue).
   *
   * The body is a ModeARequestDto, so the global ValidationPipe checks it here,
   * before anything is queued: malformed input gets 422 like the sync route, and
   * the worker only ever sees validated input. There is no position cap on this
   * lane; the 256 KB body cap (main.ts) applies to it as to every route.
   */
  @ApiOperation({
    summary: 'Enqueue a bulk underwrite (async)',
    description:
      'Enqueues a bulk underwrite (no position cap; the 256 KB body limit applies) and ' +
      'returns a job id immediately; the worker computes asynchronously. Poll ' +
      'GET /v1/jobs/:id for the result.',
  })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: false,
    description:
      'Optional Stripe-style idempotency key: a retry with the same key returns the ' +
      'same job for 24 hours.',
  })
  @ApiBody({
    type: ModeARequestDto,
    description: 'A Mode-A underwrite request (no position cap on this lane).',
    examples: {
      default: {
        summary: 'Bulk underwrite',
        value: {
          subject_ref: 'demo-bulk-001',
          cash_value: 5000,
          positions: [
            { ticker: 'AAPL', quantity: 200, value: 36000, cost_basis: 24000, type: 'equity' },
            { ticker: 'VTI', quantity: 100, value: 25000, cost_basis: 20000, type: 'equity' },
          ],
        },
      },
    },
  })
  @Post('underwrite/bulk')
  async enqueueBulk(
    @Body() body: ModeARequestDto,
    @Req() req: AuthedRequest & { ip?: string; headers?: Record<string, string | string[]> },
  ) {
    const principal = this.principalFrom(req);
    const idempotencyKey = this.headerKey(req);

    // Carry the principal context onto the payload so the worker audits + meters
    // under the enqueuing key (a queued job has no live request to read from).
    const payload = {
      request: body,
      __principal: {
        apiKeyId: principal.apiKeyId,
        outputTier: principal.outputTier,
        rateTier: principal.rateTier,
      },
    };

    const result = await this.jobs.enqueue({
      accountId: principal.accountId,
      env: principal.env,
      payload,
      idempotencyKey,
    });

    await this.audit.record({
      apiKeyId: principal.apiKeyId,
      endpoint: 'POST /v1/underwrite/bulk',
      subjectRef: body.subject_ref,
      outcome: 'enqueued',
      sourceIP: req.ip ?? 'unknown',
    });

    return result;
  }

  /**
   * GET /v1/jobs/:id — tenant-scoped poll (BOLA, Req 10 / T-09-38). The lookup is
   * scoped to req.account (account_id + env IN the WHERE clause). A cross-tenant or
   * unknown id resolves null → 403 (never 404 — no existence leak). When the job is
   * done, the linked report is tier-serialized to the caller's output tier.
   */
  @ApiOperation({
    summary: 'Poll a bulk job by id',
    description:
      'Tenant-scoped poll (BOLA): a job id resolves only for the owning account+env; ' +
      'a cross-tenant or unknown id returns 403. When done, returns the tier-minimized ' +
      'report.',
  })
  @ApiParam({ name: 'id', description: 'Opaque non-enumerable job id' })
  @Get('jobs/:id')
  async pollJob(
    @Param('id') id: string,
    @Req() req: AuthedRequest & { ip?: string },
  ) {
    const principal = this.principalFrom(req);

    const job = await this.jobs.getJob({
      id,
      accountId: principal.accountId,
      env: principal.env,
    });

    // BOLA: not-found OR not-yours → 403 (indistinguishable; non-enumerable).
    if (!job) throw new ForbiddenException();

    await this.audit.record({
      apiKeyId: principal.apiKeyId,
      endpoint: 'GET /v1/jobs/:id',
      // IN-02 (09-REVIEW): the audit subjectRef column carries the pseudonymous
      // subject reference; a job poll has no subject yet, so namespace the job id
      // (`job:<id>`) rather than dropping a bare job UUID into the column where
      // every other call site writes a real subject_ref. Keeps the audit browser
      // from mixing job ids and subject refs.
      subjectRef: `job:${id}`,
      outcome: job.status,
      sourceIP: req.ip ?? 'unknown',
    });

    if (job.status !== 'done' || !job.report) {
      return { jobId: job.id, status: job.status };
    }

    // Re-confirm ownership of the linked report via the BOLA repository before
    // serializing (defense-in-depth — the report is fetched scoped, never raw).
    const owned = await this.reports.findOwned({
      id: job.reportId as string,
      accountId: principal.accountId,
      env: principal.env,
    });
    if (!owned) throw new ForbiddenException();

    return {
      jobId: job.id,
      status: job.status,
      // Shared row → FullReport projection (Phase-9 expansion): the SAME mapper the
      // sync underwrite + reports read paths use, so the analytics fields surface
      // identically on the bulk-job poll.
      report: serialize(toFullReportRow(owned), principal.outputTier),
    };
  }

  /** Resolve the guard-attached principal; missing → 403. */
  private principalFrom(req: AuthedRequest): ApiKeyPrincipal {
    if (!req.account || !req.apiKeyId || !req.outputTier || !req.rateTier) {
      throw new ForbiddenException();
    }
    return {
      accountId: req.account.id,
      env: req.account.env,
      outputTier: req.outputTier,
      rateTier: req.rateTier,
      apiKeyId: req.apiKeyId,
    };
  }

  /** Read the optional Idempotency-Key header (Stripe-style; case-insensitive). */
  private headerKey(req: { headers?: Record<string, string | string[]> }): string | undefined {
    return readIdempotencyKey(req);
  }
}
