import { describe, it, expect } from 'vitest';
import {
  lttb,
  sliceRange,
  PORTFOLIO_CHART_LTTB_BUCKETS,
} from './decimateTrace.js';

describe('PORTFOLIO_CHART_LTTB_BUCKETS', () => {
  it('exports the documented default 1500', () => {
    // Q2 discuss-phase locked the default at 1500 buckets (~2× Nyquist at
    // typical 400-800px chart widths). Changing this constant changes the
    // PortfolioChart default-view rendering — keep this spec as a smoke
    // gate so a stray edit can't silently re-tune the production cap.
    expect(PORTFOLIO_CHART_LTTB_BUCKETS).toBe(1500);
  });
});

describe('lttb', () => {
  it('returns empty arrays for empty input', () => {
    const r = lttb([], [], 100);
    expect(r.xs).toEqual([]);
    expect(r.ys).toEqual([]);
  });

  it('returns the single point unchanged for n === 1', () => {
    const r = lttb([42], [3.14], 100);
    expect(r.xs).toEqual([42]);
    expect(r.ys).toEqual([3.14]);
  });

  it('returns copies of inputs when n <= targetCount (no decimation needed)', () => {
    const xs = [0, 1, 2, 3, 4];
    const ys = [10, 11, 12, 13, 14];
    const r = lttb(xs, ys, 10);
    expect(r.xs).toEqual([0, 1, 2, 3, 4]);
    expect(r.ys).toEqual([10, 11, 12, 13, 14]);
    // Must be copies, not references — caller may mutate input arrays.
    expect(r.xs).not.toBe(xs);
    expect(r.ys).not.toBe(ys);
  });

  it('returns just the endpoints when targetCount <= 2', () => {
    const xs = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
    const ys = [0, 1, 4, 9, 16, 25, 36, 49, 64, 81];
    const r = lttb(xs, ys, 2);
    expect(r.xs).toEqual([0, 9]);
    expect(r.ys).toEqual([0, 81]);
  });

  it('returns exactly targetCount points for typical n >> targetCount', () => {
    const n = 1000;
    const xs = Array.from({ length: n }, (_, i) => i);
    const ys = Array.from({ length: n }, (_, i) => Math.sin(i * 0.1));
    const r = lttb(xs, ys, 100);
    expect(r.xs.length).toBe(100);
    expect(r.ys.length).toBe(100);
  });

  it('always preserves the first and last points', () => {
    const n = 500;
    const xs = Array.from({ length: n }, (_, i) => i);
    const ys = Array.from({ length: n }, (_, i) => i * 2);
    const r = lttb(xs, ys, 50);
    expect(r.xs[0]).toBe(0);
    expect(r.ys[0]).toBe(0);
    expect(r.xs[r.xs.length - 1]).toBe(n - 1);
    expect(r.ys[r.ys.length - 1]).toBe((n - 1) * 2);
  });

  it('throws on mismatched xs / ys lengths', () => {
    expect(() => lttb([1, 2, 3], [10, 20], 5)).toThrow(/xs\.length.*ys\.length/);
  });

  it('preserves visible spikes (LTTB picks min/max within buckets)', () => {
    // Construct a flat signal with one tall spike in the middle. LTTB
    // should retain a point near the spike — the spike's height drives a
    // large triangle area in its bucket, beating any flat-region point.
    const n = 1000;
    const spikeIdx = 500;
    const xs = Array.from({ length: n }, (_, i) => i);
    const ys = Array.from({ length: n }, (_, i) => (i === spikeIdx ? 100 : 0));

    const r = lttb(xs, ys, 50);
    const maxOut = Math.max(...r.ys);
    expect(maxOut).toBe(100);  // the spike was retained
  });

  it('preserves monotonicity of xs when input is monotonic', () => {
    // Chart x-axis is sim-tick index, always monotonically increasing.
    // LTTB must not reorder or duplicate xs.
    const n = 5000;
    const xs = Array.from({ length: n }, (_, i) => i);
    const ys = Array.from({ length: n }, (_, i) => Math.sin(i * 0.01) + i * 0.001);

    const r = lttb(xs, ys, 200);
    for (let i = 1; i < r.xs.length; i++) {
      expect(r.xs[i]).toBeGreaterThan(r.xs[i - 1]);
    }
  });

  it('handles the realistic Day-5-of-week scale (23,400 points → 1500 buckets)', () => {
    // The actual production decimation: max intra-week point count at 5sec
    // tick (Day 5 of any week) decimated to PORTFOLIO_CHART_LTTB_BUCKETS.
    const n = 23400;
    const xs = Array.from({ length: n }, (_, i) => i);
    const ys = Array.from({ length: n }, (_, i) =>
      1_000_000 + Math.sin(i * 0.001) * 50_000 + i * 5
    );

    const r = lttb(xs, ys, PORTFOLIO_CHART_LTTB_BUCKETS);
    expect(r.xs.length).toBe(PORTFOLIO_CHART_LTTB_BUCKETS);
    expect(r.ys.length).toBe(PORTFOLIO_CHART_LTTB_BUCKETS);
    // Endpoints retained
    expect(r.xs[0]).toBe(0);
    expect(r.xs[r.xs.length - 1]).toBe(n - 1);
  });
});

describe('sliceRange', () => {
  it('returns empty for empty input', () => {
    const r = sliceRange([], [], 0, 100);
    expect(r.xs).toEqual([]);
    expect(r.ys).toEqual([]);
  });

  it('returns empty when xMin > xMax', () => {
    const r = sliceRange([1, 2, 3], [10, 20, 30], 100, 50);
    expect(r.xs).toEqual([]);
    expect(r.ys).toEqual([]);
  });

  it('returns all points when range covers full xs span', () => {
    const r = sliceRange([1, 2, 3, 4, 5], [10, 20, 30, 40, 50], 0, 100);
    expect(r.xs).toEqual([1, 2, 3, 4, 5]);
    expect(r.ys).toEqual([10, 20, 30, 40, 50]);
  });

  it('returns empty when range is entirely below all xs', () => {
    const r = sliceRange([10, 20, 30], [1, 2, 3], 0, 5);
    expect(r.xs).toEqual([]);
    expect(r.ys).toEqual([]);
  });

  it('returns empty when range is entirely above all xs', () => {
    const r = sliceRange([10, 20, 30], [1, 2, 3], 100, 200);
    expect(r.xs).toEqual([]);
    expect(r.ys).toEqual([]);
  });

  it('includes boundary values (inclusive [xMin, xMax])', () => {
    // The user's zoom drag-select gives axis ranges that should include the
    // points at the boundary, not exclude them.
    const xs = [0, 10, 20, 30, 40];
    const ys = [0, 1, 2, 3, 4];
    const r = sliceRange(xs, ys, 10, 30);
    expect(r.xs).toEqual([10, 20, 30]);
    expect(r.ys).toEqual([1, 2, 3]);
  });

  it('slices a mid-range correctly with binary search bounds', () => {
    const xs = Array.from({ length: 1000 }, (_, i) => i);
    const ys = Array.from({ length: 1000 }, (_, i) => i * 10);
    const r = sliceRange(xs, ys, 250, 750);
    expect(r.xs[0]).toBe(250);
    expect(r.xs[r.xs.length - 1]).toBe(750);
    expect(r.xs.length).toBe(501);  // [250..750] inclusive
    expect(r.ys[0]).toBe(2500);
    expect(r.ys[r.ys.length - 1]).toBe(7500);
  });

  it('returns copies (caller-mutation safe)', () => {
    const xs = [1, 2, 3, 4, 5];
    const ys = [10, 20, 30, 40, 50];
    const r = sliceRange(xs, ys, 0, 100);
    expect(r.xs).not.toBe(xs);
    expect(r.ys).not.toBe(ys);
  });
});
