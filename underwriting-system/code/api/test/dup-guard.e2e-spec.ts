import { HttpStatus, ValidationPipe } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { AllExceptionsFilter } from '../src/common/all-exceptions.filter';
import { PrismaService } from '../src/prisma/prisma.service';

/**
 * Matching + duplicate-submission-guard e2e (Plan 10-11, Task 3 — req 10;
 * T-10-49/50/51/52).
 *
 * Runs against the live SUS DB on :5434 (explicit ephemeral SUS_DATABASE_URL —
 * project memory: NEVER unset / :5432 / :5433). Proves end-to-end:
 *   - POST /deals/:id/match returns the FE MatchesView ({ dealId, qualified[],
 *     disqualified[] }) with >=1 QUALIFIED (fitScore + readable perCriterion) and
 *     >=1 DISQUALIFIED (plain-English reason) for the fixture deal (FE-live-integration:
 *     the POST returns the SAME shape as GET so runMatch()/getMatches() agree)
 *   - re-running identical inputs yields IDENTICAL scores (req 10 determinism)
 *   - every match run PERSISTS a MatchRun + a MatchResult per lender pinning the
 *     criteriaVersionId used (req 10 dispute reproducibility; T-10-49)
 *   - a lender that received this merchant's file WITHIN the resubmission window
 *     shows LOCKED with an unlockDate (T-10-51); outside the window it is NOT locked
 *   - matching + dup-guard are org-scoped: cross-tenant deal id -> 403 (T-10-52)
 *   - AUTO-SURFACE (C2): GET /deals/:id/matches lazily materializes a first run for a
 *     parse-ready deal (scrub present, no in-flight parse job) with no prior run, and
 *     persists NOTHING for a deal that is not yet parse-ready (no premature empty run)
 *
 * CLEANUP: every row this suite seeds (scrub metrics, detected positions, lenders,
 * criteria, send records, match runs/results) for the two seed orgs is deleted in
 * afterAll so the shared :5434 DB leaks ZERO rows (the 10-05/10-09/10-10 lesson).
 */
const SEED_ORG_IDS = ['org_aaaa1111', 'org_bbbb2222'];

// A merchant that clears a roomy lender's box (qualifies) but fails a strict one.
const SCRUB = {
  monthlyRevenue: 120_000,
  averageDailyBalance: 38_400,
  negativeDays: 2,
  nsfCount: 1,
};

// A roomy lender the fixture deal QUALIFIES for.
const roomyCriteria = {
  minMonthlyRevenue: 50_000,
  minTimeInBusinessMonths: 6,
  ficoFloor: 0,
  restrictedIndustries: [],
  restrictedStates: [],
  maxExistingPositions: 3,
  positionAppetite: 1,
  maxNegativeDays: 10,
  nsfTolerance: 5,
  advanceSizeMin: 10_000,
  advanceSizeMax: 500_000,
  minAverageDailyBalance: 10_000,
  advanceMultiple: 1.0,
};

// A strict lender the fixture deal is DISQUALIFIED for (revenue floor above the merchant).
const strictCriteria = {
  ...roomyCriteria,
  minMonthlyRevenue: 200_000, // merchant has 120k -> knocked out
};

describe('matching + dup-guard (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let seed: {
    orgA: { orgId: string; dealId: string; rep: { email: string; password: string }; admin: { email: string; password: string } };
    orgB: { orgId: string; dealId: string; rep: { email: string; password: string }; admin: { email: string; password: string } };
  };

  async function login(email: string, password: string): Promise<string> {
    const res = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email, password })
      .expect(200);
    return res.body.token as string;
  }

  async function createLender(
    adminToken: string,
    name: string,
    affinity?: 'none' | 'preferred' | 'strong',
  ): Promise<string> {
    const res = await request(app.getHttpServer())
      .post('/lenders')
      .set('Authorization', `Bearer ${adminToken}`)
      .send(affinity ? { name, affinity } : { name })
      .expect(201);
    return res.body.id as string;
  }

  async function saveCriteria(adminToken: string, lenderId: string, criteria: object): Promise<string> {
    const res = await request(app.getHttpServer())
      .put(`/lenders/${lenderId}/criteria`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ criteria })
      .expect(200);
    return res.body.id as string;
  }

  /** Seed the deal's scrub metrics directly (the worker normally writes these). */
  async function seedScrub(orgId: string, dealId: string): Promise<void> {
    await prisma.scrubMetric.deleteMany({ where: { orgId, dealId } });
    const rows = [
      { name: 'true_revenue', value: { value: String(SCRUB.monthlyRevenue), basis: 'x' } },
      { name: 'average_daily_balance', value: { value: String(SCRUB.averageDailyBalance), basis: 'x' } },
      { name: 'negative_days', value: { value: SCRUB.negativeDays, basis: 'x' } },
      { name: 'nsf_count', value: { value: SCRUB.nsfCount, basis: 'x' } },
    ];
    for (const r of rows) {
      await prisma.scrubMetric.create({
        data: { orgId, dealId, name: r.name, value: r.value as never, inputs: {} as never },
      });
    }
  }

  /**
   * Fabricate a fresh org-A deal directly (the C2 auto-surface tests need a deal that has NEVER
   * been matched). `parsed` seeds worker-written scrub; `inFlightJob` leaves a queued parse_job so
   * the deal reads as "statements still parsing". The `deal_c2_` id prefix is cleaned in afterAll.
   */
  async function createFreshDeal(
    dealId: string,
    opts?: { parsed?: boolean; inFlightJob?: boolean },
  ): Promise<void> {
    await prisma.deal.create({
      data: {
        id: dealId,
        orgId: seed.orgA.orgId,
        legalName: 'C2 Fixture Merchant LLC',
        state: 'CA',
        naics: '541110',
        timeInBusinessMonths: 36,
        merchantInfo: { synthetic: true },
        status: 'Processing',
      },
    });
    if (opts?.parsed) await seedScrub(seed.orgA.orgId, dealId);
    if (opts?.inFlightJob) {
      await prisma.parseJob.create({
        data: {
          orgId: seed.orgA.orgId,
          dealId,
          dealFileId: `${dealId}_file`,
          status: 'queued',
        },
      });
    }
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

    // The seeded deal has time-in-business + naics/state on the Deal row; ensure the deal
    // clears the soft floors by giving it a sane time-in-business (the seed deal omits it).
    await prisma.deal.update({
      where: { id: seed.orgA.dealId },
      data: { timeInBusinessMonths: 36, naics: '541110' },
    });
    await seedScrub(seed.orgA.orgId, seed.orgA.dealId);
  });

  afterAll(async () => {
    await prisma.matchResult.deleteMany({ where: { orgId: { in: SEED_ORG_IDS } } });
    await prisma.matchRun.deleteMany({ where: { orgId: { in: SEED_ORG_IDS } } });
    // Every POST /match (and the C2 auto-run) runs the §9 cross-reference, which can emit
    // Discrepancy rows — clean them like the sibling profile/cross-reference specs do.
    await prisma.discrepancy.deleteMany({ where: { orgId: { in: SEED_ORG_IDS } } });
    await prisma.sendRecord.deleteMany({ where: { orgId: { in: SEED_ORG_IDS } } });
    await prisma.detectedPosition.deleteMany({ where: { orgId: { in: SEED_ORG_IDS } } });
    await prisma.scrubMetric.deleteMany({ where: { orgId: { in: SEED_ORG_IDS } } });
    await prisma.lenderCriteriaVersion.deleteMany({ where: { orgId: { in: SEED_ORG_IDS } } });
    await prisma.lender.deleteMany({ where: { orgId: { in: SEED_ORG_IDS } } });
    // C2 auto-surface tests fabricate their own deals (id prefix `deal_c2_`) + parse jobs — the
    // org-scoped deletes above already dropped their scrub/run rows; drop the parse jobs + deals
    // too so the shared :5434 DB leaks ZERO rows (10-05/10-09/10-10 lesson). The `deal_c2_` prefix
    // keeps this off the seed deals (deal_a0001/deal_b0001).
    await prisma.parseJob.deleteMany({
      where: { orgId: { in: SEED_ORG_IDS }, dealId: { startsWith: 'deal_c2_' } },
    });
    await prisma.deal.deleteMany({
      where: { orgId: { in: SEED_ORG_IDS }, id: { startsWith: 'deal_c2_' } },
    });
    await app?.close();
  });

  it('a fixture deal returns the FE MatchesView with >=1 qualified (fitScore + perCriterion) and >=1 disqualified (reason)', async () => {
    const admin = await login(seed.orgA.admin.email, seed.orgA.admin.password);
    await createLender(admin, 'Roomy Capital LLC').then((id) => saveCriteria(admin, id, roomyCriteria));
    await createLender(admin, 'Strict Funding Inc').then((id) => saveCriteria(admin, id, strictCriteria));

    const run = await request(app.getHttpServer())
      .post(`/deals/${seed.orgA.dealId}/match`)
      .set('Authorization', `Bearer ${admin}`)
      .expect(201);

    // POST now returns the FE MatchesView { dealId, qualified[], disqualified[] } — the SAME shape
    // as GET (FE-live-integration), keyed by lenderName, NOT the engine-native MatchRunView.
    const body = run.body as {
      dealId: string;
      qualified: {
        lenderName: string;
        fitScore: number;
        headroomSummary: string;
        perCriterion: unknown[];
      }[];
      disqualified: { lenderName: string; reason: string }[];
    };

    expect(body.dealId).toBe(seed.orgA.dealId);
    expect(body.qualified.length).toBeGreaterThanOrEqual(1);
    expect(body.disqualified.length).toBeGreaterThanOrEqual(1);

    const roomyRes = body.qualified.find((r) => r.lenderName === 'Roomy Capital LLC')!;
    expect(roomyRes).toBeDefined();
    expect(typeof roomyRes.fitScore).toBe('number');
    expect(roomyRes.fitScore).toBeGreaterThanOrEqual(0);
    expect(roomyRes.fitScore).toBeLessThanOrEqual(100);
    expect(typeof roomyRes.headroomSummary).toBe('string');
    // perCriterion is present as an array (its per-axis detail shape is owned by the matching engine).
    expect(Array.isArray(roomyRes.perCriterion)).toBe(true);

    const strictRes = body.disqualified.find((r) => r.lenderName === 'Strict Funding Inc')!;
    expect(strictRes).toBeDefined();
    // plain-English disqualification reason (a string, not a code)
    expect(typeof strictRes.reason).toBe('string');
    expect(strictRes.reason).toContain('Monthly revenue below');
  });

  it('persists a MatchRun + MatchResult rows pinning criteriaVersionId (dispute reproducibility)', async () => {
    const admin = await login(seed.orgA.admin.email, seed.orgA.admin.password);
    const lender = await createLender(admin, 'Persisted Lender LLC');
    const versionId = await saveCriteria(admin, lender, roomyCriteria);

    await request(app.getHttpServer())
      .post(`/deals/${seed.orgA.dealId}/match`)
      .set('Authorization', `Bearer ${admin}`)
      .expect(201);

    // The POST body is the FE MatchesView (no matchRunId); read the persisted run straight from
    // the DB — the newest MatchRun for this org+deal is the one this POST just wrote.
    const persistedRun = await prisma.matchRun.findFirst({
      where: { orgId: seed.orgA.orgId, dealId: seed.orgA.dealId },
      orderBy: { createdAt: 'desc' },
    });
    expect(persistedRun).not.toBeNull();
    expect(persistedRun!.orgId).toBe(seed.orgA.orgId);
    const runId = persistedRun!.id;

    const persistedResults = await prisma.matchResult.findMany({ where: { matchRunId: runId } });
    expect(persistedResults.length).toBeGreaterThanOrEqual(1);
    const forLender = persistedResults.find((r) => r.lenderId === lender)!;
    expect(forLender.criteriaVersionId).toBe(versionId);
  });

  it('re-running identical inputs yields IDENTICAL fit scores (deterministic, req 10)', async () => {
    const admin = await login(seed.orgA.admin.email, seed.orgA.admin.password);
    const lender = await createLender(admin, 'Determinism Lender LLC');
    await saveCriteria(admin, lender, roomyCriteria);

    const first = await request(app.getHttpServer())
      .post(`/deals/${seed.orgA.dealId}/match`)
      .set('Authorization', `Bearer ${admin}`)
      .expect(201);
    const second = await request(app.getHttpServer())
      .post(`/deals/${seed.orgA.dealId}/match`)
      .set('Authorization', `Bearer ${admin}`)
      .expect(201);

    // 'Determinism Lender LLC' clears roomyCriteria -> it lands in the qualified bucket (by name).
    const score = (body: { qualified: Array<{ lenderName: string; fitScore: number }> }) =>
      body.qualified.find((r) => r.lenderName === 'Determinism Lender LLC')!.fitScore;
    expect(score(first.body)).toBe(score(second.body));
    expect(typeof score(first.body)).toBe('number');
  });

  it('a lender that received this file WITHIN the resubmission window shows LOCKED with an unlock date (T-10-51)', async () => {
    const admin = await login(seed.orgA.admin.email, seed.orgA.admin.password);
    const lockedLender = await createLender(admin, 'Recently Sent Lender LLC');
    await saveCriteria(admin, lockedLender, roomyCriteria);

    // Seed a SendRecord 5 days ago -> inside the default 30-day window -> locked.
    const fiveDaysAgo = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000);
    await prisma.sendRecord.create({
      data: {
        orgId: seed.orgA.orgId,
        dealId: seed.orgA.dealId,
        packageId: 'pkg_test_dup',
        lenderId: lockedLender,
        recipients: ['lender@example.test'] as never,
        contentsHash: 'hash_test',
        emailBody: 'addressed but unsent',
        sentAt: fiveDaysAgo,
      },
    });

    const run = await request(app.getHttpServer())
      .post(`/deals/${seed.orgA.dealId}/match`)
      .set('Authorization', `Bearer ${admin}`)
      .expect(201);

    // 'Recently Sent Lender LLC' clears roomyCriteria (qualified) but is in its resubmission window,
    // so the MatchesView qualified row carries a `locked: { reason, unlockDate }` object.
    const body = run.body as {
      qualified: { lenderName: string; locked?: { reason: string; unlockDate: string } }[];
    };
    const lockedRes = body.qualified.find((r) => r.lenderName === 'Recently Sent Lender LLC')!;
    expect(lockedRes).toBeDefined();
    expect(lockedRes.locked).toBeDefined();
    expect(lockedRes.locked!.unlockDate).toBeTruthy();
    expect(typeof lockedRes.locked!.reason).toBe('string');
    // unlock date = lastSend + windowDays (30) -> ~25 days in the future from now
    const unlock = new Date(lockedRes.locked!.unlockDate);
    expect(unlock.getTime()).toBeGreaterThan(Date.now());
  });

  it('a lender whose last send is OUTSIDE the window is NOT locked', async () => {
    const admin = await login(seed.orgA.admin.email, seed.orgA.admin.password);
    const freeLender = await createLender(admin, 'Long Ago Sent Lender LLC');
    await saveCriteria(admin, freeLender, roomyCriteria);

    // Seed a SendRecord 90 days ago -> outside the default 30-day window -> not locked.
    const ninetyDaysAgo = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
    await prisma.sendRecord.create({
      data: {
        orgId: seed.orgA.orgId,
        dealId: seed.orgA.dealId,
        packageId: 'pkg_test_old',
        lenderId: freeLender,
        recipients: ['lender@example.test'] as never,
        contentsHash: 'hash_old',
        emailBody: 'addressed but unsent',
        sentAt: ninetyDaysAgo,
      },
    });

    const run = await request(app.getHttpServer())
      .post(`/deals/${seed.orgA.dealId}/match`)
      .set('Authorization', `Bearer ${admin}`)
      .expect(201);
    // 'Long Ago Sent Lender LLC' qualifies and is OUTSIDE the window -> the MatchesView row OMITS
    // `locked` entirely (the FE filters selectable lenders on `locked == null`).
    const body = run.body as {
      qualified: { lenderName: string; locked?: { reason: string; unlockDate: string } }[];
    };
    const freeRes = body.qualified.find((r) => r.lenderName === 'Long Ago Sent Lender LLC')!;
    expect(freeRes).toBeDefined();
    expect(freeRes.locked).toBeUndefined();
  });

  it('a `strong`-affinity lender outranks an otherwise-identical `none` lender; re-run is identical (D-14)', async () => {
    const admin = await login(seed.orgA.admin.email, seed.orgA.admin.password);
    // Two lenders, IDENTICAL criteria, differing only in affinity. The deal qualifies for both
    // -> the affinity BONUS is the only differentiator (positive-only; never lowers). The
    // criteria are TIGHT-BUT-QUALIFYING so the base score leaves room below 100 for the +10
    // bonus to be visible (roomyCriteria maxes the base at 100, which would hide the bonus).
    const tightButQualifying = {
      ...roomyCriteria,
      minMonthlyRevenue: 100_000, // merchant 120k -> 0.2 headroom (vs maxed under roomy)
      minTimeInBusinessMonths: 30, // merchant 36mo -> 0.2 headroom
      minAverageDailyBalance: 30_000, // merchant 38.4k -> ~0.28 headroom
    };
    const plain = await createLender(admin, 'Plain Affinity LLC', 'none');
    const preferredPartner = await createLender(admin, 'Preferred Partner Capital', 'strong');
    await saveCriteria(admin, plain, tightButQualifying);
    await saveCriteria(admin, preferredPartner, tightButQualifying);

    const first = await request(app.getHttpServer())
      .post(`/deals/${seed.orgA.dealId}/match`)
      .set('Authorization', `Bearer ${admin}`)
      .expect(201);

    // MatchesView qualified rows are keyed by lenderName; the +10 strong-affinity bonus (D-14) is
    // reflected in the fitScore, which is the stable field the FE ranks + displays.
    type QRow = { lenderName: string; fitScore: number };
    const qualified = first.body.qualified as QRow[];
    const plainRes = qualified.find((r) => r.lenderName === 'Plain Affinity LLC')!;
    const strongRes = qualified.find((r) => r.lenderName === 'Preferred Partner Capital')!;
    expect(plainRes).toBeDefined();
    expect(strongRes).toBeDefined();

    // Both qualify; the strong relationship scores strictly higher (the +10 bonus).
    expect(typeof plainRes.fitScore).toBe('number');
    expect(typeof strongRes.fitScore).toBe('number');
    expect(strongRes.fitScore).toBeGreaterThan(plainRes.fitScore);
    expect(strongRes.fitScore).toBe(Math.min(100, plainRes.fitScore + 10));

    // The strong lender ranks ABOVE the plain one (qualified is sorted by fitScore descending).
    const ranking = qualified.map((r) => r.lenderName);
    expect(ranking.indexOf('Preferred Partner Capital')).toBeLessThan(
      ranking.indexOf('Plain Affinity LLC'),
    );

    // Re-running identical inputs yields IDENTICAL scores (determinism preserved, req 10).
    const second = await request(app.getHttpServer())
      .post(`/deals/${seed.orgA.dealId}/match`)
      .set('Authorization', `Bearer ${admin}`)
      .expect(201);
    const secondQualified = second.body.qualified as QRow[];
    expect(
      secondQualified.find((r) => r.lenderName === 'Preferred Partner Capital')!.fitScore,
    ).toBe(strongRes.fitScore);
    expect(secondQualified.find((r) => r.lenderName === 'Plain Affinity LLC')!.fitScore).toBe(
      plainRes.fitScore,
    );
  });

  it('matching is org-scoped: a cross-tenant deal id -> 403 (T-10-52)', async () => {
    const adminA = await login(seed.orgA.admin.email, seed.orgA.admin.password);
    // org A tries to match org B's deal -> 403 (no existence leak)
    await request(app.getHttpServer())
      .post(`/deals/${seed.orgB.dealId}/match`)
      .set('Authorization', `Bearer ${adminA}`)
      .expect(403);
    // org A tries to READ org B's matches -> 403
    await request(app.getHttpServer())
      .get(`/deals/${seed.orgB.dealId}/matches`)
      .set('Authorization', `Bearer ${adminA}`)
      .expect(403);
  });

  it('GET /deals/:id/matches returns the latest run results (org-scoped read)', async () => {
    const admin = await login(seed.orgA.admin.email, seed.orgA.admin.password);
    const lender = await createLender(admin, 'Read Latest Lender LLC');
    await saveCriteria(admin, lender, roomyCriteria);
    await request(app.getHttpServer())
      .post(`/deals/${seed.orgA.dealId}/match`)
      .set('Authorization', `Bearer ${admin}`)
      .expect(201);

    const latest = await request(app.getHttpServer())
      .get(`/deals/${seed.orgA.dealId}/matches`)
      .set('Authorization', `Bearer ${admin}`)
      .expect(200);
    // GET /deals/:id/matches now returns the FE MatchesView { dealId, qualified[], disqualified[] }.
    const body = latest.body as {
      dealId: string;
      qualified: { lenderName: string }[];
      disqualified: { lenderName: string }[];
    };
    expect(body.dealId).toBe(seed.orgA.dealId);
    expect(Array.isArray(body.qualified)).toBe(true);
    expect(Array.isArray(body.disqualified)).toBe(true);
    // the roomy-criteria lender is present in one of the two buckets (it was scored this run).
    const allNames = [...body.qualified, ...body.disqualified].map((r) => r.lenderName);
    expect(allNames).toContain('Read Latest Lender LLC');
  });

  // ── C2 auto-surface: matches appear without a manual "Re-run matching" click ────────────────

  it('C2 auto-surface: GET /deals/:id/matches materializes a first run for a parse-ready deal (no manual match)', async () => {
    const admin = await login(seed.orgA.admin.email, seed.orgA.admin.password);
    const lender = await createLender(admin, 'Auto Surface Lender LLC');
    await saveCriteria(admin, lender, roomyCriteria);

    // A fresh deal with worker-written scrub and NO in-flight parse job -> parse-ready, never matched.
    const dealId = `deal_c2_autosurface_${Date.now()}`;
    await createFreshDeal(dealId, { parsed: true });
    expect(
      await prisma.matchRun.findFirst({ where: { orgId: seed.orgA.orgId, dealId } }),
    ).toBeNull();

    // A plain GET (no POST /match) surfaces matches because the deal is parse-ready.
    const res = await request(app.getHttpServer())
      .get(`/deals/${dealId}/matches`)
      .set('Authorization', `Bearer ${admin}`)
      .expect(200);
    const body = res.body as {
      dealId: string;
      qualified: { lenderName: string }[];
      disqualified: { lenderName: string }[];
    };
    expect(body.dealId).toBe(dealId);
    const names = [...body.qualified, ...body.disqualified].map((r) => r.lenderName);
    expect(names).toContain('Auto Surface Lender LLC');

    // The run was persisted (materialized); a second GET reads that SAME run (idempotent, no dup).
    await request(app.getHttpServer())
      .get(`/deals/${dealId}/matches`)
      .set('Authorization', `Bearer ${admin}`)
      .expect(200);
    const runs = await prisma.matchRun.findMany({ where: { orgId: seed.orgA.orgId, dealId } });
    expect(runs.length).toBe(1);
  });

  it('C2 guard: GET /deals/:id/matches returns an empty view and persists NO run when scrub has not landed', async () => {
    const admin = await login(seed.orgA.admin.email, seed.orgA.admin.password);
    const dealId = `deal_c2_noscrub_${Date.now()}`;
    await createFreshDeal(dealId, { parsed: false }); // deal exists, but the worker has not written scrub

    const res = await request(app.getHttpServer())
      .get(`/deals/${dealId}/matches`)
      .set('Authorization', `Bearer ${admin}`)
      .expect(200);
    const body = res.body as { dealId: string; qualified: unknown[]; disqualified: unknown[] };
    expect(body.dealId).toBe(dealId);
    expect(body.qualified).toEqual([]);
    expect(body.disqualified).toEqual([]);
    // CRUCIAL: no premature empty MatchRun was persisted, so the real run still fires once scrub lands.
    expect(await prisma.matchRun.count({ where: { orgId: seed.orgA.orgId, dealId } })).toBe(0);
  });

  it('C2 guard: a parse-in-flight deal (scrub present but a queued parse job) does NOT auto-run', async () => {
    const admin = await login(seed.orgA.admin.email, seed.orgA.admin.password);
    const dealId = `deal_c2_inflight_${Date.now()}`;
    await createFreshDeal(dealId, { parsed: true, inFlightJob: true }); // scrub present, a job still queued

    const res = await request(app.getHttpServer())
      .get(`/deals/${dealId}/matches`)
      .set('Authorization', `Bearer ${admin}`)
      .expect(200);
    const body = res.body as { qualified: unknown[]; disqualified: unknown[] };
    expect(body.qualified).toEqual([]);
    expect(body.disqualified).toEqual([]);
    // No partial run persisted while a statement is still parsing (avoids a stale partial run).
    expect(await prisma.matchRun.count({ where: { orgId: seed.orgA.orgId, dealId } })).toBe(0);
  });
});
