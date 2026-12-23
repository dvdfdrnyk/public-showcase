// Store-coupled concentration orchestrator — sim-loop listener compute.
//
// Ports the STORE-COUPLED tail of
// `4. Code/risk-engine/backend/src/analytics/concentration.js`
// (`updateConcentration` Beta-6 updateConcentrationCard line 8853). The PURE
// compute (`computeConcentration`) is already lifted in
// `../compute/concentration` — imported here, NOT re-derived. compute/ is NOT
// modified.
//
// FIFO emit order ensures risk has already written `cache.pVar99` by the time
// analytics reads it (risk attaches before analytics at the single attach
// site).

import { computeConcentration } from '@23-street/risk-core';
import type { SessionStore } from '../sessionstore/contract';

/**
 * Read positions / params / sim / cache from the named session, compute the
 * concentration metrics, and write the subset other modules read from cache
 * (hhi, effectiveN, componentVaR + the D.3a display fields). Returns the full
 * compute result, or null when the portfolio is empty or has zero MV.
 *
 * Throws SessionNotFoundError if the session has been evicted; callers (listener
 * handlers) catch + swallow per the C.5a/C.5b design.
 */
export function updateConcentration(store: SessionStore, sessionId: string): any | null {
  const snap = store.getSession(sessionId);
  const liveActive = snap.sim.prices.length === snap.positions.length && snap.sim.running;
  const result = computeConcentration({
    positions: snap.positions,
    prices: liveActive ? snap.sim.prices : null,
    params: snap.params,
    pVar99: snap.cache.pVar99,
  });
  if (!result) return null;

  store.withSession(sessionId, (draft) => {
    draft.cache.hhi = result.hhi;
    draft.cache.effectiveN = result.effectiveN;
    draft.cache.componentVaR = result.componentVaR;
    // D.3a — extend cache write to cover the derived display fields the frontend
    // ConcentrationCard reads. Avoids any client-side concentration math fallback.
    draft.cache.maxTicker = result.maxTicker;
    draft.cache.maxWeight = result.maxWeight;
    draft.cache.maxComponentVaR = result.maxComponentVaR;
  });

  return result;
}
