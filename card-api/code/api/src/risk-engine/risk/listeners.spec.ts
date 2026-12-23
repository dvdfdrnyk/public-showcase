// Regression spec for the risk listener's var_update frame carrying
// sim.clDayOpenCredit (Fix 7, backport of the Express 2cde936 spec in
// `4. Code/risk-engine/backend/src/risk/listeners.test.js`). Translated to jest
// + the apps/api in-memory session store (no Postgres).

import { attachRiskListeners } from './listeners';
import { createInMemorySessionStore } from '../sessionstore/memory';
import { buildInitialSessionState } from '../sim/state';

function makeRunningSession() {
  const store = createInMemorySessionStore({ sweepIntervalMs: 0 });
  const id = store.createSession();
  store.withSession(id, (draft: any) => {
    Object.assign(draft, buildInitialSessionState());
    draft.positions = [{ _id: 'p1', ticker: 'AAPL', shares: 100, entryPrice: 100, vol: 0.2 }];
    draft.sim.running = true;
    draft.sim.prices = [100];
    draft.sim.openMV = 10_000;
    draft.sim.smoothedCredit = 6_000;
    draft.params.speed = 1; // varCadence(1) === 1 → tick 0 is a cadence tick
  });
  return { store, id };
}

describe('attachRiskListeners — var_update carries clDayOpenCredit (Fix 7, backport of 2cde936)', () => {
  it('ships sim.clDayOpenCredit alongside smoothedCredit so the Credit Dashboard delta refreshes live', () => {
    const { store, id } = makeRunningSession();
    attachRiskListeners(store, id);

    // Seed the day-open baseline the engine snapshots at each day boundary
    // (engine.ts:341 — sim.clDayOpenCredit = sim.smoothedCredit at day open).
    store.withSession(id, (draft: any) => {
      draft.sim.clDayOpenCredit = 500_000;
    });

    const captured: any[] = [];
    store.on(id, 'var_update', (payload: any) => captured.push(payload));

    const before = store.getSession(id);
    store.emit(id, 'tick', {
      data: {
        mv: before.sim.openMV,
        equityMV: before.sim.openMV,
        xIdx: 0,
        tick: 0,
        tpd: 390,
        params: before.params,
        prices: before.sim.prices.slice(),
      },
    });

    expect(captured).toHaveLength(1);
    const { sim } = captured[0];
    // The frame ships BOTH the headline credit (smoothedCredit) and the day-open
    // baseline (clDayOpenCredit) so the frontend day-delta is a pure subtraction
    // (smoothedCredit - clDayOpenCredit), reconnect/refetch-robust.
    expect(sim.clDayOpenCredit).toBe(500_000);
    expect('smoothedCredit' in sim).toBe(true);
  });
});
