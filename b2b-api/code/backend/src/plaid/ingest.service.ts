// ingest.service.ts — Plaid holdings → the internal underwrite shape (Plan 09,
// Modes B/C). COMPUTE-THEN-DISCARD (Req 8 / T-09-36): this service holds NO
// PrismaService and NO ReportsRepository — it only translates a Plaid holdings
// response into the same internal shape Mode A converges on (positions[] +
// cash_value) and hands it back to the caller (the webhook controller / Mode C
// endpoint), which feeds the shared @23-street/risk-core compute path and NEVER
// persists the raw holdings. The translated holdings live only in memory for the
// duration of the request.
//
// Two entry points:
//   - exchange(publicToken)  : Mode B — itemPublicTokenExchange → investmentsHoldingsGet
//   - fromAccessToken(token) : Mode C — investmentsHoldingsGet directly (caller-supplied token)
//
// Reuses ONLY the exchange + holdings-ingest half of Phase 8's
// portfolio.service.ts (Pitfall 5): no Link widget, no DB write, no secrets vault.

import { Inject, Injectable } from '@nestjs/common';
import {
  PlaidApi,
  type Holding,
  type InvestmentAccount,
  type Security as PlaidSecurity,
} from 'plaid';
import { PLAID_CLIENT } from './plaid-client.provider';
import { callPlaid } from './plaid-call';

/**
 * The internal underwrite shape Modes A/B/C all converge on. Mirrors the
 * ModeARequestDto field set the eligibility + risk-input adapters already consume
 * — positions[] with the 5.1a eligibility columns + a cash_value. (NOT the raw
 * Plaid response; the holdings are mapped then discarded.)
 */
export interface IngestedPortfolio {
  positions: Array<{
    ticker: string | null;
    quantity: number;
    value: number;
    cost_basis: number | null;
    type: string;
    subtype: string | null;
    option_contract: unknown | null;
    fixed_income: unknown | null;
    market_identifier_code: string | null;
    cfi_code: string | null;
    is_cash_equivalent: boolean;
  }>;
  cash_value: number;
}

@Injectable()
export class IngestService {
  constructor(@Inject(PLAID_CLIENT) private readonly plaid: PlaidApi) {}

  /**
   * Mode B: exchange a public_token for an access_token, pull holdings, map to the
   * internal shape. The access_token is short-lived/local — never persisted
   * (compute-then-discard, Req 8).
   */
  async exchange(publicToken: string): Promise<IngestedPortfolio> {
    const { data } = await callPlaid('token exchange', () =>
      this.plaid.itemPublicTokenExchange({ public_token: publicToken }),
    );
    return this.fromAccessToken(data.access_token);
  }

  /**
   * Mode C (and the Mode B tail): pull holdings for an access token and map to the
   * internal underwrite shape. The token (caller-supplied for Mode C) is used only
   * for this server-side pull — never echoed/logged/persisted (T-09-35).
   */
  async fromAccessToken(accessToken: string): Promise<IngestedPortfolio> {
    // callPlaid: a rejected token is a 400 and the SDK error (which holds the
    // token and the Plaid credentials) is never logged as it is.
    const resp = await callPlaid('holdings', () =>
      this.plaid.investmentsHoldingsGet({ access_token: accessToken }),
    );
    return this.toInternalShape(resp.data.holdings, resp.data.securities, resp.data.accounts);
  }

  /**
   * Map Plaid Holding[]/Security[]/AccountBase[] to the internal positions[] +
   * cash_value. The 5.1a eligibility columns ride along so classifyHoldings runs
   * on a Plaid-verified portfolio exactly as it does for Mode A. Cash-equivalent
   * holdings + depository/cash balances flow into cash_value.
   */
  private toInternalShape(
    holdings: Holding[],
    securities: PlaidSecurity[],
    accounts: InvestmentAccount[],
  ): IngestedPortfolio {
    const securityById = new Map<string, PlaidSecurity>();
    for (const s of securities) securityById.set(s.security_id, s);

    const positions: IngestedPortfolio['positions'] = [];
    let cashValue = 0;

    for (const h of holdings) {
      const sec = securityById.get(h.security_id);
      const value = h.institution_value ?? 0;
      if (sec?.is_cash_equivalent) {
        cashValue += value;
        continue;
      }
      positions.push({
        ticker: sec?.ticker_symbol ?? null,
        quantity: h.quantity ?? 0,
        value,
        cost_basis: h.cost_basis ?? null,
        type: this.mapType(sec?.type ?? null),
        subtype: sec?.subtype ?? null,
        option_contract: (sec?.option_contract ?? null) as unknown,
        fixed_income: (sec?.fixed_income ?? null) as unknown,
        market_identifier_code: sec?.market_identifier_code ?? null,
        cfi_code: sec?.cfi_code ?? null,
        is_cash_equivalent: sec?.is_cash_equivalent ?? false,
      });
    }

    // Depository / cash-management account balances contribute to cash collateral.
    for (const acct of accounts) {
      if (acct.type === 'depository' || acct.subtype === 'cash management') {
        cashValue += Number(acct.balances?.current ?? acct.balances?.available ?? 0);
      }
    }

    return { positions, cash_value: cashValue };
  }

  /** Normalise the Plaid security `type` to the engine's SECURITY_TYPES vocabulary. */
  private mapType(plaidType: string | null): string {
    switch (plaidType) {
      case 'equity':
      case 'etf':
      case 'mutual fund':
        return 'equity';
      case 'derivative':
        return 'derivative';
      case 'fixed income':
        return 'fixed income';
      default:
        return 'other';
    }
  }
}
