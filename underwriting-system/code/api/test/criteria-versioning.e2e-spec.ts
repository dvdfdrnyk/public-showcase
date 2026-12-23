import { HttpStatus, ValidationPipe } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { AllExceptionsFilter } from '../src/common/all-exceptions.filter';
import { PrismaService } from '../src/prisma/prisma.service';

/**
 * Criteria versioning e2e (Plan 10-10, Task 2 — req 9, T-10-46/47).
 *
 * Proves the new-row-per-edit versioning against the live SUS DB on :5434
 * (explicit ephemeral SUS_DATABASE_URL — project memory: NEVER unset / :5432 /
 * :5433):
 *   - first PUT /lenders/:id/criteria -> version 1 with an effectiveAt
 *   - a second PUT (an edit) -> version 2; version 1 is STILL retrievable (the
 *     prior row is immutable + retained — req 9 change history; T-10-46)
 *   - GET /lenders/:id/criteria (active) returns v2 (latest by effectiveAt)
 *   - GET /lenders/:id/criteria/history returns [v1, v2] org-scoped
 *   - a rep PUT criteria -> 403 (criteria mutation is admin-only, T-10-45)
 *   - cross-tenant criteria read/write -> 403 (org-scoped, T-10-47)
 *
 * CLEANUP: deletes every lender + criteria row it created (the two seed orgs) in
 * afterAll so the shared :5434 DB leaks ZERO rows (the 10-05 pollution lesson).
 */
const SEED_ORG_IDS = ['org_aaaa1111', 'org_bbbb2222'];

const criteriaV1 = {
  minMonthlyRevenue: 50000,
  minTimeInBusinessMonths: 6,
  ficoFloor: 580,
  restrictedIndustries: ['722511'],
  restrictedStates: ['CA'],
  maxExistingPositions: 1,
  positionAppetite: 1,
  maxNegativeDays: 5,
  nsfTolerance: 3,
  advanceSizeMin: 10000,
  advanceSizeMax: 150000,
  minAverageDailyBalance: 8000,
  advanceMultiple: 1.0,
};

// The EDIT: higher revenue floor + tighter positions (a real criteria tightening).
const criteriaV2 = {
  ...criteriaV1,
  minMonthlyRevenue: 100000,
  maxExistingPositions: 0,
  positionAppetite: 2,
};

describe('lender criteria versioning (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let seed: {
    orgA: {
      orgId: string;
      rep: { email: string; password: string };
      admin: { email: string; password: string };
    };
    orgB: {
      orgId: string;
      rep: { email: string; password: string };
      admin: { email: string; password: string };
    };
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

    const res = await request(app.getHttpServer())
      .post('/dev/seed-two-orgs')
      .expect(201);
    seed = res.body;
  });

  afterAll(async () => {
    await prisma.lenderCriteriaVersion.deleteMany({
      where: { orgId: { in: SEED_ORG_IDS } },
    });
    await prisma.lender.deleteMany({ where: { orgId: { in: SEED_ORG_IDS } } });
    await app?.close();
  });

  it('first save -> v1; edit -> v2 with v1 retained; active=v2; history=[v1,v2]', async () => {
    const admin = await login(seed.orgA.admin.email, seed.orgA.admin.password);
    const lenderId = await createLender(admin, 'Versioned Funding LLC');

    // first save -> version 1
    const v1 = await request(app.getHttpServer())
      .put(`/lenders/${lenderId}/criteria`)
      .set('Authorization', `Bearer ${admin}`)
      .send({ criteria: criteriaV1 })
      .expect(200);
    expect(v1.body.version).toBe(1);
    expect(v1.body.effectiveAt).toBeDefined();
    expect(v1.body.criteria.minMonthlyRevenue).toBe(50000);
    const v1Id = v1.body.id as string;

    // edit -> version 2 (a NEW row; the prior is untouched)
    const v2 = await request(app.getHttpServer())
      .put(`/lenders/${lenderId}/criteria`)
      .set('Authorization', `Bearer ${admin}`)
      .send({ criteria: criteriaV2 })
      .expect(200);
    expect(v2.body.version).toBe(2);
    expect(v2.body.criteria.minMonthlyRevenue).toBe(100000);
    expect(v2.body.criteria.positionAppetite).toBe(2);
    expect(v2.body.id).not.toBe(v1Id);

    // version 1 is STILL retrievable in the history (immutable + retained, T-10-46)
    const history = await request(app.getHttpServer())
      .get(`/lenders/${lenderId}/criteria/history`)
      .set('Authorization', `Bearer ${admin}`)
      .expect(200);
    const rows = history.body as Array<{ id: string; version: number; criteria: { minMonthlyRevenue: number } }>;
    expect(rows.map((r) => r.version)).toEqual([1, 2]);
    const retainedV1 = rows.find((r) => r.version === 1)!;
    expect(retainedV1.id).toBe(v1Id);
    expect(retainedV1.criteria.minMonthlyRevenue).toBe(50000); // UNCHANGED

    // active criteria = latest (v2), returned in the FE LenderCriteria view shape (flat fields +
    // advanceRange tuple + positionAppetite as a readable string, mapped by toCriteriaView).
    const active = await request(app.getHttpServer())
      .get(`/lenders/${lenderId}/criteria`)
      .set('Authorization', `Bearer ${admin}`)
      .expect(200);
    expect(active.body.lenderId).toBe(lenderId);
    expect(active.body.minMonthlyRevenue).toBe(100000); // v2 value proves latest-by-effectiveAt
    expect(active.body.positionAppetite).toBe('1st to 2nd'); // engine 2 -> readable label
  });

  it('a saved criteria version carries default weights (D-13) when omitted', async () => {
    const admin = await login(seed.orgA.admin.email, seed.orgA.admin.password);
    const lenderId = await createLender(admin, 'Default Weights Lender');
    const saved = await request(app.getHttpServer())
      .put(`/lenders/${lenderId}/criteria`)
      .set('Authorization', `Bearer ${admin}`)
      .send({ criteria: criteriaV1 })
      .expect(200);
    expect(saved.body.weights).toBeDefined();
    expect(saved.body.weights.revenue).toBeGreaterThan(0);
  });

  it('a rep PUT criteria -> 403 (criteria mutation is admin-only, T-10-45)', async () => {
    const admin = await login(seed.orgA.admin.email, seed.orgA.admin.password);
    const rep = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    const lenderId = await createLender(admin, 'Rep Cannot Edit Criteria');
    await request(app.getHttpServer())
      .put(`/lenders/${lenderId}/criteria`)
      .set('Authorization', `Bearer ${rep}`)
      .send({ criteria: criteriaV1 })
      .expect(403);
  });

  it('a rep CAN read active criteria + history (read is not admin-gated)', async () => {
    const admin = await login(seed.orgA.admin.email, seed.orgA.admin.password);
    const rep = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    const lenderId = await createLender(admin, 'Rep Reads Criteria');
    await request(app.getHttpServer())
      .put(`/lenders/${lenderId}/criteria`)
      .set('Authorization', `Bearer ${admin}`)
      .send({ criteria: criteriaV1 })
      .expect(200);
    await request(app.getHttpServer())
      .get(`/lenders/${lenderId}/criteria`)
      .set('Authorization', `Bearer ${rep}`)
      .expect(200);
    await request(app.getHttpServer())
      .get(`/lenders/${lenderId}/criteria/history`)
      .set('Authorization', `Bearer ${rep}`)
      .expect(200);
  });

  it('cross-tenant criteria write/read -> 403; history is org-scoped (T-10-47)', async () => {
    const adminB = await login(seed.orgB.admin.email, seed.orgB.admin.password);
    const lenderB = await createLender(adminB, 'Org B Criteria Lender');
    await request(app.getHttpServer())
      .put(`/lenders/${lenderB}/criteria`)
      .set('Authorization', `Bearer ${adminB}`)
      .send({ criteria: criteriaV1 })
      .expect(200);

    const adminA = await login(seed.orgA.admin.email, seed.orgA.admin.password);
    // org A cannot WRITE org B's lender criteria
    await request(app.getHttpServer())
      .put(`/lenders/${lenderB}/criteria`)
      .set('Authorization', `Bearer ${adminA}`)
      .send({ criteria: criteriaV2 })
      .expect(403);
    // org A cannot READ org B's active criteria
    await request(app.getHttpServer())
      .get(`/lenders/${lenderB}/criteria`)
      .set('Authorization', `Bearer ${adminA}`)
      .expect(403);
    // org A cannot READ org B's criteria history
    await request(app.getHttpServer())
      .get(`/lenders/${lenderB}/criteria/history`)
      .set('Authorization', `Bearer ${adminA}`)
      .expect(403);
  });
});
