// Portfolio listener wiring — registers the per-tick limit-order matcher and
// the per-day port-log handler on the session emitter.
//
// 1:1 port of `4. Code/risk-engine/backend/src/portfolio/listeners.js` (Phase 8
// engine lift, Express slice C.5c). Tick handler = checkLmtOrders (every tick,
// no cadence gate — a 1-tick cross must not slip past the next cadence
// boundary). Day_boundary handler = lockPortLogDay, reading the `closing`
// snapshot from the frame payload.
//
// ATTACH ORDER: portfolio attaches SECOND (risk → portfolio → analytics),
// transcribed from `routes/sim.js:220-222` (the D.3a reorder). risk's
// day-boundary handler pushes riskLog entries before portfolio's lockPortLogDay
// commits the portLog row; analytics' day_boundary handler then reads
// portfolio's just-appended dailyRows row (analytics runs LAST). The single
// attach site (sim/attach-listeners.ts) is the authority.

import { checkLmtOrders } from './orders';
import { lockPortLogDay } from './log';
import { SessionNotFoundError, type SessionStore } from '../sessionstore/contract';

/**
 * Wire the portfolio module's tick + day-boundary handlers to the named session
 * emitter. Returns a detach function.
 */
export function attachPortfolioListeners(store: SessionStore, sessionId: string): () => void {
  const cleanups: Array<() => void> = [];

  cleanups.push(
    store.on(sessionId, 'tick', () => {
      try {
        checkLmtOrders(store, sessionId);
      } catch (err) {
        if (err instanceof SessionNotFoundError) return;
        throw err;
      }
    }),
  );

  cleanups.push(
    store.on(sessionId, 'day_boundary', (entry: any) => {
      try {
        lockPortLogDay(store, sessionId, entry.data);
      } catch (err) {
        if (err instanceof SessionNotFoundError) return;
        throw err;
      }
    }),
  );

  return () => {
    for (const fn of cleanups) fn();
  };
}
