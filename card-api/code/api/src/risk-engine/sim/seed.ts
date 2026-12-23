// Seed lifecycle for the simulation PRNG.
//
// 1:1 port of `4. Code/risk-engine/backend/src/sim/seed.js` (Phase 8 engine
// lift). Beta 6 source: lines 5333-5350 (startSim seed init), 5503-5508
// (resetSim seed clear).

import { setRng, resetRng, makeMulberry32 } from '@23-street/risk-core/math/prng';

const SEED_MAX = 4294967295; // 2^32 - 1

/**
 * Normalise a user-supplied seed.
 *  - If the input parses to a valid uint32 (1..SEED_MAX), use it.
 *  - Otherwise mint a random uint32 in [1, SEED_MAX].
 */
export function normalizeSeed(rawInput: unknown): number {
  const n = parseInt(rawInput as string, 10);
  if (Number.isFinite(n) && n >= 1 && n <= SEED_MAX) return n;
  return ((Math.random() * (SEED_MAX - 1)) | 0) + 1;
}

/** Activate a seeded PRNG. Returns the seed actually used. */
export function activateSeed(seed: number): number {
  setRng(makeMulberry32(seed));
  return seed;
}

/** Restore Math.random as the active PRNG. */
export function deactivateSeed(): void {
  resetRng();
}

/** Generate a fresh random seed without activating it (for the "New" button). */
export function freshSeed(): number {
  return normalizeSeed(null);
}
