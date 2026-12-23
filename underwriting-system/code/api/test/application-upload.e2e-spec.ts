import { HttpStatus, ValidationPipe } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { AllExceptionsFilter } from '../src/common/all-exceptions.filter';

/**
 * Application parse-at-upload e2e (the merchant-application parser, session-bound PII).
 *
 * Proves POST /deals/:id/files with fileType='application' against the live SUS DB on :5434
 * (explicit ephemeral SUS_DATABASE_URL=...sus_e2e — project memory: NEVER unset / :5434/sus, since
 * /dev/seed-two-orgs clears+reseeds the demo orgs). Uses the COMMITTED synthetic demo application
 * (tools/make_demo_applications.py output; fake 900-xx SSNs — non-PII, D-23):
 *   - the upload PARSES synchronously; the response carries applications[].sensitiveOwners
 *     (ssn/dob/home) TRANSIENTLY for in-session use;
 *   - the NON-sensitive fields auto-fill record_details (GET /deals/:id/record reflects them);
 *   - the sensitive three are NEVER persisted: GET record returns them empty + sensitiveOwnerData
 *     {available:false} (the "re-upload to view" note), and the ssn never appears in the DB read;
 *   - the parse OUTCOME is persisted as a terminal parse_job, so a later GET /deals/:id snapshot
 *     reflects the application file's status: a clean parse -> 'complete', a failed parse ->
 *     'needs_review' (the recoverable re-upload / manual-entry state) instead of a blanket 'complete';
 *   - an unparseable application (a non-form PDF) -> applications[].needsAttention, upload still 201.
 */
describe('application parse-at-upload (e2e)', () => {
  let app: INestApplication;
  let seed: {
    orgA: { orgId: string; dealId: string; rep: { email: string; password: string } };
  };

  const DEMO_APP = join(
    __dirname, '..', '..', 'backend', 'tools', 'demo-applications', 'summit-ridge-cafe_application.pdf',
  );
  // A syntactically-minimal PDF with no extractable text layer -> the parser routes it to needs_attention.
  const STUB_PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n');

  async function login(email: string, password: string): Promise<string> {
    const res = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email, password })
      .expect(200);
    return res.body.token as string;
  }

  // DELIBERATELY stale/distinct intake values, so the test can prove the application OVERRODE them.
  async function createDeal(token: string): Promise<string> {
    const res = await request(app.getHttpServer())
      .post('/deals')
      .set('Authorization', `Bearer ${token}`)
      .send({
        merchantName: 'Intake Owner',
        legalName: 'Stale Intake Name LLC',
        ein: '11-1111111',
        naics: '999999',
        state: 'NY',
        timeInBusinessMonths: 12,
        entityType: 'Partnership',
      })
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
    const res = await request(app.getHttpServer()).post('/dev/seed-two-orgs').expect(201);
    seed = res.body;
  });

  afterAll(async () => {
    await app?.close();
  });

  it('parses a demo application on upload: non-sensitive auto-fills record_details; sensitive surface transiently only', async () => {
    const token = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    const id = await createDeal(token);

    const upload = await request(app.getHttpServer())
      .post(`/deals/${id}/files`)
      .set('Authorization', `Bearer ${token}`)
      .field('fileType', 'application')
      .attach('files', readFileSync(DEMO_APP), {
        filename: 'application.pdf',
        contentType: 'application/pdf',
      })
      .expect(201);

    // The upload response carries the parsed result, incl. the TRANSIENT sensitive owner fields.
    expect(upload.body.fileType).toBe('application');
    expect(Array.isArray(upload.body.applications)).toBe(true);
    const parsed = upload.body.applications[0];
    expect(parsed.ok).toBe(true);
    expect(parsed.variantId).toBe('standard-v1');
    expect(parsed.sensitiveOwners).toHaveLength(1);
    expect(parsed.sensitiveOwners[0].ssn).toMatch(/^900-/); // synthetic, never-issued range
    expect(parsed.sensitiveOwners[0].dateOfBirth).toBe('1984-06-22');
    expect(parsed.sensitiveOwners[0].homeAddress).toContain('Maple Crest');

    // The full FE-shaped autofill payload (the Merchant Profile fills its form from this in-session).
    expect(parsed.autofill.business.legalName).toBe('Summit Ridge Cafe LLC');
    expect(parsed.autofill.business.entityType).toBe('LLC');
    expect(parsed.autofill.business.requestedAmount).toBe('75000.00');
    expect(parsed.autofill.owners[0].firstName).toBe('Dana');
    expect(parsed.autofill.owners[0].ssn).toBe('900-12-4471'); // transient — surfaced, never persisted
    expect(parsed.autofill.owners[0].homeAddress).toContain('Maple Crest');

    // GET record: the NON-sensitive fields persisted (auto-fill); the sensitive three are EMPTY.
    const rec = await request(app.getHttpServer())
      .get(`/deals/${id}/record`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(rec.body.business.businessStartDate).toBe('2019-03-14');
    expect(rec.body.business.requestedAmount).toBe('75000.00');
    expect(rec.body.business.city).toBe('Burlington');
    expect(rec.body.owners[0].firstName).toBe('Dana');
    expect(rec.body.owners[0].lastName).toBe('Whitfield');

    // The parsed application OVERRODE + SAVED the stale intake scalars (persisted, not just in-session).
    expect(rec.body.business.legalName).toBe('Summit Ridge Cafe LLC'); // was "Stale Intake Name LLC"
    expect(rec.body.business.ein).toBe('84-2210037'); // was "11-1111111"
    expect(rec.body.business.entityType).toBe('LLC'); // was "Partnership"

    // Session-bound PII: the sensitive three are NOT in the DB read.
    expect(rec.body.owners[0].ssn).toBe('');
    expect(rec.body.owners[0].dateOfBirth).toBe('');
    expect(rec.body.owners[0].homeAddress).toBe('');
    expect(rec.body.sensitiveOwnerData.available).toBe(false);
    expect(rec.body.sensitiveOwnerData.note).toMatch(/re-upload/i);
    // The ssn value must not appear ANYWHERE in the persisted record response.
    expect(JSON.stringify(rec.body)).not.toContain('900-12-4471');

    // The parse outcome persisted as a terminal parse_job: a later deal snapshot shows the application
    // file as 'complete' (a clean parse), proving the status reflects the real outcome — not a default.
    const snap = await request(app.getHttpServer())
      .get(`/deals/${id}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    const appFile = snap.body.files.find((f: { type: string }) => f.type === 'application');
    expect(appFile).toBeDefined();
    expect(appFile.status).toBe('complete');
  });

  it('an unparseable application -> needsAttention; the upload still succeeds (file stored)', async () => {
    const token = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    const id = await createDeal(token);

    const upload = await request(app.getHttpServer())
      .post(`/deals/${id}/files`)
      .set('Authorization', `Bearer ${token}`)
      .field('fileType', 'application')
      .attach('files', STUB_PDF, { filename: 'notaform.pdf', contentType: 'application/pdf' })
      .expect(201);

    expect(upload.body.files[0].fileType).toBe('application');
    const parsed = upload.body.applications[0];
    expect(parsed.ok).toBe(false);
    expect(parsed.needsAttention).toBe(true);
    expect(parsed.error?.message).toBeDefined();
    // Only a short fixed message reaches the client: no parser detail, exception text or path.
    expect(parsed.error).not.toHaveProperty('detail');
    expect(JSON.stringify(parsed.error)).not.toMatch(/[\\/]|Error:|Traceback/);

    // On a later deal snapshot the FAILED application parse surfaces as a "needs review" file status
    // (recoverable: re-upload / manual entry), NOT the blanket "complete" non-statement files showed
    // before parse-outcome tracking. The file itself is still stored (the upload succeeded, 201).
    const snap = await request(app.getHttpServer())
      .get(`/deals/${id}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    const appFile = snap.body.files.find((f: { type: string }) => f.type === 'application');
    expect(appFile).toBeDefined();
    expect(appFile.status).toBe('needs_review');
  });
});
