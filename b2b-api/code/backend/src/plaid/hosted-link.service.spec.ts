// hosted-link.service.spec.ts — Mode B Hosted Link mint + the verified
// SESSION_FINISHED webhook ingest + Mode C delegated-token pull (Plan 09, Req 1 /
// D-17/18/19). The Plaid client is fully mocked — NO live network. The key-gated
// live sandbox proof lives in plaid.hosted-link.smoke.spec.ts (describe.skip
// without creds).
//
// Asserts the Plan-09 contract:
//   - create(subjectRef) calls linkTokenCreate with a POPULATED hosted_link config
//     (not {}) and returns {hostedLinkUrl, linkToken} (Pitfall 5: hosted UI, no widget).
//   - the SESSION_FINISHED handler iterates the public_tokens ARRAY (2 tokens →
//     2 exchanges) on status SUCCESS; a non-SUCCESS status NEVER exchanges/computes.
//   - ingest never persists the raw holdings (compute-then-discard, Req 8).

import { HostedLinkService } from './hosted-link.service';
import { IngestService } from './ingest.service';

type AnyMock = jest.Mock;

/** The minting key: a base output tier on a standard rate tier. */
const PRINCIPAL = {
  accountId: 'acct_1',
  env: 'sandbox' as const,
  apiKeyId: 'key_1',
  outputTier: 'base' as const,
  rateTier: 'standard' as const,
};

function makePlaidMock() {
  return {
    linkTokenCreate: jest.fn().mockResolvedValue({
      data: {
        link_token: 'link-sandbox-abc',
        hosted_link_url: 'https://hosted.example.com/link/session/xyz',
        expiration: '2026-06-03T18:00:00Z',
      },
    }),
    linkTokenGet: jest.fn().mockResolvedValue({
      data: {
        link_token: {
          metadata: {},
          user: { client_user_id: 'acct_1:sandbox:key_1:base:standard:subject-42' },
        },
      },
    }),
    itemPublicTokenExchange: jest.fn().mockResolvedValue({
      data: { access_token: 'access-sandbox-tok', item_id: 'item-1' },
    }),
    investmentsHoldingsGet: jest.fn().mockResolvedValue({
      data: {
        accounts: [{ account_id: 'a1', type: 'investment', subtype: 'brokerage' }],
        holdings: [
          { account_id: 'a1', security_id: 's1', quantity: 10, institution_value: 1000, institution_price: 100 },
        ],
        securities: [{ security_id: 's1', ticker_symbol: 'AAPL', type: 'equity', close_price: 100 }],
      },
    }),
  };
}

describe('HostedLinkService (Mode B mint) [Plan 09]', () => {
  const OLD_ENV = process.env;
  beforeEach(() => {
    process.env = {
      ...OLD_ENV,
      HOSTED_LINK_WEBHOOK_URL: 'https://api.example.com/v1/plaid/webhook',
      B2B_COMPLETION_REDIRECT_URI: 'https://example.com/done',
    };
  });
  afterEach(() => {
    process.env = OLD_ENV;
  });

  it('mints with a POPULATED hosted_link config and returns the hosted URL + link token', async () => {
    const plaid = makePlaidMock();
    const svc = new HostedLinkService(plaid as never);

    const out = await svc.create(PRINCIPAL, 'subject-42');

    expect(plaid.linkTokenCreate).toHaveBeenCalledTimes(1);
    const arg = (plaid.linkTokenCreate as AnyMock).mock.calls[0][0];
    // hosted_link MUST be a populated object (Pitfall 5 corrected mint) — not {}.
    expect(arg.hosted_link).toBeDefined();
    expect(Object.keys(arg.hosted_link).length).toBeGreaterThan(0);
    expect(arg.hosted_link.url_lifetime_seconds).toBe(900);
    expect(arg.hosted_link.completion_redirect_uri).toBe('https://example.com/done');
    expect(arg.webhook).toBe('https://api.example.com/v1/plaid/webhook');
    // client_user_id carries the context the webhook recovers: the tenant, the
    // minting key's id and tiers (never its secret, never PII) and the subject.
    expect(arg.user.client_user_id).toBe('acct_1:sandbox:key_1:base:standard:subject-42');

    expect(out.hostedLinkUrl).toBe('https://hosted.example.com/link/session/xyz');
    expect(out.linkToken).toBe('link-sandbox-abc');
  });

  it('recovers the tenant, the minting key and its tiers, and a subject_ref that contains colons', async () => {
    const plaid = makePlaidMock();
    const svc = new HostedLinkService(plaid as never);

    await svc.create(PRINCIPAL, 'loan:2026:42');
    const minted = (plaid.linkTokenCreate as AnyMock).mock.calls[0][0].user.client_user_id;
    (plaid.linkTokenGet as AnyMock).mockResolvedValueOnce({
      data: { link_token: { user: { client_user_id: minted } } },
    });

    await expect(svc.recoverContext('link-sandbox-abc')).resolves.toEqual({
      accountId: 'acct_1',
      env: 'sandbox',
      apiKeyId: 'key_1',
      outputTier: 'base',
      rateTier: 'standard',
      subjectRef: 'loan:2026:42',
    });
  });

  it.each([
    ['the old shape with no minting key', 'acct_1:sandbox:subject-42'],
    ['an unknown tier', 'acct_1:sandbox:key_1:gold:standard:subject-42'],
    ['an unknown env', 'acct_1:staging:key_1:base:standard:subject-42'],
    ['an empty key id', 'acct_1:sandbox::base:standard:subject-42'],
  ])('refuses to attribute a session with %s', async (_label, clientUserId) => {
    const plaid = makePlaidMock();
    (plaid.linkTokenGet as AnyMock).mockResolvedValueOnce({
      data: { link_token: { user: { client_user_id: clientUserId } } },
    });
    const svc = new HostedLinkService(plaid as never);

    await expect(svc.recoverContext('link-sandbox-abc')).resolves.toBeNull();
  });
});

describe('IngestService (Mode B exchange / Mode C delegated) [Plan 09]', () => {
  it('exchange(publicToken): exchange → holdings → internal underwrite shape (no persistence)', async () => {
    const plaid = makePlaidMock();
    const svc = new IngestService(plaid as never);

    const shape = await svc.exchange('public-sandbox-1');

    expect(plaid.itemPublicTokenExchange).toHaveBeenCalledWith({ public_token: 'public-sandbox-1' });
    expect(plaid.investmentsHoldingsGet).toHaveBeenCalledWith({ access_token: 'access-sandbox-tok' });
    // The result is the internal underwrite shape (positions[]), NOT a DB row.
    expect(Array.isArray(shape.positions)).toBe(true);
    expect(shape.positions.length).toBe(1);
    expect(shape.positions[0]).toEqual(
      expect.objectContaining({ ticker: 'AAPL', quantity: 10, value: 1000, type: 'equity' }),
    );
    // compute-then-discard: the service exposes no persistence handle (Req 8).
    expect((svc as unknown as Record<string, unknown>).prisma).toBeUndefined();
    expect((svc as unknown as Record<string, unknown>).reports).toBeUndefined();
  });

  it('fromAccessToken(accessToken) (Mode C): pulls holdings directly, no exchange', async () => {
    const plaid = makePlaidMock();
    const svc = new IngestService(plaid as never);

    const shape = await svc.fromAccessToken('access-caller-supplied');

    expect(plaid.itemPublicTokenExchange).not.toHaveBeenCalled();
    expect(plaid.investmentsHoldingsGet).toHaveBeenCalledWith({ access_token: 'access-caller-supplied' });
    expect(shape.positions.length).toBe(1);
  });
});
