// Per-tick chart trace decimation helpers for line-mode Plotly traces.
//
// At long sim runs the line-mode portfolio + benchmark traces accumulate
// unbounded via Plotly.extendTraces (PortfolioChart.jsx:328-331). At max
// intra-week point count (Day 5 of any week at 5sec tick = ~23,400 points)
// every redraw recomputes axis scaling + SVG path geometry over the full
// trace. Measurement-confirmed regression: per-redraw cost grew 123 ms
// (speed=10) → 216 ms (speed=20) at 1.8× intra-week data accumulation
// between the 2026-05-25 cap-validation traces. This helper supplies the
// algorithm primitives that let chart subscribers decimate the trace to a
// fixed visual-budget size while preserving the visual shape — and slice
// out the full-fidelity range when the user zooms in.
//
// Discuss-phase 2026-05-25 (STATE.md):
//   Q1 = B+C hybrid                              (LTTB default + accumulator + zoom-swap)
//   Q2 = A fixed 1500 buckets                    (module-scope named constant; easy to retune)
//   Q3 = A2 pragmatic measurement gate           (existing speed=10 baseline as before; fresh after)
//   Q4 = C shared helper + PortfolioChart only   (PositionPathsGrid sibling slice picks up trivially)
//   Q5 = γ threshold-triggered                   (Plotly.extendTraces below 1500 + not zoomed,
//                                                 Plotly.react with LTTB above. PIVOT from initial
//                                                 β-always-Plotly.react choice after the post-
//                                                 implementation measurement showed β regressed
//                                                 per-redraw cost at intra-week-mid N: 124 →
//                                                 153 ms at speed=10/Day 4. γ keeps extendTraces
//                                                 below the threshold to avoid the regression.)
//
// Architecture notes:
//   - The helper is algorithm-only — no React, no Plotly, no accumulator state.
//     Components own the accumulator (useRef of {xs, ys} per trace) and call
//     these functions per drain. Keeps the helper node-testable without jsdom
//     (matches the rafThrottledSubscribe / hzCappedSubscribe pattern).
//   - LTTB (Largest-Triangle-Three-Buckets) preserves visual shape via min/max
//     bucket selection: each of `targetCount - 2` interior buckets contributes
//     the point that forms the largest triangle with the previously selected
//     point and the average of the next bucket. Endpoints (first + last) are
//     always retained. The principle the user locked at the rAF slice Q4
//     ("zoom-in must show all data points in the zoomed range") is preserved
//     via the separate accumulator + sliceRange path; LTTB is the DEFAULT
//     unzoomed view only.
//   - sliceRange assumes xs is monotonically non-decreasing (the chart x-axis
//     is sim-tick index, always monotonic). Binary search bounds (start, end).
//
// Why threshold-triggered (Q5 γ) over always-Plotly.react (Q5 β):
//   - Post-implementation measurement of β at speed=10 / Day 4 (accumulator
//     ~14k pts → LTTB 1500): 300.5 ms/sec Plotly (~153 ms/drain), vs the
//     pre-decimation baseline of 246.8 ms/sec (~124 ms/drain). β REGRESSED
//     at this intra-week-mid N because Plotly.react with 1500 points is
//     more expensive than extendTraces appending to a ~14k-point trace.
//   - γ keeps extendTraces below the threshold (matches pre-decimation
//     cost at low/mid N), then transitions to Plotly.react with LTTB once
//     the accumulator crosses 1500 (bounded cost at high N where the
//     pre-decimation path would have scaled to 250+ ms/drain).
//   - The full-rebuild Plotly.react path is still used: on zoom-in (to
//     swap in sliceRange of the zoomed range), on every drain once the
//     threshold has been crossed (LTTB / sliceRange depending on zoom).
//     OHLC mode at PortfolioChart.jsx:434-438 uses this pattern with no
//     flicker — empirical precedent for the react-per-drain semantics.
//
// Why not extendTraces + periodic restyle (Q5 α alternative):
//   - Cheapest per-drain everywhere but requires tracking Plotly-internal
//     length separately from accumulator length + handling restyle-mid-
//     stream-then-extend edge cases. γ achieves the same low-N cost with
//     less state complexity.
//
// Usage at the per-drain callback (line mode only):
//   import { lttb, sliceRange, PORTFOLIO_CHART_LTTB_BUCKETS } from '...';
//
//   // Append new points to the accumulator (per drain in line mode)
//   acc.xs.push(...newXs);
//   acc.ys.push(...newYs);
//
//   // Pick what to feed Plotly based on zoom state
//   let viewXs, viewYs;
//   if (isZoomedIn) {
//     // Zoom-in handler: hand Plotly the full-fidelity slice of the zoomed range
//     ({ xs: viewXs, ys: viewYs } = sliceRange(acc.xs, acc.ys, zoomX0, zoomX1));
//   } else {
//     // Default: LTTB decimation
//     ({ xs: viewXs, ys: viewYs } = lttb(acc.xs, acc.ys, PORTFOLIO_CHART_LTTB_BUCKETS));
//   }
//   Plotly.react(el, [{ ...trace0, x: viewXs, y: viewYs }, ...], buildLayout(...));
//
// Structural reset (week boundary, sim end, mode flip): caller resets the
// accumulator (`acc.xs.length = 0; acc.ys.length = 0`) AND resets any zoom
// state — the new trace starts fresh.

// Default target bucket count for the PortfolioChart default-view trace.
// ~2× Nyquist at typical 400-800px chart widths (1500 / 2 = 750 visual pixels).
// Generous buffer for visual fidelity; tune empirically post-measurement.
//
// Per Q2 feedback_structure_lock_content_provisional: structure (named
// constant at top of module) is locked; content (the 1500 value) is trivially
// adjustable from a single source-of-truth point.
export const PORTFOLIO_CHART_LTTB_BUCKETS = 1500;

/**
 * Largest-Triangle-Three-Buckets downsampling. Preserves visual shape by
 * selecting the point in each bucket that forms the largest triangle with
 * the previously selected point and the next bucket's centroid.
 *
 * @param {number[]} xs - x values (monotonically non-decreasing)
 * @param {number[]} ys - y values (paired with xs by index)
 * @param {number} targetCount - desired output point count
 * @returns {{xs: number[], ys: number[]}} - decimated arrays
 *
 * Edge cases:
 *   - n === 0: returns empty {xs, ys}
 *   - n <= targetCount: returns copies of inputs (no decimation needed)
 *   - targetCount <= 2: returns just the first and last points (or first only if n === 1)
 *   - xs.length !== ys.length: throws (caller bug)
 */
export function lttb(xs, ys, targetCount) {
  if (xs.length !== ys.length) {
    throw new Error(
      `lttb: xs.length (${xs.length}) !== ys.length (${ys.length})`
    );
  }
  const n = xs.length;
  if (n === 0) return { xs: [], ys: [] };
  if (n === 1) return { xs: [xs[0]], ys: [ys[0]] };
  if (n <= targetCount) return { xs: xs.slice(), ys: ys.slice() };
  if (targetCount <= 2) {
    return { xs: [xs[0], xs[n - 1]], ys: [ys[0], ys[n - 1]] };
  }

  const sampledXs = new Array(targetCount);
  const sampledYs = new Array(targetCount);

  // Endpoints always retained
  sampledXs[0] = xs[0];
  sampledYs[0] = ys[0];
  sampledXs[targetCount - 1] = xs[n - 1];
  sampledYs[targetCount - 1] = ys[n - 1];

  const bucketSize = (n - 2) / (targetCount - 2);
  let aIdx = 0;

  for (let i = 0; i < targetCount - 2; i++) {
    // Next-bucket centroid for the "third triangle vertex"
    const avgRangeStart = Math.floor((i + 1) * bucketSize) + 1;
    let avgRangeEnd = Math.floor((i + 2) * bucketSize) + 1;
    avgRangeEnd = Math.min(avgRangeEnd, n);
    const avgRangeLength = avgRangeEnd - avgRangeStart;

    let avgX = 0;
    let avgY = 0;
    for (let idx = avgRangeStart; idx < avgRangeEnd; idx++) {
      avgX += xs[idx];
      avgY += ys[idx];
    }
    avgX /= avgRangeLength;
    avgY /= avgRangeLength;

    // Current bucket — scan for the max-area triangle
    const rangeStart = Math.floor(i * bucketSize) + 1;
    const rangeEnd = Math.floor((i + 1) * bucketSize) + 1;

    const pointAX = xs[aIdx];
    const pointAY = ys[aIdx];

    let maxArea = -1;
    let maxAreaIdx = rangeStart;

    for (let idx = rangeStart; idx < rangeEnd; idx++) {
      // 2× signed-triangle area (absolute) — the 0.5 factor is constant, so
      // we skip multiplying and compare scaled values directly.
      const area = Math.abs(
        (pointAX - avgX) * (ys[idx] - pointAY) -
        (pointAX - xs[idx]) * (avgY - pointAY)
      );

      if (area > maxArea) {
        maxArea = area;
        maxAreaIdx = idx;
      }
    }

    sampledXs[i + 1] = xs[maxAreaIdx];
    sampledYs[i + 1] = ys[maxAreaIdx];
    aIdx = maxAreaIdx;
  }

  return { xs: sampledXs, ys: sampledYs };
}

/**
 * Slice the accumulator to points whose x lies in [xMin, xMax] (inclusive).
 * Used by the zoom-in handler to feed Plotly the full-fidelity data for the
 * user's zoomed range. Binary search on monotonic xs.
 *
 * @param {number[]} xs - x values (monotonically non-decreasing; required)
 * @param {number[]} ys - y values (paired with xs by index)
 * @param {number} xMin - lower bound (inclusive)
 * @param {number} xMax - upper bound (inclusive)
 * @returns {{xs: number[], ys: number[]}} - sliced arrays
 *
 * Edge cases:
 *   - Empty input: returns empty
 *   - xMin > xMax: returns empty
 *   - Range entirely outside xs: returns empty
 *   - Range covers all of xs: returns copies of inputs
 */
export function sliceRange(xs, ys, xMin, xMax) {
  if (xs.length === 0 || xMin > xMax) {
    return { xs: [], ys: [] };
  }

  // Binary search for first index where xs[i] >= xMin
  let lo = 0;
  let hi = xs.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (xs[mid] < xMin) lo = mid + 1;
    else hi = mid;
  }
  const startIdx = lo;

  // Binary search for first index where xs[i] > xMax (exclusive end)
  lo = startIdx;
  hi = xs.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (xs[mid] <= xMax) lo = mid + 1;
    else hi = mid;
  }
  const endIdx = lo;

  return {
    xs: xs.slice(startIdx, endIdx),
    ys: ys.slice(startIdx, endIdx),
  };
}
