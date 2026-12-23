import type { KeyEnv, Tier } from './api-key.decorator';

/**
 * Persistence boundary for API keys + accounts (Plan 03).
 *
 * This plan codes against this INTERFACE only; the Prisma-backed
 * implementation (and APP_GUARD wiring) lands in Plan 08. Specs use an
 * in-memory fake. Keeping persistence behind an interface lets Plans 03/05/08
 * land without file-overlap on schema.prisma.
 *
 * HARD RULE (D-05): a key record stores only {displayPrefix, hash}; the full
 * secret is never persisted, never recoverable, never logged.
 */

/** A stored key — hash-at-rest, never the secret value. */
export interface KeyRecord {
  /** Short, dashboard-safe prefix (first 14 chars of the full secret). Indexed. */
  displayPrefix: string;
  /** sha256(full) as 64 hex chars. The only representation of the secret at rest. */
  hash: string;
  accountId: string;
  env: KeyEnv;
  outputTier: Tier;
  rateTier: Tier;
  apiKeyId: string;
  status: 'active' | 'disabled' | 'revoked';
  /** Mint time — newest-first ordering drives the D-16 downgrade-disable rule. */
  createdAt?: Date;
  /** When set + in the future, a rotated-out key is still honored until grace expires (D-06). */
  graceUntil?: Date | null;
  /**
   * When set, the apiKeyId of the REPLACEMENT key this key was rotated to (F-14).
   * Lets the dashboard show "↳ rotating to …" on the old row during the grace
   * window. Plain link (no FK) — deleting the replacement never cascades here.
   */
  rotatedToId?: string | null;
  /**
   * When this key's lineage was last rotated (F-18). Null on a plain generate()
   * (renders "Never"); set to the rotation time on the REPLACEMENT key minted by
   * rotate() so the dashboard can color-code stale keys.
   */
  lastRotatedAt?: Date | null;
  /**
   * The owning account's subscription tier, joined in on the resolve path
   * (findByPrefix). The registry holds the key's output and rate tiers to it, so
   * a key row that still carries a higher tier can never serve above what the
   * account pays for. Absent on the other reads.
   */
  accountTier?: Tier;
}

/** Account / subscription-tier record. */
export interface AccountRecord {
  accountId: string;
  subscriptionTier: Tier;
}

/** DI token for the repository implementation (Prisma impl bound in Plan 08). */
export const API_KEY_REPO = Symbol('API_KEY_REPO');

/**
 * Read + write surface the auth/keys/accounts layer needs. The Prisma impl
 * (Plan 08) backs each method with row-level, tenant-scoped queries.
 */
export interface ApiKeyRepo {
  /**
   * Resolve-path lookup: indexed by the display prefix. Returns ALL rows sharing
   * the prefix (WR-06, 09-REVIEW): displayPrefix is indexed but NOT @unique, so a
   * prefix collision is possible; the registry hash-compares each candidate and
   * picks the one whose hash matches. Returning only one row could reject a VALID
   * key on a collision (a spurious 401).
   */
  findByPrefix(displayPrefix: string): Promise<KeyRecord[]>;

  /** Persist a freshly minted key (hash + prefix only). */
  insertKey(record: KeyRecord): Promise<void>;

  /** Lifecycle transitions (revoke/disable/reactivate/rotate). */
  setKeyStatus(apiKeyId: string, status: KeyRecord['status']): Promise<void>;

  /**
   * Hard-delete a key row (F-2 cleanup). The service only calls this for an
   * already-REVOKED key. No FK references api_keys (the append-only audit log
   * keeps api_key_id as a plain column), so the row delete is unconstrained and
   * the audit trail is preserved.
   */
  deleteKey(apiKeyId: string): Promise<void>;

  /** Update a key's grace window (rotation, D-06). */
  setKeyGrace(apiKeyId: string, graceUntil: Date | null): Promise<void>;

  /** Link a rotated-out key to its replacement (F-14) — drives the "↳ rotating to" indicator. */
  setRotatedTo(apiKeyId: string, rotatedToId: string): Promise<void>;

  /** Stamp a key's last-rotated time (F-18) — set on BOTH keys at rotation. */
  setLastRotated(apiKeyId: string, lastRotatedAt: Date): Promise<void>;

  /** Clamp a key's output tier on account downgrade (D-16). */
  setKeyOutputTier(apiKeyId: string, outputTier: Tier): Promise<void>;

  /** Clamp a key's rate tier on account downgrade, reactivation or rotation. */
  setKeyRateTier(apiKeyId: string, rateTier: Tier): Promise<void>;

  /** Active keys for an account, newest-first (drives the downgrade-disable order). */
  listActiveKeys(accountId: string): Promise<KeyRecord[]>;

  /** Count of currently-active keys for the cap invariant (D-03). */
  countActive(accountId: string): Promise<number>;

  /** Single key by id. */
  getKey(apiKeyId: string): Promise<KeyRecord | null>;

  /** Account / subscription-tier read. */
  getAccount(accountId: string): Promise<AccountRecord | null>;

  /** Subscription-tier write (immediate, self-serve — D-16). */
  setAccountTier(accountId: string, tier: Tier): Promise<void>;
}
