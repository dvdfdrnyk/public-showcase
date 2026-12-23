// Sim state shape — initial-value factories for sim / params / cache slices.
//
// 1:1 port of `4. Code/risk-engine/backend/src/sim/state.js` (Phase 8 engine
// lift). Ports the relevant fields from frontend lib/sim store slices into a
// single backend-side initial-state contract:
//   - simSlice.js   : Beta-6 lines 2354-2401 + Sections 10.x / 12d.x / 13.x / 14.x extensions
//   - paramsSlice.js: Beta-6 lines 2331-2353
//   - cacheSlice.js : Beta-6 lines 2402-2411 + computed-value mirrors per section
//
// The frontend slices also export Zustand action methods (pauseSim, addCapital,
// patchSim, setCorrMatrix, etc.). Those don't port — the backend mutates state
// directly inside `withSession(id, (draft, recordEvent) => ...)` producers.
//
// Frontend-only fields explicitly EXCLUDED from the backend port (with rationale):
//   sim.intervalId, sim.traceMap          : Plotly/React-loop concerns
//   sim.pathX, sim.pathY                  : chart-cell-local accumulators
//   sim.alertPopupOpen, sim.currentTriggers, sim.alterModalOpen, sim.alterModalTriggers,
//   sim.addCapitalOpen, sim.insufCashRequest, sim.orderPanelRequest         : UI modal flags
//   sim.portLogMode, sim.portLogExpanded  : log-view UI state
//   params.pauseOnHide                    : tab-visibility UI pref
//   params.portfolioName, params.loadedSavedPortfolioId : UI-side portfolio metadata
//   cache.chartIds                        : Plotly export pipeline registry
//
// Known limitation (Phase B Decision 3 accepted): the PRNG (`../math/prng`)
// holds module-level state, so concurrent sessions calling runTick within the
// same Node process share the same RNG and break per-session seeded
// determinism. Single-process / single-active-session is the documented design
// scope; multi-session determinism is a future enhancement.
//
// SHAPE NOTE: these factories are intentionally loosely typed (`any`-friendly
// records) to preserve the verbatim Beta-6 field set without re-deriving a TS
// schema. The cache gains dynamically-keyed VaR percentile fields (pVar90pct,
// mcVar99pct, histVar99pct, varTerm1d, …) written by the risk orchestrator and
// read by portfolio/log — declared as an index signature so the port stays 1:1.

/** Per-tick / per-day sim state slice. */
export interface SimState {
  running: boolean;
  paused: boolean;
  tick: number;
  day: number;
  week: number;
  dayInWeek: number;
  prices: number[];
  openPrices: number[];
  allTimePrices: number[];
  dailyHigh: number[];
  dailyLow: number[];
  prevDayPrices: number[];
  peakMV: number;
  openMV: number;
  dayOpenTotalMV: number;
  capitalChangedToday: number;
  initialCapital: number;
  dailyHighMV: number;
  dailyLowMV: number;
  ohlcDays: { x: number[]; open: number[]; high: number[]; low: number[]; close: number[] };
  ohlcTicks: { x: number[]; open: number[]; high: number[]; low: number[]; close: number[] };
  closedIds: Array<string | number>;
  portLog: any[];
  closedLog: any[];
  riskLog: any[];
  tickLog: any[];
  varDayLog: any[];
  riskDayLog: any[];
  alertFlags: Record<string, string | null>;
  alertedToday: Record<string, boolean>;
  lmtOrders: any[];
  mvPath: any[];
  creditPath: any[];
  benchPrice: number | null;
  benchPath: any[];
  annualPortPath: any[];
  annualCreditPath: any[];
  smoothedCredit: number | null;
  clAckSnapshot: number | null;
  clDayOpenCredit: number | null;
  clAckWarnedToday: boolean;
  clDayWarnedToday: boolean;
  loanUtil: number;
  prevDayUtil: number;
  dailyLogReturns: number[][];
  concTier: Array<number | null>;
  volTier: Array<number | null>;
  seed: number | null;
  dailyRows: any[];
  benchDailyLogReturns: number[];
  benchPrevDayClose: number | null;
  btDayIdx: number;
  btMaxDays: number;
  btTickReturns: Float64Array | null;
  btDates: string[];
  crashError: any | null;
  _lastEffCollRaw: number | null;
  _lastEffCollSm: number | null;
  _lastCreditRaw: number | null;
  _nextPosId: number;
}

export function buildInitialSim(): SimState {
  return {
    running: false,
    paused: false,

    tick: 0,
    day: 1,
    week: 1,
    dayInWeek: 1,

    prices: [],
    openPrices: [],
    allTimePrices: [],
    dailyHigh: [],
    dailyLow: [],
    prevDayPrices: [],

    peakMV: 0,
    openMV: 0,
    dayOpenTotalMV: 0,
    capitalChangedToday: 0,
    initialCapital: 0,
    dailyHighMV: 0,
    dailyLowMV: 0,

    ohlcDays: { x: [], open: [], high: [], low: [], close: [] },
    ohlcTicks: { x: [], open: [], high: [], low: [], close: [] },

    closedIds: [],

    portLog: [],
    closedLog: [],
    riskLog: [],

    tickLog: [],
    varDayLog: [],
    riskDayLog: [],

    alertFlags: {},
    alertedToday: {},

    lmtOrders: [],

    mvPath: [],
    creditPath: [],
    benchPrice: null,
    benchPath: [],
    annualPortPath: [],
    annualCreditPath: [],

    smoothedCredit: null,
    clAckSnapshot: null,
    clDayOpenCredit: null,
    clAckWarnedToday: false,
    clDayWarnedToday: false,

    loanUtil: 0,
    prevDayUtil: 0,
    dailyLogReturns: [],
    concTier: [],
    volTier: [],

    seed: null,
    dailyRows: [],

    benchDailyLogReturns: [],
    benchPrevDayClose: null,

    btDayIdx: 0,
    btMaxDays: 0,
    btTickReturns: null,
    btDates: [],

    crashError: null,

    _lastEffCollRaw: null,
    _lastEffCollSm: null,
    _lastCreditRaw: null,

    _nextPosId: 1,
  };
}

/** Sim params slice. Beta-6 lines 2331-2353. */
export interface ParamsState {
  rho: number;
  ltv: number;
  speed: 1 | 2 | 5 | 10 | 20 | 50 | 100;
  tickSize: 1 | 5;
  chartMode: 'line' | 'ohlc';
  lambda: number;
  muJ: number;
  sigJ: number;
  cash: number;
  capitalAdded: number;
  capitalWithdrawn: number;
  realizedPnL: number;
  benchmarkOn: boolean;
  benchMu: number;
  benchSigma: number;
  benchTicker: string;
  histLookback: '1y' | '2y' | '5y';
  corrMatrix: number[][] | null;
  rfr: number;
  simMode: 'forward' | 'backtest';
}

export function buildInitialParams(): ParamsState {
  return {
    rho: 0.3,
    ltv: 0.7,
    speed: 1,
    tickSize: 1,
    chartMode: 'line',
    lambda: 2,
    muJ: -0.03,
    sigJ: 0.04,

    cash: 0,
    capitalAdded: 0,
    capitalWithdrawn: 0,
    realizedPnL: 0,

    benchmarkOn: false,
    benchMu: 0.08,
    benchSigma: 0.16,
    benchTicker: 'SPY',

    histLookback: '2y',
    corrMatrix: null,
    rfr: 0.05,

    simMode: 'forward',
  };
}

/**
 * Computed-value cache slice. The named fields below are the Beta-6 core set;
 * the index signature carries the dynamically-keyed VaR percentile fields
 * (pVar90pct, pVar95pct, pVar99_5pct, pVar99_9pct, mcVar*pct, histVar*pct,
 * varTerm1d/5d/10d, etc.) written by the risk orchestrator (risk/var) and read
 * by portfolio/log — preserved verbatim from the Beta-6 source.
 */
export interface CacheState {
  mv: number | null;
  equityMV: number | null;
  pVar99: number | null;
  pVar99pct: number | null;
  pES99pct: number | null;
  haircut10d: number | null;
  portVol: number | null;
  embeddedReturns: Float64Array | null;
  varLastUpdateTime: number | null;
  varValues: any | null;
  varHorizon: 1 | 5 | 10;
  blendedLTV: number | null;
  effectiveLTV: number | null;
  adjustedLTV: number | null;
  hhi: number | null;
  effectiveN: number | null;
  componentVaR: Record<string | number, number> | null;
  maxTicker: string | null;
  maxWeight: number | null;
  maxComponentVaR: { ticker: string; value: number; pctOfVaR: number | null } | null;
  perfMetrics: any | null;
  callThreshold: number | null;
  sblocUtil: number | null;
  [key: string]: any;
}

export function buildInitialCache(): CacheState {
  return {
    mv: null,
    equityMV: null,

    pVar99: null,
    pVar99pct: null,
    pES99pct: null,
    haircut10d: null,
    portVol: null,

    embeddedReturns: null,

    varLastUpdateTime: null,
    varValues: null,
    varHorizon: 1,

    blendedLTV: null,
    effectiveLTV: null,
    adjustedLTV: null,

    hhi: null,
    effectiveN: null,

    componentVaR: null,

    // D.3a — derived concentration display fields written by updateConcentration
    // alongside hhi / effectiveN / componentVaR.
    maxTicker: null,
    maxWeight: null,
    maxComponentVaR: null,

    // D.3a — written by analytics day_boundary handler (after attach reorder).
    perfMetrics: null,

    callThreshold: null,
    sblocUtil: null,
  };
}

export interface SessionState {
  sim: SimState;
  params: ParamsState;
  positions: any[];
  cache: CacheState;
}

/**
 * Build a fresh sim session state container. Used by lifecycle.startSim and the
 * route layer's session-create handler (plan 08-05) to seed a new session's
 * state slice via withSession.
 *
 * Req 10 (synthetic ↔ real source): `positions` is an empty array here; the
 * caller fills it via `withSession(id, d => d.positions = …)` BEFORE startSim.
 * That array-source seam is what lets a real-Plaid-derived positions array
 * (from `risk-input.adapter`) be passed as the sim source — synthetic/seeded is
 * the default. The seam is preserved verbatim from the Express contract.
 */
export function buildInitialSessionState(): SessionState {
  return {
    sim: buildInitialSim(),
    params: buildInitialParams(),
    positions: [],
    cache: buildInitialCache(),
  };
}
