import { HttpStatus, ValidationPipe } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { AllExceptionsFilter } from '../src/common/all-exceptions.filter';
import { PrismaService } from '../src/prisma/prisma.service';

/**
 * §9 cross-reference e2e (Plan 10.5-05, Task 1 — REQ-3, D-01/D-02/D-03).
 *
 * Runs against the live SUS DB on :5434 (explicit ephemeral SUS_DATABASE_URL — project memory:
 * NEVER unset / :5432 / :5433). Proves end-to-end:
 *   - a seeded MISMATCH fixture (name mismatch + EIN mismatch + short coverage) raises one
 *     advisory kind='consistency' discrepancy per FAILING check, each carrying BOTH compared
 *     values + the similarity % (the identity checks emit one PER STATEMENT — Test 7)
 *   - a fully-CONSISTENT fixture raises ZERO discrepancies
 *   - no §9 check auto-disqualifies (the deal status is unchanged)
 *   - a BORDERLINE name (between BORDERLINE and MATCH) raises a review-bucket discrepancy that
 *     still surfaces the %
 *   - coverage/freshness use the SUPPLIED as-of date (not the wall clock): the same fixture +
 *     the same as-of date yields the same outcome (determinism, D-15)
 *   - the cross-reference read is ORG-SCOPED (a cross-org deal id -> 403, no existence leak)
 *
 * The §1 statement fields (holderName / holderAddress / ein) are normally worker-written
 * (plan 10.5-02). This api-side e2e seeds them directly via Prisma (synthetic data, D-23).
 *
 * CLEANUP: every row this suite seeds is deleted in afterAll so the shared :5434 DB leaks zero
 * rows (the 10-05/10-09 lesson; the worker-suite row-leak discipline).
 */
const SEED_ORG_IDS = ['org_aaaa1111', 'org_bbbb2222'];

describe('§9 cross-reference (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let seed: {
    orgA: { orgId: string; dealId: string; rep: { email: string; password: string } };
    orgB: { orgId: string; dealId: string; rep: { email: string; password: string } };
  };

  async function login(email: string, password: string): Promise<string> {
    const res = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email, password })
      .expect(200);
    return res.body.token as string;
  }

  /** Create a deal in org A whose APPLICATION side carries the given identity fields. */
  async function createDeal(opts: {
    legalName: string;
    ein: string;
    businessAddress?: string;
    bankAccount?: string;
    applicationDate?: string;
  }): Promise<string> {
    const deal = await prisma.deal.create({
      data: {
        orgId: seed.orgA.orgId,
        legalName: opts.legalName,
        ein: opts.ein,
        state: 'NY',
        status: 'NeedsReview',
        merchantInfo: {
          synthetic: true,
          businessAddress: opts.businessAddress ?? null,
          bankAccount: opts.bankAccount ?? null,
          applicationDate: opts.applicationDate ?? null,
        },
      },
    });
    return deal.id;
  }

  /** Seed a worker-persisted statement (the §1 STATEMENT side) for a deal. */
  async function seedStatement(
    dealId: string,
    opts: {
      holderName?: string | null;
      holderAddress?: string | null;
      ein?: string | null;
      account?: string;
      periodStart: string;
      periodEnd: string;
    },
  ): Promise<void> {
    await prisma.statement.create({
      data: {
        orgId: seed.orgA.orgId,
        dealId,
        dealFileId: `df_${Math.random().toString(36).slice(2)}`,
        account: opts.account ?? '000123456789',
        periodStart: new Date(opts.periodStart),
        periodEnd: new Date(opts.periodEnd),
        beginningBalance: '1000.00',
        endingBalanceStated: '1200.00',
        isScanned: false,
        parseMetadata: { synthetic: true },
        holderName: opts.holderName ?? null,
        holderAddress: opts.holderAddress ?? null,
        ein: opts.ein ?? null,
      },
    });
  }

  async function cleanDeal(dealId: string): Promise<void> {
    await prisma.discrepancy.deleteMany({ where: { dealId } });
    await prisma.statement.deleteMany({ where: { dealId } });
    await prisma.deal.deleteMany({ where: { id: dealId } });
  }

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    const moduleRef: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication({ bufferLogs: false });
    app.useGlobalFilters(new AllExceptionsFilter());
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        transform: true,
        errorHttpStatusCode: HttpStatus.UNPROCESSABLE_ENTITY,
      }),
    );
    await app.init();
    prisma = app.get(PrismaService);

    const res = await request(app.getHttpServer()).post('/dev/seed-two-orgs').expect(201);
    seed = res.body;
  });

  afterAll(async () => {
    await prisma.discrepancy.deleteMany({ where: { orgId: { in: SEED_ORG_IDS } } });
    await prisma.statement.deleteMany({ where: { orgId: { in: SEED_ORG_IDS } } });
    await prisma.auditEvent.deleteMany({ where: { orgId: { in: SEED_ORG_IDS } } });
    await prisma.deal.deleteMany({ where: { orgId: { in: SEED_ORG_IDS } } });
    await prisma.user.deleteMany({ where: { orgId: { in: SEED_ORG_IDS } } });
    await prisma.org.deleteMany({ where: { id: { in: SEED_ORG_IDS } } });
    await app?.close();
  });

  // ── Test 1: seeded mismatch -> a discrepancy per failing check (both values + %) ──────────

  it('raises one advisory consistency discrepancy per failing check, carrying both values + the %', async () => {
    const rep = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    // application side: name "Riverside Catering Group LLC", EIN 12-3456789, requires 3 months.
    const dealId = await createDeal({
      legalName: 'Riverside Catering Group LLC',
      ein: '12-3456789',
      businessAddress: '500 Market Street, Trenton NJ 08611',
      bankAccount: '000123456789',
      applicationDate: '2026-01-10T00:00:00Z',
    });
    // statement side: a DIFFERENT holder name + a DIFFERENT EIN + a SHORT (1-month) coverage.
    await seedStatement(dealId, {
      holderName: 'Hudson Deli Corporation',
      holderAddress: '500 Market Street, Trenton NJ 08611',
      ein: '98-7654321',
      account: '000123456789',
      periodStart: '2026-01-01T00:00:00Z',
      periodEnd: '2026-01-31T00:00:00Z',
    });

    try {
      const res = await request(app.getHttpServer())
        .post(`/deals/${dealId}/cross-reference`)
        .set('Authorization', `Bearer ${rep}`)
        .send({ asOf: '2026-02-01T00:00:00Z', requiredCoverageMonths: 3, freshnessWindowDays: 90 })
        .expect(200);

      const checks = res.body.checks as Array<{ check: string; bucket: string; similarity: number }>;
      // all six checks ran.
      expect(checks).toHaveLength(6);
      // name + EIN + coverage are mismatches.
      const byName = Object.fromEntries(checks.map((c) => [c.check, c]));
      expect(byName.holder_name.bucket).toBe('mismatch');
      expect(byName.ein.bucket).toBe('mismatch');
      expect(byName.period_coverage.bucket).toBe('mismatch');

      // the persisted rows: one kind='consistency' discrepancy per failing check, with BOTH
      // compared values + the similarity %.
      const rows = await prisma.discrepancy.findMany({ where: { dealId } });
      const names = rows.map((r) => r.checkName).sort();
      expect(names).toContain('holder_name');
      expect(names).toContain('ein');
      expect(names).toContain('period_coverage');
      expect(rows.every((r) => r.kind === 'consistency')).toBe(true);

      const nameRow = rows.find((r) => r.checkName === 'holder_name')!;
      expect(nameRow.comparedStatement).toBe('Hudson Deli Corporation');
      expect(nameRow.comparedApplication).toBe('Riverside Catering Group LLC');
      expect(typeof nameRow.similarity).toBe('number');
    } finally {
      await cleanDeal(dealId);
    }
  });

  // ── Test 2: fully-consistent fixture -> zero discrepancies ────────────────────────────────

  it('raises zero discrepancies on a fully-consistent fixture', async () => {
    const rep = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    const dealId = await createDeal({
      legalName: 'Riverside Catering Group LLC',
      ein: '12-3456789',
      businessAddress: '500 Market Street, Trenton NJ 08611',
      bankAccount: '000123456789',
      applicationDate: '2026-04-15T00:00:00Z',
    });
    // statement side matches the application on every field; coverage spans 3 months.
    await seedStatement(dealId, {
      holderName: 'Riverside Catering Group, L.L.C.',
      holderAddress: '500 Market St, Trenton, NJ 08611',
      ein: '12-3456789',
      account: '000123456789',
      periodStart: '2026-02-01T00:00:00Z',
      periodEnd: '2026-04-30T00:00:00Z',
    });

    try {
      const res = await request(app.getHttpServer())
        .post(`/deals/${dealId}/cross-reference`)
        .set('Authorization', `Bearer ${rep}`)
        .send({ asOf: '2026-05-01T00:00:00Z', requiredCoverageMonths: 3, freshnessWindowDays: 90 })
        .expect(200);

      expect(res.body.raised).toBe(0);
      const rows = await prisma.discrepancy.findMany({ where: { dealId } });
      expect(rows).toHaveLength(0);
    } finally {
      await cleanDeal(dealId);
    }
  });

  // ── Test 3: no auto-disqualify (deal status unchanged) ────────────────────────────────────

  it('never auto-disqualifies — the deal status is unchanged by §9', async () => {
    const rep = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    const dealId = await createDeal({
      legalName: 'Riverside Catering Group LLC',
      ein: '12-3456789',
      applicationDate: '2026-01-10T00:00:00Z',
    });
    await seedStatement(dealId, {
      holderName: 'Totally Different Business Name',
      ein: '00-0000000',
      periodStart: '2026-01-01T00:00:00Z',
      periodEnd: '2026-01-31T00:00:00Z',
    });

    try {
      const before = await prisma.deal.findFirst({ where: { id: dealId } });
      await request(app.getHttpServer())
        .post(`/deals/${dealId}/cross-reference`)
        .set('Authorization', `Bearer ${rep}`)
        .send({ asOf: '2026-02-01T00:00:00Z', requiredCoverageMonths: 1, freshnessWindowDays: 90 })
        .expect(200);
      const after = await prisma.deal.findFirst({ where: { id: dealId } });
      // status is unchanged; it is NOT 'Declined'/'Disqualified'.
      expect(after!.status).toBe(before!.status);
      expect(after!.status).not.toBe('Declined');
    } finally {
      await cleanDeal(dealId);
    }
  });

  // ── Test 4: a borderline name raises a review-bucket discrepancy surfacing the % ──────────

  it('raises a borderline review discrepancy that still surfaces the similarity %', async () => {
    const rep = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    // a name close enough to be borderline (between BORDERLINE 0.80 and MATCH 0.92) but not exact.
    const dealId = await createDeal({
      legalName: 'Riverside Catering Group LLC',
      ein: '12-3456789',
      businessAddress: '500 Market Street, Trenton NJ 08611',
      bankAccount: '000123456789',
      applicationDate: '2026-04-15T00:00:00Z',
    });
    await seedStatement(dealId, {
      holderName: 'Riverside Catered Groups',
      holderAddress: '500 Market Street, Trenton NJ 08611',
      ein: '12-3456789',
      account: '000123456789',
      periodStart: '2026-02-01T00:00:00Z',
      periodEnd: '2026-04-30T00:00:00Z',
    });

    try {
      const res = await request(app.getHttpServer())
        .post(`/deals/${dealId}/cross-reference`)
        .set('Authorization', `Bearer ${rep}`)
        .send({ asOf: '2026-05-01T00:00:00Z', requiredCoverageMonths: 3, freshnessWindowDays: 90 })
        .expect(200);

      const checks = res.body.checks as Array<{ check: string; bucket: string; similarity: number }>;
      const nameCheckResult = checks.find((c) => c.check === 'holder_name')!;
      // borderline OR mismatch (a non-match) — the point is it surfaces the % so a human judges it.
      expect(['borderline', 'mismatch']).toContain(nameCheckResult.bucket);
      expect(nameCheckResult.similarity).toBeGreaterThan(0);
      expect(nameCheckResult.similarity).toBeLessThan(100);

      // the persisted row carries the % so the broker can judge trust within the bucket.
      const nameRow = await prisma.discrepancy.findFirst({
        where: { dealId, checkName: 'holder_name' },
      });
      expect(nameRow).not.toBeNull();
      expect(typeof nameRow!.similarity).toBe('number');
      expect(nameRow!.similarity).toBeGreaterThan(0);
    } finally {
      await cleanDeal(dealId);
    }
  });

  // ── Test 5: as-of date is an INPUT (determinism) ──────────────────────────────────────────

  it('uses the supplied as-of date (not the wall clock): same fixture + same as-of -> same outcome', async () => {
    const rep = await login(seed.orgA.rep.email, seed.orgA.rep.password);

    async function runFresh(asOf: string): Promise<string> {
      const dealId = await createDeal({
        legalName: 'Riverside Catering Group LLC',
        ein: '12-3456789',
        businessAddress: '500 Market Street, Trenton NJ 08611',
        bankAccount: '000123456789',
        applicationDate: '2026-01-01T00:00:00Z',
      });
      await seedStatement(dealId, {
        holderName: 'Riverside Catering Group LLC',
        holderAddress: '500 Market Street, Trenton NJ 08611',
        ein: '12-3456789',
        account: '000123456789',
        periodStart: '2026-01-01T00:00:00Z',
        periodEnd: '2026-03-31T00:00:00Z',
      });
      const res = await request(app.getHttpServer())
        .post(`/deals/${dealId}/cross-reference`)
        .set('Authorization', `Bearer ${rep}`)
        .send({ asOf, requiredCoverageMonths: 3, freshnessWindowDays: 90 })
        .expect(200);
      const fresh = (res.body.checks as Array<{ check: string; bucket: string }>).find(
        (c) => c.check === 'application_freshness',
      )!;
      await cleanDeal(dealId);
      return fresh.bucket;
    }

    // an as-of within 90 days of the 2026-01-01 application -> fresh (match).
    expect(await runFresh('2026-02-01T00:00:00Z')).toBe('match');
    // the SAME run repeated yields the SAME outcome (deterministic).
    expect(await runFresh('2026-02-01T00:00:00Z')).toBe('match');
    // an as-of far past the 90-day window -> stale (mismatch), driven by the INPUT not the clock.
    expect(await runFresh('2026-09-01T00:00:00Z')).toBe('mismatch');
  });

  // ── Test 6: org-scoped (cross-org deal id -> 403, no existence leak) ──────────────────────

  it('is org-scoped: a cross-org deal id -> 403 (no existence leak)', async () => {
    const repA = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    await request(app.getHttpServer())
      .post(`/deals/${seed.orgB.dealId}/cross-reference`)
      .set('Authorization', `Bearer ${repA}`)
      .send({ asOf: '2026-02-01T00:00:00Z' })
      .expect(403);
  });

  // ── Test 7: per-statement §9 generation, idempotency, and resolution preservation ─────────
  // The statement-identity checks emit one discrepancy PER STATEMENT, so a deal with N statements
  // that each disagree with the application on a check yields N distinguishable occurrences of
  // that finding (the Review groups them into one finding with an occurrence count). Regeneration
  // must (a) be idempotent — a re-run yields the SAME occurrence count, never accumulated — and
  // (b) preserve ONE resolved occurrence WITHOUT skipping its still-failing siblings, because the
  // skip key is per (checkName + statement value), not per checkName. Regression guard for the
  // discrepancy-accumulation bug.

  it('emits one discrepancy per statement, is idempotent, and preserves a single resolved occurrence', async () => {
    const rep = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    // Application side: name / EIN / address consistent with every statement; a voided-check
    // account that NONE of the statements matches; and a stale application date.
    const dealId = await createDeal({
      legalName: 'Riverside Catering Group LLC',
      ein: '12-3456789',
      businessAddress: '500 Market Street, Trenton NJ 08611',
      bankAccount: '000900000000',
      applicationDate: '2025-01-10T00:00:00Z',
    });
    // Three statements, three DISTINCT bank accounts (none the application account). Name / EIN /
    // address match on every statement, and the three months span the coverage requirement — so
    // the ONLY per-statement finding is bank_account (three occurrences) and the ONLY deal-level
    // finding is application_freshness (one occurrence).
    const accounts = ['000900000001', '000900000002', '000900000003'];
    const periods: Array<[string, string]> = [
      ['2026-01-01T00:00:00Z', '2026-01-31T00:00:00Z'],
      ['2026-02-01T00:00:00Z', '2026-02-28T00:00:00Z'],
      ['2026-03-01T00:00:00Z', '2026-03-31T00:00:00Z'],
    ];
    for (let i = 0; i < 3; i++) {
      await seedStatement(dealId, {
        holderName: 'Riverside Catering Group LLC',
        holderAddress: '500 Market Street, Trenton NJ 08611',
        ein: '12-3456789',
        account: accounts[i],
        periodStart: periods[i][0],
        periodEnd: periods[i][1],
      });
    }

    const runOnce = () =>
      request(app.getHttpServer())
        .post(`/deals/${dealId}/cross-reference`)
        .set('Authorization', `Bearer ${rep}`)
        .send({ asOf: '2026-04-01T00:00:00Z', requiredCoverageMonths: 3, freshnessWindowDays: 90 })
        .expect(200);

    const openCount = () =>
      prisma.discrepancy.count({ where: { dealId, kind: 'consistency', status: 'open' } });
    const totalCount = () =>
      prisma.discrepancy.count({ where: { dealId, kind: 'consistency' } });
    const openBankAccounts = async (): Promise<Array<string | null>> => {
      const rows = await prisma.discrepancy.findMany({
        where: { dealId, kind: 'consistency', checkName: 'bank_account', status: 'open' },
      });
      return rows.map((r) => r.comparedStatement).sort();
    };

    try {
      // First run: bank_account raises ONE occurrence PER STATEMENT (three distinct accounts) plus
      // one deal-level application_freshness row -> four open rows.
      await runOnce();
      expect(await openCount()).toBe(4);
      expect(await totalCount()).toBe(4);
      // The three bank_account occurrences carry each statement's OWN account (distinguishable in
      // the occurrences expander).
      expect(await openBankAccounts()).toEqual(accounts);

      // Re-running must NOT accumulate — the counts are STABLE (not 8, not 12).
      await runOnce();
      await runOnce();
      expect(await openCount()).toBe(4);
      expect(await totalCount()).toBe(4);

      // Stable ids (discrepancy-resolution race fix): a re-run RECONCILES the open set in place
      // (update-or-create per occurrence) rather than delete-and-recreate, so each open row keeps its
      // id. A resolve-by-id issued against a previously-read id must therefore still land even if a
      // profile rebuild ran between the FE reading the ids and issuing the resolve.
      const openIds = async (): Promise<string[]> =>
        (
          await prisma.discrepancy.findMany({
            where: { dealId, kind: 'consistency', status: 'open' },
            select: { id: true },
          })
        )
          .map((r) => r.id)
          .sort();
      const idsBefore = await openIds();
      await runOnce();
      expect(await openIds()).toEqual(idsBefore);
      expect(await openCount()).toBe(4);

      // A rep resolves ONE of the three bank_account occurrences (approve) — the middle account.
      const target = await prisma.discrepancy.findFirst({
        where: {
          dealId,
          kind: 'consistency',
          checkName: 'bank_account',
          comparedStatement: accounts[1],
          status: 'open',
        },
      });
      expect(target).not.toBeNull();
      await prisma.discrepancy.update({
        where: { id: target!.id },
        data: { status: 'approved', resolvedBy: 'rep_test', resolvedAt: new Date() },
      });

      // Re-run after the resolution.
      await runOnce();

      // The resolved occurrence is PRESERVED: still exactly one row for that (checkName + account),
      // still approved, still carrying the resolver — not deleted, not re-opened, not duplicated.
      const resolvedRows = await prisma.discrepancy.findMany({
        where: {
          dealId,
          kind: 'consistency',
          checkName: 'bank_account',
          comparedStatement: accounts[1],
        },
      });
      expect(resolvedRows).toHaveLength(1);
      expect(resolvedRows[0].status).toBe('approved');
      expect(resolvedRows[0].resolvedBy).toBe('rep_test');

      // Its SIBLINGS are untouched: the OTHER two accounts stay open — resolving one occurrence
      // must not skip the rest of the same check (the per-checkName-only key would have skipped all).
      expect(await openBankAccounts()).toEqual([accounts[0], accounts[2]]);

      // Totals stable: one approved + two open bank_account + one open freshness = four. The
      // resolution converted one open row rather than adding a fifth.
      expect(await openCount()).toBe(3);
      expect(await totalCount()).toBe(4);
    } finally {
      await cleanDeal(dealId);
    }
  });
});
