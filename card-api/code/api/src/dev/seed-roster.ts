// Phase 08 Plan 10 (D-15/D-16/D-17/D-18) — the curated 4-state demo roster.
//
// This module is the single source of truth for the demo's seeded users. It is
// consumed by:
//   - dev.controller.ts POST /dev/seed-roster (materializes these into Postgres)
//   - dev.controller.ts GET /dev/roster      (enumerates them for the 08-11 monitor)
//   - portfolio.integration.spec.ts            (multi-account aggregation assertion, Req 3)
//
// THE FOUR STATES (SPEC Req 15):
//   1. eligible-connected (~12%)  — several at varying portfolio sizes mapping to
//      the Phase 7 Low/Med/High/Critical mvCeiling tiers → connected_12pct + a
//      real limit/LTV.
//   2. unconnected (~30%)         — no plaidItem → unconnected_30pct.
//   3. ineligible (generic denial) — holdings the Phase 5.1 filter REJECTS. REUSES
//      the existing AAPL short-stock / naked-short-call reject fixture (D-17: the
//      Phase 5.1 strategy-classifier is the source of truth; we do NOT invent a
//      reject type). A lone short AAPL call (quantity -100, no covering long stock)
//      classifies as `naked_short_call` → severity hard_reject → generic denial.
//      This is the same AAPL-based short-position composition exercised by
//      apps/api/tools/q5-short-stock-spike.mjs + sandbox-short-stock-spike.spec.ts
//      and locked as a hard_reject by test-fixtures.ts makeF4NakedShortCall (F4).
//   4. multi-account (>=2 brokerages) — >=2 plaidItem rows for ONE userId;
//      risk-input.adapter.buildInput(userId) aggregates ALL holdings across items
//      into ONE portfolio input. Per-account holdingsCount is recorded on the
//      entry so Task 3's spec can assert aggregated count = sum across accounts.
//
// NOTE ON BEARER TOKENS (08-03): tokens are resolved from the DEMO_BEARER_TOKENS
// env JSON by TokenRegistry, NOT minted at seed time. The `bearerTokenRef` field
// below is the descriptive token-registry key the demo wiring is expected to map
// to this userId+role; the seed path only creates the DB rows (user + items +
// holdings), it does not mutate the token registry.

export type RosterState =
  | 'eligible-connected'
  | 'unconnected'
  | 'ineligible'
  | 'multi-account';

export type DemoDebtBucket = 'low' | 'medium' | 'high' | 'critical';

export interface RosterHolding {
  ticker: string;
  quantity: number;
  institutionValue: number;
  costBasis?: number;
  closePrice?: number;
  /**
   * Optional Plaid option_contract metadata. Present ONLY for the ineligible
   * naked-short-call leg so the strategy-classifier sees a derivative/option
   * (type='derivative', subtype='option') rather than a plain equity. When set,
   * the seed path persists it to Security.optionContract + type/subtype.
   */
  optionContract?: {
    contract_type: 'put' | 'call';
    expiration_date: string;
    strike_price: number;
    underlying_security_ticker: string;
  };
}

export interface RosterAccount {
  /**
   * Stable per-account label, namespaced into the synthetic Plaid itemId so a
   * multi-account user gets >=2 distinct plaidItem rows under ONE userId.
   */
  itemLabel: string;
  institutionName: string;
  holdings: RosterHolding[];
  /** Recorded so Task 3 can compute expectedSum = sum(accounts[].holdingsCount). */
  get holdingsCount(): number;
}

function account(
  itemLabel: string,
  institutionName: string,
  holdings: RosterHolding[],
): RosterAccount {
  return {
    itemLabel,
    institutionName,
    holdings,
    get holdingsCount() {
      return holdings.length;
    },
  };
}

export interface RosterEntry {
  /** Stable seed key — the DB user is created/looked up by `${userId}@roster.local`. */
  userId: string;
  role: 'cardholder' | 'devops';
  state: RosterState;
  /** Demo-facing label for the monitor overview. */
  label: string;
  /** The DEMO_BEARER_TOKENS registry key the demo wiring maps to this user. */
  bearerTokenRef: string;
  /**
   * Phase 7 narrative debt bucket for the eligible-connected users. Drives the
   * Low/Med/High/Critical demo story; null for non-eligible states.
   */
  debtBucket: DemoDebtBucket | null;
  /**
   * Plaid accounts to materialize. EMPTY for the unconnected user (no plaidItem
   * → connectionStatus 'unconnected'). One account for the simple connected /
   * ineligible users; >=2 for the multi-account user.
   */
  accounts: RosterAccount[];
  /** Expected verdict outcome — the contract Task 4's manual probe confirms. */
  expected: {
    eligibility: 'eligible' | 'hard_reject';
    aprTier: 'connected_12pct' | 'unconnected_30pct';
    /** True when the engine path should produce a real limit (>0) + an LTV. */
    creditLimitPositive: boolean;
    /** Cardholder-facing denial is generic (Req 12) — reason codes monitor/log-only. */
    genericDenial?: boolean;
    notes: string;
  };
}

// ── eligible-connected buckets ───────────────────────────────────────────────
// Portfolio market value selects the engine's mvCeiling tier (compute/credit.ts):
//   < 100k → 0.30 | < 250k → 0.35 | < 500k → 0.40 | >= 500k → 0.45+
// We use four sizes to walk the Low/Med/High/Critical narrative. closePrice is
// set on every holding so risk-input.adapter coverage clears the 80% threshold
// and the engine path (not the placeholder ladder) produces the limit + LTV.

function eligibleConnected(
  userId: string,
  bearerTokenRef: string,
  debtBucket: DemoDebtBucket,
  label: string,
  holdings: RosterHolding[],
): RosterEntry {
  return {
    userId,
    role: 'cardholder',
    state: 'eligible-connected',
    label,
    bearerTokenRef,
    debtBucket,
    accounts: [account(`${userId}-brokerage`, 'Demo Brokerage', holdings)],
    expected: {
      eligibility: 'eligible',
      aprTier: 'connected_12pct',
      creditLimitPositive: true,
      notes: `eligible clean equities → connected_12pct, engine limit + LTV, ${debtBucket} bucket`,
    },
  };
}

// ── eligible-but-unconnected prospects ───────────────────────────────────────
// Extra unconnected demo users so the Plaid Link connection flow can be run
// several times back-to-back (one fresh prospect per run). Like `demo-unconnected`
// these have NO plaidItem (accounts: []) → unconnected_30pct, $1,500 default limit.
// "Eligible" is latent: on connect they pull holdings from Plaid Sandbox (the seed
// holdings here are never used post-connect — connecting replaces them). Labels use
// the descriptive state-based convention, not persona names.
function unconnectedPersona(
  userId: string,
  bearerTokenRef: string,
  label: string,
): RosterEntry {
  return {
    userId,
    role: 'cardholder',
    state: 'unconnected',
    label,
    bearerTokenRef,
    debtBucket: null,
    accounts: [], // no plaidItem → connectionStatus 'unconnected'
    expected: {
      eligibility: 'eligible',
      aprTier: 'unconnected_30pct',
      creditLimitPositive: true, // $1,500 unsecured default until they connect
      notes:
        'eligible-but-unconnected prospect persona → unconnected_30pct, $1,500 default, ltv null; connect flow demo',
    },
  };
}

export const ROSTER: RosterEntry[] = [
  // 1a. eligible-connected — LOW debt bucket (~$60k portfolio, mvCeiling 0.30)
  eligibleConnected('demo-eligible-low', 'demo-token-eligible-low', 'low', 'Eligible — Low', [
    { ticker: 'AAPL', quantity: 200, institutionValue: 40_000, closePrice: 200, costBasis: 30_000 },
    { ticker: 'MSFT', quantity: 50, institutionValue: 20_000, closePrice: 400, costBasis: 15_000 },
  ]),
  // 1b. eligible-connected — MEDIUM debt bucket (~$180k portfolio, mvCeiling 0.35)
  eligibleConnected('demo-eligible-med', 'demo-token-eligible-med', 'medium', 'Eligible — Medium', [
    { ticker: 'AAPL', quantity: 500, institutionValue: 100_000, closePrice: 200, costBasis: 70_000 },
    { ticker: 'MSFT', quantity: 200, institutionValue: 80_000, closePrice: 400, costBasis: 60_000 },
  ]),
  // 1c. eligible-connected — HIGH debt bucket (~$400k portfolio, mvCeiling 0.40)
  eligibleConnected('demo-eligible-high', 'demo-token-eligible-high', 'high', 'Eligible — High', [
    { ticker: 'AAPL', quantity: 1_000, institutionValue: 200_000, closePrice: 200, costBasis: 140_000 },
    { ticker: 'MSFT', quantity: 500, institutionValue: 200_000, closePrice: 400, costBasis: 150_000 },
  ]),
  // 1d. eligible-connected — CRITICAL debt bucket (~$900k portfolio, mvCeiling 0.45)
  eligibleConnected(
    'demo-eligible-critical',
    'demo-token-eligible-critical',
    'critical',
    'Eligible — Critical',
    [
      { ticker: 'AAPL', quantity: 2_500, institutionValue: 500_000, closePrice: 200, costBasis: 350_000 },
      { ticker: 'MSFT', quantity: 1_000, institutionValue: 400_000, closePrice: 400, costBasis: 300_000 },
    ],
  ),

  // 2. unconnected — no plaidItem at all → unconnected_30pct.
  {
    userId: 'demo-unconnected',
    role: 'cardholder',
    state: 'unconnected',
    label: 'Unconnected — Eligible (Primary)',
    bearerTokenRef: 'demo-token-unconnected',
    debtBucket: null,
    accounts: [], // no connection → connectionStatus 'unconnected'
    expected: {
      eligibility: 'eligible',
      aprTier: 'unconnected_30pct',
      creditLimitPositive: true, // $1,500 unsecured default
      notes: 'no plaidItem → unconnected_30pct, $1,500 default limit, ltv null',
    },
  },

  // 2b/2c. extra eligible-but-unconnected prospects — additional unconnected users so
  //        the connection flow can be demoed several times without a /dev/reset
  //        between runs. Same unconnected_30pct state as demo-unconnected. Labels
  //        follow the descriptive state-based convention (not persona names).
  unconnectedPersona('demo-unconnected-eligible-1', 'demo-token-unconnected-eligible-1', 'Unconnected — Eligible (1)'),
  unconnectedPersona('demo-unconnected-eligible-2', 'demo-token-unconnected-eligible-2', 'Unconnected — Eligible (2)'),

  // 3. ineligible — REUSE the AAPL short reject fixture (D-17). A lone short AAPL
  //    call (quantity -100, no covering long stock) → strategy-classifier emits
  //    `naked_short_call` (severity hard_reject, F4 makeF4NakedShortCall). The
  //    eligibility gate rolls that up to outcome 'hard_reject' → generic denial.
  {
    userId: 'demo-ineligible',
    role: 'cardholder',
    state: 'ineligible',
    label: 'Ineligible (generic denial)',
    bearerTokenRef: 'demo-token-ineligible',
    debtBucket: null,
    accounts: [
      account('demo-ineligible-brokerage', 'Demo Brokerage', [
        // q5/F4 reject composition: short AAPL call, no covering shares → naked_short_call.
        {
          ticker: 'AAPL',
          quantity: -100, // 1 contract short (api.d.ts:24637 — contracts x 100)
          institutionValue: 250,
          closePrice: 2.5,
          optionContract: {
            contract_type: 'call',
            expiration_date: '2026-12-19',
            strike_price: 200,
            underlying_security_ticker: 'AAPL',
          },
        },
      ]),
    ],
    expected: {
      eligibility: 'hard_reject',
      aprTier: 'unconnected_30pct', // engine never runs; cardholder sees a generic denial, not a tier
      creditLimitPositive: false,
      genericDenial: true,
      notes: 'naked_short_call → hard_reject → generic denial; reason codes monitor/log-only (Req 12)',
    },
  },

  // 4. multi-account — >=2 plaidItem rows under ONE userId. The adapter aggregates
  //    ALL holdings across both items into ONE portfolio input. Per-account
  //    holdingsCount recorded for the Task 3 aggregation assertion.
  {
    userId: 'demo-multi-account',
    role: 'cardholder',
    state: 'multi-account',
    label: 'Multi-account (aggregated)',
    bearerTokenRef: 'demo-token-multi-account',
    debtBucket: 'medium',
    accounts: [
      account('demo-multi-fidelity', 'Demo Fidelity', [
        { ticker: 'AAPL', quantity: 300, institutionValue: 60_000, closePrice: 200, costBasis: 45_000 },
        { ticker: 'MSFT', quantity: 100, institutionValue: 40_000, closePrice: 400, costBasis: 30_000 },
      ]),
      account('demo-multi-schwab', 'Demo Schwab', [
        { ticker: 'GOOGL', quantity: 200, institutionValue: 30_000, closePrice: 150, costBasis: 20_000 },
        { ticker: 'AMZN', quantity: 150, institutionValue: 27_000, closePrice: 180, costBasis: 18_000 },
        { ticker: 'NVDA', quantity: 50, institutionValue: 6_000, closePrice: 120, costBasis: 4_000 },
      ]),
    ],
    expected: {
      eligibility: 'eligible',
      aprTier: 'connected_12pct',
      creditLimitPositive: true,
      notes: 'two brokerages aggregate into ONE portfolio (5 holdings = 2 + 3); connected_12pct',
    },
  },
];

/** The multi-account roster entry — exported for the Task 3 aggregation spec. */
export const MULTI_ACCOUNT_ENTRY: RosterEntry =
  ROSTER.find((e) => e.state === 'multi-account')!;

/** expectedSum for the multi-account aggregation assertion = sum of per-account counts. */
export function expectedAggregatedHoldingsCount(entry: RosterEntry): number {
  return entry.accounts.reduce((sum, a) => sum + a.holdingsCount, 0);
}
