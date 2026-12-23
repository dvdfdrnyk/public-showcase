import { Inject, Injectable, Logger } from '@nestjs/common';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { ApiKeyPrincipal, KeyEnv } from './api-key.decorator';
import { API_KEY_REPO, type ApiKeyRepo } from './key-repo.interface';
import { clampTier } from '../accounts/accounts.service';

/**
 * Hash-at-rest API-key registry (Plan 03, Req 5 / D-04/05).
 *
 * Generalizes apps/api's TokenRegistry: instead of an env-JSON Map<token,
 * principal>, keys are opaque high-entropy secrets stored ONLY as a sha256
 * hash + a short display prefix. Resolution looks up by the indexed prefix
 * then constant-time-compares the hash (timingSafeEqual).
 *
 * THREAT (T-09-08): secret VALUES are never logged — counts / masked prefixes
 * only. pino redaction also censors req.headers.authorization (app.module).
 */

export interface MintedKey {
  /** The full secret — returned ONCE at creation, never persisted, never logged. */
  full: string;
  /** First 14 chars (sk_<env>_ + a few body chars) — the indexed lookup handle. */
  displayPrefix: string;
  /** sha256(full) as 64 hex chars — the only at-rest representation. */
  hash: string;
}

const DISPLAY_PREFIX_LEN = 14;

@Injectable()
export class ApiKeyRegistry {
  private readonly logger = new Logger(ApiKeyRegistry.name);

  constructor(@Inject(API_KEY_REPO) private readonly repo: ApiKeyRepo) {}

  /**
   * Mint a new env-scoped opaque key. The full secret is returned to the caller
   * exactly once; only {displayPrefix, hash} are ever stored (D-05).
   */
  mintKey(env: KeyEnv): MintedKey {
    const secret = randomBytes(32).toString('base64url');
    const full = `sk_${env}_${secret}`;
    const displayPrefix = full.slice(0, DISPLAY_PREFIX_LEN);
    const hash = createHash('sha256').update(full).digest('hex');
    // Never log `full`/`secret` — only the masked prefix + a count signal.
    this.logger.log(`minted 1 ${env} key (prefix ${displayPrefix}…)`);
    return { full, displayPrefix, hash };
  }

  /**
   * Resolve a presented full key to its principal, or null if unknown /
   * revoked / disabled / malformed / hash-mismatch. Never logs the secret.
   */
  async resolveKey(full: string | null | undefined): Promise<ApiKeyPrincipal | null> {
    const env = this.parseEnv(full);
    if (!env || !full) return null;

    const computedHash = createHash('sha256').update(full).digest('hex');
    // WR-06: displayPrefix is indexed but NOT unique — a collision can return
    // multiple rows. Hash-compare EACH candidate so a valid key is never rejected
    // because a colliding-prefix sibling's row was picked. The hash is the
    // authoritative, constant-time gate.
    const candidates = await this.repo.findByPrefix(full.slice(0, DISPLAY_PREFIX_LEN));
    const record = candidates.find((c) => this.hashesMatch(c.hash, computedHash));
    if (!record) return null;

    if (record.status !== 'active') return null;

    // Rotation grace (CR-02 / D-06): a rotated key keeps `status: 'active'` but
    // carries a `graceUntil` deadline. Honor it ONLY while the window is open;
    // once the deadline has passed the rotated-out secret is no longer resolvable
    // (without this gate the old secret stayed valid forever — the grace window
    // was a no-op). Keys with no graceUntil are unaffected.
    if (record.graceUntil && record.graceUntil.getTime() < Date.now()) {
      return null;
    }

    if (record.env !== env) return null;

    // The account's subscription tier is the ceiling for both per-key tiers. The
    // write paths clamp the stored values too, but this read is the one every
    // request goes through, so no stale key row can serve above the account's
    // tier (report fields or rate limits).
    const ceiling = record.accountTier;
    return {
      accountId: record.accountId,
      env: record.env,
      outputTier: ceiling ? clampTier(record.outputTier, ceiling) : record.outputTier,
      rateTier: ceiling ? clampTier(record.rateTier, ceiling) : record.rateTier,
      apiKeyId: record.apiKeyId,
    };
  }

  /** Parse the env from the sk_<env>_ prefix; null on any malformed shape. */
  private parseEnv(full: string | null | undefined): KeyEnv | null {
    if (!full || typeof full !== 'string') return null;
    if (full.startsWith('sk_sandbox_')) return 'sandbox';
    if (full.startsWith('sk_live_')) return 'live';
    return null;
  }

  /** Constant-time hash comparison (mirrors plaid-webhook.guard.ts:65-70). */
  private hashesMatch(storedHex: string, computedHex: string): boolean {
    if (storedHex.length !== computedHex.length) return false;
    const a = Buffer.from(storedHex, 'hex');
    const b = Buffer.from(computedHex, 'hex');
    if (a.length !== b.length) return false;
    return timingSafeEqual(a, b);
  }
}
