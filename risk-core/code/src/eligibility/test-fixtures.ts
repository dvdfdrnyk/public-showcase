/**
 * Phase 5.1 — F1..F13 test fixtures per PLAID-COLLATERAL-FILTER-MAPPING.md §7.
 *   F11 added 2026-05-14 (CCJ dual-listed common stock baseline).
 *   F12 + F13 added 2026-05-15 session B (TSM US-listed and null-MIC ADRs)
 *   alongside the T3-06 team-ratified classifier relocate.
 *
 * Each factory returns a `Fixture` ({ holdings, securities, accounts }) typed
 * against Plaid SDK 42.2.0 (`Holding`, `Security`, `AccountBase`). All fixtures
 * use a single brokerage account; multi-account roll-up is exercised in Plan 03.
 *
 * Gotcha #1 from PLAID-COLLATERAL-FILTER-MAPPING.md §5 (load-bearing):
 *   Option `Holding.quantity` is `contracts × 100` per api.d.ts:24637.
 *   A 1-contract short call → `quantity: -100`. The cover comparison is
 *   `equity_shares ≥ option_quantity`, NOT `equity_shares ≥ 100 × option_quantity`.
 *
 * Non-essential SDK fields (sedol, institution_id, proxy_security_id, sector,
 * industry, update_datetime, balances, mask, etc.) are populated with minimal
 * valid shapes via `as`-cast to keep fixtures focused on the eligibility-relevant
 * fields (type, subtype, ticker_symbol, option_contract, fixed_income, quantity,
 * iso_currency_code, market_identifier_code).
 */
import type { Holding, Security as PlaidSecurity, AccountBase } from 'plaid';

export type Fixture = {
  holdings: Holding[];
  securities: PlaidSecurity[];
  accounts: AccountBase[];
};

const brokerageAccount: AccountBase = {
  account_id: 'acct-1',
  balances: {
    available: null,
    current: null,
    iso_currency_code: 'USD',
    limit: null,
    unofficial_currency_code: null,
  },
  mask: '0001',
  name: 'Brokerage',
  official_name: 'Brokerage Account',
  type: 'investment',
  subtype: 'brokerage',
  persistent_account_id: null,
} as unknown as AccountBase;

function equitySec(security_id: string, ticker: string, opts: Partial<PlaidSecurity> = {}): PlaidSecurity {
  return {
    security_id,
    ticker_symbol: ticker,
    type: 'equity',
    subtype: 'common stock',
    option_contract: null,
    fixed_income: null,
    iso_currency_code: 'USD',
    unofficial_currency_code: null,
    market_identifier_code: 'XNAS',
    cfi_code: null,
    is_cash_equivalent: false,
    cusip: null,
    isin: null,
    sedol: null,
    institution_security_id: null,
    institution_id: null,
    proxy_security_id: null,
    name: null,
    close_price: null,
    close_price_as_of: null,
    sector: null,
    industry: null,
    ...opts,
  } as unknown as PlaidSecurity;
}

function optionSec(
  security_id: string,
  underlying: string,
  contract_type: 'put' | 'call',
  strike: number,
  expiration: string,
): PlaidSecurity {
  return equitySec(security_id, '' /* options often null ticker_symbol */, {
    type: 'derivative',
    subtype: 'option',
    ticker_symbol: null,
    option_contract: {
      contract_type,
      expiration_date: expiration,
      strike_price: strike,
      underlying_security_ticker: underlying,
    },
  });
}

function holding(account_id: string, security_id: string, quantity: number, institution_value: number = 0): Holding {
  return {
    account_id,
    security_id,
    quantity,
    institution_value,
    institution_price: 0,
    cost_basis: null,
    vested_quantity: null,
    vested_value: null,
    iso_currency_code: 'USD',
    unofficial_currency_code: null,
    institution_price_as_of: null,
    institution_price_datetime: null,
  } as unknown as Holding;
}

// F1 — Clean equity-only (eligible)
export function makeF1Clean(): Fixture {
  return {
    accounts: [brokerageAccount],
    securities: [equitySec('sec-aapl', 'AAPL')],
    holdings: [holding('acct-1', 'sec-aapl', 50, 9_400)],
  };
}

// F2 — Equity + foreign-listed ADR (BABA on XHKG, dropped via foreign_mic gate,
//      engine sees rest). Under T3-06 team-ratified behavior (2026-05-15), the
//      depositary-receipt subtype is no longer a class-level exclusion: only
//      ADRs whose MIC is explicitly non-US still drop, and they do so via gate
//      #3 (foreign_mic) with the relocated gate #1 effectively unreachable.
//      BABA is modeled here on XHKG (Hong Kong primary listing) to preserve
//      regression coverage for non-US-listed ADR drops — the position drops
//      with reason='foreign_mic' (was 'adr' pre-ratification). F12 + F13
//      lock the team-ratified US-listed and null-MIC ADR pass-through cases.
//      The contrived iso_currency_code='USD' (XHKG-listed BABA actually trades
//      HKD) keeps the gate-#2 currency check from firing first so the
//      regression isolates the MIC-gate drop path.
export function makeF2AdrMix(): Fixture {
  return {
    accounts: [brokerageAccount],
    securities: [
      equitySec('sec-aapl', 'AAPL'),
      equitySec('sec-baba', 'BABA', {
        subtype: 'depositary receipt',
        market_identifier_code: 'XHKG',
      }),
    ],
    holdings: [
      holding('acct-1', 'sec-aapl', 50, 9_400),
      holding('acct-1', 'sec-baba', 30, 2_400),
    ],
  };
}

// F3 — Covered call (call dropped, engine sees underlying equity)
//      100 AAPL shares cover 1 short call contract (quantity: -100 per api.d.ts:24637).
export function makeF3CoveredCall(): Fixture {
  return {
    accounts: [brokerageAccount],
    securities: [
      equitySec('sec-aapl', 'AAPL'),
      optionSec('sec-aapl-c200', 'AAPL', 'call', 200, '2026-12-19'),
    ],
    holdings: [
      holding('acct-1', 'sec-aapl', 100, 18_800),
      holding('acct-1', 'sec-aapl-c200', -100, 250),
    ],
  };
}

// F4 — Naked short call (hard_reject)
export function makeF4NakedShortCall(): Fixture {
  return {
    accounts: [brokerageAccount],
    securities: [optionSec('sec-aapl-c200', 'AAPL', 'call', 200, '2026-12-19')],
    holdings: [holding('acct-1', 'sec-aapl-c200', -100, 250)],
  };
}

// F5 — Long iron condor (4 legs, all dropped as position-level)
//      Long put 180 / short put 190 / short call 210 / long call 220, same expiration.
export function makeF5LongIronCondor(): Fixture {
  return {
    accounts: [brokerageAccount],
    securities: [
      optionSec('sec-p180', 'AAPL', 'put', 180, '2026-12-19'),
      optionSec('sec-p190', 'AAPL', 'put', 190, '2026-12-19'),
      optionSec('sec-c210', 'AAPL', 'call', 210, '2026-12-19'),
      optionSec('sec-c220', 'AAPL', 'call', 220, '2026-12-19'),
    ],
    holdings: [
      holding('acct-1', 'sec-p180', 100, 200),
      holding('acct-1', 'sec-p190', -100, 150),
      holding('acct-1', 'sec-c210', -100, 150),
      holding('acct-1', 'sec-c220', 100, 100),
    ],
  };
}

// F6 — Short iron condor (soft_demote) — mirror of F5 with reversed signs.
export function makeF6ShortIronCondor(): Fixture {
  return {
    accounts: [brokerageAccount],
    securities: [
      optionSec('sec-p180', 'AAPL', 'put', 180, '2026-12-19'),
      optionSec('sec-p190', 'AAPL', 'put', 190, '2026-12-19'),
      optionSec('sec-c210', 'AAPL', 'call', 210, '2026-12-19'),
      optionSec('sec-c220', 'AAPL', 'call', 220, '2026-12-19'),
    ],
    holdings: [
      holding('acct-1', 'sec-p180', -100, 200),
      holding('acct-1', 'sec-p190', 100, 150),
      holding('acct-1', 'sec-c210', 100, 150),
      holding('acct-1', 'sec-c220', -100, 100),
    ],
  };
}

// F7 — Covered put (short stock + short put → soft_demote)
export function makeF7CoveredPut(): Fixture {
  return {
    accounts: [brokerageAccount],
    securities: [
      equitySec('sec-aapl', 'AAPL'),
      optionSec('sec-aapl-p190', 'AAPL', 'put', 190, '2026-12-19'),
    ],
    holdings: [
      holding('acct-1', 'sec-aapl', -100, -18_800), // short stock (Q5 signal)
      holding('acct-1', 'sec-aapl-p190', -100, 200),
    ],
  };
}

// F8 — Long straddle (both legs dropped as position-level)
export function makeF8LongStraddle(): Fixture {
  return {
    accounts: [brokerageAccount],
    securities: [
      optionSec('sec-aapl-c200', 'AAPL', 'call', 200, '2026-12-19'),
      optionSec('sec-aapl-p200', 'AAPL', 'put', 200, '2026-12-19'),
    ],
    holdings: [
      holding('acct-1', 'sec-aapl-c200', 100, 300),
      holding('acct-1', 'sec-aapl-p200', 100, 280),
    ],
  };
}

// F9 — Fixed income (dropped at asset-class step)
export function makeF9FixedIncome(): Fixture {
  return {
    accounts: [brokerageAccount],
    securities: [
      equitySec('sec-tlt', 'TLT', {
        type: 'fixed income',
        subtype: 'bond',
        fixed_income: {
          yield_rate: { percentage: 4.5, type: 'yield_to_maturity' as unknown as never },
          maturity_date: '2050-01-01',
          issue_date: null,
          face_value: 1_000,
        } as unknown as PlaidSecurity['fixed_income'],
      }),
    ],
    holdings: [holding('acct-1', 'sec-tlt', 100, 10_000)],
  };
}

// F10 — Null ticker AND null option_contract → unclassifiable
export function makeF10NullTicker(): Fixture {
  return {
    accounts: [brokerageAccount],
    securities: [
      equitySec('sec-mystery', '', {
        ticker_symbol: null,
        type: 'other',
        subtype: 'other',
        option_contract: null,
      }),
    ],
    holdings: [holding('acct-1', 'sec-mystery', 10, 1_000)],
  };
}

// F11 — Dual-listed Canadian common stock (CCJ) → passes through as equity_long.
//       Documents intent for Tier 3 decision #6 (foreign-listed equities): CCJ
//       is dual-listed (TSX primary, NYSE secondary); a US-cardholder brokerage
//       surfaces the NYSE listing. Faithfully represented (subtype=common stock,
//       MIC=XNYS, iso_currency_code=USD), CCJ should bypass all three foreign-
//       check gates (currency / MIC / relocated ADR subtype) and land as
//       equity_long. F11 is decision-agnostic — `subtype: 'common stock'`
//       bypasses the ADR-subtype gate trivially, so the same assertion is
//       correct under every 1a/1b/1c × 2a/2b/2c combination.
//       Distinct from F2 (BABA, depositary receipt on foreign MIC → drops via
//       foreign_mic gate) and F12/F13 (sponsored ADRs on US/null MIC → pass
//       under team-ratified lenient behavior).
//       This follows the Beta-6 fixture sweep and the team's Tier 3 design
//       decision #6.
export function makeF11DualListedCommon(): Fixture {
  return {
    accounts: [brokerageAccount],
    securities: [
      equitySec('sec-ccj', 'CCJ', {
        // XNYS is already in US_MIC_SET in strategy-classifier.ts:26 — the
        // foreign_mic gate only fires when MIC is non-null AND not allow-listed.
        market_identifier_code: 'XNYS',
        // common stock — CCJ is a direct US-listed share of a Canadian-
        // domiciled issuer, NOT a sponsored ADR. F2 covers the foreign-MIC
        // ADR drop case; F12 + F13 cover the US-listed ADR pass cases.
        subtype: 'common stock',
      }),
    ],
    holdings: [holding('acct-1', 'sec-ccj', 200, 8_400)],
  };
}

// F12 — Sponsored US-listed ADR (TSM ADR, NYSE) → passes through as equity_long.
//       Locks T3-06 team-ratified behavior (2026-05-15): ADRs on US exchanges
//       are NOT excluded. With subtype=depositary receipt + MIC=XNYS + USD,
//       TSM survives all three foreign-check gates and classifies as
//       equity_long. The relocated gate #1 (ADR-subtype) is restricted to
//       non-US-MIC ADRs and is unreachable for this fixture (gate #3 passes
//       on XNYS in US_MIC_SET; gate #1 predicate `MIC != null &&
//       !US_MIC_SET.has(XNYS)` evaluates false). Decision-coupled fixture:
//       under pre-ratification strict behavior TSM would have classified as
//       `foreign/adr`; under team-ratified lenient behavior it passes.
//       Companion to F11 (decision-agnostic common stock) and F13 (null-MIC
//       ADR pass-through case).
export function makeF12UsListedAdr(): Fixture {
  return {
    accounts: [brokerageAccount],
    securities: [
      equitySec('sec-tsm', 'TSM', {
        market_identifier_code: 'XNYS',
        subtype: 'depositary receipt',
      }),
    ],
    holdings: [holding('acct-1', 'sec-tsm', 100, 16_500)],
  };
}

// F13 — Sponsored ADR with null MIC (TSM ADR, MIC=null) → passes through as
//       equity_long. Locks T3-06 team-ratified lenient-1b behavior
//       (2026-05-15) on the known-residual-risk case: Plaid Sandbox routinely
//       surfaces null MIC for legitimately US-listed ADRs (e.g., TSM). Under
//       lenient-1b, the relocated gate #1 predicate `subtype === ADR && MIC
//       != null && !US_MIC_SET.has(MIC)` evaluates false on a null MIC (first
//       conjunct short-circuits) so the holding survives all three foreign
//       gates and classifies as equity_long. F13 is the test-side anchor for
//       the failure-mode audit trail in 06-CONTEXT.md T3-06 — if the team
//       ever flips back to strict-1b (drop null-MIC ADRs), F13's assertion
//       flips to `foreign/adr`.
export function makeF13NullMicAdr(): Fixture {
  return {
    accounts: [brokerageAccount],
    securities: [
      equitySec('sec-tsm-nomic', 'TSM', {
        market_identifier_code: null as unknown as string,
        subtype: 'depositary receipt',
      }),
    ],
    holdings: [holding('acct-1', 'sec-tsm-nomic', 100, 16_500)],
  };
}
