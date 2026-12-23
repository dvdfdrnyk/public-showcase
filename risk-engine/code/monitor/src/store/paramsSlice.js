// Params slice — replaces direct mutations of Beta 6 `S.params` (lines 2331-2353).
// All fields preserved verbatim from the original initial state.

const initialParams = Object.freeze({
  // Risk model
  rho:    0.30,
  ltv:    0.70,
  speed:    1,
  tickSize: 1,            // 1 = 1-min mode (390 ticks/day), 5 = 5-sec mode (4680 ticks/day)
  chartMode: 'line',      // 'line' | 'ohlc'
  lambda: 2,
  muJ:   -0.03,
  sigJ:   0.04,

  // Capital state
  cash:             0,
  capitalAdded:     0,
  capitalWithdrawn: 0,
  realizedPnL:      0,    // Beta 6 line 2343: cumulative P&L from closed/trimmed positions

  // UI prefs
  pauseOnHide: false,

  // Benchmark (Section 5.3)
  benchmarkOn: false,
  benchMu:     0.08,
  benchSigma:  0.16,
  benchTicker: 'SPY',

  // Historical data
  histLookback: '2y',     // '1y' | '2y' | '5y'
  corrMatrix:   null,     // 9.6: NxN pairwise historical correlation matrix
  rfr:          0.05,     // 13.2: annualised risk-free rate (overwritten at sim start from ^IRX)

  // Sim mode (Section 14.2)
  simMode: 'forward',     // 'forward' | 'backtest'

  // Beta 6 lived only in DOM (`#inp-port-name` / `#portfolio-name-input`).
  // Refactor stores it here so chart titles, port-log headings, and export
  // filenames can read a single source of truth.
  portfolioName: 'My Portfolio',

  // Beta 6 line 3991 — null when no saved portfolio is loaded; the saved
  // row's id when one is. Drives PortfolioNameCard's read-only state and
  // the AppHeader pill's lock icon. Only changes on overwrite-load (preset
  // → null, saved → its id); append-load leaves it alone.
  loadedSavedPortfolioId: null,
});

// Caps used by the slider event handlers (Beta 6 lines 5227, 5231).
const BENCH_MU_BOUNDS    = [-0.75, 0.75];
const BENCH_SIGMA_BOUNDS = [0,     3.00];

const clamp = (v, [lo, hi]) => Math.max(lo, Math.min(hi, v));

export const createParamsSlice = (set, get) => ({
  params: { ...initialParams },

  // Generic — used by sliders, tick-size buttons, sim-mode pills, etc.
  setParam: (key, value) => set(state => { state.params[key] = value; }),

  // Bulk patch — for restoring saved configs or chained updates.
  setParams: (patch) => set(state => { Object.assign(state.params, patch); }),

  // Restore initial defaults; preserves cumulative capital totals (those reset via resetSim).
  resetParams: () => set(state => { state.params = { ...initialParams }; }),

  // ── CAPITAL FLOWS (Beta 6 S19, lines 7918-7926) ───────────────────────────
  // Adds to current cash AND to the cumulative `capitalAdded` counter.
  // The cumulative counters survive sim resets (per Beta 6 comment line 2341).
  // P&L fix: when sim is active, also bump sim.capitalChangedToday so
  // pnlDayUSD doesn't double-count the capital flow as portfolio gain/loss
  // (Beta 6 line 7926).
  addCapital: (amount) => set(state => {
    if (!Number.isFinite(amount) || amount <= 0) return;
    state.params.cash         += amount;
    state.params.capitalAdded += amount;
    if (state.sim.running || state.sim.paused) {
      state.sim.capitalChangedToday = (state.sim.capitalChangedToday || 0) + amount;
    }
  }),

  withdrawCapital: (amount) => set(state => {
    if (!Number.isFinite(amount) || amount <= 0) return;
    state.params.cash              -= amount;
    state.params.capitalWithdrawn  += amount;
    if (state.sim.running || state.sim.paused) {
      state.sim.capitalChangedToday = (state.sim.capitalChangedToday || 0) - amount;
    }
  }),

  setCash: (amount) => set(state => {
    state.params.cash = Number.isFinite(amount) ? amount : 0;
  }),

  addRealizedPnL: (delta) => set(state => {
    state.params.realizedPnL += delta;
  }),

  // ── BENCHMARK (Section 5.3 / 8.8) ─────────────────────────────────────────
  setBenchmarkOn: (on)         => set(state => { state.params.benchmarkOn = !!on; }),
  setBenchTicker: (ticker)     => set(state => { state.params.benchTicker = ticker; }),
  setBenchMu:     (muDecimal)  => set(state => { state.params.benchMu     = clamp(muDecimal,    BENCH_MU_BOUNDS); }),
  setBenchSigma:  (sigDecimal) => set(state => { state.params.benchSigma  = clamp(sigDecimal,   BENCH_SIGMA_BOUNDS); }),

  // ── CORRELATION MATRIX (Beta 6 line 6269) ─────────────────────────────────
  setCorrMatrix: (matrix) => set(state => { state.params.corrMatrix = matrix; }),

  // ── RISK-FREE RATE (Beta 6 _fetchRFR, line 3260) ──────────────────────────
  setRfr: (rate) => set(state => {
    state.params.rfr = Number.isFinite(rate) ? rate : initialParams.rfr;
  }),
});

export { initialParams };
