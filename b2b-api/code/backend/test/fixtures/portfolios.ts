// Wave-0 shared test fixtures — known portfolios for downstream RED specs.
//
// Shape (D-17): the Mode-A raw-holdings input mirrors the full engine + Phase
// 5.1 eligibility input — per-position ticker, quantity, value, cost_basis,
// security type + the 5.1a fields (subtype, option_contract, fixed_income, MIC,
// CFI, is_cash_equivalent) so the eligibility + denial paths run. The real DTO
// lands in Plan 06; these fixtures are the byte-stable anchors its specs assert.

export interface ModeAPosition {
  ticker: string | null;
  quantity: number;
  value: number;
  cost_basis: number | null;
  /** Security type: 'equity' | 'derivative' | 'fixed income' | 'other'. */
  type: string;
  // Phase 5.1a eligibility fields:
  subtype: string | null;
  option_contract: {
    contract_type: 'put' | 'call';
    expiration_date: string;
    strike_price: number;
    underlying_security_ticker: string;
  } | null;
  fixed_income: {
    maturity_date: string | null;
    face_value: number | null;
  } | null;
  /** Market Identifier Code (ISO 10383), e.g. XNAS / XNYS. */
  market_identifier_code: string | null;
  /** CFI code (ISO 10962). */
  cfi_code: string | null;
  is_cash_equivalent: boolean;
}

export interface ModeAPortfolio {
  subject_ref: string;
  positions: ModeAPosition[];
}

function equity(
  ticker: string,
  quantity: number,
  value: number,
  cost_basis: number,
  mic = 'XNAS',
): ModeAPosition {
  return {
    ticker,
    quantity,
    value,
    cost_basis,
    type: 'equity',
    subtype: 'common stock',
    option_contract: null,
    fixed_income: null,
    market_identifier_code: mic,
    cfi_code: null,
    is_cash_equivalent: false,
  };
}

// A diversified, eligible Mode-A portfolio (clean equity-only) — drives the
// approved/credit-limit path. Diversified across four US-listed common stocks.
export const validModeAPortfolio: ModeAPortfolio = {
  subject_ref: 'subj-valid-mode-a',
  positions: [
    equity('AAPL', 50, 9_400, 7_000),
    equity('MSFT', 30, 12_600, 9_000, 'XNAS'),
    equity('JNJ', 40, 6_400, 5_500, 'XNYS'),
    equity('KO', 80, 4_800, 4_000, 'XNYS'),
  ],
};

// A lone short AAPL call option with NO covering long AAPL stock → the Phase 5.1
// strategy-classifier classifies this as lone_leg_no_cover (naked short call) →
// severity hard_reject → decision_status 'denied' (D-18).
//
// REQUIRED: the option leg makes this a hard_reject. A bare short stock alone
// does NOT hard_reject. Mirrors apps/api/src/eligibility/test-fixtures.ts
// makeF4NakedShortCall (F4) — quantity -100 == 1 short contract (contracts × 100
// per Plaid api.d.ts:24637).
export const nakedShortCallPortfolio: ModeAPortfolio = {
  subject_ref: 'subj-naked-short-call',
  positions: [
    {
      ticker: null,
      quantity: -100,
      value: 250,
      cost_basis: null,
      type: 'derivative',
      subtype: 'option',
      option_contract: {
        contract_type: 'call',
        expiration_date: '2026-12-19',
        strike_price: 200,
        underlying_security_ticker: 'AAPL',
      },
      fixed_income: null,
      market_identifier_code: 'XNAS',
      cfi_code: null,
      is_cash_equivalent: false,
    },
  ],
};
