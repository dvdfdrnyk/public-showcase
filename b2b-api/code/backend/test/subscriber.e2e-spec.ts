// DB-backed e2e for the routes the BOLA and tenancy suites don't reach: the
// dashboard's /subscriber/* surface and the async bulk lane (/v1/underwrite/bulk,
// /v1/jobs/:id). Boots the full AppModule against the migrated standard_b2b
// schema, like bola.e2e-spec.ts, and checks through real HTTP that:
//
//   - every key lifecycle route refuses another tenant's key id (403);
//   - report detail and delete, and access groups, stay inside the session's account;
//   - dashboard bodies are validated (422) and a body-supplied account is ignored;
//   - the dashboard report detail is trimmed to the account's tier;
//   - a revoked key can't be rotated back to life (409);
//   - the bulk lane validates its body (422), its polls are tenant-scoped, and its
//     Idempotency-Key is scoped to the tenant;
//   - expired or tampered dashboard sessions get 401.
//
// pg-boss is the Jest stub here (see jest.config.ts), so bulk jobs are queued
// but never run: these tests cover the enqueue and the poll, not the worker.

import { HttpStatus, ValidationPipe } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { AllExceptionsFilter } from '../src/common/all-exceptions.filter';
import { ApiKeyThrottlerGuard } from '../src/ratelimit/api-key-throttler.guard';
import { DevController } from '../src/dev/dev.controller';
import { mintSessionToken } from '../src/subscriber/subscriber-auth.guard';
import type { SeededAccount, SeededKey } from '../src/dev/seed-roster';
import { SEED_TENANT_A, SEED_TENANT_B, SEED_TENANT_D } from '../src/dev/seed-roster';

// Same safety gate as bola.e2e-spec.ts: only the dedicated standard_b2b database.
const DB_URL = process.env.DATABASE_URL ?? '';
const HAS_B2B_DB = /\/standard_b2b(\?|$)/.test(DB_URL);
const d = HAS_B2B_DB ? describe : describe.skip;

if (!HAS_B2B_DB) {
  // eslint-disable-next-line no-console
  console.warn('SKIP: subscriber.e2e requires the migrated standard_b2b database');
}

const SESSION = 'X-Subscriber-Session';

function underwriteBody(subjectRef: string) {
  return {
    subject_ref: subjectRef,
    positions: [{ ticker: 'AAPL', quantity: 100, value: 25000, type: 'equity' }],
    cash_value: 5000,
  };
}

function bearer(key: string) {
  return { Authorization: `Bearer ${key}` };
}

d('Dashboard routes and the bulk lane: tenant isolation e2e [security review]', () => {
  let app: INestApplication;
  let roster: SeededAccount[];
  const sessions = new Map<string, string>();

  const keyByLabel = (label: string): SeededKey => {
    for (const acct of roster) {
      const k = acct.keys.find((x) => x.label === label);
      if (k) return k;
    }
    throw new Error(`seed key '${label}' not found`);
  };
  const sessionFor = (accountId: string): string => {
    const s = sessions.get(accountId);
    if (!s) throw new Error(`no session for ${accountId}`);
    return s;
  };
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] })
      // The tiny demo rate windows would 429 mid-suite (rate limits have their own specs).
      .overrideProvider(ApiKeyThrottlerGuard)
      .useValue({ canActivate: () => true })
      .compile();

    app = moduleRef.createNestApplication();
    app.useGlobalFilters(new AllExceptionsFilter());
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        transform: true,
        errorHttpStatusCode: HttpStatus.UNPROCESSABLE_ENTITY,
      }),
    );
    await app.init();

    const dev = app.get(DevController);
    await dev.reset();
    roster = (await dev.seedRoster()).roster;
    for (const row of await dev.getRoster()) sessions.set(row.accountId, row.sessionToken);
  }, 30000);

  afterAll(async () => {
    await app?.close();
  });

  it("every key lifecycle route refuses another tenant's key id (403) and leaves the key working", async () => {
    const bKey = keyByLabel('B-sandbox');
    const asA = { [SESSION]: sessionFor(SEED_TENANT_A.accountId) };

    await http().post(`/subscriber/keys/${bKey.apiKeyId}/rotate`).set(asA).expect(403);
    await http().delete(`/subscriber/keys/${bKey.apiKeyId}`).set(asA).expect(403);
    await http().delete(`/subscriber/keys/${bKey.apiKeyId}/permanent`).set(asA).expect(403);
    await http().post(`/subscriber/keys/${bKey.apiKeyId}/disable`).set(asA).expect(403);
    await http().post(`/subscriber/keys/${bKey.apiKeyId}/reactivate`).set(asA).expect(403);
    await http()
      .post('/subscriber/keys/active-set')
      .set(asA)
      .send({ promote: bKey.apiKeyId })
      .expect(403);

    // A's key list never shows B's key.
    const listed = await http().get('/subscriber/keys').set(asA).expect(200);
    expect(listed.body.map((k: { apiKeyId: string }) => k.apiKeyId)).not.toContain(bKey.apiKeyId);

    // B's key still authenticates (403 on a report it doesn't own, not 401).
    await http().get('/v1/reports/not-a-report').set(bearer(bKey.full)).expect(403);
  });

  it("report detail and delete stay inside the session's account", async () => {
    const created = await http()
      .post('/v1/underwrite')
      .set(bearer(keyByLabel('B-sandbox').full))
      .send(underwriteBody('subj-B-dash'))
      .expect(201);
    const reportId = created.body.report_id as string;
    const asA = { [SESSION]: sessionFor(SEED_TENANT_A.accountId) };
    const asB = { [SESSION]: sessionFor(SEED_TENANT_B.accountId) };

    await http().get(`/subscriber/reports/${reportId}`).set(asA).expect(403);
    const aList = await http().get('/subscriber/reports').set(asA).expect(200);
    expect(aList.body.map((r: { id: string }) => r.id)).not.toContain(reportId);

    // A's delete answers 204 (no existence leak) but removes nothing.
    await http().delete(`/subscriber/reports/${reportId}`).set(asA).expect(204);
    await http().get(`/subscriber/reports/${reportId}`).set(asB).expect(200);
  });

  it("an access group can't reference another tenant's key ids (403)", async () => {
    const asA = { [SESSION]: sessionFor(SEED_TENANT_A.accountId) };
    await http()
      .post('/subscriber/access-groups')
      .set(asA)
      .send({ name: 'mixed', keyIds: [keyByLabel('A-sandbox').apiKeyId, keyByLabel('B-sandbox').apiKeyId] })
      .expect(403);
    await http()
      .post('/subscriber/access-groups')
      .set(asA)
      .send({ name: 'own', keyIds: [keyByLabel('A-sandbox').apiKeyId] })
      .expect(201);
  });

  it('dashboard bodies are validated (422) and a body-supplied account is ignored', async () => {
    const asD = { [SESSION]: sessionFor(SEED_TENANT_D.accountId) };

    await http().post('/subscriber/keys').set(asD).send({ env: 'prod' }).expect(422);
    await http().post('/subscriber/keys').set(asD).send({ outputTier: 'platinum' }).expect(422);
    await http().put('/subscriber/tier').set(asD).send({ tier: 'enterprise' }).expect(422);
    await http().post('/subscriber/access-groups').set(asD).send({ name: { $ne: '' } }).expect(422);
    await http()
      .post('/subscriber/keys/active-set')
      .set(asD)
      .send({ promote: ['x'] })
      .expect(422);

    // An accountId in the body is stripped: the key lands in the session's account.
    const minted = await http()
      .post('/subscriber/keys')
      .set(asD)
      .send({ env: 'sandbox', accountId: SEED_TENANT_B.accountId })
      .expect(201);
    const dKeys = await http().get('/subscriber/keys').set(asD).expect(200);
    expect(dKeys.body.map((k: { apiKeyId: string }) => k.apiKeyId)).toContain(minted.body.apiKeyId);
    const bKeys = await http()
      .get('/subscriber/keys')
      .set({ [SESSION]: sessionFor(SEED_TENANT_B.accountId) })
      .expect(200);
    expect(bKeys.body.map((k: { apiKeyId: string }) => k.apiKeyId)).not.toContain(minted.body.apiKeyId);
  });

  it("the dashboard report detail is trimmed to the account's tier and the list masks subject refs", async () => {
    // B is a base-tier account.
    const bRes = await http()
      .post('/v1/underwrite')
      .set(bearer(keyByLabel('B-sandbox').full))
      .send(underwriteBody('subject-base-001'))
      .expect(201);
    const asB = { [SESSION]: sessionFor(SEED_TENANT_B.accountId) };
    const detail = await http().get(`/subscriber/reports/${bRes.body.report_id}`).set(asB).expect(200);
    expect(detail.body.decision_status).toBeDefined();
    expect(detail.body.credit_limit).toBeDefined();
    for (const aboveBase of ['ltv', 'apr_bps', 'reason_codes', 'inputs', 'var', 'concentration']) {
      expect(detail.body).not.toHaveProperty(aboveBase);
    }
    expect(detail.body.subject_ref).not.toBe('subject-base-001');

    // A is full tier: the same view shows the full-tier fields.
    const aRes = await http()
      .post('/v1/underwrite')
      .set(bearer(keyByLabel('A-sandbox').full))
      .send(underwriteBody('subject-full-001'))
      .expect(201);
    const asA = { [SESSION]: sessionFor(SEED_TENANT_A.accountId) };
    const full = await http().get(`/subscriber/reports/${aRes.body.report_id}`).set(asA).expect(200);
    expect(full.body).toHaveProperty('var');
    expect(full.body).toHaveProperty('reason_codes');

    const list = await http().get('/subscriber/reports').set(asB).expect(200);
    const row = list.body.find((r: { id: string }) => r.id === bRes.body.report_id);
    expect(row.subjectRef).not.toBe('subject-base-001');
    expect(row.subjectRef).toContain('***');
  });

  it("a revoked key can't be rotated back to life (409)", async () => {
    const revoked = keyByLabel('A-sandbox-revoked');
    await http()
      .post(`/subscriber/keys/${revoked.apiKeyId}/rotate`)
      .set({ [SESSION]: sessionFor(SEED_TENANT_A.accountId) })
      .expect(409);
    await http().get('/v1/reports/x').set(bearer(revoked.full)).expect(401);
  });

  it('the bulk lane validates its body like the sync route (422) and its polls are tenant-scoped', async () => {
    const aKey = keyByLabel('A-sandbox').full;
    await http()
      .post('/v1/underwrite/bulk')
      .set(bearer(aKey))
      .send({ subject_ref: '<script>alert(1)</script>', positions: 'all of them' })
      .expect(422);
    await http()
      .post('/v1/underwrite/bulk')
      .set(bearer(aKey))
      .send({ subject_ref: 'bulk-ok', positions: [{ ticker: 'AAPL', quantity: 1, value: 'lots', type: 'equity' }] })
      .expect(422);

    const queued = await http()
      .post('/v1/underwrite/bulk')
      .set(bearer(aKey))
      .send(underwriteBody('bulk-ok'))
      .expect(201);
    expect(queued.body.jobId).toBeTruthy();

    await http().get(`/v1/jobs/${queued.body.jobId}`).set(bearer(keyByLabel('B-sandbox').full)).expect(403);
    const own = await http().get(`/v1/jobs/${queued.body.jobId}`).set(bearer(aKey)).expect(200);
    expect(own.body.jobId).toBe(queued.body.jobId);
  });

  it("the bulk Idempotency-Key returns the same job for its tenant and never another tenant's", async () => {
    const aKey = keyByLabel('A-sandbox').full;
    const dKey = keyByLabel('D-sandbox').full;
    const send = (key: string, idem: string) =>
      http().post('/v1/underwrite/bulk').set(bearer(key)).set('Idempotency-Key', idem).send(underwriteBody('bulk-idem'));

    const first = await send(aKey, 'order-42').expect(201);
    const retry = await send(aKey, 'order-42').expect(201);
    expect(retry.body.jobId).toBe(first.body.jobId);

    const other = await send(dKey, 'order-42').expect(201);
    expect(other.body.jobId).not.toBe(first.body.jobId);
    await http().get(`/v1/jobs/${first.body.jobId}`).set(bearer(dKey)).expect(403);

    await send(aKey, 'k'.repeat(256)).expect(400);
  });

  it("the /dev routes refuse a browser call from any origin but the dashboard's (403)", async () => {
    const evil = 'https://evil.example';
    await http().get('/dev/roster').set('Origin', evil).expect(403);
    await http().post('/dev/reset').set('Origin', evil).expect(403);
    await http()
      .post('/dev/standin/hosted-link/complete')
      .set('Origin', evil)
      .send({ link_token: 'x' })
      .expect(403);
    await http().get('/dev/roster').set('Origin', 'null').expect(403);

    // No Origin (the seed step, the tour, curl) and the dashboard's own origin pass.
    await http().get('/dev/roster').expect(200);
    const before = process.env.B2B_CORS_ORIGINS;
    process.env.B2B_CORS_ORIGINS = 'http://localhost:5180,http://127.0.0.1:5180';
    try {
      await http().get('/dev/roster').set('Origin', 'http://localhost:5180').expect(200);
    } finally {
      if (before === undefined) delete process.env.B2B_CORS_ORIGINS;
      else process.env.B2B_CORS_ORIGINS = before;
    }
  });

  it('a body over the size cap gets 413 with the safe error body, not a 500', async () => {
    const res = await http()
      .post('/v1/underwrite')
      .set(bearer(keyByLabel('A-sandbox').full))
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ ...underwriteBody('big'), pad: 'a'.repeat(300 * 1024) }))
      .expect(413);
    expect(res.body).toEqual({
      error: 'payload_too_large',
      code: 'payload_too_large',
      message: 'The request payload is too large.',
    });
  });

  it('expired or tampered dashboard sessions get 401', async () => {
    const accountId = SEED_TENANT_A.accountId;
    const expired = mintSessionToken(accountId, Date.now() - 24 * 60 * 60 * 1000);
    await http().get('/subscriber/keys').set(SESSION, expired).expect(401);

    // Pushing the expiry out invalidates the signature.
    const valid = sessionFor(accountId);
    const [id, , sig] = valid.split('.');
    await http()
      .get('/subscriber/keys')
      .set(SESSION, `${id}.${Date.now() + 10 ** 10}.${sig}`)
      .expect(401);

    await http().get('/subscriber/keys').set(SESSION, valid).expect(200);
  });
});
