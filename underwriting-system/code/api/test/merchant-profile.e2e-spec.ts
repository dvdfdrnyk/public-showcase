import { HttpStatus, ValidationPipe } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { AllExceptionsFilter } from '../src/common/all-exceptions.filter';
import { PrismaService } from '../src/prisma/prisma.service';

/**
 * §11 MerchantProfile e2e (Plan 10.5-07, Task 1 — REQ-6 + REQ-7 per-lender surface, D-13).
 *
 * Runs against the live SUS DB on :5434 (explicit ephemeral SUS_DATABASE_URL — project memory:
 * NEVER unset / :5432 / :5433). Proves end-to-end:
 *   - GET /deals/:id/profile assembles ONE consolidated profile; every numeric field carries a
 *     {computed|stated|unavailable} provenance tag + an inputs object
 *   - revenue / ADB are computed; FICO / requested advance are stated
 *   - the profile MERGES the §9 cross-reference checks + the §12 per-lender capacity (one entry
 *     per active lender with active criteria)
 *   - the read is ORG-SCOPED (a cross-org deal id -> 403, no existence leak)
 *
 * The §1 statement fields + the scrub metrics are normally worker-written; this api-side e2e
 * seeds them directly via Prisma (synthetic data, D-23).
 *
 * CLEANUP: every row this suite seeds is deleted in afterAll so the shared :5434 DB leaks zero rows.
 */
const SEED_ORG_IDS = ['org_aaaa1111', 'org_bbbb2222'];

const SCRUB = {
  monthlyRevenue: 120_000,
  averageDailyBalance: 38_400,
  negativeDays: 2,
  nsfCount: 1,
};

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

describe('§11 MerchantProfile (e2e)', () => {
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

  async function seedScrub(orgId: string, dealId: string): Promise<void> {
    await prisma.scrubMetric.deleteMany({ where: { orgId, dealId } });
    const rows = [
      { name: 'true_revenue', value: { value: String(SCRUB.monthlyRevenue), basis: 'x' } },
      { name: 'average_daily_balance', value: { value: String(SCRUB.averageDailyBalance), basis: 'x' } },
      { name: 'negative_days', value: { value: SCRUB.negativeDays, basis: 'x' } },
      { name: 'nsf_count', value: { value: SCRUB.nsfCount, basis: 'x' } },
      { name: 'dscr_proxy', value: { value: '0.2500', basis: 'x' } },
      { name: 'fixed_obligations_total', value: { value: '30000.00', basis: 'x' } },
      { name: 'supportable_advance_high', value: { value: '180000.00', basis: 'x' } },
      // holdback marked unavailable (card volume not isolable, D-08).
      { name: 'holdback_capacity', value: { value: '0', basis: 'x' }, inputs: { provenance: 'unavailable' } },
    ];
    for (const r of rows) {
      await prisma.scrubMetric.create({
        data: {
          orgId,
          dealId,
          name: r.name,
          value: r.value as never,
          inputs: (r.inputs ?? {}) as never,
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

    await prisma.deal.update({
      where: { id: seed.orgA.dealId },
      data: {
        timeInBusinessMonths: 36,
        naics: '541110',
        state: 'NY',
        merchantInfo: { synthetic: true, fico: 700, requestedAdvance: 90_000 },
      },
    });
    await seedScrub(seed.orgA.orgId, seed.orgA.dealId);
  });

  afterAll(async () => {
    await prisma.matchResult.deleteMany({ where: { orgId: { in: SEED_ORG_IDS } } });
    await prisma.matchRun.deleteMany({ where: { orgId: { in: SEED_ORG_IDS } } });
    await prisma.auditEvent.deleteMany({ where: { orgId: { in: SEED_ORG_IDS } } });
    await prisma.discrepancy.deleteMany({ where: { orgId: { in: SEED_ORG_IDS } } });
    await prisma.statement.deleteMany({ where: { orgId: { in: SEED_ORG_IDS } } });
    await prisma.scrubMetric.deleteMany({ where: { orgId: { in: SEED_ORG_IDS } } });
    await prisma.lenderCriteriaVersion.deleteMany({ where: { orgId: { in: SEED_ORG_IDS } } });
    await prisma.lender.deleteMany({ where: { orgId: { in: SEED_ORG_IDS } } });
    await app?.close();
  });

  // ── Test 1: provenance-tagged profile (computed vs stated vs unavailable) ──────────────────
  it('assembles a profile where every numeric field carries a {computed|stated|unavailable} tag + inputs', async () => {
    const rep = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    const res = await request(app.getHttpServer())
      .get(`/deals/${seed.orgA.dealId}/profile`)
      .set('Authorization', `Bearer ${rep}`)
      .expect(200);

    const p = res.body;
    const numericFields = [
      'monthlyRevenue',
      'averageDailyBalance',
      'negativeDays',
      'nsfCount',
      'dscrProxy',
      'fixedObligationsTotal',
      'supportableAdvance',
      'fico',
      'timeInBusinessMonths',
      'requestedAdvance',
      'holdbackCapacity',
    ];
    for (const f of numericFields) {
      expect(['computed', 'stated', 'unavailable']).toContain(p[f].provenance);
      expect(p[f]).toHaveProperty('inputs');
    }

    // computed vs stated vs unavailable classification.
    expect(p.monthlyRevenue.provenance).toBe('computed');
    expect(p.monthlyRevenue.value).toBe(SCRUB.monthlyRevenue);
    expect(p.averageDailyBalance.provenance).toBe('computed');
    expect(p.fico.provenance).toBe('stated');
    expect(p.fico.value).toBe(700);
    expect(p.requestedAdvance.provenance).toBe('stated');
    expect(p.holdbackCapacity.provenance).toBe('unavailable');
  });

  // ── Test 2: the profile merges the §9 cross-reference + the §12 per-lender capacity ────────
  it('merges the §9 cross-reference checks + the §12 per-lender capacity (one entry per active lender)', async () => {
    const admin = await login(seed.orgA.admin.email, seed.orgA.admin.password);
    const lenderId = await createLender(admin, 'Roomy Capital LLC');
    await saveCriteria(admin, lenderId, roomyCriteria);

    const rep = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    const res = await request(app.getHttpServer())
      .get(`/deals/${seed.orgA.dealId}/profile`)
      .set('Authorization', `Bearer ${rep}`)
      .expect(200);

    const p = res.body;
    // §9 cross-reference is present (the six checks ran; no statements seeded -> checks still run).
    expect(p.crossReference).not.toBeNull();
    expect(Array.isArray(p.crossReference.checks)).toBe(true);
    expect(p.crossReference.checks.length).toBe(6);

    // §12 per-lender capacity: one entry for the active lender, carrying its supportable advance.
    expect(Array.isArray(p.perLenderCapacity)).toBe(true);
    const entry = p.perLenderCapacity.find((e: { lenderId: string }) => e.lenderId === lenderId);
    expect(entry).toBeDefined();
    // revenue 120k x default multiple 1.0 -> 120000, within [10k, 500k].
    expect(entry.capacity.supportableAdvance).toBe(120_000);
    expect(typeof entry.capacity.revenueHeadroom).toBe('number');
    expect(entry.capacity).toHaveProperty('inputs');
  });

  // ── Test 3: REQ-7 — each scored MatchResult surfaces its per-lender capacity/headroom ──────
  it('surfaces the §12 per-lender capacity on each scored MatchResult (REQ-7), equal to perLenderCapacity(profile, criteria)', async () => {
    const admin = await login(seed.orgA.admin.email, seed.orgA.admin.password);
    const lenderId = await createLender(admin, 'Headroom Capital LLC');
    await saveCriteria(admin, lenderId, roomyCriteria);

    const rep = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    const matchRes = await request(app.getHttpServer())
      .post(`/deals/${seed.orgA.dealId}/match`)
      .set('Authorization', `Bearer ${rep}`)
      .expect(201);

    // POST now returns the FE MatchesView; the scored lender lands in `qualified` (roomyCriteria)
    // carrying the REDUCED §12 per-lender capacity view ({ supportableAdvance, clearsFloors,
    // headroom }). The FULL engine capacity (revenueHeadroom/balanceHeadroom/inputs) is asserted
    // against the profile endpoint below (and by Test 2), so REQ-7 coverage is preserved.
    const body = matchRes.body as {
      qualified: {
        lenderName: string;
        perLenderCapacity?: { supportableAdvance: number; clearsFloors: boolean; headroom: string } | null;
      }[];
    };
    const row = body.qualified.find((r) => r.lenderName === 'Headroom Capital LLC')!;
    expect(row).toBeDefined();
    // a scored lender (active criteria) carries a populated capacity (REQ-7), not null.
    expect(row.perLenderCapacity).toBeTruthy();
    // revenue 120k x default multiple 1.0 -> 120000 (clamped into [10k, 500k]).
    expect(row.perLenderCapacity!.supportableAdvance).toBe(120_000);
    expect(typeof row.perLenderCapacity!.clearsFloors).toBe('boolean');
    expect(typeof row.perLenderCapacity!.headroom).toBe('string');

    // it equals perLenderCapacity(profile, criteria): the same figure the profile read surfaces.
    const profRes = await request(app.getHttpServer())
      .get(`/deals/${seed.orgA.dealId}/profile`)
      .set('Authorization', `Bearer ${rep}`)
      .expect(200);
    const profEntry = (profRes.body.perLenderCapacity as Array<{ lenderId: string; capacity: { supportableAdvance: number } }>).find(
      (e) => e.lenderId === lenderId,
    )!;
    expect(profEntry.capacity.supportableAdvance).toBe(row.perLenderCapacity!.supportableAdvance);
  });

  // ── Test 4: org-scoped (cross-org deal id -> 403, no existence leak) ───────────────────────
  it('is org-scoped: a cross-org deal id -> 403 (no existence leak)', async () => {
    const repA = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    await request(app.getHttpServer())
      .get(`/deals/${seed.orgB.dealId}/profile`)
      .set('Authorization', `Bearer ${repA}`)
      .expect(403);
  });
});
