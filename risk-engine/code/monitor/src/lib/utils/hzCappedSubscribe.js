// Hz-cap a subscribe-shaped emitter callback so the callback fires at most
// once per minIntervalMs with ONLY the latest payload (no batching). Designed
// for React useSyncExternalStore subscribers wired through the tick-subscriber
// registry — MetricCards + CreditDashboard per the Q5-B 2026-05-22 migration,
// and any future component migrations.
//
// Why a sibling helper instead of reusing rafThrottledSubscribe:
//   rafThrottledSubscribe batches every emit into Payload[] and fires per
//   animation frame (capped by minIntervalMs). That batching is essential
//   for chart subscribers iterating extendTraces over every queued payload —
//   payloads cannot be dropped because Plotly's incremental redraw needs the
//   full sequence to keep the line trace contiguous. React useSyncExternalStore
//   subscribers, by contrast, only need a no-arg signal that the snapshot has
//   changed; React re-reads getSnapshot independently and only the LATEST
//   payload matters (intermediate payloads are skipped renders). Hz-capping
//   without rAF + without batching is a thinner, more direct match.
//
// Discuss-phase 2026-05-25 (STATE.md):
//   Q1 = B  New dedicated helper            (over registry-level / inline / reuse-rAF)
//   Q2 = C  Configurable, default 4Hz        (250 ms; matches rafThrottledSubscribe default)
//   Q3 = A  Just MetricCards + CreditDashboard this slice
//   Q4 = A  Keep getTickSnapshot reading real-time payload; no per-window frozen snapshot
//
// Pass minIntervalMs=0 to disable the cap entirely (every emit fires
// synchronously — useful for tests, or for non-React subscribers that want
// pass-through semantics through the same helper shape).
//
// Not a React hook — caller wraps inside their useSyncExternalStore subscribe
// argument (defined at module scope to satisfy React's "stable subscribe
// reference" contract). Matches the rafThrottledSubscribe pattern.
//
// Usage with useSyncExternalStore:
//   import { hzCappedSubscribe } from '...';
//   import { subscribeTick, getTickSnapshot } from '../../store/index.js';
//   const subscribeTickHzCapped = (cb) =>
//     hzCappedSubscribe(subscribeTick, cb).unsubscribe;
//   // inside component:
//   const tick = useSyncExternalStore(subscribeTickHzCapped, getTickSnapshot);
//
// Usage (custom Hz cap):
//   hzCappedSubscribe(subscribeFn, callback, 500);   // 2 Hz
//   hzCappedSubscribe(subscribeFn, callback, 0);     // no cap

export function hzCappedSubscribe(subscribeFn, callback, minIntervalMs = 250) {
  let subscribed = true;
  // First fire is always cap-satisfied — Date.now() - (-Infinity) is +Infinity.
  let lastFireTime = -Infinity;
  let timerId = null;
  let pendingPayload = null;
  let havePending = false;

  const fireNow = () => {
    if (!subscribed) return;
    if (!havePending) return;
    const payload = pendingPayload;
    pendingPayload = null;
    havePending = false;
    lastFireTime = Date.now();
    try {
      callback(payload);
    } catch (err) {
      // Surface the error so failures aren't silently swallowed; the
      // subscription itself stays alive so the next emit can recover.
      // eslint-disable-next-line no-console
      console.error('[hzCappedSubscribe] callback threw:', err);
    }
  };

  const fireFromTimer = () => {
    timerId = null;
    fireNow();
  };

  const handler = (payload) => {
    if (!subscribed) return;
    // Latest-wins: overwrite any pending payload from earlier in the cap
    // window. React useSyncExternalStore consumers only care about the
    // freshest snapshot — intermediate snapshots are skipped renders.
    pendingPayload = payload;
    havePending = true;
    if (timerId != null) return;  // a fire is already scheduled

    const now = Date.now();
    const elapsed = now - lastFireTime;
    if (elapsed >= minIntervalMs) {
      // Cap window is open — fire synchronously, no timer needed.
      fireNow();
    } else {
      // Cap window is closed — schedule the next fire for when it opens.
      timerId = globalThis.setTimeout(fireFromTimer, minIntervalMs - elapsed);
    }
  };

  const upstreamUnsub = subscribeFn(handler);

  return {
    unsubscribe() {
      if (!subscribed) return;
      subscribed = false;
      if (timerId != null) {
        globalThis.clearTimeout(timerId);
        timerId = null;
      }
      pendingPayload = null;
      havePending = false;
      upstreamUnsub();
    },
    flush() {
      if (!subscribed) return;
      if (!havePending) return;
      if (timerId != null) {
        globalThis.clearTimeout(timerId);
        timerId = null;
      }
      // Bypass the cap — defensive caller-driven flush wins over throttle.
      // Does NOT update lastFireTime — matches rafThrottledSubscribe's
      // Q3=A precedent: subsequent auto-fires continue from the prior
      // auto-fire's cap window, so an explicit flush doesn't shift future
      // auto-cadence.
      const payload = pendingPayload;
      pendingPayload = null;
      havePending = false;
      try {
        callback(payload);
      } catch (err) {
        // eslint-disable-next-line no-console
        console.error('[hzCappedSubscribe] callback threw:', err);
      }
    },
  };
}
