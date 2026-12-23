import type { LenderCriteria, PerLenderCapacity } from './types';
import { DEFAULT_ADVANCE_MULTIPLE, HEADROOM_FLOOR_MULTIPLE } from './scoring.config';

/**
 * per-lender-capacity.ts — the §12 PER-LENDER capacity + headroom computation (Plan 10.5-06,
 * D-07/D-09, REQ-7 "per-lender headroom in the matching results"). It is the api-side counterpart
 * to the worker-tier GENERIC capacity (backend/app/scrub/capacity.py, Plan 10.5-03): the matcher
 * holds the structured lender criteria (D-09), so the PER-LENDER figure — the lender's supportable
 * advance + how far the merchant clears the lender's revenue/balance floors — is computed here.
 *
 * SINGLE SOURCE PER TIER (D-10): the per-lender advance-multiple DEFAULT lives ONCE in
 * scoring.config.ts (the api-tier mirror of scrub/capacity_config.py) and is READ here — no band
 * or multiple literal is inlined in this module. The HEADROOM cap (HEADROOM_FLOOR_MULTIPLE) is the
 * same single source the fit score reads, so per-lender headroom is consistent with the fit-score
 * headroom.
 *
 * DETERMINISM (D-15, mirroring fit-score.ts): pure ratio + clamp arithmetic, a SINGLE rounding on
 * the supportable advance, NO wall-clock and NO randomness — identical inputs always yield the
 * identical PerLenderCapacity. Every figure resolves to its inputs (the `inputs` object, REQ-7
 * traceability / T-105-14).
 */

/** The merchant figures the per-lender capacity scores (the §4/§5 worker outputs read api-side). */
export interface CapacityMerchant {
  /** True monthly revenue (the 3-month average), USD. */
  monthlyRevenue: number;
  /** Average daily balance over the window, USD. */
  averageDailyBalance: number;
}

/**
 * Normalized headroom over a MINIMUM threshold — IDENTICAL to fit-score.ts's headroomOverMin
 * (the per-lender headroom IS the lender-floor computation, REQ-7): how far `value` clears
 * `threshold`, as the fraction of the threshold cleared, capped at 1.0 at HEADROOM_FLOOR_MULTIPLE x
 * the threshold. A value AT the threshold has 0 headroom (it barely clears); a 0 threshold (no
 * requirement) is full headroom. Deterministic ratio arithmetic — no rounding here.
 */
function headroomOverMin(value: number, threshold: number): number {
  if (threshold <= 0) return 1; // no requirement on this axis -> full headroom
  if (value <= threshold) return 0; // at or below the floor -> no headroom
  const excessFraction = (value - threshold) / (threshold * (HEADROOM_FLOOR_MULTIPLE - 1));
  return Math.min(1, excessFraction);
}

/** Clamp `value` into [min, max]. When the range is inverted (min > max) the min wins. */
function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/**
 * Compute the §12 per-lender capacity + headroom for a (merchant, criteria) pair. Pure +
 * deterministic. The supportable advance is the merchant's monthly revenue x the lender's
 * advanceMultiple (the api-tier DEFAULT_ADVANCE_MULTIPLE when the criteria omit it), bounded by the
 * lender's [advanceSizeMin, advanceSizeMax] and rounded once. The revenue/balance headroom is the
 * lender-floor computation (headroomOverMin) over the lender's minMonthlyRevenue /
 * minAverageDailyBalance. The result carries its inputs so every figure resolves to what produced
 * it (REQ-7 traceability).
 */
export function perLenderCapacity(
  merchant: CapacityMerchant,
  criteria: LenderCriteria,
): PerLenderCapacity {
  const advanceMultiple =
    typeof criteria.advanceMultiple === 'number'
      ? criteria.advanceMultiple
      : DEFAULT_ADVANCE_MULTIPLE;

  const rawAdvance = merchant.monthlyRevenue * advanceMultiple;
  // Single rounding (-> determinism): round to whole USD, then clamp into the lender's range.
  const supportableAdvance = clamp(
    Math.round(rawAdvance),
    criteria.advanceSizeMin,
    criteria.advanceSizeMax,
  );

  const revenueHeadroom = headroomOverMin(merchant.monthlyRevenue, criteria.minMonthlyRevenue);
  const balanceHeadroom = headroomOverMin(
    merchant.averageDailyBalance,
    criteria.minAverageDailyBalance,
  );

  return {
    supportableAdvance,
    revenueHeadroom,
    balanceHeadroom,
    inputs: {
      monthlyRevenue: merchant.monthlyRevenue,
      averageDailyBalance: merchant.averageDailyBalance,
      advanceMultiple,
      minMonthlyRevenue: criteria.minMonthlyRevenue,
      minAverageDailyBalance: criteria.minAverageDailyBalance,
      advanceSizeMin: criteria.advanceSizeMin,
      advanceSizeMax: criteria.advanceSizeMax,
      headroomFloorMultiple: HEADROOM_FLOOR_MULTIPLE,
    },
  };
}
