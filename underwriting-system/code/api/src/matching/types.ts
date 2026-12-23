/**
 * Matching-engine shared types (Plan 10-11, req 10). The matching engine is pure
 * NestJS/TS business logic over an ALREADY-COMPUTED scrub snapshot + the structured
 * lender criteria (the LenderCriteriaDto fields from 10-10) — it never parses, never
 * touches the worker. These types are the seam between the Python-computed scrub data
 * (persisted as ScrubMetric rows) and the deterministic knockout-then-fit-score logic.
 *
 * D-13/D-14: a deterministic, explainable 0-100 weighted-headroom fit score over a
 * per-lender weight map (sane defaults). The formula is documented in
 * 10-FIT-SCORE-FORMULA.md and USER-REVIEWED before lock (D-14).
 */

/**
 * The structured lender criteria the matching engine reads off the active
 * LenderCriteriaVersion.criteria Json (10-10 LenderCriteriaDto, one-for-one). This is
 * the 10-11 contract called out in lender-criteria.dto.ts — do NOT rename a field here
 * without updating that DTO.
 */
export interface LenderCriteria {
  /** Minimum true monthly revenue the merchant must clear (USD). */
  minMonthlyRevenue: number;
  /** Minimum time in business, in months. */
  minTimeInBusinessMonths: number;
  /** FICO floor; 0 = no FICO requirement. */
  ficoFloor: number;
  /** NAICS codes (2-6 digit, prefix-matchable) the lender will NOT fund. */
  restrictedIndustries: string[];
  /** US state/territory codes the lender will NOT fund. */
  restrictedStates: string[];
  /** Maximum number of EXISTING MCA positions the lender tolerates. */
  maxExistingPositions: number;
  /** Which advance position the lender will take (1st | 2nd | 3rd). */
  positionAppetite: 1 | 2 | 3;
  /** Maximum negative days across the statement window the lender tolerates. */
  maxNegativeDays: number;
  /** Maximum NSF count the lender tolerates. */
  nsfTolerance: number;
  /** Minimum advance the lender will write (USD) — low end of its range. */
  advanceSizeMin: number;
  /** Maximum advance the lender will write (USD) — high end of its range. */
  advanceSizeMax: number;
  /** Minimum average daily balance the merchant must hold (USD). */
  minAverageDailyBalance: number;
  /**
   * Per-lender advance multiple (§12, D-07): the lender's supportable-advance sizing as a
   * multiple of the merchant's true monthly revenue. Extends the 10-10 structured questionnaire.
   * The api-tier DEFAULT_ADVANCE_MULTIPLE (scoring.config.ts, the mirror of the worker-tier
   * scrub/capacity_config.py house band) applies when a criteria version omits it. The resulting
   * supportable advance is clamped into [advanceSizeMin, advanceSizeMax].
   */
  advanceMultiple: number;
  /**
   * Stipulations the lender requires before funding (its "required package contents"). NOT a
   * matching field — the engine ignores it; it rides on the criteria version so each lender's
   * closing checklist is per-lender. Surfaced per selected lender on Submissions + collected on
   * Closing (denormalized onto each OfferView via tracking.service).
   */
  requiredPackageContents?: string[];
}

/**
 * The §12 per-lender capacity + headroom result (D-07/D-09, REQ-7 "per-lender headroom in the
 * matching results"). Computed api-side by per-lender-capacity.ts against the lender's advance
 * multiple + revenue/balance floors. It is a PURE, deterministic figure carrying its `inputs` so
 * every value resolves to what produced it (REQ-7 traceability, T-105-14).
 *
 * This type lives in types.ts (NOT matching.service.ts) so plan 07 can add the
 * `perLenderCapacity: PerLenderCapacity | null` FIELD to MatchResultView — surfacing the figure
 * on the per-deal-per-lender result row — without plan 06 having to touch matching.service.ts.
 * Plan 06 delivers the TYPE + the computation; plan 07 wires it onto the result.
 */
export interface PerLenderCapacity {
  /** The lender's supportable advance: revenue x advanceMultiple, clamped to its advance range (USD). */
  supportableAdvance: number;
  /** Normalized headroom over the lender's minMonthlyRevenue floor, [0,1] (the lender-floor computation). */
  revenueHeadroom: number;
  /** Normalized headroom over the lender's minAverageDailyBalance floor, [0,1] (the lender-floor computation). */
  balanceHeadroom: number;
  /** The explanation inputs (revenue, multiple, the floors, the advance range) — every figure resolves to its inputs. */
  inputs: Record<string, unknown>;
}

/**
 * The per-lender fit weights (D-13) read off LenderCriteriaVersion.weights. Each is an
 * integer 0..100 (the CriteriaWeightsDto shape from 10-10). Sane defaults are applied by
 * the fit-score formula when a weight is absent so a v1 save never has to specify them.
 */
export interface FitWeights {
  revenue?: number;
  timeInBusiness?: number;
  fico?: number;
  positions?: number;
  averageDailyBalance?: number;
}

/**
 * A detected existing MCA position (D-15). Counted toward maxExistingPositions by the
 * DETECTED position, never by dollar amount. A `dismissed` position (the broker waved it
 * off, D-16) does not count; `detected` and `confirmed` do.
 */
export interface DetectedPositionInput {
  funderGuess: string;
  cadence: 'daily' | 'weekly';
  status?: 'detected' | 'confirmed' | 'dismissed';
}

/**
 * The merchant scrub snapshot the matching engine scores. These are the headline
 * underwriting figures the Python worker computes (10-05/10-08 ScrubMetric rows:
 * true_revenue, average_daily_balance, negative_days, nsf_count) plus the intake-derived
 * business attributes (naics, state, timeInBusinessMonths from the Deal row, the provided
 * FICO, and the requested advance size). A clean abstracted shape so the matching engine
 * stays a pure, deterministic function independent of the persistence detail.
 */
export interface ScrubSnapshot {
  /** True monthly revenue (the 3-month average), USD. */
  monthlyRevenue: number;
  /** Time in business, months (from the Deal intake). */
  timeInBusinessMonths: number;
  /** Provided/self-reported FICO. 0 = none provided. */
  fico: number;
  /** Merchant NAICS code (from the Deal intake). */
  naics: string | null;
  /** Merchant US state/territory code (from the Deal intake). */
  state: string | null;
  /** Average daily balance over the window, USD. */
  averageDailyBalance: number;
  /** Negative-balance days across the window. */
  negativeDays: number;
  /** NSF / returned-item / overdraft event count across the window. */
  nsfCount: number;
  /** The advance size the merchant is requesting, USD (optional). */
  requestedAdvance?: number;
}

/** A single Stage-1 knockout: the failing criterion key + a plain-English reason string. */
export interface KnockoutReason {
  /** The criterion field that failed (a stable key, for filtering/highlighting). */
  criterion: string;
  /** A plain-English disqualification string (req 10 — a STRING, never a code). */
  reason: string;
}

/**
 * One EVALUATED criterion on a match result (lender-qualification-demo legibility). Carries the
 * merchant's ACTUAL value beside the lender's REQUIRED threshold and whether it PASSED, as
 * pre-formatted display strings so "qualifies for A/B, not C" is legible per-axis on Review & send
 * (e.g. required "$10,000 min" / actual "$16,200"; required "700 min" / actual "690"; required
 * "NY, NJ excluded" / actual "NY"). Built by evaluateKnockouts for EVERY evaluated axis — pass true
 * AND pass false — so a disqualified row can show which axes failed and which cleared. Mapped 1:1
 * to the FE CriterionDetail (matches-view.ts -> frontend/src/seed/seedData.ts).
 */
export interface CriterionDetail {
  /** The readable criterion label (e.g. "Min monthly revenue", "FICO floor", "Restricted state"). */
  criterion: string;
  /** The lender's requirement, pre-formatted for display (e.g. "$10,000 min", "700 min", "3 max"). */
  required: string;
  /** The merchant's actual value, pre-formatted for display (e.g. "$16,200", "690", "NY"). */
  actual: string;
  /** Whether the merchant's actual value clears this criterion. */
  pass: boolean;
}

/**
 * The Stage-1 result: passed (survives to Stage 2) when no hard criterion failed. `reasons` carries
 * ONLY the failing criteria (the plain-English knockout strings); `details` carries the full
 * per-axis actual-vs-required breakdown for EVERY evaluated criterion (both passing and failing) so
 * the matching results can explain WHY a lender qualified or was disqualified, per axis.
 */
export interface KnockoutResult {
  passed: boolean;
  reasons: KnockoutReason[];
  details: CriterionDetail[];
}

/** A single criterion's contribution to the fit score (the explainability layer, req 13). */
export interface FitContribution {
  /** The criterion key (revenue | timeInBusiness | fico | positions | averageDailyBalance). */
  criterion: string;
  /** The normalized headroom in [0,1] — how far the merchant clears the threshold. */
  headroom: number;
  /** The effective weight applied (0..100). */
  weight: number;
  /** headroom * weight — this criterion's weighted share before normalization. */
  contribution: number;
}

/**
 * The affinity row in the contributions breakdown (D-14). It is VISIBLY DISTINCT from the
 * five averaged axes — it is NOT a weighted-headroom term but a positive-only additive BONUS
 * applied AFTER the average, so it is explainable (req 13) as its own row: the relationship
 * tier and the points it added to the base score.
 */
export interface AffinityContribution {
  /** Always the literal 'affinity' so a consumer can pick it out of the contributions list. */
  criterion: 'affinity';
  /** The broker<->lender relationship tier the bonus was sourced from (Lender.affinity). */
  tier: 'none' | 'preferred' | 'strong';
  /** The points this relationship ADDED to the base score (none -> 0). */
  bonusPoints: number;
}

/**
 * The Stage-2 result: an integer 0-100 score + the per-criterion contributions. The
 * `contributions` array carries the FIVE averaged-axis rows (FitContribution) PLUS a single
 * trailing affinity row (AffinityContribution) so the relationship bonus is explainable and
 * visibly separate from the averaged axes (D-14).
 */
export interface FitScoreResult {
  score: number;
  contributions: Array<FitContribution | AffinityContribution>;
}
