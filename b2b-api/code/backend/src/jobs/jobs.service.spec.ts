// jobs.service.spec.ts — the async-bulk job class (Plan 10 Task 1; Req 2/10, D-21,
// T-09-38/40/41).
//
// pg-boss is MOCKED (boss.send/work/start/stop/createQueue are jest.fn). Prisma's
// jobState delegate is a small in-memory fake so we can assert the tenant-scoped
// poll (BOLA): the owning tenant sees its job; a different account sees null
// (→ the controller maps that to 403). Asserts: enqueue returns a jobId + calls
// boss.send with the Idempotency-Key as singletonKey; a SIZE-UNCAPPED payload
// enqueues without a 413; the worker handler computes via UnderwriteService, writes
// the report, and marks the job done; a worker error marks the job failed (no
// internals). One compute path for sync + bulk.

import {
  JobsService,
  BULK_QUEUE_OPTIONS,
  BULK_UNDERWRITE_QUEUE,
  scopedSingletonKey,
  type BulkJobPayload,
} from './jobs.service';
import { JobsWorker } from './jobs.worker';
import type { PrismaService } from '../prisma/prisma.service';
import type { UnderwriteService } from '../underwrite/underwrite.service';
import type { PgBoss } from 'pg-boss';

interface JobRow {
  id: string;
  accountId: string;
  env: string;
  idempotencyKey: string | null;
  status: string;
  reportId: string | null;
  completedAt: Date | null;
  expiresAt: Date | null;
  report?: unknown;
}

/** A tiny in-memory jobState delegate that honors the BOLA WHERE clause. */
function makeFakePrisma(): { prisma: PrismaService; rows: JobRow[] } {
  const rows: JobRow[] = [];
  let seq = 0;
  const jobState = {
    create: jest.fn(async ({ data }: { data: Partial<JobRow> }) => {
      const row: JobRow = {
        id: `job-${++seq}`,
        accountId: data.accountId as string,
        env: data.env as string,
        idempotencyKey: (data.idempotencyKey as string | null) ?? null,
        status: (data.status as string) ?? 'queued',
        reportId: null,
        completedAt: null,
        expiresAt: null,
      };
      rows.push(row);
      return { ...row };
    }),
    // Honors every WHERE field the service uses: id (the poll) or idempotencyKey
    // (the enqueue replay), always with accountId + env. Newest match first.
    findFirst: jest.fn(async ({ where }: { where: Partial<JobRow> }) => {
      const found = [...rows].reverse().find(
        (r) =>
          (where.id === undefined || r.id === where.id) &&
          (where.idempotencyKey === undefined || r.idempotencyKey === where.idempotencyKey) &&
          r.accountId === where.accountId &&
          r.env === where.env,
      );
      return found ? { ...found } : null;
    }),
    update: jest.fn(async ({ where, data }: { where: { id: string }; data: Partial<JobRow> }) => {
      const row = rows.find((r) => r.id === where.id);
      if (!row) throw new Error('not found');
      Object.assign(row, data);
      return { ...row };
    }),
  };
  return { prisma: { jobState } as unknown as PrismaService, rows };
}

/** A mock pg-boss with jest-spy send/work/start/stop/createQueue. */
function makeMockBoss(): PgBoss {
  return {
    start: jest.fn(async () => undefined),
    stop: jest.fn(async () => undefined),
    createQueue: jest.fn(async () => undefined),
    send: jest.fn(async () => 'pgboss-id-1'),
    work: jest.fn(async () => 'sub-1'),
  } as unknown as PgBoss;
}

const OWNER = { accountId: 'acct-A', env: 'sandbox' as const };
const OTHER = { accountId: 'acct-B', env: 'sandbox' as const };

describe('JobsService — async-bulk job class (D-21)', () => {
  it('enqueue inserts a queued JobState and boss.send carries the tenant-scoped Idempotency-Key as singletonKey', async () => {
    const { prisma } = makeFakePrisma();
    const boss = makeMockBoss();
    const svc = new JobsService(prisma, boss);

    const { jobId, status } = await svc.enqueue({
      ...OWNER,
      payload: { request: { subject_ref: 'subj-1', positions: [] } },
      idempotencyKey: 'idem-123',
    });

    expect(jobId).toBe('job-1');
    expect(status).toBe('queued');
    expect(boss.send).toHaveBeenCalledTimes(1);
    const [queue, , opts] = (boss.send as jest.Mock).mock.calls[0];
    expect(queue).toBe(BULK_UNDERWRITE_QUEUE);
    // Never the bare header value: account and env come first.
    expect(opts).toMatchObject({
      singletonKey: scopedSingletonKey(OWNER.accountId, OWNER.env, 'idem-123'),
      retryLimit: 2,
    });
    expect(opts.singletonKey).not.toBe('idem-123');
  });

  it('a retry with the same Idempotency-Key returns the same job and queues nothing new', async () => {
    const { prisma } = makeFakePrisma();
    const boss = makeMockBoss();
    const svc = new JobsService(prisma, boss);

    const first = await svc.enqueue({ ...OWNER, payload: {}, idempotencyKey: 'order-7' });
    const retry = await svc.enqueue({ ...OWNER, payload: {}, idempotencyKey: 'order-7' });

    expect(retry.jobId).toBe(first.jobId);
    expect(boss.send).toHaveBeenCalledTimes(1);
  });

  it("another tenant's identical Idempotency-Key gets its own job (no cross-tenant match)", async () => {
    const { prisma } = makeFakePrisma();
    const boss = makeMockBoss();
    const svc = new JobsService(prisma, boss);

    const mine = await svc.enqueue({ ...OWNER, payload: {}, idempotencyKey: 'order-7' });
    const theirs = await svc.enqueue({ ...OTHER, payload: {}, idempotencyKey: 'order-7' });
    const sameAccountLive = await svc.enqueue({
      accountId: OWNER.accountId,
      env: 'live',
      payload: {},
      idempotencyKey: 'order-7',
    });

    expect(theirs.jobId).not.toBe(mine.jobId);
    expect(sameAccountLive.jobId).not.toBe(mine.jobId);
    expect(boss.send).toHaveBeenCalledTimes(3);
    const keys = (boss.send as jest.Mock).mock.calls.map((c) => c[2].singletonKey);
    expect(new Set(keys).size).toBe(3);
  });

  it('creates the queue with short retention, so queued request data does not linger', async () => {
    const { prisma } = makeFakePrisma();
    const boss = makeMockBoss();
    const svc = new JobsService(prisma, boss);
    await svc.onModuleInit();
    expect(boss.createQueue).toHaveBeenCalledWith(BULK_UNDERWRITE_QUEUE, BULK_QUEUE_OPTIONS);
    expect(BULK_QUEUE_OPTIONS.deleteAfterSeconds).toBeLessThanOrEqual(3600);
  });

  it('the worker deletes each queue job once handled (done or failed): no raw positions kept', async () => {
    const { prisma } = makeFakePrisma();
    const deleteJob = jest.fn(async () => ({ jobs: [], requested: 1, affected: 1 }));
    const boss = { ...makeMockBoss(), deleteJob } as unknown as PgBoss;
    const svc = new JobsService(prisma, boss);
    const a = await svc.enqueue({ ...OWNER, payload: {} });
    const b = await svc.enqueue({ ...OWNER, payload: {} });

    let calls = 0;
    const underwrite = {
      underwriteFromPortfolio: jest.fn(async () => {
        calls += 1;
        if (calls === 2) throw new Error('compute failed');
        return { report_id: 'rep-1' };
      }),
    } as unknown as UnderwriteService;
    const worker = new JobsWorker(svc, underwrite);
    await worker.onModuleInit();
    const handler = (boss.work as jest.Mock).mock.calls[0][1] as (jobs: unknown[]) => Promise<void>;

    const mk = (jobStateId: string, id: string) => ({
      id,
      data: { jobStateId, accountId: OWNER.accountId, env: OWNER.env, payload: {} } as BulkJobPayload,
    });
    await handler([mk(a.jobId, 'pg-1'), mk(b.jobId, 'pg-2')]);

    expect(deleteJob).toHaveBeenCalledWith(BULK_UNDERWRITE_QUEUE, 'pg-1');
    expect(deleteJob).toHaveBeenCalledWith(BULK_UNDERWRITE_QUEUE, 'pg-2');
    expect((await svc.getJob({ id: b.jobId, ...OWNER }))?.status).toBe('failed');
  });

  it('is SIZE-UNCAPPED: a large payload enqueues without a 413/throw', async () => {
    const { prisma } = makeFakePrisma();
    const boss = makeMockBoss();
    const svc = new JobsService(prisma, boss);

    const bigPositions = Array.from({ length: 5000 }, (_, i) => ({
      ticker: `T${i}`,
      quantity: 1,
      value: 1,
    }));

    await expect(
      svc.enqueue({ ...OWNER, payload: { request: { subject_ref: 's', positions: bigPositions } } }),
    ).resolves.toMatchObject({ status: 'queued' });
    expect(boss.send).toHaveBeenCalledTimes(1);
    // No singletonKey when no Idempotency-Key was supplied.
    const [, , opts] = (boss.send as jest.Mock).mock.calls[0];
    expect(opts.singletonKey).toBeUndefined();
  });

  it('getJob is tenant-scoped (BOLA): the owning tenant gets the job; a different account gets null (→ 403)', async () => {
    const { prisma } = makeFakePrisma();
    const svc = new JobsService(prisma, makeMockBoss());
    const { jobId } = await svc.enqueue({ ...OWNER, payload: {} });

    const owned = await svc.getJob({ id: jobId, ...OWNER });
    expect(owned).not.toBeNull();
    expect(owned!.id).toBe(jobId);

    // Cross-tenant poll → null (the controller maps null → 403, no existence leak).
    const cross = await svc.getJob({ id: jobId, ...OTHER });
    expect(cross).toBeNull();
  });

  it('markDone sets done + reportId + a TTL window; markFailed sets failed with no result', async () => {
    const { prisma } = makeFakePrisma();
    const svc = new JobsService(prisma, makeMockBoss());
    const a = await svc.enqueue({ ...OWNER, payload: {} });
    const b = await svc.enqueue({ ...OWNER, payload: {} });

    await svc.markDone(a.jobId, 'report-xyz');
    const done = await svc.getJob({ id: a.jobId, ...OWNER });
    expect(done!.status).toBe('done');
    expect(done!.reportId).toBe('report-xyz');

    await svc.markFailed(b.jobId, new Error('boom'));
    const failed = await svc.getJob({ id: b.jobId, ...OWNER });
    expect(failed!.status).toBe('failed');
    expect(failed!.reportId).toBeNull();
  });

  it('an expired done result is purged on read (T-09-40)', async () => {
    const { prisma, rows } = makeFakePrisma();
    const svc = new JobsService(prisma, makeMockBoss());
    const { jobId } = await svc.enqueue({ ...OWNER, payload: {} });
    await svc.markDone(jobId, 'report-old');
    // Force expiry into the past.
    rows.find((r) => r.id === jobId)!.expiresAt = new Date(Date.now() - 1000);

    const polled = await svc.getJob({ id: jobId, ...OWNER });
    expect(polled!.status).toBe('purged');
    expect(polled!.report).toBeNull();
  });
});

describe('JobsWorker — runs the SHARED engine tail (one compute path)', () => {
  it('handler computes via UnderwriteService, writes the report, and marks the job done', async () => {
    const { prisma } = makeFakePrisma();
    const jobs = new JobsService(prisma, makeMockBoss());
    const { jobId } = await jobs.enqueue({ ...OWNER, payload: {} });

    const underwriteFromPortfolio = jest.fn(async () => ({
      report_id: 'report-from-worker',
      subject_ref: 'subj-1',
      env: 'sandbox' as const,
      schema_version: '1.0.0',
    }));
    const underwrite = { underwriteFromPortfolio } as unknown as UnderwriteService;

    const worker = new JobsWorker(jobs, underwrite);
    const payload: BulkJobPayload = {
      jobStateId: jobId,
      accountId: OWNER.accountId,
      env: OWNER.env,
      payload: { request: { subject_ref: 'subj-1', positions: [] }, __principal: { apiKeyId: 'k1', outputTier: 'base', rateTier: 'base' } },
    };
    await worker.handle(payload);

    // SHARED tail invoked exactly once (one compute path for sync + bulk).
    expect(underwriteFromPortfolio).toHaveBeenCalledTimes(1);
    const done = await jobs.getJob({ id: jobId, ...OWNER });
    expect(done!.status).toBe('done');
    expect(done!.reportId).toBe('report-from-worker');
  });

  it('a worker error marks the job failed (safe-error discipline, no internals)', async () => {
    const { prisma } = makeFakePrisma();
    const jobs = new JobsService(prisma, makeMockBoss());
    const { jobId } = await jobs.enqueue({ ...OWNER, payload: {} });

    const underwrite = {
      underwriteFromPortfolio: jest.fn(async () => {
        throw new Error('internal compute detail');
      }),
    } as unknown as UnderwriteService;

    const worker = new JobsWorker(jobs, underwrite);
    await worker.handle({
      jobStateId: jobId,
      accountId: OWNER.accountId,
      env: OWNER.env,
      payload: {},
    });

    const failed = await jobs.getJob({ id: jobId, ...OWNER });
    expect(failed!.status).toBe('failed');
    // The internal cause is NOT surfaced on the job record.
    expect(JSON.stringify(failed)).not.toContain('internal compute detail');
  });
});
