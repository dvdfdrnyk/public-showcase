import type {
  ClassifiedPosition,
  DetectedStrategy,
  EligibilityOutcome,
  EligibilityReasonCode,
  RefreshTrigger,
} from './types';
import { REASON_CODES, SEVERITY_BY_CODE, type ReasonCode } from './reason-codes';

/**
 * Phase 5.1 Plan 03 — severity-band eligibility evaluator.
 *
 * Decisions wired here:
 *   - D-01 hybrid two-band reject model (hard_reject = L4 unlimited-loss;
 *     soft_demote = L2/L3 capped-but-large; position_drop = Section A).
 *   - D-02 soft-demote ⇒ engine skipped, $1,500 unconnected-fallback.
 *   - D-05 hierarchical JSONB reason-code shape (code/tier/section/severity/
 *     position_ids/detected_at).
 *   - D-07 grace handling: gate is STATELESS. A lone-leg `unclassifiable`
 *     position with reason='lone_leg_no_cover' resolves to hard_reject HERE;
 *     the upstream EligibilityService (Plan 04) is responsible for the grace
 *     transition (pending_classification on first observation, hard_reject on
 *     confirmation across refresh history). The gate never inspects history.
 *   - 5.1-CONTEXT.md `<deferred>` "Not asked but noted" multi-account roll-up:
 *     strategies are account-scoped (gotcha #9). If ANY account contributes a
 *     hard_reject reason → user hard_reject. Else if ANY account contributes a
 *     soft_demote reason → user soft_demote. Else eligible (with
 *     position-drops aggregated across all accounts).
 *
 * Threat-model mitigations:
 *   - T-5.1-05 closed-namespace: every emitted `reason_code.code` is sourced
 *     from REASON_CODES (either copied from a DetectedStrategy whose code is
 *     already constrained to the closed namespace by Plan 02's invariant test,
 *     or constructed via REASON_CODES.* literals in positionToReasonCodes).
 *   - T-5.1-07 engine-invocation-bypass: the EligibilityOutcome discriminated
 *     union pins `engineInvoked: true` to the `eligible` branch only; every
 *     non-eligible outcome below sets `engineInvoked: false` explicitly. The
 *     type system prevents accidental drift.
 */

/** D-05 tier-per-code lookup. Drives EligibilityReasonCode.tier. */
const TIER_BY_CODE: Record<ReasonCode, 'L1' | 'L2' | 'L3' | 'L4' | 'asset_class' | 'unknown'> = {
  // Section A — Level 1 (the "buy and hold + sell a call" patterns)
  covered_call: 'L1',
  buy_write: 'L1',
  // Section A — Level 2 long-option strategies
  long_call: 'L2',
  long_put: 'L2',
  protective_put: 'L2',
  long_straddle: 'L2',
  long_strangle: 'L2',
  conversion: 'L2',
  long_call_spread: 'L2',
  long_put_spread: 'L2',
  long_iron_condor: 'L2',
  long_box: 'L2',
  collar: 'L2',
  // Section B — Level 2 capped-but-large
  covered_put: 'L2',
  protective_call: 'L2',
  short_collar: 'L2',
  // Section B — Level 3 capped-but-large
  short_put: 'L3',
  synthetic: 'L3',
  reversal: 'L3',
  short_call_spread: 'L3',
  short_put_spread: 'L3',
  short_iron_condor: 'L3',
  long_butterfly: 'L3',
  short_butterfly: 'L3',
  unbalanced_butterfly: 'L3',
  calendar_spread_debit: 'L3',
  diagonal_spread_short_leg_first: 'L3',
  // Section B — Level 4 unlimited-loss
  naked_short_call: 'L4',
  short_straddle: 'L4',
  short_strangle: 'L4',
  short_synthetic: 'L4',
  calendar_spread_credit: 'L4',
  diagonal_spread_long_leg_first: 'L4',
  // Section A — asset-class blanket exclusions
  foreign_iso_currency: 'asset_class',
  foreign_mic: 'asset_class',
  adr: 'asset_class',
  fixed_income: 'asset_class',
  crypto: 'asset_class',
  commodity_etf: 'asset_class',
  etn: 'asset_class',
  futures: 'asset_class',
  derivative_unknown_form: 'asset_class',
  // Special — D-07 / D-08 / F10
  lone_leg_no_cover: 'unknown',
  classifier_error: 'unknown',
  unclassifiable_security: 'unknown',
};

/** D-05 section-per-code lookup. Drives EligibilityReasonCode.section. */
const SECTION_BY_CODE: Record<ReasonCode, 'A' | 'B'> = {
  // Section A — position_drop strategies + asset classes
  covered_call: 'A',
  buy_write: 'A',
  long_call: 'A',
  long_put: 'A',
  protective_put: 'A',
  long_straddle: 'A',
  long_strangle: 'A',
  conversion: 'A',
  long_call_spread: 'A',
  long_put_spread: 'A',
  long_iron_condor: 'A',
  long_box: 'A',
  collar: 'A',
  foreign_iso_currency: 'A',
  foreign_mic: 'A',
  adr: 'A',
  fixed_income: 'A',
  crypto: 'A',
  commodity_etf: 'A',
  etn: 'A',
  futures: 'A',
  derivative_unknown_form: 'A',
  // Section B — soft_demote + hard_reject strategies
  covered_put: 'B',
  protective_call: 'B',
  short_collar: 'B',
  short_put: 'B',
  synthetic: 'B',
  reversal: 'B',
  short_call_spread: 'B',
  short_put_spread: 'B',
  short_iron_condor: 'B',
  long_butterfly: 'B',
  short_butterfly: 'B',
  unbalanced_butterfly: 'B',
  calendar_spread_debit: 'B',
  diagonal_spread_short_leg_first: 'B',
  naked_short_call: 'B',
  short_straddle: 'B',
  short_strangle: 'B',
  short_synthetic: 'B',
  calendar_spread_credit: 'B',
  diagonal_spread_long_leg_first: 'B',
  // Special — A by default (they originate at the position layer, pre-strategy)
  lone_leg_no_cover: 'A',
  classifier_error: 'A',
  unclassifiable_security: 'A',
};

/** Convert a Plan-02 DetectedStrategy into the D-05 hierarchical reason-code shape. */
function strategyToReasonCode(s: DetectedStrategy, detectedAt: string): EligibilityReasonCode {
  return {
    code: s.code,
    tier: TIER_BY_CODE[s.code],
    section: SECTION_BY_CODE[s.code],
    severity: SEVERITY_BY_CODE[s.code],
    position_ids: s.holdingIds,
    detected_at: detectedAt,
  };
}

/**
 * Convert a Section A asset-class position (or F10 unclassifiable, or D-07
 * lone-leg) into 0-or-1 D-05 reason codes. Returns [] for equity_long /
 * equity_short / cash / cash_equivalent / option_naked (those positions are
 * either consumed by strategies or pass through to the engine cleanly).
 */
function positionToReasonCodes(p: ClassifiedPosition, detectedAt: string): EligibilityReasonCode[] {
  let code: ReasonCode | null = null;
  switch (p.kind) {
    case 'fixed_income':
      code = REASON_CODES.fixed_income;
      break;
    case 'crypto':
      code = REASON_CODES.crypto;
      break;
    case 'derivative_other':
      code = REASON_CODES.derivative_unknown_form;
      break;
    case 'foreign':
      code =
        p.reason === 'adr'
          ? REASON_CODES.adr
          : p.reason === 'iso_currency'
            ? REASON_CODES.foreign_iso_currency
            : REASON_CODES.foreign_mic;
      break;
    case 'unclassifiable':
      // F10 null_ticker_and_option ⇒ unclassifiable_security (hard_reject per SEVERITY_BY_CODE).
      // lone_leg_no_cover ⇒ lone_leg_no_cover (hard_reject; gate is stateless — D-07 grace
      // handled by EligibilityService upstream).
      code = p.reason === 'null_ticker_and_option' ? REASON_CODES.unclassifiable_security : REASON_CODES.lone_leg_no_cover;
      break;
    case 'equity_long':
    case 'equity_short':
    case 'cash':
    case 'cash_equivalent':
    case 'option_naked':
      // Pass-through: positions that flow to engine cleanly or are accounted for via
      // a strategy reason code on the same legs.
      return [];
  }
  if (!code) return [];
  const positionIds = 'holdingIds' in p ? p.holdingIds : [];
  return [
    {
      code,
      tier: TIER_BY_CODE[code],
      section: SECTION_BY_CODE[code],
      severity: SEVERITY_BY_CODE[code],
      position_ids: positionIds,
      detected_at: detectedAt,
    },
  ];
}

/** Deterministic ordering for EligibilityReasonCode[]: severity desc, then code asc. */
const SEVERITY_RANK: Record<EligibilityReasonCode['severity'], number> = {
  hard_reject: 0,
  soft_demote: 1,
  position_drop: 2,
};

/**
 * Severity-band eligibility evaluator. Pure function of (classification,
 * refreshTrigger) — no I/O, no history, no exceptions for valid inputs.
 *
 * Multi-account roll-up (CONTEXT.md `<deferred>` "Not asked but noted"):
 * because every DetectedStrategy and asset-class position carries its
 * `accountId` and contributes a reason code to the same flat reasonCodes
 * array, the severity precedence below naturally rolls up across accounts —
 * if ANY account contributes a hard_reject reason, the outcome is
 * hard_reject; if any contributes a soft_demote and none contribute
 * hard_reject, the outcome is soft_demote; else eligible.
 */
export function evaluateEligibility(
  classification: { positions: ClassifiedPosition[]; strategies: DetectedStrategy[] },
  refreshTrigger: RefreshTrigger,
): EligibilityOutcome {
  // refreshTrigger is captured by EligibilityService (Plan 04) for persistence;
  // the gate itself is stateless and ignores it.
  void refreshTrigger;

  const detectedAt = new Date().toISOString();
  const reasonCodes: EligibilityReasonCode[] = [
    ...classification.strategies.map((s) => strategyToReasonCode(s, detectedAt)),
    ...classification.positions.flatMap((p) => positionToReasonCodes(p, detectedAt)),
  ];

  // Deterministic ordering: hard_reject → soft_demote → position_drop; alphabetic within band.
  reasonCodes.sort(
    (a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || a.code.localeCompare(b.code),
  );

  const hasHardReject = reasonCodes.some((r) => r.severity === 'hard_reject');
  const hasSoftDemote = reasonCodes.some((r) => r.severity === 'soft_demote');

  if (hasHardReject) {
    return { outcome: 'hard_reject', reasonCodes, engineInvoked: false };
  }
  if (hasSoftDemote) {
    return { outcome: 'soft_demote', reasonCodes, fallbackLimit: 1500, engineInvoked: false };
  }

  // Eligible: aggregate every position-drop reason's position_ids into the
  // filteredHoldingIds set. The engine's input universe = all holdings MINUS
  // this set (consumer of the gate output applies the filter — see Plan 04's
  // risk-input.adapter changes).
  const filteredHoldingIds = new Set<string>();
  for (const r of reasonCodes) {
    if (r.severity === 'position_drop') {
      for (const id of r.position_ids) filteredHoldingIds.add(id);
    }
  }

  return { outcome: 'eligible', reasonCodes, filteredHoldingIds, engineInvoked: true };
}
