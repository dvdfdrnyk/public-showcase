// Regression specs for the analytics listeners' day_update emit (Fix 3,
// 2026-06-17) and the live total-MV drawdown accumulator (Fix 4, 2026-06-17).
// Backports of the Express vitest specs in
// `4. Code/risk-engine/backend/src/analytics/listeners.test.js` (236a8dc /
// e57adbb), translated to jest + the apps/api in-memory session store. These
// use createInMemorySessionStore (no Postgres) so they run in the default jest
// suite.

import { attachAnalyticsListeners, buildDayUpdatePayload } from './listeners';
import { attachRiskListeners } from '../risk/listeners';
import { attachPortfolioListeners } from '../portfolio/listeners';
import { createInMemorySessionStore } from '../sessionstore/memory';
import { buildInitialSessionState } from '../sim/state';
import { computePerfMetrics } from './perfMetrics';

describe('attachAnalyticsListeners — day_update emit (Fix 3, backport of 236a8dc)', () => {
  it('buildDayUpdatePayload carries the annual paths + day counter + portLog + perfMetrics (narrow)', () => {
    const snap = {
      sim: {
        annualPortPath: [{ day: 1, mv: 25_000 }, { day: 2, mv: 25_500 }],
        annualCreditPath: [{ day: 1, credit: 17_500 }, { day: 2, credit: 17_850 }],
        day: 2,
        week: 1,
        dayInWeek: 2,
        portLog: [{ dayId: 'Wk1D2' }, { dayId: 'Wk1D1' }],
        // Decoy field that must NOT ride the frame (keeps the payload narrow).
        tickLog: [{ tick: 1 }],
      },
      cache: { perfMetrics: { annReturn: 0.1, maxDD: 0.02 }, mv: 25_500 },
    };
    const payload = buildDayUpdatePayload(snap);
    expect(payload.sim.annualPortPath).toHaveLength(2);
    expect(payload.sim.annualCreditPath).toHaveLength(2);
    expect(payload.sim.day).toBe(2);
    expect(payload.sim.week).toBe(1);
    expect(payload.sim.dayInWeek).toBe(2);
    expect(payload.sim.portLog).toHaveLength(2);
    expect(payload.cache.perfMetrics).toEqual({ annReturn: 0.1, maxDD: 0.02 });
    // Narrowness: tickLog + cache.mv must not be in the frame.
    expect('tickLog' in payload.sim).toBe(false);
    expect('mv' in payload.cache).toBe(false);
  });

  it('emits day_update once per day_boundary carrying lockPortLogDay output', () => {
    const store = createInMemorySessionStore({ sweepIntervalMs: 0 });
    const id = store.createSession();
    store.withSession(id, (draft: any) => {
      Object.assign(draft, buildInitialSessionState());
      draft.positions = [
        { _id: 'p1', ticker: 'AAPL', shares: 100, entryPrice: 100, vol: 0.2 },
        { _id: 'p2', ticker: 'MSFT', shares: 50, entryPrice: 200, vol: 0.3 },
      ];
      draft.sim.running = true;
      draft.sim.prices = [100, 200];
      draft.sim.openPrices = [100, 200];
      draft.sim.prevDayPrices = [100, 200];
      draft.sim.dailyHigh = [100, 200];
      draft.sim.dailyLow = [100, 200];
      draft.sim.openMV = 25_000;
      draft.sim.dayOpenTotalMV = 25_000;
      draft.sim.dailyHighMV = 25_000;
      draft.sim.dailyLowMV = 25_000;
      draft.sim.smoothedCredit = 25_000;
      draft.sim.dailyRows = [{ portfolioMV: 24_900, calDate: '2026-05-19' }];
      draft.cache.componentVaR = { p1: 0, p2: 0 };
    });

    attachRiskListeners(store, id);
    attachPortfolioListeners(store, id);
    attachAnalyticsListeners(store, id);

    const captured: any[] = [];
    store.on(id, 'day_update', (payload: any) => captured.push(payload));

    const snap = store.getSession(id);
    const closing = {
      prices: snap.sim.prices.slice(),
      prevDayPrices: snap.sim.prevDayPrices.slice(),
      dailyHigh: snap.sim.dailyHigh.slice(),
      dailyLow: snap.sim.dailyLow.slice(),
      dailyHighMV: 25_000,
      dailyLowMV: 25_000,
      dayOpenTotalMV: 25_000,
      week: 1,
      dayInWeek: 1,
    };
    const closeMV = 100 * 100 + 200 * 50; // 20,000
    store.emit(id, 'day_boundary', {
      data: {
        closingDayLbl: 'Wk1D1',
        closeMV,
        closeEquityMV: closeMV,
        closing,
      },
    });

    // Pre-fix (no emit) captured.length would be 0 — this is the regression anchor.
    expect(captured).toHaveLength(1);
    expect(captured[0].sim.annualPortPath.length).toBeGreaterThan(0);
    expect(captured[0].sim.portLog.length).toBeGreaterThan(0);
  });
});

describe('computePerfMetrics — live drawdown reconciliation (Fix 4, backport of e57adbb)', () => {
  const flatRows = [{ portfolioMV: 100 }, { portfolioMV: 100 }, { portfolioMV: 100 }];

  it('reports priorCurrentDD as currentDD when finite, and keeps maxDD >= currentDD', () => {
    // Day-close series is flat (series currentDD = 0). Live currentDD = 0.08
    // should be reported AND folded into maxDD so the invariant holds.
    const m = computePerfMetrics(flatRows, { rfr: 0.05 }, [], 0.05, 0.08);
    expect(m.currentDD).toBeCloseTo(0.08, 10);
    expect(m.maxDD).toBeCloseTo(0.08, 10); // folded up from priorMaxDD 0.05 by currentDD 0.08
    expect(m.maxDD).toBeGreaterThanOrEqual(m.currentDD);
  });

  it('priorMaxDD only ever raises maxDD; null priorCurrentDD keeps the day-close currentDD', () => {
    const m = computePerfMetrics(flatRows, { rfr: 0.05 }, [], 0.12, null);
    expect(m.maxDD).toBeCloseTo(0.12, 10);
    expect(m.currentDD).toBeCloseTo(0, 10); // legacy day-close value (flat series)
  });

  it('3-arg backward-compatible call (no prior values) is unaffected', () => {
    const m = computePerfMetrics(flatRows, { rfr: 0.05 }, []);
    expect(m.maxDD).toBeCloseTo(0, 10);
    expect(m.currentDD).toBeCloseTo(0, 10);
  });
});

describe('accumulateLiveDrawdown via tick handler (Fix 4, backport of e57adbb)', () => {
  function seedRunningSession() {
    const store = createInMemorySessionStore({ sweepIntervalMs: 0 });
    const id = store.createSession();
    store.withSession(id, (draft: any) => {
      Object.assign(draft, buildInitialSessionState());
      draft.positions = [{ _id: 'p1', ticker: 'AAPL', shares: 100, entryPrice: 100, vol: 0.2 }];
      draft.sim.running = true;
      draft.sim.prices = [100];
      draft.params.speed = 1; // varCadence(1) === 1 → every tick is a cadence tick
      draft.cache.componentVaR = { p1: 0 };
    });
    attachAnalyticsListeners(store, id);
    return { store, id };
  }

  // Emit a tick frame the same shape the engine records: store.on listeners
  // receive { data: {...} } for ring-buffered events.
  function tick(store: any, id: string, t: number, mv: number) {
    store.emit(id, 'tick', { data: { tick: t, mv, equityMV: mv, params: { speed: 1 } } });
  }

  it('samples TOTAL mv, tracks peakTotalMV, and keeps maxDD >= currentDD across a dip + recovery', () => {
    const { store, id } = seedRunningSession();

    // Run start (tick 0): seed peak at 100, dd 0.
    tick(store, id, 0, 100);
    let pm = store.getSession(id).cache.perfMetrics;
    expect(pm.peakTotalMV).toBe(100);
    expect(pm.currentDD).toBeCloseTo(0, 10);
    expect(pm.maxDD).toBeCloseTo(0, 10);

    // New high (110): peak rises, dd back to 0.
    tick(store, id, 2, 110);
    pm = store.getSession(id).cache.perfMetrics;
    expect(pm.peakTotalMV).toBe(110);
    expect(pm.currentDD).toBeCloseTo(0, 10);

    // Dip to 99: currentDD = (110-99)/110 = 0.1; maxDD raised to 0.1.
    tick(store, id, 4, 99);
    pm = store.getSession(id).cache.perfMetrics;
    expect(pm.peakTotalMV).toBe(110); // peak does NOT drop
    expect(pm.currentDD).toBeCloseTo(11 / 110, 10);
    expect(pm.maxDD).toBeCloseTo(11 / 110, 10);
    expect(pm.maxDD).toBeGreaterThanOrEqual(pm.currentDD);

    // Recover to 110: currentDD back to 0, but maxDD stays at the worst (0.1).
    tick(store, id, 6, 110);
    pm = store.getSession(id).cache.perfMetrics;
    expect(pm.currentDD).toBeCloseTo(0, 10);
    expect(pm.maxDD).toBeCloseTo(11 / 110, 10); // monotonic — does not recover
    expect(pm.maxDD).toBeGreaterThanOrEqual(pm.currentDD);
  });

  // Regression: the engine's `tick` restarts at 0 every simulated day, and the
  // run-start check looked at the tick alone, so the accumulator re-seeded each
  // day. Analytics then showed Max Drawdown 0.00% beside an underwater chart
  // that was several percent down. Real cadence here: speed 100 → every 100th tick.
  function tickAt(store: any, id: string, t: number, mv: number) {
    store.emit(id, 'tick', { data: { tick: t, mv, equityMV: mv, params: { speed: 100 } } });
  }
  function nextDay(store: any, id: string) {
    // What runDayBoundary does to the counters: sim.tick back to 0, sim.day + 1.
    store.withSession(id, (draft: any) => {
      draft.sim.tick = 0;
      draft.sim.day += 1;
    });
  }

  it('keeps the run peak and Max Drawdown across day boundaries (tick restarts at 0 each day)', () => {
    const { store, id } = seedRunningSession();

    tickAt(store, id, 0, 100); // run start: peak 100
    tickAt(store, id, 100, 90); // day 1 dip: 10% (the second cadence tick no longer re-seeds)
    let pm = store.getSession(id).cache.perfMetrics;
    expect(pm.peakTotalMV).toBe(100);
    expect(pm.maxDD).toBeCloseTo(0.1, 10);

    nextDay(store, id);
    tickAt(store, id, 0, 95); // day 2 opens still 5% under the run peak
    pm = store.getSession(id).cache.perfMetrics;
    expect(pm.peakTotalMV).toBe(100);
    expect(pm.currentDD).toBeCloseTo(0.05, 10);
    expect(pm.maxDD).toBeCloseTo(0.1, 10);

    nextDay(store, id);
    tickAt(store, id, 0, 97);
    tickAt(store, id, 100, 98);
    pm = store.getSession(id).cache.perfMetrics;
    expect(pm.peakTotalMV).toBe(100);
    expect(pm.currentDD).toBeCloseTo(0.02, 10);
    expect(pm.maxDD).toBeCloseTo(0.1, 10);
  });

  it('keeps day 1 in Max Drawdown through the first day boundary (one daily row, no metric set yet)', () => {
    const { store, id } = seedRunningSession();
    tickAt(store, id, 0, 100);
    tickAt(store, id, 100, 92); // 8% intraday dip on day 1
    tickAt(store, id, 300, 96);

    // Day 1 close: one daily row, so computePerfMetrics returns null.
    store.withSession(id, (draft: any) => {
      draft.sim.dailyRows = [{ portfolioMV: 96 }];
    });
    store.emit(id, 'day_boundary', { data: {} });
    let pm = store.getSession(id).cache.perfMetrics;
    expect(pm).not.toBeNull();
    expect(pm.maxDD).toBeCloseTo(0.08, 10);

    nextDay(store, id);
    tickAt(store, id, 0, 97);
    pm = store.getSession(id).cache.perfMetrics;
    expect(pm.peakTotalMV).toBe(100);
    expect(pm.currentDD).toBeCloseTo(0.03, 10);
    expect(pm.maxDD).toBeCloseTo(0.08, 10);
  });

  it('a new run (startSim sets day 1, tick 0) still starts the accumulator fresh', () => {
    const { store, id } = seedRunningSession();
    tickAt(store, id, 0, 100);
    tickAt(store, id, 100, 80); // 20% drawdown in the first run
    nextDay(store, id);
    tickAt(store, id, 0, 85);
    expect(store.getSession(id).cache.perfMetrics.maxDD).toBeCloseTo(0.2, 10);

    // startSim: day and tick back to 1 and 0; perfMetrics is left in place.
    store.withSession(id, (draft: any) => {
      draft.sim.day = 1;
      draft.sim.tick = 0;
    });
    tickAt(store, id, 0, 50);
    const pm = store.getSession(id).cache.perfMetrics;
    expect(pm.peakTotalMV).toBe(50);
    expect(pm.currentDD).toBeCloseTo(0, 10);
    expect(pm.maxDD).toBeCloseTo(0, 10);
  });
});
