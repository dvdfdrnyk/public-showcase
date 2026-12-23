// Cache slice — replaces direct mutations of Beta 6 `S.cache` and `S.state`.
// These are computed values written at well-known cadences (per-tick MV, per-VaR-cadence
// VaR values, etc.) so VaR consumers and chart subscribers can read consistent snapshots.

const initialCache = Object.freeze({
  // Portfolio MV (Beta 6 lines 5293-5294, 5942)
  mv:        null,
  equityMV:  null,                 // equity-only MV (excludes cash); used for VaR

  // Parametric VaR (Beta 6 lines 6612, 6645)
  pVar99:     null,
  pVar99pct:  null,
  pES99pct:   null,                // 10.3
  haircut10d: null,                // 12d.1
  portVol:    null,                // annualized portfolio vol

  // Embedded fat-tail returns sample (Beta 6 line 5310)
  embeddedReturns: null,

  // VaR cadence + values (1.6 / 3.1 / 4.2)
  varLastUpdateTime: null,         // wall-clock ms at last computation
  varValues:         null,         // {p,mc,hs} x {v95,v99,v995,v99p,es99}
  varHorizon:        1,            // 1 | 5 | 10

  // LTV breakdown (Beta 6 lines 6840-6843)
  blendedLTV:   null,
  effectiveLTV: null,
  adjustedLTV:  null,

  // Concentration (Beta 6 lines 8871-8872)
  hhi:        null,
  effectiveN: null,

  // Per-position component VaR (line 8906)
  componentVaR: null,

  // Margin call analytics (lines 9094-9095)
  callThreshold: null,
  sblocUtil:     null,

  // Chart-id registry for the PDF export pipeline (Refactor v1; Beta 6
  // tracked posChartId on sim.traceMap[posId] inline). Keys: 'portfolio'
  // for the main MV chart, position._id strings for each per-position
  // path-grid cell. Each chart cell writes its DOM id on mount and
  // deletes its entry on unmount, so the export module can read this
  // map to drive Plotly.toImage without going through DOM queries.
  chartIds: {},
});

const initialState = Object.freeze({
  // Misc UI state that doesn't fit positions/params/sim. Beta 6 line 2412.
  generatedVolRange: null,         // 11.8: e.g. "12-18%" after generate+load
});

export const createCacheSlice = (set, get) => ({
  cache: { ...initialCache },
  state: { ...initialState },

  // Generic patch (engine-side: writes many fields at once after a VaR / credit pass).
  setCache: (patch) => set(state => { Object.assign(state.cache, patch); }),

  // Specific helpers — used heavily enough to warrant a name.
  setMv:       (mv, equityMv) => set(state => {
    state.cache.mv = mv;
    if (equityMv !== undefined) state.cache.equityMV = equityMv;
  }),

  // Beta 6 line 6610: stamp the wall-clock time when VaR was last computed.
  setVarValues: (values) => set(state => {
    state.cache.varValues         = values;
    state.cache.varLastUpdateTime = Date.now();
  }),

  setVarHorizon: (h) => set(state => {
    if (h === 1 || h === 5 || h === 10) state.cache.varHorizon = h;
  }),

  setEmbeddedReturns: (returns) => set(state => {
    state.cache.embeddedReturns = returns;
  }),

  // Reset cache while preserving varHorizon (user UI choice — survives sim reset
  // per Beta 6 line 5560 which clears values but not the horizon pill) AND the
  // chartIds registry (mounted chart cells own their entries; clearing them on
  // sim reset would require every chart to re-register on the next mount, which
  // doesn't happen because the cells are still mounted across resets).
  clearCache: () => set(state => {
    const horizon  = state.cache.varHorizon;
    const chartIds = state.cache.chartIds;
    state.cache = { ...initialCache, varHorizon: horizon, chartIds };
  }),

  // ── Chart-id registry (Export PDF pipeline) ──────────────────────────────
  // Used by PortfolioChart + PositionPathsGrid cells to publish their DOM
  // ids so lib/export/pdfReport.js can find them via Plotly.toImage.
  registerChartId:   (key, domId) => set(state => { state.cache.chartIds[key] = domId; }),
  unregisterChartId: (key)        => set(state => { delete state.cache.chartIds[key]; }),

  // ── State (free-form UI state) ───────────────────────────────────────────
  setStateValue: (key, value) => set(state => { state.state[key] = value; }),
});

export { initialCache, initialState };
