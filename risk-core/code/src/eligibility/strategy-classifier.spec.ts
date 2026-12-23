import type { Holding, Security as PlaidSecurity, AccountBase } from 'plaid';

import { classifyHoldings } from './strategy-classifier';
import { SEVERITY_BY_CODE } from './reason-codes';
import {
  makeF1Clean,
  makeF2AdrMix,
  makeF3CoveredCall,
  makeF4NakedShortCall,
  makeF5LongIronCondor,
  makeF6ShortIronCondor,
  makeF7CoveredPut,
  makeF8LongStraddle,
  makeF9FixedIncome,
  makeF10NullTicker,
  makeF11DualListedCommon,
  makeF12UsListedAdr,
  makeF13NullMicAdr,
} from './test-fixtures';

/**
 * Phase 5.1 — F1..F13 table-driven classifier specs + Q3 adversarial corpus.
 * F11 added 2026-05-14 for Tier 3 decision #6 (foreign-listed equities, baseline).
 * F12 + F13 added 2026-05-15 session B for T3-06 team-ratified lenient-1b lock
 * (TSM US-listed and null-MIC ADRs both pass as equity_long).
 *
 * GREEN as of Plan 02 (Wave 2). Each F-spec documents the expected classification
 * per PLAID-COLLATERAL-FILTER-MAPPING.md §7. The adversarial describe block below
 * grows the corpus per Q3 ("longest-match-first greedy with stable tie-breaks —
 * capture adversarial cases as failing-then-fixing tests").
 */
describe('classifyHoldings — F1..F13 table-driven', () => {
  it('F1 clean equity → one equity_long position, no strategies', () => {
    const f = makeF1Clean();
    const result = classifyHoldings(f.holdings, f.securities, f.accounts);
    expect(result.positions).toEqual([
      expect.objectContaining({ kind: 'equity_long', ticker: 'AAPL', shares: 50 }),
    ]);
    expect(result.strategies).toEqual([]);
  });

  it('F2 equity + foreign-listed ADR → one equity_long + one foreign (reason=foreign_mic)', () => {
    // T3-06 team-ratified 2026-05-15: depositary-receipt subtype is no longer
    // a class-level exclusion. F2's BABA was retargeted from MIC=XNAS to
    // MIC=XHKG so the regression coverage for "non-US-listed ADRs drop"
    // survives the classifier relocate — the drop now fires via gate #3
    // (foreign_mic) instead of the now-unreachable relocated gate #1 (adr).
    // F12 + F13 cover the team-ratified US-listed and null-MIC ADR
    // pass-through cases.
    const f = makeF2AdrMix();
    const result = classifyHoldings(f.holdings, f.securities, f.accounts);
    expect(result.positions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: 'equity_long', ticker: 'AAPL' }),
        expect.objectContaining({ kind: 'foreign', reason: 'foreign_mic', ticker: 'BABA' }),
      ]),
    );
  });

  it('F3 covered call → detected covered_call strategy + one equity_long', () => {
    const f = makeF3CoveredCall();
    const result = classifyHoldings(f.holdings, f.securities, f.accounts);
    expect(result.strategies.some((s) => s.code === 'covered_call')).toBe(true);
  });

  it('F4 naked short call → detected naked_short_call strategy (Section B L4, hard_reject)', () => {
    const f = makeF4NakedShortCall();
    const result = classifyHoldings(f.holdings, f.securities, f.accounts);
    expect(result.strategies).toEqual([
      expect.objectContaining({ code: 'naked_short_call', section: 'B', severity: 'hard_reject' }),
    ]);
  });

  it('F5 long iron condor → 4 legs grouped into one long_iron_condor strategy', () => {
    const f = makeF5LongIronCondor();
    const result = classifyHoldings(f.holdings, f.securities, f.accounts);
    expect(result.strategies).toEqual([
      expect.objectContaining({ code: 'long_iron_condor', section: 'A', severity: 'position_drop' }),
    ]);
    expect(result.strategies[0].holdingIds.length).toBe(4);
  });

  it('F6 short iron condor → detected short_iron_condor (Section B, soft_demote)', () => {
    const f = makeF6ShortIronCondor();
    const result = classifyHoldings(f.holdings, f.securities, f.accounts);
    expect(result.strategies).toEqual([
      expect.objectContaining({ code: 'short_iron_condor', section: 'B', severity: 'soft_demote' }),
    ]);
  });

  it('F7 covered put → detected covered_put (Section B, soft_demote)', () => {
    const f = makeF7CoveredPut();
    const result = classifyHoldings(f.holdings, f.securities, f.accounts);
    expect(result.strategies).toEqual([
      expect.objectContaining({ code: 'covered_put', section: 'B', severity: 'soft_demote' }),
    ]);
  });

  it('F8 long straddle → detected long_straddle (Section A, position_drop)', () => {
    const f = makeF8LongStraddle();
    const result = classifyHoldings(f.holdings, f.securities, f.accounts);
    expect(result.strategies).toEqual([
      expect.objectContaining({ code: 'long_straddle', section: 'A', severity: 'position_drop' }),
    ]);
  });

  it('F9 fixed income → dropped at asset-class step (positions: [fixed_income], no strategies)', () => {
    const f = makeF9FixedIncome();
    const result = classifyHoldings(f.holdings, f.securities, f.accounts);
    expect(result.positions).toEqual([expect.objectContaining({ kind: 'fixed_income' })]);
  });

  it('F10 null ticker + null option_contract → unclassifiable position with reason=null_ticker_and_option', () => {
    const f = makeF10NullTicker();
    const result = classifyHoldings(f.holdings, f.securities, f.accounts);
    expect(result.positions).toEqual([
      expect.objectContaining({ kind: 'unclassifiable', reason: 'null_ticker_and_option' }),
    ]);
  });

  // Tier 3 decision #6 — foreign-listed equities. Documents the intent that
  // a CCJ-shaped holding (NYSE-listed common stock of a Canadian issuer,
  // USD-denominated) passes the eligibility filter regardless of issuer
  // domicile, as long as the Plaid Security metadata is faithfully populated
  // (subtype=common stock, MIC=XNYS, iso_currency_code=USD). This follows the
  // Beta-6 fixture sweep and the team's Tier 3 design decision #6.
  it('F11 dual-listed Canadian common stock (CCJ, NYSE) → one equity_long, no foreign classification', () => {
    const f = makeF11DualListedCommon();
    const result = classifyHoldings(f.holdings, f.securities, f.accounts);
    expect(result.positions).toEqual([
      expect.objectContaining({ kind: 'equity_long', ticker: 'CCJ', shares: 200 }),
    ]);
    expect(result.positions).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ kind: 'foreign' })]),
    );
    expect(result.strategies).toEqual([]);
  });

  // T3-06 team-ratified 2026-05-15: sponsored US-listed ADRs (TSM on XNYS)
  // classify as equity_long. The relocated gate #1 (depositary-receipt)
  // predicate restricts to non-US-MIC ADRs and is unreachable under this
  // shape; gate #3 (MIC) passes on XNYS in US_MIC_SET. See 06-CONTEXT.md
  // <tier_3_decisions> T3-06.
  it('F12 US-listed ADR (TSM, NYSE) → one equity_long, no foreign classification', () => {
    const f = makeF12UsListedAdr();
    const result = classifyHoldings(f.holdings, f.securities, f.accounts);
    expect(result.positions).toEqual([
      expect.objectContaining({ kind: 'equity_long', ticker: 'TSM', shares: 100 }),
    ]);
    expect(result.positions).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ kind: 'foreign' })]),
    );
    expect(result.strategies).toEqual([]);
  });

  // T3-06 team-ratified 2026-05-15 (lenient-1b form): null-MIC ADRs pass.
  // Plaid Sandbox routinely surfaces null MIC for legitimately US-listed
  // ADRs; the relocated gate #1 predicate short-circuits on `MIC != null`
  // before reaching the US_MIC_SET check, so the holding survives all three
  // foreign gates. F13 is the test-side anchor for the known-residual-risk
  // trade-off captured in 06-CONTEXT.md T3-06 failure-mode audit trail —
  // if the team ever flips to strict-1b (drop null-MIC ADRs), this
  // assertion flips to `foreign/adr`.
  it('F13 null-MIC ADR (TSM, MIC=null) → one equity_long, no foreign classification', () => {
    const f = makeF13NullMicAdr();
    const result = classifyHoldings(f.holdings, f.securities, f.accounts);
    expect(result.positions).toEqual([
      expect.objectContaining({ kind: 'equity_long', ticker: 'TSM', shares: 100 }),
    ]);
    expect(result.positions).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ kind: 'foreign' })]),
    );
    expect(result.strategies).toEqual([]);
  });

  // Critical gotcha #1 from PLAID-COLLATERAL-FILTER-MAPPING.md §5 — load-bearing
  it('1-contract covered call (quantity:-100) is detected as covered, NOT 99 naked shorts', () => {
    const f = makeF3CoveredCall();
    const result = classifyHoldings(f.holdings, f.securities, f.accounts);
    expect(result.strategies.find((s) => s.code === 'naked_short_call')).toBeUndefined();
    expect(result.strategies.find((s) => s.code === 'covered_call')).toBeDefined();
  });
});

// ---------------------------------------------------------------------------
// Adversarial multi-leg cases (Q3 corpus — PLAID-COLLATERAL-FILTER-MAPPING.md §6.1 Q3)
// ---------------------------------------------------------------------------

/**
 * Inline fixture helpers for adversarial cases. These mirror the test-fixtures.ts
 * helpers but stay local so the adversarial corpus can vary parameters without
 * polluting the public F1..F13 factory namespace.
 */
function makeAccount(account_id: string): AccountBase {
  return {
    account_id,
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
}

function makeEquitySec(
  security_id: string,
  ticker: string,
  opts: Partial<PlaidSecurity> = {},
): PlaidSecurity {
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

function makeOptionSec(
  security_id: string,
  underlying: string,
  contract_type: 'put' | 'call',
  strike: number,
  expiration: string,
): PlaidSecurity {
  return makeEquitySec(security_id, '', {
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

function makeHolding(
  account_id: string,
  security_id: string,
  quantity: number,
  institution_value: number = 0,
): Holding {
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

describe('classifyHoldings — adversarial multi-leg cases (Q3 corpus)', () => {
  it('A1: 100 shares + 2 short calls → 1 covered_call + 1 naked_short_call (hard_reject latent)', () => {
    // Note: each short-call Holding represents 1 contract (quantity:-100 per gotcha #1).
    // 100 shares cover exactly 1 contract → 1 covered_call. The second short-call
    // contract is uncovered → naked_short_call (Section B L4 hard_reject).
    const accounts = [makeAccount('acct-1')];
    const securities = [
      makeEquitySec('sec-aapl', 'AAPL'),
      makeOptionSec('sec-c200-a', 'AAPL', 'call', 200, '2026-12-19'),
      makeOptionSec('sec-c210-b', 'AAPL', 'call', 210, '2027-01-16'),
    ];
    const holdings = [
      makeHolding('acct-1', 'sec-aapl', 100, 18_800),
      makeHolding('acct-1', 'sec-c200-a', -100, 250),
      makeHolding('acct-1', 'sec-c210-b', -100, 180),
    ];
    const result = classifyHoldings(holdings, securities, accounts);
    expect(result.strategies.filter((s) => s.code === 'covered_call')).toHaveLength(1);
    expect(result.strategies.filter((s) => s.code === 'naked_short_call')).toHaveLength(1);
    // The hard_reject latent: severity-wise, the naked_short_call must surface for
    // the gate (Plan 03) to escalate the user-level outcome.
    expect(
      result.strategies.find((s) => s.code === 'naked_short_call')!.severity,
    ).toBe('hard_reject');
  });

  it('A2: cross-account isolation — long AAPL at acct-1 + short AAPL call at acct-2 → naked_short_call (gotcha #9)', () => {
    // The long stock at acct-1 does NOT cover the short call at acct-2. The matcher
    // must operate per-(account, underlying) bucket and NEVER cross-match accounts.
    const accounts = [makeAccount('acct-1'), makeAccount('acct-2')];
    const securities = [
      makeEquitySec('sec-aapl', 'AAPL'),
      makeOptionSec('sec-c200', 'AAPL', 'call', 200, '2026-12-19'),
    ];
    const holdings = [
      makeHolding('acct-1', 'sec-aapl', 100, 18_800),
      makeHolding('acct-2', 'sec-c200', -100, 250),
    ];
    const result = classifyHoldings(holdings, securities, accounts);
    expect(result.strategies.some((s) => s.code === 'covered_call')).toBe(false);
    const naked = result.strategies.find((s) => s.code === 'naked_short_call');
    expect(naked).toBeDefined();
    expect(naked!.accountId).toBe('acct-2');
    // The long stock at acct-1 remains as an unconsumed equity_long position.
    const equityLong = result.positions.find(
      (p) => p.kind === 'equity_long' && p.accountId === 'acct-1',
    );
    expect(equityLong).toBeDefined();
  });

  it('A3: short call + long call at same strike + expiration → both fall through to residual classification', () => {
    // This is a zero-cost spread (long-strike == short-strike, same expiration) —
    // not a recognized strategy in COLLATERAL-ELIGIBILITY.md. Both legs fall through:
    // long call → long_call (Section A position_drop), short call → naked_short_call
    // (gotcha #3: no offsetting long stock cover, so it's NOT a covered_call).
    const accounts = [makeAccount('acct-1')];
    const securities = [
      makeOptionSec('sec-c200-long', 'AAPL', 'call', 200, '2026-12-19'),
      makeOptionSec('sec-c200-short', 'AAPL', 'call', 200, '2026-12-19'),
    ];
    const holdings = [
      makeHolding('acct-1', 'sec-c200-long', 100, 300),
      makeHolding('acct-1', 'sec-c200-short', -100, 250),
    ];
    const result = classifyHoldings(holdings, securities, accounts);
    expect(result.strategies.find((s) => s.code === 'long_call')).toBeDefined();
    expect(result.strategies.find((s) => s.code === 'naked_short_call')).toBeDefined();
  });

  it('A4: lone-leg grace (D-07) is NOT implemented in the classifier — gate handles it', () => {
    // The classifier emits naked_short_call for a lone short call. Plan 03 (gate)
    // is responsible for D-07 grace logic (first refresh → pending_classification,
    // next refresh → hard_reject). This spec documents the boundary so future
    // refactors don't accidentally move grace logic into the classifier.
    const f = makeF4NakedShortCall();
    const result = classifyHoldings(f.holdings, f.securities, f.accounts);
    expect(result.strategies).toEqual([
      expect.objectContaining({ code: 'naked_short_call', severity: 'hard_reject' }),
    ]);
    // The classifier does NOT downgrade to lone_leg_no_cover — that's gate domain.
    expect(result.strategies.find((s) => s.code === 'lone_leg_no_cover')).toBeUndefined();
  });

  it('every emitted strategy has severity matching SEVERITY_BY_CODE[code] (consistency invariant)', () => {
    // Run every F-fixture + the adversarial fixtures above; assert SEVERITY_BY_CODE
    // round-trips for every emitted strategy. Catches future drift between the
    // STRATEGY_METADATA table and reason-codes.ts (T-5.1-05 mitigation).
    const fixtures = [
      makeF1Clean(),
      makeF2AdrMix(),
      makeF3CoveredCall(),
      makeF4NakedShortCall(),
      makeF5LongIronCondor(),
      makeF6ShortIronCondor(),
      makeF7CoveredPut(),
      makeF8LongStraddle(),
      makeF9FixedIncome(),
      makeF10NullTicker(),
      makeF11DualListedCommon(),
      makeF12UsListedAdr(),
      makeF13NullMicAdr(),
    ];
    for (const f of fixtures) {
      const result = classifyHoldings(f.holdings, f.securities, f.accounts);
      for (const s of result.strategies) {
        expect(SEVERITY_BY_CODE[s.code]).toBe(s.severity);
      }
    }
  });

  it('gotcha #1: 99 shares + 1 short call (quantity:-100) → NOT a covered call (negative test)', () => {
    // Counter-example to the F3 / gotcha-#1 positive case: with only 99 shares
    // (less than 100), the cover comparison `equity_shares ≥ |option_quantity|`
    // FAILS — `99 < 100` — so the short call does NOT match covered_call and
    // falls through to naked_short_call (Section B L4 hard_reject).
    // This is the inverse of "1-contract covered call uses contracts × 100 units"
    // — if the comparison were ever changed to `equity_shares ≥ 100 × contracts`,
    // this test would FAIL (99 ≥ 100 × 1 also false but for different reasons),
    // making the regression test load-bearing for the cover-comparison invariant.
    const accounts = [makeAccount('acct-1')];
    const securities = [
      makeEquitySec('sec-aapl', 'AAPL'),
      makeOptionSec('sec-c200', 'AAPL', 'call', 200, '2026-12-19'),
    ];
    const holdings = [
      makeHolding('acct-1', 'sec-aapl', 99, 18_612),
      makeHolding('acct-1', 'sec-c200', -100, 250),
    ];
    const result = classifyHoldings(holdings, securities, accounts);
    expect(result.strategies.find((s) => s.code === 'covered_call')).toBeUndefined();
    expect(result.strategies.find((s) => s.code === 'naked_short_call')).toBeDefined();
  });

  it('gotcha #3: lone short calls on different tickers each emit naked_short_call independently', () => {
    // Per-(account, underlying) bucket scoping: a short call on AAPL and a short
    // call on MSFT are in separate buckets, each emitting their own naked_short_call.
    const accounts = [makeAccount('acct-1')];
    const securities = [
      makeOptionSec('sec-aapl-c200', 'AAPL', 'call', 200, '2026-12-19'),
      makeOptionSec('sec-msft-c400', 'MSFT', 'call', 400, '2026-12-19'),
    ];
    const holdings = [
      makeHolding('acct-1', 'sec-aapl-c200', -100, 250),
      makeHolding('acct-1', 'sec-msft-c400', -100, 180),
    ];
    const result = classifyHoldings(holdings, securities, accounts);
    const naked = result.strategies.filter((s) => s.code === 'naked_short_call');
    expect(naked).toHaveLength(2);
    const undlys = naked.map((s) => s.underlying).sort();
    expect(undlys).toEqual(['AAPL', 'MSFT']);
  });

  it('asset-class coverage: crypto / Q4-derivative_unknown_form / iso_currency / foreign_mic / cash / cash_equivalent', () => {
    // Force every Section A asset-class branch the F-fixtures don't exercise.
    const accounts = [makeAccount('acct-1')];
    const securities = [
      makeEquitySec('sec-btc', 'BTC', { type: 'cryptocurrency', subtype: 'cryptocurrency' }),
      // Q4: type=derivative + option_contract=null → derivative_unknown_form (fail-closed)
      makeEquitySec('sec-deriv', 'XYZ', {
        type: 'derivative',
        subtype: 'warrant',
        option_contract: null,
      }),
      // iso_currency_code !== USD → foreign(iso_currency)
      makeEquitySec('sec-eur', 'SAP', { iso_currency_code: 'EUR' }),
      // market_identifier_code outside US allowlist → foreign(foreign_mic)
      makeEquitySec('sec-lse', 'BP', { market_identifier_code: 'XLON' }),
      // type === 'cash' → cash
      makeEquitySec('sec-cash', 'USD', { type: 'cash', subtype: 'cash' }),
      // is_cash_equivalent === true → cash_equivalent
      makeEquitySec('sec-mm', 'VMFXX', { is_cash_equivalent: true, subtype: 'money market' }),
    ];
    const holdings = [
      makeHolding('acct-1', 'sec-btc', 0.5, 25_000),
      makeHolding('acct-1', 'sec-deriv', 10, 500),
      makeHolding('acct-1', 'sec-eur', 100, 12_000),
      makeHolding('acct-1', 'sec-lse', 200, 9_400),
      makeHolding('acct-1', 'sec-cash', 1, 5_000),
      makeHolding('acct-1', 'sec-mm', 100, 100),
    ];
    const result = classifyHoldings(holdings, securities, accounts);
    const kinds = result.positions.map((p) => p.kind).sort();
    expect(kinds).toEqual(
      ['cash', 'cash_equivalent', 'crypto', 'derivative_other', 'foreign', 'foreign'].sort(),
    );
    const foreignReasons = result.positions
      .filter((p) => p.kind === 'foreign')
      .map((p) => (p as { reason: string }).reason)
      .sort();
    expect(foreignReasons).toEqual(['foreign_mic', 'iso_currency']);
    expect(result.strategies).toEqual([]);
  });

  it('data integrity: holding referencing an unknown security_id → unclassifiable (fail-closed)', () => {
    // Defensive path: a Holding pointing at a security_id the API didn't return
    // should be treated as unclassifiable, not crash the classifier.
    const accounts = [makeAccount('acct-1')];
    const securities: PlaidSecurity[] = [makeEquitySec('sec-aapl', 'AAPL')];
    const holdings = [
      makeHolding('acct-1', 'sec-aapl', 50, 9_400),
      makeHolding('acct-1', 'sec-missing', 10, 500),
    ];
    const result = classifyHoldings(holdings, securities, accounts);
    const unclassifiable = result.positions.find((p) => p.kind === 'unclassifiable');
    expect(unclassifiable).toBeDefined();
    expect((unclassifiable as { reason: string }).reason).toBe('null_ticker_and_option');
  });

  it('residual coverage: lone long_call + lone long_put + lone short_put all classify as 1-leg residuals', () => {
    const accounts = [makeAccount('acct-1')];
    const securities = [
      makeOptionSec('sec-c-l', 'AAPL', 'call', 200, '2026-12-19'),
      makeOptionSec('sec-p-l', 'MSFT', 'put', 400, '2026-12-19'),
      makeOptionSec('sec-p-s', 'NVDA', 'put', 100, '2026-12-19'),
    ];
    const holdings = [
      makeHolding('acct-1', 'sec-c-l', 100, 300),
      makeHolding('acct-1', 'sec-p-l', 100, 280),
      makeHolding('acct-1', 'sec-p-s', -100, 150),
    ];
    const result = classifyHoldings(holdings, securities, accounts);
    expect(result.strategies.find((s) => s.code === 'long_call')).toBeDefined();
    expect(result.strategies.find((s) => s.code === 'long_put')).toBeDefined();
    const sp = result.strategies.find((s) => s.code === 'short_put');
    expect(sp).toBeDefined();
    expect(sp!.severity).toBe('soft_demote');
  });

  it('WR-02: subtype === undefined (optional key absent) falls through the same as subtype === null', () => {
    // Plaid declares `subtype?: string | null`. Production payloads can omit the
    // key entirely. The classifier must treat `undefined` identically to `null`
    // — neither emits the ADR drop. F2's ADR fixture explicitly sets subtype to
    // 'depositary receipt'; this spec asserts the negative path.
    const accounts = [makeAccount('acct-1')];
    const noSubtypeSec = makeEquitySec('sec-aapl', 'AAPL');
    // Strip subtype entirely (simulates Plaid omitting the optional key).
    delete (noSubtypeSec as Partial<PlaidSecurity>).subtype;
    const securities = [noSubtypeSec];
    const holdings = [makeHolding('acct-1', 'sec-aapl', 50, 9_400)];
    const result = classifyHoldings(holdings, securities, accounts);
    expect(result.positions).toEqual([
      expect.objectContaining({ kind: 'equity_long', ticker: 'AAPL' }),
    ]);
    // No ADR drop should be emitted.
    expect(result.positions.find((p) => p.kind === 'foreign')).toBeUndefined();
  });
});
