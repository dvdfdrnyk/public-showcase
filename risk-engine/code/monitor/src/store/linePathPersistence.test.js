// Tests for the store-resident line-mode chart accumulator added 2026-06-17
// to fix the "Dashboard↔Setup in-app tab nav wipes line-mode trace on
// remount" bug (a known issue in this codebase).
//
// ROOT CAUSE the fix addresses: before this change, the line-mode portfolio MV
// + benchmark history lived ONLY in PortfolioChart's component-local
// accRef/benchAccRef useRefs. Switching tabs unmounts DashboardTab →
// PortfolioChart unmounts → those refs are garbage-collected → the curve is
// lost. OHLC mode survived the same unmount because buildOHLCTrace()
// rehydrates from store-resident sim.ohlcDays/sim.ohlcTicks. The fix gives
// line mode the same store-resident accumulator: PortfolioChart's accRef /
// benchAccRef now ALIAS the module-level lineAccumulator (reached via
// getLinePath()), so the data outlives the component and a remount rehydrates
// the full series before resuming live extendTraces.
//
// The accumulator lives at module scope in simSlice.js (NOT on the immer state
// tree) because (a) the per-tick append must stay OFF React's render path
// (design rule: "subscribe outside React for per-tick charts") and (b) immer
// auto-freezes producer outputs, so an in-place push on a state-tree array
// throws "object is not extensible". Same pattern as the tick-subscriber
// registry's module-level Set in store/index.js.
//
// These specs verify the store-level contract that makes the fix work — that
// the accumulator persists across a simulated component unmount (which does
// NOT reset it) and that append/reset behave like the chart's
// clearPortfolioAccumulator + seedBenchAccumulator + per-tick push helpers.
//
// No jsdom required — pure store-logic specs (same constraint pattern as
// tickRegistry.test.js / useSimulation.test.js: the repo AVOIDS jsdom-render
// specs in favor of pure-function / store-logic coverage).

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { useStore } from './index.js';
import {
  _resetLineAccumulatorForTests,
  _resetPosPathAccumulatorForTests,
} from './simSlice.js';
import {
  handleLifecycleAccumulatorReset,
  appendTickToAccumulators,
  _resetAccTickDedupForTests,
} from '../hooks/useSimulation.js';

describe('line-mode chart accumulator — tab-nav persistence', () => {
  beforeEach(() => {
    _resetLineAccumulatorForTests();
  });

  it('getLinePath starts empty with the OHLC-mirror shape', () => {
    expect(useStore.getState().getLinePath()).toEqual({
      xs: [], ys: [], benchXs: [], benchYs: [],
    });
  });

  it('appendLinePathPoint pushes (xIdx, mv) onto the portfolio series', () => {
    const { appendLinePathPoint, getLinePath } = useStore.getState();
    appendLinePathPoint(0, 100000);
    appendLinePathPoint(1, 100500);
    appendLinePathPoint(2, 99800);

    const lp = getLinePath();
    expect(lp.xs).toEqual([0, 1, 2]);
    expect(lp.ys).toEqual([100000, 100500, 99800]);
  });

  it('appendLinePathPoint pushes the benchmark pair only when both are non-null', () => {
    const { appendLinePathPoint, getLinePath } = useStore.getState();
    appendLinePathPoint(0, 100000, 0, 4000);   // bench on
    appendLinePathPoint(1, 100500);            // bench off (undefined)
    appendLinePathPoint(2, 99800, 2, 4010);    // bench on

    const lp = getLinePath();
    expect(lp.xs).toEqual([0, 1, 2]);
    // Benchmark series only advanced on the two ticks that carried a bench price.
    expect(lp.benchXs).toEqual([0, 2]);
    expect(lp.benchYs).toEqual([4000, 4010]);
  });

  it('appendLinePathPoint mutates the arrays IN PLACE (stable refs)', () => {
    // Load-bearing: PortfolioChart aliases accRef.current to these exact
    // arrays. The append helper must NOT replace the container (which would
    // orphan the chart's ref) — it pushes onto the live arrays so the chart
    // sees every point. And it must stay OFF immer/Zustand (in-place mutation
    // of a module-level object, no setState).
    const before = useStore.getState().getLinePath();
    const xsBefore = before.xs;
    useStore.getState().appendLinePathPoint(5, 101000);
    const after = useStore.getState().getLinePath();

    expect(after).toBe(before);       // same container ref
    expect(after.xs).toBe(xsBefore);  // same array ref — chart's alias stays valid
    expect(after.xs).toEqual([5]);
  });

  it('PERSISTS across a simulated tab-switch unmount/remount (the bug fix)', () => {
    // Pre-switch session: accumulate some line-mode history (what the chart's
    // aliased refs would hold).
    const { appendLinePathPoint, getLinePath } = useStore.getState();
    appendLinePathPoint(0, 100000, 0, 4000);
    appendLinePathPoint(1, 100400, 1, 4005);
    appendLinePathPoint(2, 100900, 2, 4011);

    const preSwitch = {
      xs:      [...getLinePath().xs],
      ys:      [...getLinePath().ys],
      benchXs: [...getLinePath().benchXs],
      benchYs: [...getLinePath().benchYs],
    };

    // --- TAB SWITCH: DashboardTab + PortfolioChart unmount. ---
    // The accumulator is module-level and is NOT reset on unmount (App.jsx
    // mounts useSimulation at root; the backend sim keeps running; the chart
    // cleanup only purges Plotly). Pre-fix, the equivalent state lived in a
    // component-local useRef and would have been garbage-collected here.
    //
    // Backend ticks may keep arriving via the still-mounted SSE path; model
    // one. Pre-fix this would have been the FIRST point of a brand-new empty
    // trace after remount; post-fix it extends the persisted series.
    appendLinePathPoint(3, 101300, 3, 4018);

    // --- TAB SWITCH BACK: PortfolioChart remounts and rehydrates from the
    // accumulator via getLinePath(). The full series — including everything
    // before the switch — is intact and CONTINUOUS (no gap, no reset). ---
    const remounted = getLinePath();
    expect(remounted.xs).toEqual([...preSwitch.xs, 3]);
    expect(remounted.ys).toEqual([...preSwitch.ys, 101300]);
    expect(remounted.benchXs).toEqual([...preSwitch.benchXs, 3]);
    expect(remounted.benchYs).toEqual([...preSwitch.benchYs, 4018]);

    // The pre-switch history specifically survived (the actual regression).
    expect(remounted.xs.slice(0, 3)).toEqual([0, 1, 2]);
    expect(remounted.ys.slice(0, 3)).toEqual([100000, 100400, 100900]);
  });

  it('resetLinePath clears the portfolio + bench series in place (structural reset)', () => {
    const { appendLinePathPoint, resetLinePath, getLinePath } = useStore.getState();
    appendLinePathPoint(0, 100000, 0, 4000);
    appendLinePathPoint(1, 100400, 1, 4005);

    const xsRef = getLinePath().xs;
    resetLinePath();   // week boundary / mode flip / session end — no re-seed

    const lp = getLinePath();
    expect(lp.xs).toEqual([]);
    expect(lp.ys).toEqual([]);
    expect(lp.benchXs).toEqual([]);
    expect(lp.benchYs).toEqual([]);
    expect(lp.xs).toBe(xsRef);   // cleared IN PLACE — chart's alias stays valid
  });

  it('resetLinePath(benchPath) re-seeds the benchmark series from benchPath', () => {
    const { appendLinePathPoint, resetLinePath, getLinePath } = useStore.getState();
    appendLinePathPoint(0, 100000, 0, 4000);

    // Mirrors PortfolioChart.seedBenchAccumulator on a structural reset:
    // portfolio cleared, benchmark re-seeded from the new week's benchPath.
    resetLinePath([{ x: 0, y: 4000 }, { x: 1, y: 4002 }, { x: 2, y: 4007 }]);

    const lp = getLinePath();
    expect(lp.xs).toEqual([]);
    expect(lp.ys).toEqual([]);
    expect(lp.benchXs).toEqual([0, 1, 2]);
    expect(lp.benchYs).toEqual([4000, 4002, 4007]);
  });
});

// First-run double-trace fix (2026-06-17, issue #6).
//
// ROOT CAUSE: the module-level lineAccumulator is reset ONLY by
// PortfolioChart's clearPortfolioAccumulator / seedBenchAccumulator closures,
// which run only while the chart is MOUNTED. resetLinePath() had no production
// caller, so a fresh run that begins while the chart is UNMOUNTED (the FIRST
// run — the user is on the Setup tab; MonitorApp only auto-switches to the
// Dashboard AFTER sim.running flips true) inherits the PRIOR run's accumulator.
// When PortfolioChart then mounts mid-run, its init `hasHistory` branch
// (accRef.current.xs.length > 0) rehydrates those stale points as a spurious
// near-flat "baseline" trace alongside the live jagged curve. It clears on a
// later structural reset / the second run, which is why #6 "disappears on the
// second run."
//
// FIX: useSimulation's App-root-mounted lifecycle handler now calls
// resetLinePath() on a `started` frame (via the exported pure helper
// handleLifecycleAccumulatorReset), so the accumulator is clean at EVERY
// session start regardless of which tab is showing — the first run's chart
// mounts against an empty accumulator exactly like the second run.
describe('first-run double-trace fix — lifecycle `started` clears the accumulator', () => {
  beforeEach(() => {
    _resetLineAccumulatorForTests();
  });

  // Build the SSE-frame shape the singleton dispatches to handlers: { data }
  // carries a JSON string (matches HeaderEventSource._dispatch + MockEventSource).
  const frame = (obj) => ({ data: JSON.stringify(obj) });

  it("clears a PRIOR run's accumulator on the next `started` frame (the #6 regression)", () => {
    // PRIOR run accumulated a full line-mode curve while the chart was mounted.
    const { appendLinePathPoint, getLinePath } = useStore.getState();
    appendLinePathPoint(0, 100000, 0, 4000);
    appendLinePathPoint(1, 100400, 1, 4005);
    appendLinePathPoint(2, 100900, 2, 4011);
    expect(getLinePath().xs).toHaveLength(3);

    // --- User navigates to Setup (chart UNMOUNTS — accumulator is module-level
    // so it survives) then presses Run again. The backend emits a fresh
    // `lifecycle: started` frame. PRE-FIX nothing cleared the accumulator here,
    // so the chart's next mount would rehydrate these 3 stale points as a
    // spurious baseline trace. POST-FIX the lifecycle handler clears it. ---
    handleLifecycleAccumulatorReset(frame({ event: 'started', seed: 42 }));

    const lp = getLinePath();
    expect(lp.xs).toEqual([]);
    expect(lp.ys).toEqual([]);
    expect(lp.benchXs).toEqual([]);
    expect(lp.benchYs).toEqual([]);
  });

  it('chart-init rehydration sees ZERO points after a `started` reset → exactly ONE (empty) trace, no stale baseline', () => {
    // Seed a stale prior-run curve, then start a fresh run.
    const { appendLinePathPoint, getLinePath } = useStore.getState();
    appendLinePathPoint(0, 100000);
    appendLinePathPoint(1, 100400);

    handleLifecycleAccumulatorReset(frame({ event: 'started' }));

    // PortfolioChart.init's fresh-vs-history decision is `accRef.current.xs.length > 0`.
    // After the started-reset the accumulator is empty, so init takes the
    // FRESH-MOUNT path: trace 0 is an EMPTY line trace (no rehydrated stale
    // baseline). This is the invariant behind "exactly one trace on first
    // mount" — no second spurious portfolio line drawn from leftover points.
    const lp = getLinePath();
    const hasHistory = lp.xs.length > 0;   // the chart's exact branch predicate
    expect(hasHistory).toBe(false);
    expect(lp.xs).toEqual([]);
    expect(lp.ys).toEqual([]);
  });

  it('does NOT clear on non-`started` lifecycle frames (paused / resumed / stopped)', () => {
    const { appendLinePathPoint, getLinePath } = useStore.getState();
    appendLinePathPoint(0, 100000, 0, 4000);
    appendLinePathPoint(1, 100400, 1, 4005);

    // A pause / resume / stop during a LIVE run must NOT wipe the in-progress
    // curve — only a fresh `started` does. (Pause→unpause keeping the curve is
    // the whole point of the tab-nav-persistence accumulator.)
    handleLifecycleAccumulatorReset(frame({ event: 'paused' }));
    handleLifecycleAccumulatorReset(frame({ event: 'resumed' }));
    handleLifecycleAccumulatorReset(frame({ event: 'stopped' }));

    const lp = getLinePath();
    expect(lp.xs).toEqual([0, 1]);
    expect(lp.ys).toEqual([100000, 100400]);
  });

  it('tolerates a malformed / missing lifecycle payload (no throw, no clear)', () => {
    const { appendLinePathPoint, getLinePath } = useStore.getState();
    appendLinePathPoint(0, 100000);

    // Defensive: a frame with non-JSON data or no event field is a no-op.
    expect(() => handleLifecycleAccumulatorReset({ data: 'not-json{' })).not.toThrow();
    expect(() => handleLifecycleAccumulatorReset({})).not.toThrow();
    expect(() => handleLifecycleAccumulatorReset(undefined)).not.toThrow();

    expect(getLinePath().xs).toEqual([0]);
  });
});

// ── App-root single-writer (tab-AWAY data-gap fix, 2026-06-18) ───────────────
//
// The accumulator is now maintained by App root (useSimulation.onTick →
// appendTickToAccumulators), NOT by the tab-mounted PortfolioChart. App root is
// mounted for the whole session, so a tick that lands while the chart's tab is
// hidden is still captured — the fix for the straight-line gap that appeared on
// tab-return (PortfolioChart unmounted on tab-away → its append subscriber
// stopped → away ticks were lost). PortfolioChart is now a pure VIEW: it
// rehydrates the curve from this buffer on mount and only READS it thereafter.
//
// These specs exercise the helper directly (pure store logic; no jsdom — same
// convention as the blocks above).
describe('App-root single-writer — appendTickToAccumulators (line accumulator)', () => {
  beforeEach(() => {
    _resetLineAccumulatorForTests();
    _resetPosPathAccumulatorForTests();
    _resetAccTickDedupForTests();
    useStore.setState((s) => {
      s.params.benchmarkOn = false;
      s.sim.benchPrice = null;
      s.positions = [];
    });
  });
  afterEach(() => {
    useStore.setState((s) => {
      s.params.benchmarkOn = false;
      s.sim.benchPrice = null;
      s.positions = [];
    });
  });

  it('appends (xIdx, mv) to the line accumulator from a tick frame', () => {
    appendTickToAccumulators({ xIdx: 0, tick: 0, mv: 100000 });
    appendTickToAccumulators({ xIdx: 1, tick: 1, mv: 100500 });
    const lp = useStore.getState().getLinePath();
    expect(lp.xs).toEqual([0, 1]);
    expect(lp.ys).toEqual([100000, 100500]);
  });

  it('appends the benchmark pair only when benchmarkOn AND benchPrice is live', () => {
    useStore.setState((s) => { s.params.benchmarkOn = true; s.sim.benchPrice = 4000; });
    appendTickToAccumulators({ xIdx: 0, tick: 0, mv: 100000 });
    // Benchmark turned off → no bench point for the next tick.
    useStore.setState((s) => { s.params.benchmarkOn = false; });
    appendTickToAccumulators({ xIdx: 1, tick: 1, mv: 100500 });
    const lp = useStore.getState().getLinePath();
    expect(lp.xs).toEqual([0, 1]);
    expect(lp.benchXs).toEqual([0]);
    expect(lp.benchYs).toEqual([4000]);
  });

  it('honors a benchmarkOn override carried on the tick-frame params', () => {
    // Store benchmarkOn is false, but the tick frame's merged params say true —
    // matches how the view reads payload.params.benchmarkOn.
    useStore.setState((s) => { s.sim.benchPrice = 4000; });
    appendTickToAccumulators({ xIdx: 0, tick: 0, mv: 100000, params: { benchmarkOn: true } });
    expect(useStore.getState().getLinePath().benchYs).toEqual([4000]);
  });

  it('dedups a replayed tick frame (same tick → no duplicate point)', () => {
    appendTickToAccumulators({ xIdx: 0, tick: 0, mv: 100000 });
    appendTickToAccumulators({ xIdx: 0, tick: 0, mv: 100000 }); // SSE reconnect replay
    expect(useStore.getState().getLinePath().xs).toEqual([0]);
  });

  it('skips a frame with no xIdx or a null mv (no point)', () => {
    appendTickToAccumulators({ tick: 0, mv: 100000 });         // no xIdx
    appendTickToAccumulators({ xIdx: 1, tick: 1, mv: null });  // null mv
    expect(useStore.getState().getLinePath().xs).toEqual([]);
  });

  it('CAPTURES ticks with no chart mounted — the tab-away gap fix', () => {
    // No component is involved; App root keeps writing regardless of tab state.
    appendTickToAccumulators({ xIdx: 0, tick: 0, mv: 100000 });
    appendTickToAccumulators({ xIdx: 1, tick: 1, mv: 100500 });
    appendTickToAccumulators({ xIdx: 2, tick: 2, mv: 101000 });
    // A chart remounting now rehydrates a CONTINUOUS curve (no straight-line gap).
    expect(useStore.getState().getLinePath().xs).toEqual([0, 1, 2]);
    expect(useStore.getState().getLinePath().ys).toEqual([100000, 100500, 101000]);
  });

  it('a `started` frame resets the replay-dedup so the new run re-appends', () => {
    appendTickToAccumulators({ xIdx: 7, tick: 5, mv: 100000 });
    handleLifecycleAccumulatorReset({ data: JSON.stringify({ event: 'started' }) });
    // Fresh run reuses tick=5 (counter reset). Without the dedup reset this
    // would be wrongly skipped as a replay; with it, it appends to the now-empty
    // buffer.
    appendTickToAccumulators({ xIdx: 0, tick: 5, mv: 99000 });
    expect(useStore.getState().getLinePath().xs).toEqual([0]);
    expect(useStore.getState().getLinePath().ys).toEqual([99000]);
  });
});
