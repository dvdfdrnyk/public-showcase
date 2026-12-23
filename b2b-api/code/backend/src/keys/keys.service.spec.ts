import { ConflictException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { ApiKeyRegistry } from '../auth/api-key.registry';
import type {
  AccountRecord,
  ApiKeyRepo,
  KeyRecord,
} from '../auth/key-repo.interface';
import type { Tier } from '../auth/api-key.decorator';
import { AccountsService, CAP_BY_TIER } from '../accounts/accounts.service';
import { KeysService } from './keys.service';

// Aligned with test/fixtures/roster.ts (tenantA = full, tenantB = base/at-cap).
// Inlined so this src-rooted spec does not pull test/ into the tsc program.
const tenantA = { accountId: '11111111-1111-4111-8111-111111111111' };
const tenantB = { accountId: '22222222-2222-4222-8222-222222222222' };

/**
 * In-memory ApiKeyRepo fake (Prisma impl lands in Plan 08). Backs the full
 * lifecycle + cap-invariant + downgrade-disable assertions.
 */
class InMemoryRepo implements Required<ApiKeyRepo> {
  keys = new Map<string, KeyRecord>();
  accounts = new Map<string, AccountRecord>();

  seedAccount(accountId: string, subscriptionTier: Tier) {
    this.accounts.set(accountId, { accountId, subscriptionTier });
  }

  async findByPrefix(displayPrefix: string): Promise<KeyRecord[]> {
    // WR-06: return ALL rows sharing the prefix (the registry hash-compares each).
    return [...this.keys.values()].filter((k) => k.displayPrefix === displayPrefix);
  }
  async insertKey(record: KeyRecord): Promise<void> {
    this.keys.set(record.apiKeyId, record);
  }
  async setKeyStatus(apiKeyId: string, status: KeyRecord['status']): Promise<void> {
    const k = this.keys.get(apiKeyId);
    if (k) k.status = status;
  }
  async deleteKey(apiKeyId: string): Promise<void> {
    this.keys.delete(apiKeyId);
  }
  async setKeyGrace(apiKeyId: string, graceUntil: Date | null): Promise<void> {
    const k = this.keys.get(apiKeyId);
    if (k) k.graceUntil = graceUntil;
  }
  async setRotatedTo(apiKeyId: string, rotatedToId: string): Promise<void> {
    const k = this.keys.get(apiKeyId);
    if (k) k.rotatedToId = rotatedToId;
  }
  async setLastRotated(apiKeyId: string, lastRotatedAt: Date): Promise<void> {
    const k = this.keys.get(apiKeyId);
    if (k) k.lastRotatedAt = lastRotatedAt;
  }
  async setKeyOutputTier(apiKeyId: string, outputTier: Tier): Promise<void> {
    const k = this.keys.get(apiKeyId);
    if (k) k.outputTier = outputTier;
  }
  async setKeyRateTier(apiKeyId: string, rateTier: Tier): Promise<void> {
    const k = this.keys.get(apiKeyId);
    if (k) k.rateTier = rateTier;
  }
  async listActiveKeys(accountId: string): Promise<KeyRecord[]> {
    return [...this.keys.values()]
      .filter((k) => k.accountId === accountId && k.status === 'active')
      .sort((a, b) => (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0));
  }
  async countActive(accountId: string): Promise<number> {
    return (await this.listActiveKeys(accountId)).length;
  }
  async getKey(apiKeyId: string): Promise<KeyRecord | null> {
    return this.keys.get(apiKeyId) ?? null;
  }
  async getAccount(accountId: string): Promise<AccountRecord | null> {
    return this.accounts.get(accountId) ?? null;
  }
  async setAccountTier(accountId: string, tier: Tier): Promise<void> {
    const a = this.accounts.get(accountId);
    if (a) a.subscriptionTier = tier;
  }
}

describe('KeysService + AccountsService (lifecycle + cap + downgrade)', () => {
  let repo: InMemoryRepo;
  let registry: ApiKeyRegistry;
  let accounts: AccountsService;
  let keys: KeysService;

  beforeEach(() => {
    repo = new InMemoryRepo();
    registry = new ApiKeyRegistry(repo);
    accounts = new AccountsService(repo);
    keys = new KeysService(registry, repo, accounts);
    repo.seedAccount(tenantA.accountId, 'full');
    repo.seedAccount(tenantB.accountId, 'base');
  });

  describe('cap constants (D-03 / 23 Street nod)', () => {
    it('is exactly base 1 / standard 5 / full 23', () => {
      expect(CAP_BY_TIER).toEqual({ base: 1, standard: 5, full: 23 });
    });
  });

  describe('generate (mint + cap invariant)', () => {
    it('mints under cap and returns the full secret exactly once (default tier = account tier)', async () => {
      const result = await keys.generate(tenantA.accountId);
      expect(result.full).toMatch(/^sk_live_|^sk_sandbox_/);
      expect(result.outputTier).toBe('full');
      const stored = await repo.getKey(result.apiKeyId);
      // the persisted record holds only the hash, never the full secret
      expect(stored?.hash).toMatch(/^[0-9a-f]{64}$/);
      expect(JSON.stringify(stored)).not.toContain(result.full);
    });

    it('throws 409 when already at the active-key cap', async () => {
      // base tier cap = 1
      await keys.generate(tenantB.accountId, { env: 'sandbox' });
      await expect(
        keys.generate(tenantB.accountId, { env: 'sandbox' }),
      ).rejects.toBeInstanceOf(ConflictException);
    });

    it('rejects a per-key outputTier above the account subscription tier (T-09-09)', async () => {
      await expect(
        keys.generate(tenantB.accountId, { outputTier: 'full' }),
      ).rejects.toBeInstanceOf(ConflictException);
    });
  });

  describe('rotate (new key + grace window on old)', () => {
    it('mints a replacement and keeps the old key active until the grace window', async () => {
      const original = await keys.generate(tenantA.accountId, { env: 'sandbox' });
      const rotated = await keys.rotate(original.apiKeyId);
      expect(rotated.full).not.toBe(original.full);

      const oldRec = await repo.getKey(original.apiKeyId);
      expect(oldRec?.status).toBe('active');
      expect(oldRec?.graceUntil).toBeInstanceOf(Date);
      expect(oldRec!.graceUntil!.getTime()).toBeGreaterThan(Date.now());

      const newRec = await repo.getKey(rotated.apiKeyId);
      expect(newRec?.status).toBe('active');
    });
  });

  describe('revoke (immediate, non-reactivatable)', () => {
    it('flips status to revoked so resolveKey -> null (401)', async () => {
      const k = await keys.generate(tenantA.accountId, { env: 'sandbox' });
      await keys.revoke(k.apiKeyId);
      expect((await repo.getKey(k.apiKeyId))?.status).toBe('revoked');
      expect(await registry.resolveKey(k.full)).toBeNull();
    });

    it('refuses to reactivate a revoked key', async () => {
      const k = await keys.generate(tenantA.accountId, { env: 'sandbox' });
      await keys.revoke(k.apiKeyId);
      await expect(keys.reactivate(k.apiKeyId)).rejects.toBeInstanceOf(ConflictException);
    });
  });

  describe('delete (hard-remove a revoked key — F-2 cleanup)', () => {
    it('hard-deletes a revoked key so it is gone from the repo', async () => {
      const k = await keys.generate(tenantA.accountId, { env: 'sandbox' });
      await keys.revoke(k.apiKeyId);
      await keys.delete(k.apiKeyId);
      expect(await repo.getKey(k.apiKeyId)).toBeNull();
    });

    it('refuses to delete an ACTIVE key (must revoke first)', async () => {
      const k = await keys.generate(tenantA.accountId, { env: 'sandbox' });
      await expect(keys.delete(k.apiKeyId)).rejects.toBeInstanceOf(ConflictException);
      // still present + active — not lost by mistake
      expect((await repo.getKey(k.apiKeyId))?.status).toBe('active');
    });

    it('refuses to delete a DISABLED key (must revoke first)', async () => {
      const k = await keys.generate(tenantA.accountId, { env: 'sandbox' });
      await keys.disable(k.apiKeyId);
      await expect(keys.delete(k.apiKeyId)).rejects.toBeInstanceOf(ConflictException);
      expect((await repo.getKey(k.apiKeyId))?.status).toBe('disabled');
    });
  });

  describe('disable / reactivate (reactivatable within cap)', () => {
    it('disable -> resolveKey null; reactivate within cap -> active', async () => {
      const k = await keys.generate(tenantA.accountId, { env: 'sandbox' });
      await keys.disable(k.apiKeyId);
      expect(await registry.resolveKey(k.full)).toBeNull();

      await keys.reactivate(k.apiKeyId);
      expect((await repo.getKey(k.apiKeyId))?.status).toBe('active');
      expect(await registry.resolveKey(k.full)).not.toBeNull();
    });

    it('refuses to reactivate when the account is already at cap', async () => {
      // base cap = 1; disable the only key, mint a fresh one to fill the cap, then reactivate must 409
      const first = await keys.generate(tenantB.accountId, { env: 'sandbox' });
      await keys.disable(first.apiKeyId);
      await keys.generate(tenantB.accountId, { env: 'sandbox' }); // fills the single cap slot
      await expect(keys.reactivate(first.apiKeyId)).rejects.toBeInstanceOf(ConflictException);
    });

    it('clamps a promoted key outputTier down to the account tier on reactivate (F-4 / T-09-09)', async () => {
      // full account mints a full-tier key, disables it, then downgrades to base.
      // Reactivating (drag-promote) must clamp the survivor's outputTier to base —
      // without the clamp a base account would serve standard/full-tier output.
      const k = await keys.generate(tenantA.accountId, { env: 'sandbox', outputTier: 'full' });
      await keys.disable(k.apiKeyId);
      await accounts.setSubscriptionTier(tenantA.accountId, 'base');
      await keys.reactivate(k.apiKeyId);
      const rec = await repo.getKey(k.apiKeyId);
      expect(rec?.status).toBe('active');
      expect(rec?.outputTier).toBe('base');
    });
  });

  describe('downgrade disables (not deletes) the excess oldest keys (D-16)', () => {
    it('full(3 active) -> base keeps the newest, disables the 2 oldest, clamps outputTier', async () => {
      const t0 = Date.now();
      const mk = async (offsetMs: number): Promise<string> => {
        const minted = registry.mintKey('sandbox');
        const apiKeyId = randomUUID();
        await repo.insertKey({
          displayPrefix: minted.displayPrefix,
          hash: minted.hash,
          accountId: tenantA.accountId,
          env: 'sandbox',
          outputTier: 'full',
          rateTier: 'full',
          apiKeyId,
          status: 'active',
          createdAt: new Date(t0 + offsetMs),
        });
        return apiKeyId;
      };
      const oldest = await mk(0);
      const middle = await mk(1000);
      const newest = await mk(2000);

      await accounts.setSubscriptionTier(tenantA.accountId, 'base');

      expect((await repo.getKey(newest))?.status).toBe('active');
      expect((await repo.getKey(middle))?.status).toBe('disabled');
      expect((await repo.getKey(oldest))?.status).toBe('disabled');
      // surviving key clamped to <= new account tier (base)
      expect((await repo.getKey(newest))?.outputTier).toBe('base');
      // none deleted
      expect(await repo.getKey(oldest)).not.toBeNull();
      expect(await repo.getKey(middle)).not.toBeNull();
      // account tier persisted
      expect((await repo.getAccount(tenantA.accountId))?.subscriptionTier).toBe('base');
    });
  });
});
