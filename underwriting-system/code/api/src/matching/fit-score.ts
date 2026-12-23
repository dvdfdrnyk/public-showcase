import type {
  AffinityContribution,
  FitContribution,
  FitScoreResult,
  FitWeights,
  LenderCriteria,
  ScrubSnapshot,
} from './types';
import {
  AFFINITY_MAX_BONUS_POINTS,
  AFFINITY_TIER_HEADROOM,
  type AffinityTier,
  DEFAULT_WEIGHTS,
  FICO_MAX,
  HEADROOM_FLOOR_MULTIPLE,
} from './scoring.config';

/**
 * Stage 2 deterministic weighted-headroom fit score (Plan 10-11, Task 2 — req 10
 * determinism, req 13 explainability; D-13/D-14; T-10-49/50).
 *
 * The FORMULA (documented + LOCKED in the fit-score design note, approved 2026-06-12 with
 * affinity + a single source of truth per D-14):
 *
 *   1. BASE — the five-axis weighted-headroom average as an UNROUNDED 0..100 value. For each
 *      soft criterion i, compute a normalized HEADROOM_i in [0,1] (how far the merchant clears
 *      the lender's threshold, capped at 1.0) and combine with the per-lender WEIGHT_i:
 *
 *          base = 100 * Σ(headroom_i * weight_i) / Σ(weight_i)
 *
 *   2. AFFINITY BONUS — the broker<->lender relationship (D-13), a POSITIVE-ONLY additive
 *      bonus sourced from Lender.affinity:
 *
 *          affinityBonus = AFFINITY_MAX_BONUS_POINTS * AFFINITY_TIER_HEADROOM[tier]
 *          (none -> +0, preferred -> +5, strong -> +10)
 *
 *   3. FINAL — a single Math.round of the capped sum (the ONLY rounding -> determinism):
 *
 *          score = round( min(100, base + affinityBonus) )
 *
 * Affinity is a BONUS, not a co-averaged sixth term, because averaging a "preferred" (0.5)
 * relationship into a strong merchant's mean could LOWER its score (e.g. 72 -> 70); a
 * relationship must only ever HELP. The bonus is >= 0 and capped at 100, so it never lowers a
 * score and never overflows. The `contributions` carry the five averaged-axis rows AS BEFORE
 * plus a distinct affinity row {criterion:'affinity', tier, bonusPoints} (explainability, req 13).
 *
 * SINGLE SOURCE OF TRUTH (D-14): every tunable (the default weights, the affinity tiers + max
 * bonus, the floor-multiple cap, the FICO top) is imported from ./scoring.config.ts — the same
 * file the 10-10 lender-criteria questionnaire defaults read from. There is NO local copy here.
 *
 * DETERMINISM (req 10 acceptance): NO randomness, NO time-dependence, NO float non-determinism
 * that changes the rounded integer. Headroom uses plain ratio arithmetic; the single rounding
 * is Math.round on the final 0-100 figure. Identical inputs ALWAYS yield the identical score.
 */

/**
 * The default per-lender fit weights (D-13), RE-EXPORTED from the single source of truth
 * (scoring.config.ts) so existing callers/tests that imported it from here keep working while
 * the canonical definition lives in ONE place. Do NOT redefine the weights here.
 */
export const DEFAULT_FIT_WEIGHTS: Required<FitWeights> = DEFAULT_WEIGHTS;

/** Optional position context for the fit score (the count of ACTIVE detected positions). */
export interface FitPositionContext {
  existingPositions: number;
}

/**
 * Normalized headroom over a MINIMUM threshold: how far `value` clears `threshold`, expressed
 * as the fraction of the threshold cleared, capped at 1.0 at HEADROOM_FLOOR_MULTIPLE x the
 * threshold. A value AT the threshold has headroom 0 (it barely clears); a value at the
 * floor-multiple has headroom 1.0 (the cap). When the threshold is 0 (no requirement), any
 * non-negative value is full headroom. Deterministic ratio arithmetic — no rounding here.
 */
function headroomOverMin(value: number, threshold: number): number {
  if (threshold <= 0) return 1; // no requirement on this axis -> full headroom
  if (value <= threshold) return 0; // at or below the floor -> no headroom (still cleared knockout)
  // excessFraction reaches 1.0 at (HEADROOM_FLOOR_MULTIPLE x threshold).
  const excessFraction = (value - threshold) / (threshold * (HEADROOM_FLOOR_MULTIPLE - 1));
  return Math.min(1, excessFraction);
}

/**
 * Headroom for a "lower is better" countdown criterion (e.g. existing positions vs the
 * lender's max appetite): a clean (zero) deal is full headroom; using the whole allowance is
 * zero headroom. `used`/`limit` -> headroom = 1 - used/limit, clamped to [0,1]. When the limit
 * is 0 the criterion is informational (full headroom for a clean deal).
 */
function headroomUnderMax(used: number, limit: number): number {
  if (limit <= 0) return used <= 0 ? 1 : 0;
  const remainingFraction = 1 - used / limit;
  return Math.max(0, Math.min(1, remainingFraction));
}

/**
 * FICO is a BOUNDED score (300..FICO_MAX), not an unbounded dollar figure, so it cannot use the
 * floor-multiple rule (850 is only ~1.4x a 600 floor — it could never reach 1.0). Instead,
 * headroom is the fraction of the available band (floor..FICO_MAX) the merchant has climbed: at
 * the floor -> 0, at FICO_MAX -> 1.0. A floor of 0 (no FICO requirement) -> full headroom. A
 * FICO at/below the floor -> 0 (still cleared the knockout). Deterministic.
 */
function headroomFico(fico: number, floor: number): number {
  if (floor <= 0) return 1; // no FICO requirement -> full headroom
  if (fico <= floor) return 0; // at/below the floor -> no headroom (knockout already cleared it)
  const band = FICO_MAX - floor;
  if (band <= 0) return 1; // floor at/above the ceiling -> any clearing value is full headroom
  return Math.min(1, (fico - floor) / band);
}

/**
 * Compute the deterministic 0-100 weighted-headroom fit score for a (scrub, criteria, weights)
 * triple, plus a positive-only affinity bonus (D-14). `positions` (optional) supplies the
 * active-position count for the position-appetite headroom; when omitted, the position
 * criterion is treated as a clean deal (full headroom). `affinity` (optional, default 'none')
 * is the broker<->lender relationship tier from Lender.affinity — it adds a bonus (never
 * lowers), capped at 100.
 */
export function fitScore(
  scrub: ScrubSnapshot,
  criteria: LenderCriteria,
  weights: FitWeights | undefined,
  positions: FitPositionContext = { existingPositions: 0 },
  affinity: AffinityTier = 'none',
): FitScoreResult {
  const w: Required<FitWeights> = { ...DEFAULT_FIT_WEIGHTS, ...(weights ?? {}) };

  // Per-criterion normalized headroom in [0,1].
  const revenueHeadroom = headroomOverMin(scrub.monthlyRevenue, criteria.minMonthlyRevenue);
  const tibHeadroom = headroomOverMin(
    scrub.timeInBusinessMonths,
    criteria.minTimeInBusinessMonths,
  );
  const ficoHeadroom = headroomFico(scrub.fico, criteria.ficoFloor);
  const adbHeadroom = headroomOverMin(
    scrub.averageDailyBalance,
    criteria.minAverageDailyBalance,
  );
  // Position appetite: a clean deal (0 positions) is full headroom; consuming the whole
  // maxExistingPositions allowance is zero headroom (lower is better — D-13/D-16).
  const positionHeadroom = headroomUnderMax(
    positions.existingPositions,
    criteria.maxExistingPositions,
  );

  const axisContributions: FitContribution[] = [
    {
      criterion: 'revenue',
      headroom: revenueHeadroom,
      weight: w.revenue,
      contribution: revenueHeadroom * w.revenue,
    },
    {
      criterion: 'timeInBusiness',
      headroom: tibHeadroom,
      weight: w.timeInBusiness,
      contribution: tibHeadroom * w.timeInBusiness,
    },
    {
      criterion: 'fico',
      headroom: ficoHeadroom,
      weight: w.fico,
      contribution: ficoHeadroom * w.fico,
    },
    {
      criterion: 'positions',
      headroom: positionHeadroom,
      weight: w.positions,
      contribution: positionHeadroom * w.positions,
    },
    {
      criterion: 'averageDailyBalance',
      headroom: adbHeadroom,
      weight: w.averageDailyBalance,
      contribution: adbHeadroom * w.averageDailyBalance,
    },
  ];

  const sumWeighted = axisContributions.reduce((s, c) => s + c.contribution, 0);
  const sumWeights = axisContributions.reduce((s, c) => s + c.weight, 0);

  // The five-axis weighted-headroom average as an UNROUNDED 0..100 base. When every weight is
  // 0 the base is 0 (no axis to score on) rather than NaN.
  const base = sumWeights > 0 ? (100 * sumWeighted) / sumWeights : 0;

  // The broker<->lender affinity BONUS (D-14): positive-only, sourced from Lender.affinity.
  const bonusPoints = AFFINITY_MAX_BONUS_POINTS * AFFINITY_TIER_HEADROOM[affinity];
  const affinityRow: AffinityContribution = {
    criterion: 'affinity',
    tier: affinity,
    bonusPoints,
  };

  // Single rounding on the capped sum (the ONLY rounding -> determinism). The bonus is >= 0 so
  // the score never decreases; min(100, ...) caps it.
  const score = Math.round(Math.min(100, base + bonusPoints));

  return { score, contributions: [...axisContributions, affinityRow] };
}
