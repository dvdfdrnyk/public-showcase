// Pure single-shot risk compute pipeline — the extracted body of the former
// apps/api RiskComputeService.compute().
//
// D-24 extraction (Phase 09 Plan 02): the @Injectable RiskComputeService body
// was split out into this pure runRiskCompute() so BOTH apps/api (via a 3-line
// @Injectable wrapper) and the B2B backend consume one source of engine truth.
// The arithmetic below is byte-for-byte the original — do NOT reorder, do NOT
// "improve" — diff-ability against the parity baseline is the whole point.
//
// Sequential pipeline (downstream-reads-upstream rule from the refactor-v1
// listener attachment order):
//
//   1. parametricVaR  → pVar99 + 10-day haircut
//   2. mcVaR          → confirmatory MC band (orthogonal to step 1)
//   3. histVaR        → confirmatory historical band
//   4. concentration  ← reads pVar99 from step 1
//   5. blendedCredit  ← reads haircut10d from step 1
//
// concentration + credit are both downstream of the parametric pass and must
// run after it. They are independent of each other so they could parallelise —
// kept sequential here for diff-ability against the refactor-v1 reference.

import {
  parametricVaR,
  mcVaR,
  histVaR,
  haircut10dFromParametric,
  type ParametricVarResult,
  type MonteCarloVarResult,
  type HistoricalVarResult,
  type VarParams,
  type HistVarPosition,
} from './var';
import {
  computeConcentration,
  type ConcentrationPosition,
  type ConcentrationResult,
} from './concentration';
import {
  computeBlendedCredit,
  type BlendedCreditPosition,
  type BlendedCreditResult,
} from './credit';
import { buildCorrMatrix } from '../math/correlation';
import { buildEmbeddedReturns } from '../math/stats';

export interface RiskComputeHolding {
  /** Stable id used as componentVaR key (typically the PortfolioHolding row id). */
  id: string;
  /** Yahoo-compatible ticker. */
  symbol: string;
  /** Share count. */
  quantity: number;
  /** Current USD market value (institutionValue ?? quantity * lastClose). */
  marketValue: number;
  /** Annualised vol (decimal). Sourced from MarketDataService.getTicker(symbol).vol. */
  vol: number;
  /** Per-position daily log returns. Used for correlation matrix + histVaR CSVs. */
  logReturns?: number[];
}

export interface RiskComputeInput {
  holdings: RiskComputeHolding[];
  cashValue: number;
  /**
   * Pairwise equicorrelation fallback for positions without overlapping log
   * returns. Refactor-v1 default is 0.45 for typical equity portfolios.
   */
  fallbackRho?: number;
  /** Utilisation at previous-day close, 0..1. Defaults to 0 (no draw). */
  prevDayUtil?: number;
}

export interface RiskComputeResult {
  parametric: ParametricVarResult;
  mc: MonteCarloVarResult;
  hist: HistoricalVarResult | null;
  concentration: ConcentrationResult | null;
  credit: BlendedCreditResult;
  haircut10d: number;
  meta: {
    equityMV: number;
    weights: number[];
    sigmas: number[];
    fallbackRho: number;
    correlationCoverage: number; // 0..1: fraction of positions with logReturns
  };
}

const DEFAULT_FALLBACK_RHO = 0.45;

export function runRiskCompute(input: RiskComputeInput): RiskComputeResult {
  const fallbackRho = input.fallbackRho ?? DEFAULT_FALLBACK_RHO;

  // Equity MV from holdings only — cash sits outside the equity universe.
  let equityMV = 0;
  for (const h of input.holdings) equityMV += h.marketValue;

  const weights =
    equityMV > 0 ? input.holdings.map((h) => h.marketValue / equityMV) : [];
  const sigmas = input.holdings.map((h) => h.vol);

  // Build correlation matrix from per-ticker log returns. buildCorrMatrix
  // returns null when there are zero positions; equicorrelation fallback
  // applies pairwise to any pair lacking overlapping returns.
  const corrMatrix = buildCorrMatrix(
    input.holdings.map((h) => ({ ticker: h.symbol })),
    (ticker) => {
      const h = input.holdings.find((x) => x.symbol === ticker);
      return h?.logReturns ?? null;
    },
    fallbackRho,
  );

  const params: VarParams = { corrMatrix, rho: fallbackRho };

  // Empty portfolio short-circuit — credit is just cash collateral.
  if (input.holdings.length === 0 || equityMV <= 0) {
    const credit = computeBlendedCredit({
      equityMV: 0,
      cash: input.cashValue,
      haircut: 0,
      positions: [],
      prevDayUtil: input.prevDayUtil,
    });
    return {
      parametric: emptyParametric(),
      mc: emptyVarBand(),
      hist: null,
      concentration: null,
      credit,
      haircut10d: 0,
      meta: {
        equityMV: 0,
        weights: [],
        sigmas: [],
        fallbackRho,
        correlationCoverage: 0,
      },
    };
  }

  // 1. Parametric VaR — provides pVar99 + haircut10d for downstream steps.
  const parametric = parametricVaR(weights, sigmas, params, equityMV);
  const haircut10d = haircut10dFromParametric(parametric);

  // 2. MC VaR — confirmatory band, orthogonal to parametric.
  const mc = mcVaR(weights, sigmas, params, equityMV);

  // 3. Historical VaR — falls back to embedded t(4) shocks for positions
  //    without log returns. embeddedReturns built once per compute.
  const histPositions: HistVarPosition[] = input.holdings.map((h) => ({
    csvReturns: h.logReturns ? Float64Array.from(h.logReturns) : null,
  }));
  const hist = histVaR(
    weights,
    sigmas,
    histPositions,
    params,
    equityMV,
    buildEmbeddedReturns(),
  );

  // 4. Concentration — reads pVar99 from step 1 for component-VaR.
  //    Treats holdings as one-share-each at marketValue so the existing
  //    pure function (which expects shares + entryPrice) doesn't change.
  const concentrationPositions: ConcentrationPosition[] = input.holdings.map((h) => ({
    ticker: h.symbol,
    vol: h.vol,
    shares: h.quantity,
    entryPrice: h.quantity > 0 ? h.marketValue / h.quantity : 0,
    _id: h.id,
  }));
  const concentration = computeConcentration({
    positions: concentrationPositions,
    prices: null, // marketValue is already current
    params: { corrMatrix, rho: fallbackRho },
    pVar99: parametric.v99,
  });

  // 5. Credit — reads haircut10d from step 1.
  const creditPositions: BlendedCreditPosition[] = input.holdings.map((h) => ({
    shares: h.quantity,
    entryPrice: h.quantity > 0 ? h.marketValue / h.quantity : 0,
    vol: h.vol,
  }));
  const credit = computeBlendedCredit({
    equityMV,
    cash: input.cashValue,
    haircut: haircut10d,
    positions: creditPositions,
    prevDayUtil: input.prevDayUtil,
  });

  const correlationCoverage =
    input.holdings.filter((h) => h.logReturns && h.logReturns.length >= 2).length /
    input.holdings.length;

  return {
    parametric,
    mc,
    hist,
    concentration,
    credit,
    haircut10d,
    meta: {
      equityMV,
      weights,
      sigmas,
      fallbackRho,
      correlationCoverage,
    },
  };
}

// ── EMPTY-PORTFOLIO STUBS ───────────────────────────────────────────────

function emptyParametric(): ParametricVarResult {
  return {
    v90: 0,
    v95: 0,
    v99: 0,
    v995: 0,
    v999: 0,
    v99p: 0,
    es99: 0,
    es99pct: 0,
    portVolAnn: 0,
  };
}

function emptyVarBand(): MonteCarloVarResult {
  return { v90: 0, v95: 0, v99: 0, v995: 0, v999: 0, es99: 0 };
}
