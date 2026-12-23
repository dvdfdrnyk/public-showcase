// Static LTV-tier ladder lookup. Pure domain-constant lookup (not math) —
// used by the setup-time tier-preview UI in ModelParamsCard to show what
// LTV the portfolio WILL get once the sim starts. Backend's
// `risk/credit.js::ltvFromMV` holds the same ladder; this frontend copy
// exists solely so the setup UI doesn't have to round-trip per positions
// edit. Single source of truth is the backend — keep these in sync when
// the ladder ever changes (Beta 6 line 3024).
//
// Once the sim is running, components read `cache.blendedLTV` instead;
// this helper covers only the pre-sim preview path.

/**
 * Tier-based portfolio LTV ceiling as a function of total portfolio MV.
 * Beta 6 line 3000-3024 (tier ladder lookup).
 *
 * @param {number} mv  total portfolio MV (positions + cash)
 * @returns {number}  LTV decimal (0.40 .. 0.75)
 */
export function ltvFromMV(mv) {
  if (mv <  100_000)    return 0.40;
  if (mv <  250_000)    return 0.45;
  if (mv <  500_000)    return 0.50;
  if (mv <  1_000_000)  return 0.55;
  if (mv <  2_000_000)  return 0.60;
  if (mv <  5_000_000)  return 0.65;
  if (mv < 10_000_000)  return 0.70;
  return 0.75;
}
