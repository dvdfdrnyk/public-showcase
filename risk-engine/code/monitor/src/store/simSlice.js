// Sim slice — replaces direct mutations of Beta 6 `S.sim` (lines 2354-2401)
// plus the additional fields added across Sections 10.x, 12d.x, 13.x, 14.x.
//
// Engine-internal fields that don't drive UI rendering (intervalId, traceMap)
// live in hooks/useSimulation.js as refs — NOT in this store. Putting them here
// would force every Plotly redraw through React's reconciler.

// ── LINE-MODE CHART ACCUMULATOR (module-level, off the immer state tree) ─────
//
// Store-resident-but-unfrozen buffer for the line-mode portfolio MV +
// benchmark series. Held at module scope (NOT in the immer state) so the
// per-tick chart path can push in place without (a) re-entering Zustand's
// setState fan-out or (b) tripping immer's Object.freeze of producer outputs.
// See the appendLinePathPoint / resetLinePath / getLinePath actions for the
// full rationale. Singleton for the app's single sim session, mirroring the
// module-level tick-subscriber registry in store/index.js.
const lineAccumulator = { xs: [], ys: [], benchXs: [], benchYs: [] };

// Test-only — lets specs assert a clean accumulator between cases. Production
// code resets via the resetLinePath action on structural events.
export const _resetLineAccumulatorForTests = () => {
  lineAccumulator.xs.length      = 0;
  lineAccumulator.ys.length      = 0;
  lineAccumulator.benchXs.length = 0;
  lineAccumulator.benchYs.length = 0;
};

// ── PER-POSITION PRICE-PATH ACCUMULATOR (module-level, off the immer tree) ────
//
// Sibling of `lineAccumulator` for the Position Price Paths grid
// (components/dashboard/PositionPathsGrid.jsx). That grid is COLLAPSED by
// default, so its per-cell Plotly charts are unmounted until the user expands
// it. Without a persistent store-resident buffer, expanding mid-run mounts each
// cell fresh with no history → the price path starts mid-week ("breaks"),
// exactly like the PortfolioChart tab-nav bug. The SINGLE writer is App root
// (hooks/useSimulation.js `appendTickToAccumulators`, called from `onTick`),
// which is mounted for the whole session and so appends every tick regardless
// of which tab is showing or whether the grid is open/expanded (2026-06-18
// tab-away gap fix; previously a grid-component subscriber wrote here and
// missed ticks while on another tab). Each cell rehydrates its trace from here
// on mount. Keyed by position _id so it's stable across add/remove + posIndex
// shifts. Same off-immer / in-place discipline as the line accumulator.
const posPathAccumulator = { byId: new Map() }; // posId -> { xs: number[], ys: number[] }

// Test-only — clean accumulator between cases. Production resets via resetPosPaths.
export const _resetPosPathAccumulatorForTests = () => { posPathAccumulator.byId.clear(); };

function buildInitialSim() {
  return {
    // Lifecycle
    running: false,
    paused:  false,
    intervalId: null,         // kept for parity; engine actually owns this in a ref

    // Time
    tick:      0,
    day:       1,
    week:      1,
    dayInWeek: 1,

    // Prices (per-position arrays, length = positions.length)
    prices:        [],
    openPrices:    [],
    allTimePrices: [],
    dailyHigh:     [],
    dailyLow:      [],
    prevDayPrices: [],

    // Chart paths
    pathX:    [],
    pathY:    [],
    traceMap: {},             // _id -> Plotly trace index

    // Portfolio MV bookkeeping
    peakMV:             0,
    openMV:             0,
    dayOpenTotalMV:     0,    // P&L fix: total MV at day open (Beta 6 line 5295)
    capitalChangedToday: 0,   // P&L fix: net capital flows today (line 5296)
    initialCapital:     0,    // Total capital at sim start (line 5277)
    dailyHighMV:        0,
    dailyLowMV:         0,

    // OHLC — committed days + current intraday ticks
    ohlcDays:  { x: [], open: [], high: [], low: [], close: [] },
    ohlcTicks: { x: [], open: [], high: [], low: [], close: [] },

    // LINE-mode chart accumulator: see the module-level `lineAccumulator`
    // below. NOT stored on the immer state tree — immer auto-freezes every
    // object that passes through a producer (Object.freeze), which would make
    // the per-tick in-place `push` throw "object is not extensible". The
    // accumulator lives off the frozen tree (same pattern as the tick-
    // subscriber registry's module-level Set in store/index.js) and is reached
    // via the getLinePath() / appendLinePathPoint() / resetLinePath() actions.

    // Closed positions (mid-sim)
    closedIds: [],

    // Logs (newest-first)
    portLog:    [],
    closedLog:  [],
    riskLog:    [],

    // 12a export accumulators (Beta 6 line 5490). Append-only, oldest-first.
    // tickLog is capped at ~10 000 ticks via runTick's rolling splice.
    // varDayLog + riskDayLog grow one row per simulated day-close — small.
    tickLog:    [],
    varDayLog:  [],
    riskDayLog: [],

    // Alerts (LD-5)
    alertFlags:      {},      // _id|'_portfolio' -> 'red'|'yellow'|null
    alertPopupOpen:  false,
    currentTriggers: [],
    alertedToday:    {},      // 10.1: daily alert cooldown

    // Order entry (S15)
    lmtOrders: [],            // queued limit orders

    // Series (charts)
    mvPath:           [],     // 5.2: {x, mv} at each VaR cadence tick
    creditPath:       [],     // 5.2: {x, creditLimit}
    benchPrice:       null,   // 5.3
    benchPath:        [],
    annualPortPath:   [],     // 9.4
    annualCreditPath: [],

    // Credit dashboard (10.2 / 10.4)
    smoothedCredit:    null,  // EWMA smoothed credit limit
    clAckSnapshot:     null,  // credit limit at last ack
    clDayOpenCredit:   null,  // credit limit at day open
    clAckWarnedToday:  false,
    clDayWarnedToday:  false,

    // Vol / concentration tiers (12d.3 / 12d.5)
    loanUtil:    0,
    prevDayUtil: 0,
    dailyLogReturns: [],      // per-position rolling daily log returns
    concTier:        [],      // per-position concentration tier index
    volTier:         [],      // per-position vol tier index

    // Seed + crash-safe CSV (12c)
    seed:      null,
    dailyRows: [],

    // Benchmark daily returns (13.1)
    benchDailyLogReturns: [],
    benchPrevDayClose:    null,

    // Backtest (14.3)
    btDayIdx:      0,
    btMaxDays:     0,
    btTickReturns: null,      // Float64Array[N x ticksPerDay]
    btDates:       [],        // ISO date strings per backtest day

    // Crash trap (Beta 6 _simCrash, line 5398). Snapshot of where the tick
    // exception fired so the SimCrashBanner component can render seed +
    // week/day/tick + error message.
    crashError:    null,      // null | {message, seed, week, dayInWeek, tick}

    // Modal flags. Living on the sim slice for now since they're tightly
    // coupled to capital flow + order placement. A future UI slice could
    // own these without changing the consumer API.
    addCapitalOpen:     false, // Beta 6 line 2157 (S14 add-capital popup)
    insufCashRequest:   null,  // null | {have, need} — Beta 6 line 7987
    orderPanelRequest:  null,  // null | {posId|null, tab} — Beta 6 line 8006
    alterModalOpen:     false, // Beta 6 line 2213 (alter risky positions)
    alterModalTriggers: [],    // snapshot taken at open time (sticky-bar click)

    // Historical Portfolio Log view mode + expansion state.
    // Beta 6 line 6942 (mode) + 6944 (expanded weeks set).
    // `portLogExpanded` keys: weekId strings like 'Wk3' (used in week mode
    // to mark which weekly summary rows are open).
    portLogMode:     'day',    // 'day' | 'week'
    portLogExpanded: {},
  };
}

const initialSim = buildInitialSim();

export const createSimSlice = (set, get) => ({
  sim: buildInitialSim(),

  // ── LIFECYCLE ─────────────────────────────────────────────────────────────
  // Lifecycle moved fully to backend in Phase C (sim/lifecycle.js + SSE +
  // REST control surface) and the frontend Q23-orphan store actions
  // (startSim/pauseSim/resumeSim/stopSim/resetSim) were removed in Phase
  // D.3b alongside the rest of the dead frontend math/sim graph. UI now
  // drives lifecycle via lib/api/sim.js helpers; the store mirrors backend
  // state via applySimSnapshot + per-tick SSE setState. See
  // hooks/useSimulation.js + components/setup/RunControls.jsx for the
  // current call sites.

  // ── GENERIC PATCH ─────────────────────────────────────────────────────────
  // Used by the engine each tick / day boundary for wholesale field updates
  // (prices, OHLC, MV bookkeeping). Cheaper than dispatching one action per
  // field when many move together.
  patchSim: (patch) => set(state => { Object.assign(state.sim, patch); }),

  // ── TIME ADVANCEMENT ──────────────────────────────────────────────────────
  advanceTick: () => set(state => { state.sim.tick++; }),

  // Beta 6 advanceDay() (line 6082): bumps day, rotates dayInWeek 1→5, increments week on 5→1.
  advanceDay: () => set(state => {
    state.sim.day++;
    if (state.sim.dayInWeek === 5) {
      state.sim.dayInWeek = 1;
      state.sim.week++;
    } else {
      state.sim.dayInWeek++;
    }
  }),

  // ── LOGS (newest-first per Beta 6) ────────────────────────────────────────
  pushPortLogEntry:   (entry) => set(state => { state.sim.portLog.unshift(entry);   }),
  pushClosedLogEntry: (entry) => set(state => { state.sim.closedLog.unshift(entry); }),
  pushRiskLogEntry:   (entry) => set(state => { state.sim.riskLog.unshift(entry);   }),
  pushDailyRow:       (row)   => set(state => { state.sim.dailyRows.push(row);      }),

  // ── ALERTS (LD-5) ─────────────────────────────────────────────────────────
  setAlertFlag: (id, level) => set(state => {
    if (level == null) delete state.sim.alertFlags[id];
    else                state.sim.alertFlags[id] = level;
  }),
  setAlertPopupOpen:  (open)     => set(state => { state.sim.alertPopupOpen  = !!open; }),
  setCurrentTriggers: (triggers) => set(state => { state.sim.currentTriggers = triggers ?? []; }),
  markAlertedToday:   (key)      => set(state => { state.sim.alertedToday[key] = true; }),
  clearAlertedToday:  ()         => set(state => { state.sim.alertedToday = {}; }),

  // ── LIMIT ORDERS (S15) ────────────────────────────────────────────────────
  enqueueLmtOrder: (order)   => set(state => { state.sim.lmtOrders.push(order); }),
  removeLmtOrder:  (id)      => set(state => {
    state.sim.lmtOrders = state.sim.lmtOrders.filter(o => o.id !== id);
  }),
  updateLmtOrder: (id, patch) => set(state => {
    const o = state.sim.lmtOrders.find(o => o.id === id);
    if (o) Object.assign(o, patch);
  }),

  // ── CLOSED POSITIONS (mid-sim) ────────────────────────────────────────────
  markPositionClosed: (id) => set(state => {
    if (!state.sim.closedIds.includes(id)) state.sim.closedIds.push(id);
  }),

  // ── SEED ──────────────────────────────────────────────────────────────────
  setSeed: (seed) => set(state => { state.sim.seed = seed; }),

  // ── CRASH TRAP (Beta 6 _simCrash, line 5398) ──────────────────────────────
  // Records error context AND stops the sim — so the hook layer needs only
  // one call site per tick failure.
  setSimCrash: (info) => set(state => {
    state.sim.crashError = info ?? null;
    state.sim.running    = false;
    state.sim.paused     = false;
  }),
  clearSimCrash: () => set(state => { state.sim.crashError = null; }),

  // ── MODAL FLAGS ───────────────────────────────────────────────────────────
  setAddCapitalOpen:     (open)   => set(state => { state.sim.addCapitalOpen = !!open; }),
  showInsufficientCash:  (req)    => set(state => { state.sim.insufCashRequest = req ?? null; }),
  clearInsufficientCash: ()       => set(state => { state.sim.insufCashRequest = null; }),

  // Beta 6 line 8006 openOrderPanel(posId, forcedTab). Default tab follows
  // the same rule as the original — 'trim' if posId given, else 'add'.
  openOrderPanel: ({ posId = null, tab = null } = {}) => set(state => {
    state.sim.orderPanelRequest = {
      posId,
      tab: tab ?? (posId != null ? 'trim' : 'add'),
    };
  }),
  closeOrderPanel: () => set(state => { state.sim.orderPanelRequest = null; }),

  // Beta 6 line 7668 _openAlterModal(triggers). Snapshots the trigger list
  // at open time so subsequent tick mutations to sim.currentTriggers don't
  // change which cards the modal renders.
  openAlterModal: (triggers) => set(state => {
    state.sim.alterModalOpen     = true;
    state.sim.alterModalTriggers = (triggers ?? []).slice();
  }),
  closeAlterModal: () => set(state => {
    state.sim.alterModalOpen     = false;
    state.sim.alterModalTriggers = [];
  }),

  // Beta 6 line 6962 (_plmConfirm) — switching modes clears the expansion
  // map (the keys aren't cross-compatible between day and week modes).
  setPortLogMode: (mode) => set(state => {
    const next = mode === 'week' ? 'week' : 'day';
    if (state.sim.portLogMode === next) return;
    state.sim.portLogMode     = next;
    state.sim.portLogExpanded = {};
  }),
  // Beta 6 line 7041 (_toggleWeekRow). Week mode: weekId like 'Wk3'.
  togglePortLogExpanded: (key) => set(state => {
    if (state.sim.portLogExpanded[key]) delete state.sim.portLogExpanded[key];
    else                                state.sim.portLogExpanded[key] = true;
  }),

  // ── BACKTEST (14.3) ───────────────────────────────────────────────────────
  setBacktestState: (patch) => set(state => {
    // Allowed keys: btDayIdx, btMaxDays, btTickReturns, btDates
    if (patch.btDayIdx      !== undefined) state.sim.btDayIdx      = patch.btDayIdx;
    if (patch.btMaxDays     !== undefined) state.sim.btMaxDays     = patch.btMaxDays;
    if (patch.btTickReturns !== undefined) state.sim.btTickReturns = patch.btTickReturns;
    if (patch.btDates       !== undefined) state.sim.btDates       = patch.btDates;
  }),

  // ── BENCHMARK PRICE PATH (5.3 / 13.1) ─────────────────────────────────────
  setBenchPrice:        (price) => set(state => { state.sim.benchPrice        = price; }),
  setBenchPrevDayClose: (price) => set(state => { state.sim.benchPrevDayClose = price; }),
  pushBenchPathPoint:   (point) => set(state => { state.sim.benchPath.push(point); }),
  pushBenchDailyLogReturn: (r)  => set(state => { state.sim.benchDailyLogReturns.push(r); }),

  // ── LINE-MODE CHART ACCUMULATOR (tab-nav persistence, 2026-06-17) ─────────
  //
  // These three actions are the store-resident equivalent of PortfolioChart's
  // component-local accRef/benchAccRef, added so the line-mode curve survives
  // a DashboardTab unmount/remount (in-app tab navigation). They operate on
  // the module-level `lineAccumulator` object — NOT on the immer state tree —
  // for two reasons:
  //
  //   1. Render-path discipline (design rule "subscribe outside React for
  //      per-tick charts"): appendLinePathPoint runs on the per-tick path.
  //      Routing each tick through an immer `set()` producer would re-enter
  //      Zustand's setState fan-out + immer structural copy — the exact
  //      per-tick cost the subscribeTick registry was built to remove. These
  //      actions mutate plain arrays in place; zero React/Zustand work.
  //   2. immer auto-freezes (Object.freeze) every object that flows through a
  //      producer, so an in-place `push` on a state-tree array throws "object
  //      is not extensible". The accumulator must live OFF the frozen tree —
  //      same pattern as the tick-subscriber registry's module-level Set in
  //      store/index.js. It outlives the component (module scope) exactly the
  //      way ohlcDays/ohlcTicks (which immer DOES manage, because the backend
  //      replaces them wholesale via Object.assign in a producer) outlive it.
  //
  // Single writer (2026-06-18 tab-away gap fix): App root reaches
  // appendLinePathPoint / resetLinePath via useStore.getState().<fn> from its
  // `onTick` SSE handler (hooks/useSimulation.js `appendTickToAccumulators`) —
  // a non-React context, mounted for the whole session so ticks are captured
  // even while the chart's tab is hidden. No React selector subscribes to the
  // accumulator — PortfolioChart reads it imperatively on mount (rehydrate) and
  // for the LTTB full-rebuild path, but no longer writes it.
  getLinePath: () => lineAccumulator,
  appendLinePathPoint: (xIdx, mv, benchX, benchY) => {
    lineAccumulator.xs.push(xIdx);
    lineAccumulator.ys.push(mv);
    if (benchX != null && benchY != null) {
      lineAccumulator.benchXs.push(benchX);
      lineAccumulator.benchYs.push(benchY);
    }
  },
  // Clear the portfolio series + (optionally) re-seed the benchmark series
  // from a benchPath. Called on every structural reset (week boundary, mode
  // flip, session end) and on chart init — mirrors PortfolioChart's
  // clearPortfolioAccumulator + seedBenchAccumulator pair. Clears in place so
  // any alias PortfolioChart holds (accRef.current) stays valid.
  resetLinePath: (benchPath) => {
    lineAccumulator.xs.length      = 0;
    lineAccumulator.ys.length      = 0;
    lineAccumulator.benchXs.length = 0;
    lineAccumulator.benchYs.length = 0;
    if (Array.isArray(benchPath)) {
      for (const p of benchPath) {
        lineAccumulator.benchXs.push(p.x);
        lineAccumulator.benchYs.push(p.y);
      }
    }
  },

  // ── PER-POSITION PRICE-PATH ACCUMULATOR (position-paths grid persistence) ──
  //
  // Store-resident equivalent of the per-cell Plotly traces in
  // PositionPathsGrid, so expanding the (collapsed-by-default) grid mid-run
  // rehydrates each position's full intra-week path instead of starting blank.
  // Same module-level / in-place discipline as the line accumulator (off the
  // immer tree; never via a React selector). Single writer: App root
  // (hooks/useSimulation.js `appendTickToAccumulators` from `onTick`).
  getPosPaths: () => posPathAccumulator,
  // Append the current tick's price for every position, keyed by _id. `prices`
  // and `positions` are index-aligned (sim.prices[i] ↔ positions[i]).
  appendPosPathPoints: (xIdx, prices, positions) => {
    for (let i = 0; i < positions.length; i++) {
      const px = prices[i];
      if (px == null) continue;
      const id = positions[i]._id;
      let entry = posPathAccumulator.byId.get(id);
      if (!entry) { entry = { xs: [], ys: [] }; posPathAccumulator.byId.set(id, entry); }
      entry.xs.push(xIdx);
      entry.ys.push(px);
    }
  },
  // Drop all per-position series on a structural reset (week boundary / session
  // start). Cells copy (slice) on mount, so dropping entries is safe — the next
  // append recreates them.
  resetPosPaths: () => { posPathAccumulator.byId.clear(); },

  // ── CREDIT DASHBOARD STATE (10.2 / 10.4) ──────────────────────────────────
  setSmoothedCredit:   (v) => set(state => { state.sim.smoothedCredit   = v; }),
  setClAckSnapshot:    (v) => set(state => { state.sim.clAckSnapshot    = v; }),
  setClDayOpenCredit:  (v) => set(state => { state.sim.clDayOpenCredit  = v; }),
  setClAckWarnedToday: (v) => set(state => { state.sim.clAckWarnedToday = !!v; }),
  setClDayWarnedToday: (v) => set(state => { state.sim.clDayWarnedToday = !!v; }),
});

export { buildInitialSim, initialSim };
