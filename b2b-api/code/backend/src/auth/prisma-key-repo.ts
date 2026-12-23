import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import type { KeyEnv, Tier } from './api-key.decorator';
import {
  type AccountRecord,
  type ApiKeyRepo,
  type KeyRecord,
} from './key-repo.interface';

/**
 * PrismaKeyRepo — the live, Postgres-backed implementation of the Plan-03
 * `ApiKeyRepo` persistence boundary (key-repo.interface.ts), bound to the
 * `API_KEY_REPO` DI token by the AppModule (Plan 08).
 *
 * Until this plan, the keys/accounts/registry layer ran against an in-memory
 * fake in specs (keys.service.spec.ts InMemoryRepo). This class swaps in the
 * real `api_keys` + `accounts` tables (schema.prisma, Plan 05) so the guard,
 * lifecycle, and cap invariants operate on persisted state.
 *
 * HARD RULES carried from the interface (D-05):
 *   - a key row stores ONLY {display_prefix, hash}; the raw secret is never
 *     persisted, never recoverable, never logged.
 *   - the resolve path is an INDEXED lookup by display_prefix (the @@index on
 *     ApiKey.displayPrefix), NOT a table scan.
 *
 * Prisma client field names are camelCase (the @map snake_case is the physical
 * column only); the interface's `KeyRecord.apiKeyId` maps to the model's `id`.
 */
@Injectable()
export class PrismaKeyRepo implements ApiKeyRepo {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Resolve-path lookup: indexed by the display prefix (api-key.registry.ts
   * resolveKey calls this, then timing-safe-compares the hash). display_prefix is
   * NOT declared @unique (hash is), so a prefix collision is possible; we return
   * ALL matching rows and let the registry pick the hash-matching one (WR-06,
   * 09-REVIEW). findFirst would drop the other holder's row and spuriously 401 a
   * valid key on a collision. The indexed lookup is still O(matches), not a scan.
   */
  async findByPrefix(displayPrefix: string): Promise<KeyRecord[]> {
    // The account's subscription tier rides along so the registry can hold the
    // key's tiers to it at request time (the authoritative tier ceiling).
    const rows = await this.prisma.apiKey.findMany({
      where: { displayPrefix },
      include: { account: { select: { subscriptionTier: true } } },
    });
    return rows.map((r) => ({
      ...this.toRecord(r),
      accountTier: r.account.subscriptionTier as Tier,
    }));
  }

  /** Persist a freshly minted key (hash + prefix only — NEVER the secret). */
  async insertKey(record: KeyRecord): Promise<void> {
    await this.prisma.apiKey.create({
      data: {
        id: record.apiKeyId,
        accountId: record.accountId,
        displayPrefix: record.displayPrefix,
        hash: record.hash,
        env: record.env,
        outputTier: record.outputTier,
        rateTier: record.rateTier,
        status: record.status,
        graceUntil: record.graceUntil ?? null,
        rotatedToId: record.rotatedToId ?? null,
        lastRotatedAt: record.lastRotatedAt ?? null,
        ...(record.createdAt ? { createdAt: record.createdAt } : {}),
      },
    });
  }

  /** Lifecycle transition (revoke/disable/reactivate). */
  async setKeyStatus(apiKeyId: string, status: KeyRecord['status']): Promise<void> {
    await this.prisma.apiKey.update({
      where: { id: apiKeyId },
      data: { status },
    });
  }

  /**
   * Hard-delete a key row (F-2 cleanup). No FK references api_keys (the audit log
   * keeps api_key_id as a plain column), so the delete is unconstrained and the
   * audit trail is preserved. The service guards this to revoked keys only.
   */
  async deleteKey(apiKeyId: string): Promise<void> {
    await this.prisma.apiKey.delete({ where: { id: apiKeyId } });
  }

  /** Update a key's grace window (rotation, D-06). */
  async setKeyGrace(apiKeyId: string, graceUntil: Date | null): Promise<void> {
    await this.prisma.apiKey.update({
      where: { id: apiKeyId },
      data: { graceUntil },
    });
  }

  /** Link a rotated-out key to its replacement (F-14) — the "↳ rotating to" source. */
  async setRotatedTo(apiKeyId: string, rotatedToId: string): Promise<void> {
    await this.prisma.apiKey.update({
      where: { id: apiKeyId },
      data: { rotatedToId },
    });
  }

  /** Stamp a key's last-rotated time (F-18) — set on both keys at rotation. */
  async setLastRotated(apiKeyId: string, lastRotatedAt: Date): Promise<void> {
    await this.prisma.apiKey.update({
      where: { id: apiKeyId },
      data: { lastRotatedAt },
    });
  }

  /** Clamp a key's output tier on account downgrade (D-16 / T-09-09). */
  async setKeyOutputTier(apiKeyId: string, outputTier: Tier): Promise<void> {
    await this.prisma.apiKey.update({
      where: { id: apiKeyId },
      data: { outputTier },
    });
  }

  /** Clamp a key's rate tier (downgrade, reactivation, rotation). */
  async setKeyRateTier(apiKeyId: string, rateTier: Tier): Promise<void> {
    await this.prisma.apiKey.update({
      where: { id: apiKeyId },
      data: { rateTier },
    });
  }

  /**
   * Active keys for an account, NEWEST-FIRST — the ordering the D-16
   * downgrade-disable rule depends on (keep the newest N = cap, disable the
   * rest). Ownership (account_id) is in the WHERE clause, never a post-filter.
   */
  async listActiveKeys(accountId: string): Promise<KeyRecord[]> {
    const rows = await this.prisma.apiKey.findMany({
      where: { accountId, status: 'active' },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((r) => this.toRecord(r));
  }

  /** Count of currently-active keys for the cap invariant (D-03). */
  async countActive(accountId: string): Promise<number> {
    return this.prisma.apiKey.count({
      where: { accountId, status: 'active' },
    });
  }

  /** Single key by id. */
  async getKey(apiKeyId: string): Promise<KeyRecord | null> {
    const row = await this.prisma.apiKey.findUnique({ where: { id: apiKeyId } });
    return row ? this.toRecord(row) : null;
  }

  /** Account / subscription-tier read. */
  async getAccount(accountId: string): Promise<AccountRecord | null> {
    const row = await this.prisma.account.findUnique({ where: { id: accountId } });
    return row
      ? { accountId: row.id, subscriptionTier: row.subscriptionTier as Tier }
      : null;
  }

  /** Subscription-tier write (immediate, self-serve — D-16). */
  async setAccountTier(accountId: string, tier: Tier): Promise<void> {
    await this.prisma.account.update({
      where: { id: accountId },
      data: { subscriptionTier: tier },
    });
  }

  /** Map a persisted api_keys row (Prisma camelCase) to the KeyRecord interface. */
  private toRecord(row: {
    id: string;
    accountId: string;
    displayPrefix: string;
    hash: string;
    env: string;
    outputTier: string;
    rateTier: string;
    status: string;
    graceUntil: Date | null;
    rotatedToId: string | null;
    lastRotatedAt: Date | null;
    createdAt: Date;
  }): KeyRecord {
    return {
      apiKeyId: row.id,
      accountId: row.accountId,
      displayPrefix: row.displayPrefix,
      hash: row.hash,
      env: row.env as KeyEnv,
      outputTier: row.outputTier as Tier,
      rateTier: row.rateTier as Tier,
      status: row.status as KeyRecord['status'],
      graceUntil: row.graceUntil,
      rotatedToId: row.rotatedToId,
      lastRotatedAt: row.lastRotatedAt,
      createdAt: row.createdAt,
    };
  }
}
