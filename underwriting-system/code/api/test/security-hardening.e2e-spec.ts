import { Test, type TestingModule } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { PrismaService } from '../src/prisma/prisma.service';
import { SUS_UPLOAD_ROOT } from '../src/deals/upload.config';

/**
 * The security review's end-to-end checks, against the live SUS DB, on an app built with the
 * SAME configureApp() main.ts uses (so helmet, the rate limiter, the body cap and CORS are the
 * production ones):
 *   - HTTP surface: security headers, no X-Powered-By, CORS allowlist, 413 body cap, 429 limiter;
 *   - auth: a deactivated user's live token stops working, a demotion applies on the next
 *     request, failed logins are throttled (429), an unknown email looks like a wrong password;
 *   - uploads: a fake PDF is refused by content sniffing and leaves nothing on disk, a rejected
 *     or cross-tenant upload leaves nothing on disk, a permanent delete removes the stored PDF;
 *   - no server path, worker id or parser detail in upload, package or parse-job responses.
 */

const PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n');
const ALLOWED_ORIGIN = 'http://allowed.test';

interface SeedOrg {
  orgId: string;
  dealId: string;
  rep: { email: string; password: string };
  admin: { email: string; password: string };
}

async function buildApp(env: Record<string, string>): Promise<NestExpressApplication> {
  Object.assign(process.env, env);
  const moduleRef: TestingModule = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({ bufferLogs: false });
  configureApp(app);
  await app.init();
  return app;
}

function storedFiles(orgId: string, dealId: string): string[] {
  const dir = join(
    SUS_UPLOAD_ROOT,
    orgId.replace(/[^a-zA-Z0-9_-]/g, '_'),
    dealId.replace(/[^a-zA-Z0-9_-]/g, '_'),
  );
  return existsSync(dir) ? readdirSync(dir) : [];
}

describe('security hardening (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let seed: { orgA: SeedOrg; orgB: SeedOrg };

  async function login(email: string, password: string): Promise<string> {
    const res = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email, password })
      .expect(200);
    return res.body.token as string;
  }

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    app = await buildApp({ SUS_CORS_ORIGINS: ALLOWED_ORIGIN });
    prisma = app.get(PrismaService);
    const res = await request(app.getHttpServer()).post('/dev/seed-two-orgs').expect(201);
    seed = res.body;
  });

  afterAll(async () => {
    await app?.close();
  });

  // ── HTTP surface ─────────────────────────────────────────────────────────────────────

  it('sends the helmet security headers and no X-Powered-By banner', async () => {
    const res = await request(app.getHttpServer()).get('/health').expect(200);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBeDefined();
    expect(res.headers['content-security-policy']).toBeDefined();
    expect(res.headers['strict-transport-security']).toBeDefined();
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('CORS answers only the allowlisted origin', async () => {
    const ok = await request(app.getHttpServer()).get('/health').set('Origin', ALLOWED_ORIGIN);
    expect(ok.headers['access-control-allow-origin']).toBe(ALLOWED_ORIGIN);
    expect(ok.headers['access-control-allow-credentials']).toBeUndefined();
    const evil = await request(app.getHttpServer()).get('/health').set('Origin', 'http://evil.test');
    expect(evil.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('a JSON body over the cap is refused with 413 and a sanitized body', async () => {
    const res = await request(app.getHttpServer())
      .post('/auth/login')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ email: 'a@example.test', password: 'x'.repeat(300 * 1024) }))
      .expect(413);
    expect(res.body).toEqual({
      error: 'payload_too_large',
      code: 'payload_too_large',
      message: 'The request payload is too large.',
    });
  });

  it('malformed JSON is a 400 with a sanitized body, not a 500', async () => {
    const res = await request(app.getHttpServer())
      .post('/auth/login')
      .set('Content-Type', 'application/json')
      .send('{"email": "a@example.test", "password": ')
      .expect(400);
    expect(res.body).toEqual({
      error: 'bad_request',
      code: 'bad_request',
      message: 'The request was invalid.',
    });
  });

  // ── auth ─────────────────────────────────────────────────────────────────────────────

  it('a deactivated user is locked out at once, even with a token issued before', async () => {
    const admin = await login(seed.orgA.admin.email, seed.orgA.admin.password);
    const email = `sec.deactivate.${Date.now()}@example.test`;
    const password = 'sec-deactivate-pw-1234';
    const invited = await request(app.getHttpServer())
      .post('/team/invite')
      .set('Authorization', `Bearer ${admin}`)
      .send({ email, password, role: 'rep' })
      .expect(201);
    const token = await login(email, password);
    await request(app.getHttpServer())
      .get('/deals')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    await request(app.getHttpServer())
      .patch(`/team/${invited.body.id}/deactivate`)
      .set('Authorization', `Bearer ${admin}`)
      .expect(200);

    await request(app.getHttpServer())
      .get('/deals')
      .set('Authorization', `Bearer ${token}`)
      .expect(401);
  });

  it('a demoted admin loses admin rights on the next request', async () => {
    const admin = await login(seed.orgA.admin.email, seed.orgA.admin.password);
    const email = `sec.demote.${Date.now()}@example.test`;
    const password = 'sec-demote-pw-1234';
    const invited = await request(app.getHttpServer())
      .post('/team/invite')
      .set('Authorization', `Bearer ${admin}`)
      .send({ email, password, role: 'admin' })
      .expect(201);
    const token = await login(email, password);
    await request(app.getHttpServer())
      .get('/dev/admin-only')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    await request(app.getHttpServer())
      .patch(`/team/${invited.body.id}/role`)
      .set('Authorization', `Bearer ${admin}`)
      .send({ role: 'rep' })
      .expect(200);

    await request(app.getHttpServer())
      .get('/dev/admin-only')
      .set('Authorization', `Bearer ${token}`)
      .expect(403);
  });

  it('an unknown email and a wrong password get the same 401', async () => {
    const unknown = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: `nobody.${Date.now()}@example.test`, password: 'whatever-pw' })
      .expect(401);
    const wrong = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: seed.orgB.admin.email, password: 'wrong-password' })
      .expect(401);
    expect(unknown.body).toEqual(wrong.body);
  });

  it('failed logins are throttled: after 10 failures even the right password gets 429', async () => {
    const { email, password } = seed.orgB.rep;
    for (let i = 0; i < 10; i++) {
      await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email, password: `wrong-${i}` })
        .expect(401);
    }
    const blocked = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email, password })
      .expect(429);
    expect(blocked.body.code).toBe('rate_limited');
    // Another account from the same client is not locked out by this one.
    await login(seed.orgA.rep.email, seed.orgA.rep.password);
  });

  // ── uploads ──────────────────────────────────────────────────────────────────────────

  it('a file declared as a PDF that is not one is refused (422) and leaves nothing behind', async () => {
    const token = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    const before = storedFiles(seed.orgA.orgId, seed.orgA.dealId);
    const rowsBefore = await prisma.dealFile.count({ where: { dealId: seed.orgA.dealId } });
    await request(app.getHttpServer())
      .post(`/deals/${seed.orgA.dealId}/files`)
      .set('Authorization', `Bearer ${token}`)
      .field('fileType', 'statement')
      .attach('files', PDF, { filename: 'real.pdf', contentType: 'application/pdf' })
      .attach('files', Buffer.from('<html><script>alert(1)</script></html>'), {
        filename: 'statement.pdf',
        contentType: 'application/pdf',
      })
      .expect(422);
    expect(storedFiles(seed.orgA.orgId, seed.orgA.dealId)).toEqual(before);
    expect(await prisma.dealFile.count({ where: { dealId: seed.orgA.dealId } })).toBe(rowsBefore);
  });

  it('an upload refused after storage (bad fileType, cross-tenant deal) leaves nothing behind', async () => {
    const token = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    const ownBefore = storedFiles(seed.orgA.orgId, seed.orgA.dealId);
    await request(app.getHttpServer())
      .post(`/deals/${seed.orgA.dealId}/files`)
      .set('Authorization', `Bearer ${token}`)
      .field('fileType', 'not-a-type')
      .attach('files', PDF, { filename: 's.pdf', contentType: 'application/pdf' })
      .expect(422);
    expect(storedFiles(seed.orgA.orgId, seed.orgA.dealId)).toEqual(ownBefore);

    // Multer stores under the CALLER's org with the target deal id; the 403 must clean it up.
    const crossBefore = storedFiles(seed.orgA.orgId, seed.orgB.dealId);
    await request(app.getHttpServer())
      .post(`/deals/${seed.orgB.dealId}/files`)
      .set('Authorization', `Bearer ${token}`)
      .field('fileType', 'statement')
      .attach('files', PDF, { filename: 's.pdf', contentType: 'application/pdf' })
      .expect(403);
    expect(storedFiles(seed.orgA.orgId, seed.orgB.dealId)).toEqual(crossBefore);
  });

  it('responses carry no server path, worker id or parser detail; a permanent delete removes the PDF', async () => {
    const token = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    const up = await request(app.getHttpServer())
      .post(`/deals/${seed.orgA.dealId}/files`)
      .set('Authorization', `Bearer ${token}`)
      .field('fileType', 'statement')
      .attach('files', PDF, { filename: 's.pdf', contentType: 'application/pdf' })
      .expect(201);
    expect(JSON.stringify(up.body)).not.toContain(SUS_UPLOAD_ROOT);
    const fileId = (up.body.files as Array<{ id: string }>)[0].id;
    const jobId = (up.body.parseJobs as Array<{ jobId: string }>)[0].jobId;

    const job = await request(app.getHttpServer())
      .get(`/parse-jobs/${jobId}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(job.body.status).toBe('queued');
    for (const key of ['workerId', 'warnings', 'visibleAt', 'resourceProxy', 'orgId']) {
      expect(job.body).not.toHaveProperty(key);
    }

    const row = await prisma.dealFile.findFirst({ where: { id: fileId } });
    expect(existsSync(row!.path)).toBe(true);
    await request(app.getHttpServer())
      .delete(`/deals/${seed.orgA.dealId}/files/${fileId}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(existsSync(row!.path)).toBe(false);
  });
});

describe('per-client rate limit (e2e)', () => {
  let app: NestExpressApplication;
  const saved = process.env.SUS_RATE_LIMIT_MAX;

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    app = await buildApp({ SUS_RATE_LIMIT_MAX: '5', SUS_CORS_ORIGINS: ALLOWED_ORIGIN });
  });

  afterAll(async () => {
    if (saved === undefined) delete process.env.SUS_RATE_LIMIT_MAX;
    else process.env.SUS_RATE_LIMIT_MAX = saved;
    await app?.close();
  });

  it('answers 429 with Retry-After past the limit and never limits the healthcheck', async () => {
    for (let i = 0; i < 5; i++) {
      await request(app.getHttpServer()).get('/deals').expect(401);
    }
    const limited = await request(app.getHttpServer()).get('/deals').expect(429);
    expect(limited.headers['retry-after']).toBeDefined();
    expect(limited.body.code).toBe('rate_limited');
    await request(app.getHttpServer()).get('/health').expect(200);
  });
});
