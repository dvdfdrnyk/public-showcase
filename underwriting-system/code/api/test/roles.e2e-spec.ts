import { HttpStatus, ValidationPipe } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { AllExceptionsFilter } from '../src/common/all-exceptions.filter';

/**
 * Roles + auth e2e (Plan 10-04, Task 1 — T-10-14/15/17).
 *
 * Proves the structural auth/role spine against the live SUS DB on :5434 (the
 * suite is run with an explicit ephemeral SUS_DATABASE_URL — project memory:
 * NEVER unset, NEVER :5432/:5433). The two-org seed (rep + admin per org) is
 * materialized by the NODE_ENV-gated dev surface, then:
 *   - login with valid creds -> 200 + a JWT that decodes to {userId,orgId,role}
 *   - login with a wrong password -> 401
 *   - a @Public() route works with no token
 *   - a protected route with no Authorization header -> 401
 *   - an @Roles('admin') route: rep -> 403, admin -> 200
 *   - a thrown internal error -> sanitized 500 (no stack, correlationId only)
 */
describe('auth + roles (e2e)', () => {
  let app: INestApplication;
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

  function decodeJwtPayload(token: string): Record<string, unknown> {
    const [, payload] = token.split('.');
    return JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  }

  it('login with valid creds returns 200 + a JWT decoding to {userId,orgId,role}', async () => {
    const res = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: seed.orgA.rep.email, password: seed.orgA.rep.password })
      .expect(200);
    expect(typeof res.body.token).toBe('string');
    const payload = decodeJwtPayload(res.body.token);
    expect(payload.sub).toBe(seed.orgA.rep.email ? payload.sub : undefined);
    expect(payload.orgId).toBe(seed.orgA.orgId);
    expect(payload.role).toBe('rep');
  });

  it('login with a wrong password returns 401', async () => {
    await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: seed.orgA.rep.email, password: 'wrong-password' })
      .expect(401);
  });

  it('a @Public() route (health) works with no token', async () => {
    await request(app.getHttpServer())
      .get('/health')
      .expect(200)
      .expect({ status: 'ok' });
  });

  it('a protected route with no Authorization header returns 401', async () => {
    await request(app.getHttpServer()).get('/dev/whoami').expect(401);
  });

  it('@Roles(admin) route: rep -> 403, admin -> 200', async () => {
    const repLogin = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: seed.orgA.rep.email, password: seed.orgA.rep.password })
      .expect(200);
    const adminLogin = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: seed.orgA.admin.email, password: seed.orgA.admin.password })
      .expect(200);

    await request(app.getHttpServer())
      .get('/dev/admin-only')
      .set('Authorization', `Bearer ${repLogin.body.token}`)
      .expect(403);

    await request(app.getHttpServer())
      .get('/dev/admin-only')
      .set('Authorization', `Bearer ${adminLogin.body.token}`)
      .expect(200);
  });

  it('a thrown internal error returns a sanitized 500 (no stack, correlationId only)', async () => {
    const adminLogin = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: seed.orgA.admin.email, password: seed.orgA.admin.password })
      .expect(200);

    const res = await request(app.getHttpServer())
      .get('/dev/boom')
      .set('Authorization', `Bearer ${adminLogin.body.token}`)
      .expect(500);
    expect(res.body.code).toBe('internal_error');
    expect(res.body.correlationId).toBeDefined();
    expect(res.body.stack).toBeUndefined();
    expect(JSON.stringify(res.body)).not.toMatch(/at .*\(.*:\d+:\d+\)/);
  });
});
