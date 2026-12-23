/**
 * Phase 5.1 D-05: canonical reason-code namespace.
 *
 * Single source of truth. Classifier + gate MUST import from here; never
 * construct codes from upstream Plaid string data (threat-model:
 * reason-code-injection mitigation — T-5.1-01).
 *
 * Codes derived from COLLATERAL-ELIGIBILITY.md Section A + Section B
 * + PLAID-COLLATERAL-FILTER-MAPPING.md §2 detection rows + 5.1-CONTEXT.md
 * special codes (classifier_error, lone_leg_no_cover, unclassifiable_security,
 * derivative_unknown_form).
 */
export const REASON_CODES = {
  // Section A — asset-class blanket exclusions (position_drop)
  foreign_iso_currency: 'foreign_iso_currency',
  foreign_mic: 'foreign_mic',
  adr: 'adr',
  fixed_income: 'fixed_income',
  crypto: 'crypto',
  commodity_etf: 'commodity_etf', // Q1 — reserved, not emitted in MVP per default
  etn: 'etn', // Q2 — reserved, not emitted in MVP per default
  futures: 'futures',
  derivative_unknown_form: 'derivative_unknown_form', // Q4

  // Section A — Level 1 + 2 long-option strategies (position_drop)
  long_call: 'long_call',
  long_put: 'long_put',
  long_straddle: 'long_straddle',
  long_strangle: 'long_strangle',
  protective_put: 'protective_put',
  long_call_spread: 'long_call_spread',
  long_put_spread: 'long_put_spread',
  long_iron_condor: 'long_iron_condor',
  long_box: 'long_box',
  collar: 'collar',
  conversion: 'conversion',
  covered_call: 'covered_call',
  buy_write: 'buy_write',

  // Section B — Level 2 + 3 capped-but-large (soft_demote)
  covered_put: 'covered_put',
  protective_call: 'protective_call',
  short_collar: 'short_collar',
  short_put: 'short_put',
  synthetic: 'synthetic',
  reversal: 'reversal',
  short_call_spread: 'short_call_spread',
  short_put_spread: 'short_put_spread',
  short_iron_condor: 'short_iron_condor',
  long_butterfly: 'long_butterfly',
  short_butterfly: 'short_butterfly',
  unbalanced_butterfly: 'unbalanced_butterfly',
  calendar_spread_debit: 'calendar_spread_debit',
  diagonal_spread_short_leg_first: 'diagonal_spread_short_leg_first',

  // Section B — Level 4 unlimited-loss (hard_reject)
  naked_short_call: 'naked_short_call',
  short_straddle: 'short_straddle',
  short_strangle: 'short_strangle',
  short_synthetic: 'short_synthetic',
  calendar_spread_credit: 'calendar_spread_credit',
  diagonal_spread_long_leg_first: 'diagonal_spread_long_leg_first',

  // Special — D-07 / D-08 / F10 / Q4 / Q5
  lone_leg_no_cover: 'lone_leg_no_cover', // D-07: partial multi-leg grace
  classifier_error: 'classifier_error', // D-08: fail-closed exception
  unclassifiable_security: 'unclassifiable_security', // F10: null ticker AND null option_contract
} as const;

export type ReasonCode = (typeof REASON_CODES)[keyof typeof REASON_CODES];

/**
 * Severity band per code (D-01 hybrid two-band reject model).
 * Codes not listed default to 'position_drop' (Section A).
 */
export const SEVERITY_BY_CODE: Record<ReasonCode, 'position_drop' | 'soft_demote' | 'hard_reject'> = {
  // position_drop (Section A)
  foreign_iso_currency: 'position_drop',
  foreign_mic: 'position_drop',
  adr: 'position_drop',
  fixed_income: 'position_drop',
  crypto: 'position_drop',
  commodity_etf: 'position_drop',
  etn: 'position_drop',
  futures: 'position_drop',
  derivative_unknown_form: 'position_drop',
  long_call: 'position_drop',
  long_put: 'position_drop',
  long_straddle: 'position_drop',
  long_strangle: 'position_drop',
  protective_put: 'position_drop',
  long_call_spread: 'position_drop',
  long_put_spread: 'position_drop',
  long_iron_condor: 'position_drop',
  long_box: 'position_drop',
  collar: 'position_drop',
  conversion: 'position_drop',
  covered_call: 'position_drop',
  buy_write: 'position_drop',
  // soft_demote (Section B L2 + L3)
  covered_put: 'soft_demote',
  protective_call: 'soft_demote',
  short_collar: 'soft_demote',
  short_put: 'soft_demote',
  synthetic: 'soft_demote',
  reversal: 'soft_demote',
  short_call_spread: 'soft_demote',
  short_put_spread: 'soft_demote',
  short_iron_condor: 'soft_demote',
  long_butterfly: 'soft_demote',
  short_butterfly: 'soft_demote',
  unbalanced_butterfly: 'soft_demote',
  calendar_spread_debit: 'soft_demote',
  diagonal_spread_short_leg_first: 'soft_demote',
  // hard_reject (Section B L4)
  naked_short_call: 'hard_reject',
  short_straddle: 'hard_reject',
  short_strangle: 'hard_reject',
  short_synthetic: 'hard_reject',
  calendar_spread_credit: 'hard_reject',
  diagonal_spread_long_leg_first: 'hard_reject',
  // Special
  lone_leg_no_cover: 'hard_reject', // D-07 → after grace → hard_reject
  classifier_error: 'hard_reject', // D-08 fail-closed
  unclassifiable_security: 'hard_reject', // F10
};
