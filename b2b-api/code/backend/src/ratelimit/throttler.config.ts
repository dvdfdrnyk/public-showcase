import type { ThrottlerOptions } from '@nestjs/throttler';

/**
 * D-11 FULL hybrid rate-limiting algorithm (Req 6, D-11/12/13 — LOCKED).
 *
 * This is the COMPLETE hybrid algorithm, NOT reduced to fixed-window-only:
 *   1. fixed-window/min named tiers  — `base`/`standard`/`full` (6/30/60, ttl 60s)   (D-12)
 *   2. rolling DAILY quota per key    — `daily-base`/`daily-standard`/`daily-full`
 *                                       (ttl 86_400_000ms = 24h; 60/300/600 demo caps)
 *   3. small short-window BURST guard — `burst` (3 reqs / 2s headroom)
 *   4. coarse per-IP safety cap       — `per-ip` (120/min) — sits underneath the per-key
 *                                       tiers (account-tier pool + per-key sub-cap + per-IP).
 *
 * Numbers are deliberately TINY for testability (D-12) and fully configurable via env.
 * The custom ApiKeyThrottlerGuard gates each request on the FOUR throttlers that apply to
 * its key: the per-min tier named by req.rateTier, the matching daily-${rateTier} tier, the
 * burst throttler, and the per-ip cap. Any breach -> 429 + Retry-After + structured body.
 *
 * Storage is in-memory (correct for the single-instance demo). Redis-backed storage is the
 * documented MULTI-INSTANCE upgrade (09-RESEARCH Pitfall 6) — FLAGGED here, NOT built.
 */

/**
 * Parse a STRICTLY-POSITIVE integer from env with a default fallback. Use for
 * values where 0 is genuinely invalid (TTLs / windows must be > 0).
 */
function envInt(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === '') return fallback;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

/**
 * Parse a NON-NEGATIVE integer limit from env (WR-04, 09-REVIEW). A limit of 0 is
 * a legitimate hard kill-switch ("block this tier"); envInt's > 0 guard silently
 * reverted a configured 0 to the built-in default, leaving a tier open when an
 * operator believed they had disabled it. Negatives still fall back.
 */
function envLimit(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === '') return fallback;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

/** One minute in ms — the fixed-window for the per-min tiers + the per-IP cap. */
export const MINUTE_MS = 60_000;
/** One day in ms — the rolling daily quota window (D-11 "rolling daily quota"). */
export const DAY_MS = 86_400_000;

/** Per-min named tier limits (base/standard/full) — D-12 6/30/60, env-overridable.
 *  envLimit so a configured 0 is honored as a hard kill-switch (WR-04). */
export const PER_MIN_LIMITS = {
  base: envLimit('RATE_LIMIT_BASE', 6),
  standard: envLimit('RATE_LIMIT_STANDARD', 30),
  full: envLimit('RATE_LIMIT_FULL', 60),
} as const;

/** Rolling daily quota limits per key — ~10x the per-min cap, demo-scale, env-overridable. */
export const DAILY_LIMITS = {
  base: envLimit('RATE_LIMIT_DAILY_BASE', 60),
  standard: envLimit('RATE_LIMIT_DAILY_STANDARD', 300),
  full: envLimit('RATE_LIMIT_DAILY_FULL', 600),
} as const;

/** Small burst allowance — short window, slightly above steady-state per-min. */
export const BURST_LIMIT = envLimit('RATE_LIMIT_BURST', 3);
/** Burst window TTL — must be > 0 (envInt), a 0-length window is invalid. */
export const BURST_TTL_MS = envInt('RATE_LIMIT_BURST_TTL_MS', 2_000);

/** Coarse per-IP safety cap (hybrid floor underneath the per-key tiers). */
export const PER_IP_LIMIT = envLimit('RATE_LIMIT_PER_IP', 120);

/** Throttler names that always apply to every request, regardless of tier. */
export const ALWAYS_ON_THROTTLERS = ['burst', 'per-ip'] as const;

/**
 * The named throttler array passed to ThrottlerModule.forRoot. Order does not matter
 * (the guard sorts by ttl internally); names are the contract the guard keys on.
 */
export const throttlerConfig: ThrottlerOptions[] = [
  // 1. per-minute fixed-window named tiers (D-12, tiny for testability)
  { name: 'base', ttl: MINUTE_MS, limit: PER_MIN_LIMITS.base },
  { name: 'standard', ttl: MINUTE_MS, limit: PER_MIN_LIMITS.standard },
  { name: 'full', ttl: MINUTE_MS, limit: PER_MIN_LIMITS.full },
  // 2. rolling DAILY quota per key (D-11 "rolling daily quota") — ttl 86_400_000
  { name: 'daily-base', ttl: DAY_MS, limit: DAILY_LIMITS.base },
  { name: 'daily-standard', ttl: DAY_MS, limit: DAILY_LIMITS.standard },
  { name: 'daily-full', ttl: DAY_MS, limit: DAILY_LIMITS.full },
  // 3. small BURST allowance (D-11 "small burst") — short window headroom guard
  { name: 'burst', ttl: BURST_TTL_MS, limit: BURST_LIMIT },
  // 4. coarse per-IP safety cap (hybrid, D-11)
  { name: 'per-ip', ttl: MINUTE_MS, limit: PER_IP_LIMIT },
];
