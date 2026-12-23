import { HttpStatus, ValidationPipe } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { AllExceptionsFilter } from '../src/common/all-exceptions.filter';
import { PrismaService } from '../src/prisma/prisma.service';

/**
 * SPEC req-15 selling-state acceptance — API side (Plan 10-16, Task 1; the SPEC acceptance
 * gate). Req 15's bar is FIVE automated tests, one per anchor "selling state". Two are owned by
 * the Python worker (recon_failure, fraud_flag — proven in
 * backend/tests/test_selling_states.py). The THREE API-owned states are proven here END-TO-END
 * against the live SUS DB on :5434, each asserted against the EXACT engineered values in the
 * 10-03 selling_states fixture corpus (backend/tests/fixtures/selling_states.py):
 *
 *   (c) disqualification — matching the fixture merchant (Northgate Provisions LLC, monthly
 *       revenue 61,200) against the fixture lender floor (Fallowmere Capital Partners, min
 *       75,000) yields a DISQUALIFIED lender with the EXACT plain-English knockout reason
 *       "Monthly revenue below $75k minimum" (criterion minMonthlyRevenue). [knockouts.ts 10-11]
 *   (d) duplicate_guard — a lender (Basalt Cove Funding) that received this merchant's file
 *       INSIDE the resubmission window shows LOCKED with a future unlock date. [dup-guard 10-11]
 *   (e) multi_offer — compareOffers returns the THREE fixture offers side by side with
 *       amount/factorRate/termMonths/paymentCadence, bestOfferId = the lowest-factor-rate offer
 *       (Basalt Cove, 1.28) and bestOfferCriterion = 'lowest_factor_rate' (owner-confirmed
 *       v1, review closed 2026-06-12). [tracking.service compareOffers 10-14]
 *
 * Runs with explicit ephemeral SUS_DATABASE_URL on :5434 + SUS_JWT_SECRET (project memory:
 * NEVER unset / :5432 / :5433). Seeds via the dev surface (10-04 /dev/seed-two-orgs).
 *
 * CLEANUP: every row this suite seeds (offers, send records, match runs/results, scrub metrics,
 * detected positions, criteria versions, lenders, deals, audit) for the two seed orgs is deleted
 * in afterAll so the shared :5434 DB leaks ZERO rows (the established discipline).
 */
const SEED_ORG_IDS = ['org_aaaa1111', 'org_bbbb2222'];

// The disqualification fixture merchant: monthly revenue BELOW the $75k floor (61,200). The
// other underwriting axes are roomy so the ONLY knockout is the revenue floor (the fixture
// engineers exactly one selling state).
const DISQUALIFICATION_SCRUB = {
  monthlyRevenue: 61_200, // fixture: Decimal("61200.00") — below the 75k floor
  averageDailyBalance: 40_000,
  negativeDays: 1,
  nsfCount: 0,
};

// Fallowmere Capital Partners — the fixture lender whose 75k revenue floor knocks the merchant
// out. Roomy on every other axis so the disqualification isolates the revenue criterion.
const fallowmereCriteria = {
  minMonthlyRevenue: 75_000, // fixture: Decimal("75000.00")
  minTimeInBusinessMonths: 6,
  ficoFloor: 0,
  restrictedIndustries: [],
  restrictedStates: [],
  maxExistingPositions: 3,
  positionAppetite: 1 as const,
  maxNegativeDays: 10,
  nsfTolerance: 5,
  advanceSizeMin: 10_000,
  advanceSizeMax: 500_000,
  minAverageDailyBalance: 10_000,
  advanceMultiple: 1.0,
};

interface OfferView {
  id: string;
  lenderName: string;
  amount: number;
  factorRate: number;
  termMonths: number;
  cadence: string;
}

describe('SPEC req-15 selling states — API side (e2e)', () => {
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

  async function createLender(adminToken: string, name: string): Promise<string> {
    const res = await request(app.getHttpServer())
      .post('/lenders')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name })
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
  async function seedScrub(orgId: string, dealId: string, scrub: typeof DISQUALIFICATION_SCRUB): Promise<void> {
    await prisma.scrubMetric.deleteMany({ where: { orgId, dealId } });
    const rows = [
      { name: 'true_revenue', value: { value: String(scrub.monthlyRevenue), basis: 'x' } },
      { name: 'average_daily_balance', value: { value: String(scrub.averageDailyBalance), basis: 'x' } },
      { name: 'negative_days', value: { value: scrub.negativeDays, basis: 'x' } },
      { name: 'nsf_count', value: { value: scrub.nsfCount, basis: 'x' } },
    ];
    for (const r of rows) {
      await prisma.scrubMetric.create({
        data: { orgId, dealId, name: r.name, value: r.value as never, inputs: {} as never },
      });
    }
  }

  async function logOffer(
    token: string,
    dealId: string,
    lenderId: string,
    o: { amount: number; factorRate: number; termMonths: number; paymentCadence: string },
  ): Promise<void> {
    await request(app.getHttpServer())
      .post(`/deals/${dealId}/responses`)
      .set('Authorization', `Bearer ${token}`)
      .send({ lenderId, responseType: 'offer', ...o })
      .expect(201);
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

    // The fixture merchant is Northgate Provisions LLC (NAICS 722511 — full-service
    // restaurants; the disqualification fixture's industry). Give the deal a sane time in
    // business + the fixture naics so the ONLY knockout is the revenue floor.
    await prisma.deal.update({
      where: { id: seed.orgA.dealId },
      data: { timeInBusinessMonths: 28, naics: '722511' },
    });
    await seedScrub(seed.orgA.orgId, seed.orgA.dealId, DISQUALIFICATION_SCRUB);
  });

  afterAll(async () => {
    await prisma.offer.deleteMany({ where: { orgId: { in: SEED_ORG_IDS } } });
    await prisma.sendRecord.deleteMany({ where: { orgId: { in: SEED_ORG_IDS } } });
    await prisma.matchResult.deleteMany({ where: { orgId: { in: SEED_ORG_IDS } } });
    await prisma.matchRun.deleteMany({ where: { orgId: { in: SEED_ORG_IDS } } });
    // POST /match runs the §9 cross-reference, which can emit Discrepancy rows — clean them like
    // the sibling profile/cross-reference specs do so the shared :5434 DB leaks zero rows.
    await prisma.discrepancy.deleteMany({ where: { orgId: { in: SEED_ORG_IDS } } });
    await prisma.detectedPosition.deleteMany({ where: { orgId: { in: SEED_ORG_IDS } } });
    await prisma.scrubMetric.deleteMany({ where: { orgId: { in: SEED_ORG_IDS } } });
    await prisma.auditEvent.deleteMany({ where: { orgId: { in: SEED_ORG_IDS } } });
    await prisma.lenderCriteriaVersion.deleteMany({ where: { orgId: { in: SEED_ORG_IDS } } });
    await prisma.lender.deleteMany({ where: { orgId: { in: SEED_ORG_IDS } } });
    await prisma.deal.deleteMany({ where: { orgId: { in: SEED_ORG_IDS } } });
    await app?.close();
  });

  // ── selling state (c): plain-English disqualification ────────────────────────────────────

  it('(c) disqualification — the fixture lender knocks out the merchant with the exact plain-English reason', async () => {
    const admin = await login(seed.orgA.admin.email, seed.orgA.admin.password);
    const fallowmere = await createLender(admin, 'Fallowmere Capital Partners');
    const versionId = await saveCriteria(admin, fallowmere, fallowmereCriteria);

    const run = await request(app.getHttpServer())
      .post(`/deals/${seed.orgA.dealId}/match`)
      .set('Authorization', `Bearer ${admin}`)
      .expect(201);

    // POST now returns the FE MatchesView { dealId, qualified[], disqualified[] } keyed by lenderName.
    const body = run.body as {
      qualified: { lenderName: string }[];
      disqualified: { lenderName: string; reason: string }[];
    };

    const fallowmereRes = body.disqualified.find((r) => r.lenderName === 'Fallowmere Capital Partners')!;
    expect(fallowmereRes).toBeDefined();
    // The selling state: DISQUALIFIED with the EXACT verbatim fixture reason "Monthly revenue below
    // $75k minimum" (a plain string, never a code — req 10).
    expect(fallowmereRes.reason).toBe('Monthly revenue below $75k minimum');
    expect(fallowmereRes.reason).not.toMatch(/^[A-Z_]+$/);
    // It never appears in the qualified bucket.
    expect(
      body.qualified.find((r) => r.lenderName === 'Fallowmere Capital Partners'),
    ).toBeUndefined();

    // The persisted result records qualified=false / null fit score and pins the criteria version it
    // scored against (dispute reproducibility, T-10-49) — read from the DB since the view omits them.
    const persistedRun = await prisma.matchRun.findFirst({
      where: { orgId: seed.orgA.orgId, dealId: seed.orgA.dealId },
      orderBy: { createdAt: 'desc' },
    });
    const fallowmereRow = await prisma.matchResult.findFirst({
      where: { matchRunId: persistedRun!.id, lenderId: fallowmere },
    });
    expect(fallowmereRow).not.toBeNull();
    expect(fallowmereRow!.qualified).toBe(false);
    expect(fallowmereRow!.fitScore).toBeNull();
    expect(fallowmereRow!.criteriaVersionId).toBe(versionId);
  });

  // ── selling state (d): duplicate-submission guard locks ──────────────────────────────────

  it('(d) duplicate_guard — a lender that received this file inside the window shows LOCKED with an unlock date', async () => {
    const admin = await login(seed.orgA.admin.email, seed.orgA.admin.password);
    // Basalt Cove Funding — the duplicate_guard fixture lender.
    const basalt = await createLender(admin, 'Basalt Cove Funding');
    await saveCriteria(admin, basalt, { ...fallowmereCriteria, minMonthlyRevenue: 50_000 });

    // Seed a SendRecord 6 days ago -> inside the default 30-day resubmission window -> locked.
    // (The fixture engineers sent 5/22 as-of 5/28 -> a 6-day-ago send relative to now mirrors
    // the in-window condition.)
    const sixDaysAgo = new Date(Date.now() - 6 * 24 * 60 * 60 * 1000);
    await prisma.sendRecord.create({
      data: {
        orgId: seed.orgA.orgId,
        dealId: seed.orgA.dealId,
        packageId: 'pkg_selling_state_dup',
        lenderId: basalt,
        recipients: ['lender@example.test'] as never,
        contentsHash: 'hash_selling_state',
        emailBody: 'addressed but unsent',
        sentAt: sixDaysAgo,
      },
    });

    const run = await request(app.getHttpServer())
      .post(`/deals/${seed.orgA.dealId}/match`)
      .set('Authorization', `Bearer ${admin}`)
      .expect(201);

    // Basalt Cove qualifies (merchant 61.2k clears its 50k floor, roomy on every other axis) but is
    // INSIDE its resubmission window, so the MatchesView qualified row carries a `locked` object
    // ({ reason, unlockDate }); the FE filters selectable lenders on `locked == null`.
    const body = run.body as {
      qualified: { lenderName: string; locked?: { reason: string; unlockDate: string } }[];
    };
    const basaltRes = body.qualified.find((r) => r.lenderName === 'Basalt Cove Funding')!;
    expect(basaltRes).toBeDefined();
    // The selling state: LOCKED with a concrete future unlock date (the resubmission window).
    expect(basaltRes.locked).toBeDefined();
    expect(basaltRes.locked!.unlockDate).toBeTruthy();
    const unlock = new Date(basaltRes.locked!.unlockDate);
    // unlock = lastSend + 30 days -> still in the future (~24 days out from now).
    expect(unlock.getTime()).toBeGreaterThan(Date.now());
  });

  // ── selling state (e): multi-offer comparison side by side ───────────────────────────────

  it('(e) multi_offer — the three fixture offers compare side by side; best = lowest factor rate (Basalt Cove)', async () => {
    const repA = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    const adminA = await login(seed.orgA.admin.email, seed.orgA.admin.password);
    // The three multi_offer fixture lenders.
    const fallowmere = await createLender(adminA, 'Fallowmere Capital Partners (offer)');
    const basalt = await createLender(adminA, 'Basalt Cove Funding (offer)');
    const beacon = await createLender(adminA, 'Beacon Mercantile Group (offer)');

    // Fixture offers (selling_states.py multi_offer): 45000/1.32/8/daily, 50000/1.28/10/weekly,
    // 40000/1.35/6/daily.
    await logOffer(repA, seed.orgA.dealId, fallowmere, { amount: 45000, factorRate: 1.32, termMonths: 8, paymentCadence: 'daily' });
    await logOffer(repA, seed.orgA.dealId, basalt, { amount: 50000, factorRate: 1.28, termMonths: 10, paymentCadence: 'weekly' });
    await logOffer(repA, seed.orgA.dealId, beacon, { amount: 40000, factorRate: 1.35, termMonths: 6, paymentCadence: 'daily' });

    const res = await request(app.getHttpServer())
      .get(`/deals/${seed.orgA.dealId}/offers`)
      .set('Authorization', `Bearer ${repA}`)
      .expect(200);

    const body = res.body as {
      dealId: string;
      offers: OfferView[];
      timeline: { event: string; at: string }[];
      bestOfferId: string;
      bestOfferCriterion: string;
    };
    expect(body.dealId).toBe(seed.orgA.dealId);
    expect(Array.isArray(body.timeline)).toBe(true);
    // The selling state: >= 2 offers side by side (the fixture has 3).
    expect(body.offers.length).toBeGreaterThanOrEqual(2);
    expect(body.offers).toHaveLength(3);
    // Every offer carries the four comparison columns (amount / factor / term / cadence) + name.
    for (const offer of body.offers) {
      expect(typeof offer.lenderName).toBe('string');
      expect(Number.isFinite(Number(offer.amount))).toBe(true);
      expect(Number.isFinite(Number(offer.factorRate))).toBe(true);
      expect(typeof offer.termMonths).toBe('number');
      expect(['daily', 'weekly']).toContain(offer.cadence);
    }
    // The three fixture amounts are all present side by side.
    const amounts = body.offers.map((o) => Number(o.amount)).sort((a, b) => a - b);
    expect(amounts).toEqual([40000, 45000, 50000]);

    // Best offer = LOWEST FACTOR RATE (owner-confirmed v1): 1.28 (Basalt Cove) beats 1.32
    // (Fallowmere) and 1.35 (Beacon) -> matches the fixture best_offer_lender "Basalt Cove".
    const basaltOffer = body.offers.find((o) => o.lenderName === 'Basalt Cove Funding (offer)')!;
    expect(body.bestOfferId).toBe(basaltOffer.id);
    // The machine-readable criterion drives the screen-9 highlight label.
    expect(body.bestOfferCriterion).toBe('lowest_factor_rate');
  });
});
