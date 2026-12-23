// The SINGLE explicit listener attach site.
//
// Ports the eager-attach block of `4. Code/risk-engine/backend/src/routes/
// sim.js` POST /session (lines 199-222). In the Express tree the route handler
// attached the three domain listeners inline at session-create; the NestJS lift
// concentrates that into ONE explicit site because NestJS DI does NOT guarantee
// EventEmitter registration order — the order is load-bearing and must be
// reproduced explicitly here.
//
// ATTACH ORDER — TRANSCRIBED VERBATIM FROM THE SOURCE (sim.js:220-222):
//
//     attachRiskListeners(store, id);       // risk      FIRST
//     attachPortfolioListeners(store, id);  // portfolio SECOND
//     attachAnalyticsListeners(store, id);  // analytics LAST   (D.3a reorder)
//
// This is the D.3a reorder ("risk → portfolio → analytics", reordered from the
// older C.5a/b/c "risk → analytics → portfolio"). The docs DISAGREE on the
// literal order (the spec says risk→analytics→portfolio; the older v1 notes are
// internally inconsistent). The Express SOURCE at
// sim.js:204-222 is the only authority, and it documents the reorder rationale:
//   - Tick: risk writes cache.pVar99 before analytics reads it.
//   - Day_boundary: risk writes riskLog before portfolio reads it; analytics
//     runs LAST so its day_boundary perfMetrics sees portfolio's just-appended
//     dailyRows row (the D.3a "tasteful γ" cache extension).
// Node EventEmitter FIFO dispatch carries the call-order into emit-order. The
// parity harness is the real judge that this order is correct, not a remembered
// constant.

import type { SessionStore } from '../sessionstore/contract';
import { attachRiskListeners } from '../risk/listeners';
import { attachPortfolioListeners } from '../portfolio/listeners';
import { attachAnalyticsListeners } from '../analytics/listeners';

/**
 * The literal listener attach order, derived from the transcribed source
 * (sim.js:220-222). Exposed for the listener-order regression spec so the
 * assertion is sourced from THIS site, not a re-stated constant elsewhere.
 */
export const LISTENER_ATTACH_ORDER = ['risk', 'portfolio', 'analytics'] as const;

/**
 * Attach all three domain listeners to a session in the EXACT order transcribed
 * from sim.js:220-222. Returns a single detach function that tears down all
 * three in reverse-registration order (idempotent).
 */
export function attachListeners(store: SessionStore, sessionId: string): () => void {
  const detachRisk = attachRiskListeners(store, sessionId); // FIRST
  const detachPortfolio = attachPortfolioListeners(store, sessionId); // SECOND
  const detachAnalytics = attachAnalyticsListeners(store, sessionId); // LAST

  return () => {
    detachAnalytics();
    detachPortfolio();
    detachRisk();
  };
}

/**
 * The attach order as a plain string array. Single source of truth for the
 * listener-order regression spec (08-01). Reads from LISTENER_ATTACH_ORDER,
 * which mirrors the call sequence in `attachListeners` above verbatim.
 */
export function getListenerAttachOrder(): string[] {
  return [...LISTENER_ATTACH_ORDER];
}
