import { describe, it, expect } from 'vitest';
import { pickHorizon } from './VarTermStructureCard.jsx';

// Regression: the VaR Term Structure 5d/10d pick used to snap back to 1d within
// ~1s. Root cause — the component read the horizon from `cache.varHorizon`,
// which the ~1Hz `var_update` SSE frame clobbers back to the backend default
// (the picker is client-only; the backend never sees the pick) via
// `Object.assign(state.cache, data.cache)`. Fix: derive the rendered horizon
// from component-local state seeded once on mount; `pickHorizon` formalizes the
// "user's local selection wins over the tick-clobbered store value" rule.
describe('pickHorizon — VaR horizon selection persists across ticks', () => {
  it('seeds from the store horizon on mount when there is no local pick yet', () => {
    expect(pickHorizon(null, 1)).toBe(1);
    expect(pickHorizon(null, 5)).toBe(5);
    expect(pickHorizon(null, 10)).toBe(10);
  });

  it('returns the local selection once the user has picked', () => {
    expect(pickHorizon(5, 1)).toBe(5);
    expect(pickHorizon(10, 1)).toBe(10);
  });

  it('a user pick of 5d STICKS even as a per-tick var_update clobbers the store back to 1d', () => {
    const localPick = 5;                 // user clicked 5 Day
    // Simulate the per-tick var_update frame resetting the store field to the
    // backend default. The rendered horizon must NOT follow the store.
    let storeHorizon = 5;
    for (let tick = 0; tick < 10; tick += 1) {
      storeHorizon = 1;                  // var_update Object.assign clobbers it
      expect(pickHorizon(localPick, storeHorizon)).toBe(5);
    }
  });

  it('a user pick of 10d STICKS across ticks the same way', () => {
    expect(pickHorizon(10, 1)).toBe(10); // tick clobbered store to 1, render stays 10
  });

  it('switching from 5d to 10d takes effect immediately (local pick changes)', () => {
    expect(pickHorizon(5, 1)).toBe(5);
    expect(pickHorizon(10, 1)).toBe(10);
  });

  it('falls back to 1d for missing or invalid horizons', () => {
    expect(pickHorizon(null, null)).toBe(1);
    expect(pickHorizon(null, undefined)).toBe(1);
    expect(pickHorizon(7, 1)).toBe(1);   // invalid local → safe default
    expect(pickHorizon(null, 99)).toBe(1);
  });
});
