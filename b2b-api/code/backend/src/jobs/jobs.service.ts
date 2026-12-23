// jobs.service.ts — the async-bulk job class (Plan 10, Req 2 / D-21).
//
// D-21: the SYNC underwrite (Plan 06) is body-size-capped; the ASYNC-BULK job
// class here is SIZE-UNCAPPED but runs in its own pg-boss lane (Postgres-backed,
// no Redis). A bulk request enqueues a job and returns a job id immediately; a
// pg-boss worker computes via the SHARED UnderwriteService tail and writes the
// report; the tenant polls GET /v1/jobs/:id.
//
// pg-boss owns its OWN queue tables (created by boss.start() against the same
// DATABASE_URL). JobState (prisma) is the APP-FACING mirror the tenant-scoped poll
// resolves against — id → {accountId, env, status, reportId}. Ownership lives IN
// the WHERE clause of getJob (BOLA, Req 10 / T-09-38): a cross-tenant poll → null
// → the controller maps it to 403.
//
// D-20 (idempotency): an Idempotency-Key already used by the same account in the
// same env within 24 hours returns that job (enqueue). (The sync-path
// Idempotency-Key behavior is the interceptor in src/idempotency/.)
//
// DEFERRED upgrades (flag, don't build — revisit before closing Phase 9):
//   - Redis/BullMQ queue (this is Postgres-backed pg-boss, sufficient for v1).
//   - Webhook callback on completion (the tenant polls instead).

import {
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import { PgBoss } from 'pg-boss';
import { PrismaService } from '../prisma/prisma.service';
import { safeError } from '../common/safe-error';
import type { KeyEnv } from '../auth/api-key.decorator';

/** The pg-boss queue name for the async-bulk underwrite job class. */
export const BULK_UNDERWRITE_QUEUE = 'underwrite-bulk';

/** Injection token for a pg-boss instance (override in tests with a mock). */
export const PG_BOSS = 'PG_BOSS';

/** The pg-boss singletonKey for a tenant's Idempotency-Key: account and env first. */
export function scopedSingletonKey(accountId: string, env: KeyEnv, idempotencyKey: string): string {
  return `${accountId}:${env}:${idempotencyKey}`;
}

/** The payload carried on a queued bulk-underwrite job. */
export interface BulkJobPayload {
  jobStateId: string;
  accountId: string;
  env: KeyEnv;
  /** The bulk request body (SIZE-UNCAPPED) the worker recomputes from. */
  payload: unknown;
}

/** The enqueue request (from the controller). */
export interface EnqueueInput {
  accountId: string;
  env: KeyEnv;
  payload: unknown;
  /** Optional Idempotency-Key → pg-boss singletonKey (one job/key, D-20). */
  idempotencyKey?: string;
}

/** A tenant-scoped job lookup (BOLA — every field is part of the WHERE clause). */
export interface GetJobQuery {
  id: string;
  accountId: string;
  env: KeyEnv;
}

/**
 * Default result TTL (ms) — the stored bulk result is purged after this window
 * (T-09-40 unbounded-retention mitigation). Override via JOB_RESULT_TTL_MS.
 */
function resultTtlMs(): number {
  return Number(process.env.JOB_RESULT_TTL_MS ?? 24 * 60 * 60 * 1000); // 24h
}

/** How long a bulk Idempotency-Key returns the same job (24 hours, as on the sync routes). */
const BULK_IDEMPOTENCY_WINDOW_MS = 24 * 60 * 60 * 1000;

/**
 * Queue retention. A queued job's data is the request itself, positions
 * included, so the worker deletes each job as soon as it has handled it
 * (JobsWorker). These are the backstops for a job the worker never got to:
 * a completed job row is dropped after an hour (pg-boss keeps them 7 days by
 * default) and a job still waiting after a day is dropped too.
 */
export const BULK_QUEUE_OPTIONS = {
  deleteAfterSeconds: 60 * 60,
  retentionSeconds: 24 * 60 * 60,
} as const;

@Injectable()
export class JobsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(JobsService.name);
  private boss: PgBoss;

  constructor(
    private readonly prisma: PrismaService,
    // The pg-boss instance is injected so tests can supply a mock. When the token
    // is unbound (e.g. a bare unit test), we lazily construct one from DATABASE_URL.
    @Optional() @Inject(PG_BOSS) injectedBoss?: PgBoss,
  ) {
    this.boss =
      injectedBoss ?? new PgBoss(process.env.DATABASE_URL ?? '');
    // pg-boss REQUIRES an 'error' listener — without one, ANY emitted error
    // becomes an unhandled exception that crashes the whole process. In
    // particular, NestJS runs provider onModuleInit hooks concurrently, so the
    // JobsWorker's boss.work() can begin polling pgboss.queue before this
    // service's boss.start()+createQueue has provisioned the schema, emitting a
    // transient "relation pgboss.queue does not exist" error. Logging it here
    // (instead of letting it go unhandled) keeps boot non-fatal; the worker's
    // next poll succeeds once start()+createQueue complete. Attached in the
    // constructor — before start()/work() — so no error can race the listener.
    if (typeof this.boss.on === 'function') {
      this.boss.on('error', (err) =>
        this.logger.error('pg-boss error (non-fatal)', err as never),
      );
    }
  }

  /** Start the pg-boss instance + create its queue (idempotent) at app boot. */
  async onModuleInit(): Promise<void> {
    // In a unit test the mock boss may not implement start(); guard defensively.
    if (typeof this.boss.start === 'function') {
      await this.boss.start();
      // pg-boss 12 requires an explicit queue create before send/work.
      if (typeof this.boss.createQueue === 'function') {
        try {
          await this.boss.createQueue(BULK_UNDERWRITE_QUEUE, BULK_QUEUE_OPTIONS);
        } catch {
          // already exists — pg-boss is idempotent on re-create in practice.
        }
      }
    }
  }

  /** Stop the pg-boss instance cleanly on shutdown. */
  async onModuleDestroy(): Promise<void> {
    if (typeof this.boss.stop === 'function') {
      await this.boss.stop({ graceful: true });
    }
  }

  /** Expose the boss instance for the worker to bind boss.work() against. */
  getBoss(): PgBoss {
    return this.boss;
  }

  /**
   * Enqueue a bulk underwrite. Inserts a queued JobState mirror, then boss.send.
   * Returns the app-facing job id (the JobState id, NOT the internal pg-boss id)
   * so the tenant-scoped poll resolves by it.
   *
   * Idempotency-Key (D-20): a key this account already used in this env within
   * 24 hours returns that job instead of queuing another, so a retry never
   * computes (or meters) twice. The lookup has the account and env in its WHERE
   * clause, so one tenant's key can never match, or block, another tenant's job.
   * The pg-boss singletonKey carries the same scoped value.
   */
  async enqueue(input: EnqueueInput): Promise<{ jobId: string; status: string }> {
    if (input.idempotencyKey) {
      const prior = await this.prisma.jobState.findFirst({
        where: {
          accountId: input.accountId,
          env: input.env,
          idempotencyKey: input.idempotencyKey,
          createdAt: { gt: new Date(Date.now() - BULK_IDEMPOTENCY_WINDOW_MS) },
        },
        orderBy: { createdAt: 'desc' },
      });
      if (prior) return { jobId: prior.id, status: prior.status };
    }

    const job = await this.prisma.jobState.create({
      data: {
        accountId: input.accountId,
        env: input.env,
        idempotencyKey: input.idempotencyKey ?? null,
        status: 'queued',
      },
    });

    const payload: BulkJobPayload = {
      jobStateId: job.id,
      accountId: input.accountId,
      env: input.env,
      payload: input.payload,
    };

    await this.boss.send(BULK_UNDERWRITE_QUEUE, payload as never, {
      // Scoped to the tenant like the lookup above, never the bare header value.
      ...(input.idempotencyKey
        ? { singletonKey: scopedSingletonKey(input.accountId, input.env, input.idempotencyKey) }
        : {}),
      retryLimit: 2,
    });

    return { jobId: job.id, status: job.status };
  }

  /**
   * Drop a handled job from the queue table (JobsWorker calls this after each
   * job, done or failed): its data is the raw request, which is not kept once
   * the report exists. Best effort: BULK_QUEUE_OPTIONS is the backstop.
   */
  async discardQueuedJob(pgBossJobId: string): Promise<void> {
    if (typeof this.boss.deleteJob !== 'function') return; // unit-test mock without it
    try {
      await this.boss.deleteJob(BULK_UNDERWRITE_QUEUE, pgBossJobId);
    } catch (err) {
      this.logger.warn(`could not delete handled bulk job ${pgBossJobId}: ${(err as Error).message}`);
    }
  }

  /**
   * Tenant-scoped job lookup (BOLA, Req 10 / T-09-38). Ownership (account_id +
   * env) is IN the WHERE clause — never a fetch-then-compare. Returns the JobState
   * row (with its linked report when done) or null; the controller maps null → 403
   * so a cross-tenant or unknown id leaks no existence information.
   *
   * On read, an EXPIRED result is treated as purged: the report link is dropped
   * and the status reported as 'purged' (T-09-40 TTL purge on read).
   */
  async getJob(scope: GetJobQuery): Promise<{
    id: string;
    status: string;
    reportId: string | null;
    report: unknown | null;
  } | null> {
    const job = await this.prisma.jobState.findFirst({
      where: { id: scope.id, accountId: scope.accountId, env: scope.env },
      include: { report: true },
    });
    if (!job) return null;

    // TTL purge-on-read: a done job past its expires_at no longer returns the
    // stored result (the result is purged; the status flips to 'purged').
    if (job.status === 'done' && job.expiresAt && job.expiresAt.getTime() < Date.now()) {
      await this.prisma.jobState
        .update({ where: { id: job.id }, data: { status: 'purged', reportId: null } })
        .catch(() => undefined);
      return { id: job.id, status: 'purged', reportId: null, report: null };
    }

    return {
      id: job.id,
      status: job.status,
      reportId: job.reportId,
      report: job.report ?? null,
    };
  }

  /**
   * Worker callback: mark a job done with its computed report + a TTL window.
   * Called by JobsWorker after the SHARED underwrite tail writes the report.
   */
  async markDone(jobStateId: string, reportId: string): Promise<void> {
    const now = new Date();
    await this.prisma.jobState.update({
      where: { id: jobStateId },
      data: {
        status: 'done',
        reportId,
        completedAt: now,
        expiresAt: new Date(now.getTime() + resultTtlMs()),
      },
    });
  }

  /**
   * Worker callback: mark a job failed. Stores NO internals (T-09-41 safe-error
   * discipline) — only the failed status; the cause is logged server-side.
   */
  async markFailed(jobStateId: string, cause: unknown): Promise<void> {
    // Only the error's type, message and stack: never the raw object (safeError).
    this.logger.error({ jobStateId, err: safeError(cause) }, 'bulk job failed');
    await this.prisma.jobState
      .update({ where: { id: jobStateId }, data: { status: 'failed', completedAt: new Date() } })
      .catch(() => undefined);
  }
}
