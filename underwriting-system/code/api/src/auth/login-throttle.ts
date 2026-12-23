import { Injectable } from '@nestjs/common';

/**
 * LoginThrottle: brute-force protection for POST /auth/login.
 *
 * Only FAILED attempts count, in a fixed window, under two keys:
 *   - client address + email: stops guessing one account's password;
 *   - client address alone:    stops spraying one password across many accounts.
 * A key over its limit is refused with 429 before bcrypt runs, so a flood also costs no CPU.
 * A successful login clears the address + email key.
 *
 * State is in memory, per API process. That is enough for the single-process local stack; a
 * multi-instance deployment would move this to a shared store (Phase 11). The map is pruned so a
 * caller cycling through addresses or emails cannot grow it without bound.
 *
 * Limits are env-tunable: SUS_LOGIN_MAX_FAILURES (per address + email, default 10),
 * SUS_LOGIN_MAX_FAILURES_PER_IP (default 50) and SUS_LOGIN_WINDOW_MS (default 15 minutes).
 */

interface Bucket {
  count: number;
  resetAt: number;
}

/** Above this many tracked keys, expired buckets are swept and then the oldest are dropped. */
const MAX_TRACKED_KEYS = 10_000;

function envInt(name: string, fallback: number): number {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

@Injectable()
export class LoginThrottle {
  private readonly buckets = new Map<string, Bucket>();
  private readonly maxPerAccount = envInt('SUS_LOGIN_MAX_FAILURES', 10);
  private readonly maxPerIp = envInt('SUS_LOGIN_MAX_FAILURES_PER_IP', 50);
  private readonly windowMs = envInt('SUS_LOGIN_WINDOW_MS', 15 * 60 * 1000);

  private now(): number {
    return Date.now();
  }

  /** True when either key for this attempt is at or over its failure limit. */
  isBlocked(ip: string, email: string): boolean {
    return (
      this.count(this.accountKey(ip, email)) >= this.maxPerAccount ||
      this.count(this.ipKey(ip)) >= this.maxPerIp
    );
  }

  /** Record one failed attempt against both keys. */
  recordFailure(ip: string, email: string): void {
    this.bump(this.accountKey(ip, email));
    this.bump(this.ipKey(ip));
  }

  /** A successful login clears the address + email key (the per-address key keeps counting). */
  recordSuccess(ip: string, email: string): void {
    this.buckets.delete(this.accountKey(ip, email));
  }

  private accountKey(ip: string, email: string): string {
    return `acct:${ip}|${email.trim().toLowerCase()}`;
  }

  private ipKey(ip: string): string {
    return `ip:${ip}`;
  }

  private count(key: string): number {
    const b = this.buckets.get(key);
    if (!b) return 0;
    if (b.resetAt <= this.now()) {
      this.buckets.delete(key);
      return 0;
    }
    return b.count;
  }

  private bump(key: string): void {
    const now = this.now();
    const b = this.buckets.get(key);
    if (b && b.resetAt > now) {
      b.count += 1;
      return;
    }
    this.buckets.delete(key);
    this.buckets.set(key, { count: 1, resetAt: now + this.windowMs });
    if (this.buckets.size > MAX_TRACKED_KEYS) this.prune(now);
  }

  private prune(now: number): void {
    for (const [key, b] of this.buckets) {
      if (b.resetAt <= now) this.buckets.delete(key);
    }
    // Still over the cap: drop the oldest entries (Map keeps insertion order).
    for (const key of this.buckets.keys()) {
      if (this.buckets.size <= MAX_TRACKED_KEYS) break;
      this.buckets.delete(key);
    }
  }
}
