// Phase C.4 (2026-05-21): thin EventSource client driving the frontend store
// from the Phase C.3a/b backend sim session.
//
// Replaces the Beta-6-faithful tick-driver hook (commits prior to a3202e7).
// The old hook attached a `setInterval` runTick driver + listener-registry
// for risk/analytics/portfolio handlers; the backend now owns all of that
// (C.2a + C.2b + C.5 listener ports). The frontend's only jobs here are:
//
//   1. Bootstrap a session at mount time:
//        - read `?session=<uuid>` from URL → GET /api/sim/:id  (refresh-survives)
//        - OR POST /api/sim/session (fresh) → history.replaceState the id
//   2. Open EventSource on /api/sim/:id/stream and translate frames into
//      Zustand store updates (Q22).
//   3. Cleanly tear down the EventSource on unmount.
//
// Q20 — session id in URL query param (shareable URLs survive refresh).
// Q21 — eager POST /session at mount (idle sessions cost ~one Map entry on
//       the backend; idle-TTL evicts dev orphans).
// Q22 — SSE → Zustand setState → existing useStore.subscribe chain. The
//       PortfolioChart per-tick subscriber keeps reading cache.mv + sim.tick;
//       PositionPathsGrid reads sim.prices (richly populated only at
//       day_boundary in C.4 — tick frame doesn't carry the per-position
//       price array; see TODO "Enrich tick frame with sim.prices").
// Q24 — `resync` event → GET /:id refetch + applySimSnapshot. Lifecycle
//       events likewise refetch (the lifecycle event itself carries `{event:
//       'started'|'paused'|...}`; a full snapshot keeps the store
//       authoritatively in sync without per-event field plumbing).
//
// StrictMode discipline (Slice 26 update, 2026-05-27):
//   Bootstrap promise AND the EventSource itself both live in the
//   `lib/sim/sessionBootstrap.js` singleton. Mount/cleanup/mount in dev
//   StrictMode just toggles handler refs in the singleton's registry —
//   the underlying `/stream` connection stays open across the brief
//   registry-empty interval (no open/close flap). Post-Slice-26 the
//   only triggers that close the stream are (a) backend-driven CLOSED
//   transition (singleton's onerror branch re-bootstraps), (b)
//   `reBootstrap()` via REST 410 recovery in `lib/api/sim.js`'s
//   withRecovery wrappers, or (c) `startNewSession()` full page reload.

import { useEffect } from 'react';
import { useStore, notifyTickSubscribers, buildTickPayload } from '../store/index.js';
import * as simApi from '../lib/api/sim.js';
import { subscribeEventSource } from '../lib/sim/sessionBootstrap.js';

// Re-export the test seams that already had call sites in
// `hooks/useSimulation.test.js`. The bootstrap singleton itself moved to
// `lib/sim/sessionBootstrap.js` so `lib/api/sim.js`'s 410-recovery wrappers
// can drive `reBootstrap()` without a cyclic import.
export {
  __resetSimulationBootstrapForTests,
  __bootstrapSessionForTests,
} from '../lib/sim/sessionBootstrap.js';

// SSE frame-arrival counters — diagnostic-only, sibling of drain-count
// instrumentation at rafThrottledSubscribe.js. Increments in each named
// event handler below; exposed via window.__getFrameCounts() for
// chrome-devtools-mcp evaluate_script readback. Zero behavior change.
const _frameCounts = {
  tick: 0,
  day_boundary: 0,
  var_update: 0,
  conc_update: 0,
  orders_update: 0,
  risk_update: 0,
  day_update: 0,
  lifecycle: 0,
  errorFrame: 0,
  resync: 0,
};
if (typeof window !== 'undefined') {
  window.__getFrameCounts = () => ({ ..._frameCounts });
  window.__resetFrameCounts = () => {
    for (const k of Object.keys(_frameCounts)) _frameCounts[k] = 0;
  };
}

// First-run fix (2026-06-17): on a fresh `started` lifecycle frame, clear the
// module-level line-mode chart accumulator so a NEW run never inherits a PRIOR
// run's accumulated points.
//
// Root cause this guards (the reported "first-run double-trace", issue #6):
// the line accumulator (`simSlice.js` `lineAccumulator`, added 2026-06-17 for
// Dashboard↔Setup tab-nav persistence) is reset ONLY by PortfolioChart's own
// clearPortfolioAccumulator / seedBenchAccumulator closures — which run only
// while the chart is MOUNTED. The `resetLinePath` store action had NO
// production caller. On the FIRST run the user is on the Setup tab when they
// press Run; the Dashboard (and therefore PortfolioChart) is still UNMOUNTED,
// so nothing clears the accumulator at session start. `MonitorApp` only
// auto-switches to Dashboard AFTER `sim.running` flips true, so the chart's
// first mount happens MID-run and rehydrates whatever the accumulator already
// held from a previous run (PortfolioChart.init's `hasHistory` branch) as a
// spurious near-flat "baseline" trace drawn alongside the real jagged live
// curve. A later structural reset (week boundary) / the next run clears it,
// which is exactly why the artifact "disappears on the second run."
//
// Resetting here — in the lifecycle handler `useSimulation` registers at App
// root, NOT in the tab-mounted chart — makes the clear happen at session start
// regardless of which tab is showing, so the first run's chart mounts against
// a clean accumulator exactly like the second run does. `resetLinePath()` with
// no benchPath clears the portfolio + bench series IN PLACE (so any alias
// PortfolioChart already holds stays valid); the chart's fresh-mount path
// re-seeds the bench series from `sim.benchPath` immediately after.
//
// Exported as a named pure helper so the wiring is unit-testable without a
// jsdom render of the hook (the repo's pure-spec convention — see
// store/linePathPersistence.test.js header).
export function handleLifecycleAccumulatorReset(ev) {
  let event = '';
  try { event = JSON.parse(ev?.data)?.event ?? ''; } catch { /* benign */ }
  if (event === 'started') {
    useStore.getState().resetLinePath();
    // Same first-run-staleness guard for the per-position price-path accumulator
    // (PositionPathsGrid). Cleared at App root so it's clean at session start
    // regardless of whether the grid component is mounted.
    useStore.getState().resetPosPaths();
    // Reset the App-root append dedup so the fresh run's first tick appends.
    _accLastAppendedTick = -1;
  }
}

// Week-boundary reset for the intra-week chart accumulators (portfolio line +
// per-position paths). advanceDay rolls day 5 → day 1 + bumps the week, so a
// day_boundary frame with `dayInWeek === 1` uniquely marks a new week. Resetting
// at App root (always-on) — NOT only in the mounted chart / grid subscribers —
// fixes the double-trace when a week boundary lands while those components are
// UNMOUNTED (user on another tab / grid collapsed): the stale prior-week points
// would otherwise rehydrate on remount with the new week's line drawn on top of
// them (the reported "2 lines" on tab switch). Exported as a pure helper for
// unit testing, mirroring handleLifecycleAccumulatorReset.
export function handleDayBoundaryAccumulatorReset(data) {
  if (data && data.dayInWeek === 1) {
    useStore.getState().resetLinePath();
    useStore.getState().resetPosPaths();
    // Reset the App-root append dedup so the first tick of the new week always
    // appends (its tick counter may collide with the prior segment's last tick).
    _accLastAppendedTick = -1;
  }
}

// ── ACCUMULATOR SINGLE-WRITER (tab-away data-gap fix, 2026-06-18) ─────────────
//
// The portfolio-line + per-position price-path accumulators (simSlice.js
// `lineAccumulator` / `posPathAccumulator`) are maintained HERE — in the
// App-root SSE `onTick` handler, mounted for the whole session regardless of
// which tab is showing or whether the grid is expanded — NOT in the tab-mounted
// PortfolioChart / PositionPathsGrid subscribers as before.
//
// Why (the tab-AWAY gap): those chart/grid subscribers only appended while
// MOUNTED. A tab switch unmounts DashboardTab → both components unmount → every
// tick that landed while the user was on another tab was LOST. On return the
// chart/grid rehydrated from an accumulator missing the away-period points,
// drawing a straight line across the gap. With App root as the single always-on
// writer those away ticks are captured; PortfolioChart + PositionPathsGrid are
// now pure VIEWS (rehydrate-on-mount + draw the just-arrived points — they no
// longer write the accumulator).
//
// `_accLastAppendedTick` dedups a replayed tick frame (SSE reconnect / ring-
// buffer replay) exactly as the chart's `lastTick` ref did. It is reset to -1
// by the two App-root reset helpers (a `started` lifecycle frame + a week
// boundary), so the first tick of a fresh run / new week always appends.
let _accLastAppendedTick = -1;

// Test seam — reset the replay-dedup baseline between specs.
export const _resetAccTickDedupForTests = () => { _accLastAppendedTick = -1; };

// Append the current tick frame to both accumulators. Pure-ish (reads the live
// store + mutates the module-level accumulators via store actions) so it's
// unit-testable without a jsdom render of the hook — same convention as the two
// reset helpers above (see store/linePathPersistence.test.js).
export function appendTickToAccumulators(data) {
  if (!data) return;
  const xIdx = data.xIdx;
  if (xIdx == null) return;
  // Replay guard — skip a tick already captured (mirrors PortfolioChart's
  // `tick === lastTick.current` + PositionPathsGrid's `tick === accLastTick`).
  if (data.tick === _accLastAppendedTick) return;

  const st = useStore.getState();

  // Portfolio MV (+ benchmark) → line accumulator. Benchmark gating matches the
  // chart's per-tick branch exactly (benchmarkOn AND a live benchPrice) so the
  // App-root append and the chart's extendTraces stay in lockstep.
  const mv = data.mv;
  if (mv != null) {
    const benchmarkOn = data.params?.benchmarkOn ?? st.params.benchmarkOn;
    const benchPrice  = st.sim.benchPrice;
    const benchOk = !!benchmarkOn && benchPrice != null;
    st.appendLinePathPoint(xIdx, mv, benchOk ? xIdx : null, benchOk ? benchPrice : null);
  }

  // Per-position prices → per-position accumulator. `data.prices` rides the tick
  // frame (engine.js); fall back to the store array. Index-aligned with
  // positions, so only append when the lengths agree (the grid's guard).
  const prices = data.prices ?? st.sim.prices;
  const positions = st.positions;
  if (Array.isArray(prices) && positions.length > 0 && prices.length === positions.length) {
    st.appendPosPathPoints(xIdx, prices, positions);
  }

  _accLastAppendedTick = data.tick;
}

// ── Hook ───────────────────────────────────────────────────────────────────

export function useSimulation() {
  const pauseOnHide = useStore(s => s.params.pauseOnHide);

  // Effect 1 — register SSE handlers with the sessionBootstrap singleton.
  //
  // Slice 26 (2026-05-27): the EventSource lifecycle moved into the
  // singleton at `lib/sim/sessionBootstrap.js`. This effect now only
  // wires this hook's handler closures into the singleton's registry and
  // returns an unsubscribe in cleanup; bootstrap kickoff + EventSource
  // open + onerror-driven re-bootstrap + REST 410 stream rotation all
  // happen inside the singleton. See sessionBootstrap.js header comment
  // for the unified REST + SSE identity-of-record discipline this slice
  // established (fixes the first-open render race from the Slice 25
  // smoke session: stale `?session=<A>` URL → REST cascade swapped to id
  // B → EventSource stayed bound to A forever).
  useEffect(() => {
    let cancelled = false;

    const onTick = (ev) => {
      _frameCounts.tick += 1;
      try {
        const data = JSON.parse(ev.data);
        // Tick frame (backend engine.js line 182):
        //   { mv, equityMV, xIdx, tick, tpd, params, prices }
        //
        // Per-tick handling after Slice 22b-iii (2026-05-26 — W-mirror full
        // delete): the store is NOT written per tick anymore. The tick
        // payload is constructed inline from `data` + non-tick `state`
        // fields and dispatched via notifyTickSubscribers — that single
        // channel feeds all per-tick consumers:
        //
        //   - TickProvider (Slice 18a) — DashboardTab quartet + Slice 19
        //     CapitalAccount via useTickPayload() React Context.
        //   - subscribeTick registry direct (Slice 21a PositionMonitor,
        //     Slice 21b VaRSummary, Slice 22b-i OrderEntryPanel modal,
        //     Slice 22b-ii LmtQueue, Slice C PortfolioChart +
        //     PositionPathsGrid).
        //
        // Non-tick consumers (RunControls.sim.tick, SBLOCUtilCard.cache.mv,
        // SensTableCard.cache.equityMV, AddCapitalModal.params.cash, App +
        // AppHeader wasActive predicates) read from store. Those fields
        // refresh via:
        //   - var_update (~1Hz cadence-aligned): cache.* full sub-tree +
        //     sim.{smoothedCredit, alertFlags, alertedToday, riskLog,
        //     clAck/clDayWarnedToday} + params.{ltv}.
        //   - conc_update (~1Hz): cache.{hhi, effectiveN, componentVaR,
        //     maxTicker, maxWeight, maxComponentVaR}.
        //   - orders_update (on fill, sparse): full positions + sim
        //     per-position arrays + params.{cash, realizedPnL}.
        //   - applySimSnapshot (lifecycle / paused-state user actions):
        //     full state.
        //   - Local setParam writes (frontend user actions): primitive
        //     params fields written locally before POST.
        //
        // `xIdx` (top-level, post-Slice-25 2026-05-27): authoritative chart
        // x-coordinate computed at the engine source (engine.js:124) BEFORE
        // the tick increment, paired with `data.tick = completedTick - 1`.
        // Per-tick chart subscribers (PortfolioChart line-mode +
        // PositionPathsGrid per-cell) read `s.xIdx` directly instead of
        // recomputing via `(sim.dayInWeek - 1) * tpd + sim.tick`. Replaces
        // the formula-recompute that was vulnerable to stale `sim.tick`
        // at structural notify sites (Slice 24 day_boundary stray-point
        // bug). day_boundary notify carries `isDayBoundary: true` instead
        // of an xIdx; applySimSnapshot carries `isStructural: true`
        // instead of an xIdx. Per-tick loops skip both flag-bearing
        // states. See TODO.md "Use data.xIdx direct from tick frame".
        //
        // See `4. Code/risk-engine/SLICE-22-PLAN.md` (deleted on 22b-iii
        // ship — kept inline in the REFACTOR-JOURNAL.md arc close-out)
        // for the full verification matrix.
        const state = useStore.getState();
        // SINGLE-WRITER accumulator maintenance — update the chart data model
        // BEFORE notifying the views, so a view draining this batch reads a
        // current accumulator. Always-on at App root (tab-away gap fix); see the
        // appendTickToAccumulators header for the full rationale.
        appendTickToAccumulators(data);
        notifyTickSubscribers({
          sim:       { ...state.sim, tick: data.tick, prices: data.prices ?? state.sim.prices },
          cache:     { ...state.cache, mv: data.mv, equityMV: data.equityMV },
          positions: state.positions,
          params:    { ...state.params, ...(data.params ?? {}) },
          xIdx:      data.xIdx,
        });
      } catch (err) {
        // eslint-disable-next-line no-console
        console.warn('[risk-engine] tick frame parse failed:', err);
      }
    };

    const onDayBoundary = (ev) => {
      _frameCounts.day_boundary += 1;
      try {
        const data = JSON.parse(ev.data);
        // Day boundary frame (backend engine.js line 361):
        //   { closingDayLbl, closeMV, closeEquityMV, closing, backtestComplete,
        //     weekReset, week, dayInWeek, params }
        // `closing` carries the day-end per-position arrays — apply them to
        // sim so PositionPathsGrid + per-position UI catch up at least once
        // per simulated day.
        useStore.setState((state) => {
          const c = data.closing;
          if (c && typeof c === 'object') {
            if (Array.isArray(c.prices))        state.sim.prices        = c.prices.slice();
            if (Array.isArray(c.prevDayPrices)) state.sim.prevDayPrices = c.prevDayPrices.slice();
            if (Array.isArray(c.dailyHigh))     state.sim.dailyHigh     = c.dailyHigh.slice();
            if (Array.isArray(c.dailyLow))      state.sim.dailyLow      = c.dailyLow.slice();
            if (typeof c.openMV === 'number')         state.sim.openMV         = c.openMV;
            if (typeof c.dayOpenTotalMV === 'number') state.sim.dayOpenTotalMV = c.dayOpenTotalMV;
            if (typeof c.dailyHighMV === 'number')    state.sim.dailyHighMV    = c.dailyHighMV;
            if (typeof c.dailyLowMV === 'number')     state.sim.dailyLowMV     = c.dailyLowMV;
          }
          if (typeof data.week === 'number')          state.sim.week      = data.week;
          if (typeof data.dayInWeek === 'number')     state.sim.dayInWeek = data.dayInWeek;
          // Cumulative day counter (AppHeader "Day N of 252" + MetricCards
          // Sim-Day label). The engine bumps sim.day++ inside runDayBoundary
          // but the day_boundary frame omits it, so pre-fix (2026-06-17 Fix 3)
          // sim.day froze at 1 through a live run (only a lifecycle refetch
          // refreshed it). Derive it from the frame's (week, dayInWeek) — the
          // engine maintains the invariant day === (week-1)*5 + dayInWeek
          // across every boundary (advanceDay rolls dayInWeek 1→5 then resets
          // it to 1 + bumps week), so this matches the backend counter exactly.
          // The authoritative value also arrives on the day_update frame below,
          // but deriving it here means the header advances even if day_update
          // is dropped/coalesced.
          if (typeof data.week === 'number' && typeof data.dayInWeek === 'number') {
            state.sim.day = (data.week - 1) * 5 + data.dayInWeek;
          }
          if (typeof data.closeMV === 'number')       state.cache.mv       = data.closeMV;
          if (typeof data.closeEquityMV === 'number') state.cache.equityMV = data.closeEquityMV;
          if (data.params && typeof data.params === 'object') {
            Object.assign(state.params, data.params);
          }
          if (data.backtestComplete) {
            state.sim.running = false;
            state.sim.paused  = false;
          }
        });
        // Day-boundary state (closing prices, openPrices, dailyHigh/Low,
        // dayOpenPrices, dayInWeek/week advance) lands here only — the next
        // onTick won't fire until day+1 starts. Without notifying the
        // registry here, chart subscribers (Q2-C bypass main store) wouldn't
        // see the day-boundary update until the next tick, which breaks
        // OHLC mode's per-day bar repaint + line-mode's day-rollover xIdx
        // continuity. So we notify on day_boundary as well; subscribers
        // iterate the batch and handle structural changes (week reset, day
        // advance) the same way they did on the pre-slice Zustand chain.
        //
        // `isDayBoundary` flag (Slice 24, 2026-05-27 — bug fix for Slice
        // 22b-iii W-mirror delete regression; semantics broadened by
        // Slice 25, 2026-05-27): the day_boundary notify carries no
        // authoritative xIdx because the tick frame from the engine fires
        // separately. Per-tick append paths in PortfolioChart.jsx +
        // PositionPathsGrid.jsx skip this state via the flag — they still
        // see the dayInWeek/week update via the structural-reset
        // detection block (week change triggers a Plotly.react reset).
        // Post-Slice-25 per-tick loops read `s.xIdx` directly instead of
        // recomputing it from sim.dayInWeek + sim.tick, so the original
        // staleness mechanism this flag protected against is gone — but
        // the flag is still load-bearing because no xIdx is available at
        // this notify site (the chart x-coordinate is engine-source-only).
        // The applySimSnapshot bridge carries an analogous `isStructural`
        // flag (store/index.js); both are flag-bearing payloads that
        // chart subscribers skip.
        // WEEK-BOUNDARY accumulator reset (App-root, always-on) — see the
        // handleDayBoundaryAccumulatorReset header for the double-trace rationale.
        handleDayBoundaryAccumulatorReset(data);
        notifyTickSubscribers({
          ...buildTickPayload(useStore.getState()),
          isDayBoundary: true,
        });
      } catch (err) {
        // eslint-disable-next-line no-console
        console.warn('[risk-engine] day_boundary frame parse failed:', err);
      }
    };

    // Lifecycle frames are sparse + coarse — a full snapshot refetch keeps
    // the store authoritative without per-event field plumbing. Same pattern
    // as Q24's `resync` handler (the two are deliberately symmetric).
    const refetchAndApply = async () => {
      const id = useStore.getState().sessionId;
      if (!id) return;
      try {
        const snap = await simApi.getSession(id);
        if (cancelled) return;
        useStore.getState().applySimSnapshot(snap);
      } catch (err) {
        if (err?.status === 410) {
          // Session evicted between event and refetch — onerror's CLOSED
          // branch will re-bootstrap.
          return;
        }
        // eslint-disable-next-line no-console
        console.warn('[risk-engine] snapshot refetch failed:', err);
      }
    };

    const onLifecycle = (ev) => {
      _frameCounts.lifecycle += 1;
      handleLifecycleAccumulatorReset(ev);
      refetchAndApply();
    };

    const onErrorFrame = (ev) => {
      _frameCounts.errorFrame += 1;
      // Named SSE event 'error' = backend crash frame (engine.js line 190).
      // Distinct from EventSource's onerror (transport-level).
      let payload = null;
      try { payload = JSON.parse(ev.data); } catch { /* benign */ }
      useStore.setState((state) => {
        state.sim.crashError = {
          message:   payload?.message ?? 'Backend sim crash',
          code:      payload?.code ?? 'TICK_CRASH',
          seed:      state.sim.seed,
          week:      state.sim.week,
          dayInWeek: state.sim.dayInWeek,
          tick:      state.sim.tick,
        };
        state.sim.running = false;
        state.sim.paused  = false;
      });
    };

    const onResync = (ev) => {
      _frameCounts.resync += 1;
      let reason = '';
      try { reason = JSON.parse(ev.data)?.reason ?? ''; } catch { /* benign */ }
      // eslint-disable-next-line no-console
      console.info('[risk-engine] resync — refetched snapshot; reason:', reason);
      refetchAndApply();
    };

    // Backend-listener event frames (2026-05-23 — closes the per-tick UI
    // fidelity gap from D.3b smoke). Three new SSE event types:
    //   - `var_update`   (risk listener, cadence ~1Hz wall-clock) → VaR cards,
    //                    Credit Dashboard, sticky-bar alerts, riskLog panel
    //   - `conc_update`  (analytics listener, same cadence)       → Concentration card
    //   - `orders_update`(portfolio matcher, on fill — sparse)    → LmtQueue,
    //                    PositionMonitor, cash/realizedPnL displays
    // Each frame carries a sub-tree extracted via current() on the backend;
    // the merge here mirrors applySimSnapshot's Object.assign approach so
    // frontend-only fields (alertPopupOpen, chartIds, etc.) survive untouched.
    const onVarUpdate = (ev) => {
      _frameCounts.var_update += 1;
      try {
        const data = JSON.parse(ev.data);
        useStore.setState((state) => {
          if (data.cache  && typeof data.cache  === 'object') Object.assign(state.cache,  data.cache);
          if (data.sim    && typeof data.sim    === 'object') Object.assign(state.sim,    data.sim);
          if (data.params && typeof data.params === 'object') Object.assign(state.params, data.params);
        });
      } catch (err) {
        // eslint-disable-next-line no-console
        console.warn('[risk-engine] var_update frame parse failed:', err);
      }
    };

    const onConcUpdate = (ev) => {
      _frameCounts.conc_update += 1;
      try {
        const data = JSON.parse(ev.data);
        useStore.setState((state) => {
          if (data.cache && typeof data.cache === 'object') Object.assign(state.cache, data.cache);
        });
      } catch (err) {
        // eslint-disable-next-line no-console
        console.warn('[risk-engine] conc_update frame parse failed:', err);
      }
    };

    const onOrdersUpdate = (ev) => {
      _frameCounts.orders_update += 1;
      try {
        const data = JSON.parse(ev.data);
        const s = data?.state;
        if (!s) return;
        useStore.setState((state) => {
          // Positions replaced wholesale — backend is authoritative for the
          // array shape post-fill (same precedent as applySimSnapshot).
          if (Array.isArray(s.positions))                state.positions = s.positions;
          if (s.sim    && typeof s.sim    === 'object')  Object.assign(state.sim,    s.sim);
          if (s.params && typeof s.params === 'object')  Object.assign(state.params, s.params);
        });
      } catch (err) {
        // eslint-disable-next-line no-console
        console.warn('[risk-engine] orders_update frame parse failed:', err);
      }
    };

    // Slice 29 (2026-05-28): risk user-action emits from the 2 D.2 risk routes
    // (markRiskLogEntryAddressed + snapshotCreditAck) — backend wire contract
    // mirrors orders_update (event-style header + state sub-tree) with risk
    // sim fields (riskLog, smoothedCredit, clAckSnapshot, clAck/clDayWarnedToday).
    // Source 'userAction'; actions 'riskLogAddressed' / 'creditAcked'; fill
    // always null (no share movement). Ring-buffered + replay-eligible (rare
    // meaningful events benefit from Last-Event-ID replay).
    const onRiskUpdate = (ev) => {
      _frameCounts.risk_update += 1;
      try {
        const data = JSON.parse(ev.data);
        const s = data?.state;
        if (!s) return;
        useStore.setState((state) => {
          if (s.sim && typeof s.sim === 'object') Object.assign(state.sim, s.sim);
        });
      } catch (err) {
        // eslint-disable-next-line no-console
        console.warn('[risk-engine] risk_update frame parse failed:', err);
      }
    };

    // `day_update` (2026-06-17 Fix 3): per-day day-close state the engine's
    // day_boundary frame can't carry (it's queued before the portfolio +
    // analytics listeners run). Emitted once per simulated day by the analytics
    // day_boundary handler (last in the dispatch chain), after lockPortLogDay
    // has pushed today's annual-performance points + portLog row. Carries
    // sim.{annualPortPath, annualCreditPath, day, week, dayInWeek, portLog} +
    // cache.perfMetrics. Object.assign mirrors applySimSnapshot / var_update so
    // frontend-only fields survive. Drives:
    //   - AnnualPerfChart (sim.annualPortPath / annualCreditPath) — Annual
    //     Performance + Credit Limit charts now plot live as the sim advances.
    //   - AppHeader "Day N of 252" + MetricCards Sim-Day label (sim.day).
    //   - PortLog (sim.portLog) — SHARED ROOT CAUSE with Agent 4.
    const onDayUpdate = (ev) => {
      _frameCounts.day_update += 1;
      try {
        const data = JSON.parse(ev.data);
        useStore.setState((state) => {
          if (data.sim && typeof data.sim === 'object') {
            // Replace the annual paths + portLog wholesale (backend is
            // authoritative for their array shape, like applySimSnapshot's
            // positions replace) and merge the scalar counters.
            Object.assign(state.sim, data.sim);
          }
          if (data.cache && typeof data.cache === 'object') {
            Object.assign(state.cache, data.cache);
          }
        });
      } catch (err) {
        // eslint-disable-next-line no-console
        console.warn('[risk-engine] day_update frame parse failed:', err);
      }
    };

    const unsubscribe = subscribeEventSource({
      tick:          onTick,
      day_boundary:  onDayBoundary,
      lifecycle:     onLifecycle,
      error:         onErrorFrame,
      resync:        onResync,
      var_update:    onVarUpdate,
      conc_update:   onConcUpdate,
      orders_update: onOrdersUpdate,
      risk_update:   onRiskUpdate,
      day_update:    onDayUpdate,
    });

    return () => {
      // `cancelled` guards in-flight `refetchAndApply` awaits (lifecycle +
      // resync handlers). The singleton's `unsubscribe()` removes our
      // closures from the stream's listener registry; the underlying
      // EventSource stays open for other subscribers (StrictMode dev
      // double-mount, future re-subscribes).
      cancelled = true;
      unsubscribe();
    };
  }, []);

  // Effect 2 — visibility-pauseOnHide handler. Now async (REST roundtrip).
  useEffect(() => {
    if (!pauseOnHide) return;
    const onVis = async () => {
      if (!document.hidden) return;
      const { sim, sessionId, applySimSnapshot } = useStore.getState();
      if (!sim.running || !sessionId) return;
      try {
        const snap = await simApi.pause(sessionId);
        applySimSnapshot(snap);
      } catch (err) {
        // eslint-disable-next-line no-console
        console.warn('[risk-engine] pause-on-hide failed:', err);
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [pauseOnHide]);
}
