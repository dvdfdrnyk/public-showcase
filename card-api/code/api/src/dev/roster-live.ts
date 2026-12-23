// Phase 08 resume — LIVE (real-Plaid) roster descriptors.
//
// The synthetic `seed-roster.ts` stays the source of truth for STATES + expected
// verdicts and remains the deterministic fixture the offline tests use. THIS
// module adds the per-state inputs the real-Plaid seeder (POST /dev/seed-roster-live)
// needs to reproduce each connected state as a GENUINE Plaid connection:
//
//   institution + target market value + ticker allocations (weights).
//
// Quantities are NOT stored here — the seeder fetches each ticker's REAL close at
// seed time and computes `qty = round(targetMV * weight / close)`, so the seeded
// market value (and therefore the engine's verdict + the chart) is real and
// internally consistent. Position COUNT scales with portfolio size on purpose
// (a $60k book holds fewer names than a $900k book), and Critical carries a
// volatile-growth tilt so the engine's VaR/LTV output visibly differs from the
// calmer books — the variety IS the demo of the risk engine.
//
// Institutions are real sandbox institutions that support custom-user Investments
// (verified via tools/probe-sandbox-capabilities.mjs). Connecting with the
// `user_custom` override under any of them yields the configured holdings under
// that institution's real (sandbox) name.

export const SANDBOX_INSTITUTIONS = {
  platypus: 'ins_109508', // First Platypus Bank
  gingham: 'ins_109509', // First Gingham Credit Union
  tartan: 'ins_109511', // Tartan Bank
  houndstooth: 'ins_109512', // Houndstooth Bank
} as const;

export interface LivePosition {
  ticker: string;
  /** Allocation weight; the positions in one account sum to 1.0. */
  weight: number;
}

export interface LiveEquityAccountSpec {
  institutionId: string;
  /** Plaid custom-user account meta.name. */
  accountName: string;
  /** Last-4 account number → drives the Plaid account mask (•••• 4021). */
  mask: string;
  /** Total market value the account is sized to (USD). */
  targetMV: number;
  positions: LivePosition[];
}

/** The ineligible state: a lone short call, no covering stock → naked_short_call. */
export interface LiveOptionAccountSpec {
  institutionId: string;
  accountName: string;
  mask: string;
  underlying: string;
  optionTicker: string; // OCC-style symbol
  contractType: 'call' | 'put';
  expirationDate: string; // YYYY-MM-DD
  strikePrice: number;
  pricePerContract: number; // institution_price for the option leg
  contracts: number; // negative = short
}

export interface LiveRosterEntry {
  /** Matches a RosterEntry.userId in seed-roster.ts. */
  userId: string;
  /** Equity accounts to connect (>=2 → multi-account aggregation across institutions). */
  equityAccounts?: LiveEquityAccountSpec[];
  /** Present only for the ineligible state. */
  optionAccount?: LiveOptionAccountSpec;
}

const { platypus, gingham, tartan, houndstooth } = SANDBOX_INSTITUTIONS;

export const LIVE_ROSTER: LiveRosterEntry[] = [
  // Low — small, concentrated (~$60k, 3 names). Lands under the $25k cap.
  {
    userId: 'demo-eligible-low',
    equityAccounts: [
      {
        institutionId: platypus,
        accountName: 'Brokerage Account',
        mask: '4021',
        targetMV: 60_000,
        positions: [
          { ticker: 'AAPL', weight: 0.4 },
          { ticker: 'MSFT', weight: 0.35 },
          { ticker: 'KO', weight: 0.25 },
        ],
      },
    ],
  },
  // Medium — diversifying across sectors (~$180k, 5 names).
  {
    userId: 'demo-eligible-med',
    equityAccounts: [
      {
        institutionId: gingham,
        accountName: 'Brokerage Account',
        mask: '3318',
        targetMV: 180_000,
        positions: [
          { ticker: 'AAPL', weight: 0.25 },
          { ticker: 'MSFT', weight: 0.25 },
          { ticker: 'JPM', weight: 0.2 },
          { ticker: 'JNJ', weight: 0.15 },
          { ticker: 'XOM', weight: 0.15 },
        ],
      },
    ],
  },
  // High — broad blue-chip (~$400k, 8 names).
  {
    userId: 'demo-eligible-high',
    equityAccounts: [
      {
        institutionId: tartan,
        accountName: 'Brokerage Account',
        mask: '7745',
        targetMV: 400_000,
        positions: [
          { ticker: 'AAPL', weight: 0.18 },
          { ticker: 'MSFT', weight: 0.17 },
          { ticker: 'NVDA', weight: 0.15 },
          { ticker: 'GOOGL', weight: 0.13 },
          { ticker: 'JPM', weight: 0.12 },
          { ticker: 'JNJ', weight: 0.1 },
          { ticker: 'XOM', weight: 0.09 },
          { ticker: 'PG', weight: 0.06 },
        ],
      },
    ],
  },
  // Critical — large AND volatile-growth tilt (~$900k, 12 names) so the engine's
  // VaR/LTV output visibly diverges from the calmer books.
  {
    userId: 'demo-eligible-critical',
    equityAccounts: [
      {
        institutionId: houndstooth,
        accountName: 'Brokerage Account',
        mask: '9182',
        targetMV: 900_000,
        positions: [
          { ticker: 'NVDA', weight: 0.15 },
          { ticker: 'TSLA', weight: 0.12 },
          { ticker: 'META', weight: 0.11 },
          { ticker: 'AMZN', weight: 0.1 },
          { ticker: 'AAPL', weight: 0.09 },
          { ticker: 'MSFT', weight: 0.09 },
          { ticker: 'GOOGL', weight: 0.08 },
          { ticker: 'AMD', weight: 0.08 },
          { ticker: 'AVGO', weight: 0.07 },
          { ticker: 'PLTR', weight: 0.05 },
          { ticker: 'NFLX', weight: 0.04 },
          { ticker: 'CRM', weight: 0.02 },
        ],
      },
    ],
  },
  // Multi-account — two REAL institutions under one user; the adapter aggregates
  // both into one portfolio (~$163k total).
  {
    userId: 'demo-multi-account',
    equityAccounts: [
      {
        institutionId: gingham,
        accountName: 'Brokerage Account',
        mask: '5567',
        targetMV: 100_000,
        positions: [
          { ticker: 'AAPL', weight: 0.55 },
          { ticker: 'MSFT', weight: 0.45 },
        ],
      },
      {
        institutionId: tartan,
        accountName: 'Brokerage Account',
        mask: '2204',
        targetMV: 63_000,
        positions: [
          { ticker: 'GOOGL', weight: 0.48 },
          { ticker: 'AMZN', weight: 0.42 },
          { ticker: 'NVDA', weight: 0.1 },
        ],
      },
    ],
  },
  // Ineligible — lone short AAPL call, no covering stock → naked_short_call →
  // hard_reject → generic denial (verified expressible via custom-user).
  {
    userId: 'demo-ineligible',
    optionAccount: {
      institutionId: platypus,
      accountName: 'Options Account',
      mask: '8830',
      underlying: 'AAPL',
      optionTicker: 'AAPL261218C00200000',
      contractType: 'call',
      expirationDate: '2026-12-18',
      strikePrice: 200,
      pricePerContract: 2.5,
      contracts: -1,
    },
  },
];

/** Look up a user's live descriptor (undefined for unconnected prospects). */
export function liveRosterFor(userId: string): LiveRosterEntry | undefined {
  return LIVE_ROSTER.find((e) => e.userId === userId);
}
