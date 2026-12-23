// Top-level store — replaces Beta 6 global `S` object (line 2329).
// Uses Zustand + immer middleware so action bodies can read like imperative mutations
// (`state.sim.tick++`) while still producing immutable updates under the hood.
import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';

import { createPositionsSlice } from './positionsSlice.js';
import { createParamsSlice }    from './paramsSlice.js';
import { createSimSlice }       from './simSlice.js';
import { createCacheSlice }     from './cacheSlice.js';
import { createUiSlice }        from './uiSlice.js';

export const useStore = create(immer((set, get) => ({
  ...createPositionsSlice(set, get),
  ...createParamsSlice(set, get),
  ...createSimSlice(set, get),
  ...createCacheSlice(set, get),
  ...createUiSlice(set, get),

  // ── C.4: backend session id + snapshot reconcile ────────────────────────
  //
  // The frontend is a thin client for the backend sim session living at
  // /api/sim/<sessionId>. `useSimulation` bootstraps the id on mount (reads
  // from URL query param `?session=<uuid>` or POSTs to /api/sim/session and
  // writes the id back via history.replaceState). All REST control helpers
  // (lib/api/sim.js) take the id from this slot; reading it via
  // `useStore.getState().sessionId` is what most non-React call sites do.
  sessionId: null,
  setSessionId: (id) => set(state => { state.sessionId = id; }),

  // Reconcile a full backend session snapshot into the local store. Used after
  // every REST control response and after a `resync` SSE event triggers a
  // GET /api/sim/:id refetch. `Object.assign` is intentional — backend
  // snapshots only carry fields the backend tracks, so frontend-only fields
  // (sim.alertPopupOpen, params.portfolioName, cache.chartIds, etc., per
  // backend/src/sim/state.js's "Frontend-only fields explicitly EXCLUDED"
  // list) survive untouched. Positions are replaced wholesale because the
  // backend is authoritative for the array shape once a session is running.
  applySimSnapshot: (snapshot) => {
    set(state => {
      if (!snapshot) return;
      if (Array.isArray(snapshot.positions)) state.positions = snapshot.positions;
      if (snapshot.params && typeof snapshot.params === 'object') Object.assign(state.params, snapshot.params);
      if (snapshot.sim    && typeof snapshot.sim    === 'object') Object.assign(state.sim,    snapshot.sim);
      if (snapshot.cache  && typeof snapshot.cache  === 'object') Object.assign(state.cache,  snapshot.cache);
    });
    // After the set completes, refresh the tick registry's latestTickPayload
    // so useSyncExternalStore subscribers (MetricCards, CreditDashboard per
    // Q5-B 2026-05-22; future migrations) re-render with the new snapshot.
    // Covers paused-state user actions (placeOrder, markRiskLogEntryAddressed,
    // snapshotCreditAck, etc.) that flow through applySimSnapshot but don't
    // fire SSE tick frames.
    //
    // `isStructural: true` (Slice 25, 2026-05-27): the snapshot bridge
    // carries no authoritative xIdx because it's not a tick-derived event
    // — it's a paused-state/lifecycle reconcile from a REST snapshot.
    // Per-tick chart subscribers (PortfolioChart line-mode +
    // PositionPathsGrid per-cell) read `s.xIdx` directly post-Slice-25;
    // skip flag-bearing payloads (isStructural || isDayBoundary) instead
    // of treating them as tick data. Other registry consumers
    // (useSyncExternalStore quartet, useTickPayload context) ignore the
    // flag and re-read whatever fields they need from the slice refs.
    notifyTickSubscribers({
      ...buildTickPayload(get()),
      isStructural: true,
    });
  },
})));

// Non-React access (e.g. from the simulation engine running outside a component).
//   useStore.getState()     — current state snapshot
//   useStore.setState(fn)   — update state from outside React
//   useStore.subscribe(fn)  — react to changes outside React

// ── Tick-subscriber registry ────────────────────────────────────────────────
//
// Dedicated per-tick channel that bypasses Zustand entirely. Chart subscribers
// (PortfolioChart, PositionPathsGrid) register here instead of subscribing to
// useStore. The two reasons this exists:
//
//   1. Architectural lift-symmetry to 23-street NestJS: this Set + notify() shape
//      maps directly onto the NestJS service-event-emitter pattern (or
//      @nestjs/event-emitter). The NestJS port can carry the registry-of-
//      subscribers concept verbatim without dragging Zustand semantics across.
//
//   2. Decouples chart subscribers from Zustand fan-out: chart subs no longer
//      fire on every useStore.setState() — only on real ticks via
//      notifyTickSubscribers(). Future Zustand subscribers added/removed do
//      not affect the chart hot path.
//
// Single-event-type by design (no event names, no namespacing). The payload
// passed to notifyTickSubscribers() is the full bundled tick payload —
// {tick, day, dayInWeek, week, prices, openPrices, dailyHigh, dailyLow,
// dayOpenPrices, cash, mv, equityMV, positions, params}. See useSimulation.js
// onTick for the assembly site. Per Q3 the payload contains tick-mutating
// fields + render-needed stable refs; anything cadence-paced or user-action-
// driven stays on useStore.
//
// Subscribers are invoked synchronously inside notifyTickSubscribers(). One
// subscriber throwing does NOT prevent later subscribers from running — see
// the .test.js "throw-recovery" spec.
//
// useSyncExternalStore integration (Q5-B 2026-05-22):
//   `latestTickPayload` is the module-local cache of the most recent payload
//   passed through notifyTickSubscribers(). `getTickSnapshot()` returns this
//   cached ref — required by React 18's useSyncExternalStore contract, which
//   calls getSnapshot during reconciliation and demands a STABLE reference
//   between emits (returning a fresh wrapper each call triggers an infinite
//   render loop). React-rendering migrations (MetricCards + CreditDashboard
//   per Q5-B, future migrations) wire up via:
//     const tick = useSyncExternalStore(subscribeTick, getTickSnapshot);
//   The applySimSnapshot store action also fires notifyTickSubscribers so
//   paused-state reconciles (placeOrder, markRiskLogEntryAddressed, etc.)
//   propagate to migrated React UI without requiring an SSE tick frame.
const tickSubscribers = new Set();
let latestTickPayload = null;

// Notify-call counters — diagnostic instrumentation sibling of the
// _frameCounts (useSimulation.js) and _drainCounts (rafThrottledSubscribe.js)
// patterns. Used to confirm/falsify the "structural setState-to-commit
// multiplier" mechanism hypothesis (each useSyncExternalStore subscriber on
// the registry produces an independent React commit per notify rather than
// batching). Exposed on window for chrome-devtools-mcp evaluate_script
// readback:
//   window.__getNotifyCounts()    // returns { notifyCalls, subscriberCallbacksFired }
//   window.__resetNotifyCounts()  // zeros both counters
// Always-on — single integer ops, no perf concern. Aggregate across all
// notify call sites (useSimulation.onTick + onDayBoundary + applySimSnapshot).
// subscriberCallbacksFired / notifyCalls = average tickSubscribers Set size
// at notify time; useful for cross-checking the per-component reconciler
// attribution data.
const _notifyCounts = { notifyCalls: 0, subscriberCallbacksFired: 0 };

if (typeof globalThis !== 'undefined') {
  globalThis.__getNotifyCounts = () => ({ ..._notifyCounts });
  globalThis.__resetNotifyCounts = () => {
    _notifyCounts.notifyCalls = 0;
    _notifyCounts.subscriberCallbacksFired = 0;
  };
}

export const subscribeTick = (callback) => {
  tickSubscribers.add(callback);
  return () => { tickSubscribers.delete(callback); };
};

export const notifyTickSubscribers = (payload) => {
  // Cache the payload BEFORE iterating subscribers — useSyncExternalStore
  // subscribers may synchronously re-read getTickSnapshot inside their
  // re-render and must see the new ref consistent with what their subscribe
  // callback was notified about.
  latestTickPayload = payload;
  _notifyCounts.notifyCalls++;
  for (const cb of tickSubscribers) {
    _notifyCounts.subscriberCallbacksFired++;
    try { cb(payload); }
    catch (err) {
      // eslint-disable-next-line no-console
      console.error('[risk-engine] tick subscriber threw:', err);
    }
  }
};

// React 18 useSyncExternalStore getSnapshot — returns the cached latest tick
// payload. Lazy-initializes from the current store state if no tick has fired
// yet (e.g. dashboard component mount before sim start). After the first
// initialization the same reference is returned across calls until the next
// notifyTickSubscribers() updates it, satisfying useSyncExternalStore's
// stable-snapshot contract.
export const getTickSnapshot = () => {
  if (latestTickPayload == null) {
    latestTickPayload = buildTickPayload(useStore.getState());
  }
  return latestTickPayload;
};

// Test-only — exposed so the registry's spec file can assert empty state
// between specs. Production code MUST NOT call this; subscribers are
// responsible for their own unsubscribe.
export const _resetTickSubscribers = () => {
  tickSubscribers.clear();
  latestTickPayload = null;
};

// Build a tick payload from the current store state. The payload is a 4-slice
// view (sim, cache, positions, params) of the store at the moment of the
// notify — passed as stable references so subscribers can read whatever
// fields they need without paying copy cost. immer produces new sim/cache/
// params refs on each setState that touches them, so subscribers observe
// per-tick mutations correctly even though the payload "wraps" the slices.
//
// Why the full slice refs instead of an explicit field list: chart subscribers
// touch many fields (running, paused, week, tick, dayInWeek, prices,
// benchPath, ohlcDays, ohlcTicks, chartMode, tickSize, ...). Enumerating
// each field in the payload would add bookkeeping with no semantic benefit —
// ref-passing the slice is the same effective cost. The contract is "the
// 4 store slices the engine considers tick-relevant"; if Slice C scope grows
// to non-chart subscribers with narrower needs, those subs simply ignore
// fields they don't read.
//
// 23-street NestJS lift: the service-event-emitter equivalent passes a DTO with
// the same 4-slice shape (RiskState / Cache / Positions / Params) — refs in
// the NestJS process, deep-cloned only at the protocol boundary if/when the
// payload crosses processes.
export const buildTickPayload = (state) => ({
  sim:       state.sim,
  cache:     state.cache,
  positions: state.positions,
  params:    state.params,
});
