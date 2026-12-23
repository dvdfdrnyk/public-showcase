/**
 * CENTRAL PRICING SOURCE-OF-TRUTH (Req 11, D-14).
 *
 * Every cost is a single one-line-editable numeric constant below. To change a price, edit the
 * value here in ONE line (the "$2 -> $1 in one line" ergonomics the user asked for) and update
 * the matching row in COSTS.md (which indexes each constant by `pricing.config.ts:<line>`).
 *
 * ⚠️ All values are ILLUSTRATIVE PLACEHOLDERS. Pricing, tier contents and what to charge were left
 * to be set at launch (D-14), which didn't happen. The MeteringService computes a SIMULATED cost
 * from these constants for the shadow meter — NO real billing/charge occurs anywhere.
 *
 * Same SoT philosophy as FIELD_TIERS (D-02): one map, one edit, downstream reads it.
 */
export const PRICING = {
  /** Flat cost attributed to every API request, any endpoint. */
  perRequestUsd: 0.001,
  /** Compute cost attributed to a full underwrite (engine run). */
  perUnderwriteComputeUsd: 0.02,
  /** Cost per outbound market-data provider call made while servicing a request. */
  marketDataPerCallUsd: 0.005,
  /** Would-be monthly subscription by account subscription tier (D-14 "would-be subscription"). */
  subscriptionMonthlyUsd: {
    base: 0,
    standard: 99,
    full: 499,
  },
  /** Would-be per-request overage charge once a tier's included quota is exceeded. */
  overagePerRequestUsd: {
    base: 0.05,
    standard: 0.03,
    full: 0.01,
  },
  /** Per-tier output premium — the surcharge for richer (higher-tier) report output. */
  outputTierPremiumUsd: {
    base: 0,
    standard: 0.01,
    full: 0.05,
  },
} as const;

/** The pricing dimensions the meter accrues per request (for the cost breakdown). */
export type PricingDimension =
  | 'perRequest'
  | 'perUnderwriteCompute'
  | 'marketData'
  | 'overage'
  | 'outputTierPremium';
