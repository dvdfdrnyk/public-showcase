// Credit-limit derivation math.
// Ports 4. Code/risk-engine/frontend/src/lib/risk/credit.js (Beta-6 lines
// 3011-3075 + 3056). Drops:
//   - arcPath(...) — frontend SVG hero arc, not relevant in NestJS.
//   - updateCredit(equityMV) — store-coupled orchestrator with EWMA
//     smoothing + per-day deterioration warnings. 23-street runs single-shot
//     per assess() request, so EWMA carry-forward and intra-day baselines
//     have no analog. Re-introduce only when refresh cadence (Tier 3) makes
//     time-series state meaningful again.
//
// What remains here is pure underwriting math: LTV ladders, vol/concentration
// adjustments, and the blended-LTV pipeline that produces the credit limit.

// ── HEADLINE LTV TIERS (BETA-6 line 3012) ───────────────────────────────
//
// Used by the Setup tab tier display before sim starts. Once the per-position
// pipeline is active (computeBlendedCredit), this is just a sanity-check
// fallback for the 23-street flow.
export function ltvFromMV(mv: number): number {
  if (mv < 100_000) return 0.4;
  if (mv < 250_000) return 0.45;
  if (mv < 500_000) return 0.5;
  if (mv < 1_000_000) return 0.55;
  if (mv < 2_000_000) return 0.6;
  if (mv < 5_000_000) return 0.65;
  if (mv < 10_000_000) return 0.7;
  return 0.75;
}

// ── 12d.2 PER-POSITION LTV HELPERS ──────────────────────────────────────

/** Tier-based ceiling on the total blended LTV. Beta-6 line 3024. */
export function mvCeiling(mv: number): number {
  if (mv < 100_000) return 0.3;
  if (mv < 250_000) return 0.35;
  if (mv < 500_000) return 0.4;
  if (mv < 1_000_000) return 0.45;
  if (mv < 2_000_000) return 0.5;
  if (mv < 5_000_000) return 0.55;
  if (mv < 10_000_000) return 0.6;
  return 0.65;
}

/** Per-position LTV cap by annualised vol. Beta-6 line 3034. */
export function posVolTier(vol: number): number {
  if (vol < 0.15) return 0.6;
  if (vol < 0.25) return 0.5;
  if (vol < 0.35) return 0.45;
  if (vol < 0.5) return 0.4;
  return 0.3;
}

/** Concentration penalty subtracted from the vol tier. Beta-6 line 3041. */
export function posConcPenalty(weight: number): number {
  if (weight > 0.3) return 0.15;
  if (weight > 0.25) return 0.1;
  if (weight > 0.2) return 0.05;
  return 0;
}

/** Utilisation multiplier on the effective LTV. Beta-6 line 3047. */
export function utilMultiplier(util: number): number {
  if (util < 0.5) return 1.0;
  if (util < 0.6) return 0.95;
  if (util < 0.7) return 0.9;
  if (util < 0.8) return 0.85;
  if (util < 0.9) return 0.8;
  if (util < 0.95) return 0.75;
  return 0.7;
}

// ── BLENDED CREDIT COMPUTATION ──────────────────────────────────────────

export interface BlendedCreditPosition {
  shares: number;
  entryPrice: number;
  vol: number;
  blendedVol?: number;
}

export interface BlendedCreditArgs {
  equityMV: number;
  cash: number;
  haircut: number;
  positions: BlendedCreditPosition[];
  prices?: number[]; // per-position current prices; defaults to entryPrice
  prevDayUtil?: number; // 0..1; undefined treated as 0
}

export interface BlendedCreditResult {
  effColl: number;
  creditLim: number;
  blendedLTV: number;
  effectiveLTV: number;
  adjustedLTV: number;
}

/**
 * Compute the credit limit using the per-position blended LTV pipeline:
 *   1. Per position: max(0, posVolTier(vol) - posConcPenalty(weight))
 *      weighted by the position's MV share → blendedLTV.
 *   2. Capped by mvCeiling(totalMV)               → effectiveLTV.
 *   3. Multiplied by utilMultiplier(prevDayUtil)  → adjustedLTV.
 *   4. Effective collateral = equityMV·(1 - haircut) + cash.
 *   5. creditLim = effColl · adjustedLTV.
 *
 * Beta-6 _computeBlendedCredit (line 3056).
 */
export function computeBlendedCredit({
  equityMV,
  cash,
  haircut,
  positions,
  prices,
  prevDayUtil,
}: BlendedCreditArgs): BlendedCreditResult {
  const effColl = equityMV * (1 - haircut) + cash;
  const totalMV = equityMV + cash;

  let blendedLTV = 0;
  if (equityMV > 0 && positions.length > 0) {
    let weightedSum = 0;
    for (let i = 0; i < positions.length; i++) {
      const pos = positions[i];
      const posMV = (prices?.[i] ?? pos.entryPrice) * pos.shares;
      const weight = posMV / equityMV;
      const vol = pos.blendedVol ?? pos.vol;
      weightedSum += Math.max(0, posVolTier(vol) - posConcPenalty(weight)) * posMV;
    }
    blendedLTV = weightedSum / equityMV;
  }

  const effectiveLTV = Math.min(blendedLTV, mvCeiling(totalMV));
  const adjustedLTV = effectiveLTV * utilMultiplier(prevDayUtil ?? 0);

  return {
    effColl,
    creditLim: effColl * adjustedLTV,
    blendedLTV,
    effectiveLTV,
    adjustedLTV,
  };
}
