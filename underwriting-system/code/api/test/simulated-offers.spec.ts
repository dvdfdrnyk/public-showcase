// simulated-offers.spec.ts — the demo offer-spread unit spec (demo-offer-simulation). Runs in the
// FAST unit runner (no DB): simulatedOfferTerms is a pure, deterministic function that anchors a
// varied competing-offer spread to a base advance.
//
// The acceptance bar: the FIRST offer carries the LOWEST factor rate (so the best-offer highlight
// lands on the best-fit lender), amounts track the base and round to the nearest 500, the count is
// honored, and the output is deterministic.
import {
  MAX_SIMULATED_OFFERS,
  roundToNearest,
  simulatedOfferTerms,
} from '../src/demo/simulated-offers';

describe('roundToNearest', () => {
  it('rounds to the nearest step', () => {
    expect(roundToNearest(17_460, 500)).toBe(17_500);
    expect(roundToNearest(40_100, 500)).toBe(40_000);
    expect(roundToNearest(40_250, 500)).toBe(40_500);
  });

  it('never returns below one step', () => {
    expect(roundToNearest(0, 500)).toBe(500);
    expect(roundToNearest(100, 500)).toBe(500);
  });
});

describe('simulatedOfferTerms', () => {
  it('returns one offer per requested lender (up to the spread size)', () => {
    expect(simulatedOfferTerms(50_000, 1)).toHaveLength(1);
    expect(simulatedOfferTerms(50_000, 2)).toHaveLength(2);
    expect(simulatedOfferTerms(50_000, MAX_SIMULATED_OFFERS)).toHaveLength(MAX_SIMULATED_OFFERS);
  });

  it('gives the first offer the lowest factor rate (best-offer lands on the best-fit lender)', () => {
    const terms = simulatedOfferTerms(50_000, 3);
    const factors = terms.map((t) => t.factorRate);
    expect(Math.min(...factors)).toBe(terms[0].factorRate);
  });

  it('anchors amounts to the base and rounds to the nearest 500', () => {
    const terms = simulatedOfferTerms(50_000, 3);
    for (const t of terms) {
      expect(Number.isInteger(t.amount)).toBe(true);
      expect(t.amount % 500).toBe(0);
      expect(t.amount).toBeGreaterThan(0);
    }
    // The base offer (multiple 1.0) equals the base rounded to 500.
    expect(terms[0].amount).toBe(50_000);
  });

  it('scales amounts with the base advance', () => {
    const small = simulatedOfferTerms(20_000, 2);
    const large = simulatedOfferTerms(80_000, 2);
    expect(large[0].amount).toBeGreaterThan(small[0].amount);
  });

  it('emits only valid offer cadences and factor rates >= 1', () => {
    for (const t of simulatedOfferTerms(50_000, MAX_SIMULATED_OFFERS)) {
      expect(['daily', 'weekly']).toContain(t.paymentCadence);
      expect(t.factorRate).toBeGreaterThanOrEqual(1);
      expect(Number.isInteger(t.termMonths)).toBe(true);
      expect(t.termMonths).toBeGreaterThanOrEqual(1);
    }
  });

  it('is deterministic for the same inputs', () => {
    expect(simulatedOfferTerms(63_500, 3)).toEqual(simulatedOfferTerms(63_500, 3));
  });

  it('returns an empty spread for a non-positive count', () => {
    expect(simulatedOfferTerms(50_000, 0)).toEqual([]);
    expect(simulatedOfferTerms(50_000, -2)).toEqual([]);
  });
});
