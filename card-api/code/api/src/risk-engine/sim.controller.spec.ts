// Regression specs for mid-sim user-action risk recompute + corrMatrix
// dimension guard (Fix 2, backport of the Express 1598a13
// recomputeRiskAfterAction specs in
// `4. Code/risk-engine/backend/src/routes/sim.test.js`). Translated to jest and
// driven directly through the NestJS SimController + a real SimService over the
// in-memory session store (no HTTP layer, no auth guard, no Postgres).

import { SimController } from './sim.controller';
import { SimService } from './sim/sim.service';
import { DriverLoopService } from './sim/driver-loop.service';
import { createInMemorySessionStore } from './sessionstore/memory';
import { computeVaR } from './risk/var';
import { updateCredit } from './risk/credit';
import { updateConcentration } from './analytics/concentration';

// Build a SimController over a real SimService + in-memory store, seed a RUNNING
// 2-position session with aligned price arrays + a 2×2 corrMatrix, and prime the
// risk cache the way a cadence tick would (computeVaR → updateCredit →
// updateConcentration). Returns { controller, store, id }.
function seedRunning2PosSession() {
  const store = createInMemorySessionStore({ sweepIntervalMs: 0 });
  const service = new SimService(store as any, new DriverLoopService());
  const controller = new SimController(service);

  const id = service.createSession(); // seeds initial state + attaches listeners
  store.withSession(id, (draft: any) => {
    draft.positions = [
      { _id: 1, ticker: 'AAPL', shares: 100, entryPrice: 50, vol: 0.2, drift: 0.08 },
      { _id: 2, ticker: 'MSFT', shares: 50, entryPrice: 100, vol: 0.5, drift: 0.1 },
    ];
    draft.sim._nextPosId = 3;
    draft.sim.running = true;
    draft.sim.prices = [50, 100];
    draft.sim.openPrices = [50, 100];
    draft.sim.prevDayPrices = [50, 100];
    draft.sim.dailyHigh = [50, 100];
    draft.sim.dailyLow = [50, 100];
    draft.params.cash = 100_000;
    draft.params.rho = 0.3;
    // corrMatrix sized to the 2-position start set (the stale-dimension trap).
    draft.params.corrMatrix = [
      [1, 0.3],
      [0.3, 1],
    ];
  });

  // Prime the cache against the 2-position book (what a cadence tick does).
  const equityMV = 50 * 100 + 100 * 50; // 10,000
  computeVaR(store, id, equityMV);
  updateCredit(store, id, equityMV);
  updateConcentration(store, id);

  return { controller, store, id };
}

describe('SimController mid-sim risk recompute (Fix 2, backport of 1598a13)', () => {
  it('add-new mkt: recomputes over the grown book WITHOUT crashing on the stale 2×2 corrMatrix', () => {
    const { controller, store, id } = seedRunning2PosSession();
    const before = store.getSession(id);
    expect(before.params.corrMatrix).toHaveLength(2);
    expect(before.cache.pVar99).toBeGreaterThan(0);
    const hhiBefore = before.cache.hhi;

    // Add a third position mid-sim. Pre-fix this crashed: corrMatrix sized to 2
    // → portVol indexed corrMatrix[2] out of bounds. The dim-guard nulls the
    // stale matrix → rho equicorrelation fallback, and the recompute completes.
    const res: any = controller.placeOrder(id, {
      tab: 'add',
      orderType: 'mkt',
      ticker: 'NVDA',
      entryPrice: 80,
      shares: 20,
    });

    expect(res.positions).toHaveLength(3);
    expect(res.params.corrMatrix).toBeNull(); // stale dimension dropped to rho fallback
    expect(res.cache.pVar99).toBeGreaterThan(0); // recomputed over 3 positions, no crash
    expect(res.cache.hhi).toBeLessThan(hhiBefore); // more diversified than 2
  });

  it('close mkt: recomputes VaR + concentration against the reduced position set', () => {
    const { controller, store, id } = seedRunning2PosSession();
    const var99Before = store.getSession(id).cache.pVar99;

    const res: any = controller.placeOrder(id, { tab: 'close', orderType: 'mkt', posId: 2 });

    expect(res.positions).toHaveLength(1);
    expect(res.cache.pVar99).toBeLessThan(var99Before); // reflects the smaller book
    expect(res.cache.hhi).toBeCloseTo(1, 6); // single holding → perfect concentration
  });

  it('alter-modal trim: recomputes metrics after reducing shares', () => {
    const { controller, store, id } = seedRunning2PosSession();
    const before = store.getSession(id).cache;
    const var99Before = before.pVar99;

    const res: any = controller.trim(id, '2', { sharesToTrim: 40 });

    expect(res.positions.find((p: any) => p._id === 2).shares).toBe(10);
    expect(res.cache.pVar99).toBeLessThan(var99Before); // recomputed against trimmed book
  });

  it('lmt-queue order does NOT recompute (positions unchanged — Beta-6 parity)', () => {
    const { controller, store, id } = seedRunning2PosSession();
    const var99Before = store.getSession(id).cache.pVar99;

    const res: any = controller.placeOrder(id, {
      tab: 'add',
      orderType: 'lmt',
      ticker: 'NVDA',
      entryPrice: 80,
      shares: 20,
      lmtPrice: 70,
    });

    expect(res.sim.lmtOrders).toHaveLength(1);
    expect(res.positions).toHaveLength(2);
    expect(res.cache.pVar99).toBe(var99Before); // untouched (no shares moved)
    expect(res.params.corrMatrix).toHaveLength(2); // dimension still matches
  });

  it('close-to-empty leaves the prior cache intact (no recompute on a zero-MV book)', () => {
    const { controller, store, id } = seedRunning2PosSession();
    controller.placeOrder(id, { tab: 'close', orderType: 'mkt', posId: 2 });
    const var99WithOne = store.getSession(id).cache.pVar99;

    const res: any = controller.placeOrder(id, { tab: 'close', orderType: 'mkt', posId: 1 });

    expect(res.positions).toHaveLength(0);
    expect(res.cache.pVar99).toBe(var99WithOne); // untouched, not crashed/zeroed
  });
});
