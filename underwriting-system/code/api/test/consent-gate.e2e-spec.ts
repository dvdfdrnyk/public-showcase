import { HttpStatus, ValidationPipe } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { AllExceptionsFilter } from '../src/common/all-exceptions.filter';

/**
 * Multi-file upload + type tagging + parse-job enqueue + consent HARD-BLOCK e2e
 * (Plan 10-06, Task 2 — req 4, T-10-27/28/29).
 *
 * Run against the live SUS DB on :5434 (explicit ephemeral SUS_DATABASE_URL —
 * project memory: NEVER unset / :5432 / :5433). Proves the STRUCTURAL,
 * server-side controls (a UI-only block is bypassable):
 *   - upload 3 statements + 1 application + 1 voided check + 1 consent: each is
 *     tagged by fileType and stored; each statement enqueues a parse_job (queued)
 *   - POST /deals/:id/send with NO consent artifact -> 403 (hard-block at the API)
 *   - upload a consent artifact -> POST /deals/:id/send passes the consent check
 *   - an upload over the env file-count cap -> 422 (DoS guard)
 *   - a non-PDF file -> rejected (only application/pdf accepted)
 *   - GET /parse-jobs/:id is org-scoped (cross-tenant id -> 403)
 */
describe('multi-file upload + consent hard-block (e2e)', () => {
  let app: INestApplication;
  let seed: {
    orgA: { orgId: string; dealId: string; rep: { email: string; password: string } };
    orgB: { orgId: string; dealId: string; rep: { email: string; password: string } };
  };

  // a minimal valid PDF byte payload (header + EOF marker)
  const PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n');

  async function login(email: string, password: string): Promise<string> {
    const res = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email, password })
      .expect(200);
    return res.body.token as string;
  }

  async function createDeal(token: string): Promise<string> {
    const res = await request(app.getHttpServer())
      .post('/deals')
      .set('Authorization', `Bearer ${token}`)
      .send({
        merchantName: 'Consent Test Owner',
        legalName: `Consent Co ${Date.now()}-${Math.random()}`,
        ein: '11-2223333',
        naics: '722511',
        state: 'NY',
        timeInBusinessMonths: 24,
        entityType: 'LLC',
      })
      .expect(201);
    return res.body.id as string;
  }

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.SUS_MAX_FILES = '5';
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

  it('upload tags each file by type, stores DealFile rows, enqueues a parse_job per statement', async () => {
    const token = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    const dealId = await createDeal(token);

    const res = await request(app.getHttpServer())
      .post(`/deals/${dealId}/files`)
      .set('Authorization', `Bearer ${token}`)
      .field('fileType', 'statement')
      .attach('files', PDF, { filename: 's1.pdf', contentType: 'application/pdf' })
      .attach('files', PDF, { filename: 's2.pdf', contentType: 'application/pdf' })
      .attach('files', PDF, { filename: 's3.pdf', contentType: 'application/pdf' })
      .expect(201);

    expect(res.body.files).toHaveLength(3);
    expect(
      (res.body.files as Array<{ fileType: string }>).every((f) => f.fileType === 'statement'),
    ).toBe(true);
    // one parse_job per statement (the row IS the queue, D-07)
    expect(res.body.parseJobs).toHaveLength(3);
    expect(
      (res.body.parseJobs as Array<{ status: string }>).every((j) => j.status === 'queued'),
    ).toBe(true);

    // a parse_job id resolves via the org-scoped status read
    const jobId = (res.body.parseJobs as Array<{ jobId: string }>)[0].jobId;
    const job = await request(app.getHttpServer())
      .get(`/parse-jobs/${jobId}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(job.body.status).toBe('queued');
  });

  it('non-statement file types are tagged and stored but enqueue NO parse_job', async () => {
    const token = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    const dealId = await createDeal(token);

    const res = await request(app.getHttpServer())
      .post(`/deals/${dealId}/files`)
      .set('Authorization', `Bearer ${token}`)
      .field('fileType', 'application')
      .attach('files', PDF, { filename: 'app.pdf', contentType: 'application/pdf' })
      .expect(201);
    expect(res.body.files).toHaveLength(1);
    expect(res.body.files[0].fileType).toBe('application');
    expect(res.body.parseJobs).toHaveLength(0);
  });

  it('POST /deals/:id/send with NO consent artifact -> 403 (hard-block at the API)', async () => {
    const token = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    const dealId = await createDeal(token);
    await request(app.getHttpServer())
      .post(`/deals/${dealId}/send`)
      .set('Authorization', `Bearer ${token}`)
      .send({})
      .expect(403);
  });

  it('uploading a consent artifact then POST /deals/:id/send passes the consent check', async () => {
    const token = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    const dealId = await createDeal(token);

    // upload the signed merchant-authorization artifact
    await request(app.getHttpServer())
      .post(`/deals/${dealId}/files`)
      .set('Authorization', `Bearer ${token}`)
      .field('fileType', 'consent')
      .attach('files', PDF, { filename: 'consent.pdf', contentType: 'application/pdf' })
      .expect(201);

    // now the consent gate passes (the actual package/send is 10-13)
    const sent = await request(app.getHttpServer())
      .post(`/deals/${dealId}/send`)
      .set('Authorization', `Bearer ${token}`)
      .send({})
      .expect(200);
    expect(sent.body.consentOk).toBe(true);
  });

  it('an upload over the env file-count cap -> 422 (DoS guard)', async () => {
    const token = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    const dealId = await createDeal(token);
    // SUS_MAX_FILES is 5 in this suite; attach 6
    const req = request(app.getHttpServer())
      .post(`/deals/${dealId}/files`)
      .set('Authorization', `Bearer ${token}`)
      .field('fileType', 'statement');
    for (let i = 0; i < 6; i++) {
      req.attach('files', PDF, { filename: `s${i}.pdf`, contentType: 'application/pdf' });
    }
    await req.expect(422);
  });

  it('a non-PDF file is rejected (only application/pdf accepted)', async () => {
    const token = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    const dealId = await createDeal(token);
    await request(app.getHttpServer())
      .post(`/deals/${dealId}/files`)
      .set('Authorization', `Bearer ${token}`)
      .field('fileType', 'statement')
      .attach('files', Buffer.from('not a pdf'), {
        filename: 'evil.exe',
        contentType: 'application/octet-stream',
      })
      .expect(422);
  });

  it('GET /parse-jobs/:id is org-scoped — a cross-tenant id -> 403', async () => {
    const tokenA = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    const dealId = await createDeal(tokenA);
    const up = await request(app.getHttpServer())
      .post(`/deals/${dealId}/files`)
      .set('Authorization', `Bearer ${tokenA}`)
      .field('fileType', 'statement')
      .attach('files', PDF, { filename: 's.pdf', contentType: 'application/pdf' })
      .expect(201);
    const jobId = (up.body.parseJobs as Array<{ jobId: string }>)[0].jobId;

    const tokenB = await login(seed.orgB.rep.email, seed.orgB.rep.password);
    await request(app.getHttpServer())
      .get(`/parse-jobs/${jobId}`)
      .set('Authorization', `Bearer ${tokenB}`)
      .expect(403);
  });

  it('uploading to another org deal -> 403 (cross-tenant, D-19)', async () => {
    const tokenA = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    await request(app.getHttpServer())
      .post(`/deals/${seed.orgB.dealId}/files`)
      .set('Authorization', `Bearer ${tokenA}`)
      .field('fileType', 'statement')
      .attach('files', PDF, { filename: 's.pdf', contentType: 'application/pdf' })
      .expect(403);
  });
});
