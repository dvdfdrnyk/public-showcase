// Beta 6 lines 1583-1638 (markup) + initChart (line 5848) + per-tick
// extendTraces (line 5975) + _buildOHLCTrace (line 5753) +
// _switchChart1ToLine / _switchChart1ToOHLC (lines 5769-5798).
//
// Two traces from mount: portfolio MV (line) + benchmark (dashed grey).
// Trace 0 swaps shape (scatter ↔ candlestick) when params.chartMode flips.
//
// Per-tick redraws subscribe to the store via `rafThrottledSubscribe` OUTSIDE
// React (design rule: "subscribe outside React for per-tick charts"). At 100×
// speed setState fires every 10 ms; rAF coalesces multiple ticks per
// animation frame into one batched callback so Plotly does at most ~60 redraws
// per wall-clock second regardless of tick rate (measurement 2026-05-21:
// pre-throttle Plotly cost was ~80% of main-thread CPU at 50 positions /
// speed=10).
//   - Line mode  → this view is READ-ONLY over the accumulator (App root /
//                  useSimulation.onTick is the single writer — see the
//                  tab-away-gap note on accRef below). It collects the
//                  just-arrived (xIdx, mv) + (xIdx, benchPrice) points from the
//                  batch. Threshold-triggered Plotly mutation: below 1500
//                  accumulator points AND not zoomed → Plotly.extendTraces
//                  with just the new points (cheap incremental append, same
//                  per-redraw cost as the pre-decimation path). Above the
//                  threshold OR zoomed → Plotly.react with the LTTB-decimated
//                  default view (or full-fidelity sliceRange of the zoomed
//                  range). Bounded per-drain cost once in LTTB mode regardless
//                  of further accumulator growth. 2026-05-25 decimation slice
//                  caps the unbounded Plotly.extendTraces growth that caused
//                  per-redraw cost to scale linearly with intra-week trace
//                  length. See `lib/utils/decimateTrace.js`.
//   - OHLC mode  → Plotly.react with a freshly-built candlestick trace
//                  using only the latest state in the batch (Beta 6 line 5973
//                  — same approach; the OHLC tick buffer is small so a full
//                  react is acceptable). Untouched by the decimation slice.
// Mode flips, benchmark toggles, sim resets, and week boundaries all rebuild
// the trace pair via Plotly.react. The lastMode / lastBenchOn refs detect
// param transitions across batches; an in-batch structural change is
// processed using the state at the structural-event index and discards
// pre-event states (which would have been wiped anyway).

import { useEffect, useRef, useState } from 'react';
import { useStore, subscribeTick } from '../../store/index.js';
import { loadPlotly } from '../../lib/utils/plotly-loader.js';
import { rafThrottledSubscribe } from '../../lib/utils/rafThrottledSubscribe.js';
import {
  lttb,
  sliceRange,
  PORTFOLIO_CHART_LTTB_BUCKETS,
} from '../../lib/utils/decimateTrace.js';
import { ProfilerWrap } from '../../lib/profile/reconcilerAttribution.jsx';
import PortfolioChartGearPopup from './PortfolioChartGearPopup.jsx';

const TICKS_PER_DAY_1MIN = 390;
const TICKS_PER_DAY_5SEC = 4680;
const ticksPerDay = (tickSize) => tickSize === 5 ? TICKS_PER_DAY_5SEC : TICKS_PER_DAY_1MIN;

// Slice 4 (2026-05-25 night-2) speed-aware Hz cap for chart redraws. Cap
// tightens as sim speed rises so high-speed scrub doesn't bury the main
// thread in Plotly redraws while normal-speed playback stays smooth.
//
//   speed=1   →  50 → clamped to 100ms (10 Hz)  → no effective cap at 1 Hz tick rate
//   speed=5   → 250ms                            (4 Hz, original Slice's default)
//   speed=10  → 500ms                            (2 Hz, 5 ticks per redraw)
//   speed=20+ → clamped to 1000ms                (1 Hz, max coalescing for fast scrub)
//
// Inlined per-call-site (not lifted to a shared helper) so PortfolioChart
// and PositionPathsGrid can diverge later per option B reverse-if from
// the Slice 4 discuss-phase (asymmetric: PortfolioChart at 2 Hz steady
// state, PositionPathsGrid at 1 Hz to absorb the 50-cell expansion cost).
const PORTFOLIO_CHART_HZ_CAP_MIN_MS = 100;
const PORTFOLIO_CHART_HZ_CAP_MAX_MS = 1000;
const PORTFOLIO_CHART_HZ_CAP_PER_SPEED_MS = 50;
const getPortfolioChartHzCap = () => {
  const speed = useStore.getState().params.speed;
  return Math.max(
    PORTFOLIO_CHART_HZ_CAP_MIN_MS,
    Math.min(PORTFOLIO_CHART_HZ_CAP_MAX_MS, speed * PORTFOLIO_CHART_HZ_CAP_PER_SPEED_MS)
  );
};

function buildLayout(tpd) {
  const ticksPerWeek = tpd * 5;
  return {
    paper_bgcolor: 'transparent',
    plot_bgcolor:  '#0c0c0c',
    margin: { t: 8, r: 8, b: 36, l: 58 },
    xaxis: {
      color: '#444', gridcolor: '#181818', linecolor: '#2a2a2a',
      tickfont: { size: 9, color: '#555', family: 'Arial' },
      type: 'linear', range: [0, ticksPerWeek],
      tickvals: [0, tpd, 2 * tpd, 3 * tpd, 4 * tpd],
      ticktext: ['Day 1', 'Day 2', 'Day 3', 'Day 4', 'Day 5'],
      rangeslider: { visible: false },   // candlestick default has one
    },
    yaxis: {
      color: '#444', gridcolor: '#181818', linecolor: '#2a2a2a',
      tickfont: { size: 9, color: '#555', family: 'Arial' },
      tickprefix: '$',
    },
    font: { family: 'Arial', color: '#666' },
    hovermode: 'x unified',
    hoverlabel: {
      bgcolor: '#111', bordercolor: '#333',
      font: { size: 10, color: '#ccc', family: 'Arial' },
    },
    showlegend: false,
  };
}

function buildBenchTrace(benchPath, visible) {
  return {
    x: benchPath.map(p => p.x),
    y: benchPath.map(p => p.y),
    type: 'scatter', mode: 'lines',
    name: 'Benchmark',
    line: { color: '#aaaaaa', width: 1.5, dash: 'dash' },
    visible: visible ? true : 'legendonly',
    hovertemplate: '<b>Benchmark</b><br>$%{y:,.0f}<extra></extra>',
  };
}

function buildLineTrace() {
  return {
    x: [], y: [],
    type: 'scatter', mode: 'lines',
    name: 'Portfolio',
    line: { color: '#fff', width: 1.5 },
    hovertemplate: '<b>Portfolio</b><br>$%{y:,.0f}<extra></extra>',
  };
}

// Beta 6 line 5753 — concat of committed-day candles + intraday tick buffer.
function buildOHLCTrace(sim) {
  const { ohlcDays, ohlcTicks } = sim;
  return {
    type: 'candlestick',
    x:     [...ohlcDays.x,     ...ohlcTicks.x],
    open:  [...ohlcDays.open,  ...ohlcTicks.open],
    high:  [...ohlcDays.high,  ...ohlcTicks.high],
    low:   [...ohlcDays.low,   ...ohlcTicks.low],
    close: [...ohlcDays.close, ...ohlcTicks.close],
    increasing: { line: { color: '#16a34a' }, fillcolor: '#16a34a' },
    decreasing: { line: { color: '#dc2626' }, fillcolor: '#dc2626' },
    name: 'Portfolio',
    hoverinfo: 'x+open+high+low+close',
  };
}

// Stable DOM id for the portfolio chart container — the Export PDF pipeline
// looks this up via cache.chartIds.portfolio.
const PORTFOLIO_CHART_DOM_ID = 'pdf-chart-portfolio';

export default function PortfolioChart() {
  const ref          = useRef(null);
  const lastTick     = useRef(-1);
  const lastWeek     = useRef(1);
  const lastMode     = useRef(null);    // 'line' | 'ohlc' — set on first init
  const lastBenchOn  = useRef(false);

  // Decimation accumulators (line mode only). Hold the full per-tick history
  // for the current intra-week trace so zoom-in can show every actual tick
  // within the zoomed range (Q1 corrected principle 2026-05-25: zoom-IN must
  // show all data points in the zoomed range, not the LTTB-decimated bucket
  // points). OHLC mode does NOT use these — OHLC reads from sim.ohlcDays +
  // sim.ohlcTicks in the store directly per buildOHLCTrace().
  //
  // TAB-NAV / TAB-AWAY PERSISTENCE: these accumulators are ALIASES of the
  // store-resident line buffers (xs/ys/benchXs/benchYs), wired up in the init
  // effect below. They live in the store (off the immer tree) so the data
  // OUTLIVES this component across a DashboardTab unmount.
  //
  // SINGLE-WRITER (2026-06-18 tab-away gap fix): App root
  // (useSimulation.onTick) is now the ONLY writer + owns the structural clears.
  // This component is READ-ONLY over the buffers — it rehydrates from them on
  // mount and extends the Plotly trace with the just-arrived points, but never
  // pushes/clears. That is what makes the fix work: App root is mounted for the
  // whole session, so ticks that land while the user is on another tab (this
  // component unmounted) are still captured; on return the rehydrate is
  // CONTINUOUS instead of a straight line across the away-period gap.
  const accRef         = useRef({ xs: [], ys: [] });   // trace 0 (portfolio MV)
  const benchAccRef    = useRef({ xs: [], ys: [] });   // trace 1 (benchmark)
  const isZoomedRef    = useRef(false);
  const zoomRangeRef   = useRef(null);                  // { x0, x1 } when zoomed

  // Selector narrowing (Slice 5 / sixteenth follow-up): React render path
  // reads only lifecycle / user-action / day_boundary-paced fields, never
  // per-tick fields. Whole-slice useStore(s => s.sim) + useStore(s => s.params)
  // subscriptions returned new refs on every onTick (4.63 Hz) + onVarUpdate
  // (0.46 Hz) + onDayBoundary, forcing this component onto the per-tick
  // commit cadence (5.11 Hz observed). Per-tick UI work runs via the
  // imperative Plotly path in the useEffect below (subscribeTick + rAF
  // helper); the React component does NOT need to re-render per tick.
  // Narrowing to primitive selectors lets Zustand's default Object.is
  // bail-out skip re-render on unchanged values.
  const portfolioName = useStore(s => s.params.portfolioName);
  const simMode       = useStore(s => s.params.simMode);
  const running       = useStore(s => s.sim.running);
  const paused        = useStore(s => s.sim.paused);
  const week          = useStore(s => s.sim.week);
  const dayInWeek     = useStore(s => s.sim.dayInWeek);
  const btDates       = useStore(s => s.sim.btDates);
  const btDayIdx      = useStore(s => s.sim.btDayIdx);
  const isActive      = running || paused;

  const dayLbl = !isActive ? '—'
    : simMode === 'backtest'
      ? `Backtest · ${btDates?.[btDayIdx] ?? `Day ${btDayIdx + 1}`}`
      : `Week ${week} · Day ${dayInWeek}`;

  const [gearOpen, setGearOpen] = useState(false);

  // Outside-click closes the gear popup (Beta 6 line 5162 — document-level
  // click handler attached only while the popup is open).
  useEffect(() => {
    if (!gearOpen) return;
    const onDocClick = () => setGearOpen(false);
    // Defer one frame so the click that opened the popup doesn't immediately close it.
    const id = setTimeout(() => document.addEventListener('click', onDocClick), 0);
    return () => {
      clearTimeout(id);
      document.removeEventListener('click', onDocClick);
    };
  }, [gearOpen]);

  // Mount Plotly once and wire a store subscription for per-tick + mode/
  // benchmark transitions. Plotly is dynamically imported so the chunk doesn't
  // bloat first-paint JS — subscriber registration is delayed until the import
  // resolves.
  useEffect(() => {
    if (!ref.current) return;
    const el = ref.current;

    let cancelled = false;
    let plotly = null;
    let unsub = null;

    // Guard flag — true during our own Plotly.react / Plotly.newPlot calls so
    // the plotly_relayout handler can distinguish programmatic axis updates
    // from real user-initiated zoom gestures. Without this, every Plotly.react
    // would re-fire the relayout handler in an infinite loop.
    let programmaticUpdate = false;

    // Threshold-triggered state (Q5 γ pivot 2026-05-25, post-measurement):
    // Below 1500 accumulator points AND not zoomed → extendTraces (cheap
    // incremental append, matches pre-decimation per-redraw cost). Once
    // accumulator crosses the threshold OR user zooms in → switch to
    // Plotly.react with LTTB-decimated / sliceRange view (bounded ~150ms
    // per drain regardless of further accumulator growth). Once in LTTB
    // mode, STAY there until the next structural reset (week boundary,
    // session end, mode flip) — simpler than tracking transitions back
    // and the edge case (zoom at low N then unzoom) is rare.
    //
    // Why the pivot from Q5 β (always Plotly.react) to Q5 γ:
    //   Post-implementation measurement at speed=10, Day 4 mid-week,
    //   accumulator ~14,000 points (LTTB → 1500):
    //     Pre-decimation baseline: 246.8 ms/sec Plotly (~124 ms/drain)
    //     Q5 β post-decimation:    300.5 ms/sec Plotly (~153 ms/drain)
    //   Plotly.react with 1500 points is more expensive than extendTraces
    //   appending to a ~14k-point trace at this N. The β path only wins
    //   at N > ~18,000 (extrapolated). At typical Day 1-4 N, β regresses.
    //   γ avoids the regression by keeping extendTraces below the threshold.
    let inLTTBMode = false;

    // Helpers (closure-scoped to keep refs + Plotly + el captured cleanly).
    //
    // SINGLE-WRITER (2026-06-18 tab-away gap fix): accRef/benchAccRef still alias
    // the store's line-accumulator arrays, but this view is now READ-ONLY — App
    // root (useSimulation.onTick) is the sole writer and owns the structural
    // clears (`started` lifecycle + week boundary). The old
    // clearPortfolioAccumulator / seedBenchAccumulator helpers are therefore
    // gone: the reset block below only rebuilds the Plotly canvas (empty for
    // line mode, so it stays in lockstep with the App-root-cleared buffer), the
    // per-tick loop only READS the just-arrived points to extendTraces, and
    // applyLineViewFull reads the buffer for the LTTB / zoomed full-rebuild path.
    const applyLineViewFull = (benchmarkOn, tickSize) => {
      // Plotly.react full rebuild from the accumulator. View is the
      // LTTB-decimated default OR the full-fidelity sliceRange when the user
      // is zoomed in. Called when transitioning into LTTB mode (threshold
      // cross OR zoom-in) and on every subsequent drain while in LTTB mode.
      const acc      = accRef.current;
      const benchAcc = benchAccRef.current;
      let portfolioView, benchView;
      if (isZoomedRef.current && zoomRangeRef.current) {
        const { x0, x1 } = zoomRangeRef.current;
        portfolioView = sliceRange(acc.xs, acc.ys, x0, x1);
        benchView     = sliceRange(benchAcc.xs, benchAcc.ys, x0, x1);
      } else {
        portfolioView = lttb(acc.xs, acc.ys, PORTFOLIO_CHART_LTTB_BUCKETS);
        benchView     = lttb(benchAcc.xs, benchAcc.ys, PORTFOLIO_CHART_LTTB_BUCKETS);
      }
      const trace0 = { ...buildLineTrace(),
                       x: portfolioView.xs, y: portfolioView.ys };
      const trace1 = { ...buildBenchTrace([], benchmarkOn),
                       x: benchView.xs,     y: benchView.ys };
      programmaticUpdate = true;
      plotly.react(el, [trace0, trace1], buildLayout(ticksPerDay(tickSize)));
      programmaticUpdate = false;
    };

    loadPlotly().then(Plotly => {
      if (cancelled) return;
      plotly = Plotly;

      const initial = useStore.getState();
      const tpd     = ticksPerDay(initial.params.tickSize);
      const mode    = initial.params.chartMode;
      const benchOn = initial.params.benchmarkOn;

      // TAB-NAV PERSISTENCE (2026-06-17): alias the local accumulator refs to
      // the store-resident line accumulator arrays so per-tick appends (and
      // the structural-reset clears below) write to a buffer that OUTLIVES
      // this component. On a fresh sim this buffer is empty; on a remount after
      // a tab switch it already holds the full pre-switch line-mode history.
      // The accumulator lives off the immer state tree (module-level in
      // simSlice.js) so in-place pushes don't trip immer's freeze or re-enter
      // Zustand fan-out — reached via getLinePath() (see simSlice rationale).
      const linePath      = initial.getLinePath();
      accRef.current      = { xs: linePath.xs,      ys: linePath.ys };
      benchAccRef.current = { xs: linePath.benchXs, ys: linePath.benchYs };

      // Rehydrate the line-mode trace from whatever history already lives in
      // the store. If we're remounting mid-session with accumulated points,
      // build trace 0 from them (LTTB-decimated if it's already large) so the
      // curve reappears CONTINUOUS instead of resetting to empty. OHLC mode
      // is unchanged — buildOHLCTrace already rehydrates from sim.ohlcDays/
      // sim.ohlcTicks. A fresh sim (empty accumulator) renders an empty line
      // trace exactly as before.
      let trace0;
      if (mode === 'ohlc') {
        trace0 = buildOHLCTrace(initial.sim);
      } else if (accRef.current.xs.length > 0) {
        const view = accRef.current.xs.length > PORTFOLIO_CHART_LTTB_BUCKETS
          ? lttb(accRef.current.xs, accRef.current.ys, PORTFOLIO_CHART_LTTB_BUCKETS)
          : { xs: accRef.current.xs.slice(), ys: accRef.current.ys.slice() };
        trace0 = { ...buildLineTrace(), x: view.xs, y: view.ys };
      } else {
        trace0 = buildLineTrace();
      }
      // Benchmark rehydration. Line mode rehydrates from the App-root-maintained
      // bench accumulator (the single source of truth for the live bench series,
      // so a remount after a tab switch shows the away-period bench too, in
      // lockstep with trace 0). OHLC mode keeps the backend's sim.benchPath
      // (OHLC doesn't drive the line accumulator).
      let trace1;
      if (mode === 'line' && benchAccRef.current.xs.length > 0) {
        const bview = benchAccRef.current.xs.length > PORTFOLIO_CHART_LTTB_BUCKETS
          ? lttb(benchAccRef.current.xs, benchAccRef.current.ys, PORTFOLIO_CHART_LTTB_BUCKETS)
          : { xs: benchAccRef.current.xs.slice(), ys: benchAccRef.current.ys.slice() };
        trace1 = { ...buildBenchTrace([], benchOn), x: bview.xs, y: bview.ys };
      } else {
        trace1 = buildBenchTrace(initial.sim.benchPath, benchOn);
      }

      programmaticUpdate = true;
      Plotly.newPlot(el, [trace0, trace1], buildLayout(tpd),
        { displayModeBar: false, responsive: true });
      programmaticUpdate = false;

      // Register chart id with the export pipeline AFTER newPlot completes —
      // registering earlier would mark the chart "ready" before Plotly has
      // drawn anything, causing Plotly.toImage to silently return a blank
      // PNG during a pending PDF export (Refactor v1 chart-id registry).
      useStore.getState().registerChartId('portfolio', PORTFOLIO_CHART_DOM_ID);

      lastWeek.current    = initial.sim.week;
      lastMode.current    = mode;
      lastBenchOn.current = benchOn;

      // SINGLE-WRITER (2026-06-18 tab-away gap fix): two init paths.
      //
      //   REMOUNT MID-SESSION (line mode, accumulator already populated by App
      //   root) — DO NOT touch the buffer: it holds the full pre-switch history
      //   (INCLUDING ticks captured while this component was unmounted on
      //   another tab), which we just rehydrated the trace from. Set lastTick to
      //   the last stored tick + flip inLTTBMode if the buffer is already large,
      //   so the next live drain extends CONTINUOUSLY from where the buffer is
      //   (no gap, no reset).
      //
      //   FRESH MOUNT (empty accumulator) — just start from tick -1 so the first
      //   tick draws. App root owns the structural clear (the `started`
      //   lifecycle reset) + feeds both series per-tick, so this view no longer
      //   clears/seeds the buffer here.
      const hasHistory = mode === 'line' && accRef.current.xs.length > 0;
      if (hasHistory) {
        lastTick.current = initial.sim.tick;
        if (accRef.current.xs.length > PORTFOLIO_CHART_LTTB_BUCKETS) {
          inLTTBMode = true;
        }
      } else {
        lastTick.current = -1;
      }
      isZoomedRef.current  = false;
      zoomRangeRef.current = null;

      // Attach plotly_relayout listener for zoom-in / zoom-reset detection.
      // - User drag-zoom: event has xaxis.range[0] + xaxis.range[1] → flip
      //   into "zoomed" state, force LTTB mode (Plotly.react path), swap
      //   Plotly trace for the full-fidelity sliceRange of the zoomed range.
      // - User double-click / autoscale: event has xaxis.autorange === true
      //   → flip back to "not zoomed". Stay in LTTB mode (simpler than
      //   tracking transition back to extendTraces); applyLineViewFull
      //   returns to LTTB-decimated default view.
      // - OHLC mode: handler is no-op (line-mode accumulators are inert).
      //   Plotly's built-in zoom continues to work on the OHLC trace
      //   visually, but our handler doesn't try to swap data — OHLC's
      //   buildOHLCTrace already shows all candles within the visible range.
      const onRelayout = (event) => {
        if (programmaticUpdate) return;
        if (lastMode.current !== 'line') return;
        const x0 = event['xaxis.range[0]'];
        const x1 = event['xaxis.range[1]'];
        if (x0 !== undefined && x1 !== undefined) {
          isZoomedRef.current  = true;
          zoomRangeRef.current = { x0: Number(x0), x1: Number(x1) };
          inLTTBMode = true;
          const params = useStore.getState().params;
          applyLineViewFull(params.benchmarkOn, params.tickSize);
          return;
        }
        if (event['xaxis.autorange'] === true) {
          isZoomedRef.current  = false;
          zoomRangeRef.current = null;
          const params = useStore.getState().params;
          applyLineViewFull(params.benchmarkOn, params.tickSize);
        }
      };
      el.on('plotly_relayout', onRelayout);

      // Batched callback — see rafThrottledSubscribe.js. `batch` is
      // TickPayload[] (Slice C 2026-05-24: was State[] from useStore.subscribe;
      // now sourced from the tick-subscriber registry's `subscribeTick` so
      // this chart no longer participates in Zustand setState fan-out — see
      // store/index.js "Tick-subscriber registry" header for the rationale).
      // Each payload has the same {sim, cache, positions, params} slice shape
      // as before, so field access patterns (`s.sim.tick`, `s.cache.mv`)
      // carry verbatim. Algorithm:
      //   1. Scan for the LAST structural reset in the batch (session-end,
      //      mode change, week boundary). Pre-reset states are discarded
      //      (the reset would have wiped them anyway). Process the reset
      //      using state[resetIdx]; clear + re-seed line accumulators.
      //   2. Apply bench-toggle restyle if the end-state's bench flag differs
      //      from lastBenchOn (only when no structural reset, which would
      //      have already refreshed the bench trace via buildBenchTrace).
      //   3. Per-tick append for states AFTER the structural reset (or for
      //      the whole batch if no reset):
      //        OHLC mode → Plotly.react with only the latest state's data
      //                    (reads sim.ohlcDays + sim.ohlcTicks from store).
      //        Line mode → push (xIdx, mv) onto accRef + (xIdx, benchPrice)
      //                    onto benchAccRef. Threshold-triggered Plotly
      //                    mutation: below 1500 accumulator points + not
      //                    zoomed → Plotly.extendTraces (cheap incremental,
      //                    matches pre-decimation cost). Above threshold OR
      //                    zoomed → applyLineViewFull (Plotly.react with
      //                    LTTB / sliceRange). 2026-05-25 Q5=γ pivot post-
      //                    measurement; see lib/utils/decimateTrace.js
      //                    header + inLTTBMode comment block.
      unsub = rafThrottledSubscribe(subscribeTick, (batch) => {
        // (Slice 4 speed-aware cap passed at the bottom of this call;
        // the helper invokes it per drain attempt to compute the current cap.)
        // ── 1. Find the last structural reset in the batch ──────────────
        let resetIdx = -1;
        let prevMode = lastMode.current;
        let prevWeek = lastWeek.current;
        let prevSessionActive = lastTick.current >= 0;

        for (let i = 0; i < batch.length; i++) {
          const s = batch[i];
          const sActive = s.sim.running || s.sim.paused;

          // (A) Session-end: was ticking, now isn't.
          if (!sActive && prevSessionActive) {
            resetIdx = i;
            prevSessionActive = false;
          } else if (sActive && !prevSessionActive) {
            // Session-start: first activation. Doesn't trigger a reset (the
            // trace is already empty/historical); subsequent per-tick code
            // will start appending.
            prevSessionActive = true;
          }

          // (B) Mode change.
          if (s.params.chartMode !== prevMode) {
            resetIdx = i;
            prevMode = s.params.chartMode;
          }

          // (D) Week change.
          if (s.sim.week !== prevWeek) {
            resetIdx = i;
            prevWeek = s.sim.week;
          }
        }

        // ── 2. Apply structural reset (VISUAL only) ──────────────────────
        // App root owns the accumulator DATA — it already cleared the store
        // buffers on the `started` / week-boundary frame that triggered this
        // reset. This block only rebuilds the Plotly canvas. For line mode BOTH
        // traces start EMPTY so the canvas stays in lockstep with the (cleared,
        // then App-root-refilled) buffer — the post-reset per-tick loop below
        // re-extends from the just-arrived points. OHLC rebuilds from
        // sim.ohlcDays/ohlcTicks + sim.benchPath as before.
        let startProcessFrom = 0;
        if (resetIdx >= 0) {
          const s = batch[resetIdx];
          const isOhlc = s.params.chartMode === 'ohlc';
          programmaticUpdate = true;
          Plotly.react(el,
            [isOhlc ? buildOHLCTrace(s.sim) : buildLineTrace(),
             isOhlc ? buildBenchTrace(s.sim.benchPath, s.params.benchmarkOn)
                    : buildBenchTrace([], s.params.benchmarkOn)],
            buildLayout(ticksPerDay(s.params.tickSize)));
          programmaticUpdate = false;
          lastTick.current    = -1;
          lastMode.current    = s.params.chartMode;
          lastWeek.current    = s.sim.week;
          lastBenchOn.current = s.params.benchmarkOn;
          startProcessFrom    = resetIdx + 1;
          isZoomedRef.current  = false;
          zoomRangeRef.current = null;
          // Exit LTTB mode — the buffer is freshly cleared, so subsequent drains
          // use cheap extendTraces until the threshold is re-crossed this week.
          inLTTBMode = false;
        }

        // ── 3. Bench-toggle restyle (cheap; only when no structural reset) ─
        const endState   = batch[batch.length - 1];
        const benchOnCur = endState.params.benchmarkOn;
        if (resetIdx < 0 && benchOnCur !== lastBenchOn.current) {
          Plotly.restyle(el, { visible: benchOnCur ? true : 'legendonly' }, [1]);
          lastBenchOn.current = benchOnCur;
        }

        // ── 4. Per-tick append (states AFTER the structural reset) ───────
        if (startProcessFrom >= batch.length) return;

        const modeCur = endState.params.chartMode;

        if (modeCur === 'ohlc') {
          // OHLC — Plotly.react rebuilds the trace from state, so only the
          // latest state matters. Skip if tick hasn't advanced or no MV yet.
          const latest = endState;
          if (!(latest.sim.running || latest.sim.paused)) return;
          const tick = latest.sim.tick;
          const mv   = latest.cache.mv;
          if (tick === lastTick.current || mv == null) return;

          Plotly.react(el,
            [buildOHLCTrace(latest.sim),
             buildBenchTrace(latest.sim.benchPath, latest.params.benchmarkOn)],
            buildLayout(ticksPerDay(latest.params.tickSize)));
          lastTick.current = tick;
        } else {
          // Line mode — append all advancing (xIdx, mv) pairs from
          // post-reset batch states to the JS accumulators. Then either:
          //   - extendTraces with just the new points (BELOW threshold,
          //     not zoomed — cheap incremental append, matches the
          //     pre-decimation per-redraw cost), OR
          //   - applyLineViewFull (ABOVE threshold OR zoomed — Plotly.react
          //     with LTTB-decimated / sliceRange view, bounded per-drain
          //     cost regardless of further accumulator growth).
          //
          // Q5 = γ threshold-triggered (2026-05-25 pivot from initial β
          // choice). Pre-pivot β measurement at speed=10 / Day 4 showed
          // Plotly.react with 1500 points (~153 ms/drain) was MORE
          // expensive than pre-decimation extendTraces at the same N
          // (~124 ms/drain) — see Q5 β comment block on inLTTBMode above
          // for the data. γ keeps extendTraces below the threshold so
          // there's no regression at low/mid N, then transitions to
          // Plotly.react once the trace gets large enough that decimation
          // pays for itself.
          //
          // Zoom-in fidelity (Q1 corrected principle 2026-05-25): the
          // user zooming in fires plotly_relayout → onRelayout forces
          // LTTB mode + applyLineViewFull swaps Plotly's view to
          // sliceRange(accumulator, x0, x1) → every actual tick in the
          // zoomed range is rendered.
          const justAppendedXs      = [];
          const justAppendedYs      = [];
          const justAppendedBenchXs = [];
          const justAppendedBenchYs = [];
          for (let i = startProcessFrom; i < batch.length; i++) {
            const s = batch[i];
            if (!(s.sim.running || s.sim.paused)) continue;
            // Slice 25 (2026-05-27 — supersedes Slice 24's narrower skip):
            // xIdx comes from `s.xIdx` (authoritative, engine.js:124 computed
            // pre-tick-increment + paired with `data.tick = completedTick - 1`).
            // Flag-bearing payloads carry no xIdx and are NOT tick data:
            //   - isDayBoundary (useSimulation.js onDayBoundary) — structural
            //     event; dayInWeek/week updates flow through the reset block
            //     above. Skip per-tick append.
            //   - isStructural (store/index.js applySimSnapshot) — paused-
            //     state/lifecycle reconcile from REST snapshot. Skip per-tick
            //     append; structural-reset block handles any week change.
            // OHLC path (line ~475) doesn't have these skips yet — Slice 24's
            // Q2-B watchpoint still applies; defer to OHLC rework.
            if (s.isDayBoundary || s.isStructural) continue;
            const tick = s.sim.tick;
            const mv   = s.cache.mv;
            if (tick === lastTick.current || mv == null) continue;
            const xIdx = s.xIdx;
            // Accumulator append moved to App root (useSimulation.onTick) — the
            // single always-on writer (tab-away gap fix). This view is READ-ONLY
            // over accRef/benchAccRef; it only collects the just-arrived points
            // to extend the Plotly trace incrementally. Those points are
            // byte-identical to what App root appended this batch (same frames,
            // same gating), so the Plotly trace stays in lockstep with the
            // buffer that applyLineViewFull rebuilds from once in LTTB mode.
            justAppendedXs.push(xIdx);
            justAppendedYs.push(mv);
            if (s.params.benchmarkOn && s.sim.benchPrice != null) {
              justAppendedBenchXs.push(xIdx);
              justAppendedBenchYs.push(s.sim.benchPrice);
            }
            lastTick.current = tick;
          }
          if (justAppendedXs.length === 0) return;

          // Threshold-cross detection — flip into LTTB mode the first time
          // the accumulator grows past PORTFOLIO_CHART_LTTB_BUCKETS. Once
          // flipped, stay in LTTB mode until the next structural reset.
          if (!inLTTBMode &&
              accRef.current.xs.length > PORTFOLIO_CHART_LTTB_BUCKETS) {
            inLTTBMode = true;
          }

          if (inLTTBMode) {
            // Full rebuild with LTTB-decimated (or sliceRange if zoomed).
            applyLineViewFull(endState.params.benchmarkOn,
                              endState.params.tickSize);
          } else {
            // Below threshold + not zoomed: cheap incremental append.
            // Plotly's internal trace and the accumulator stay in lockstep
            // because extendTraces appends the SAME (xIdx, mv) pairs App root
            // just appended to the accumulator (same frames, same gating). When
            // the threshold flips, applyLineViewFull replaces Plotly's trace
            // wholesale from the accumulator — the full history is still there.
            programmaticUpdate = true;
            plotly.extendTraces(el, { x: [justAppendedXs], y: [justAppendedYs] }, [0]);
            programmaticUpdate = false;
            if (justAppendedBenchXs.length > 0) {
              programmaticUpdate = true;
              plotly.extendTraces(el,
                { x: [justAppendedBenchXs], y: [justAppendedBenchYs] }, [1]);
              programmaticUpdate = false;
            }
          }
        }
      }, getPortfolioChartHzCap);
    });

    return () => {
      cancelled = true;
      if (unsub) unsub.unsubscribe();
      if (plotly) plotly.purge(el);
      useStore.getState().unregisterChartId('portfolio');
    };
  }, []);

  return (
    <ProfilerWrap id="PortfolioChart">
    <div className="chart-box">
      <div className="chart-box-header" style={{ position: 'relative' }}>
        <span style={{
          fontFamily: 'var(--serif)', fontSize: 11, fontWeight: 600,
          color: 'var(--text)', letterSpacing: '.04em',
        }}>{portfolioName}</span>
        <span style={{ flex: 1 }} />
        <span className="chart-day-lbl" style={{ marginRight: 8 }}>{dayLbl}</span>
        <div style={{ position: 'relative' }}>
          <button
            type="button"
            className="btn-sm"
            title="Chart settings"
            style={{ fontSize: 13, padding: '.2rem .45rem', letterSpacing: 0 }}
            onClick={(e) => { e.stopPropagation(); setGearOpen(o => !o); }}
          >⚙</button>
          <PortfolioChartGearPopup open={gearOpen} onClose={() => setGearOpen(false)} />
        </div>
      </div>
      <div id={PORTFOLIO_CHART_DOM_ID} ref={ref} style={{ height: 200 }}>
        {!isActive && (
          <div className="chart-onboard" style={{ height: 200 }}>
            Configure your portfolio in Setup,<br />then press Run Simulation to begin.
          </div>
        )}
      </div>
    </div>
    </ProfilerWrap>
  );
}
