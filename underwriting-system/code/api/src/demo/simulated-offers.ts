// simulated-offers.ts — the pure, deterministic offer-spread the demo uses to patch the
// no-real-lenders hole in the full demo flow.
//
// When a demo user sends a deal on Review and send, no real funder replies, so Submissions and
// Closing stay empty and the demo cannot continue on that single deal. DemoService.simulateOffers
// (demo-gated) records the send and then logs a spread of REAL Offer rows for the responding
// lenders through the existing TrackingService.logResponse path (the same primitive the seed's
// logFundedOffers uses). This module is the pure part: given a base advance and a responder count,
// it returns the varied competing terms. Kept pure + side-effect-free so it is unit-tested without
// the DB or the Nest graph.

/** The offer payment cadences the demo emits (the LogResponseDto also allows 'monthly'). */
export type SimulatedCadence = 'daily' | 'weekly';

/** One simulated offer's terms (mirrors the four LogResponseDto offer fields). */
export interface SimulatedOfferTerms {
  amount: number;
  factorRate: number;
  termMonths: number;
  paymentCadence: SimulatedCadence;
}

/**
 * The demo offer base advance floor. A thin file (low revenue -> low supportable advance) still
 * yields believable quotes rather than a handful of tiny numbers. The base is the max supportable
 * advance among the responders, floored to this.
 */
export const SIMULATED_OFFER_FLOOR = 40_000;

/** The most offers the demo simulates for one deal (qualified sets are small; keeps the spread varied). */
export const MAX_SIMULATED_OFFERS = 4;

/**
 * The competing-offer spread, anchored to a base advance. Ordered so the FIRST offer (assigned to
 * the best-fit lender, since the responders arrive fit-descending) carries the LOWEST factor rate,
 * so the best-offer highlight (the tracking service's lowest_factor_rate rule) lands on the
 * strongest lender: a coherent demo story rather than a random winner.
 */
const SPREAD: ReadonlyArray<{
  amountMultiple: number;
  factorRate: number;
  termMonths: number;
  paymentCadence: SimulatedCadence;
}> = [
  { amountMultiple: 1.0, factorRate: 1.28, termMonths: 12, paymentCadence: 'weekly' },
  { amountMultiple: 0.85, factorRate: 1.34, termMonths: 8, paymentCadence: 'daily' },
  { amountMultiple: 1.12, factorRate: 1.31, termMonths: 10, paymentCadence: 'weekly' },
  { amountMultiple: 0.72, factorRate: 1.38, termMonths: 6, paymentCadence: 'daily' },
];

/** Round to the nearest `step`, never below `step` (so an offer amount always reads like a quote). */
export function roundToNearest(value: number, step: number): number {
  if (step <= 0) return Math.max(0, Math.round(value));
  return Math.max(step, Math.round(value / step) * step);
}

/**
 * Build a deterministic, varied spread of `count` competing offers anchored to `baseAdvance`.
 * Amounts round to the nearest 500. For counts beyond the base spread the pattern cycles (two
 * lenders offering the same terms is realistic); the amount still tracks the base. A non-positive
 * count yields an empty spread.
 */
export function simulatedOfferTerms(baseAdvance: number, count: number): SimulatedOfferTerms[] {
  const base = Math.max(baseAdvance, 0);
  const n = Math.max(0, Math.floor(count));
  const out: SimulatedOfferTerms[] = [];
  for (let i = 0; i < n; i += 1) {
    const s = SPREAD[i % SPREAD.length];
    out.push({
      amount: roundToNearest(base * s.amountMultiple, 500),
      factorRate: s.factorRate,
      termMonths: s.termMonths,
      paymentCadence: s.paymentCadence,
    });
  }
  return out;
}
