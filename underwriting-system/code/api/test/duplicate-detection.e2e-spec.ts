import { HttpStatus, ValidationPipe } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { AllExceptionsFilter } from '../src/common/all-exceptions.filter';
import { PrismaService } from '../src/prisma/prisma.service';

/**
 * Duplicate-detection e2e (Plan 10-17, Task 1 — req 4, req 8 refinement wave;
 * T-10-70). EIN-exact + fuzzy business-name duplicate detection against PRIOR
 * org deals, surfaced as a WARNING (the broker decides), org-scoped.
 *
 * Runs against the live SUS DB on :5434 (explicit ephemeral SUS_DATABASE_URL —
 * project memory: NEVER unset / :5432 / :5433). Proves:
 *   - POST /deals with an EIN matching a prior org deal -> the response carries a
 *     `duplicates` array with an EIN match (the existing deal id + lastSubmitted)
 *   - a close business-name match against a prior deal -> a `name` fuzzy match
 *   - a clearly different deal -> no duplicates
 *   - GET /deals/check-duplicate?ein=&name= returns the same matches pre-create
 *   - a same-EIN deal in ANOTHER org is NOT flagged (org-scoped, T-10-70)
 *
 * CLEANUP: every deal this suite creates (plus the two seed orgs) is cleared in
 * afterAll so the shared :5434 DB leaks ZERO rows (the 10-05/10-09/10-11 lesson).
 */
const SEED_ORG_IDS = ['org_aaaa1111', 'org_bbbb2222'];

const baseIntake = {
  merchantName: 'Owner One',
  ownershipPct: 100,
  naics: '722511',
  state: 'NY',
  timeInBusinessMonths: 36,
  entityType: 'LLC' as const,
};

describe('duplicate detection (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let seed: {
    orgA: { orgId: string; dealId: string; rep: { email: string; password: string } };
    orgB: { orgId: string; dealId: string; rep: { email: string; password: string } };
  };
  const createdDealIds: string[] = [];

  async function login(email: string, password: string): Promise<string> {
    const res = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email, password })
      .expect(200);
    return res.body.token as string;
  }

  async function createDeal(
    token: string,
    overrides: Record<string, unknown>,
  ): Promise<{ id: string; duplicates: Array<Record<string, unknown>> }> {
    const res = await request(app.getHttpServer())
      .post('/deals')
      .set('Authorization', `Bearer ${token}`)
      .send({ ...baseIntake, ...overrides })
      .expect(201);
    createdDealIds.push(res.body.id);
    return { id: res.body.id, duplicates: (res.body.duplicates ?? []) as Array<Record<string, unknown>> };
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
    if (createdDealIds.length) {
      await prisma.deal.deleteMany({ where: { id: { in: createdDealIds } } });
    }
    await prisma.deal.deleteMany({ where: { orgId: { in: SEED_ORG_IDS } } });
    await prisma.user.deleteMany({ where: { orgId: { in: SEED_ORG_IDS } } });
    await prisma.org.deleteMany({ where: { id: { in: SEED_ORG_IDS } } });
    await app?.close();
  });

  it('creating a deal whose EIN matches a prior org deal surfaces an EIN duplicate warning with the existing deal id + lastSubmitted', async () => {
    const token = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    // a prior deal with a normalizable EIN (hyphenated)
    const prior = await createDeal(token, { legalName: 'Hudson Deli Corp', ein: '45-1112223' });

    // a new deal, same EIN written WITHOUT the hyphen -> still an exact match after normalization
    const next = await createDeal(token, { legalName: 'Totally Different Name LLC', ein: '451112223' });

    const einMatch = next.duplicates.find((d) => d.matchType === 'ein');
    expect(einMatch).toBeDefined();
    expect(einMatch!.dealId).toBe(prior.id);
    expect(typeof einMatch!.lastSubmitted).toBe('string');
    expect((einMatch!.lastSubmitted as string).length).toBeGreaterThan(0);
    expect(einMatch!.legalName).toBe('Hudson Deli Corp');
  });

  it('a close business-name match against a prior deal surfaces a fuzzy name duplicate warning', async () => {
    const token = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    const prior = await createDeal(token, { legalName: 'Riverside Catering Group LLC', ein: '11-2223334' });

    // near-identical name (case + punctuation + "LLC"/"L.L.C." noise) but a DIFFERENT EIN
    const next = await createDeal(token, {
      legalName: 'riverside catering group, l.l.c.',
      ein: '99-8887776',
    });

    const nameMatch = next.duplicates.find((d) => d.matchType === 'name');
    expect(nameMatch).toBeDefined();
    expect(nameMatch!.dealId).toBe(prior.id);
    expect(nameMatch!.legalName).toBe('Riverside Catering Group LLC');
  });

  it('a clearly different deal surfaces no duplicate warning', async () => {
    const token = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    await createDeal(token, { legalName: 'Beacon Mercantile Group', ein: '22-3334445' });

    const next = await createDeal(token, {
      legalName: 'Quartz Mountain Outfitters', // unrelated name
      ein: '33-4445556', // unrelated EIN
    });
    expect(next.duplicates.length).toBe(0);
  });

  it('GET /deals/check-duplicate?ein=&name= returns the matches before a deal is created', async () => {
    const token = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    const prior = await createDeal(token, { legalName: 'Fallowmere Capital Partners', ein: '77-6665554' });

    const res = await request(app.getHttpServer())
      .get(`/deals/check-duplicate?ein=77-6665554&name=${encodeURIComponent('Fallowmere Capital Partners LLC')}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    const matches = res.body.duplicates as Array<Record<string, unknown>>;
    expect(Array.isArray(matches)).toBe(true);
    const einMatch = matches.find((d) => d.matchType === 'ein');
    expect(einMatch).toBeDefined();
    expect(einMatch!.dealId).toBe(prior.id);
  });

  it('a same-EIN deal in ANOTHER org is NOT flagged as a duplicate (org-scoped, T-10-70)', async () => {
    const tokenA = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    const tokenB = await login(seed.orgB.rep.email, seed.orgB.rep.password);

    // org A creates a deal with a distinctive EIN + name
    await createDeal(tokenA, { legalName: 'Cross Tenant Bakery LLC', ein: '55-5550001' });

    // org B creates a deal with the IDENTICAL EIN + name -> must NOT see org A's deal
    const orgBDeal = await createDeal(tokenB, { legalName: 'Cross Tenant Bakery LLC', ein: '55-5550001' });
    expect(orgBDeal.duplicates.length).toBe(0);

    // and org B's check-duplicate probe must also leak nothing
    const probe = await request(app.getHttpServer())
      .get('/deals/check-duplicate?ein=55-5550001&name=Cross%20Tenant%20Bakery%20LLC')
      .set('Authorization', `Bearer ${tokenB}`)
      .expect(200);
    // org B's own just-created deal is excluded by id at create time, but the
    // probe (no excluded id) may match org B's OWN deal — never org A's.
    const matches = probe.body.duplicates as Array<{ dealId: string }>;
    for (const m of matches) {
      const row = await prisma.deal.findUnique({ where: { id: m.dealId } });
      expect(row!.orgId).toBe(seed.orgB.orgId);
    }
  });
});
