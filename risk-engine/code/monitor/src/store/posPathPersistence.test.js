// Tests for the store-resident PER-POSITION price-path accumulator added to fix
// "expanding the Position Price Paths grid mid-run breaks the graph" — the same
// class of bug the line accumulator fixed for Dashboard↔Setup tab-nav.
//
// ROOT CAUSE: the Position Price Paths grid is COLLAPSED by default, so its
// per-cell Plotly charts (PositionPathChart) are unmounted until the user
// expands it. Pre-fix there was no store-resident per-position history, so a
// cell mounted on expand seeded only the CURRENT tick — the path started
// mid-week instead of from day 1. The fix adds a module-level per-position
// accumulator (simSlice.js `posPathAccumulator`). Its SINGLE writer is App root
// (useSimulation.onTick → appendTickToAccumulators), mounted for the whole
// session so it captures every tick regardless of tab/grid state (2026-06-18
// tab-away gap fix; the writer previously lived on the grid component and missed
// ticks while on another tab); cells rehydrate from it on mount, and a `started`
// lifecycle frame clears it at session start.
//
// No jsdom — pure store-logic specs (same convention as linePathPersistence.test.js).

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { useStore } from './index.js';
import {
  _resetPosPathAccumulatorForTests,
  _resetLineAccumulatorForTests,
} from './simSlice.js';
import {
  handleLifecycleAccumulatorReset,
  handleDayBoundaryAccumulatorReset,
  appendTickToAccumulators,
  _resetAccTickDedupForTests,
} from '../hooks/useSimulation.js';

const pos = (id) => ({ _id: id });

describe('per-position price-path accumulator — grid-expansion persistence', () => {
  beforeEach(() => {
    _resetPosPathAccumulatorForTests();
  });

  it('getPosPaths starts empty', () => {
    expect(useStore.getState().getPosPaths().byId.size).toBe(0);
  });

  it('appendPosPathPoints pushes (xIdx, price) per position, keyed by _id', () => {
    const { appendPosPathPoints, getPosPaths } = useStore.getState();
    appendPosPathPoints(0, [100, 200], [pos(1), pos(2)]);
    appendPosPathPoints(1, [101, 198], [pos(1), pos(2)]);

    const byId = getPosPaths().byId;
    expect(byId.get(1)).toEqual({ xs: [0, 1], ys: [100, 101] });
    expect(byId.get(2)).toEqual({ xs: [0, 1], ys: [200, 198] });
  });

  it('keys by _id so a posIndex reorder still lands on the right series', () => {
    const { appendPosPathPoints, getPosPaths } = useStore.getState();
    appendPosPathPoints(0, [100, 200], [pos(1), pos(2)]);
    // Next tick the positions array is reordered (pos 2 first) — still keyed by _id.
    appendPosPathPoints(1, [205, 102], [pos(2), pos(1)]);

    const byId = getPosPaths().byId;
    expect(byId.get(1).ys).toEqual([100, 102]);
    expect(byId.get(2).ys).toEqual([200, 205]);
  });

  it('skips a null/undefined price (no point for that position this tick)', () => {
    const { appendPosPathPoints, getPosPaths } = useStore.getState();
    appendPosPathPoints(0, [100, null], [pos(1), pos(2)]);
    const byId = getPosPaths().byId;
    expect(byId.get(1).ys).toEqual([100]);
    expect(byId.has(2)).toBe(false);
  });

  it('PERSISTS across a simulated cell unmount/remount (the bug fix)', () => {
    // Accumulate the intra-week path while the grid is collapsed (cells unmounted).
    const { appendPosPathPoints, getPosPaths } = useStore.getState();
    appendPosPathPoints(0, [100], [pos(1)]);
    appendPosPathPoints(1, [101], [pos(1)]);
    appendPosPathPoints(2, [103], [pos(1)]);

    // --- User EXPANDS the grid → PositionPathChart mounts and rehydrates from
    // the accumulator (module-level, survives the prior unmounted state). ---
    const onExpand = getPosPaths().byId.get(1);
    expect(onExpand.xs).toEqual([0, 1, 2]);      // FULL history available, not just "now"
    expect(onExpand.ys).toEqual([100, 101, 103]);

    // Live ticks keep extending the same series after expand.
    appendPosPathPoints(3, [102], [pos(1)]);
    expect(getPosPaths().byId.get(1).ys).toEqual([100, 101, 103, 102]);
  });

  it('resetPosPaths drops all series (structural reset — week boundary)', () => {
    const { appendPosPathPoints, resetPosPaths, getPosPaths } = useStore.getState();
    appendPosPathPoints(0, [100, 200], [pos(1), pos(2)]);
    resetPosPaths();
    expect(getPosPaths().byId.size).toBe(0);
  });
});

describe('per-position accumulator — lifecycle `started` reset', () => {
  beforeEach(() => {
    _resetPosPathAccumulatorForTests();
    _resetLineAccumulatorForTests();
  });

  const frame = (obj) => ({ data: JSON.stringify(obj) });

  it("clears a PRIOR run's per-position paths on the next `started` frame", () => {
    const { appendPosPathPoints, getPosPaths } = useStore.getState();
    appendPosPathPoints(0, [100], [pos(1)]);
    appendPosPathPoints(1, [101], [pos(1)]);
    expect(getPosPaths().byId.size).toBe(1);

    handleLifecycleAccumulatorReset(frame({ event: 'started', seed: 7 }));

    expect(getPosPaths().byId.size).toBe(0);
  });

  it('does NOT clear on non-`started` lifecycle frames (paused / resumed / stopped)', () => {
    const { appendPosPathPoints, getPosPaths } = useStore.getState();
    appendPosPathPoints(0, [100], [pos(1)]);

    handleLifecycleAccumulatorReset(frame({ event: 'paused' }));
    handleLifecycleAccumulatorReset(frame({ event: 'resumed' }));
    handleLifecycleAccumulatorReset(frame({ event: 'stopped' }));

    expect(getPosPaths().byId.get(1).ys).toEqual([100]);
  });

  it('tolerates a malformed lifecycle payload (no throw, no clear)', () => {
    const { appendPosPathPoints, getPosPaths } = useStore.getState();
    appendPosPathPoints(0, [100], [pos(1)]);
    expect(() => handleLifecycleAccumulatorReset({ data: 'not-json{' })).not.toThrow();
    expect(() => handleLifecycleAccumulatorReset(undefined)).not.toThrow();
    expect(getPosPaths().byId.get(1).ys).toEqual([100]);
  });
});

// Week-boundary reset (the "2 lines on tab switch" fix): a week boundary that
// lands while the chart / grid is UNMOUNTED must still clear the intra-week
// accumulators at App root, or the stale prior-week points rehydrate on remount
// with the new week drawn on top. dayInWeek === 1 uniquely marks a week rollover.
describe('week-boundary accumulator reset — handleDayBoundaryAccumulatorReset', () => {
  beforeEach(() => {
    _resetPosPathAccumulatorForTests();
    _resetLineAccumulatorForTests();
  });

  it('clears BOTH the line and per-position accumulators on dayInWeek === 1', () => {
    const s = useStore.getState();
    s.appendLinePathPoint(0, 100000);
    s.appendPosPathPoints(0, [100], [pos(1)]);

    handleDayBoundaryAccumulatorReset({ week: 8, dayInWeek: 1 });

    expect(useStore.getState().getLinePath().xs).toEqual([]);
    expect(useStore.getState().getPosPaths().byId.size).toBe(0);
  });

  it('does NOT clear on a mid-week day boundary (dayInWeek 2..5)', () => {
    const s = useStore.getState();
    s.appendLinePathPoint(0, 100000);
    s.appendPosPathPoints(0, [100], [pos(1)]);

    handleDayBoundaryAccumulatorReset({ week: 7, dayInWeek: 3 });

    expect(useStore.getState().getLinePath().xs).toEqual([0]);
    expect(useStore.getState().getPosPaths().byId.get(1).ys).toEqual([100]);
  });

  it('tolerates a missing/malformed payload (no throw, no clear)', () => {
    useStore.getState().appendPosPathPoints(0, [100], [pos(1)]);
    expect(() => handleDayBoundaryAccumulatorReset(undefined)).not.toThrow();
    expect(() => handleDayBoundaryAccumulatorReset({})).not.toThrow();
    expect(useStore.getState().getPosPaths().byId.get(1).ys).toEqual([100]);
  });
});

// App-root single-writer (tab-away gap fix, 2026-06-18) — the per-position
// accumulator is now fed by useSimulation.onTick → appendTickToAccumulators,
// which is mounted for the whole session, so ticks are captured even while the
// grid is on another tab / collapsed. The grid + its cells are pure VIEWS.
describe('App-root single-writer — appendTickToAccumulators (per-position)', () => {
  beforeEach(() => {
    _resetPosPathAccumulatorForTests();
    _resetLineAccumulatorForTests();
    _resetAccTickDedupForTests();
    useStore.setState((s) => {
      s.positions = [];
      s.sim.prices = [];
      s.sim.benchPrice = null;
      s.params.benchmarkOn = false;
    });
  });
  afterEach(() => {
    useStore.setState((s) => { s.positions = []; s.sim.prices = []; });
  });

  it('appends per-position prices keyed by _id when prices align with positions', () => {
    useStore.setState((s) => { s.positions = [{ _id: 1 }, { _id: 2 }]; });
    appendTickToAccumulators({ xIdx: 0, tick: 0, mv: 100000, prices: [100, 200] });
    appendTickToAccumulators({ xIdx: 1, tick: 1, mv: 100500, prices: [101, 198] });
    const byId = useStore.getState().getPosPaths().byId;
    expect(byId.get(1)).toEqual({ xs: [0, 1], ys: [100, 101] });
    expect(byId.get(2)).toEqual({ xs: [0, 1], ys: [200, 198] });
  });

  it('falls back to sim.prices when the tick frame omits prices', () => {
    useStore.setState((s) => { s.positions = [{ _id: 9 }]; s.sim.prices = [55]; });
    appendTickToAccumulators({ xIdx: 0, tick: 0, mv: 100000 });  // no prices on frame
    expect(useStore.getState().getPosPaths().byId.get(9)).toEqual({ xs: [0], ys: [55] });
  });

  it('skips the per-position append when prices length != positions length', () => {
    useStore.setState((s) => { s.positions = [{ _id: 1 }, { _id: 2 }]; s.sim.prices = []; });
    appendTickToAccumulators({ xIdx: 0, tick: 0, mv: 100000, prices: [100] }); // mismatch
    expect(useStore.getState().getPosPaths().byId.size).toBe(0);
  });

  it('CAPTURES per-position ticks with the grid unmounted — tab-away gap fix', () => {
    useStore.setState((s) => { s.positions = [{ _id: 1 }]; });
    appendTickToAccumulators({ xIdx: 0, tick: 0, mv: 1, prices: [100] });
    appendTickToAccumulators({ xIdx: 1, tick: 1, mv: 1, prices: [101] });
    appendTickToAccumulators({ xIdx: 2, tick: 2, mv: 1, prices: [103] });
    // A cell mounting on grid-expand now rehydrates the FULL path (no gap).
    expect(useStore.getState().getPosPaths().byId.get(1)).toEqual({ xs: [0, 1, 2], ys: [100, 101, 103] });
  });

  it('dedups a replayed tick frame (same tick → no duplicate per-position point)', () => {
    useStore.setState((s) => { s.positions = [{ _id: 1 }]; });
    appendTickToAccumulators({ xIdx: 0, tick: 0, mv: 1, prices: [100] });
    appendTickToAccumulators({ xIdx: 0, tick: 0, mv: 1, prices: [100] }); // replay
    expect(useStore.getState().getPosPaths().byId.get(1)).toEqual({ xs: [0], ys: [100] });
  });
});
