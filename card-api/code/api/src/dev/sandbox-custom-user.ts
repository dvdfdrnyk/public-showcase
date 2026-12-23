// Phase 08 resume — Plaid Sandbox custom-user config (real tickers).
//
// Source of truth for POST /dev/seed-plaid-sandbox. The default First Platypus
// Bank investments fixture returns SYNTHETIC tickers (NHX105509, ACHN, MIPTX, …)
// that the risk engine's market-data layer (Yahoo / soon Massive) cannot price —
// which is why connected verdicts/charts fell back to placeholders. This config
// replaces them with the cardholder app's REAL mock portfolio (standard-card
// datasetV1), so a sandbox connect yields a portfolio the engine CAN price
// historically (real chart curve + per-position %) and a real (non-placeholder)
// verdict.
//
// Mechanism: Plaid Sandbox custom user — `override_username: 'user_custom'` +
// this config as `override_password` on /sandbox/public_token/create. All 15 are
// plain long equities (no options/short/fixed-income) so the Phase 5.1
// eligibility gate passes them and the engine (stocks/ETFs) prices every one.

export const SANDBOX_INSTITUTION_ID = 'ins_109508'; // First Platypus Bank (credential flow)

// [ticker, name, shares, close(4/28/2026)] — mirrors standard-card datasetV1
// holdings + the hand-tuned closes that size the demo portfolio to ~$128.4k.
export const SANDBOX_CUSTOM_POSITIONS: ReadonlyArray<
  readonly [ticker: string, name: string, shares: number, close: number]
> = [
  ['LLY', 'Eli Lilly and Co', 20, 874.0],
  ['PFE', 'Pfizer Inc', 161, 26.48],
  ['MO', 'Altria Group Inc', 84, 67.8],
  ['CCJ', 'Cameco Corp', 48, 116.31],
  ['UUUU', 'Energy Fuels Inc', 138, 20.59],
  ['BA', 'Boeing Co', 36, 230.72],
  ['ITW', 'Illinois Tool Works Inc', 36, 268.47],
  ['PLTR', 'Palantir Technologies Inc', 51, 141.54],
  ['GS', 'Goldman Sachs Group Inc', 15, 926.55],
  ['MCD', "McDonald's Corp", 34, 292.39],
  ['D', 'Dominion Energy Inc', 112, 62.89],
  ['DUK', 'Duke Energy Corp', 55, 127.8],
  ['CVX', 'Chevron Corp', 45, 188.36],
  ['META', 'Meta Platforms Inc', 25, 671.34],
  ['KMI', 'Kinder Morgan Inc', 133, 31.79],
];

export interface PlaidCustomUserConfig {
  override_accounts: Array<{
    type: string;
    subtype: string;
    starting_balance: number;
    meta: { name: string; number: string };
    holdings: Array<{
      institution_price: number;
      institution_price_as_of: string;
      quantity: number;
      cost_basis?: number;
      currency: string;
      security: {
        ticker_symbol: string;
        name: string;
        type: string;
        currency: string;
        option_contract?: {
          contract_type: 'call' | 'put';
          expiration_date: string;
          strike_price: number;
          underlying_security_ticker: string;
        };
      };
    }>;
  }>;
}

/** One holding for the generic custom-user builder (equity or option leg). */
export interface CustomHolding {
  ticker: string;
  name?: string;
  quantity: number;
  price: number;
  /** Total cost basis (qty × entry price) → real per-position PnL. */
  costBasis?: number;
  /** Defaults to 'equity'; use 'derivative' for an option leg. */
  securityType?: string;
  optionContract?: {
    contract_type: 'call' | 'put';
    expiration_date: string;
    strike_price: number;
    underlying_security_ticker: string;
  };
}

/**
 * Build a one-account Plaid custom-user config from explicit holdings (with real
 * prices supplied by the caller). Used by the live roster seeder, which fetches
 * each ticker's real close and computes quantities before calling this.
 * starting_balance = Σ(quantity × price) so the account balance is consistent.
 */
export function buildCustomUserConfig(account: {
  accountName: string;
  accountMask?: string;
  priceAsOf?: string;
  holdings: CustomHolding[];
}): PlaidCustomUserConfig {
  const startingBalance = account.holdings.reduce((sum, h) => sum + h.quantity * h.price, 0);
  return {
    override_accounts: [
      {
        type: 'investment',
        subtype: 'brokerage',
        starting_balance: Number(startingBalance.toFixed(2)),
        meta: { name: account.accountName, number: account.accountMask ?? '0000' },
        holdings: account.holdings.map((h) => ({
          institution_price: h.price,
          institution_price_as_of: account.priceAsOf ?? '2026-04-28',
          quantity: h.quantity,
          ...(h.costBasis != null ? { cost_basis: Number(h.costBasis.toFixed(2)) } : {}),
          currency: 'USD',
          security: {
            ticker_symbol: h.ticker,
            name: h.name ?? h.ticker,
            type: h.securityType ?? 'equity',
            currency: 'USD',
            ...(h.optionContract ? { option_contract: h.optionContract } : {}),
          },
        })),
      },
    ],
  };
}

/** Build the Plaid Sandbox custom-user config from the canonical positions. */
export function buildSandboxCustomUserConfig(): PlaidCustomUserConfig {
  const total = SANDBOX_CUSTOM_POSITIONS.reduce((sum, [, , q, p]) => sum + q * p, 0);
  return {
    override_accounts: [
      {
        type: 'investment',
        subtype: 'brokerage',
        starting_balance: Number(total.toFixed(2)),
        meta: { name: 'Brokerage Account', number: '4729' },
        holdings: SANDBOX_CUSTOM_POSITIONS.map(([ticker, name, quantity, price]) => ({
          institution_price: price,
          institution_price_as_of: '2026-04-28',
          quantity,
          currency: 'USD',
          security: { ticker_symbol: ticker, name, type: 'equity', currency: 'USD' },
        })),
      },
    ],
  };
}
