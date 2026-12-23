import { HttpStatus, ValidationPipe } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { AllExceptionsFilter } from '../src/common/all-exceptions.filter';

/**
 * Cross-tenant isolation e2e (Plan 10-04, Task 2 — req 1, D-19, T-10-13).
 *
 * The headline tenancy invariant: a query issued in org A's context can NEVER
 * return org B's rows. Proven against the live SUS DB on :5434 (explicit ephemeral
 * SUS_DATABASE_URL — project memory: NEVER unset / :5432 / :5433):
 *   - seed two orgs (A + B), each with a rep + admin + one deal
 *   - org A's rep reading org A's OWN deal -> 200
 *   - org A's rep reading org B's deal by id -> 403 (findOwned -> null ->
 *     notFoundOrForbidden; not-found and not-yours are indistinguishable)
 *   - org B's rep reading org B's OWN deal -> 200 (the inverse)
 */
describe('cross-tenant isolation (e2e)', () => {
  let app: INestApplication;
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

    const res = await request(app.getHttpServer())
      .post('/dev/seed-two-orgs')
      .expect(201);
    seed = res.body;
  });

  afterAll(async () => {
    await app?.close();
  });

  it('org A rep can read org A own deal -> 200', async () => {
    const token = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    const res = await request(app.getHttpServer())
      .get(`/dev/deals/${seed.orgA.dealId}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(res.body.id).toBe(seed.orgA.dealId);
    expect(res.body.orgId).toBe(seed.orgA.orgId);
  });

  it('org A rep reading org B deal by id -> 403 (cross-tenant blocked)', async () => {
    const token = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    await request(app.getHttpServer())
      .get(`/dev/deals/${seed.orgB.dealId}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(403);
  });

  it('org B rep can read org B own deal -> 200 (inverse)', async () => {
    const token = await login(seed.orgB.rep.email, seed.orgB.rep.password);
    const res = await request(app.getHttpServer())
      .get(`/dev/deals/${seed.orgB.dealId}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(res.body.id).toBe(seed.orgB.dealId);
    expect(res.body.orgId).toBe(seed.orgB.orgId);
  });

  it('org B rep reading org A deal by id -> 403 (cross-tenant blocked, inverse)', async () => {
    const token = await login(seed.orgB.rep.email, seed.orgB.rep.password);
    await request(app.getHttpServer())
      .get(`/dev/deals/${seed.orgA.dealId}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(403);
  });
});
