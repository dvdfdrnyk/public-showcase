// per-lender-capacity.spec.ts — §12 per-lender capacity + headroom unit spec
// (Plan 10.5-06, Task 2 — D-07/D-09, REQ-7 "per-lender headroom in the matching results").
// Runs in the FAST unit runner (no DB). perLenderCapacity is a PURE function over a merchant
// snapshot + the structured LenderCriteria (advanceMultiple + revenue/balance floors).
//
// The TS seed mirrors backend/tests/fixtures/capacity_fixtures.py CAPACITY_KNOWN.expected:
//   true_monthly_revenue          = 60,000.00
//   average_daily_balance         = 12,000.00
//   lender.advance_multiple       = 1.2
//   lender.min_monthly_revenue    = 40,000.00
//   lender.min_average_daily_balance = 5,000.00
//   expected.per_lender_supportable_advance = 60,000 x 1.2 = 72,000.00
//   expected.per_lender_clears_floors        = true (both floors cleared)
//
// The headroom expectations follow the lender-floor computation (headroomOverMin, fit-score.ts,
// HEADROOM_FLOOR_MULTIPLE = 2 -> full headroom at 2x the floor):
//   revenueHeadroom = (60,000 - 40,000) / (40,000 * 1) = 0.5
//   balanceHeadroom = min(1, (12,000 - 5,000) / (5,000 * 1)) = 1.0 (clamped)
import { perLenderCapacity } from '../src/matching/per-lender-capacity';
import type { LenderCriteria } from '../src/matching/types';

// --- TS seed mirroring CAPACITY_KNOWN ----------------------------------------------------------
const MERCHANT = { monthlyRevenue: 60_000, averageDailyBalance: 12_000 };

// The §12 lender fixture: a known advance multiple + revenue/balance floors. The non-§12 fields
// are roomy (they do not participate in the per-lender capacity computation).
const LENDER: LenderCriteria = {
  minMonthlyRevenue: 40_000,
  minTimeInBusinessMonths: 0,
  ficoFloor: 0,
  restrictedIndustries: [],
  restrictedStates: [],
  maxExistingPositions: 3,
  positionAppetite: 1,
  maxNegativeDays: 10,
  nsfTolerance: 5,
  advanceSizeMin: 10_000,
  advanceSizeMax: 500_000,
  minAverageDailyBalance: 5_000,
  advanceMultiple: 1.2,
};

// CAPACITY_KNOWN.expected
const EXPECTED_SUPPORTABLE_ADVANCE = 72_000; // 60,000 x 1.2, inside [10k, 500k] -> no clamp
const EXPECTED_REVENUE_HEADROOM = 0.5; // (60k - 40k) / (40k * 1)
const EXPECTED_BALANCE_HEADROOM = 1.0; // min(1, (12k - 5k) / (5k * 1))

describe('perLenderCapacity — §12 per-lender capacity + headroom [Plan 10.5-06, D-07/D-09]', () => {
  it('supportable advance == monthly revenue x advanceMultiple, bounded by the advance range (CAPACITY_KNOWN)', () => {
    const cap = perLenderCapacity(MERCHANT, LENDER);
    expect(cap.supportableAdvance).toBe(EXPECTED_SUPPORTABLE_ADVANCE);
  });

  it('clamps the supportable advance into [advanceSizeMin, advanceSizeMax]', () => {
    // High multiple pushes the raw figure (60k x 2.5 = 150k) above a tight max -> clamps to max.
    const tightMax: LenderCriteria = { ...LENDER, advanceMultiple: 2.5, advanceSizeMax: 90_000 };
    expect(perLenderCapacity(MERCHANT, tightMax).supportableAdvance).toBe(90_000);

    // A low multiple (60k x 0.1 = 6k) below a higher min -> clamps up to min.
    const highMin: LenderCriteria = { ...LENDER, advanceMultiple: 0.1, advanceSizeMin: 25_000 };
    expect(perLenderCapacity(MERCHANT, highMin).supportableAdvance).toBe(25_000);
  });

  it('per-lender headroom equals the lender-floor computation on the known fixture', () => {
    const cap = perLenderCapacity(MERCHANT, LENDER);
    expect(cap.revenueHeadroom).toBeCloseTo(EXPECTED_REVENUE_HEADROOM, 10);
    expect(cap.balanceHeadroom).toBeCloseTo(EXPECTED_BALANCE_HEADROOM, 10);
    // CAPACITY_KNOWN.expected.per_lender_clears_floors === true: both floors cleared (headroom > 0).
    expect(cap.revenueHeadroom).toBeGreaterThan(0);
    expect(cap.balanceHeadroom).toBeGreaterThan(0);
  });

  it('a merchant at/below a floor has zero headroom on that axis (still a defined figure)', () => {
    const atFloor = { monthlyRevenue: 40_000, averageDailyBalance: 5_000 };
    const cap = perLenderCapacity(atFloor, LENDER);
    expect(cap.revenueHeadroom).toBe(0);
    expect(cap.balanceHeadroom).toBe(0);
  });

  it('is deterministic: identical inputs produce an identical result', () => {
    const a = perLenderCapacity(MERCHANT, LENDER);
    const b = perLenderCapacity(MERCHANT, LENDER);
    expect(a).toEqual(b);
  });

  it('carries its explanation inputs so every figure resolves to its inputs (REQ-7 traceability)', () => {
    const cap = perLenderCapacity(MERCHANT, LENDER);
    expect(cap.inputs).toMatchObject({
      monthlyRevenue: 60_000,
      averageDailyBalance: 12_000,
      advanceMultiple: 1.2,
      minMonthlyRevenue: 40_000,
      minAverageDailyBalance: 5_000,
      advanceSizeMin: 10_000,
      advanceSizeMax: 500_000,
    });
  });
});
