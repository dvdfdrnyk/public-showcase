// DB-backed BOLA e2e (Plan 08, Task 3 — Req 5/10, D-07/08; T-09-30/32/33).
//
// Boots the FULL AppModule (live ApiKeyGuard + ApiKeyThrottlerGuard, the same
// global ValidationPipe + safe-error filter as main.ts) against the MIGRATED
// standard_b2b schema, seeds the two-tenant all-paths roster, then proves
// object-level isolation END-TO-END through real HTTP:
//
//   - tenant A fetching tenant B's report id        -> 403 (cross-tenant)
//   - tenant A fetching A's OWN report id            -> 200
//   - a random (well-formed) UUID                    -> 403 (non-enumerable; NOT 404)
//   - a sandbox key fetching a LIVE-env report id    -> 403 (env isolation, D-07)
//   - an unknown / revoked key                       -> 401 (live guard, Req 5)
//
// SKIP-GUARD: with DATABASE_URL unset the suite reports the gap rather than a
// false pass — the build/types compile WITHOUT the DB, so these tests are the
// only thing that proves the schema is actually applied (T-09-32).

import { HttpStatus, ValidationPipe } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { AllExceptionsFilter } from '../src/common/all-exceptions.filter';
import { ApiKeyThrottlerGuard } from '../src/ratelimit/api-key-throttler.guard';
import { DevController } from '../src/dev/dev.controller';
import type { SeededAccount, SeededKey } from '../src/dev/seed-roster';
import {
  SEED_TENANT_A,
  SEED_TENANT_B,
  SEED_TENANT_D,
} from '../src/dev/seed-roster';

// SAFETY GATE: run ONLY against the dedicated B2B database (standard_b2b). A
// stray repo-root `.env` sets DATABASE_URL to apps/api's 23_street_dev (:5432); if
// we gated on the mere PRESENCE of DATABASE_URL these destructive seed/reset
// tests could run against 23_street_dev — violating the CISO §3.4 segregation and
// the hard "do NOT touch 23_street_dev" rule. So we require the b2b database name.
const DB_URL = process.env.DATABASE_URL ?? '';
const HAS_B2B_DB = /\/standard_b2b(\?|$)/.test(DB_URL);
const d = HAS_B2B_DB ? describe : describe.skip;

if (!HAS_B2B_DB) {
  // eslint-disable-next-line no-console
  console.warn(
    `SKIP: DATABASE_URL is not the dedicated standard_b2b database — bola.e2e requires the migrated standard_b2b schema (got: ${DB_URL ? 'a non-b2b DATABASE_URL' : 'unset'})`,
  );
}

/** A valid Mode-A underwrite body (one eligible equity position). */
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

d('BOLA cross-tenant + env isolation e2e [Plan 08]', () => {
  let app: INestApplication;
  let roster: SeededAccount[];

  // Resolve a seeded full secret by its stable label across all accounts.
  const keyByLabel = (label: string): SeededKey => {
    for (const acct of roster) {
      const k = acct.keys.find((x) => x.label === label);
      if (k) return k;
    }
    throw new Error(`seed key '${label}' not found`);
  };

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      // Neutralize the per-key throttler for the isolation suite. Rate limiting
      // has its OWN coverage (ratelimit.spec.ts + api-key-throttler.guard.spec.ts);
      // here the tiny demo windows (burst = 3 req / 2s) would 429 mid-suite and
      // mask the 403/401 assertions. ApiKeyGuard (auth) stays fully LIVE — only
      // the throttler is a pass-through, so the chain order is still exercised.
      .overrideProvider(ApiKeyThrottlerGuard)
      .useValue({ canActivate: () => true })
      .compile();

    app = moduleRef.createNestApplication();
    // Mirror main.ts so the e2e exercises the real request pipeline.
    app.useGlobalFilters(new AllExceptionsFilter());
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        transform: true,
        errorHttpStatusCode: HttpStatus.UNPROCESSABLE_ENTITY,
      }),
    );
    await app.init();

    // Seed the all-paths roster directly via the controller (avoids depending on
    // the HTTP route's env-gate ordering) and capture the in-process secrets.
    const dev = app.get(DevController);
    const seeded = await dev.reset();
    expect(seeded.reseeded).toBeGreaterThanOrEqual(3);
    roster = (await dev.seedRoster()).roster;
  }, 30000);

  afterAll(async () => {
    await app?.close();
  });

  it('seeds >=2 distinct sandbox tenants (A, B) with active keys', () => {
    const a = roster.find((r) => r.accountId === SEED_TENANT_A.accountId);
    const b = roster.find((r) => r.accountId === SEED_TENANT_B.accountId);
    expect(a).toBeTruthy();
    expect(b).toBeTruthy();
    expect(keyByLabel('A-sandbox').status).toBe('active');
    expect(keyByLabel('B-sandbox').status).toBe('active');
    expect(a!.accountId).not.toEqual(b!.accountId);
  });

  it('tenant A fetching A OWN report -> 200; tenant B fetching B OWN report -> 200', async () => {
    const aKey = keyByLabel('A-sandbox').full;
    const bKey = keyByLabel('B-sandbox').full;

    const aRes = await request(app.getHttpServer())
      .post('/v1/underwrite')
      .set(bearer(aKey))
      .send(underwriteBody('subj-A-own'))
      .expect(201);
    const reportIdA = aRes.body.report_id as string;
    expect(reportIdA).toMatch(/^[0-9a-f-]{36}$/);

    const bRes = await request(app.getHttpServer())
      .post('/v1/underwrite')
      .set(bearer(bKey))
      .send(underwriteBody('subj-B-own'))
      .expect(201);
    const reportIdB = bRes.body.report_id as string;

    await request(app.getHttpServer())
      .get(`/v1/reports/${reportIdA}`)
      .set(bearer(aKey))
      .expect(200);

    await request(app.getHttpServer())
      .get(`/v1/reports/${reportIdB}`)
      .set(bearer(bKey))
      .expect(200);
  });

  it('tenant A fetching tenant B report -> 403 (cross-tenant BOLA)', async () => {
    const aKey = keyByLabel('A-sandbox').full;
    const bKey = keyByLabel('B-sandbox').full;

    const bRes = await request(app.getHttpServer())
      .post('/v1/underwrite')
      .set(bearer(bKey))
      .send(underwriteBody('subj-B-secret'))
      .expect(201);
    const reportIdB = bRes.body.report_id as string;

    // A presents B's real, valid report id -> denied (ownership in WHERE clause).
    await request(app.getHttpServer())
      .get(`/v1/reports/${reportIdB}`)
      .set(bearer(aKey))
      .expect(403);
  });

  it('random well-formed UUID -> 403 (non-enumerable; no 404 existence leak)', async () => {
    const aKey = keyByLabel('A-sandbox').full;
    await request(app.getHttpServer())
      .get(`/v1/reports/${randomUUID()}`)
      .set(bearer(aKey))
      .expect(403);
  });

  it('sandbox key fetching a LIVE-env report -> 403 (env isolation, D-07)', async () => {
    // Tenant D holds BOTH a sandbox and a live key. Create a report in the LIVE
    // env (live key), then attempt to read it with the SANDBOX key of the same
    // account — same tenant, different env => denied.
    const dLive = keyByLabel('D-live').full;
    const dSandbox = keyByLabel('D-sandbox').full;

    const liveRes = await request(app.getHttpServer())
      .post('/v1/underwrite')
      .set(bearer(dLive))
      .send(underwriteBody('subj-D-live'))
      .expect(201);
    const liveReportId = liveRes.body.report_id as string;

    // Same account, sandbox env -> the live report is invisible (env in WHERE).
    await request(app.getHttpServer())
      .get(`/v1/reports/${liveReportId}`)
      .set(bearer(dSandbox))
      .expect(403);

    // And the owning live key DOES see it (control).
    await request(app.getHttpServer())
      .get(`/v1/reports/${liveReportId}`)
      .set(bearer(dLive))
      .expect(200);
  });

  it('unknown key -> 401; revoked key -> 401 (live ApiKeyGuard, Req 5)', async () => {
    const unknown = 'sk_sandbox_this-is-not-a-real-key-000000000000000';
    const revoked = keyByLabel('A-sandbox-revoked').full;

    await request(app.getHttpServer())
      .get(`/v1/reports/${randomUUID()}`)
      .set(bearer(unknown))
      .expect(401);

    await request(app.getHttpServer())
      .get(`/v1/reports/${randomUUID()}`)
      .set(bearer(revoked))
      .expect(401);

    // No Authorization header at all -> 401.
    await request(app.getHttpServer())
      .get(`/v1/reports/${randomUUID()}`)
      .expect(401);

    void SEED_TENANT_D; // keep the import meaningful for the env-isolation tenant
  });

  // ── CR-01 regression: the unauthenticated key-mint surface is gone ──────────
  // The former @Public() `POST /v1/keys` controller let an anonymous caller mint
  // an sk_live_* key for an arbitrary body-supplied accountId (full authn bypass
  // on the most sensitive lifecycle surface). It was removed; key lifecycle is
  // served ONLY by /subscriber/* behind SubscriberAuthGuard.
  it('CR-01: unauthenticated POST /v1/keys is gone (no anonymous key minting)', async () => {
    // No route -> 404. Critically: NOT 201 (a minted key) and NOT 401 (a guarded
    // route that merely rejected this request). The surface must not exist.
    const res = await request(app.getHttpServer())
      .post('/v1/keys')
      .send({ accountId: SEED_TENANT_A.accountId, env: 'live' });
    expect(res.status).toBe(HttpStatus.NOT_FOUND);

    // The rotate/revoke/disable lifecycle routes on that surface are gone too.
    await request(app.getHttpServer())
      .post('/v1/keys/any-id/rotate')
      .expect(HttpStatus.NOT_FOUND);
    await request(app.getHttpServer())
      .delete('/v1/keys/any-id')
      .expect(HttpStatus.NOT_FOUND);
  });

  it('CR-01: /subscriber/keys requires a subscriber session (401 without it)', async () => {
    // The replacement surface is SubscriberAuthGuard-protected; an anonymous
    // mint attempt is rejected and accountId is derived from the session, never
    // the body, so a body-supplied accountId cannot target another tenant.
    await request(app.getHttpServer())
      .post('/subscriber/keys')
      .send({ env: 'live' })
      .expect(HttpStatus.UNAUTHORIZED);
  });

  // ── CR-04 regression: the subscriber session is a SIGNED token, not a bare id ─
  it('CR-04: a bare accountId is rejected; only the signed session token authenticates', async () => {
    // The bare account UUID (the OLD, guessable credential) must NOT authenticate.
    await request(app.getHttpServer())
      .get('/subscriber/keys')
      .set('X-Subscriber-Session', SEED_TENANT_A.accountId)
      .expect(HttpStatus.UNAUTHORIZED);

    // A tampered/garbage signature on a real accountId is rejected.
    await request(app.getHttpServer())
      .get('/subscriber/keys')
      .set('X-Subscriber-Session', `${SEED_TENANT_A.accountId}.not-a-valid-signature`)
      .expect(HttpStatus.UNAUTHORIZED);

    // The properly signed token (as handed out by /dev/roster) authenticates and
    // is scoped to its own account.
    const dev = app.get(DevController);
    const roster = await dev.getRoster();
    const rowA = roster.find((r) => r.accountId === SEED_TENANT_A.accountId);
    expect(rowA?.sessionToken).toBeTruthy();
    expect(rowA!.sessionToken).not.toBe(SEED_TENANT_A.accountId); // not the bare id
    await request(app.getHttpServer())
      .get('/subscriber/keys')
      .set('X-Subscriber-Session', rowA!.sessionToken)
      .expect(HttpStatus.OK);
  });
});
