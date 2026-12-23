// DB-backed e2e for usage metering and the dashboard's usage views. Boots the full
// AppModule against the migrated standard_b2b schema, like subscriber.e2e-spec.ts,
// but keeps the real rate limiter and answers Plaid with the local stand-in. It
// checks through real HTTP that:
//
//   - a call is metered only when it reaches its report: a revoked, unknown or
//     missing key (401), another tenant's report (403), a malformed body (422), a
//     rate-limited call (429) and an access token Plaid rejects (400) never are;
//   - the dashboard's usage summary (GET /subscriber/usage) adds up exactly the calls
//     its usage list (GET /subscriber/usage/history) shows, including the report the
//     Hosted Link webhook computes and the calls of a key deleted since;
//   - the Hosted Link report is listed under the key that minted the link and priced
//     at that key's tier.
//
// The webhook is driven through its controller: its signature guard needs jose,
// which is stubbed under Jest (see jest.config.ts) and has its own spec.

import { HttpStatus, ValidationPipe } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { AllExceptionsFilter } from '../src/common/all-exceptions.filter';
import { DevController } from '../src/dev/dev.controller';
import { PRICING } from '../src/metering/pricing.config';
import { PLAID_CLIENT } from '../src/plaid/plaid-client.provider';
import { PlaidStandInClient } from '../src/plaid/plaid-standin.client';
import { PlaidWebhookController } from '../src/plaid/plaid-webhook.controller';
import type { SeededAccount, SeededKey } from '../src/dev/seed-roster';
import { SEED_TENANT_A, SEED_TENANT_D } from '../src/dev/seed-roster';

// Same safety gate as bola.e2e-spec.ts: only the dedicated standard_b2b database.
const DB_URL = process.env.DATABASE_URL ?? '';
const HAS_B2B_DB = /\/standard_b2b(\?|$)/.test(DB_URL);
const d = HAS_B2B_DB ? describe : describe.skip;

if (!HAS_B2B_DB) {
  // eslint-disable-next-line no-console
  console.warn('SKIP: usage.e2e requires the migrated standard_b2b database');
}

const SESSION = 'X-Subscriber-Session';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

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

interface UsageCallRow {
  at: string;
  endpoint: string;
  tier: string;
  simulatedCostUsd: number;
  keyPrefix: string | null;
}

interface UsageSummary {
  counts: number;
  simulatedCostUsd: number;
  breakdown: Record<string, number>;
}

d('Usage metering and the dashboard usage views e2e', () => {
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
  const asAccount = (accountId: string) => {
    const s = sessions.get(accountId);
    if (!s) throw new Error(`no session for ${accountId}`);
    return { [SESSION]: s };
  };
  const http = () => request(app.getHttpServer());

  /**
   * The account's usage summary and list once at least `minCalls` rows are in.
   * The meter writes each row without awaiting it, so this waits for the rows,
   * then a little longer so a row that shouldn't exist has time to show up too.
   */
  const usageOf = async (
    accountId: string,
    minCalls = 0,
  ): Promise<{ summary: UsageSummary; history: UsageCallRow[] }> => {
    const as = asAccount(accountId);
    for (let i = 0; i < 50; i += 1) {
      const history = await http().get('/subscriber/usage/history').set(as).expect(200);
      if (history.body.length >= minCalls) break;
      await sleep(50);
    }
    await sleep(150);
    const history = await http().get('/subscriber/usage/history').set(as).expect(200);
    const summary = await http().get('/subscriber/usage').set(as).expect(200);
    return { summary: summary.body, history: history.body };
  };

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PLAID_CLIENT)
      .useValue(new PlaidStandInClient())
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

  it('meters only calls that reach their report: never a 401, 403, 422, 429 or rejected Plaid token', async () => {
    const accountId = SEED_TENANT_D.accountId;
    const asD = asAccount(accountId);
    const before = await usageOf(accountId);

    // Two fresh keys: one to use and then revoke, one on the base rate tier to hit 429.
    const key = (
      await http()
        .post('/subscriber/keys')
        .set(asD)
        .send({ env: 'sandbox', outputTier: 'standard', rateTier: 'standard' })
        .expect(201)
    ).body;
    const slow = (
      await http()
        .post('/subscriber/keys')
        .set(asD)
        .send({ env: 'sandbox', outputTier: 'base', rateTier: 'base' })
        .expect(201)
    ).body;

    // Metered: one underwrite and one report fetch.
    const own = await http().post('/v1/underwrite').set(bearer(key.full)).send(underwriteBody('usage-d-1')).expect(201);
    const reportId = own.body.report_id as string;
    await http().get(`/v1/reports/${reportId}`).set(bearer(key.full)).expect(200);

    // 401: the same key once revoked (the guided tour's last call), an unknown key, no key.
    await http().delete(`/subscriber/keys/${key.apiKeyId}`).set(asD).expect(204);
    await http().get(`/v1/reports/${reportId}`).set(bearer(key.full)).expect(401);
    await http().post('/v1/underwrite').set(bearer(key.full)).send(underwriteBody('usage-d-2')).expect(401);
    await http().get(`/v1/reports/${reportId}`).set(bearer('sk_sandbox_not-a-real-key-0000000000')).expect(401);
    await http().get(`/v1/reports/${reportId}`).expect(401);

    // 403: another tenant's report.
    const theirs = await http()
      .post('/v1/underwrite')
      .set(bearer(keyByLabel('A-sandbox').full))
      .send(underwriteBody('usage-a-other'))
      .expect(201);
    await http().get(`/v1/reports/${theirs.body.report_id}`).set(bearer(keyByLabel('D-live').full)).expect(403);

    // 422: a malformed body. 400: an access token Plaid rejects.
    const dKey = keyByLabel('D-sandbox').full;
    await http().post('/v1/underwrite').set(bearer(dKey)).send({ subject_ref: 'usage-d-3', positions: 'all' }).expect(422);
    await http()
      .post('/v1/underwrite/delegated')
      .set(bearer(dKey))
      .send({ subject_ref: 'usage-d-4', accessToken: 'access-not-a-stand-in-token' })
      .expect(400);

    // 429: the base rate tier allows a burst of 3 calls in 2 seconds.
    const codes: number[] = [];
    for (let i = 0; i < 5; i += 1) {
      codes.push((await http().get(`/v1/reports/${reportId}`).set(bearer(slow.full))).status);
    }
    expect(codes).toContain(429);
    const served = codes.filter((c) => c === 200).length;

    const after = await usageOf(accountId, before.history.length + 2 + served);
    expect(after.history.length - before.history.length).toBe(2 + served);
    expect(after.summary.counts - before.summary.counts).toBe(2 + served);
    // The revoked key shows its two served calls, nothing for its refused ones.
    expect(after.history.filter((c) => c.keyPrefix === key.displayPrefix)).toHaveLength(2);
  });

  it('the usage summary adds up exactly the calls the usage list shows, Hosted Link and deleted keys included', async () => {
    const accountId = SEED_TENANT_A.accountId;
    const asA = asAccount(accountId);
    const before = await usageOf(accountId);

    const key = (
      await http()
        .post('/subscriber/keys')
        .set(asA)
        .send({ env: 'sandbox', outputTier: 'full', rateTier: 'full' })
        .expect(201)
    ).body;

    // A sync underwrite, then a Hosted Link (Mode B) whose report the webhook computes.
    await http().post('/v1/underwrite').set(bearer(key.full)).send(underwriteBody('usage-a-1')).expect(201);
    const link = await http()
      .post('/v1/underwrite/plaid-link')
      .set(bearer(key.full))
      .send({ subject_ref: 'usage-a-2' })
      .expect(201);
    const webhook = await app.get(PlaidWebhookController).handle({
      webhook_type: 'LINK',
      webhook_code: 'SESSION_FINISHED',
      status: 'SUCCESS',
      link_token: link.body.linkToken,
      link_session_id: 'usage-e2e-session',
      public_tokens: ['public-standin-diversified'],
    });
    expect(webhook).toEqual({ ok: true, computed: 1 });

    // Revoke the key and delete it: its calls stay in the account's usage.
    await http().delete(`/subscriber/keys/${key.apiKeyId}`).set(asA).expect(204);
    await http().delete(`/subscriber/keys/${key.apiKeyId}/permanent`).set(asA).expect(204);

    const { summary, history } = await usageOf(accountId, before.history.length + 2);
    expect(history.length - before.history.length).toBe(2);

    // The summary and the list read the same records: same count, same total.
    expect(summary.counts).toBe(history.length);
    const listTotal = history.reduce((s, c) => s + c.simulatedCostUsd, 0);
    expect(summary.simulatedCostUsd).toBeCloseTo(listTotal, 6);
    const parts = Object.values(summary.breakdown).reduce((s, v) => s + v, 0);
    expect(parts).toBeCloseTo(summary.simulatedCostUsd, 6);
    expect(summary.breakdown.perUnderwriteCompute - before.summary.breakdown.perUnderwriteCompute).toBeCloseTo(
      2 * PRICING.perUnderwriteComputeUsd,
      6,
    );
  });

  it('the Hosted Link report is listed under the key that minted the link, at that key tier', async () => {
    const accountId = SEED_TENANT_A.accountId;
    const asA = asAccount(accountId);
    const before = await usageOf(accountId);

    // A base output tier: its reports carry no output-tier premium.
    const key = (
      await http()
        .post('/subscriber/keys')
        .set(asA)
        .send({ env: 'sandbox', outputTier: 'base', rateTier: 'standard' })
        .expect(201)
    ).body;

    const link = await http()
      .post('/v1/underwrite/plaid-link')
      .set(bearer(key.full))
      .send({ subject_ref: 'usage-a-3' })
      .expect(201);
    const webhook = await app.get(PlaidWebhookController).handle({
      webhook_type: 'LINK',
      webhook_code: 'SESSION_FINISHED',
      status: 'SUCCESS',
      link_token: link.body.linkToken,
      link_session_id: 'usage-e2e-session-base',
      public_tokens: ['public-standin-diversified'],
    });
    expect(webhook).toEqual({ ok: true, computed: 1 });

    const { history } = await usageOf(accountId, before.history.length + 1);
    expect(history.length - before.history.length).toBe(1);
    const [row] = history;
    expect(row.keyPrefix).toBe(key.displayPrefix);
    expect(row.tier).toBe('base');
    expect(row.simulatedCostUsd).toBeCloseTo(
      PRICING.perRequestUsd + PRICING.perUnderwriteComputeUsd + PRICING.outputTierPremiumUsd.base,
      6,
    );
  });
});
