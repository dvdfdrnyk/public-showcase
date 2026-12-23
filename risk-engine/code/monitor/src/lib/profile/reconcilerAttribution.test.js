import { describe, it, expect, beforeEach } from 'vitest';
import {
  _onRender,
  getReconcilerAttribution,
  resetReconcilerAttribution,
} from './reconcilerAttribution.jsx';

// Exercises the pure helpers driven by React's <Profiler> onRender callback.
// The <ProfilerWrap> React component itself (env-flag gating + Profiler fiber
// insertion) is NOT unit-tested here — the codebase convention is to validate
// React-component behaviors via the manual smoke walkthrough (TESTING.md);
// see `useSimulation.test.js:1-18` for the established pattern. The env-flag
// gating is exercised end-to-end by the measurement run itself — when the
// flag is on, attribution rows appear; when off, they don't.

beforeEach(() => {
  resetReconcilerAttribution();
});

describe('reconcilerAttribution — _onRender + aggregator', () => {
  it('initializes an aggregator entry on first commit', () => {
    _onRender('PositionMonitor', 'mount', 1.5, 1.2, 100, 101.5);

    const out = getReconcilerAttribution();
    expect(out.PositionMonitor).toBeDefined();
    expect(out.PositionMonitor.commitCount).toBe(1);
    expect(out.PositionMonitor.mountCount).toBe(1);
    expect(out.PositionMonitor.updateCount).toBe(0);
    expect(out.PositionMonitor.totalActualDuration).toBe(1.5);
    expect(out.PositionMonitor.totalBaseDuration).toBe(1.2);
    expect(out.PositionMonitor.firstCommitTime).toBe(101.5);
    expect(out.PositionMonitor.lastCommitTime).toBe(101.5);
  });

  it('accumulates across subsequent commits', () => {
    _onRender('PositionMonitor', 'mount',  1.5, 1.2, 100, 101.5);
    _onRender('PositionMonitor', 'update', 2.0, 1.8, 200, 202.0);
    _onRender('PositionMonitor', 'update', 1.0, 0.9, 300, 301.0);

    const out = getReconcilerAttribution();
    expect(out.PositionMonitor.commitCount).toBe(3);
    expect(out.PositionMonitor.mountCount).toBe(1);
    expect(out.PositionMonitor.updateCount).toBe(2);
    expect(out.PositionMonitor.totalActualDuration).toBeCloseTo(4.5);
    expect(out.PositionMonitor.totalBaseDuration).toBeCloseTo(3.9);
    expect(out.PositionMonitor.firstCommitTime).toBe(101.5);
    expect(out.PositionMonitor.lastCommitTime).toBe(301.0);
  });

  it('tracks nested-update phase separately', () => {
    _onRender('OrderEntryPanel', 'mount',         1.0, 1.0, 100, 101);
    _onRender('OrderEntryPanel', 'update',        2.0, 1.5, 200, 202);
    _onRender('OrderEntryPanel', 'nested-update', 0.5, 0.5, 300, 300.5);

    const out = getReconcilerAttribution();
    expect(out.OrderEntryPanel.commitCount).toBe(3);
    expect(out.OrderEntryPanel.mountCount).toBe(1);
    expect(out.OrderEntryPanel.updateCount).toBe(1);
    expect(out.OrderEntryPanel.nestedUpdateCount).toBe(1);
  });

  it('tracks multiple ids independently', () => {
    _onRender('PositionMonitor',   'update', 5.0, 4.0, 100, 105);
    _onRender('ConcentrationCard', 'update', 1.0, 0.8, 100, 101);
    _onRender('PositionMonitor',   'update', 3.0, 2.5, 200, 203);

    const out = getReconcilerAttribution();
    expect(out.PositionMonitor.totalActualDuration).toBeCloseTo(8.0);
    expect(out.PositionMonitor.commitCount).toBe(2);
    expect(out.ConcentrationCard.totalActualDuration).toBeCloseTo(1.0);
    expect(out.ConcentrationCard.commitCount).toBe(1);
  });
});

describe('reconcilerAttribution — getReconcilerAttribution derived metrics', () => {
  it('computes avgActualMs + avgBaseMs from totals / commitCount', () => {
    _onRender('PositionMonitor', 'mount',  1.0, 0.9, 100, 101);
    _onRender('PositionMonitor', 'update', 3.0, 2.7, 200, 203);

    const out = getReconcilerAttribution();
    expect(out.PositionMonitor.avgActualMs).toBeCloseTo(2.0);  // (1+3)/2
    expect(out.PositionMonitor.avgBaseMs).toBeCloseTo(1.8);    // (0.9+2.7)/2
  });

  it('computes actualMsPerSec / baseMsPerSec from window between first + last commit', () => {
    // Window: 100ms → 1100ms = 1000ms = 1.0s wall-clock
    _onRender('LmtQueue', 'update', 2.0, 1.5, 100,  100);
    _onRender('LmtQueue', 'update', 3.0, 2.5, 1100, 1100);

    const out = getReconcilerAttribution();
    expect(out.LmtQueue.windowMs).toBe(1000);
    // total actual = 5.0 over 1.0s wall-clock = 5 ms/sec
    expect(out.LmtQueue.actualMsPerSec).toBeCloseTo(5.0);
    expect(out.LmtQueue.baseMsPerSec).toBeCloseTo(4.0);
  });

  it('omits per-second metrics when windowMs is 0 (single commit / same timestamp)', () => {
    _onRender('RiskLog', 'mount', 1.0, 1.0, 100, 100);

    const out = getReconcilerAttribution();
    expect(out.RiskLog.avgActualMs).toBeCloseTo(1.0);
    expect(out.RiskLog).not.toHaveProperty('windowMs');
    expect(out.RiskLog).not.toHaveProperty('actualMsPerSec');
    expect(out.RiskLog).not.toHaveProperty('baseMsPerSec');
  });

  it('returns a defensive copy — mutating the result does not affect future reads', () => {
    _onRender('PositionMonitor', 'update', 1.0, 1.0, 100, 100);

    const first = getReconcilerAttribution();
    first.PositionMonitor.totalActualDuration = 999;
    first.PositionMonitor.fake = 'tampered';

    const second = getReconcilerAttribution();
    expect(second.PositionMonitor.totalActualDuration).toBeCloseTo(1.0);
    expect(second.PositionMonitor).not.toHaveProperty('fake');
  });
});

describe('reconcilerAttribution — resetReconcilerAttribution', () => {
  it('clears all accumulated entries', () => {
    _onRender('PositionMonitor', 'update', 1.0, 1.0, 100, 101);
    _onRender('LmtQueue',        'update', 2.0, 2.0, 100, 101);

    resetReconcilerAttribution();

    expect(getReconcilerAttribution()).toEqual({});
  });

  it('is idempotent — reset after reset is a no-op', () => {
    _onRender('PositionMonitor', 'update', 1.0, 1.0, 100, 101);
    resetReconcilerAttribution();
    resetReconcilerAttribution();

    expect(getReconcilerAttribution()).toEqual({});
  });

  it('does not throw when called on an empty aggregator', () => {
    expect(() => resetReconcilerAttribution()).not.toThrow();
  });

  it('lets the aggregator accept fresh commits after a reset', () => {
    _onRender('PositionMonitor', 'update', 5.0, 5.0, 100, 101);
    resetReconcilerAttribution();
    _onRender('PositionMonitor', 'update', 1.0, 1.0, 200, 201);

    const out = getReconcilerAttribution();
    expect(out.PositionMonitor.commitCount).toBe(1);
    expect(out.PositionMonitor.totalActualDuration).toBeCloseTo(1.0);
  });
});
