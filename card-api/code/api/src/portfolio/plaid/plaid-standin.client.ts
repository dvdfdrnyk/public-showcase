// Local Plaid stand-in for the portfolio copy (PLAID_MODE=standin).
//
// Implements the handful of PlaidApi methods the API calls, with Plaid-shaped
// responses, so PortfolioService runs its real link, exchange, refresh and
// cash-lookup code with no network calls and no Plaid credentials. Access
// tokens are stored and encrypted by the real secrets service, exactly as a
// Plaid token would be.
//
// Tokens carry which sample holdings they stand for:
//   public-standin-<id>               from the cardholder app's mock Plaid sheet
//                                     (id 1, 2 or 3; see standin-fixtures.ts)
//   access-standin-brokerage-<id>-<n> what the exchange returns for it
//   access-standin-roster-<itemLabel> stored by POST /dev/seed-roster for each
//                                     seeded roster account (see seed-roster.ts)

import { randomUUID } from 'crypto';
import type { AccountBase, Holding, Security } from 'plaid';
import { ROSTER, type RosterHolding } from '../../dev/seed-roster';
import { STANDIN_BROKERAGES, anchorPrice } from '../../standin/standin-fixtures';

interface ResolvedItem {
  institutionId: string;
  institutionName: string;
  mask: string;
  holdings: Array<{
    ticker: string;
    quantity: number;
    price: number;
    costBasis?: number;
    optionContract?: RosterHolding['optionContract'];
  }>;
}

class StandInError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PlaidStandInError';
  }
}

/** Look up the sample holdings an access token stands for. */
function resolve(accessToken: string): ResolvedItem {
  const brokerage = /^access-standin-brokerage-(\w+)-/.exec(accessToken);
  if (brokerage) {
    const b = STANDIN_BROKERAGES[brokerage[1]];
    if (!b) throw new StandInError(`unknown stand-in brokerage in token`);
    return {
      institutionId: b.institutionId,
      institutionName: b.name,
      mask: b.mask,
      holdings: b.holdings.map((h) => ({ ...h, price: anchorPrice(h.ticker) })),
    };
  }
  const roster = /^access-standin-roster-(.+)$/.exec(accessToken);
  if (roster) {
    for (const entry of ROSTER) {
      const acct = entry.accounts.find((a) => a.itemLabel === roster[1]);
      if (acct) {
        return {
          institutionId: 'ins_standin_roster',
          institutionName: acct.institutionName,
          mask: '0000',
          holdings: acct.holdings.map((h) => ({
            ticker: h.ticker,
            quantity: h.quantity,
            price: h.closePrice ?? h.institutionValue / Math.abs(h.quantity || 1),
            costBasis: h.costBasis,
            optionContract: h.optionContract,
          })),
        };
      }
    }
  }
  throw new StandInError('not a stand-in access token');
}

const ok = <T>(data: T) => Promise.resolve({ data });

export class PlaidStandInClient {
  linkTokenCreate(_req: unknown) {
    return ok({
      link_token: `link-standin-${randomUUID()}`,
      expiration: new Date(Date.now() + 4 * 60 * 60 * 1000).toISOString(),
      request_id: randomUUID(),
    });
  }

  itemPublicTokenExchange(req: { public_token: string }) {
    const m = /^public-standin-(\w+)$/.exec(req.public_token);
    if (!m || !STANDIN_BROKERAGES[m[1]]) {
      return Promise.reject(new StandInError('invalid stand-in public token'));
    }
    const n = randomUUID().slice(0, 8);
    return ok({
      access_token: `access-standin-brokerage-${m[1]}-${n}`,
      item_id: `item-standin-${m[1]}-${n}`,
      request_id: randomUUID(),
    });
  }

  itemGet(req: { access_token: string }) {
    const r = resolve(req.access_token);
    return ok({ item: { institution_id: r.institutionId }, request_id: randomUUID() });
  }

  institutionsGetById(req: { institution_id: string }) {
    const b = Object.values(STANDIN_BROKERAGES).find((x) => x.institutionId === req.institution_id);
    return ok({
      institution: { institution_id: req.institution_id, name: b?.name ?? 'Demo Brokerage' },
      request_id: randomUUID(),
    });
  }

  investmentsHoldingsGet(req: { access_token: string }) {
    const r = resolve(req.access_token);
    const accountId = `standin-account-${r.mask}`;
    const asOf = new Date().toISOString().slice(0, 10);
    const securities: Partial<Security>[] = r.holdings.map((h) => ({
      security_id: `standin-${h.ticker}${h.optionContract ? '-option' : ''}`,
      ticker_symbol: h.optionContract ? null : h.ticker,
      name: h.ticker,
      type: h.optionContract ? 'derivative' : 'equity',
      subtype: h.optionContract ? 'option' : null,
      close_price: h.price,
      close_price_as_of: asOf,
      iso_currency_code: 'USD',
      option_contract: h.optionContract ?? null,
    })) as Partial<Security>[];
    const holdings: Partial<Holding>[] = r.holdings.map((h) => ({
      account_id: accountId,
      security_id: `standin-${h.ticker}${h.optionContract ? '-option' : ''}`,
      quantity: h.quantity,
      institution_price: h.price,
      institution_price_as_of: asOf,
      institution_value: Math.round(h.quantity * h.price * 100) / 100,
      cost_basis: h.costBasis ?? null,
      iso_currency_code: 'USD',
    }));
    const total = holdings.reduce((s, h) => s + (h.institution_value ?? 0), 0);
    const accounts: Partial<AccountBase>[] = [
      {
        account_id: accountId,
        name: `${r.institutionName} Brokerage`,
        official_name: null,
        mask: r.mask,
        type: 'investment' as AccountBase['type'],
        subtype: 'brokerage' as AccountBase['subtype'],
        balances: {
          current: Math.round(total * 100) / 100,
          available: null,
          limit: null,
          iso_currency_code: 'USD',
          unofficial_currency_code: null,
        },
      },
    ];
    return ok({ accounts, holdings, securities, request_id: randomUUID() });
  }

  accountsBalanceGet(req: { access_token: string }) {
    resolve(req.access_token);
    // Sample brokerages hold no cash accounts.
    return ok({ accounts: [], request_id: randomUUID() });
  }

  investmentsAuthGet(_req: unknown) {
    // ACATS capture is optional and best-effort in PortfolioService.
    return Promise.reject(new StandInError('investments_auth is not part of the stand-in'));
  }

  webhookVerificationKeyGet(_req: unknown) {
    // Plaid webhooks are not used locally.
    return Promise.reject(new StandInError('webhooks are not part of the stand-in'));
  }
}
