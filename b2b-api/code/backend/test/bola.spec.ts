// Wave-0 RED anchor (Req 10, T-09-15/30/32) turned GREEN by Plan 05 (repository
// BOLA). The live-schema e2e (DB-backed) lands in Plan 08; this anchor proves
// the WHERE-clause scoping + cross-tenant 403 against the repository directly.
import { ForbiddenException } from '@nestjs/common';
import { ReportsRepository } from '../src/reports/reports.repository';
import { ReportsController } from '../src/reports/reports.controller';
import { tenantA, tenantB, bolaReports } from './fixtures/roster';

// Prisma double honoring the WHERE clause across the two BOLA fixture reports.
function makePrisma() {
  const rows = [
    { id: bolaReports.reportA.reportId, accountId: bolaReports.reportA.accountId, env: bolaReports.reportA.env, subjectRef: 'subjA' },
    { id: bolaReports.reportB.reportId, accountId: bolaReports.reportB.accountId, env: bolaReports.reportB.env, subjectRef: 'subjB' },
  ];
  return {
    report: {
      findFirst: jest.fn((a: { where: Record<string, unknown> }) =>
        Promise.resolve(
          rows.find((r) => r.id === a.where.id && r.accountId === a.where.accountId && r.env === a.where.env) ?? null,
        ),
      ),
    },
  };
}

function principal(accountId: string, env: 'sandbox' | 'live') {
  return { account: { id: accountId, env }, apiKeyId: 'k', outputTier: 'full', rateTier: 'full', ip: '203.0.113.1' };
}

describe('BOLA cross-tenant isolation [Plan 05/08]', () => {
  it('findOwned WHERE-clause scopes reports to account + env', async () => {
    const prisma = makePrisma();
    const repo = new ReportsRepository(prisma as never);

    await repo.findOwned({ id: bolaReports.reportA.reportId, accountId: tenantA.accountId, env: 'sandbox' });

    const where = prisma.report.findFirst.mock.calls[0][0].where;
    expect(where).toMatchObject({ accountId: tenantA.accountId, env: 'sandbox' });
  });

  it('tenant-A key requesting tenant-B report → 403 (opaque, non-enumerable ids)', async () => {
    const repo = new ReportsRepository(makePrisma() as never);
    const audit = { record: jest.fn(() => Promise.resolve()) };
    const metering = { increment: jest.fn(() => ({ simulatedCostUsd: 0, breakdown: {} })) };
    const ctrl = new ReportsController(repo, audit as never, metering as never);

    await expect(
      ctrl.getReport(bolaReports.reportB.reportId, principal(tenantA.accountId, 'sandbox') as never),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
});
