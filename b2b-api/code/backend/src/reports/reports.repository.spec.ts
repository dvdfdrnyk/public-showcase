import { ForbiddenException } from '@nestjs/common';
import { ReportsController } from './reports.controller';
import { ReportsRepository } from './reports.repository';
import type { FullReport } from '../underwrite/report.types';

// Tenant constants inlined (aligned with test/fixtures/roster.ts) rather than
// imported, to keep this src-rooted spec from dragging test/ into the tsc
// rootDir program (TS6059) — same discipline as the Plan-03 specs.
const tenantA = { accountId: '11111111-1111-4111-8111-111111111111', label: 'Acme Lending (full)' };
const tenantB = { accountId: '22222222-2222-4222-8222-222222222222', label: 'Beacon Credit (base, at-cap)' };

// ---------------------------------------------------------------------------
// Prisma double: report.findFirst HONORS the WHERE clause (ownership query).
// Two seeded reports — one owned by tenant A (sandbox), one by tenant B (live).
// The double returns a row ONLY when the where object's id+accountId+env all
// match a seeded report — proving findOwned scopes IN the query, not after.
// ---------------------------------------------------------------------------
const seeded = [
  { id: 'report-A', accountId: tenantA.accountId, env: 'sandbox', subjectRef: 'subjA' },
  { id: 'report-B', accountId: tenantB.accountId, env: 'live', subjectRef: 'subjB' },
];

function makePrismaDouble() {
  const findFirst = jest.fn((arg: { where: Record<string, unknown> }) => {
    const w = arg.where;
    const hit = seeded.find(
      (r) => r.id === w.id && r.accountId === w.accountId && r.env === w.env,
    );
    return Promise.resolve(hit ?? null);
  });
  return { report: { findFirst, create: jest.fn(), findMany: jest.fn() } };
}

// A FullReport stand-in for serialize() (the controller serializes the row).
function asFullReport(row: { id: string; subjectRef: string; env: string }): FullReport {
  return {
    report_id: row.id,
    subject_ref: row.subjectRef,
    env: row.env as 'sandbox' | 'live',
    schema_version: 'v1',
    credit_limit: 1000,
    decision_status: 'approved',
    apr_tier: 'A',
    portfolio_value: 50000,
    ltv: 0.5,
    apr_bps: 1200,
    computedAt: '2026-06-03T00:00:00Z',
    reason_codes: [],
    inputs: {},
    var: null,
    concentration: null,
  };
}

describe('ReportsRepository.findOwned — BOLA WHERE-clause ownership [Plan 05]', () => {
  it('issues ONE query with id + accountId + env IN the where object', async () => {
    const prisma = makePrismaDouble();
    const repo = new ReportsRepository(prisma as never);

    await repo.findOwned({ id: 'report-A', accountId: tenantA.accountId, env: 'sandbox' });

    expect(prisma.report.findFirst).toHaveBeenCalledTimes(1);
    const where = prisma.report.findFirst.mock.calls[0][0].where;
    // Ownership is PART of the WHERE clause — not a post-hoc compare.
    expect(where).toMatchObject({
      id: 'report-A',
      accountId: tenantA.accountId,
      env: 'sandbox',
    });
  });

  it('returns the report for the owning tenant+env', async () => {
    const repo = new ReportsRepository(makePrismaDouble() as never);
    const r = await repo.findOwned({ id: 'report-A', accountId: tenantA.accountId, env: 'sandbox' });
    expect(r).not.toBeNull();
    expect((r as { id: string }).id).toBe('report-A');
  });

  it('returns null for another tenant’s report (cross-tenant)', async () => {
    const repo = new ReportsRepository(makePrismaDouble() as never);
    // Tenant A asking for tenant B's report id.
    const r = await repo.findOwned({ id: 'report-B', accountId: tenantA.accountId, env: 'live' });
    expect(r).toBeNull();
  });

  it('returns null on env mismatch (sandbox principal, live report)', async () => {
    const repo = new ReportsRepository(makePrismaDouble() as never);
    // report-B is live; a sandbox principal of tenant B must not see it.
    const r = await repo.findOwned({ id: 'report-B', accountId: tenantB.accountId, env: 'sandbox' });
    expect(r).toBeNull();
  });
});

describe('ReportsController GET /v1/reports/:id — 403-for-both + audit + meter once [Plan 05]', () => {
  function build() {
    const prisma = makePrismaDouble();
    const repo = new ReportsRepository(prisma as never);
    const audit = { record: jest.fn((_e: Record<string, unknown>) => Promise.resolve()) };
    const metering = {
      increment: jest.fn((_e: Record<string, unknown>) => ({ simulatedCostUsd: 0, breakdown: {} })),
    };
    const ctrl = new ReportsController(repo, audit as never, metering as never);
    return { ctrl, audit, metering, prisma };
  }

  function reqFor(t: typeof tenantA, env: 'sandbox' | 'live') {
    return {
      account: { id: t.accountId, env },
      apiKeyId: 'key-of-' + t.label,
      outputTier: 'full' as const,
      rateTier: 'full' as const,
      ip: '203.0.113.9',
    };
  }

  it('tenant A fetching A’s own report → 200 + serialized + exactly one audit + one meter', async () => {
    const { ctrl, audit, metering } = build();

    const res = await ctrl.getReport('report-A', reqFor(tenantA, 'sandbox') as never);

    expect(res.report_id).toBe('report-A');
    expect(audit.record).toHaveBeenCalledTimes(1);
    expect(metering.increment).toHaveBeenCalledTimes(1);
    // The meter is keyed off the resolved principal (Req 11 call-site wiring).
    expect(metering.increment.mock.calls[0][0]).toMatchObject({
      apiKeyId: 'key-of-' + tenantA.label,
      accountId: tenantA.accountId,
      endpoint: 'GET /v1/reports/:id',
    });
    // The audit row carries the report's subject_ref, not PII/secret.
    expect(audit.record.mock.calls[0][0]).toMatchObject({
      apiKeyId: 'key-of-' + tenantA.label,
      endpoint: 'GET /v1/reports/:id',
      subjectRef: 'subjA',
      outcome: 'fetched',
    });
  });

  it('tenant A fetching tenant B’s report → 403 and NO meter increment', async () => {
    const { ctrl, metering } = build();

    await expect(
      ctrl.getReport('report-B', reqFor(tenantA, 'live') as never),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(metering.increment).not.toHaveBeenCalled();
  });

  it('non-existent id → 403 (no 404 existence leak), no meter', async () => {
    const { ctrl, metering } = build();

    await expect(
      ctrl.getReport('does-not-exist', reqFor(tenantA, 'sandbox') as never),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(metering.increment).not.toHaveBeenCalled();
  });

  it('sandbox principal fetching a live-env report → 403 (env isolation)', async () => {
    const { ctrl, metering } = build();
    // report-B is live; tenant B with a sandbox principal must 403.
    await expect(
      ctrl.getReport('report-B', reqFor(tenantB, 'sandbox') as never),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(metering.increment).not.toHaveBeenCalled();
  });

  // Silence the unused-helper warning while keeping asFullReport available for
  // any future serialized-shape assertion.
  void asFullReport;
});
