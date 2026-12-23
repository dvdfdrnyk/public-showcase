import {
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { ApiKeyRegistry } from '../auth/api-key.registry';
import type { KeyEnv, Tier } from '../auth/api-key.decorator';
import { API_KEY_REPO, type ApiKeyRepo, type KeyRecord } from '../auth/key-repo.interface';
import { AccountsService, clampTier, tierWithin } from '../accounts/accounts.service';

/**
 * API-key lifecycle (Plan 03, Req 5 / D-03/06/16).
 *
 *   generate  — mint under the active-key cap; default outputTier = account tier
 *   rotate    — mint a replacement + put the old key in a configurable grace window
 *   revoke    — immediate, non-reactivatable (resolveKey -> null -> 401)
 *   delete    — hard-remove a REVOKED key from the list (F-2 cleanup; revoked-only)
 *   disable   — reactivatable within cap (resolveKey -> null -> 401)
 *   reactivate— back to active iff under cap
 *
 * The full secret is returned by generate/rotate exactly ONCE and is never
 * persisted (hash-at-rest, D-05) or logged (T-09-08).
 */

/** Default rotation grace window (D-06) — configurable via KEY_ROTATION_GRACE_MS. */
const DEFAULT_GRACE_MS = 24 * 60 * 60 * 1000; // 24h

export interface GenerateOptions {
  env?: KeyEnv;
  /** Per-key output tier; defaults to (and must be <=) the account tier. */
  outputTier?: Tier;
  rateTier?: Tier;
}

export interface MintedKeyResult {
  apiKeyId: string;
  /** Shown ONCE — the caller must surface it now; it is never recoverable. */
  full: string;
  displayPrefix: string;
  env: KeyEnv;
  outputTier: Tier;
  rateTier: Tier;
}

@Injectable()
export class KeysService {
  private readonly logger = new Logger(KeysService.name);
  private readonly graceMs: number;

  constructor(
    private readonly registry: ApiKeyRegistry,
    @Inject(API_KEY_REPO) private readonly repo: ApiKeyRepo,
    private readonly accounts: AccountsService,
  ) {
    // WR-05 (09-REVIEW): parse explicitly so an unset/empty value is distinct
    // from a malformed one. A positive value is honored; anything else (unset,
    // empty, non-numeric, <= 0) falls back to DEFAULT_GRACE_MS. 0 is NOT treated
    // as "no grace" — use revoke for an immediate cutoff. Now that resolveKey
    // enforces graceUntil (CR-02), this value gates real expiry.
    const raw = process.env.KEY_ROTATION_GRACE_MS;
    const parsed = raw && raw.trim() !== '' ? Number(raw) : NaN;
    this.graceMs = Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_GRACE_MS;
  }

  /** Mint a new key under the cap; returns the full secret once. */
  async generate(accountId: string, opts: GenerateOptions = {}): Promise<MintedKeyResult> {
    const subscriptionTier = await this.accounts.getSubscriptionTier(accountId);
    const env: KeyEnv = opts.env ?? 'sandbox';
    const outputTier: Tier = opts.outputTier ?? subscriptionTier;
    const rateTier: Tier = opts.rateTier ?? subscriptionTier;

    // Invariant: per-key tier <= account subscription tier (T-09-09).
    if (!tierWithin(outputTier, subscriptionTier) || !tierWithin(rateTier, subscriptionTier)) {
      throw new ConflictException('per-key tier exceeds account subscription tier');
    }

    // Cap invariant (D-03): refuse over-cap mint.
    const active = await this.repo.countActive(accountId);
    if (active >= this.accounts.capFor(subscriptionTier)) {
      throw new ConflictException('active-key cap reached for subscription tier');
    }

    return this.mintAndStore(accountId, env, outputTier, rateTier);
  }

  /**
   * Mint a replacement key and apply the grace window to the old one (D-06).
   * The old key remains 'active' (still resolvable) until graceUntil expires;
   * the new key is returned once.
   *
   * Rotation replaces one working key with another, so it skips the cap check;
   * these rules keep it from being a way around the cap or the tier:
   *   - only an ACTIVE key that has not been rotated yet can be rotated (a
   *     revoked or disabled key, or one already in its grace window, gets 409);
   *   - the replacement's tiers are held to the account's CURRENT tier, so a
   *     key minted before a downgrade can't hand its old tier to a new key;
   *   - rotating a replacement ends the grace window of the key it replaced,
   *     so each lineage has at most one old key still working.
   */
  async rotate(apiKeyId: string): Promise<MintedKeyResult> {
    const old = await this.repo.getKey(apiKeyId);
    if (!old) throw new NotFoundException('key not found');
    if (old.status !== 'active') {
      throw new ConflictException('only an active key can be rotated');
    }
    if (old.graceUntil) {
      throw new ConflictException('this key has already been rotated');
    }

    const accountTier = await this.accounts.getSubscriptionTier(old.accountId);
    const now = Date.now();
    const predecessors = (await this.repo.listActiveKeys(old.accountId)).filter(
      (k) => k.rotatedToId === apiKeyId && k.graceUntil && k.graceUntil.getTime() > now,
    );
    for (const p of predecessors) {
      // A deadline already in the past: resolveKey rejects it from now on.
      await this.repo.setKeyGrace(p.apiKeyId, new Date(now - 1));
    }

    const rotatedAt = new Date();
    const minted = await this.mintAndStore(
      old.accountId,
      old.env,
      clampTier(old.outputTier, accountTier),
      clampTier(old.rateTier, accountTier),
      // F-18: stamp the REPLACEMENT key with the rotation time so the surviving
      // key shows when this lineage was last rotated (drives the staleness color).
      rotatedAt,
    );
    // Old key stays active until the grace window lapses.
    await this.repo.setKeyGrace(apiKeyId, new Date(Date.now() + this.graceMs));
    // Link the old key to its replacement (F-14) so the dashboard can surface
    // "↳ rotating to <new prefix> · expires …" on the old row during the grace
    // window. Plain link (no FK) — deleting the new key never cascades here.
    await this.repo.setRotatedTo(apiKeyId, minted.apiKeyId);
    // F-18: also stamp the OLD key with the SAME rotation time, so the just-rotated
    // primary row (shown during the grace window, F-15) reads the rotation date
    // rather than "Never".
    await this.repo.setLastRotated(apiKeyId, rotatedAt);
    this.logger.log(`rotated key (grace ${this.graceMs}ms); old prefix ${old.displayPrefix}…`);
    return minted;
  }

  /** Immediate revoke — not reactivatable (D-06). */
  async revoke(apiKeyId: string): Promise<void> {
    const key = await this.repo.getKey(apiKeyId);
    if (!key) throw new NotFoundException('key not found');
    await this.repo.setKeyStatus(apiKeyId, 'revoked');
  }

  /**
   * Hard-delete a key (F-2): permanent removal from the dashboard list. Only a
   * REVOKED key is deletable — an active/disabled key must be revoked first
   * (active -> revoke -> delete). This keeps the lifecycle clean and prevents
   * losing a still-resolvable key by mistake. The append-only audit row is kept.
   */
  async delete(apiKeyId: string): Promise<void> {
    const key = await this.repo.getKey(apiKeyId);
    if (!key) throw new NotFoundException('key not found');
    if (key.status !== 'revoked') {
      throw new ConflictException('only a revoked key can be deleted; revoke it first');
    }
    await this.repo.deleteKey(apiKeyId);
  }

  /** Disable — reactivatable within cap (D-16). */
  async disable(apiKeyId: string): Promise<void> {
    const key = await this.repo.getKey(apiKeyId);
    if (!key) throw new NotFoundException('key not found');
    if (key.status === 'revoked') {
      throw new ConflictException('cannot disable a revoked key');
    }
    await this.repo.setKeyStatus(apiKeyId, 'disabled');
  }

  /** Reactivate a disabled key iff under the current cap; revoked keys cannot. */
  async reactivate(apiKeyId: string): Promise<void> {
    const key = await this.repo.getKey(apiKeyId);
    if (!key) throw new NotFoundException('key not found');
    if (key.status === 'revoked') {
      throw new ConflictException('revoked keys are not reactivatable');
    }
    if (key.status === 'active') return;

    const tier = await this.accounts.getSubscriptionTier(key.accountId);
    const active = await this.repo.countActive(key.accountId);
    if (active >= this.accounts.capFor(tier)) {
      throw new ConflictException('active-key cap reached — cannot reactivate');
    }
    await this.repo.setKeyStatus(apiKeyId, 'active');
    // Clamp the reactivated key's output tier to <= the current account tier
    // (T-09-09, F-4). Symmetric with the downgrade clamp in AccountsService: the
    // guard trusts the key's stored outputTier at request time, so promoting a
    // higher-tier disabled key into the active set after a downgrade would
    // otherwise leave a downgraded account serving above-tier output.
    if (!tierWithin(key.outputTier, tier)) {
      await this.repo.setKeyOutputTier(apiKeyId, tier);
    }
    // Same for the rate tier: a key disabled before a downgrade keeps its old
    // rate tier in the row until it comes back.
    if (!tierWithin(key.rateTier, tier)) {
      await this.repo.setKeyRateTier(apiKeyId, tier);
    }
  }

  private async mintAndStore(
    accountId: string,
    env: KeyEnv,
    outputTier: Tier,
    rateTier: Tier,
    // F-18: null on a plain generate() (renders "Never"); rotate() passes the
    // rotation time so the new key records when its lineage was last rotated.
    lastRotatedAt: Date | null = null,
  ): Promise<MintedKeyResult> {
    const minted = this.registry.mintKey(env);
    const apiKeyId = randomUUID();
    const record: KeyRecord = {
      displayPrefix: minted.displayPrefix,
      hash: minted.hash,
      accountId,
      env,
      outputTier,
      rateTier,
      apiKeyId,
      status: 'active',
      createdAt: new Date(),
      graceUntil: null,
      lastRotatedAt,
    };
    await this.repo.insertKey(record);
    // full secret returned to the caller ONCE — never persisted, never logged.
    return {
      apiKeyId,
      full: minted.full,
      displayPrefix: minted.displayPrefix,
      env,
      outputTier,
      rateTier,
    };
  }
}
