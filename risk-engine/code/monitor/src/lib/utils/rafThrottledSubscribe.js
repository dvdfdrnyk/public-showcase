// Throttle a subscribe-shaped emitter callback so the callback fires at most
// once per animation frame, with all intermediate payloads preserved in a
// batch (newest last). Designed for per-tick chart subscribers
// (PortfolioChart + PositionPathsGrid) where the upstream emitter fires
// faster than Plotly can keep up at 50+ positions / high speeds.
//
// Discuss-phase 2026-05-24 (STATE.md):
//   Q1 = Hybrid rAF + caller-driven flush      (mechanism)
//   Q2 = Speed-agnostic; trust rAF cap          (no extra Hz knob)
//   Q3 = Shared helper, applied to both         (one source of truth)
//   Q4 = B+C hybrid; batch-passing callback     (preserves zoom data)
//   Q5 = Expose flush() defensively             (no caller today)
//
// Source-agnostic refactor — Slice C (2026-05-24):
//   The first argument is now a generic `subscribeFn: (handler) => unsubscribe`
//   instead of a Zustand-shaped store. Callers pass any subscribe-like
//   function: the tick-subscriber registry's `subscribeTick`, a Zustand
//   `store.subscribe.bind(store)`, or any future emitter that matches the
//   contract. The helper has no opinion about the payload shape — the batch
//   it hands to the callback is just `Payload[]` where Payload is whatever
//   the upstream emitter sent.
//
// Hz cap on top of rAF — follow-up slice (2026-05-22):
//   Pure rAF coalesce can't reduce call count when emit rate is below rAF
//   rate (~60Hz). At speed=10 the tick interval is 100ms (10Hz emit), so
//   batch size is typically 1 and every tick fires a redraw. To reduce
//   redraws below the tick rate, add a min-interval gate (`minIntervalMs`,
//   default 250 = 4Hz):
//     - drain() reads Date.now() and compares against `lastDrainTime`. If
//       the gap is < minIntervalMs, drain reschedules rAF and bails without
//       invoking the callback. Batch keeps growing across deferred frames —
//       no payloads are dropped, they coalesce.
//     - `lastDrainTime` updates only on auto-drain (the rAF path).
//     - flush() bypasses the cap (force-drain immediately) AND does NOT
//       update lastDrainTime — defensive caller-driven flush wins over
//       throttle, and the cap window continues from the prior auto-drain
//       so subsequent auto-drains aren't shifted by an explicit flush.
//   Pass minIntervalMs=0 to disable the cap entirely (pre-Hz-cap behavior).
//
// Discuss-phase 2026-05-22 (Hz cap):
//   Q1 = D Configurable via 3rd arg, default 4Hz (250ms)
//   Q2 = A Gate inside drain(); reschedule rAF if too soon
//   Q3 = A flush() bypasses cap; does NOT update lastDrainTime
//   Q4 = A Post-ship chrome-devtools-mcp trace at 50pos/speed=10/line-mode
//
// Not a React hook — caller wraps inside its own useEffect and returns the
// helper's unsubscribe() from the cleanup. This matches the existing pattern
// at PortfolioChart.jsx / PositionPathsGrid.jsx and lets the helper stay
// node-testable without jsdom (per useSimulation.test.js line 13: "vitest's
// default node env lacks DOM globals").
//
// Usage (tick registry, default 4Hz cap):
//   import { subscribeTick } from 'src/store/index.js';
//   const { unsubscribe, flush } = rafThrottledSubscribe(subscribeTick, (batch) => {
//     // batch is TickPayload[] — newest last. Caller decides what to do:
//     //   - read batch[batch.length - 1] for latest-only redraws
//     //   - iterate batch[] for batched extendTraces
//     //   - segment around structural mid-batch changes (week reset, etc.)
//   });
//   return unsubscribe;
//
// Usage (custom Hz cap):
//   rafThrottledSubscribe(subscribeFn, callback, 125);  // 8 Hz
//   rafThrottledSubscribe(subscribeFn, callback, 0);    // no cap (pre-slice)
//
// Usage (Zustand fallback, if ever needed):
//   const subscribeFn = (cb) => useStore.subscribe(cb);
//   rafThrottledSubscribe(subscribeFn, callback);
//
// Slice 4 (2026-05-25 night-2) — speed-aware dynamic cap. The 3rd arg can
// now be a () => number function instead of a constant; the function is
// invoked per drain to compute the current cap. Lets chart subscribers
// tighten the cap as sim speed rises (e.g., at speed=100 the user is in
// fast-scrub mode and 1 Hz is acceptable; at speed=1 they want smooth
// playback and the cap should be loose).
//
//   rafThrottledSubscribe(subscribeFn, callback, () => {
//     const speed = useStore.getState().params.speed;
//     return Math.max(100, Math.min(1000, speed * 50));
//   });
//
// Numeric args still work — the helper checks typeof at construction time.
//
// Drain-count instrumentation — follow-up slice (2026-05-25 night-3):
//   Cap-formula validation at speed=1 + speed=20 (Slice 4 measurement extension)
//   inferred drain rate from per-redraw cost scaling rather than counting drains
//   directly. To replace that inference with a direct count, this helper now
//   maintains a module-scope aggregate counter:
//     {
//       drainEntries:  // every drain() entry past the empty-queue guard
//       flushBatch:    // every flushBatch() invocation that fires the callback
//     }
//   At a binding cap, drainEntries >> flushBatch because cap-miss reschedules
//   loop through drain() many times per actual callback fire. At a non-binding
//   cap, drainEntries ≈ flushBatch (one drain per tick, no reschedules).
//
//   Exposed on window for chrome-devtools-mcp readback, mirroring the React
//   Profiler API style (`window.__getReconcilerAttribution` at
//   `lib/profile/reconcilerAttribution.jsx`):
//     window.__getDrainCounts()    // returns { drainEntries, flushBatch }
//     window.__resetDrainCounts()  // zeros both counters
//   Always-on — counter increments are single integer ops, no perf concern.
//   Aggregate across all helper instances (51 instances at the canonical
//   50-position fixture: PortfolioChart + 50 PositionPathsGrid cells). Future
//   per-instance breakout is a trivial upgrade if Option B asymmetric reverse-if
//   needs per-subscriber data.

const _drainCounts = { drainEntries: 0, flushBatch: 0 };

if (typeof globalThis !== 'undefined') {
  globalThis.__getDrainCounts = () => ({ ..._drainCounts });
  globalThis.__resetDrainCounts = () => {
    _drainCounts.drainEntries = 0;
    _drainCounts.flushBatch = 0;
  };
}

export function rafThrottledSubscribe(subscribeFn, callback, minIntervalMsOrFn = 250) {
  // Resolve constant-vs-function once at construction. Per-drain cost is one
  // function call (cheap) regardless of whether the cap is dynamic.
  const getMinInterval = typeof minIntervalMsOrFn === 'function'
    ? minIntervalMsOrFn
    : () => minIntervalMsOrFn;

  let queue = [];
  let rafId = null;
  let subscribed = true;
  // First drain is always cap-satisfied — Date.now() - (-Infinity) is +Infinity.
  let lastDrainTime = -Infinity;

  const flushBatch = () => {
    if (queue.length === 0) return;
    _drainCounts.flushBatch++;
    const batch = queue;
    queue = [];
    try {
      callback(batch);
    } catch (err) {
      // Don't re-queue a failed batch — it would compound on the next frame.
      // Surface the error so failures aren't silently swallowed; the
      // subscription itself stays alive so the next state change can recover.
      // eslint-disable-next-line no-console
      console.error('[rafThrottledSubscribe] callback threw:', err);
    }
  };

  const drain = () => {
    rafId = null;
    if (!subscribed) return;
    if (queue.length === 0) return;
    _drainCounts.drainEntries++;
    const now = Date.now();
    const minIntervalMs = getMinInterval();
    if (now - lastDrainTime < minIntervalMs) {
      // Hz cap: defer to the next frame. Batch keeps growing until the cap
      // window opens. No payloads are dropped.
      rafId = globalThis.requestAnimationFrame(drain);
      return;
    }
    lastDrainTime = now;
    flushBatch();
  };

  const handler = (payload) => {
    if (!subscribed) return;
    queue.push(payload);
    if (rafId == null) {
      rafId = globalThis.requestAnimationFrame(drain);
    }
  };

  const upstreamUnsub = subscribeFn(handler);

  return {
    unsubscribe() {
      if (!subscribed) return;
      subscribed = false;
      if (rafId != null) {
        globalThis.cancelAnimationFrame(rafId);
        rafId = null;
      }
      queue = [];
      upstreamUnsub();
    },
    flush() {
      if (!subscribed) return;
      if (rafId != null) {
        globalThis.cancelAnimationFrame(rafId);
        rafId = null;
      }
      // Bypass the Hz cap — defensive caller-driven flush wins over throttle.
      // Does NOT update lastDrainTime — the cap window continues from the
      // prior auto-drain so subsequent auto-drains aren't shifted by an
      // explicit flush.
      flushBatch();
    },
  };
}
