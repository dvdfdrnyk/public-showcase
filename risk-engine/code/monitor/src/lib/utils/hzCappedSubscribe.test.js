import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { hzCappedSubscribe } from './hzCappedSubscribe.js';

// Minimal subscribe-shaped source fake. Models the source-agnostic contract
// the helper expects: subscribeFn(handler) -> unsubscribe; handler invoked
// with whatever payload .emit(payload) passes. Works for the tick registry
// (subscribeTick) or any future emitter that matches the contract.
function makeFakeSource() {
  const handlers = new Set();
  const subscribeFn = (fn) => {
    handlers.add(fn);
    return () => handlers.delete(fn);
  };
  return {
    subscribeFn,
    emit(payload) {
      for (const fn of handlers) fn(payload);
    },
    handlerCount() {
      return handlers.size;
    },
  };
}

// Manual fake-timer + Date.now mock (matches rafThrottledSubscribe.test.js's
// manual-fake-rAF pattern). Vitest v4's `vi.useFakeTimers()` does not
// intercept `globalThis.setTimeout` references across the helper module
// boundary in node env, so we replace the globals directly. `.advanceTo(t)`
// sets the wall-clock to `t` AND fires any setTimeout whose absolute deadline
// is now reached, in deadline order.
function installFakeTimersAndDateMock() {
  let nextId = 0;
  const pending = new Map();  // id -> { deadline, cb }
  let currentTime = 0;

  const dateNowSpy = vi.spyOn(Date, 'now').mockImplementation(() => currentTime);

  const origSetTimeout = globalThis.setTimeout;
  const origClearTimeout = globalThis.clearTimeout;
  globalThis.setTimeout = (cb, delay = 0) => {
    const id = ++nextId;
    pending.set(id, { deadline: currentTime + delay, cb });
    return id;
  };
  globalThis.clearTimeout = (id) => {
    pending.delete(id);
  };

  return {
    advanceTo(t) {
      currentTime = t;
      // Fire any timers whose deadline has been reached, in deadline order.
      // Re-check after each fire because a fired timer's callback may
      // schedule another setTimeout — but in this helper, fireFromTimer
      // doesn't reschedule, so a single pass suffices.
      const due = [...pending.entries()]
        .filter(([, { deadline }]) => deadline <= currentTime)
        .sort((a, b) => a[1].deadline - b[1].deadline);
      for (const [id, { cb }] of due) {
        pending.delete(id);
        cb();
      }
    },
    pendingCount() {
      return pending.size;
    },
    restore() {
      dateNowSpy.mockRestore();
      globalThis.setTimeout = origSetTimeout;
      globalThis.clearTimeout = origClearTimeout;
    },
  };
}

describe('hzCappedSubscribe', () => {
  let timers;

  beforeEach(() => {
    timers = installFakeTimersAndDateMock();
  });

  afterEach(() => {
    timers.restore();
  });

  it('first emit fires synchronously (cap is satisfied initially)', () => {
    const source = makeFakeSource();
    const cb = vi.fn();
    hzCappedSubscribe(source.subscribeFn, cb);

    source.emit({ tick: 1 });
    expect(cb).toHaveBeenCalledTimes(1);
    expect(cb).toHaveBeenCalledWith({ tick: 1 });
  });

  it('default minIntervalMs is 250 (4 Hz) — defers within window, fires latest-wins on window open', () => {
    const source = makeFakeSource();
    const cb = vi.fn();
    hzCappedSubscribe(source.subscribeFn, cb);

    // First emit at t=0 — synchronous fire (cap window opens)
    source.emit({ tick: 1 });
    expect(cb).toHaveBeenCalledTimes(1);

    // Emit at t=100ms — within 250ms cap → scheduled, not fired
    timers.advanceTo(100);
    source.emit({ tick: 2 });
    expect(cb).toHaveBeenCalledTimes(1);

    // Emit at t=200ms — still within cap → latest payload replaces pending
    timers.advanceTo(200);
    source.emit({ tick: 3 });
    expect(cb).toHaveBeenCalledTimes(1);

    // Advance past the cap window (deadline was 0 + 250 = 250) → fires with latest (tick: 3)
    timers.advanceTo(250);
    expect(cb).toHaveBeenCalledTimes(2);
    expect(cb.mock.calls[1][0]).toEqual({ tick: 3 });
  });

  it('accepts custom minIntervalMs via 3rd arg', () => {
    const source = makeFakeSource();
    const cb = vi.fn();
    hzCappedSubscribe(source.subscribeFn, cb, 100);

    source.emit({ tick: 1 });
    expect(cb).toHaveBeenCalledTimes(1);

    // Emit at t=50ms — within 100ms cap → scheduled
    timers.advanceTo(50);
    source.emit({ tick: 2 });
    expect(cb).toHaveBeenCalledTimes(1);

    // Advance to t=100ms — fires
    timers.advanceTo(100);
    expect(cb).toHaveBeenCalledTimes(2);
    expect(cb.mock.calls[1][0]).toEqual({ tick: 2 });
  });

  it('minIntervalMs=0 disables the cap (every emit fires synchronously)', () => {
    const source = makeFakeSource();
    const cb = vi.fn();
    hzCappedSubscribe(source.subscribeFn, cb, 0);

    source.emit({ tick: 1 });
    expect(cb).toHaveBeenCalledTimes(1);

    source.emit({ tick: 2 });
    expect(cb).toHaveBeenCalledTimes(2);

    source.emit({ tick: 3 });
    expect(cb).toHaveBeenCalledTimes(3);
    expect(cb.mock.calls[2][0]).toEqual({ tick: 3 });
  });

  it('multiple emits across multiple cap windows fire once per window with latest payload', () => {
    const source = makeFakeSource();
    const cb = vi.fn();
    hzCappedSubscribe(source.subscribeFn, cb);

    // Window 1: t=0 fires synchronously
    source.emit({ tick: 1 });
    expect(cb).toHaveBeenCalledTimes(1);

    // Within window 1 cap: t=100 + t=200 buffer; latest wins
    timers.advanceTo(100);
    source.emit({ tick: 2 });
    timers.advanceTo(200);
    source.emit({ tick: 3 });

    // Advance to first window's scheduled fire (deadline was 0 + 250)
    timers.advanceTo(250);
    expect(cb).toHaveBeenCalledTimes(2);
    expect(cb.mock.calls[1][0]).toEqual({ tick: 3 });

    // Within window 2 cap: t=350 + t=450 buffer
    timers.advanceTo(350);
    source.emit({ tick: 4 });
    timers.advanceTo(450);
    source.emit({ tick: 5 });

    // Advance to second window's scheduled fire (deadline was 250 + 250 = 500)
    timers.advanceTo(500);
    expect(cb).toHaveBeenCalledTimes(3);
    expect(cb.mock.calls[2][0]).toEqual({ tick: 5 });
  });

  it('unsubscribe cancels pending timer and removes upstream subscription', () => {
    const source = makeFakeSource();
    const cb = vi.fn();
    const { unsubscribe } = hzCappedSubscribe(source.subscribeFn, cb);

    source.emit({ tick: 1 });
    expect(cb).toHaveBeenCalledTimes(1);
    expect(source.handlerCount()).toBe(1);

    // Within cap window → schedules a timer
    timers.advanceTo(100);
    source.emit({ tick: 2 });
    expect(timers.pendingCount()).toBe(1);

    unsubscribe();
    expect(source.handlerCount()).toBe(0);
    expect(timers.pendingCount()).toBe(0);

    // Advance well past — nothing fires
    timers.advanceTo(1000);
    expect(cb).toHaveBeenCalledTimes(1);

    // Dropped emits (no upstream handler anymore)
    source.emit({ tick: 3 });
    expect(cb).toHaveBeenCalledTimes(1);
  });

  it('unsubscribe is idempotent', () => {
    const source = makeFakeSource();
    const { unsubscribe } = hzCappedSubscribe(source.subscribeFn, vi.fn());
    unsubscribe();
    expect(() => unsubscribe()).not.toThrow();
    expect(source.handlerCount()).toBe(0);
  });

  it('flush() force-fires the pending payload, bypassing the cap', () => {
    const source = makeFakeSource();
    const cb = vi.fn();
    const { flush } = hzCappedSubscribe(source.subscribeFn, cb);

    source.emit({ tick: 1 });
    expect(cb).toHaveBeenCalledTimes(1);

    // Well within 250ms cap window
    timers.advanceTo(100);
    source.emit({ tick: 2 });
    expect(cb).toHaveBeenCalledTimes(1);

    flush();
    expect(cb).toHaveBeenCalledTimes(2);
    expect(cb.mock.calls[1][0]).toEqual({ tick: 2 });

    // The previously-scheduled timer should have been cancelled by flush
    expect(timers.pendingCount()).toBe(0);
    timers.advanceTo(500);
    expect(cb).toHaveBeenCalledTimes(2);
  });

  it('flush() with nothing pending is a no-op', () => {
    const source = makeFakeSource();
    const cb = vi.fn();
    const { flush } = hzCappedSubscribe(source.subscribeFn, cb);
    flush();
    expect(cb).not.toHaveBeenCalled();
  });

  it('flush() does NOT update lastFireTime — subsequent auto-fire unaffected', () => {
    const source = makeFakeSource();
    const cb = vi.fn();
    const { flush } = hzCappedSubscribe(source.subscribeFn, cb);

    // Auto-fire at t=0 → lastFireTime = 0
    source.emit({ tick: 1 });
    expect(cb).toHaveBeenCalledTimes(1);

    // flush at t=100 — bypass cap, but does NOT update lastFireTime
    timers.advanceTo(100);
    source.emit({ tick: 2 });
    flush();
    expect(cb).toHaveBeenCalledTimes(2);

    // Emit at t=260 — cap check is 260 - 0 = 260 >= 250 → fires synchronously.
    // If flush HAD updated lastFireTime to 100, the check would be
    // 260 - 100 = 160 < 250 → would defer. We assert the former.
    timers.advanceTo(260);
    source.emit({ tick: 3 });
    expect(cb).toHaveBeenCalledTimes(3);
    expect(cb.mock.calls[2][0]).toEqual({ tick: 3 });
  });

  it('flush() after unsubscribe is a no-op', () => {
    const source = makeFakeSource();
    const cb = vi.fn();
    const { flush, unsubscribe } = hzCappedSubscribe(source.subscribeFn, cb);
    source.emit({ tick: 1 });
    timers.advanceTo(100);
    source.emit({ tick: 2 });
    unsubscribe();
    flush();
    expect(cb).toHaveBeenCalledTimes(1);   // only the initial sync fire
  });

  it('callback throws do not break the subscription (next emit recovers)', () => {
    const source = makeFakeSource();
    const consoleErr = vi.spyOn(console, 'error').mockImplementation(() => {});
    let callCount = 0;
    const cb = vi.fn().mockImplementation(() => {
      callCount++;
      if (callCount === 1) throw new Error('boom');
    });
    hzCappedSubscribe(source.subscribeFn, cb);

    source.emit({ tick: 1 });
    expect(cb).toHaveBeenCalledTimes(1);
    expect(consoleErr).toHaveBeenCalled();

    // Next cap window — subscription stays alive, new emit fires
    timers.advanceTo(300);
    source.emit({ tick: 2 });
    expect(cb).toHaveBeenCalledTimes(2);
    expect(cb.mock.calls[1][0]).toEqual({ tick: 2 });

    consoleErr.mockRestore();
  });

  it('only one timer pending at a time (multiple emits within cap window do not stack timers)', () => {
    const source = makeFakeSource();
    const cb = vi.fn();
    hzCappedSubscribe(source.subscribeFn, cb);

    // First fire at t=0
    source.emit({ tick: 1 });
    expect(cb).toHaveBeenCalledTimes(1);

    // Multiple emits within the cap window — only one timer is scheduled
    timers.advanceTo(50);
    source.emit({ tick: 2 });
    timers.advanceTo(100);
    source.emit({ tick: 3 });
    timers.advanceTo(150);
    source.emit({ tick: 4 });

    expect(timers.pendingCount()).toBe(1);

    // Advance past the cap window — fires once with the latest payload
    timers.advanceTo(250);
    expect(cb).toHaveBeenCalledTimes(2);
    expect(cb.mock.calls[1][0]).toEqual({ tick: 4 });
  });
});
