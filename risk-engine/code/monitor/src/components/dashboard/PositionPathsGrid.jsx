// Beta 6 lines 1640-1648 (markup) + S18 _createPosChartCell (line 5801).
// Per-position price-path grid, collapsible. Each cell mounts its own
// Plotly chart that uses the same rafThrottledSubscribe + batched-
// extendTraces pattern as PortfolioChart — bypasses React reconciliation
// at 100x speed and coalesces multiple ticks per animation frame.
//
// At 50 positions, 50 cells × 50 subscribers each fire per setState. rAF
// coalesces them all onto the same animation frame (all 50 callbacks run
// inside one rAF tick), and each callback issues at most one batched
// extendTraces call against its own Plotly cell.
//
// Plotly only mounts when the grid is open. Collapsed = zero overhead.

import { useEffect, useRef } from 'react';
import { useStore, subscribeTick, buildTickPayload } from '../../store/index.js';
import { darkLayout, PLOTLY_CONFIG } from '../../lib/utils/plotly-theme.js';
import { loadPlotly } from '../../lib/utils/plotly-loader.js';
import { rafThrottledSubscribe } from '../../lib/utils/rafThrottledSubscribe.js';
import { hzCappedSubscribe } from '../../lib/utils/hzCappedSubscribe.js';
import { writePositionPathCells } from '../../lib/utils/imperativeRowWriter.js';
import { DEFAULT_TICK_HZ_CAP_MS } from './TickContext.jsx';
import { ProfilerWrap } from '../../lib/profile/reconcilerAttribution.jsx';

// Stable DOM id helper — the Export PDF pipeline reads cache.chartIds[posId]
// to find each cell's chart node for Plotly.toImage.
const posChartDomId = (posId) => `pdf-chart-pos-${posId}`;

const TICKS_PER_DAY_1MIN = 390;
const TICKS_PER_DAY_5SEC = 4680;
const ticksPerDay = (tickSize) => tickSize === 5 ? TICKS_PER_DAY_5SEC : TICKS_PER_DAY_1MIN;

// Slice 4 (2026-05-25 night-2) speed-aware Hz cap. Same formula + bounds as
// PortfolioChart for now; per-instance constants let the two diverge later
// (option B reverse-if from the Slice 4 discuss-phase: PositionPathsGrid
// at 1 Hz to absorb the 50-cell-expansion cost while PortfolioChart stays
// at 2 Hz). At 50 cells, EACH cell creates its own rAF helper subscription,
// so the cap applies per-cell — total Plotly cost when grid is expanded
// scales with cells × cap-rate.
const POSITION_PATH_CHART_HZ_CAP_MIN_MS = 100;
const POSITION_PATH_CHART_HZ_CAP_MAX_MS = 1000;
const POSITION_PATH_CHART_HZ_CAP_PER_SPEED_MS = 50;
const getPositionPathChartHzCap = () => {
  const speed = useStore.getState().params.speed;
  return Math.max(
    POSITION_PATH_CHART_HZ_CAP_MIN_MS,
    Math.min(POSITION_PATH_CHART_HZ_CAP_MAX_MS, speed * POSITION_PATH_CHART_HZ_CAP_PER_SPEED_MS)
  );
};

function buildCellLayout(tpd) {
  return darkLayout({
    height: 70,
    margin: { t: 2, r: 4, b: 18, l: 38 },
    xaxis: {
      type: 'linear',
      range: [0, tpd * 5],
      showticklabels: false,
      showgrid: false,
      zeroline: false,
    },
    yaxis: {
      tickfont: { size: 8, color: '#666' },
      showgrid: false,
      tickprefix: '$',
    },
    hovermode: 'x',
  });
}

function PositionPathChart({ posIndex, posId }) {
  const ref = useRef(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    let lastTick = -1;
    let lastWeek = useStore.getState().sim.week;
    let lastSession = useStore.getState().sim.running || useStore.getState().sim.paused;

    let cancelled = false;
    let plotly = null;
    let unsub = null;

    loadPlotly().then(Plotly => {
      if (cancelled) return;
      plotly = Plotly;

      const initial = useStore.getState();
      const tpd0 = ticksPerDay(initial.params.tickSize);

      // Rehydrate from the store-resident per-position accumulator (maintained
      // by the grid's always-on subscriber) so a grid expanded mid-run shows the
      // FULL intra-week path instead of starting from the current tick.
      const acc = initial.getPosPaths().byId.get(posId);
      const hasHistory = !!acc && acc.xs.length > 0;

      Plotly.newPlot(el, [{
        x: hasHistory ? acc.xs.slice() : [],
        y: hasHistory ? acc.ys.slice() : [],
        type: 'scatter', mode: 'lines',
        line: { color: '#fff', width: 1 },
        hovertemplate: '$%{y:,.2f}<extra></extra>',
      }], buildCellLayout(tpd0), PLOTLY_CONFIG);

      // Register chart id with the export pipeline AFTER newPlot completes
      // so Plotly.toImage runs against an initialised chart (registering
      // earlier would silently capture a blank PNG mid-export).
      useStore.getState().registerChartId(posId, posChartDomId(posId));

      // Batched callback — see rafThrottledSubscribe.js. `batch` is
      // TickPayload[] (Slice C 2026-05-24: was State[] from useStore.subscribe;
      // now sourced from the tick-subscriber registry's `subscribeTick`).
      // Each payload has the same {sim, cache, positions, params} slice shape
      // as before; field access patterns carry verbatim. Algorithm mirrors
      // PortfolioChart's batched subscriber:
      //   1. Find the LAST structural reset in the batch (session-end OR
      //      week-boundary). Pre-reset states are discarded.
      //   2. Per-tick batched Plotly.extendTraces for states AFTER the
      //      reset, collecting all advancing (xIdx, price) pairs into one
      //      call. Preserves zoom data (no coalesced gaps).
      const handleBatch = (batch) => {
        if (!el.isConnected) return;

        // ── 1. Find the last structural reset ──────────────────────────
        let resetIdx     = -1;
        let prevSession  = lastSession;
        let prevWeek     = lastWeek;
        for (let i = 0; i < batch.length; i++) {
          const s = batch[i];
          const sActive = s.sim.running || s.sim.paused;
          // Session-end.
          if (prevSession && !sActive) {
            resetIdx = i;
          }
          prevSession = sActive;
          // Week change.
          if (s.sim.week !== prevWeek) {
            resetIdx = i;
            prevWeek = s.sim.week;
          }
        }

        // ── 2. Apply structural reset ──────────────────────────────────
        let startProcessFrom = 0;
        if (resetIdx >= 0) {
          const s = batch[resetIdx];
          Plotly.react(el, [{
            x: [], y: [],
            type: 'scatter', mode: 'lines',
            line: { color: '#fff', width: 1 },
          }], buildCellLayout(ticksPerDay(s.params.tickSize)));
          lastTick         = -1;
          lastWeek         = s.sim.week;
          lastSession      = s.sim.running || s.sim.paused;
          startProcessFrom = resetIdx + 1;
        }

        // ── 3. Per-tick batched extend ─────────────────────────────────
        const xs = [];
        const ys = [];
        for (let i = startProcessFrom; i < batch.length; i++) {
          const s = batch[i];
          const isSession = s.sim.running || s.sim.paused;
          lastSession = isSession;
          if (!isSession) continue;
          // Slice 25 (2026-05-27): skip flag-bearing payloads — see
          // PortfolioChart.jsx per-tick loop comment for the xIdx-direct
          // mechanism. isDayBoundary (useSimulation.onDayBoundary) +
          // isStructural (store/index.js applySimSnapshot) both signal
          // "no authoritative xIdx; this is a structural reconcile, not
          // tick data". xIdx is now read directly from the payload.
          if (s.isDayBoundary || s.isStructural) continue;
          const tick = s.sim.tick;
          if (tick === lastTick) continue;
          const px = s.sim.prices?.[posIndex];
          if (px == null) continue;
          const xIdx = s.xIdx;
          xs.push(xIdx);
          ys.push(px);
          lastTick = tick;
        }
        if (xs.length > 0) {
          Plotly.extendTraces(el, { x: [xs], y: [ys] }, [0]);
        }
      };

      if (hasHistory) {
        // Rehydrated above — continue live appends from the current tick so the
        // already-drawn points aren't redrawn (no gap, no double-trace).
        lastTick    = initial.sim.tick;
        lastWeek    = initial.sim.week;
        lastSession = initial.sim.running || initial.sim.paused;
      } else {
        // Fresh cell (empty accumulator) — seed the current state. Single-element
        // batch with the TickPayload shape rAF delivers (buildTickPayload returns
        // the {sim, cache, positions, params} slice the handler expects).
        handleBatch([buildTickPayload(initial)]);
      }
      unsub = rafThrottledSubscribe(subscribeTick, handleBatch, getPositionPathChartHzCap);
    });

    return () => {
      cancelled = true;
      if (unsub) unsub.unsubscribe();
      if (plotly) plotly.purge(el);
      useStore.getState().unregisterChartId(posId);
    };
  }, [posIndex, posId]);

  return (
    <div
      id={posChartDomId(posId)}
      ref={ref}
      style={{ height: 70, background: '#0c0c0c', borderTop: '1px solid var(--border)' }}
    />
  );
}

export default function PositionPathsGrid() {
  // open state lives on the ui slice so the Export PDF pipeline can force the
  // grid expanded before capturing per-position charts.
  //
  // Structural reactive selectors only (positions / lifecycle / week). These
  // change at non-tick cadence so the component commits only on structural
  // change. The per-cell header numbers (day-change %, vol, "$px N sh P&L")
  // are NOT read from the store here — Fix 3 (2026-06-17) moves them onto the
  // per-tick imperative channel (subscribeTick + writePositionPathCells in the
  // useEffect below), mirroring PositionMonitor's Slice 21a pattern.
  //
  // Why the move was needed: pre-fix these three values rendered directly from
  // `useStore(s => open ? s.sim.prices : null)` / `openPrices`. But the SSE
  // onTick handler never writes sim.prices to the store (W-mirror deleted Slice
  // 22b-iii — per-tick state flows only through the tick-subscriber registry).
  // So the store's sim.prices / sim.openPrices only refreshed at a day_boundary
  // and the cell numbers FROZE between simulated days, even though the per-cell
  // Plotly line (which reads the registry) kept extending. Reading them off the
  // same registry payload as the chart line makes them update live.
  const open                = useStore(s => s.ui.posPathsExpanded);
  const setPosPathsExpanded = useStore(s => s.setPosPathsExpanded);
  const positions   = useStore(s => s.positions);
  const running     = useStore(s => s.sim.running);
  const paused      = useStore(s => s.sim.paused);
  const week        = useStore(s => s.sim.week);
  const pricesLen   = useStore(s => s.sim.prices.length);
  const isActive    = running || paused;
  const havePrices  = pricesLen === positions.length;

  // cellRefs: Map<positionId, { chg, vol, details }>. Populated by React ref
  // callbacks on cell mount; the imperative writer skips a cell when its refs
  // aren't yet set (mid-mount race after a position-add, same guard as
  // PositionMonitor.jsx:101).
  const cellRefs = useRef(new Map());
  // Holds the live writer closure so the open/havePrices one-shot effect can
  // reuse it without re-creating the subscription.
  const writeAllRef = useRef(null);

  useEffect(() => {
    // Per-tick imperative writer at the shared 250ms cadence (matches
    // PositionMonitor / TickProvider). Reads sim.prices + sim.openPrices from
    // the tick-registry payload — the SAME source the per-cell Plotly lines
    // consume — so the header numbers and the line stay in lockstep.
    const writeAll = (payload) => {
      const { sim, positions: emitPositions } = payload;
      if (!sim.running && !sim.paused) return;
      if (sim.prices.length !== emitPositions.length) return;
      for (let i = 0; i < emitPositions.length; i++) {
        const p = emitPositions[i];
        const refs = cellRefs.current.get(p._id);
        if (refs == null) continue;  // cell not yet mounted (mid-mount race)
        writePositionPathCells(refs, {
          px:         sim.prices[i],
          openPx:     sim.openPrices[i],
          entryPrice: p.entryPrice,
          shares:     p.shares,
          blendedVol: p.blendedVol ?? p.vol ?? 0,
        });
      }
    };
    // Initial synchronous fill so a grid opened mid-run (or while paused, when
    // no further ticks fire) shows current numbers immediately instead of
    // blank cells until the next notify. Reads the live store snapshot, same
    // shape the registry delivers. The paused case is otherwise refreshed via
    // the applySimSnapshot → notifyTickSubscribers bridge.
    writeAll(buildTickPayload(useStore.getState()));
    const sub = hzCappedSubscribe(subscribeTick, writeAll, DEFAULT_TICK_HZ_CAP_MS);
    writeAllRef.current = writeAll;
    return () => { sub.unsubscribe(); writeAllRef.current = null; };
  }, []);

  // Per-position price-path accumulator: the SINGLE writer moved to App root
  // (useSimulation.onTick) on 2026-06-18 (tab-away data-gap fix). It previously
  // lived here as an always-on subscriber, but "always-on" was only true
  // relative to the grid's open/closed state — the grid COMPONENT itself
  // unmounts on a DashboardTab switch, so ticks that landed while the user was
  // on another tab were never captured, and a cell mounted on return rehydrated
  // a path with a straight-line gap across the away period. App root is mounted
  // for the whole session, so it captures every tick regardless of tab/grid
  // state; the cells below stay pure VIEWS that rehydrate from getPosPaths() on
  // mount and extend from the batch. See the appendTickToAccumulators header in
  // hooks/useSimulation.js.

  // One-shot fill when the cells (re)mount on open — opening the grid does NOT
  // re-run the []-deps subscription effect above, and while paused no tick
  // fires, so without this the freshly-mounted cells would sit blank until the
  // next tick/snapshot. Runs after React has committed the cell refs.
  useEffect(() => {
    if (open && havePrices && writeAllRef.current) {
      writeAllRef.current(buildTickPayload(useStore.getState()));
    }
  }, [open, havePrices]);

  if (!isActive) {
    return (
      <div className="chart-placeholder" style={{ height: 80, marginBottom: '.9rem' }}>
        Start simulation to see position price paths
      </div>
    );
  }

  // Curried ref callback for a cell's reactive spans. React fires it with the
  // DOM element on mount and null on unmount; clear the cell entry on the
  // `chg` (first) ref's unmount so a removed position doesn't leak.
  const setCellRef = (posId, key) => (el) => {
    if (el == null) {
      if (key === 'chg') cellRefs.current.delete(posId);
      return;
    }
    let cell = cellRefs.current.get(posId);
    if (cell == null) {
      cell = {};
      cellRefs.current.set(posId, cell);
    }
    cell[key] = el;
  };

  return (
    <ProfilerWrap id="PositionPathsGrid">
    <div className="chart-box" id="pos-paths-section">
      <div
        className="chart-box-header"
        style={{ cursor: 'pointer', userSelect: 'none' }}
        onClick={() => setPosPathsExpanded(!open)}
      >
        <span className="chart-box-title">Position Price Paths</span>
        <span className="chart-day-lbl">Week {week}</span>
        <span style={{
          fontSize: 9, color: 'var(--muted)', lineHeight: 1, marginLeft: 'auto',
          transform: open ? 'rotate(90deg)' : 'none',
        }}>▶</span>
      </div>
      {open && havePrices && (
        <div className="pos-charts-grid">
          {positions.map((p, i) => (
            // Reactive cells (chg / vol / details) mount with refs only — no
            // textContent in JSX. The per-tick writer fills them in on the
            // first Hz-cap fire after mount, then keeps them live.
            <div key={p._id} className="pos-chart-cell" data-posid={p._id}>
              <div className="pos-chart-hdr">
                <span className="pos-chart-ticker">{p.ticker}</span>
                <div style={{ textAlign: 'right' }}>
                  <span className="pos-chart-chg" ref={setCellRef(p._id, 'chg')} />
                  <div className="pos-chart-vol" ref={setCellRef(p._id, 'vol')} />
                </div>
              </div>
              <div className="pos-chart-details" ref={setCellRef(p._id, 'details')} />
              <PositionPathChart posIndex={i} posId={p._id} />
            </div>
          ))}
        </div>
      )}
    </div>
    </ProfilerWrap>
  );
}
