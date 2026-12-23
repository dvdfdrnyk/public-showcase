import { describe, it, expect } from "vitest";

import { logScale, MIN_PAIR_GAP } from "@/lib/chartScale";

describe("logScale — cross-month (pct)", () => {
  it("pins the largest value to the plot top", () => {
    const s = logScale([26781, 20020, 1310000, 1303000]);
    expect(s.pct(1310000)).toBeCloseTo(85, 5);
  });

  it("keeps a small month legible while still showing it is much smaller (growth over time)", () => {
    // Feb $27k vs May $1.3M (~50x). A linear scale crushes Feb to a ~2% sliver; the log scale keeps it
    // readable AND clearly shorter than May, so the rise over time reads at a glance.
    const s = logScale([26781, 20020, 1310000, 1303000]);
    const feb = s.pct(26781);
    const may = s.pct(1310000);
    expect(feb).toBeGreaterThan(20); // legible, not a sliver
    expect(may - feb).toBeGreaterThan(30); // and clearly shorter than the big month
  });

  it("maps equal ratios to equal pixel gaps (true log behaviour)", () => {
    const s = logScale([100, 1000, 10000]); // three values, one decade apart each
    const gapHi = s.pct(10000) - s.pct(1000);
    const gapLo = s.pct(1000) - s.pct(100);
    expect(gapHi).toBeCloseTo(gapLo, 5); // one decade == one fixed step, anywhere on the axis
  });

  it("flags log scaling once the spread is wide enough to matter", () => {
    expect(logScale([20000, 1300000]).logScaled).toBe(true); // ~65x
    expect(logScale([100000, 130000]).logScaled).toBe(false); // 1.3x
  });
});

describe("logScale — within-month (pair)", () => {
  it("separates a near-equal credit/debit pair so the larger is clearly larger", () => {
    // May credits $1,310k vs debits $1,303k (~0.5% apart) read as the same height on a raw log scale.
    const s = logScale([1310000, 1303000]);
    const [credits, debits] = s.pair(1310000, 1303000);
    expect(credits).toBeGreaterThan(debits);
    expect(credits - debits).toBeGreaterThanOrEqual(MIN_PAIR_GAP - 1e-6); // at least the minimum visible gap
  });

  it("returns heights in argument order (smaller side dropped wherever it sits)", () => {
    const s = logScale([1303000, 1310000]);
    const [credits, debits] = s.pair(1303000, 1310000); // credits is the SMALLER side here
    expect(debits).toBeGreaterThan(credits);
    expect(debits - credits).toBeGreaterThanOrEqual(MIN_PAIR_GAP - 1e-6);
  });

  it("keeps the real (larger) gap when a pair already differs a lot — does not shrink it", () => {
    const s = logScale([1000000, 10000]); // 100x apart within the pair
    const [hi, lo] = s.pair(1000000, 10000);
    expect(hi - lo).toBeGreaterThan(MIN_PAIR_GAP); // bigger than the floor
    expect(lo).toBeCloseTo(s.pct(10000), 5); // smaller bar stays at its true log height, not raised
  });

  it("renders equal values at equal heights (nothing to disambiguate)", () => {
    const s = logScale([500000, 500000]);
    const [a, b] = s.pair(500000, 500000);
    expect(a).toBeCloseTo(b, 5);
  });

  it("leaves a zero side at zero", () => {
    const s = logScale([100000, 0]);
    const [a, b] = s.pair(100000, 0);
    expect(b).toBe(0);
    expect(a).toBeGreaterThan(0);
  });
});

describe("logScale — safety", () => {
  it("never divides by zero on an empty or all-zero series", () => {
    expect(() => logScale([])).not.toThrow();
    const s = logScale([0, 0]);
    expect(s.pct(0)).toBe(0);
  });
});
