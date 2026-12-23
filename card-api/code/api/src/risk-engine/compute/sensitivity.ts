// Credit-limit sensitivity table — seven equity-MV scenarios (±30% in 10%
// steps) with per-row tier / haircut / collateral / credit-limit derivation.
//
// Ports 4. Code/risk-engine/frontend/src/lib/analytics/sensitivity.js
// (Beta-6 line 8939, `renderSensTable` → `computeSensTableRows`).
//
// Originally out-of-scope, NOW PORTED (08-11 monitor parity):
//   - computeSBLOCUtil — SBLOC call-threshold + gauge math for the dev/ops
//     monitor's SBLOC card (POST /api/analytics/sbloc-util). Ported from
//     Express analytics/sensitivity.js so the repointed monitor stops 404ing.
//   - computeVarTermScaling — √h horizon scaling for the cached `varValues`
//     bundle (POST /api/analytics/var-term-scaling). Ported for the same
//     monitor-parity reason. (No cardholder caller; devops-only surface.)
//
// What remains is pure stress math: for each multiplier, recompute the credit
// pipeline against a hypothetical equity-MV, holding cash + haircut + the
// per-position blendedLTV constant. Not load-bearing for the LendAPI seam
// (`creditLimitRecommendation` is a single number) — useful for audit trail,
// admin "what-if" tooling, and potential cardholder-facing limit-at-stress
// disclosure if regulators or product require it.
//
// Cross-check: ltvFromMV / mvCeiling / utilMultiplier are imported from
// ./credit so the tier ladders stay single-source.

import { ltvFromMV, mvCeiling, utilMultiplier } from '@23-street/risk-core/compute/credit';

const SENS_MULTIPLIERS = [0.7, 0.8, 0.9, 1.0, 1.1, 1.2, 1.3] as const;
const SENS_LABELS = ['−30%', '−20%', '−10%', 'Current', '+10%', '+20%', '+30%'] as const;

export interface SensTableRow {
  label: string;
  /** True for the multiplier=1.00 row so callers can highlight the baseline. */
  isCurrent: boolean;
  /** True when this row's unadjLTV differs from the prior row's — marks a tier boundary. */
  isTierChange: boolean;
  /** unadjLTV from the prior row, or null for the first row. */
  prevLTV: number | null;
  /** Hypothetical equity MV under this multiplier. */
  scenEqMV: number | null;
  /** 10-day VaR haircut applied to scenEqMV. */
  varHcut: number | null;
  /** Effective collateral after haircut, plus cash. */
  effColl: number | null;
  /** Tier-only LTV (ltvFromMV applied to the scenario total MV). */
  unadjLTV: number | null;
  /** blendedLTV capped by mvCeiling, then scaled by utilMultiplier(prevDayUtil). */
  adjLTV: number | null;
  /** Final scenario credit limit = effColl × adjLTV. */
  credLim: number | null;
}

export interface SensTableArgs {
  /** Current equity MV; null/undefined emits placeholder rows. */
  equityMV: number | null;
  /** Cash held alongside equity; constant across scenarios. */
  cash: number;
  /** 10-day haircut (decimal); null/undefined emits placeholder rows. */
  haircut10d: number | null;
  /**
   * Per-position blended LTV computed by computeBlendedCredit; held constant
   * across scenarios. When null, scenarios fall back to the mvCeiling tier.
   */
  blendedLTV: number | null;
  /** Previous-day utilisation 0..1; defaults to 0 (no draw). */
  prevDayUtil?: number;
}

/**
 * Compute the seven scenario rows for the Credit Sensitivity Table.
 *
 * Each row mirrors `computeBlendedCredit` semantics at a hypothetical
 * equity-MV:
 *
 *   scenEqMV   = equityMV × mult
 *   scenTotalMV = scenEqMV + cash
 *   unadjLTV   = ltvFromMV(scenTotalMV)              // tier-only fallback
 *   effLTV     = min(blendedLTV, mvCeiling(scenTotalMV))
 *   adjLTV     = effLTV × utilMultiplier(prevDayUtil)
 *   effColl    = scenEqMV × (1 − haircut10d) + cash
 *   credLim    = effColl × adjLTV
 *
 * When equityMV or haircut10d is missing, returns seven label-only rows so
 * callers can still render the column header.
 *
 * Beta-6 source: line 8939.
 */
export function computeSensTableRows({
  equityMV,
  cash,
  haircut10d,
  blendedLTV,
  prevDayUtil,
}: SensTableArgs): SensTableRow[] {
  if (equityMV == null || haircut10d == null) {
    return SENS_MULTIPLIERS.map((mult, i) => ({
      label: SENS_LABELS[i],
      isCurrent: mult === 1.0,
      isTierChange: false,
      prevLTV: null,
      scenEqMV: null,
      varHcut: null,
      effColl: null,
      unadjLTV: null,
      adjLTV: null,
      credLim: null,
    }));
  }

  const rows: SensTableRow[] = [];
  let prevLTV: number | null = null;

  for (let i = 0; i < SENS_MULTIPLIERS.length; i++) {
    const mult = SENS_MULTIPLIERS[i];
    const scenEqMV = equityMV * mult;
    const scenTotalMV = scenEqMV + cash;

    const unadjLTV = ltvFromMV(scenTotalMV);

    const ceiling = mvCeiling(scenTotalMV);
    const effLTV = blendedLTV != null ? Math.min(blendedLTV, ceiling) : ceiling;
    const adjLTV = effLTV * utilMultiplier(prevDayUtil ?? 0);

    const varHcut = scenEqMV * haircut10d;
    const effColl = scenEqMV * (1 - haircut10d) + cash;
    const credLim = effColl * adjLTV;

    const isCurrent = mult === 1.0;
    const isTierChange = prevLTV !== null && unadjLTV !== prevLTV;

    rows.push({
      label: SENS_LABELS[i],
      isCurrent,
      isTierChange,
      prevLTV,
      scenEqMV,
      varHcut,
      effColl,
      unadjLTV,
      adjLTV,
      credLim,
    });
    prevLTV = unadjLTV;
  }
  return rows;
}

// ── SBLOC UTILIZATION (Beta-6 line 9014) ─────────────────────────────────
//
// The array-shaped MV→LTV tier ladder. This is the same bracket schedule
// encoded as the `ltvFromMV` ladder in ./credit, but computeSBLOCUtil needs
// the INVERTED lookup (given a constrained outstanding balance, solve for the
// MV at which the next tier's LTV cap engages), so the array form is required.
const LTV_TIERS: Array<{ lo: number; hi: number; ltv: number }> = [
  { lo: 0, hi: 100_000, ltv: 0.4 },
  { lo: 100_000, hi: 250_000, ltv: 0.45 },
  { lo: 250_000, hi: 500_000, ltv: 0.5 },
  { lo: 500_000, hi: 1_000_000, ltv: 0.55 },
  { lo: 1_000_000, hi: 2_000_000, ltv: 0.6 },
  { lo: 2_000_000, hi: 5_000_000, ltv: 0.65 },
  { lo: 5_000_000, hi: 10_000_000, ltv: 0.7 },
  { lo: 10_000_000, hi: Infinity, ltv: 0.75 },
];

export interface SblocUtilArgs {
  outstanding: number;
  ratePct?: number | null;
  portfolioMV: number | null;
  haircut10d: number | null;
  cash: number;
  smoothedCredit: number | null;
}

export interface SblocUtilResult {
  monthlyInt: number;
  annualInt: number;
  breakeven: number | null;
  callMV: number | null;
  exceedsMaxCredit: boolean;
  distUsd: number | null;
  distPct: number | null;
  gaugeFillPct: number | null;
  gaugeColor: string | null;
  sblocUtil: number | null;
}

/**
 * Pure SBLOC utilization compute. Beta-6 line 9014.
 *
 *   monthly interest = outstanding · rate / 12
 *   annual interest  = outstanding · rate
 *   breakeven        = annualInt / portfolioMV (or null)
 *   call threshold   = highest tier-consistent solution to
 *                      MV* = cash + (outstanding/ltv_k − cash) / (1 − vp)
 *   distance to call = curMV − callMV
 *   sblocUtil        = outstanding / smoothedCredit
 */
export function computeSBLOCUtil({
  outstanding,
  ratePct,
  portfolioMV,
  haircut10d,
  cash,
  smoothedCredit,
}: SblocUtilArgs): SblocUtilResult {
  const out = Math.max(0, outstanding || 0);
  const rate = Math.max(0, ratePct || 12) / 100;

  const monthlyInt = (out * rate) / 12;
  const annualInt = out * rate;
  const breakeven = portfolioMV != null && portfolioMV > 0 ? annualInt / portfolioMV : null;

  const sblocUtil = smoothedCredit != null && smoothedCredit > 0 ? out / smoothedCredit : null;

  // Empty-input or no-VaR cases — return early with cleared call fields.
  if (out <= 0 || haircut10d == null) {
    return {
      monthlyInt, annualInt, breakeven,
      callMV: null, exceedsMaxCredit: false,
      distUsd: null, distPct: null,
      gaugeFillPct: null, gaugeColor: null,
      sblocUtil,
    };
  }

  const oneMvp = 1 - haircut10d;
  if (Math.abs(oneMvp) < 1e-6) {
    // extreme VaR edge case
    return {
      monthlyInt, annualInt, breakeven,
      callMV: null, exceedsMaxCredit: false,
      distUsd: null, distPct: null,
      gaugeFillPct: null, gaugeColor: null,
      sblocUtil,
    };
  }

  // Solve MV* = cash + (out/ltv_k − cash) / (1 − vp), accept highest tier-consistent.
  let callMV: number | null = null;
  for (const tier of LTV_TIERS) {
    const candidate = cash + (out / tier.ltv - cash) / oneMvp;
    if (candidate >= 0 && candidate >= tier.lo && candidate < tier.hi) {
      if (callMV === null || candidate > callMV) callMV = candidate;
    }
  }

  if (callMV === null) {
    // No valid tier — outstanding loan exceeds the maximum possible credit.
    return {
      monthlyInt, annualInt, breakeven,
      callMV: null, exceedsMaxCredit: true,
      distUsd: null, distPct: null,
      gaugeFillPct: null, gaugeColor: null,
      sblocUtil,
    };
  }

  const curMV = portfolioMV || 0;
  const distUsd = curMV - callMV;
  const distPct = curMV > 0 ? distUsd / curMV : null;

  let gaugeFillPct: number | null = null;
  let gaugeColor: string | null = null;
  if (curMV > 0 && callMV > 0) {
    gaugeFillPct = Math.max(0, Math.min(100, (distUsd / curMV) * 100));
    gaugeColor = gaugeFillPct < 10 ? '#ef4444' : gaugeFillPct < 25 ? '#f59e0b' : '#4ade80';
  }

  return {
    monthlyInt, annualInt, breakeven,
    callMV, exceedsMaxCredit: false,
    distUsd, distPct,
    gaugeFillPct, gaugeColor,
    sblocUtil,
  };
}

// ── VAR TERM-STRUCTURE SCALING (Beta-6 line 8917) ────────────────────────

interface VarMethod {
  v95: number | null;
  v99: number | null;
  v995: number | null;
  v99p: number | null;
  es99: number | null;
}
type VarValues = { p?: VarMethod | null; mc?: VarMethod | null; hs?: VarMethod | null } | null;

/**
 * Scale cached VaR values to horizon `h` (1/5/10 days) via the √h rule.
 * `varValues` is `cache.varValues = { p, mc, hs }`, each `{ v95, v99, v995,
 * v99p, es99 }`. Returns the same shape × √h, or null when varValues is null.
 */
export function computeVarTermScaling(varValues: VarValues, horizon: number) {
  if (!varValues) return null;
  const sqrtT = Math.sqrt(horizon || 1);
  const scaleMethod = (m: VarMethod | null | undefined) =>
    m && {
      v95: m.v95 != null ? m.v95 * sqrtT : null,
      v99: m.v99 != null ? m.v99 * sqrtT : null,
      v995: m.v995 != null ? m.v995 * sqrtT : null,
      v99p: m.v99p != null ? m.v99p * sqrtT : null,
      es99: m.es99 != null ? m.es99 * sqrtT : null,
    };
  return {
    p: scaleMethod(varValues.p),
    mc: scaleMethod(varValues.mc),
    hs: scaleMethod(varValues.hs),
  };
}
