// plaid-webhook.controller.spec.ts — who a Hosted Link (Mode B) report is metered
// under, and at what price.
//
// The report is computed when Plaid's SESSION_FINISHED webhook arrives, after the
// lender's call that minted the link. It is metered like a call by the key that
// minted the link: under that key's id (so the dashboard's usage list shows the
// key, not "(deleted)") and at that key's output tier (so a base-tier key is not
// charged the full-tier premium).
//
// Runs the real mint, context recovery, token exchange and metering against the
// local Plaid stand-in; the report store and the audit log are stubbed. The
// webhook's signature guard has its own spec (plaid-webhook.guard.spec.ts).

import { PlaidStandInClient } from './plaid-standin.client';
import { HostedLinkService } from './hosted-link.service';
import { IngestService } from './ingest.service';
import { PlaidWebhookController } from './plaid-webhook.controller';
import { UnderwriteService } from '../underwrite/underwrite.service';
import { EligibilityAdapter } from '../underwrite/eligibility.adapter';
import { MeteringService } from '../metering/metering.service';
import { PRICING } from '../metering/pricing.config';

const BASE_KEY = {
  accountId: 'acct_hl',
  env: 'sandbox' as const,
  apiKeyId: 'key_base',
  outputTier: 'base' as const,
  rateTier: 'standard' as const,
};

function setup() {
  const plaid = new PlaidStandInClient();
  const hostedLink = new HostedLinkService(plaid as never);
  const ingest = new IngestService(plaid as never);
  const metering = new MeteringService();
  const reports = {
    create: jest.fn(async (input: Record<string, unknown>) => ({ id: 'rpt_hl', ...input })),
  };
  const audit = { record: jest.fn(async () => undefined) };
  // The compute itself is covered elsewhere; a cash-only input keeps it offline.
  const riskInput = { toComputeInput: () => ({ holdings: [], cashValue: 100_000 }) };
  const underwrite = new UnderwriteService(
    new EligibilityAdapter(),
    riskInput as never,
    reports as never,
    audit as never,
    metering,
  );
  const controller = new PlaidWebhookController(hostedLink, ingest, underwrite, audit as never);
  return { plaid, hostedLink, metering, reports, audit, controller };
}

function sessionFinished(linkToken: string) {
  return {
    webhook_type: 'LINK',
    webhook_code: 'SESSION_FINISHED',
    status: 'SUCCESS',
    link_token: linkToken,
    link_session_id: 'session-1',
    public_tokens: ['public-standin-diversified'],
  };
}

describe('PlaidWebhookController: metering a Hosted Link report', () => {
  it('meters the report under the key that minted the link, at the tier of that key', async () => {
    const { hostedLink, metering, reports, audit, controller } = setup();
    const { linkToken } = await hostedLink.create(BASE_KEY, 'subject-hl-1');

    await expect(controller.handle(sessionFinished(linkToken))).resolves.toEqual({ ok: true, computed: 1 });

    // One metered call, under the minting key and priced at its base tier.
    const [call] = metering.history('acct_hl');
    expect(metering.history('acct_hl')).toHaveLength(1);
    expect(call.apiKeyId).toBe('key_base');
    expect(call.tier).toBe('base');
    const byKey = metering.query({ apiKeyId: 'key_base' });
    expect(byKey.counts).toBe(1);
    expect(byKey.breakdown.outputTierPremium).toBe(PRICING.outputTierPremiumUsd.base);
    expect(byKey.simulatedCostUsd).toBeCloseTo(
      PRICING.perRequestUsd + PRICING.perUnderwriteComputeUsd + PRICING.outputTierPremiumUsd.base,
      6,
    );
    expect(metering.query({ tier: 'full' }).counts).toBe(0);

    // The audit row names the same key; the report lands in the minting tenant.
    expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ apiKeyId: 'key_base' }));
    expect(reports.create).toHaveBeenCalledWith(
      expect.objectContaining({ accountId: 'acct_hl', env: 'sandbox', subjectRef: 'subject-hl-1' }),
    );
  });

  it('a Hosted Link minted by a full-tier key carries the full-tier premium', async () => {
    const { hostedLink, metering, controller } = setup();
    const fullKey = { ...BASE_KEY, apiKeyId: 'key_full', outputTier: 'full' as const };
    const { linkToken } = await hostedLink.create(fullKey, 'subject-hl-2');

    await controller.handle(sessionFinished(linkToken));

    const byKey = metering.query({ apiKeyId: 'key_full' });
    expect(byKey.counts).toBe(1);
    expect(byKey.breakdown.outputTierPremium).toBe(PRICING.outputTierPremiumUsd.full);
  });

  it('never computes or meters a session whose context names no minting key', async () => {
    const { plaid, metering, reports, controller } = setup();
    // A link minted with the old context shape (tenant and subject, no key).
    const { data } = await plaid.linkTokenCreate({ user: { client_user_id: 'acct_hl:sandbox:subject-hl-3' } });

    await expect(controller.handle(sessionFinished(data.link_token))).resolves.toEqual({
      ok: true,
      computed: false,
    });
    expect(reports.create).not.toHaveBeenCalled();
    expect(metering.history('acct_hl')).toHaveLength(0);
  });
});
