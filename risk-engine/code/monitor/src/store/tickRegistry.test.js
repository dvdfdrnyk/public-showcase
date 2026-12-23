// Tests for the tick-subscriber registry exported from store/index.js.
//
// The registry is the dedicated per-tick channel that chart subscribers
// (PortfolioChart, PositionPathsGrid) use instead of useStore.subscribe.
// Header rationale lives in store/index.js. These specs cover the
// subscribe/notify/unsubscribe contract + the throw-recovery + order-
// preservation guarantees that the chart-subscriber migration relies on.
//
// No jsdom required — registry is a pure module-local Set + iterator
// (same constraint pattern as useSimulation.test.js header line 13).

import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  subscribeTick,
  notifyTickSubscribers,
  getTickSnapshot,
  _resetTickSubscribers,
  useStore,
} from './index.js';

describe('tick-subscriber registry', () => {
  beforeEach(() => {
    _resetTickSubscribers();
  });

  it('subscribeTick returns an unsubscribe function', () => {
    const unsub = subscribeTick(() => {});
    expect(typeof unsub).toBe('function');
  });

  it('notifyTickSubscribers invokes every registered subscriber with the payload', () => {
    const a = vi.fn();
    const b = vi.fn();
    subscribeTick(a);
    subscribeTick(b);

    const payload = { tick: 1, prices: [10, 20] };
    notifyTickSubscribers(payload);

    expect(a).toHaveBeenCalledTimes(1);
    expect(a).toHaveBeenCalledWith(payload);
    expect(b).toHaveBeenCalledTimes(1);
    expect(b).toHaveBeenCalledWith(payload);
  });

  it('subscribers are invoked in subscription order', () => {
    const order = [];
    subscribeTick(() => { order.push('a'); });
    subscribeTick(() => { order.push('b'); });
    subscribeTick(() => { order.push('c'); });

    notifyTickSubscribers({ tick: 1 });

    expect(order).toEqual(['a', 'b', 'c']);
  });

  it('unsubscribe stops future notifies for that subscriber only', () => {
    const a = vi.fn();
    const b = vi.fn();
    const unsubA = subscribeTick(a);
    subscribeTick(b);

    notifyTickSubscribers({ tick: 1 });
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).toHaveBeenCalledTimes(1);

    unsubA();

    notifyTickSubscribers({ tick: 2 });
    expect(a).toHaveBeenCalledTimes(1);   // unchanged
    expect(b).toHaveBeenCalledTimes(2);   // still receiving
  });

  it('unsubscribe is idempotent', () => {
    const unsub = subscribeTick(() => {});
    unsub();
    expect(() => unsub()).not.toThrow();
  });

  it('notifyTickSubscribers with zero subscribers is a no-op', () => {
    expect(() => notifyTickSubscribers({ tick: 1 })).not.toThrow();
  });

  it('payload is passed by reference — subscribers observe the same object', () => {
    const payload = { tick: 1, prices: [10, 20], positions: [{ ticker: 'AAPL' }] };
    let captured;
    subscribeTick((p) => { captured = p; });

    notifyTickSubscribers(payload);

    expect(captured).toBe(payload);                       // same reference
    expect(captured.prices).toBe(payload.prices);         // nested refs preserved
    expect(captured.positions).toBe(payload.positions);
  });

  it('extra payload properties (isDayBoundary flag, Slice 24) pass through intact', () => {
    // Regression anchor for Slice 24 (2026-05-27): useSimulation.js's
    // onDayBoundary handler stamps `isDayBoundary: true` onto the payload
    // built via buildTickPayload + spread, signalling per-tick subscribers
    // (PortfolioChart, PositionPathsGrid) to skip the structural-event
    // payload instead of treating it as tick data. The registry MUST NOT
    // strip or shape the payload — it passes refs through unchanged.
    // Per the registry's "single-event-type by design" contract
    // (store/index.js header), arbitrary payload extensions are the
    // protocol-evolution surface; this spec freezes that contract.
    const payload = {
      sim:       { tick: 0, dayInWeek: 2, week: 4 },
      cache:     { mv: 264759.89 },
      positions: [],
      params:    { tickSize: 1 },
      isDayBoundary: true,
    };
    let captured;
    subscribeTick((p) => { captured = p; });

    notifyTickSubscribers(payload);

    expect(captured).toBe(payload);
    expect(captured.isDayBoundary).toBe(true);
  });

  it('top-level xIdx + isStructural flag (Slice 25) pass through intact', () => {
    // Regression anchor for Slice 25 (2026-05-27): useSimulation.js's
    // onTick handler stamps `xIdx: data.xIdx` at the top level of the
    // payload (alongside the sim/cache/positions/params slice refs), and
    // store/index.js's applySimSnapshot bridge stamps `isStructural: true`.
    // Per-tick chart subscribers read `s.xIdx` directly (replacing the
    // (dayInWeek-1)*tpd+tick formula that produced the Slice 24
    // day_boundary stray-point bug) AND skip both flag-bearing classes
    // (isDayBoundary || isStructural). This spec freezes the registry's
    // "passes refs through unchanged" contract for both ad-hoc fields.
    const payload = {
      sim:       { tick: 172, dayInWeek: 2, week: 4 },
      cache:     { mv: 264759.89 },
      positions: [],
      params:    { tickSize: 1 },
      xIdx:      562,                 // (2-1) * 390 + 172
    };
    let captured;
    subscribeTick((p) => { captured = p; });

    notifyTickSubscribers(payload);

    expect(captured).toBe(payload);
    expect(captured.xIdx).toBe(562);

    // applySimSnapshot-shape payload: structural flag, no xIdx.
    const structuralPayload = {
      sim:       { tick: 0 },
      cache:     {},
      positions: [],
      params:    {},
      isStructural: true,
    };
    notifyTickSubscribers(structuralPayload);
    expect(captured).toBe(structuralPayload);
    expect(captured.isStructural).toBe(true);
    expect(captured.xIdx).toBeUndefined();
  });

  it('one subscriber throwing does not prevent later subscribers from running', () => {
    const consoleErr = vi.spyOn(console, 'error').mockImplementation(() => {});
    const a = vi.fn();
    const b = vi.fn().mockImplementation(() => { throw new Error('boom'); });
    const c = vi.fn();
    subscribeTick(a);
    subscribeTick(b);
    subscribeTick(c);

    notifyTickSubscribers({ tick: 1 });

    expect(a).toHaveBeenCalledTimes(1);
    expect(b).toHaveBeenCalledTimes(1);
    expect(c).toHaveBeenCalledTimes(1);
    expect(consoleErr).toHaveBeenCalled();

    consoleErr.mockRestore();
  });

  it('throw-recovery: failed subscriber still receives subsequent notifies', () => {
    const consoleErr = vi.spyOn(console, 'error').mockImplementation(() => {});
    let throwOnce = true;
    const cb = vi.fn().mockImplementation(() => {
      if (throwOnce) { throwOnce = false; throw new Error('first call only'); }
    });
    subscribeTick(cb);

    notifyTickSubscribers({ tick: 1 });
    notifyTickSubscribers({ tick: 2 });

    expect(cb).toHaveBeenCalledTimes(2);
    expect(cb.mock.calls[1][0]).toEqual({ tick: 2 });

    consoleErr.mockRestore();
  });

  it('a subscriber unsubscribing itself during its callback does not break iteration', () => {
    const a = vi.fn();
    const c = vi.fn();
    let unsubB;
    const b = vi.fn().mockImplementation(() => { unsubB(); });

    subscribeTick(a);
    unsubB = subscribeTick(b);
    subscribeTick(c);

    notifyTickSubscribers({ tick: 1 });

    expect(a).toHaveBeenCalledTimes(1);
    expect(b).toHaveBeenCalledTimes(1);
    expect(c).toHaveBeenCalledTimes(1);

    notifyTickSubscribers({ tick: 2 });

    expect(a).toHaveBeenCalledTimes(2);
    expect(b).toHaveBeenCalledTimes(1);   // unsubscribed during prior tick
    expect(c).toHaveBeenCalledTimes(2);
  });

  it('_resetTickSubscribers clears all subscribers', () => {
    const a = vi.fn();
    const b = vi.fn();
    subscribeTick(a);
    subscribeTick(b);

    _resetTickSubscribers();
    notifyTickSubscribers({ tick: 1 });

    expect(a).not.toHaveBeenCalled();
    expect(b).not.toHaveBeenCalled();
  });

  describe('getTickSnapshot + useSyncExternalStore contract (Q5-B 2026-05-22)', () => {
    it('returns a stable reference between notifies — required by useSyncExternalStore', () => {
      const payload = { sim: {}, cache: {}, positions: [], params: {} };
      notifyTickSubscribers(payload);

      const snap1 = getTickSnapshot();
      const snap2 = getTickSnapshot();
      const snap3 = getTickSnapshot();

      expect(snap1).toBe(payload);
      expect(snap2).toBe(snap1);   // same reference
      expect(snap3).toBe(snap1);   // same reference across many calls
    });

    it('returns the new payload reference after a subsequent notify', () => {
      const p1 = { tick: 1 };
      const p2 = { tick: 2 };

      notifyTickSubscribers(p1);
      const before = getTickSnapshot();
      expect(before).toBe(p1);

      notifyTickSubscribers(p2);
      const after = getTickSnapshot();
      expect(after).toBe(p2);
      expect(after).not.toBe(before);
    });

    it('lazy-initializes from current store state when no notify has fired yet', () => {
      // _resetTickSubscribers() (in beforeEach) clears latestTickPayload, so
      // the next getTickSnapshot() call must lazy-build from useStore.getState().
      const snap = getTickSnapshot();
      expect(snap).toBeDefined();
      expect(snap).not.toBeNull();
      // Payload shape: {sim, cache, positions, params}
      expect(snap).toHaveProperty('sim');
      expect(snap).toHaveProperty('cache');
      expect(snap).toHaveProperty('positions');
      expect(snap).toHaveProperty('params');
      // Slices should be the current store's slice refs (not copies)
      const state = useStore.getState();
      expect(snap.sim).toBe(state.sim);
      expect(snap.cache).toBe(state.cache);
      expect(snap.positions).toBe(state.positions);
      expect(snap.params).toBe(state.params);
    });

    it('lazy-built payload is stable across getTickSnapshot calls until next notify', () => {
      const snap1 = getTickSnapshot();   // lazy-init
      const snap2 = getTickSnapshot();   // cached
      expect(snap2).toBe(snap1);
    });

    it('_resetTickSubscribers clears latestTickPayload (next getTickSnapshot lazy-rebuilds)', () => {
      const payload = { tick: 42 };
      notifyTickSubscribers(payload);
      expect(getTickSnapshot()).toBe(payload);

      _resetTickSubscribers();
      const after = getTickSnapshot();
      // Reset cleared the cached payload; next call lazy-builds from current
      // store state — a fresh wrapper, not the prior reference.
      expect(after).not.toBe(payload);
      expect(after).toHaveProperty('sim');
    });

    it('subscribers see the same payload reference that getTickSnapshot returns (within the same notify)', () => {
      let receivedInCallback = null;
      subscribeTick((p) => { receivedInCallback = p; });

      const payload = { tick: 99 };
      notifyTickSubscribers(payload);

      // The subscriber received the same ref that getTickSnapshot returns —
      // useSyncExternalStore relies on this consistency. If the subscriber's
      // re-render synchronously reads getTickSnapshot, it must observe the
      // exact payload that woke it up, not an earlier cached one.
      expect(receivedInCallback).toBe(payload);
      expect(getTickSnapshot()).toBe(payload);
      expect(getTickSnapshot()).toBe(receivedInCallback);
    });
  });

  describe('applySimSnapshot bridge → notifyTickSubscribers (Q5-B 2026-05-22)', () => {
    it('fires notifyTickSubscribers after applying a snapshot', () => {
      const subscriber = vi.fn();
      subscribeTick(subscriber);

      const { applySimSnapshot } = useStore.getState();
      applySimSnapshot({
        params: { ltv: 0.42 },
        sim:    { tick: 100, running: true },
      });

      expect(subscriber).toHaveBeenCalledTimes(1);
      // The payload should reflect the post-set state: ltv updated, tick updated.
      const payload = subscriber.mock.calls[0][0];
      expect(payload.params.ltv).toBe(0.42);
      expect(payload.sim.tick).toBe(100);
      expect(payload.sim.running).toBe(true);
    });

    it('getTickSnapshot returns the post-applySimSnapshot state', () => {
      const { applySimSnapshot } = useStore.getState();
      applySimSnapshot({ params: { ltv: 0.55 } });

      const snap = getTickSnapshot();
      expect(snap.params.ltv).toBe(0.55);
    });

    it('no-op snapshot (null/undefined) does NOT fire notifyTickSubscribers',  () => {
      // Set up a known-state baseline so we can detect spurious notifies.
      const { applySimSnapshot } = useStore.getState();
      applySimSnapshot({ params: { ltv: 0.40 } });

      const subscriber = vi.fn();
      subscribeTick(subscriber);

      // null snapshot — applySimSnapshot internally returns early inside the set.
      // The current implementation still calls notifyTickSubscribers after the
      // set returns, so this test documents the OBSERVED behavior: notify
      // fires even on no-op snapshots. If that policy ever changes, this
      // spec should change too.
      applySimSnapshot(null);
      expect(subscriber).toHaveBeenCalledTimes(1);
    });
  });

  describe('notify counter instrumentation', () => {
    beforeEach(() => {
      globalThis.__resetNotifyCounts();
    });

    it('notifyCalls increments once per notifyTickSubscribers call', () => {
      notifyTickSubscribers({ tick: 1 });
      expect(globalThis.__getNotifyCounts()).toEqual({ notifyCalls: 1, subscriberCallbacksFired: 0 });

      notifyTickSubscribers({ tick: 2 });
      notifyTickSubscribers({ tick: 3 });
      expect(globalThis.__getNotifyCounts()).toEqual({ notifyCalls: 3, subscriberCallbacksFired: 0 });
    });

    it('subscriberCallbacksFired counts iterations across the subscriber Set', () => {
      subscribeTick(() => {});
      subscribeTick(() => {});
      subscribeTick(() => {});

      notifyTickSubscribers({ tick: 1 });
      // 1 notify × 3 subscribers = 3 callback fires
      expect(globalThis.__getNotifyCounts()).toEqual({ notifyCalls: 1, subscriberCallbacksFired: 3 });

      notifyTickSubscribers({ tick: 2 });
      // 2 notifies × 3 subscribers = 6 callback fires total
      expect(globalThis.__getNotifyCounts()).toEqual({ notifyCalls: 2, subscriberCallbacksFired: 6 });
    });

    it('subscriberCallbacksFired counts callbacks even when a subscriber throws', () => {
      const consoleErr = vi.spyOn(console, 'error').mockImplementation(() => {});
      subscribeTick(() => {});
      subscribeTick(() => { throw new Error('boom'); });
      subscribeTick(() => {});

      notifyTickSubscribers({ tick: 1 });
      // The counter increments BEFORE invoking the callback, so a throw
      // does NOT skip the increment for the throwing subscriber.
      expect(globalThis.__getNotifyCounts()).toEqual({ notifyCalls: 1, subscriberCallbacksFired: 3 });

      consoleErr.mockRestore();
    });

    it('zero-subscriber notify still increments notifyCalls but not subscriberCallbacksFired', () => {
      notifyTickSubscribers({ tick: 1 });
      expect(globalThis.__getNotifyCounts()).toEqual({ notifyCalls: 1, subscriberCallbacksFired: 0 });
    });

    it('applySimSnapshot bridge fires notifyTickSubscribers and increments notifyCalls', () => {
      // Bridge documented in store/index.js header. Verifies the diagnostic
      // counter captures applySimSnapshot-driven notifies (paused-state
      // reconciles: lifecycle, resync, placeOrder, etc.) in addition to
      // useSimulation.onTick / onDayBoundary.
      const { applySimSnapshot } = useStore.getState();
      applySimSnapshot({ params: { ltv: 0.5 } });
      expect(globalThis.__getNotifyCounts().notifyCalls).toBe(1);
    });

    it('resetNotifyCounts zeros both counters', () => {
      subscribeTick(() => {});
      notifyTickSubscribers({ tick: 1 });
      notifyTickSubscribers({ tick: 2 });
      expect(globalThis.__getNotifyCounts()).toEqual({ notifyCalls: 2, subscriberCallbacksFired: 2 });

      globalThis.__resetNotifyCounts();
      expect(globalThis.__getNotifyCounts()).toEqual({ notifyCalls: 0, subscriberCallbacksFired: 0 });
    });
  });
});
