/**
 * scoring.config.ts — the SINGLE SOURCE OF TRUTH for the fit-score tunables (Plan 10-11,
 * D-14 user-approved revision). Every scoring knob lives here ONCE so the weights/normalization
 * can be changed in exactly one place. BOTH call sites read from this file:
 *
 *   - the matching engine (src/matching/fit-score.ts) — the live fit score, and
 *   - the lender-criteria questionnaire defaults (src/lenders/lender-criteria.service.ts) —
 *     the per-lender weights persisted on a v1 criteria save.
 *
 * A regression test (test/scoring-config.spec.ts) asserts the two call sites resolve to the
 * SAME DEFAULT_WEIGHTS object so the duplication this file removed can never silently return.
 *
 * D-14 (2026-06-12): the user APPROVED the formula contingent on (1) folding the broker<->lender
 * affinity in as a weighted factor and (2) a single source of truth for the weights; then it
 * LOCKS. Affinity is implemented as a positive-only additive BONUS (it never lowers a score) —
 * see AFFINITY_* below and 10-FIT-SCORE-FORMULA.md.
 */

/** The criterion keys the weighted-headroom average is computed over (the five soft axes). */
export type WeightedCriterion =
  | 'revenue'
  | 'timeInBusiness'
  | 'fico'
  | 'positions'
  | 'averageDailyBalance';

/**
 * The default per-lender fit weights (D-13). When a lender's criteria version omits a weight,
 * these apply. The matching engine AND the 10-10 criteria questionnaire both read this exact
 * object — edit it here to change BOTH at once. Each is an integer 0..100; they sum to 100 but
 * the score divides by Σ(weights) so only their RATIOS matter.
 *
 *   revenue 30 — the single strongest underwriting signal (highest weight)
 *   timeInBusiness 20 / positions 20 — the next tier (tenure + a clean stack)
 *   fico 15 / averageDailyBalance 15 — round out the score
 */
export const DEFAULT_WEIGHTS: Record<WeightedCriterion, number> = {
  revenue: 30,
  timeInBusiness: 20,
  fico: 15,
  positions: 20,
  averageDailyBalance: 15,
};

/** The broker<->lender relationship tiers (D-13), sourced from `Lender.affinity`. */
export type AffinityTier = 'none' | 'preferred' | 'strong';

/** The valid affinity tier values (for DTO validation + exhaustiveness). */
export const AFFINITY_TIERS: readonly AffinityTier[] = ['none', 'preferred', 'strong'] as const;

/**
 * Per-tier headroom fraction of the max bonus (D-14): none adds nothing, preferred adds half
 * the max, strong adds the full max. `bonusPoints = AFFINITY_MAX_BONUS_POINTS * this fraction`.
 */
export const AFFINITY_TIER_HEADROOM: Record<AffinityTier, number> = {
  none: 0,
  preferred: 0.5,
  strong: 1.0,
};

/**
 * The MAX points a `strong` relationship adds to a fit score (a `preferred` adds half = 5).
 * The bonus is ADDED to the 0..100 base then capped at 100 — it is positive-only, so a
 * relationship can only ever HELP a merchant rank higher, never lower a strong merchant's score
 * (the reason affinity is a bonus, not a co-averaged sixth term — averaging a 0.5 relationship
 * into a 72 could DROP it to 70; a +5 bonus lifts it to 77).
 */
export const AFFINITY_MAX_BONUS_POINTS = 10;

/**
 * The "2x the floor = full headroom" cap for the dollar/tenure floors (revenue, time in
 * business, average daily balance): a value at HEADROOM_FLOOR_MULTIPLE x the floor (or more)
 * is treated as full (1.0) headroom; beyond that adds nothing (diminishing returns, and it
 * keeps one very-large figure from dominating the score).
 */
export const HEADROOM_FLOOR_MULTIPLE = 2;

/** The top of the FICO band (300..850). FICO headroom = (fico - floor) / (FICO_MAX - floor). */
export const FICO_MAX = 850;

/* ────────────────────────────────────────────────────────────────────────────────────────────
 * §12 PER-LENDER CAPACITY TUNABLES — the API-TIER MIRROR of the worker-tier capacity_config.py
 * ────────────────────────────────────────────────────────────────────────────────────────────
 * These are the api-tier §12 tunables (Plan 10.5-06, D-07/D-10). The WORKER-TIER authoritative
 * §12 house advance band is `backend/app/scrub/capacity_config.py` (Plan 10.5-03); the constants
 * below are the api-tier MIRROR of that band PLUS the api home for the per-lender advance
 * multiple default (the per-lender capacity computation runs api-side, D-09). Keep the two band
 * copies (this file ↔ capacity_config.py) IN SYNC.
 *
 * Do NOT scatter the band/multiple across other api modules (matching.service.ts, fit-score.ts,
 * the DTO, etc.). One authoritative home per tier — single-source-per-tier discipline (V: D-10).
 * per-lender-capacity.ts READS these; it inlines no band/multiple literal.
 */

/**
 * The default per-lender advance multiple (§12, D-07) applied when a lender's criteria version
 * omits `advanceMultiple`. A multiple of the merchant's true monthly revenue used to size the
 * lender's supportable advance (then clamped into [advanceSizeMin, advanceSizeMax]). 1.0 = a
 * one-month-revenue advance — a conservative mid-band default sitting inside the house band
 * (HOUSE_ADVANCE_BAND_LOW..HIGH) below. PROVISIONAL (RESEARCH A4); re-tuned once outcome data
 * exists. A figure traces to this single named tunable.
 */
export const DEFAULT_ADVANCE_MULTIPLE = 1.0;

/**
 * HOUSE_ADVANCE_BAND_LOW / _HIGH — the API-TIER COPY of the worker-tier §12 house advance band
 * (the generic supportable-advance band as a multiple of true monthly revenue). These MIRROR
 * `scrub/capacity_config.py` HOUSE_ADVANCE_BAND_LOW=0.8 / HOUSE_ADVANCE_BAND_HIGH=1.5 — keep the
 * two copies in sync. PROVISIONAL house defaults (RESEARCH A4); a per-lender advanceMultiple
 * overrides them per deal for the per-lender computation.
 *
 *   HOUSE_ADVANCE_BAND_LOW  = 0.8x revenue — the conservative low end (PROVISIONAL).
 *   HOUSE_ADVANCE_BAND_HIGH = 1.5x revenue — the aggressive high end (PROVISIONAL).
 */
export const HOUSE_ADVANCE_BAND_LOW = 0.8;
export const HOUSE_ADVANCE_BAND_HIGH = 1.5;
