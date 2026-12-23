// Local Plaid stand-in for the portfolio copy (PLAID_MODE=standin).
//
// Implements the PlaidApi methods the B2B API calls, with Plaid-shaped
// responses, so the real Mode B (Hosted Link) and Mode C (delegated access
// token) code runs with no network calls and no Plaid credentials:
//
//   linkTokenCreate             Mode B mint: a stand-in link token. Plaid would
//                               return a hosted page address; there is no hosted
//                               page here, so the URL is a local placeholder.
//   linkTokenGet                Mode B webhook: recovers the tenant context the
//                               mint encoded into client_user_id.
//   itemPublicTokenExchange     Mode B webhook: public-standin-<sample> becomes
//                               access-standin-<sample>.
//   investmentsHoldingsGet      Modes B and C: the sample holdings behind an
//                               access-standin-<sample> token.
//   webhookVerificationKeyGet   The public half of a key pair made at startup.
//                               signWebhook() signs with the private half, so a
//                               simulated SESSION_FINISHED webhook passes the
//                               real PlaidWebhookGuard (ES256 JWT + body hash).
//
// Sample portfolios (the <sample> part of a token):
//   diversified   four US stocks plus cash: approved
//   covered-call  100 AAPL shares with one short AAPL call against them:
//                 approved, the covered option leg dropped from collateral
//   naked-call    one short AAPL call with no shares behind it: denied

import { createHash, generateKeyPairSync, randomUUID, sign, type KeyObject } from 'node:crypto';
import type { AccountBase, Holding, Security } from 'plaid';

interface SampleHolding {
  ticker: string;
  name: string;
  quantity: number;
  price: number;
  costBasis: number | null;
  mic: string;
  option?: {
    contract_type: 'call' | 'put';
    expiration_date: string;
    strike_price: number;
    underlying_security_ticker: string;
  };
}

interface SamplePortfolio {
  institution: string;
  mask: string;
  cash: number;
  holdings: SampleHolding[];
}

export const STANDIN_SAMPLES: Record<string, SamplePortfolio> = {
  diversified: {
    institution: 'Sample Brokerage',
    mask: '1111',
    cash: 2_500,
    holdings: [
      { ticker: 'AAPL', name: 'Apple Inc.', quantity: 50, price: 188, costBasis: 7_000, mic: 'XNAS' },
      { ticker: 'MSFT', name: 'Microsoft Corp.', quantity: 30, price: 420, costBasis: 9_000, mic: 'XNAS' },
      { ticker: 'JNJ', name: 'Johnson & Johnson', quantity: 40, price: 160, costBasis: 5_500, mic: 'XNYS' },
      { ticker: 'KO', name: 'Coca-Cola Co.', quantity: 80, price: 60, costBasis: 4_000, mic: 'XNYS' },
    ],
  },
  'covered-call': {
    institution: 'Sample Brokerage',
    mask: '2222',
    cash: 0,
    holdings: [
      { ticker: 'AAPL', name: 'Apple Inc.', quantity: 100, price: 188, costBasis: 15_000, mic: 'XNAS' },
      {
        ticker: 'AAPL 270618C00260000',
        name: 'AAPL Jun 2027 260 Call',
        quantity: -100,
        price: 2.5,
        costBasis: null,
        mic: 'XNAS',
        option: {
          contract_type: 'call',
          expiration_date: '2027-06-18',
          strike_price: 260,
          underlying_security_ticker: 'AAPL',
        },
      },
    ],
  },
  'naked-call': {
    institution: 'Sample Brokerage',
    mask: '3333',
    cash: 0,
    holdings: [
      {
        ticker: 'AAPL 270618C00200000',
        name: 'AAPL Jun 2027 200 Call',
        quantity: -100,
        price: 2.5,
        costBasis: null,
        mic: 'XNAS',
        option: {
          contract_type: 'call',
          expiration_date: '2027-06-18',
          strike_price: 200,
          underlying_security_ticker: 'AAPL',
        },
      },
    ],
  },
};

export const STANDIN_SAMPLE_NAMES = Object.keys(STANDIN_SAMPLES);

/**
 * Shaped like the Plaid SDK's error for a rejected request (an HTTP 400 with a
 * Plaid error code), so callPlaid() maps it the same way: a 400 to the caller.
 */
class StandInError extends Error {
  readonly response: { status: number; data: { error_type: string; error_code: string } };
  constructor(message: string, errorCode = 'INVALID_INPUT') {
    super(message);
    this.name = 'PlaidStandInError';
    this.response = { status: 400, data: { error_type: 'INVALID_INPUT', error_code: errorCode } };
  }
}

function sampleFor(token: string, prefix: 'access' | 'public'): [string, SamplePortfolio] {
  const m = new RegExp(`^${prefix}-standin-([a-z-]+)$`).exec(token);
  const sample = m ? STANDIN_SAMPLES[m[1]] : undefined;
  if (!m || !sample) {
    throw new StandInError(
      `not a stand-in ${prefix} token; use ${prefix}-standin-<${STANDIN_SAMPLE_NAMES.join('|')}>`,
      prefix === 'access' ? 'INVALID_ACCESS_TOKEN' : 'INVALID_PUBLIC_TOKEN',
    );
  }
  return [m[1], sample];
}

const ok = <T>(data: T) => Promise.resolve({ data });

const base64url = (b: Buffer | string) => Buffer.from(b).toString('base64url');

export class PlaidStandInClient {
  /** link_token -> the client_user_id it was minted with. */
  private readonly links = new Map<string, string>();
  /** A webhook signing key pair made at startup; the key id is random too. */
  private readonly keyId = `standin-${randomUUID()}`;
  private readonly keys: { privateKey: KeyObject; publicKey: KeyObject } =
    generateKeyPairSync('ec', { namedCurve: 'P-256' });

  linkTokenCreate(req: { user: { client_user_id: string } }) {
    const linkToken = `link-standin-${randomUUID()}`;
    this.links.set(linkToken, req.user.client_user_id);
    return ok({
      link_token: linkToken,
      // No hosted page exists offline: a placeholder in place of Plaid's URL.
      hosted_link_url: `standin:hosted-link/${linkToken}`,
      expiration: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
      request_id: randomUUID(),
    });
  }

  linkTokenGet(req: { link_token: string }) {
    const clientUserId = this.links.get(req.link_token);
    if (!clientUserId) return Promise.reject(new StandInError('unknown stand-in link token'));
    return ok({
      link_token: { user: { client_user_id: clientUserId } },
      request_id: randomUUID(),
    });
  }

  /** True when the link token was minted by this process. */
  knowsLinkToken(linkToken: string): boolean {
    return this.links.has(linkToken);
  }

  itemPublicTokenExchange(req: { public_token: string }) {
    try {
      const [name] = sampleFor(req.public_token, 'public');
      return ok({
        access_token: `access-standin-${name}`,
        item_id: `item-standin-${name}`,
        request_id: randomUUID(),
      });
    } catch (e) {
      return Promise.reject(e);
    }
  }

  investmentsHoldingsGet(req: { access_token: string }) {
    let name: string;
    let sample: SamplePortfolio;
    try {
      [name, sample] = sampleFor(req.access_token, 'access');
    } catch (e) {
      return Promise.reject(e);
    }
    const investmentAccount = `standin-${name}-investment`;
    const cashAccount = `standin-${name}-cash`;
    const asOf = new Date().toISOString().slice(0, 10);
    const securityId = (h: SampleHolding) => `standin-${h.ticker.replace(/\s+/g, '-')}`;
    const value = (h: SampleHolding) => Math.round(h.quantity * h.price * 100) / 100;

    const securities: Partial<Security>[] = sample.holdings.map((h) => ({
      security_id: securityId(h),
      ticker_symbol: h.option ? null : h.ticker,
      name: h.name,
      type: h.option ? 'derivative' : 'equity',
      subtype: h.option ? 'option' : 'common stock',
      close_price: h.price,
      close_price_as_of: asOf,
      iso_currency_code: 'USD',
      market_identifier_code: h.mic,
      is_cash_equivalent: false,
      option_contract: h.option ?? null,
    })) as Partial<Security>[];

    const holdings: Partial<Holding>[] = sample.holdings.map((h) => ({
      account_id: investmentAccount,
      security_id: securityId(h),
      quantity: h.quantity,
      institution_price: h.price,
      institution_price_as_of: asOf,
      institution_value: value(h),
      cost_basis: h.costBasis,
      iso_currency_code: 'USD',
    }));

    const balance = (current: number) => ({
      current: Math.round(current * 100) / 100,
      available: null,
      limit: null,
      iso_currency_code: 'USD',
      unofficial_currency_code: null,
    });
    const accounts: Partial<AccountBase>[] = [
      {
        account_id: investmentAccount,
        name: `${sample.institution} Brokerage`,
        official_name: null,
        mask: sample.mask,
        type: 'investment' as AccountBase['type'],
        subtype: 'brokerage' as AccountBase['subtype'],
        balances: balance(holdings.reduce((s, h) => s + (h.institution_value ?? 0), 0)),
      },
    ];
    if (sample.cash > 0) {
      accounts.push({
        account_id: cashAccount,
        name: `${sample.institution} Cash`,
        official_name: null,
        mask: sample.mask,
        type: 'depository' as AccountBase['type'],
        subtype: 'cash management' as AccountBase['subtype'],
        balances: balance(sample.cash),
      });
    }
    return ok({ accounts, holdings, securities, request_id: randomUUID() });
  }

  webhookVerificationKeyGet(req: { key_id: string }) {
    if (req.key_id !== this.keyId) {
      return Promise.reject(new StandInError('unknown webhook key id'));
    }
    const jwk = this.keys.publicKey.export({ format: 'jwk' });
    return ok({
      key: { ...jwk, alg: 'ES256', kid: this.keyId, use: 'sig' },
      request_id: randomUUID(),
    });
  }

  /**
   * Sign a webhook body the way Plaid does: an ES256 JWT in the
   * Plaid-Verification header, carrying the SHA-256 of the exact body bytes.
   */
  signWebhook(rawBody: string): string {
    const header = base64url(JSON.stringify({ alg: 'ES256', kid: this.keyId, typ: 'JWT' }));
    const payload = base64url(
      JSON.stringify({
        iat: Math.floor(Date.now() / 1000),
        request_body_sha256: createHash('sha256').update(rawBody).digest('hex'),
      }),
    );
    const signature = sign('sha256', Buffer.from(`${header}.${payload}`), {
      key: this.keys.privateKey,
      dsaEncoding: 'ieee-p1363',
    });
    return `${header}.${payload}.${base64url(signature)}`;
  }
}
