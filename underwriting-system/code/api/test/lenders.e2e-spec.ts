import { HttpStatus, ValidationPipe } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { AllExceptionsFilter } from '../src/common/all-exceptions.filter';
import { PrismaService } from '../src/prisma/prisma.service';

/**
 * Lender CRUD + structured criteria questionnaire + admin gating e2e (Plan 10-10,
 * Task 1 — req 9, req 2/3, D-17, T-10-45/47).
 *
 * Proves the lender-management spine against the live SUS DB on :5434 (explicit
 * ephemeral SUS_DATABASE_URL — project memory: NEVER unset / :5432 / :5433):
 *   - admin POST /lenders -> 201, status defaults active, org-scoped, in the list
 *   - rep POST /lenders -> 403 (lender mutation is admin-only, T-10-45)
 *   - admin PATCH status active->paused->active works
 *   - POST /lenders with full structured criteria persists criteria version 1
 *   - invalid criteria (positionAppetite out of 1st-3rd) -> 422 (D-17 closed set)
 *   - GET /lenders/:id for another org's lender -> 403 (org-scoped, D-19/T-10-47)
 *
 * CLEANUP: the dev seed's clearSeed only drops deals/users/orgs for the two seed
 * orgs, NOT lenders/criteria. This suite deletes every lender + criteria row it
 * created (scoped to the two seed orgs) in afterAll so the shared :5434 DB leaks
 * ZERO rows (the 10-05 shared-DB pollution lesson).
 */
const SEED_ORG_IDS = ['org_aaaa1111', 'org_bbbb2222'];

const fullCriteria = {
  minMonthlyRevenue: 75000,
  minTimeInBusinessMonths: 12,
  ficoFloor: 600,
  restrictedIndustries: ['722511', '7132'],
  restrictedStates: ['CA', 'NV'],
  maxExistingPositions: 2,
  positionAppetite: 1,
  maxNegativeDays: 3,
  nsfTolerance: 2,
  advanceSizeMin: 25000,
  advanceSizeMax: 250000,
  minAverageDailyBalance: 15000,
  advanceMultiple: 1.0,
};

describe('lenders CRUD + structured criteria + admin gating (e2e)', () => {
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
    // Zero-leak cleanup: drop every lender + criteria row for the two seed orgs.
    await prisma.lenderCriteriaVersion.deleteMany({
      where: { orgId: { in: SEED_ORG_IDS } },
    });
    await prisma.lender.deleteMany({ where: { orgId: { in: SEED_ORG_IDS } } });
    await app?.close();
  });

  it('admin POST /lenders -> 201, status defaults active, org-scoped, appears in list', async () => {
    const token = await login(seed.orgA.admin.email, seed.orgA.admin.password);
    const created = await request(app.getHttpServer())
      .post('/lenders')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Atlas Capital Partners' })
      .expect(201);
    expect(created.body.id).toBeDefined();
    expect(created.body.status).toBe('active');
    expect(created.body.orgId).toBe(seed.orgA.orgId);
    expect(created.body.name).toBe('Atlas Capital Partners');

    const list = await request(app.getHttpServer())
      .get('/lenders')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    // GET /lenders now returns the FE LendersView { lenders: LenderRow[], criteria } shape.
    const body = list.body as {
      lenders: Array<{ id: string; name: string; status: string; criteriaVersion: number }>;
      criteria: { lenderId: string };
    };
    const ids = body.lenders.map((l) => l.id);
    expect(ids).toContain(created.body.id);
    // the criteria set is present (default when the first lender has no criteria version yet).
    expect(body.criteria).toBeDefined();
    // each LenderRow carries the FE display fields.
    const createdRow = body.lenders.find((l) => l.id === created.body.id)!;
    expect(createdRow.name).toBe('Atlas Capital Partners');
    expect(createdRow.status).toBe('active');
    expect(typeof createdRow.criteriaVersion).toBe('number');
  });

  it('rep POST /lenders -> 403 (lender mutation is admin-only, T-10-45)', async () => {
    const repToken = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    await request(app.getHttpServer())
      .post('/lenders')
      .set('Authorization', `Bearer ${repToken}`)
      .send({ name: 'Rep Should Not Create This' })
      .expect(403);
  });

  it('a rep CAN list + read lenders (read is not admin-gated)', async () => {
    const repToken = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    await request(app.getHttpServer())
      .get('/lenders')
      .set('Authorization', `Bearer ${repToken}`)
      .expect(200);
  });

  it('admin PATCH status: active -> paused -> active', async () => {
    const token = await login(seed.orgA.admin.email, seed.orgA.admin.password);
    const created = await request(app.getHttpServer())
      .post('/lenders')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Larkmoor Funding Group' })
      .expect(201);

    const paused = await request(app.getHttpServer())
      .patch(`/lenders/${created.body.id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ status: 'paused' })
      .expect(200);
    expect(paused.body.status).toBe('paused');

    const reactivated = await request(app.getHttpServer())
      .patch(`/lenders/${created.body.id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ status: 'active' })
      .expect(200);
    expect(reactivated.body.status).toBe('active');
  });

  it('affinity defaults to none on create, is settable on create, and is PATCHable (D-13/D-14)', async () => {
    const token = await login(seed.orgA.admin.email, seed.orgA.admin.password);

    // Default: omitting affinity -> 'none' (the Lender model @default).
    const plain = await request(app.getHttpServer())
      .post('/lenders')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Default Affinity LLC' })
      .expect(201);
    expect(plain.body.affinity).toBe('none');

    // Set on create.
    const strong = await request(app.getHttpServer())
      .post('/lenders')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Strong Affinity LLC', affinity: 'strong' })
      .expect(201);
    expect(strong.body.affinity).toBe('strong');

    // PATCH affinity none -> preferred (status untouched).
    const patched = await request(app.getHttpServer())
      .patch(`/lenders/${plain.body.id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ affinity: 'preferred' })
      .expect(200);
    expect(patched.body.affinity).toBe('preferred');
    expect(patched.body.status).toBe('active'); // unchanged

    // An invalid affinity tier -> 422 (closed set, validated at the edge).
    await request(app.getHttpServer())
      .post('/lenders')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Bad Affinity LLC', affinity: 'bff' })
      .expect(422);
  });

  it('rep PATCH status -> 403 (admin-only)', async () => {
    const adminToken = await login(seed.orgA.admin.email, seed.orgA.admin.password);
    const repToken = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    const created = await request(app.getHttpServer())
      .post('/lenders')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Rep Cannot Pause Me' })
      .expect(201);
    await request(app.getHttpServer())
      .patch(`/lenders/${created.body.id}`)
      .set('Authorization', `Bearer ${repToken}`)
      .send({ status: 'paused' })
      .expect(403);
  });

  it('creating a lender then saving full structured criteria persists version 1', async () => {
    const token = await login(seed.orgA.admin.email, seed.orgA.admin.password);
    const created = await request(app.getHttpServer())
      .post('/lenders')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Cornerstone Advance Co' })
      .expect(201);

    const saved = await request(app.getHttpServer())
      .put(`/lenders/${created.body.id}/criteria`)
      .set('Authorization', `Bearer ${token}`)
      .send({ criteria: fullCriteria })
      .expect(200);
    expect(saved.body.version).toBe(1);
    expect(saved.body.lenderId).toBe(created.body.id);
    expect(saved.body.effectiveAt).toBeDefined();
    expect(saved.body.criteria.minMonthlyRevenue).toBe(75000);
    expect(saved.body.criteria.positionAppetite).toBe(1);
    expect(saved.body.criteria.restrictedIndustries).toEqual(['722511', '7132']);
  });

  it('invalid criteria (positionAppetite out of 1st-3rd) -> 422', async () => {
    const token = await login(seed.orgA.admin.email, seed.orgA.admin.password);
    const created = await request(app.getHttpServer())
      .post('/lenders')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Bad Criteria Lender' })
      .expect(201);
    await request(app.getHttpServer())
      .put(`/lenders/${created.body.id}/criteria`)
      .set('Authorization', `Bearer ${token}`)
      .send({ criteria: { ...fullCriteria, positionAppetite: 4 } })
      .expect(422);
  });

  it('invalid criteria (negative minMonthlyRevenue) -> 422', async () => {
    const token = await login(seed.orgA.admin.email, seed.orgA.admin.password);
    const created = await request(app.getHttpServer())
      .post('/lenders')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Negative Revenue Lender' })
      .expect(201);
    await request(app.getHttpServer())
      .put(`/lenders/${created.body.id}/criteria`)
      .set('Authorization', `Bearer ${token}`)
      .send({ criteria: { ...fullCriteria, minMonthlyRevenue: -1 } })
      .expect(422);
  });

  it('invalid criteria (bad restrictedStates code) -> 422', async () => {
    const token = await login(seed.orgA.admin.email, seed.orgA.admin.password);
    const created = await request(app.getHttpServer())
      .post('/lenders')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Bad State Lender' })
      .expect(201);
    await request(app.getHttpServer())
      .put(`/lenders/${created.body.id}/criteria`)
      .set('Authorization', `Bearer ${token}`)
      .send({ criteria: { ...fullCriteria, restrictedStates: ['ZZ'] } })
      .expect(422);
  });

  it('GET /lenders/:id for another org lender -> 403 (org-scoped, T-10-47)', async () => {
    const adminB = await login(seed.orgB.admin.email, seed.orgB.admin.password);
    const created = await request(app.getHttpServer())
      .post('/lenders')
      .set('Authorization', `Bearer ${adminB}`)
      .send({ name: 'Org B Private Lender' })
      .expect(201);

    const adminA = await login(seed.orgA.admin.email, seed.orgA.admin.password);
    await request(app.getHttpServer())
      .get(`/lenders/${created.body.id}`)
      .set('Authorization', `Bearer ${adminA}`)
      .expect(403);
  });

  it('PATCH another org lender -> 403 (cross-tenant write, T-10-47)', async () => {
    const adminB = await login(seed.orgB.admin.email, seed.orgB.admin.password);
    const created = await request(app.getHttpServer())
      .post('/lenders')
      .set('Authorization', `Bearer ${adminB}`)
      .send({ name: 'Org B Untouchable' })
      .expect(201);

    const adminA = await login(seed.orgA.admin.email, seed.orgA.admin.password);
    await request(app.getHttpServer())
      .patch(`/lenders/${created.body.id}`)
      .set('Authorization', `Bearer ${adminA}`)
      .send({ status: 'paused' })
      .expect(403);
  });
});
