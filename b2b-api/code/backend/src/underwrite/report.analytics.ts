// report.analytics.ts — the captured-at-underwrite analytics blob (DEP-1).
//
// Phase-9 B2B report expansion, Bucket A (09-REPORT-EXPANSION-ANALYSIS.md §7).
// runRiskCompute (packages/risk-core/compute/run.ts) already computes VaR + ES +
// concentration on EVERY eligible underwrite — and underwrite.service.ts then
// DISCARDED everything except credit.creditLim / credit.adjustedLTV. This module
// is the projection that CAPTURES those discarded values into a single persisted
// `analytics` JSON column (one column to absorb the whole expansion — D-1 of the
// analysis doc, open-decision 8.1 resolved to the blob shape).
//
// Reads are served from the persisted row (reports are computed-once → persisted →
// tier-filtered on read; the raw portfolio is NEVER stored, Req 8 / D-09), so the
// shape stored here is the shape surfaced. Field names are snake_case to match the
// existing report contract (credit_limit, apr_tier, …).
//
// The three report fields derived from this blob (portfolio_value, var,
// concentration) are wired into FIELD_TIERS + BOTH toFullReport mappers. See
// report.types.ts / field-tiers.ts.

import type { RiskComputeResult } from '@23-street/risk-core';

/**
 * VaR / CVaR across the three engine methods (P1). Each method carries the
 * confidence grid (90/95/99/99.5/99.9% as 1-day dollar losses) + ES99 (expected
 * shortfall / CVaR at 99%). Parametric additionally exposes the daily 99% VaR as a
 * fraction of MV (`v99_pct`) and the annualised portfolio vol (`port_vol_ann`).
 * Historical-simulation is null when no positions carry a return series (the
 * engine returns null for an empty equity universe).
 */
export interface VarBand {
  v90: number;
  v95: number;
  v99: number;
  v995: number;
  v999: number;
  /** Expected shortfall at 99% (CVaR). */
  es99: number;
}

export interface ParametricVarBand extends VarBand {
  /** Daily 99% VaR as a fraction of market value. */
  v99_pct: number;
  /** Annualised portfolio volatility (decimal). */
  port_vol_ann: number;
}

export interface ReportVar {
  parametric: ParametricVarBand;
  monte_carlo: VarBand;
  /** Null when the engine had no equity universe to historically simulate. */
  historical: VarBand | null;
}

/**
 * Concentration risk (P2): HHI, Effective N (the diversification proxy — a named
 * "diversification factor" does not exist in the engine; open-decision 8.2 keeps
 * Effective N as the proxy), largest single weight + its ticker, and the largest
 * component-VaR contributor. The full per-position componentVaR map is intentionally
 * NOT surfaced (it is keyed by internal `mode-a-${i}` ids — not caller-meaningful);
 * only the max contributor (ticker + value + % of portfolio VaR) is exposed.
 */
export interface ReportConcentration {
  hhi: number;
  effective_n: number;
  max_weight: number;
  max_ticker: string;
  max_component_var: {
    ticker: string;
    value: number;
    /** The max component's share of total parametric 99% VaR, as a percent. */
    pct_of_var: number | null;
  } | null;
}

/**
 * The persisted analytics blob (Report.analytics Json?). Captured at underwrite
 * time from the otherwise-discarded RiskComputeResult; null on the denial /
 * ineligible path (no compute ran). The report fields are projected off this.
 */
export interface ReportAnalytics {
  /** F1 — first-class portfolio (submitted total) value. */
  portfolio_value: number;
  /** P1 — VaR / CVaR across parametric / Monte-Carlo / historical-sim. */
  var: ReportVar;
  /** P2 — concentration risk. */
  concentration: ReportConcentration | null;
}

/**
 * Project the otherwise-discarded RiskComputeResult (+ the submitted portfolio
 * value) into the persisted analytics blob. Pure; no side effects. Called once,
 * at underwrite time, on the eligible/computed path.
 */
export function buildReportAnalytics(
  compute: RiskComputeResult,
  portfolioValue: number,
): ReportAnalytics {
  const { parametric, mc, hist, concentration } = compute;

  return {
    portfolio_value: portfolioValue,
    var: {
      parametric: {
        v90: parametric.v90,
        v95: parametric.v95,
        v99: parametric.v99,
        v995: parametric.v995,
        v999: parametric.v999,
        es99: parametric.es99,
        v99_pct: parametric.v99p,
        port_vol_ann: parametric.portVolAnn,
      },
      monte_carlo: {
        v90: mc.v90,
        v95: mc.v95,
        v99: mc.v99,
        v995: mc.v995,
        v999: mc.v999,
        es99: mc.es99,
      },
      historical: hist
        ? {
            v90: hist.v90,
            v95: hist.v95,
            v99: hist.v99,
            v995: hist.v995,
            v999: hist.v999,
            es99: hist.es99,
          }
        : null,
    },
    concentration: concentration
      ? {
          hhi: concentration.hhi,
          effective_n: concentration.effectiveN,
          max_weight: concentration.maxWeight,
          max_ticker: concentration.maxTicker,
          max_component_var: concentration.maxComponentVaR
            ? {
                ticker: concentration.maxComponentVaR.ticker,
                value: concentration.maxComponentVaR.value,
                pct_of_var: concentration.maxComponentVaR.pctOfVaR,
              }
            : null,
        }
      : null,
  };
}
