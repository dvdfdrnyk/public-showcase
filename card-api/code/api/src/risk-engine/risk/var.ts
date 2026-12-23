// Store-coupled VaR orchestrator — sim-loop listener compute.
//
// Ports the STORE-COUPLED tail of `4. Code/risk-engine/backend/src/risk/var.js`
// (the `computeVaR(store, sessionId, equityMV)` orchestrator, Beta-6
// computeAndDisplayVaR line 6583). The PURE compute (parametricVaR / mcVaR /
// histVaR) is already lifted in `../compute/var` — imported here, NOT
// re-derived. The normal-distribution constants are file-private in
// `compute/var.ts` (declared "different life cycle — sim tick loop"); they are
// re-declared here verbatim (16-digit), mirroring the Express source which also
// re-declares them in alerts.js. compute/ is NOT modified.
//
// Slice C.5a in the Express tree — the sim-loop listener (risk/listeners.ts)
// calls this at the speed-adaptive varCadence; the consumers pull the resulting
// cache fields from snapshot fetches.

import { parametricVaR, mcVaR, histVaR } from '@23-street/risk-core';
import type { SessionStore } from '../sessionstore/contract';

// ── NORMAL-DISTRIBUTION CONSTANTS (verbatim from var.js, re-declared because
//    compute/var.ts keeps them file-private) ────────────────────────────────
const Z90 = 1.2815515655446004;
const Z95 = 1.6448536269514722;
const Z99 = 2.3263478740408408;
const Z995 = 2.5758293035489004;
const Z999 = 3.0902323061678132;

const TRADING_DAYS = 252;
const HAIRCUT_CAP = 0.5; // Beta 6 line 6609 (12d.1)

/**
 * Read positions / params / sim / cache from the named session, compute
 * parametric + MC + historical VaR, and write the results back to `cache`.
 *
 * No-op when `positions.length === 0` or `equityMV <= 0`. Throws
 * SessionNotFoundError if the session has been evicted; callers (listener
 * handlers) catch + swallow per the C.5a design.
 */
export function computeVaR(store: SessionStore, sessionId: string, equityMV: number): void {
  // Pre-compute outside the withSession producer — pure math, no draft needed.
  const snap = store.getSession(sessionId);
  if (snap.positions.length === 0 || equityMV <= 0) return;

  const weights = snap.positions.map(
    (p: any, i: number) => (snap.sim.prices[i] * p.shares) / equityMV,
  );
  const sigmas = snap.positions.map((p: any) => p.vol);

  const p = parametricVaR(weights, sigmas, snap.params, equityMV);
  const mc = mcVaR(weights, sigmas, snap.params, equityMV);
  const hs = snap.cache.embeddedReturns
    ? histVaR(weights, sigmas, snap.positions, snap.params, equityMV, snap.cache.embeddedReturns)
    : null;

  store.withSession(sessionId, (draft) => {
    const c = draft.cache;

    // Parametric headline + per-method percentile cache (12a export).
    c.pVar99 = p.v99;
    c.pVar99pct = p.v99p;
    c.pES99pct = p.es99pct;
    c.haircut10d = Math.min(p.es99pct * Math.sqrt(10), HAIRCUT_CAP); // 12d.1
    c.portVol = p.portVolAnn;

    c.pVar90pct = Z90 * (p.portVolAnn / Math.sqrt(TRADING_DAYS));
    c.pVar95pct = Z95 * (p.portVolAnn / Math.sqrt(TRADING_DAYS));
    c.pVar99_5pct = Z995 * (p.portVolAnn / Math.sqrt(TRADING_DAYS));
    c.pVar99_9pct = Z999 * (p.portVolAnn / Math.sqrt(TRADING_DAYS));

    // 4.2 term structure (parametric, daily / 5-day / 10-day).
    c.varTerm1d = p.v99p;
    c.varTerm5d = p.v99p * Math.sqrt(5);
    c.varTerm10d = p.v99p * Math.sqrt(10);

    // 12a percentile cache for export.
    c.mcVar90pct = equityMV > 0 ? mc.v90 / equityMV : null;
    c.mcVar95pct = equityMV > 0 ? mc.v95 / equityMV : null;
    c.mcVar99pct = equityMV > 0 ? mc.v99 / equityMV : null;
    c.mcVar99_5pct = equityMV > 0 ? mc.v995 / equityMV : null;
    c.mcVar99_9pct = equityMV > 0 ? mc.v999 / equityMV : null;

    if (hs) {
      c.histVar90pct = equityMV > 0 ? hs.v90 / equityMV : null;
      c.histVar95pct = equityMV > 0 ? hs.v95 / equityMV : null;
      c.histVar99pct = equityMV > 0 ? hs.v99 / equityMV : null;
      c.histVar99_5pct = equityMV > 0 ? hs.v995 / equityMV : null;
      c.histVar99_9pct = equityMV > 0 ? hs.v999 / equityMV : null;
    }

    // 4.2 — full grid for the VaR cards + term-structure scaling.
    c.varValues = {
      p: { v95: p.v95, v99: p.v99, v995: p.v995, v99p: p.v99p, es99: p.es99 },
      mc: { v95: mc.v95, v99: mc.v99, v995: mc.v995, v99p: mc.v99 / equityMV, es99: mc.es99 },
      hs: hs
        ? { v95: hs.v95, v99: hs.v99, v995: hs.v995, v99p: hs.v99 / equityMV, es99: hs.es99 }
        : null,
    };

    c.varLastUpdateTime = Date.now();
  });
}
