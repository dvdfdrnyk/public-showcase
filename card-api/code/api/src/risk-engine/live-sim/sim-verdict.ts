// Chart Stage 2 (S2-2): map a live sim session snapshot → the production verdict
// shape, so each sim day-boundary yields a verdict that drifts with the
// simulated portfolio.
//
// The sim already computes the real credit math: the risk-loop credit listener
// (risk/credit.ts updateCredit) calls the SAME @23-street/risk-core
// `computeBlendedCredit` the production engine uses and writes the results into
// the session — `cache.adjustedLTV` (the utilisation-adjusted LTV that bounds
// the limit) + `sim._lastCreditRaw` (the raw credit number) + `sim.smoothedCredit`
// (its EWMA). This mapper just reads those, applies the production credit-limit
// clamp, and stamps the connection-based APR tier.
//
// APR note: the v1 APR tier is connection-based (connected_12pct vs
// unconnected_30pct), NOT portfolio-value-based — and a live sim only runs on a
// connected, eligible account (LiveSimService gates denials/unconnected). So the
// tier is constant through a sim; only creditLimit + LTV drift day to day. That
// matches the production engine (the verdict's APR doesn't move with MV either).

import { clampCreditLimit, type AprTier } from '../risk-engine.service';

export interface SimVerdictFrame {
  /** Sim day counter (sim.day; starts at 1, increments each day-boundary). */
  day: number;
  /** Projected calendar date for this forward point: startedAt + (day-1) days (YYYY-MM-DD). */
  simDate: string;
  /** Total portfolio market value (equity + cash). */
  mv: number;
  /** Equity-only market value. */
  equityMV: number;
  /** Production-equivalent credit limit: clampCreditLimit(raw creditLim). */
  creditLimit: number;
  /** EWMA-smoothed credit limit (clamped) — the smooth line for the live chart. */
  smoothedCreditLimit: number;
  /** Utilisation-adjusted LTV (adjustedLTV), or null if a credit pass hasn't run. */
  ltv: number | null;
  /** Connection-based APR tier — constant through a sim (connected_12pct). */
  aprTier: AprTier;
  /** APR in basis points (1200 for connected_12pct). */
  aprBps: number;
}

const MS_PER_DAY = 86_400_000;

function projectDate(startedAt: Date, day: number): string {
  // day 1 ≈ the seed day (today); each subsequent day-boundary is +1 calendar
  // day forward. Calendar days (incl. weekends) are fine for a demo projection.
  const t = startedAt.getTime() + Math.max(0, day - 1) * MS_PER_DAY;
  return new Date(t).toISOString().slice(0, 10);
}

/**
 * Build a verdict frame from a sim session snapshot. Returns null until the
 * credit pipeline has produced a usable number (raw credit + adjustedLTV), so a
 * frame is only emitted once the engine has something real to say.
 */
export function buildSimVerdict(snap: any, startedAt: Date): SimVerdictFrame | null {
  if (!snap?.sim || !snap?.cache) return null;

  const day: number = snap.sim.day ?? 1;
  const rawCredit: number | null = snap.sim._lastCreditRaw ?? null;
  const smoothed: number | null = snap.sim.smoothedCredit ?? null;
  const adjustedLTV: number | null = snap.cache.adjustedLTV ?? null;
  const mv: number | null = snap.cache.mv ?? null;
  const equityMV: number | null = snap.cache.equityMV ?? null;

  // Need the credit pipeline to have run at least once.
  if (rawCredit == null || mv == null) return null;

  return {
    day,
    simDate: projectDate(startedAt, day),
    mv,
    equityMV: equityMV ?? mv,
    creditLimit: clampCreditLimit(rawCredit),
    smoothedCreditLimit: clampCreditLimit(smoothed ?? rawCredit),
    ltv: adjustedLTV,
    // A live sim only runs on a connected, eligible account (LiveSimService
    // gate), so the v1 connection-based tier is fixed at connected_12pct.
    aprTier: 'connected_12pct',
    aprBps: 1200,
  };
}
