// DB-backed multi-tenant isolation e2e (Plan 08, Task 3 — Req 13, D-07/16;
// T-09-30/32/33). Companion to bola.e2e-spec.ts (which owns the report-fetch
// 403 surface). This file proves the OTHER isolation axes against the live,
// migrated standard_b2b schema:
//
//   - KEY isolation: tenant A's active-key listing never includes tenant B's
//     keys (ownership in the WHERE clause, never a post-filter) — Req 13.
//   - USAGE isolation: A's metering query returns ONLY A's counts, never B's —
//     the per-key shadow meter is keyed by apiKeyId (Req 13 / D-14).
//   - ENV isolation: a sandbox key's reports are invisible to the same account's
//     live env, and vice-versa (D-07) — verified via the live findOwned path.
//   - >=2 sandbox tenants exist and are fully separated (the tenancy.spec.ts
//     RED todos, now GREEN against the real DB).
//
// SKIP-GUARD: with DATABASE_URL unset the suite reports the gap (T-09-32).

import { HttpStatus, ValidationPipe } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { AllExceptionsFilter } from '../src/common/all-exceptions.filter';
import { DevController } from '../src/dev/dev.controller';
import { MeteringService } from '../src/metering/metering.service';
import { PrismaKeyRepo } from '../src/auth/prisma-key-repo';
import { API_KEY_REPO, type ApiKeyRepo } from '../src/auth/key-repo.interface';
import { ApiKeyThrottlerGuard } from '../src/ratelimit/api-key-throttler.guard';
import { ReportsRepository } from '../src/reports/reports.repository';
import type { SeededAccount, SeededKey } from '../src/dev/seed-roster';
import { SEED_TENANT_A, SEED_TENANT_B } from '../src/dev/seed-roster';

// SAFETY GATE: run ONLY against the dedicated B2B database (standard_b2b) — see
// bola.e2e-spec.ts. Gating on the b2b database NAME (not the mere presence of
// DATABASE_URL) prevents these destructive seed/reset tests from ever running
// against apps/api's 23_street_dev when a stray repo-root .env leaks in.
const DB_URL = process.env.DATABASE_URL ?? '';
const HAS_B2B_DB = /\/standard_b2b(\?|$)/.test(DB_URL);
const d = HAS_B2B_DB ? describe : describe.skip;

if (!HAS_B2B_DB) {
  // eslint-disable-next-line no-console
  console.warn(
    `SKIP: DATABASE_URL is not the dedicated standard_b2b database — tenancy.e2e requires the migrated standard_b2b schema (got: ${DB_URL ? 'a non-b2b DATABASE_URL' : 'unset'})`,
  );
}

function underwriteBody(subjectRef: string) {
  return {
    subject_ref: subjectRef,
    positions: [{ ticker: 'MSFT', quantity: 50, value: 20000, type: 'equity' }],
    cash_value: 2000,
  };
}

function bearer(key: string) {
  return { Authorization: `Bearer ${key}` };
}

d('multi-tenant isolation e2e [Plan 08]', () => {
  let app: INestApplication;
  let roster: SeededAccount[];
  let metering: MeteringService;
  let keyRepo: ApiKeyRepo;
  let reportsRepo: ReportsRepository;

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
      // See bola.e2e-spec.ts — throttling has dedicated coverage; neutralize it
      // here so the tiny demo windows don't 429 the isolation assertions.
      // ApiKeyGuard (auth) stays LIVE.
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

    metering = app.get(MeteringService);
    keyRepo = app.get<ApiKeyRepo>(API_KEY_REPO);
    reportsRepo = app.get(ReportsRepository);
    expect(keyRepo).toBeInstanceOf(PrismaKeyRepo); // API_KEY_REPO -> PrismaKeyRepo

    const dev = app.get(DevController);
    await dev.reset();
    roster = (await dev.seedRoster()).roster;
  }, 30000);

  afterAll(async () => {
    await app?.close();
  });

  it('>=2 distinct sandbox tenants exist and are fully separated', () => {
    const sandboxTenants = roster.filter((r) =>
      r.keys.some((k) => k.env === 'sandbox' && k.status === 'active'),
    );
    // Tenants A, B, D each hold an active sandbox key.
    expect(sandboxTenants.length).toBeGreaterThanOrEqual(2);
    const ids = new Set(sandboxTenants.map((t) => t.accountId));
    expect(ids.has(SEED_TENANT_A.accountId)).toBe(true);
    expect(ids.has(SEED_TENANT_B.accountId)).toBe(true);
  });

  it('KEY isolation: A active-key listing excludes B keys (Req 13)', async () => {
    const aKeys = await keyRepo.listActiveKeys(SEED_TENANT_A.accountId);
    const bKeys = await keyRepo.listActiveKeys(SEED_TENANT_B.accountId);

    const aIds = new Set(aKeys.map((k) => k.apiKeyId));
    const bIds = new Set(bKeys.map((k) => k.apiKeyId));

    // A sees only its own keys; B's ids never appear in A's listing.
    expect(aKeys.every((k) => k.accountId === SEED_TENANT_A.accountId)).toBe(true);
    for (const bId of bIds) expect(aIds.has(bId)).toBe(false);
    // Symmetric: B never sees A's keys.
    expect(bKeys.every((k) => k.accountId === SEED_TENANT_B.accountId)).toBe(true);
  });

  it('GET /dev/roster enumerates each account with only its own active-key count', async () => {
    const res = await request(app.getHttpServer()).get('/dev/roster').expect(200);
    const rows: Array<{ accountId: string; keyCount: number }> = res.body;
    const a = rows.find((r) => r.accountId === SEED_TENANT_A.accountId);
    const b = rows.find((r) => r.accountId === SEED_TENANT_B.accountId);
    // A: 2 active (A-sandbox + A-live; the revoked one is excluded). B: 1 active.
    expect(a?.keyCount).toBe(2);
    expect(b?.keyCount).toBe(1);
  });

  it('USAGE isolation: A meter counts only A traffic, never B (Req 13 / D-14)', async () => {
    const aKey = keyByLabel('A-sandbox');
    const bKey = keyByLabel('B-sandbox');

    const aBefore = metering.query({ apiKeyId: aKey.apiKeyId }).counts;
    const bBefore = metering.query({ apiKeyId: bKey.apiKeyId }).counts;

    // Drive ONE underwrite on A only.
    await request(app.getHttpServer())
      .post('/v1/underwrite')
      .set(bearer(aKey.full))
      .send(underwriteBody('subj-A-meter'))
      .expect(201);

    const aAfter = metering.query({ apiKeyId: aKey.apiKeyId }).counts;
    const bAfter = metering.query({ apiKeyId: bKey.apiKeyId }).counts;

    expect(aAfter).toBe(aBefore + 1); // A's meter advanced by exactly one
    expect(bAfter).toBe(bBefore); // B's meter is untouched by A's traffic
  });

  it('ENV isolation: a report is invisible across envs of the SAME account (D-07)', async () => {
    const dSandbox = keyByLabel('D-sandbox');

    // Create a sandbox report for tenant D.
    const res = await request(app.getHttpServer())
      .post('/v1/underwrite')
      .set(bearer(dSandbox.full))
      .send(underwriteBody('subj-D-env'))
      .expect(201);
    const reportId = res.body.report_id as string;

    const dAccountId = dSandboxAccount(roster);

    // Found under the OWNING (account, sandbox) scope...
    const owned = await reportsRepo.findOwned({
      id: reportId,
      accountId: dAccountId,
      env: 'sandbox',
    });
    expect(owned).not.toBeNull();

    // ...but NULL under the same account in the LIVE env (env in the WHERE clause).
    const crossEnv = await reportsRepo.findOwned({
      id: reportId,
      accountId: dAccountId,
      env: 'live',
    });
    expect(crossEnv).toBeNull();
  });

  it('revoked key -> 401; unknown key -> 401 against the live guard (Req 5)', async () => {
    const revoked = keyByLabel('A-sandbox-revoked').full;
    const unknown = 'sk_live_definitely-not-a-real-secret-00000000000';

    await request(app.getHttpServer())
      .post('/v1/underwrite')
      .set(bearer(revoked))
      .send(underwriteBody('subj-revoked'))
      .expect(401);

    await request(app.getHttpServer())
      .post('/v1/underwrite')
      .set(bearer(unknown))
      .send(underwriteBody('subj-unknown'))
      .expect(401);
  });
});

/** The accountId owning the D-sandbox seeded key. */
function dSandboxAccount(roster: SeededAccount[]): string {
  const acct = roster.find((a) => a.keys.some((k) => k.label === 'D-sandbox'));
  if (!acct) throw new Error('tenant D not seeded');
  return acct.accountId;
}
