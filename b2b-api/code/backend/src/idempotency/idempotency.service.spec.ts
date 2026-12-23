// idempotency.service.spec.ts — Stripe-style sync-path idempotency (Plan 10 Task 2;
// Req 2 / D-20, T-09-39).
//
// Service test: an in-memory idempotencyKey delegate + a BOLA-honoring reports fake.
//   - no key stored → lookup → null (→ recompute, the default).
//   - same key within TTL → lookup → the PRIOR report (per-account scoped).
//   - expired key → lookup → null (→ recompute) + the row is purged.
//   - the SAME key under a DIFFERENT account does NOT collide (T-09-39).
// Interceptor test: a HIT short-circuits (next.handle is NEVER called → no
// recompute); a MISS calls the handler then stores the mapping.

import { firstValueFrom, of } from 'rxjs';
import { IdempotencyService } from './idempotency.service';
import { IdempotencyInterceptor } from './idempotency.interceptor';
import type { PrismaService } from '../prisma/prisma.service';
import type { ReportsRepository } from '../reports/reports.repository';
import type { CallHandler, ExecutionContext } from '@nestjs/common';

interface KeyRow {
  id: string;
  accountId: string;
  idempotencyKey: string;
  reportId: string;
  expiresAt: Date;
}

interface ReportRow {
  id: string;
  accountId: string;
  env: string;
  subjectRef: string;
  schemaVersion: string;
  decisionStatus: string;
  aprTier: string;
  aprBps: number | null;
  creditLimit: number;
  ltv: number | null;
  reasonCodes: string[];
  inputsSummary: unknown;
  computedAt: Date;
}

function makeReport(id: string, accountId: string, env: string): ReportRow {
  return {
    id,
    accountId,
    env,
    subjectRef: 'subj-1',
    schemaVersion: '1.0.0',
    decisionStatus: 'approved',
    aprTier: 'unconnected_30pct',
    aprBps: 3000,
    creditLimit: 50000,
    ltv: 0.5,
    reasonCodes: [],
    inputsSummary: { positionCount: 1, totalValue: 100 },
    computedAt: new Date(),
  };
}

function build() {
  const keys: KeyRow[] = [];
  const reports: ReportRow[] = [];
  let seq = 0;

  const idempotencyKey = {
    findUnique: jest.fn(async ({ where }: { where: { accountId_idempotencyKey: { accountId: string; idempotencyKey: string } } }) => {
      const w = where.accountId_idempotencyKey;
      return keys.find((k) => k.accountId === w.accountId && k.idempotencyKey === w.idempotencyKey) ?? null;
    }),
    create: jest.fn(async ({ data }: { data: Omit<KeyRow, 'id'> }) => {
      // Enforce the (account_id, idempotency_key) unique constraint.
      if (keys.some((k) => k.accountId === data.accountId && k.idempotencyKey === data.idempotencyKey)) {
        throw new Error('unique violation');
      }
      const row: KeyRow = { id: `key-${++seq}`, ...data };
      keys.push(row);
      return { ...row };
    }),
    delete: jest.fn(async ({ where }: { where: { id: string } }) => {
      const i = keys.findIndex((k) => k.id === where.id);
      if (i >= 0) keys.splice(i, 1);
      return {};
    }),
  };

  const prisma = { idempotencyKey } as unknown as PrismaService;

  // BOLA-honoring reports fake: findOwned matches id + accountId + env.
  const findOwned = jest.fn(async (scope: { id: string; accountId: string; env: string }) => {
    return (
      reports.find((r) => r.id === scope.id && r.accountId === scope.accountId && r.env === scope.env) ?? null
    );
  });
  const reportsRepo = { findOwned } as unknown as ReportsRepository;

  const service = new IdempotencyService(prisma, reportsRepo);
  return { service, keys, reports, findOwned };
}

const ACCT_A = { accountId: 'acct-A', env: 'sandbox' as const };
const ACCT_B = { accountId: 'acct-B', env: 'sandbox' as const };

describe('IdempotencyService (D-20)', () => {
  it('no stored key → lookup returns null (recompute, the default)', async () => {
    const { service } = build();
    const hit = await service.lookup({ ...ACCT_A, key: 'never-seen' });
    expect(hit).toBeNull();
  });

  it('same key within TTL → returns the PRIOR report (no recompute)', async () => {
    const { service, reports } = build();
    reports.push(makeReport('report-1', ACCT_A.accountId, ACCT_A.env));
    await service.store({ ...ACCT_A, key: 'idem-1' }, 'report-1');

    const hit = await service.lookup({ ...ACCT_A, key: 'idem-1' });
    expect(hit).not.toBeNull();
    expect((hit as { id: string }).id).toBe('report-1');
  });

  it('expired key → lookup returns null (recompute) and purges the row', async () => {
    const { service, keys, reports } = build();
    reports.push(makeReport('report-2', ACCT_A.accountId, ACCT_A.env));
    await service.store({ ...ACCT_A, key: 'idem-2' }, 'report-2');
    // Force expiry into the past.
    keys.find((k) => k.idempotencyKey === 'idem-2')!.expiresAt = new Date(Date.now() - 1000);

    const hit = await service.lookup({ ...ACCT_A, key: 'idem-2' });
    expect(hit).toBeNull();
    expect(keys.find((k) => k.idempotencyKey === 'idem-2')).toBeUndefined();
  });

  it('the SAME key under a DIFFERENT account does NOT collide (T-09-39)', async () => {
    const { service, reports } = build();
    reports.push(makeReport('report-A', ACCT_A.accountId, ACCT_A.env));
    reports.push(makeReport('report-B', ACCT_B.accountId, ACCT_B.env));
    await service.store({ ...ACCT_A, key: 'shared-key' }, 'report-A');
    await service.store({ ...ACCT_B, key: 'shared-key' }, 'report-B');

    const a = await service.lookup({ ...ACCT_A, key: 'shared-key' });
    const b = await service.lookup({ ...ACCT_B, key: 'shared-key' });
    expect((a as { id: string }).id).toBe('report-A');
    expect((b as { id: string }).id).toBe('report-B');
  });
});

describe('IdempotencyInterceptor (no controller edit)', () => {
  function ctx(opts: {
    method: string;
    path: string;
    key?: string;
    accountId?: string;
    env?: string;
    tier?: string;
  }): ExecutionContext {
    const req = {
      method: opts.method,
      path: opts.path,
      headers: opts.key ? { 'idempotency-key': opts.key } : {},
      account: opts.accountId ? { id: opts.accountId, env: opts.env } : undefined,
      outputTier: opts.tier,
      apiKeyId: 'k1',
      rateTier: opts.tier,
    };
    return {
      switchToHttp: () => ({ getRequest: () => req }),
    } as unknown as ExecutionContext;
  }

  it('HIT within TTL → short-circuits: next.handle is NEVER called (no recompute)', async () => {
    const { service, reports } = build();
    reports.push(makeReport('report-x', ACCT_A.accountId, ACCT_A.env));
    await service.store({ ...ACCT_A, key: 'idem-x' }, 'report-x');

    const interceptor = new IdempotencyInterceptor(service);
    const handle = jest.fn(() => of({ report_id: 'should-not-happen' }));
    const next: CallHandler = { handle };

    const result = await firstValueFrom(
      interceptor.intercept(
        ctx({ method: 'POST', path: '/v1/underwrite', key: 'idem-x', accountId: ACCT_A.accountId, env: ACCT_A.env, tier: 'full' }),
        next,
      ),
    );

    expect(handle).not.toHaveBeenCalled(); // SHORT-CIRCUIT — no recompute.
    expect((result as { report_id: string }).report_id).toBe('report-x');
  });

  it('MISS → calls the handler and stores the mapping', async () => {
    const { service, reports, keys } = build();
    reports.push(makeReport('report-new', ACCT_A.accountId, ACCT_A.env));

    const interceptor = new IdempotencyInterceptor(service);
    const handle = jest.fn(() => of({ report_id: 'report-new' }));
    const next: CallHandler = { handle };

    const result = await firstValueFrom(
      interceptor.intercept(
        ctx({ method: 'POST', path: '/v1/underwrite', key: 'idem-new', accountId: ACCT_A.accountId, env: ACCT_A.env, tier: 'full' }),
        next,
      ),
    );

    expect(handle).toHaveBeenCalledTimes(1); // recompute happened.
    expect((result as { report_id: string }).report_id).toBe('report-new');
    // Allow the fire-and-forget store() microtask to settle.
    await new Promise((r) => setTimeout(r, 0));
    expect(keys.find((k) => k.idempotencyKey === 'idem-new')?.reportId).toBe('report-new');
  });

  it('NO Idempotency-Key header → pass-through (recompute, the default)', async () => {
    const { service } = build();
    const interceptor = new IdempotencyInterceptor(service);
    const handle = jest.fn(() => of({ report_id: 'fresh' }));
    const next: CallHandler = { handle };

    await firstValueFrom(
      interceptor.intercept(
        ctx({ method: 'POST', path: '/v1/underwrite', accountId: ACCT_A.accountId, env: ACCT_A.env, tier: 'full' }),
        next,
      ),
    );
    expect(handle).toHaveBeenCalledTimes(1);
  });

  it('does NOT govern the bulk lane (POST /v1/underwrite/bulk passes through)', async () => {
    const { service } = build();
    const interceptor = new IdempotencyInterceptor(service);
    const handle = jest.fn(() => of({ jobId: 'job-1' }));
    const next: CallHandler = { handle };

    await firstValueFrom(
      interceptor.intercept(
        ctx({ method: 'POST', path: '/v1/underwrite/bulk', key: 'idem-bulk', accountId: ACCT_A.accountId, env: ACCT_A.env, tier: 'full' }),
        next,
      ),
    );
    expect(handle).toHaveBeenCalledTimes(1); // bulk uses its own queue-level singletonKey.
  });
});
