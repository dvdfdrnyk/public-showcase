/**
 * Test-fixture factory for Plaid `Security` objects.
 *
 * Phase 5.1a — created to support the new column writes on `upsertSecurities`
 * (option_contract / fixed_income JSONB + 4 scalar fields). Subsequent phases
 * (Phase 5.1 eligibility, Phase 4 follow-up specs) extend this file rather than
 * duplicate fixture shapes.
 *
 * Per 5.1a-CONTEXT.md `<deferred>` "Plaid Sandbox returns nulls more often than
 * production" — fixtures explicitly populate every field the classifier reads,
 * rather than relying on Plaid Sandbox to return them. Sandbox payloads in
 * production tests are independently tested via tools/test-engine-live.mjs.
 */
import { YieldRateType, type Security } from 'plaid';

/** Base builder. Override individual fields via the partial. */
export function buildSecurity(overrides: Partial<Security> = {}): Security {
  return {
    security_id: 'sec_default',
    isin: null,
    cusip: null,
    sedol: null,
    institution_security_id: null,
    institution_id: null,
    proxy_security_id: null,
    name: 'Default Security',
    ticker_symbol: 'DEFAULT',
    is_cash_equivalent: false,
    type: 'equity',
    subtype: 'common stock',
    close_price: 100,
    close_price_as_of: '2026-05-12',
    update_datetime: null,
    iso_currency_code: 'USD',
    unofficial_currency_code: null,
    market_identifier_code: 'XNYS',
    sector: null,
    industry: null,
    cfi_code: null,
    option_contract: null,
    fixed_income: null,
    ...overrides,
  };
}

/**
 * AAPL Dec-2026 call option fixture.
 * Per 5.1a-CONTEXT.md `<specifics>`: type=derivative, subtype=option,
 * option_contract carries the 4 OptionContract fields verbatim.
 */
export function buildOptionSecurity(overrides: Partial<Security> = {}): Security {
  return buildSecurity({
    security_id: 'sec_option_aapl_call',
    ticker_symbol: 'AAPL261219C00200000',
    name: 'AAPL Dec 2026 200 Call',
    type: 'derivative',
    subtype: 'option',
    is_cash_equivalent: false,
    market_identifier_code: 'XCBO',
    cfi_code: 'OCASPS',
    option_contract: {
      contract_type: 'call',
      expiration_date: '2026-12-19',
      strike_price: 200,
      underlying_security_ticker: 'AAPL',
    },
    fixed_income: null,
    ...overrides,
  });
}

/**
 * US Treasury TIPS bond fixture, maturing in 2030.
 * Per 5.1a-CONTEXT.md `<specifics>`: type=fixed-income,
 * subtype=treasury inflation protected securities,
 * fixed_income carries the 4 FixedIncome fields verbatim.
 * NOTE: uses YieldRateType.Coupon — the canonical YieldRateType value for
 * treasury notes/bonds per Plaid SDK enum at api.d.ts:64115
 * (Coupon | CouponEquivalent | Discount | Yield | Null).
 */
export function buildFixedIncomeSecurity(overrides: Partial<Security> = {}): Security {
  return buildSecurity({
    security_id: 'sec_treasury_tips_2030',
    ticker_symbol: null,
    cusip: '912828W48',
    name: 'US Treasury TIPS 4.25% 2030-05-15',
    type: 'fixed income',
    subtype: 'treasury inflation protected securities',
    is_cash_equivalent: false,
    market_identifier_code: null,
    cfi_code: 'DBVUFR',
    option_contract: null,
    fixed_income: {
      yield_rate: { percentage: 4.25, type: YieldRateType.Coupon },
      maturity_date: '2030-05-15',
      issue_date: '2025-05-15',
      face_value: 1000,
    },
    ...overrides,
  });
}

/**
 * BABA ADR (Alibaba American Depositary Receipt).
 * Per 5.1a-CONTEXT.md `<specifics>`: subtype='depositary receipt',
 * market_identifier_code='XNYS', cfi_code='ESVUFR', type='equity'.
 */
export function buildAdrSecurity(overrides: Partial<Security> = {}): Security {
  return buildSecurity({
    security_id: 'sec_baba_adr',
    ticker_symbol: 'BABA',
    name: 'Alibaba Group Holding Ltd ADR',
    type: 'equity',
    subtype: 'depositary receipt',
    is_cash_equivalent: false,
    market_identifier_code: 'XNYS',
    cfi_code: 'ESVUFR',
    option_contract: null,
    fixed_income: null,
    ...overrides,
  });
}

/**
 * Money-market fund (cash equivalent).
 * Supports the `is_cash_equivalent` round-trip spec in Task 4.
 */
export function buildMoneyMarketSecurity(overrides: Partial<Security> = {}): Security {
  return buildSecurity({
    security_id: 'sec_money_market_vmfxx',
    ticker_symbol: 'VMFXX',
    name: 'Vanguard Federal Money Market Fund',
    type: 'mutual fund',
    subtype: 'money market debt',
    is_cash_equivalent: true,
    market_identifier_code: 'XNAS',
    cfi_code: 'CIQRSS',
    option_contract: null,
    fixed_income: null,
    ...overrides,
  });
}
