import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { rafThrottledSubscribe } from './rafThrottledSubscribe.js';

// Minimal subscribe-shaped source fake. Models the source-agnostic contract
// the helper expects: subscribeFn(handler) -> unsubscribe; handler invoked
// with whatever payload .emit(payload) passes. Works for the tick registry
// (subscribeTick) or a Zustand-style store.subscribe.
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

// Controllable rAF — replaces globalThis.{request,cancel}AnimationFrame in
// each test. .flushFrame() invokes whatever was queued for the next frame.
function installFakeRAF() {
  let nextId = 0;
  const pending = new Map();
  globalThis.requestAnimationFrame = (cb) => {
    const id = ++nextId;
    pending.set(id, cb);
    return id;
  };
  globalThis.cancelAnimationFrame = (id) => {
    pending.delete(id);
  };
  return {
    flushFrame() {
      const entries = [...pending.entries()];
      pending.clear();
      for (const [, cb] of entries) cb();
    },
    pendingCount() {
      return pending.size;
    },
  };
}

describe('rafThrottledSubscribe', () => {
  let raf;

  beforeEach(() => {
    raf = installFakeRAF();
  });

  afterEach(() => {
    delete globalThis.requestAnimationFrame;
    delete globalThis.cancelAnimationFrame;
  });

  it('coalesces multiple emits into a single callback invocation per frame', () => {
    const source = makeFakeSource();
    const cb = vi.fn();
    rafThrottledSubscribe(source.subscribeFn, cb);

    source.emit({ tick: 1 });
    source.emit({ tick: 2 });
    source.emit({ tick: 3 });

    expect(cb).not.toHaveBeenCalled();   // nothing fired before rAF
    expect(raf.pendingCount()).toBe(1);  // one rAF scheduled, not three

    raf.flushFrame();

    expect(cb).toHaveBeenCalledTimes(1);
    expect(cb).toHaveBeenCalledWith([{ tick: 1 }, { tick: 2 }, { tick: 3 }]);
  });

  it('preserves batch order — newest last', () => {
    const source = makeFakeSource();
    const cb = vi.fn();
    rafThrottledSubscribe(source.subscribeFn, cb);

    for (let i = 0; i < 5; i++) source.emit({ tick: i });
    raf.flushFrame();

    const batch = cb.mock.calls[0][0];
    expect(batch.map(s => s.tick)).toEqual([0, 1, 2, 3, 4]);
  });

  it('schedules a fresh rAF for each new emit cycle (post-drain)', () => {
    const source = makeFakeSource();
    const cb = vi.fn();
    // Disable Hz cap (3rd arg = 0) — this spec exercises pure rAF coalesce
    // semantics across consecutive cycles; cap behavior is tested separately
    // in the "Hz cap" describe block below.
    rafThrottledSubscribe(source.subscribeFn, cb, 0);

    source.emit({ tick: 1 });
    raf.flushFrame();
    expect(cb).toHaveBeenCalledTimes(1);

    source.emit({ tick: 2 });
    expect(raf.pendingCount()).toBe(1);
    raf.flushFrame();
    expect(cb).toHaveBeenCalledTimes(2);
    expect(cb.mock.calls[1][0]).toEqual([{ tick: 2 }]);
  });

  it('unsubscribe cancels pending rAF and removes the upstream subscription', () => {
    const source = makeFakeSource();
    const cb = vi.fn();
    const { unsubscribe } = rafThrottledSubscribe(source.subscribeFn, cb);

    source.emit({ tick: 1 });
    expect(raf.pendingCount()).toBe(1);
    expect(source.handlerCount()).toBe(1);

    unsubscribe();

    expect(raf.pendingCount()).toBe(0);
    expect(source.handlerCount()).toBe(0);

    raf.flushFrame();                      // no-op (nothing pending)
    source.emit({ tick: 2 });              // dropped (no handler)
    raf.flushFrame();
    expect(cb).not.toHaveBeenCalled();
  });

  it('unsubscribe is idempotent', () => {
    const source = makeFakeSource();
    const { unsubscribe } = rafThrottledSubscribe(source.subscribeFn, vi.fn());
    unsubscribe();
    expect(() => unsubscribe()).not.toThrow();
    expect(source.handlerCount()).toBe(0);
  });

  it('flush() drains the queue synchronously and cancels the pending rAF', () => {
    const source = makeFakeSource();
    const cb = vi.fn();
    const { flush } = rafThrottledSubscribe(source.subscribeFn, cb);

    source.emit({ tick: 1 });
    source.emit({ tick: 2 });
    expect(raf.pendingCount()).toBe(1);
    expect(cb).not.toHaveBeenCalled();

    flush();

    expect(cb).toHaveBeenCalledTimes(1);
    expect(cb).toHaveBeenCalledWith([{ tick: 1 }, { tick: 2 }]);
    expect(raf.pendingCount()).toBe(0);   // the originally-scheduled rAF was cancelled

    raf.flushFrame();                     // no-op — nothing pending now
    expect(cb).toHaveBeenCalledTimes(1);
  });

  it('flush() with an empty queue is a no-op', () => {
    const source = makeFakeSource();
    const cb = vi.fn();
    const { flush } = rafThrottledSubscribe(source.subscribeFn, cb);
    flush();
    expect(cb).not.toHaveBeenCalled();
  });

  it('flush() after unsubscribe is a no-op', () => {
    const source = makeFakeSource();
    const cb = vi.fn();
    const { flush, unsubscribe } = rafThrottledSubscribe(source.subscribeFn, cb);
    source.emit({ tick: 1 });
    unsubscribe();
    flush();
    expect(cb).not.toHaveBeenCalled();
  });

  it('callback throws do not replay the failed batch or break next-frame recovery', () => {
    const source = makeFakeSource();
    const consoleErr = vi.spyOn(console, 'error').mockImplementation(() => {});
    let callCount = 0;
    const cb = vi.fn().mockImplementation(() => {
      callCount++;
      if (callCount === 1) throw new Error('boom');
    });
    // Disable Hz cap (3rd arg = 0) — this spec needs two consecutive auto-
    // drains to fire back-to-back to exercise throw-recovery. Cap behavior
    // is tested separately in the "Hz cap" describe block below.
    rafThrottledSubscribe(source.subscribeFn, cb, 0);

    source.emit({ tick: 1 });
    raf.flushFrame();
    expect(cb).toHaveBeenCalledTimes(1);
    expect(consoleErr).toHaveBeenCalled();

    // Next-frame recovery — the subscription stays alive, and a new emit
    // schedules a fresh rAF that delivers ONLY the new batch (failed batch
    // is NOT replayed).
    source.emit({ tick: 2 });
    raf.flushFrame();
    expect(cb).toHaveBeenCalledTimes(2);
    expect(cb.mock.calls[1][0]).toEqual([{ tick: 2 }]);

    consoleErr.mockRestore();
  });

  it('does not invoke callback if unsubscribed while rAF is pending', () => {
    const source = makeFakeSource();
    const cb = vi.fn();
    const { unsubscribe } = rafThrottledSubscribe(source.subscribeFn, cb);

    source.emit({ tick: 1 });
    unsubscribe();
    raf.flushFrame();   // the cancelled rAF should NOT fire; this flushes
                        // anything else still queued (in this test, nothing)

    expect(cb).not.toHaveBeenCalled();
  });

  describe('Hz cap', () => {
    let nowSpy;
    let nowVal;

    beforeEach(() => {
      nowVal = 0;
      nowSpy = vi.spyOn(Date, 'now').mockImplementation(() => nowVal);
    });

    afterEach(() => {
      nowSpy.mockRestore();
    });

    it('default minIntervalMs is 250 (4 Hz)', () => {
      const source = makeFakeSource();
      const cb = vi.fn();
      rafThrottledSubscribe(source.subscribeFn, cb);  // no 3rd arg → default 250

      // First emit + drain at t=0 — cap window opens (lastDrainTime was -Infinity)
      source.emit({ tick: 1 });
      raf.flushFrame();
      expect(cb).toHaveBeenCalledTimes(1);

      // Emit at t=100ms — drain should DEFER (100 - 0 = 100 < 250)
      nowVal = 100;
      source.emit({ tick: 2 });
      raf.flushFrame();
      expect(cb).toHaveBeenCalledTimes(1);   // still 1 — drain deferred
      expect(raf.pendingCount()).toBe(1);    // deferred rAF was rescheduled

      // Advance to t=260ms — drain should fire (260 - 0 = 260 >= 250)
      nowVal = 260;
      raf.flushFrame();
      expect(cb).toHaveBeenCalledTimes(2);
      expect(cb.mock.calls[1][0]).toEqual([{ tick: 2 }]);
    });

    it('accepts custom minIntervalMs via 3rd arg', () => {
      const source = makeFakeSource();
      const cb = vi.fn();
      rafThrottledSubscribe(source.subscribeFn, cb, 100);

      source.emit({ tick: 1 });
      raf.flushFrame();
      expect(cb).toHaveBeenCalledTimes(1);

      // Emit at t=50ms — defer (50 < 100)
      nowVal = 50;
      source.emit({ tick: 2 });
      raf.flushFrame();
      expect(cb).toHaveBeenCalledTimes(1);
      expect(raf.pendingCount()).toBe(1);

      // Advance to t=110ms — drain fires (110 >= 100)
      nowVal = 110;
      raf.flushFrame();
      expect(cb).toHaveBeenCalledTimes(2);
    });

    it('minIntervalMs=0 disables the cap (pre-slice rAF-coalesce-only behavior)', () => {
      const source = makeFakeSource();
      const cb = vi.fn();
      rafThrottledSubscribe(source.subscribeFn, cb, 0);

      source.emit({ tick: 1 });
      raf.flushFrame();
      expect(cb).toHaveBeenCalledTimes(1);

      // Immediate next emit drains without any cap delay (Date.now still 0)
      source.emit({ tick: 2 });
      raf.flushFrame();
      expect(cb).toHaveBeenCalledTimes(2);
      expect(cb.mock.calls[1][0]).toEqual([{ tick: 2 }]);
    });

    it('flush() bypasses the cap (force-drain even within cap window)', () => {
      const source = makeFakeSource();
      const cb = vi.fn();
      const { flush } = rafThrottledSubscribe(source.subscribeFn, cb);

      source.emit({ tick: 1 });
      raf.flushFrame();
      expect(cb).toHaveBeenCalledTimes(1);

      // t=100ms — well within 250ms cap window
      nowVal = 100;
      source.emit({ tick: 2 });
      flush();   // bypass cap
      expect(cb).toHaveBeenCalledTimes(2);
      expect(cb.mock.calls[1][0]).toEqual([{ tick: 2 }]);
    });

    it('flush() does NOT update lastDrainTime — subsequent auto-drain unaffected', () => {
      const source = makeFakeSource();
      const cb = vi.fn();
      const { flush } = rafThrottledSubscribe(source.subscribeFn, cb);

      // Auto-drain at t=0 → lastDrainTime = 0
      source.emit({ tick: 1 });
      raf.flushFrame();
      expect(cb).toHaveBeenCalledTimes(1);

      // flush at t=100 — bypass cap but does NOT update lastDrainTime
      nowVal = 100;
      source.emit({ tick: 2 });
      flush();
      expect(cb).toHaveBeenCalledTimes(2);

      // Auto-drain at t=260 — cap check is 260 - 0 = 260 >= 250 → drains.
      // If flush HAD updated lastDrainTime to 100, the check would be
      // 260 - 100 = 160 < 250 → would defer. We assert the former.
      nowVal = 260;
      source.emit({ tick: 3 });
      raf.flushFrame();
      expect(cb).toHaveBeenCalledTimes(3);
      expect(cb.mock.calls[2][0]).toEqual([{ tick: 3 }]);
    });
  });

  // Slice 4 (2026-05-25 night-2) speed-aware cap: 3rd arg can be a function
  // that's invoked per drain attempt to compute the current cap. Lets
  // chart subscribers tighten the cap as sim speed rises (option D from
  // the Slice 4 discuss-phase: cap = clamp(speed * 50, 100, 1000)).
  describe('Hz cap — dynamic (function-arg)', () => {
    let nowSpy;
    let nowVal;

    beforeEach(() => {
      nowVal = 0;
      nowSpy = vi.spyOn(Date, 'now').mockImplementation(() => nowVal);
    });

    afterEach(() => {
      nowSpy.mockRestore();
    });

    it('invokes the function per drain to compute the current cap', () => {
      const source = makeFakeSource();
      const cb = vi.fn();
      // Cap returns 100ms initially; we'll bump it mid-test to verify
      // the helper picks up the new value on the next drain.
      let dynamicCap = 100;
      const getCap = vi.fn(() => dynamicCap);
      rafThrottledSubscribe(source.subscribeFn, cb, getCap);

      // First emit + drain at t=0 — cap window opens.
      source.emit({ tick: 1 });
      raf.flushFrame();
      expect(cb).toHaveBeenCalledTimes(1);
      expect(getCap).toHaveBeenCalledTimes(1);

      // Emit at t=50ms — cap is currently 100ms, so 50 < 100 → defer.
      nowVal = 50;
      source.emit({ tick: 2 });
      raf.flushFrame();
      expect(cb).toHaveBeenCalledTimes(1);
      expect(getCap).toHaveBeenCalledTimes(2);

      // Tighten the cap to 500ms BEFORE the next drain attempt.
      dynamicCap = 500;

      // Advance to t=110ms — the deferred drain re-checks the cap.
      // Now 110 - 0 = 110 < 500 (new cap) → still defer.
      nowVal = 110;
      raf.flushFrame();
      expect(cb).toHaveBeenCalledTimes(1);
      expect(getCap).toHaveBeenCalledTimes(3);

      // Advance to t=510ms — now 510 - 0 = 510 >= 500 → drain fires.
      nowVal = 510;
      raf.flushFrame();
      expect(cb).toHaveBeenCalledTimes(2);
      expect(cb.mock.calls[1][0]).toEqual([{ tick: 2 }]);
      expect(getCap).toHaveBeenCalledTimes(4);
    });

    it('function returning 0 disables the cap (parity with numeric 0)', () => {
      const source = makeFakeSource();
      const cb = vi.fn();
      rafThrottledSubscribe(source.subscribeFn, cb, () => 0);

      source.emit({ tick: 1 });
      raf.flushFrame();
      expect(cb).toHaveBeenCalledTimes(1);

      // Immediate next emit drains without any cap delay.
      source.emit({ tick: 2 });
      raf.flushFrame();
      expect(cb).toHaveBeenCalledTimes(2);
    });

    it('numeric arg still works (backward-compatible — function overload is opt-in)', () => {
      const source = makeFakeSource();
      const cb = vi.fn();
      rafThrottledSubscribe(source.subscribeFn, cb, 100);

      source.emit({ tick: 1 });
      raf.flushFrame();
      expect(cb).toHaveBeenCalledTimes(1);

      nowVal = 50;
      source.emit({ tick: 2 });
      raf.flushFrame();
      expect(cb).toHaveBeenCalledTimes(1);  // 50 < 100, deferred

      nowVal = 110;
      raf.flushFrame();
      expect(cb).toHaveBeenCalledTimes(2);
    });
  });

  describe('drain count instrumentation', () => {
    let nowSpy;
    let nowVal;

    beforeEach(() => {
      nowVal = 0;
      nowSpy = vi.spyOn(Date, 'now').mockImplementation(() => nowVal);
      globalThis.__resetDrainCounts();
    });

    afterEach(() => {
      nowSpy.mockRestore();
    });

    it('flushBatch counter increments per callback fire (no cap)', () => {
      const source = makeFakeSource();
      const cb = vi.fn();
      rafThrottledSubscribe(source.subscribeFn, cb, 0); // cap disabled

      source.emit({ tick: 1 });
      raf.flushFrame();
      expect(globalThis.__getDrainCounts()).toEqual({ drainEntries: 1, flushBatch: 1 });

      source.emit({ tick: 2 });
      raf.flushFrame();
      expect(globalThis.__getDrainCounts()).toEqual({ drainEntries: 2, flushBatch: 2 });
    });

    it('drainEntries counts cap-miss reschedules separately from flushBatch when cap binds', () => {
      const source = makeFakeSource();
      const cb = vi.fn();
      rafThrottledSubscribe(source.subscribeFn, cb, 100); // 100ms cap

      // First drain — cap window open (lastDrainTime = -Infinity), flushBatch fires.
      source.emit({ tick: 1 });
      raf.flushFrame();
      expect(globalThis.__getDrainCounts()).toEqual({ drainEntries: 1, flushBatch: 1 });

      // Subsequent emit within cap window — drain enters, cap-misses, reschedules.
      nowVal = 50;
      source.emit({ tick: 2 });
      raf.flushFrame();
      expect(globalThis.__getDrainCounts()).toEqual({ drainEntries: 2, flushBatch: 1 });

      // Another rAF fires, still inside cap window — another cap-miss reschedule.
      raf.flushFrame();
      expect(globalThis.__getDrainCounts()).toEqual({ drainEntries: 3, flushBatch: 1 });

      // Cap window opens — drain enters, fires flushBatch for the queued batch.
      nowVal = 110;
      raf.flushFrame();
      expect(globalThis.__getDrainCounts()).toEqual({ drainEntries: 4, flushBatch: 2 });
    });

    it('resetDrainCounts zeros both counters', () => {
      const source = makeFakeSource();
      const cb = vi.fn();
      rafThrottledSubscribe(source.subscribeFn, cb, 0);

      source.emit({ tick: 1 });
      raf.flushFrame();
      source.emit({ tick: 2 });
      raf.flushFrame();
      expect(globalThis.__getDrainCounts()).toEqual({ drainEntries: 2, flushBatch: 2 });

      globalThis.__resetDrainCounts();
      expect(globalThis.__getDrainCounts()).toEqual({ drainEntries: 0, flushBatch: 0 });
    });
  });
});
