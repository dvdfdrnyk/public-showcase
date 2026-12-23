// Pseudo-random number generation primitives.
// Ports 4. Code/risk-engine/frontend/src/lib/math/prng.js verbatim (TS).
// Beta-6 source: lines 6304-6326. Module-scoped `_rng` lets MC paths run
// against a deterministic seed for tests and against Math.random in prod.

let _rng: () => number = Math.random;

/** Current PRNG accessor. Always call as a function: `rng()`. */
export const rng = (): number => _rng();

/** Replace the active PRNG (used for deterministic MC tests). */
export const setRng = (fn: () => number): void => {
  _rng = fn;
};

/** Restore the unseeded PRNG. */
export const resetRng = (): void => {
  _rng = Math.random;
};

/**
 * Mulberry32 — small, fast, seedable PRNG. Beta-6 line 6305.
 * @param seed uint32 seed (1..2^32-1)
 */
export function makeMulberry32(seed: number): () => number {
  let s = seed >>> 0;
  return function () {
    s |= 0;
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Standard normal via Box-Muller. Beta-6 line 6317. */
export function randN01(): number {
  return Math.sqrt(-2 * Math.log(_rng() + 1e-15)) * Math.cos(2 * Math.PI * _rng());
}

/** Normal(mu, sigma). Beta-6 line 6320. */
export function randN(mu: number, sigma: number): number {
  return mu + sigma * randN01();
}

/**
 * Poisson sample with mean `lam`. Knuth's algorithm, capped at 50 to bound runtime.
 * Beta-6 line 6321.
 */
export function poissonSample(lam: number): number {
  if (lam <= 0) return 0;
  const L = Math.exp(-lam);
  let k = 0;
  let p = 1;
  do {
    k++;
    p *= _rng();
  } while (p > L && k < 50);
  return k - 1;
}
