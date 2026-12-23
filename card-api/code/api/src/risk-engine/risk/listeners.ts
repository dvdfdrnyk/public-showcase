// Risk listener wiring — registers the per-tick + day-boundary handlers that
// drive VaR, credit, and alert state mutations on the session emitter.
//
// 1:1 port of `4. Code/risk-engine/backend/src/risk/listeners.js` (Phase 8
// engine lift, Express slice C.5a). Itself derived from Beta-6 lines 6020-6048
// (cadence map: VaR + credit at speed-adaptive varCadence, VaR alerts every
// tick, conc/vol alerts on day boundary).
//
// Architecture:
//   - Registration: eager-at-create. The single attach site
//     (sim/attach-listeners.ts) calls attachRiskListeners(store, id) FIRST,
//     immediately after createSession. Listeners are dormant on idle sessions
//     because engine.runTick early-returns when sim.running === false.
//   - Detach: implicit via destroySession (tears down the EventEmitter).
//   - Per-handler mutations: each handler opens its own store.withSession
//     producer (verbatim frontend pattern — three separate setState calls).
//   - SessionNotFoundError guard: every handler swallows SessionNotFoundError
//     to cover the eviction-mid-tick race.
//
// ATTACH ORDER: risk → portfolio → analytics, transcribed verbatim from
// `4. Code/risk-engine/backend/src/routes/sim.js:220-222` (the D.3a reorder).
// The single explicit attach site (sim/attach-listeners.ts) is the authority;
// the order is load-bearing because Node EventEmitter FIFO dispatch carries
// call-order into emit-order, and downstream handlers read upstream cache/log
// writes in the SAME dispatch. NestJS DI does not guarantee EventEmitter
// registration order, hence the one explicit attach site.

import { computeVaR } from './var';
import { updateCredit } from './credit';
import { checkVaRAlerts, checkConcVolAlerts } from './alerts';
import { varCadence } from '../sim/engine';
import { SessionNotFoundError, type SessionStore } from '../sessionstore/contract';

/**
 * Wire the risk module's tick + day-boundary handlers to the named session
 * emitter. Returns a detach function.
 */
export function attachRiskListeners(store: SessionStore, sessionId: string): () => void {
  const cleanups: Array<() => void> = [];

  cleanups.push(
    store.on(sessionId, 'tick', (entry: any) => {
      try {
        const { tick, equityMV, mv, params } = entry.data;
        // VaR + credit on the speed-adaptive cadence (~1 update / wall-clock-
        // second regardless of sim speed). `tick` in the frame is the
        // just-processed 0-based index (engine emits `completedTick - 1`).
        const isCadenceTick = equityMV > 0 && tick % varCadence(params.speed) === 0;
        if (isCadenceTick) {
          computeVaR(store, sessionId, equityMV);
          updateCredit(store, sessionId, equityMV);
        }
        // Alerts run every tick (cheap; just compares ret to thresholds).
        checkVaRAlerts(store, sessionId, mv);

        // Emit `var_update` on cadence ticks so VaR cards / Credit Dashboard /
        // sticky-bar alerts refresh per cadence (~1Hz wall-clock). Direct emit
        // (bypasses ring buffer per Phase B Decision 4).
        if (isCadenceTick) {
          const snap = store.getSession(sessionId);
          store.emit(sessionId, 'var_update', buildVarUpdatePayload(snap));
        }
      } catch (err) {
        if (err instanceof SessionNotFoundError) return;
        throw err;
      }
    }),
  );

  cleanups.push(
    store.on(sessionId, 'day_boundary', (entry: any) => {
      try {
        const { closingDayLbl } = entry.data;
        checkConcVolAlerts(store, sessionId, closingDayLbl);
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

/**
 * Build the `var_update` SSE frame payload from a post-cadence-tick session
 * snapshot. Carries the full risk-listener mutation surface. Schema is
 * content-provisional (Phase B Decision 2); the structure stays locked.
 *
 * `clDayOpenCredit` (day-open credit-limit baseline, snapshotted to
 * smoothedCredit at each day boundary — engine.ts:341) rides along so the
 * Credit Dashboard can annotate how much the credit limit moved during the
 * current sim day (`smoothedCredit - clDayOpenCredit`, the "+$X today" delta).
 * It is NOT mutated by the risk listener, but shipping it on the same ~1Hz
 * cadence frame as smoothedCredit keeps the day-delta in lock-step with the
 * headline value rather than one cadence behind; both fields are also part of
 * the full snapshot, so the delta is reconstructible on reconnect (Fix 7,
 * backport of 2cde936).
 */
function buildVarUpdatePayload(snap: any): any {
  const s = snap.sim;
  return {
    cache: snap.cache,
    sim: {
      smoothedCredit: s.smoothedCredit,
      clDayOpenCredit: s.clDayOpenCredit,
      alertFlags: s.alertFlags,
      alertedToday: s.alertedToday,
      riskLog: s.riskLog,
      clAckWarnedToday: s.clAckWarnedToday,
      clDayWarnedToday: s.clDayWarnedToday,
    },
    params: { ltv: snap.params.ltv },
  };
}
