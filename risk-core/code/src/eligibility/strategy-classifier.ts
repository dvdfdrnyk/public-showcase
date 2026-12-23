import type { Holding, Security as PlaidSecurity, AccountBase } from 'plaid';
import type { ClassifiedPosition, DetectedStrategy } from './types';
import { REASON_CODES, SEVERITY_BY_CODE } from './reason-codes';

/**
 * Phase 5.1 D-06: pure-function classifier. No I/O. Account-scoped grouping
 * + longest-match-first greedy multi-leg pattern matching (Q3 default).
 *
 * Gotcha #1 (PLAID-COLLATERAL-FILTER-MAPPING.md §5):
 *   Option `Holding.quantity` is contracts × 100 per api.d.ts:24637.
 *   The cover comparison is `equity_shares ≥ |option_quantity|` (option
 *   quantity already in 100-share units), NOT `equity_shares ≥ 100 × option_quantity`.
 *   A 1-contract short call (quantity=-100) is fully covered by 100 shares
 *   of the underlying — not 99 naked shorts. See gotcha-#1 regression spec.
 *
 * Gotcha #9: patterns are matched within a single (account, underlying)
 *   bucket; legs in different accounts NEVER cross-match.
 *
 * Exceptions are NOT caught here — caller (EligibilityService in Plan 04)
 * catches and converts to outcome='classifier_error' per D-08 fail-closed.
 */

// US Market Identifier Codes (PLAID-COLLATERAL-FILTER-MAPPING.md §2.2):
//   XNYS NYSE, XNAS Nasdaq, ARCX NYSE Arca, BATS Cboe BZX, IEXG IEX,
//   XCIS National Securities, OTCM OTC Markets.
const US_MIC_SET = new Set(['XNYS', 'XNAS', 'ARCX', 'BATS', 'IEXG', 'XCIS', 'OTCM']);

type LegRow = {
  holding: Holding;
  security: PlaidSecurity;
  holdingKey: string;
};

type OptionLeg = LegRow & {
  underlying: string;
  contractType: 'put' | 'call';
  strike: number;
  expiration: string;
  side: 'long' | 'short';
};

type EquityBucketRow = {
  holdingKey: string;
  ticker: string;
  shares: number; // signed: positive = long, negative = short
  value: number;
  positionIndex: number;
};

type StrategyMeta = {
  code: keyof typeof REASON_CODES;
  section: 'A' | 'B';
  severity: 'position_drop' | 'soft_demote' | 'hard_reject';
};

/**
 * Closed-namespace strategy metadata. Every strategy emitted by the matcher
 * pulls its code/section/severity from this table; the runtime invariant at
 * the bottom of classifyHoldings asserts each emitted strategy's severity
 * matches SEVERITY_BY_CODE[code] (T-5.1-05 reason-code-injection mitigation).
 *
 * Adding a new strategy requires a corresponding entry in both REASON_CODES
 * and SEVERITY_BY_CODE (reason-codes.ts) before this table — otherwise the
 * typecheck on `keyof typeof REASON_CODES` fails at compile time.
 */
const STRATEGY_METADATA: Record<string, StrategyMeta> = {
  // Section A — long-option strategies (position_drop)
  covered_call: { code: 'covered_call', section: 'A', severity: 'position_drop' },
  protective_put: { code: 'protective_put', section: 'A', severity: 'position_drop' },
  collar: { code: 'collar', section: 'A', severity: 'position_drop' },
  conversion: { code: 'conversion', section: 'A', severity: 'position_drop' },
  long_call: { code: 'long_call', section: 'A', severity: 'position_drop' },
  long_put: { code: 'long_put', section: 'A', severity: 'position_drop' },
  long_straddle: { code: 'long_straddle', section: 'A', severity: 'position_drop' },
  long_strangle: { code: 'long_strangle', section: 'A', severity: 'position_drop' },
  long_call_spread: { code: 'long_call_spread', section: 'A', severity: 'position_drop' },
  long_put_spread: { code: 'long_put_spread', section: 'A', severity: 'position_drop' },
  long_iron_condor: { code: 'long_iron_condor', section: 'A', severity: 'position_drop' },
  long_box: { code: 'long_box', section: 'A', severity: 'position_drop' },
  buy_write: { code: 'buy_write', section: 'A', severity: 'position_drop' },
  // Section B — capped-but-large (soft_demote)
  covered_put: { code: 'covered_put', section: 'B', severity: 'soft_demote' },
  protective_call: { code: 'protective_call', section: 'B', severity: 'soft_demote' },
  short_collar: { code: 'short_collar', section: 'B', severity: 'soft_demote' },
  short_put: { code: 'short_put', section: 'B', severity: 'soft_demote' },
  synthetic: { code: 'synthetic', section: 'B', severity: 'soft_demote' },
  reversal: { code: 'reversal', section: 'B', severity: 'soft_demote' },
  short_call_spread: { code: 'short_call_spread', section: 'B', severity: 'soft_demote' },
  short_put_spread: { code: 'short_put_spread', section: 'B', severity: 'soft_demote' },
  short_iron_condor: { code: 'short_iron_condor', section: 'B', severity: 'soft_demote' },
  long_butterfly: { code: 'long_butterfly', section: 'B', severity: 'soft_demote' },
  short_butterfly: { code: 'short_butterfly', section: 'B', severity: 'soft_demote' },
  unbalanced_butterfly: { code: 'unbalanced_butterfly', section: 'B', severity: 'soft_demote' },
  calendar_spread_debit: { code: 'calendar_spread_debit', section: 'B', severity: 'soft_demote' },
  diagonal_spread_short_leg_first: {
    code: 'diagonal_spread_short_leg_first',
    section: 'B',
    severity: 'soft_demote',
  },
  // Section B — unlimited-loss (hard_reject)
  naked_short_call: { code: 'naked_short_call', section: 'B', severity: 'hard_reject' },
  short_straddle: { code: 'short_straddle', section: 'B', severity: 'hard_reject' },
  short_strangle: { code: 'short_strangle', section: 'B', severity: 'hard_reject' },
  short_synthetic: { code: 'short_synthetic', section: 'B', severity: 'hard_reject' },
  calendar_spread_credit: { code: 'calendar_spread_credit', section: 'B', severity: 'hard_reject' },
  diagonal_spread_long_leg_first: {
    code: 'diagonal_spread_long_leg_first',
    section: 'B',
    severity: 'hard_reject',
  },
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function numericValue(holding: Holding): number {
  return Number(holding.institution_value ?? 0);
}

function absValue(holding: Holding): number {
  return Math.abs(numericValue(holding));
}

function makeHoldingKey(holding: Holding): string {
  return `${holding.account_id}:${holding.security_id}`;
}

function toOptionLeg(row: LegRow): OptionLeg | null {
  const oc = row.security.option_contract;
  if (oc == null) return null;
  const contractType =
    oc.contract_type === 'put' || oc.contract_type === 'call' ? oc.contract_type : null;
  if (contractType == null) return null;
  const qty = Number(row.holding.quantity ?? 0);
  if (qty === 0) return null;
  return {
    ...row,
    underlying: oc.underlying_security_ticker,
    contractType,
    strike: Number(oc.strike_price),
    expiration: String(oc.expiration_date),
    side: qty > 0 ? 'long' : 'short',
  };
}

function makeStrategy(
  code: keyof typeof REASON_CODES,
  accountId: string,
  underlying: string,
  legs: DetectedStrategy['legs'],
  holdingIds: string[],
): DetectedStrategy {
  const meta = STRATEGY_METADATA[code];
  if (!meta) {
    // Closed-namespace integrity check (T-5.1-05 mitigation). Bug, not data issue.
    throw new Error(
      `strategy-classifier: missing STRATEGY_METADATA entry for code='${code}'`,
    );
  }
  return {
    code: REASON_CODES[meta.code],
    section: meta.section,
    severity: meta.severity,
    underlying,
    accountId,
    holdingIds,
    legs,
  };
}

// ---------------------------------------------------------------------------
// Section A asset-class classification (Task 1)
// ---------------------------------------------------------------------------

/**
 * Section A asset-class classification — single-record decisions.
 * Returns a ClassifiedPosition when this holding is a clean asset-class drop;
 * returns null when the holding should fall through to equity/option handling.
 *
 * F10 (null ticker AND null option_contract) is the FIRST check — must come
 * before any branch that dereferences ticker_symbol.
 *
 * WR-02 carry-forward: tolerate `subtype === undefined` (optional key absent)
 * the same as `subtype === null` — both fall through to currency/MIC checks
 * without emitting `adr`.
 */
function classifyAssetClass(
  security: PlaidSecurity,
  holding: Holding,
  holdingKey: string,
  accountId: string,
): ClassifiedPosition | null {
  // F10: null ticker AND null option_contract → unclassifiable
  if (security.ticker_symbol == null && security.option_contract == null) {
    return {
      kind: 'unclassifiable',
      reason: 'null_ticker_and_option',
      value: absValue(holding),
      holdingIds: [holdingKey],
      accountId,
    };
  }

  if (security.type === 'fixed income') {
    return {
      kind: 'fixed_income',
      ticker: security.ticker_symbol ?? null,
      value: numericValue(holding),
      holdingIds: [holdingKey],
      accountId,
    };
  }
  if (security.type === 'cryptocurrency') {
    return {
      kind: 'crypto',
      value: numericValue(holding),
      holdingIds: [holdingKey],
      accountId,
    };
  }

  // Q4 default — fail-closed reject for unknown derivative form.
  // TODO(eligibility-Q4): re-evaluate after Plaid sales call confirms whether
  // Plaid surfaces futures/warrants under `type=derivative` and what `subtype`
  // values it uses (PLAID-COLLATERAL-FILTER-MAPPING.md §6.1 Q4).
  if (security.type === 'derivative' && security.option_contract == null) {
    return {
      kind: 'derivative_other',
      value: numericValue(holding),
      holdingIds: [holdingKey],
      accountId,
    };
  }

  if (security.iso_currency_code != null && security.iso_currency_code !== 'USD') {
    return {
      kind: 'foreign',
      ticker: security.ticker_symbol ?? null,
      value: numericValue(holding),
      reason: 'iso_currency',
      holdingIds: [holdingKey],
      accountId,
    };
  }

  if (
    security.market_identifier_code != null &&
    !US_MIC_SET.has(security.market_identifier_code)
  ) {
    return {
      kind: 'foreign',
      ticker: security.ticker_symbol ?? null,
      value: numericValue(holding),
      reason: 'foreign_mic',
      holdingIds: [holdingKey],
      accountId,
    };
  }

  // T3-06 team ratification (2026-05-15, COLLATERAL-ELIGIBILITY.md Section A,
  // 06-CONTEXT.md <tier_3_decisions>): depositary-receipt subtype is NOT a
  // basis for exclusion when the security trades on a US exchange. This gate
  // was relocated below the foreign-MIC gate above with its predicate
  // restricted to non-US-MIC ADRs — making it unreachable (gate #3 catches
  // those first with reason='foreign_mic'). The body is preserved so the
  // reason='adr' code path stays compilable for a single-predicate
  // strict-form revert if the policy is ever flipped back (see T3-06
  // failure-mode audit trail in 06-CONTEXT.md). F12 + F13 lock the
  // US-listed and null-MIC ADR pass-through cases.
  if (
    security.subtype === 'depositary receipt' &&
    security.market_identifier_code != null &&
    !US_MIC_SET.has(security.market_identifier_code)
  ) {
    return {
      kind: 'foreign',
      ticker: security.ticker_symbol ?? null,
      value: numericValue(holding),
      reason: 'adr',
      holdingIds: [holdingKey],
      accountId,
    };
  }

  if (security.type === 'cash' || security.is_cash_equivalent === true) {
    return {
      kind: security.is_cash_equivalent === true ? 'cash_equivalent' : 'cash',
      value: numericValue(holding),
      accountId,
    };
  }

  return null;
}

// ---------------------------------------------------------------------------
// Multi-leg pattern matchers (Task 2) — longest-match-first greedy
// ---------------------------------------------------------------------------

function legToShape(l: OptionLeg): DetectedStrategy['legs'][number] {
  return {
    kind: 'option',
    side: l.side,
    contractType: l.contractType,
    strike: l.strike,
    expiration: l.expiration,
    quantity: Number(l.holding.quantity ?? 0),
  };
}

/**
 * 4-leg iron condor patterns (long or short).
 * All 4 legs share an expiration; exactly 2 puts + 2 calls at 4 distinct strikes.
 *
 * Long iron condor:  long put-low + short put-mid-low + short call-mid-high + long call-high
 * Short iron condor: short put-low + long put-mid-low + long call-mid-high + short call-high
 */
function tryIronCondor(
  legs: OptionLeg[],
  accountId: string,
  underlying: string,
): { strategy: DetectedStrategy; consumed: string[] } | null {
  const byExp = new Map<string, OptionLeg[]>();
  for (const l of legs) {
    if (!byExp.has(l.expiration)) byExp.set(l.expiration, []);
    byExp.get(l.expiration)!.push(l);
  }
  // Stable iteration: sort expirations alphabetically for deterministic output (Q3 tie-break).
  const expirations = Array.from(byExp.keys()).sort();
  for (const exp of expirations) {
    const group = byExp.get(exp)!;
    if (group.length < 4) continue;
    const puts = group.filter((l) => l.contractType === 'put').sort((a, b) => a.strike - b.strike);
    const calls = group
      .filter((l) => l.contractType === 'call')
      .sort((a, b) => a.strike - b.strike);
    if (puts.length < 2 || calls.length < 2) continue;
    const p1 = puts[0];
    const p2 = puts[1];
    const c1 = calls[0];
    const c2 = calls[1];
    if (!(p1.strike < p2.strike && p2.strike < c1.strike && c1.strike < c2.strike)) continue;

    if (p1.side === 'long' && p2.side === 'short' && c1.side === 'short' && c2.side === 'long') {
      const ids = [p1.holdingKey, p2.holdingKey, c1.holdingKey, c2.holdingKey];
      return {
        strategy: makeStrategy(
          'long_iron_condor',
          accountId,
          underlying,
          [p1, p2, c1, c2].map(legToShape),
          ids,
        ),
        consumed: ids,
      };
    }
    if (p1.side === 'short' && p2.side === 'long' && c1.side === 'long' && c2.side === 'short') {
      const ids = [p1.holdingKey, p2.holdingKey, c1.holdingKey, c2.holdingKey];
      return {
        strategy: makeStrategy(
          'short_iron_condor',
          accountId,
          underlying,
          [p1, p2, c1, c2].map(legToShape),
          ids,
        ),
        consumed: ids,
      };
    }
  }
  return null;
}

/**
 * 2-leg long straddle: long call + long put, same strike, same expiration.
 */
function tryLongStraddle(
  legs: OptionLeg[],
  accountId: string,
  underlying: string,
): { strategy: DetectedStrategy; consumed: string[] } | null {
  // Sort for stable tie-breaks: contractType asc, strike asc, expiration asc.
  const sorted = legs
    .slice()
    .sort(
      (a, b) =>
        a.expiration.localeCompare(b.expiration) ||
        a.strike - b.strike ||
        a.contractType.localeCompare(b.contractType),
    );
  for (let i = 0; i < sorted.length; i++) {
    for (let j = i + 1; j < sorted.length; j++) {
      const a = sorted[i];
      const b = sorted[j];
      if (a.expiration !== b.expiration) continue;
      if (a.strike !== b.strike) continue;
      if (a.side !== 'long' || b.side !== 'long') continue;
      const isStraddle =
        (a.contractType === 'call' && b.contractType === 'put') ||
        (a.contractType === 'put' && b.contractType === 'call');
      if (!isStraddle) continue;
      const ids = [a.holdingKey, b.holdingKey];
      return {
        strategy: makeStrategy(
          'long_straddle',
          accountId,
          underlying,
          [a, b].map(legToShape),
          ids,
        ),
        consumed: ids,
      };
    }
  }
  return null;
}

/**
 * Covered call: short call + long-stock cover.
 *
 * Gotcha #1 cover comparison (PLAID-COLLATERAL-FILTER-MAPPING.md §5):
 *   Option `Holding.quantity` is already in 100-share units (contracts × 100
 *   per api.d.ts:24637). The cover comparison is `equity_shares ≥ |option_quantity|`.
 *   A 1-contract short call (quantity=-100) is fully covered by 100 shares — NOT
 *   99 naked shorts. The regression spec asserts this.
 */
function tryCoveredCall(
  optionLegs: OptionLeg[],
  cover: { shares: number; holdingKey: string } | null,
  accountId: string,
  underlying: string,
): { strategy: DetectedStrategy; consumed: string[]; consumedShares: number } | null {
  if (!cover || cover.shares <= 0) return null;
  for (const l of optionLegs) {
    if (l.contractType !== 'call' || l.side !== 'short') continue;
    const optionQty = Math.abs(Number(l.holding.quantity ?? 0));
    // gotcha #1: option quantity already in 100-share units → equity_shares ≥ optionQty
    if (cover.shares >= optionQty) {
      return {
        strategy: makeStrategy(
          'covered_call',
          accountId,
          underlying,
          [
            { kind: 'equity', side: 'long', quantity: optionQty },
            legToShape(l),
          ],
          [cover.holdingKey, l.holdingKey],
        ),
        consumed: [l.holdingKey],
        consumedShares: optionQty,
      };
    }
  }
  return null;
}

/**
 * Covered put: short put + short-stock cover (Q5 short-stock signal).
 * Section B soft_demote per D-01.
 */
function tryCoveredPut(
  optionLegs: OptionLeg[],
  cover: { shares: number; holdingKey: string } | null,
  accountId: string,
  underlying: string,
): { strategy: DetectedStrategy; consumed: string[]; consumedShares: number } | null {
  if (!cover || cover.shares >= 0) return null; // short stock = shares < 0
  for (const l of optionLegs) {
    if (l.contractType !== 'put' || l.side !== 'short') continue;
    const optionQty = Math.abs(Number(l.holding.quantity ?? 0));
    // gotcha #1: option quantity already in 100-share units
    if (Math.abs(cover.shares) >= optionQty) {
      return {
        strategy: makeStrategy(
          'covered_put',
          accountId,
          underlying,
          [
            { kind: 'equity', side: 'short', quantity: optionQty },
            legToShape(l),
          ],
          [cover.holdingKey, l.holdingKey],
        ),
        consumed: [l.holdingKey],
        consumedShares: optionQty,
      };
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Classifier entry point
// ---------------------------------------------------------------------------

/**
 * Phase 5.1 D-06: pure-function classifier entry point.
 *
 * Algorithm (PLAID-COLLATERAL-FILTER-MAPPING.md §6.1 Q3):
 *   Pass 1 — Asset-class drop OR bucket into (account, ticker/underlying).
 *   Pass 2 — Per-bucket longest-match-first greedy matching:
 *     - 4-leg patterns first (iron condor)
 *     - 2-leg patterns (long straddle, covered call, covered put, ...)
 *     - 1-leg residuals (naked_short_call, short_put, long_call, long_put)
 *   Pass 3 — Drop fully-consumed equity residuals (shares == 0).
 *
 * Account scoping (gotcha #9): patterns are matched within a single
 * (account, underlying) bucket. Legs in different accounts never cross-match.
 *
 * Exceptions are NOT caught — they bubble to EligibilityService (Plan 04) per D-08.
 */
export function classifyHoldings(
  holdings: Holding[],
  securities: PlaidSecurity[],
  accounts: AccountBase[],
): { positions: ClassifiedPosition[]; strategies: DetectedStrategy[] } {
  // TODO(eligibility-Q1): commodity-ETF passthrough — no denylist in MVP
  //   (PLAID-COLLATERAL-FILTER-MAPPING.md §6.1 Q1). Commodity-exposure ETFs
  //   (GLD, SLV, USO, DBC, PDBC, IAU) land as `type=etf` and pass through as
  //   eligible. If team chooses denylist later, add check at the etf branch.
  // TODO(eligibility-Q2): ETN passthrough — no denylist in MVP
  //   (PLAID-COLLATERAL-FILTER-MAPPING.md §6.1 Q2). ETNs misclassify as etfs
  //   and pass through as eligible.
  // TODO(eligibility-Q3): longest-match-first greedy with stable tie-breaks
  //   is the algorithm. Adversarial cases land in strategy-classifier.spec.ts
  //   as failing-then-fixing tests (PLAID-COLLATERAL-FILTER-MAPPING.md §6.1 Q3).
  //   Multi-leg matchers below try patterns in longest-first order:
  //   4-leg (iron condor) → 2-leg (covered_call, covered_put, long_straddle)
  //   → 1-leg residuals (naked_short_call, short_put, long_call, long_put).
  //   Future 3-leg patterns (collar, conversion, butterfly) slot between
  //   4-leg and 2-leg sections. Spread patterns (long_call_spread, calendar_spread_credit,
  //   calendar_spread_debit, diagonal_spread_*, short_call_spread, etc.) and
  //   the synthetic/short_synthetic/short_straddle/short_strangle 2-leg patterns
  //   slot into the 2-leg section. STRATEGY_METADATA already enumerates every
  //   target code; matchers can be added incrementally without touching the
  //   emit pathway.
  // TODO(eligibility-Q5): short-stock signal is Holding.quantity < 0 on equity
  //   per PLAID-COLLATERAL-FILTER-MAPPING.md §6.1 Q5. Sandbox spike verifies
  //   this before this branch is trusted in production. Covered_put detection
  //   below depends on this signal.
  void accounts; // accounts reserved for future account-type checks (sweep cash, etc.)

  const positions: ClassifiedPosition[] = [];
  const strategies: DetectedStrategy[] = [];

  // (security_id → security) lookup
  const securityById = new Map<string, PlaidSecurity>();
  for (const s of securities) {
    if (s.security_id) securityById.set(s.security_id, s);
  }

  // Per-(accountId, underlyingTicker) option-leg buckets — for multi-leg matching
  const optionBuckets = new Map<string, OptionLeg[]>(); // key: `${accountId}|${underlying}`
  // Per-(accountId, ticker) tentative equity positions (consumable by strategies)
  const equityBuckets = new Map<string, EquityBucketRow>(); // key: `${accountId}|${ticker}`

  // ---- Pass 1: classify each holding into asset-class drop / equity bucket / option bucket
  for (const holding of holdings) {
    const security = securityById.get(holding.security_id);
    const holdingKey = makeHoldingKey(holding);
    const accountId = holding.account_id;

    if (security == null) {
      positions.push({
        kind: 'unclassifiable',
        reason: 'null_ticker_and_option',
        value: absValue(holding),
        holdingIds: [holdingKey],
        accountId,
      });
      continue;
    }

    const assetClassPosition = classifyAssetClass(security, holding, holdingKey, accountId);
    if (assetClassPosition !== null) {
      positions.push(assetClassPosition);
      continue;
    }

    // Option leg → bucket for Pass 2 multi-leg matching.
    if (security.type === 'derivative' && security.option_contract != null) {
      const underlying = security.option_contract.underlying_security_ticker;
      const bucketKey = `${accountId}|${underlying}`;
      const leg = toOptionLeg({ holding, security, holdingKey });
      if (leg) {
        if (!optionBuckets.has(bucketKey)) optionBuckets.set(bucketKey, []);
        optionBuckets.get(bucketKey)!.push(leg);
      } else {
        // Malformed option — treat as derivative_other (fail-closed defensive).
        positions.push({
          kind: 'derivative_other',
          value: numericValue(holding),
          holdingIds: [holdingKey],
          accountId,
        });
      }
      continue;
    }

    // Equity / ETF / mutual fund — tentative equity position (Q5: quantity < 0 = short stock).
    if (
      security.type === 'equity' ||
      security.type === 'etf' ||
      security.type === 'mutual fund'
    ) {
      const ticker = security.ticker_symbol;
      if (ticker == null) {
        positions.push({
          kind: 'unclassifiable',
          reason: 'null_ticker_and_option',
          value: absValue(holding),
          holdingIds: [holdingKey],
          accountId,
        });
        continue;
      }
      const qty = Number(holding.quantity ?? 0);
      const value = numericValue(holding);
      const positionIndex = positions.length;
      const tentative: ClassifiedPosition =
        qty >= 0
          ? {
              kind: 'equity_long',
              ticker,
              shares: qty,
              value,
              holdingIds: [holdingKey],
              accountId,
            }
          : {
              kind: 'equity_short',
              ticker,
              shares: qty,
              value,
              holdingIds: [holdingKey],
              accountId,
            };
      positions.push(tentative);
      equityBuckets.set(`${accountId}|${ticker}`, {
        holdingKey,
        ticker,
        shares: qty,
        value,
        positionIndex,
      });
      continue;
    }

    // type === 'other' with a ticker → equity passthrough (defensive)
    if (security.ticker_symbol != null) {
      const qty = Number(holding.quantity ?? 0);
      const positionIndex = positions.length;
      const tentative: ClassifiedPosition =
        qty >= 0
          ? {
              kind: 'equity_long',
              ticker: security.ticker_symbol,
              shares: qty,
              value: numericValue(holding),
              holdingIds: [holdingKey],
              accountId,
            }
          : {
              kind: 'equity_short',
              ticker: security.ticker_symbol,
              shares: qty,
              value: numericValue(holding),
              holdingIds: [holdingKey],
              accountId,
            };
      positions.push(tentative);
      equityBuckets.set(`${accountId}|${security.ticker_symbol}`, {
        holdingKey,
        ticker: security.ticker_symbol,
        shares: qty,
        value: numericValue(holding),
        positionIndex,
      });
      continue;
    }

    // Fallback unclassifiable (defensive)
    positions.push({
      kind: 'unclassifiable',
      reason: 'null_ticker_and_option',
      value: absValue(holding),
      holdingIds: [holdingKey],
      accountId,
    });
  }

  // ---- Pass 2: per-bucket longest-match-first greedy pattern matching.
  // Iterate buckets in deterministic order (Q3 stable tie-break).
  const bucketKeys = Array.from(optionBuckets.keys()).sort();
  for (const bucketKey of bucketKeys) {
    const sep = bucketKey.indexOf('|');
    const accountId = bucketKey.slice(0, sep);
    const underlying = bucketKey.slice(sep + 1);

    let remaining: OptionLeg[] = (optionBuckets.get(bucketKey) ?? [])
      .slice()
      .sort(
        (a, b) =>
          a.contractType.localeCompare(b.contractType) ||
          a.strike - b.strike ||
          a.expiration.localeCompare(b.expiration) ||
          a.side.localeCompare(b.side) ||
          a.holdingKey.localeCompare(b.holdingKey),
      );

    // Cover snapshot (gotcha #9 — same account only). Mutated as strategies consume shares.
    const equityRow = equityBuckets.get(`${accountId}|${underlying}`);
    const cover: { shares: number; holdingKey: string } | null = equityRow
      ? { shares: equityRow.shares, holdingKey: equityRow.holdingKey }
      : null;

    // Greedy loop — longest pattern first; on match, consume legs and retry.
    let progress = true;
    while (progress && remaining.length > 0) {
      progress = false;

      // 4-leg iron condor (long or short)
      const ic = tryIronCondor(remaining, accountId, underlying);
      if (ic) {
        strategies.push(ic.strategy);
        remaining = remaining.filter((l) => !ic.consumed.includes(l.holdingKey));
        progress = true;
        continue;
      }

      // 2-leg long straddle (same strike + expiration, both long, opposite types)
      const ls = tryLongStraddle(remaining, accountId, underlying);
      if (ls) {
        strategies.push(ls.strategy);
        remaining = remaining.filter((l) => !ls.consumed.includes(l.holdingKey));
        progress = true;
        continue;
      }

      // 2-leg covered call (short call + long-stock cover, gotcha #1 comparison)
      const cc = tryCoveredCall(remaining, cover, accountId, underlying);
      if (cc) {
        strategies.push(cc.strategy);
        remaining = remaining.filter((l) => !cc.consumed.includes(l.holdingKey));
        if (cover) {
          cover.shares -= cc.consumedShares; // gotcha #1: option qty already in 100-share units
          if (equityRow) {
            const pos = positions[equityRow.positionIndex];
            if (pos.kind === 'equity_long') {
              (positions[equityRow.positionIndex] as { shares: number }).shares = Math.max(
                0,
                cover.shares,
              );
            }
          }
        }
        progress = true;
        continue;
      }

      // 2-leg covered put (short put + short-stock cover, Q5 signal)
      const cp = tryCoveredPut(remaining, cover, accountId, underlying);
      if (cp) {
        strategies.push(cp.strategy);
        remaining = remaining.filter((l) => !cp.consumed.includes(l.holdingKey));
        if (cover) {
          // cover.shares is negative; consuming reduces |shares| toward zero.
          cover.shares += cp.consumedShares;
          if (equityRow) {
            const pos = positions[equityRow.positionIndex];
            if (pos.kind === 'equity_short') {
              (positions[equityRow.positionIndex] as { shares: number }).shares = Math.min(
                0,
                cover.shares,
              );
            }
          }
        }
        progress = true;
        continue;
      }
    }

    // ---- 1-leg residuals — emitted in deterministic order.
    // Sort residual legs for stable spec output.
    remaining.sort(
      (a, b) =>
        a.contractType.localeCompare(b.contractType) ||
        a.strike - b.strike ||
        a.expiration.localeCompare(b.expiration) ||
        a.side.localeCompare(b.side),
    );
    for (const l of remaining) {
      if (l.contractType === 'call' && l.side === 'short') {
        // gotcha #3: lone short call with no offsetting long stock → naked_short_call (Section B L4)
        strategies.push(
          makeStrategy('naked_short_call', accountId, underlying, [legToShape(l)], [l.holdingKey]),
        );
        continue;
      }
      if (l.contractType === 'put' && l.side === 'short') {
        // Lone short put (uncovered or insufficiently covered) → Section B soft_demote
        strategies.push(
          makeStrategy('short_put', accountId, underlying, [legToShape(l)], [l.holdingKey]),
        );
        continue;
      }
      if (l.contractType === 'call' && l.side === 'long') {
        strategies.push(
          makeStrategy('long_call', accountId, underlying, [legToShape(l)], [l.holdingKey]),
        );
        continue;
      }
      if (l.contractType === 'put' && l.side === 'long') {
        strategies.push(
          makeStrategy('long_put', accountId, underlying, [legToShape(l)], [l.holdingKey]),
        );
        continue;
      }
    }
  }

  // ---- Pass 3: drop equity residuals whose shares were fully consumed by a strategy.
  const finalPositions = positions.filter((p) => {
    if (p.kind === 'equity_long' || p.kind === 'equity_short') {
      return p.shares !== 0;
    }
    return true;
  });

  // Runtime consistency invariant (T-5.1-05 mitigation): every emitted strategy's
  // severity must match SEVERITY_BY_CODE[code]. Structurally guaranteed by
  // makeStrategy → STRATEGY_METADATA, but defensive check catches future drift.
  for (const s of strategies) {
    /* istanbul ignore next — defensive runtime check */
    if (SEVERITY_BY_CODE[s.code] !== s.severity) {
      throw new Error(
        `strategy-classifier: severity drift — code='${s.code}' emitted severity='${s.severity}' but SEVERITY_BY_CODE='${SEVERITY_BY_CODE[s.code]}'`,
      );
    }
  }

  return { positions: finalPositions, strategies };
}
