// report.analytics.spec.ts — the Phase-9 (Bucket A) capture projection.
// Proves buildReportAnalytics maps the otherwise-discarded RiskComputeResult
// (VaR/CVaR grid + ES99 + concentration) into the persisted analytics blob with
// the report's snake_case naming, and tolerates the empty-portfolio (null hist /
// null concentration) shape.

import { buildReportAnalytics } from './report.analytics';
import type { RiskComputeResult } from '@23-street/risk-core';

function fullCompute(): RiskComputeResult {
  return {
    parametric: {
      v90: 100,
      v95: 130,
      v99: 180,
      v995: 200,
      v999: 250,
      v99p: 0.0054,
      es99: 220,
      es99pct: 0.0066,
      portVolAnn: 0.18,
    },
    mc: { v90: 98, v95: 128, v99: 178, v995: 198, v999: 248, es99: 218 },
    hist: { v90: 95, v95: 125, v99: 175, v995: 195, v999: 245, es99: 215 },
    concentration: {
      weights: [0.55, 0.45],
      equityMV: 22000,
      hhi: 0.505,
      effectiveN: 1.98,
      maxWeight: 0.55,
      maxTicker: 'MSFT',
      componentVaR: { 'mode-a-0': 90, 'mode-a-1': 88 },
      maxComponentVaR: { ticker: 'MSFT', value: 90, pctOfVaR: 50 },
    },
    credit: { creditLim: 10000, adjustedLTV: 0.42 } as RiskComputeResult['credit'],
    haircut10d: 0.1,
    meta: { equityMV: 22000, weights: [0.55, 0.45], sigmas: [0.2, 0.18], fallbackRho: 0.45, correlationCoverage: 0 },
  };
}

describe('buildReportAnalytics — Phase-9 Bucket A capture projection', () => {
  it('projects the VaR grid + ES99 across parametric / MC / historical with snake_case naming', () => {
    const a = buildReportAnalytics(fullCompute(), 22000);

    expect(a.portfolio_value).toBe(22000);

    expect(a.var.parametric).toEqual({
      v90: 100, v95: 130, v99: 180, v995: 200, v999: 250,
      es99: 220, v99_pct: 0.0054, port_vol_ann: 0.18,
    });
    expect(a.var.monte_carlo).toEqual({ v90: 98, v95: 128, v99: 178, v995: 198, v999: 248, es99: 218 });
    expect(a.var.historical).toEqual({ v90: 95, v95: 125, v99: 175, v995: 195, v999: 245, es99: 215 });
  });

  it('projects concentration (HHI / Effective N / max weight + ticker / max component VaR)', () => {
    const a = buildReportAnalytics(fullCompute(), 22000);
    expect(a.concentration).toEqual({
      hhi: 0.505,
      effective_n: 1.98,
      max_weight: 0.55,
      max_ticker: 'MSFT',
      max_component_var: { ticker: 'MSFT', value: 90, pct_of_var: 50 },
    });
  });

  it('does NOT surface the internal per-position componentVaR map (only the max contributor)', () => {
    const a = buildReportAnalytics(fullCompute(), 22000);
    expect(JSON.stringify(a)).not.toContain('mode-a-0');
  });

  it('tolerates the empty-portfolio shape (null hist + null concentration)', () => {
    const compute = fullCompute();
    compute.hist = null;
    compute.concentration = null;
    const a = buildReportAnalytics(compute, 5000);
    expect(a.portfolio_value).toBe(5000);
    expect(a.var.historical).toBeNull();
    expect(a.concentration).toBeNull();
    // Parametric/MC are still present (the engine always returns the bands).
    expect(a.var.parametric.v99).toBe(180);
  });

  it('tolerates a concentration with no max component VaR (pVar99 absent)', () => {
    const compute = fullCompute();
    compute.concentration = { ...compute.concentration!, maxComponentVaR: null };
    const a = buildReportAnalytics(compute, 22000);
    expect(a.concentration?.max_component_var).toBeNull();
    expect(a.concentration?.hhi).toBe(0.505);
  });
});
