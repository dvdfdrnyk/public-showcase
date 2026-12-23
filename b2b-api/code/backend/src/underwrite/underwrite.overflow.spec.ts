// underwrite.overflow.spec.ts — the sync/async split on POST /v1/underwrite
// (2026-06-17, T-09-21). The old hard `@ArrayMaxSize` 422 cap is gone; instead a
// portfolio of 1..SYNC_POSITION_LIMIT is underwritten SYNCHRONOUSLY (inline tiered
// report) while a portfolio OVER the limit is transparently ENQUEUED onto the async
// bulk lane and a 202 self-describing handle is returned.
//
// Controller-level test: UnderwriteService / JobsService / AuditService are all
// MOCKED (no database, no pg-boss). Asserts:
//   (a) a <= SYNC_POSITION_LIMIT request calls underwrite.underwriteModeA, returns
//       the report, and does NOT enqueue;
//   (b) a 25-position request does NOT call the sync compute, DOES call
//       jobs.enqueue exactly once with the { request, __principal } payload, returns
//       { mode:'async_bulk', status:'queued', jobId, poll }, and sets status 202;
//   (c) the Idempotency-Key header is forwarded to enqueue when present.

import { UnderwriteController } from './underwrite.controller';
import { SYNC_POSITION_LIMIT, type ModeARequestDto, type PositionDto } from './dto/mode-a.dto';
import type { UnderwriteService } from './underwrite.service';
import type { HostedLinkService } from '../plaid/hosted-link.service';
import type { IngestService } from '../plaid/ingest.service';
import type { JobsService } from '../jobs/jobs.service';
import type { AuditService } from '../audit/audit.service';
import type { AuthedRequest } from '../auth/api-key.decorator';
import type { Response } from 'express';

/** A guard-attached principal request (the global ApiKeyGuard normally sets this). */
const AUTHED: AuthedRequest & { ip?: string; headers?: Record<string, string | string[]> } = {
  account: { id: 'acct-1', env: 'sandbox' },
  apiKeyId: 'key-1',
  outputTier: 'full',
  rateTier: 'full',
  ip: '203.0.113.7',
  headers: {},
};

/** A minimal valid equity position. */
function position(i: number): PositionDto {
  return { ticker: `TICK${i}`, quantity: 1, value: 100, type: 'equity' } as PositionDto;
}

/** A Mode-A request body with `n` positions. */
function dtoWith(n: number): ModeARequestDto {
  return {
    subject_ref: 'demo-subject-001',
    positions: Array.from({ length: n }, (_, i) => position(i)),
  } as ModeARequestDto;
}

/** A passthrough Express Response whose status() is a jest spy. */
function fakeRes(): { res: Response; status: jest.Mock } {
  const status = jest.fn();
  const res = { status } as unknown as Response;
  return { res, status };
}

interface Built {
  controller: UnderwriteController;
  underwriteModeA: jest.Mock;
  enqueue: jest.Mock;
  record: jest.Mock;
}

function build(): Built {
  const underwriteModeA = jest.fn(async () => ({
    report_id: 'report-uuid-1',
    decision_status: 'approved',
  }));
  const underwrite = { underwriteModeA } as unknown as UnderwriteService;

  const enqueue = jest.fn(async () => ({ jobId: 'job-42', status: 'queued' }));
  const jobs = { enqueue } as unknown as JobsService;

  const record = jest.fn(async () => undefined);
  const audit = { record } as unknown as AuditService;

  const hostedLink = {} as unknown as HostedLinkService;
  const ingest = {} as unknown as IngestService;

  const controller = new UnderwriteController(underwrite, hostedLink, ingest, jobs, audit);
  return { controller, underwriteModeA, enqueue, record };
}

describe('UnderwriteController — sync/async split on POST /v1/underwrite (T-09-21)', () => {
  it('(a) <= SYNC_POSITION_LIMIT → synchronous inline report; does NOT enqueue', async () => {
    const b = build();
    const { res, status } = fakeRes();

    const out = await b.controller.underwriteModeA(dtoWith(SYNC_POSITION_LIMIT), { ...AUTHED }, res);

    // The sync compute ran and returned the inline tiered report.
    expect(b.underwriteModeA).toHaveBeenCalledTimes(1);
    expect(out).toMatchObject({ report_id: 'report-uuid-1', decision_status: 'approved' });
    // The inline report carries NO async-handle discriminator.
    expect((out as Record<string, unknown>).mode).toBeUndefined();
    expect((out as Record<string, unknown>).jobId).toBeUndefined();

    // No enqueue, no 202 (default 200 status — res.status not touched).
    expect(b.enqueue).not.toHaveBeenCalled();
    expect(status).not.toHaveBeenCalled();
  });

  it('(b) > SYNC_POSITION_LIMIT (25) → enqueues once, returns the 202 async handle, no sync compute', async () => {
    const b = build();
    const { res, status } = fakeRes();
    const dto = dtoWith(25);

    const out = await b.controller.underwriteModeA(dto, { ...AUTHED }, res);

    // The sync compute did NOT run.
    expect(b.underwriteModeA).not.toHaveBeenCalled();

    // Exactly one enqueue with the bulk-lane payload shape { request, __principal }.
    expect(b.enqueue).toHaveBeenCalledTimes(1);
    expect(b.enqueue.mock.calls[0][0]).toMatchObject({
      accountId: 'acct-1',
      env: 'sandbox',
      payload: {
        request: dto,
        __principal: { apiKeyId: 'key-1', outputTier: 'full', rateTier: 'full' },
      },
    });

    // The self-describing 202 async handle (discriminator + poll target).
    expect(out).toEqual({
      mode: 'async_bulk',
      status: 'queued',
      jobId: 'job-42',
      poll: { method: 'GET', url: '/v1/jobs/job-42' },
    });

    // HTTP 202 Accepted.
    expect(status).toHaveBeenCalledWith(202);

    // One audit row for the overflow enqueue.
    expect(b.record).toHaveBeenCalledTimes(1);
    expect(b.record.mock.calls[0][0]).toMatchObject({
      apiKeyId: 'key-1',
      endpoint: 'POST /v1/underwrite',
      subjectRef: 'demo-subject-001',
      outcome: 'enqueued_overflow',
      sourceIP: '203.0.113.7',
    });
  });

  it('(c) forwards the Idempotency-Key header to enqueue when present (case-insensitive)', async () => {
    const b = build();
    const { res } = fakeRes();
    const req = { ...AUTHED, headers: { 'idempotency-key': 'idem-xyz' } };

    await b.controller.underwriteModeA(dtoWith(30), req, res);

    expect(b.enqueue).toHaveBeenCalledTimes(1);
    expect(b.enqueue.mock.calls[0][0]).toMatchObject({ idempotencyKey: 'idem-xyz' });
  });

  it('(c2) no Idempotency-Key header → idempotencyKey is undefined on enqueue', async () => {
    const b = build();
    const { res } = fakeRes();

    await b.controller.underwriteModeA(dtoWith(30), { ...AUTHED, headers: {} }, res);

    expect(b.enqueue).toHaveBeenCalledTimes(1);
    expect(b.enqueue.mock.calls[0][0].idempotencyKey).toBeUndefined();
  });
});
