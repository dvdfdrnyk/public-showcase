// Wave-0 RED stub turned GREEN by Plan 03 (API-key lifecycle).
// See 09-VALIDATION.md test map (Req 5, T-09-07/08/09/10). End-to-end across
// the registry (hash-at-rest), the keys service (lifecycle + cap) and the
// accounts service (tier + downgrade-disable), all against an in-memory repo.
import { ConflictException, Logger } from '@nestjs/common';
import { ApiKeyRegistry } from './api-key.registry';
import type { AccountRecord, ApiKeyRepo, KeyRecord } from './key-repo.interface';
import type { Tier } from './api-key.decorator';
import { AccountsService } from '../accounts/accounts.service';
import { KeysService } from '../keys/keys.service';

class InMemoryRepo implements Required<ApiKeyRepo> {
  keys = new Map<string, KeyRecord>();
  accounts = new Map<string, AccountRecord>();
  seedAccount(accountId: string, tier: Tier) {
    this.accounts.set(accountId, { accountId, subscriptionTier: tier });
  }
  async findByPrefix(p: string) {
    // WR-06: return ALL rows sharing the prefix (the registry hash-compares each).
    // Like PrismaKeyRepo, join in the owning account's tier (the resolve-time ceiling).
    return [...this.keys.values()]
      .filter((k) => k.displayPrefix === p)
      .map((k) => ({ ...k, accountTier: this.accounts.get(k.accountId)?.subscriptionTier }));
  }
  async insertKey(r: KeyRecord) {
    this.keys.set(r.apiKeyId, r);
  }
  async setKeyStatus(id: string, status: KeyRecord['status']) {
    const k = this.keys.get(id);
    if (k) k.status = status;
  }
  async deleteKey(id: string) {
    this.keys.delete(id);
  }
  async setKeyGrace(id: string, g: Date | null) {
    const k = this.keys.get(id);
    if (k) k.graceUntil = g;
  }
  async setRotatedTo(id: string, rotatedToId: string) {
    const k = this.keys.get(id);
    if (k) k.rotatedToId = rotatedToId;
  }
  async setLastRotated(id: string, lastRotatedAt: Date) {
    const k = this.keys.get(id);
    if (k) k.lastRotatedAt = lastRotatedAt;
  }
  async setKeyOutputTier(id: string, t: Tier) {
    const k = this.keys.get(id);
    if (k) k.outputTier = t;
  }
  async setKeyRateTier(id: string, t: Tier) {
    const k = this.keys.get(id);
    if (k) k.rateTier = t;
  }
  async listActiveKeys(accountId: string) {
    return [...this.keys.values()]
      .filter((k) => k.accountId === accountId && k.status === 'active')
      .sort((a, b) => (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0));
  }
  async countActive(accountId: string) {
    return (await this.listActiveKeys(accountId)).length;
  }
  async getKey(id: string) {
    return this.keys.get(id) ?? null;
  }
  async getAccount(id: string) {
    return this.accounts.get(id) ?? null;
  }
  async setAccountTier(id: string, t: Tier) {
    const a = this.accounts.get(id);
    if (a) a.subscriptionTier = t;
  }
}

const ACME = '11111111-1111-4111-8111-111111111111'; // full
const BEACON = '22222222-2222-4222-8222-222222222222'; // base

describe('API key lifecycle [Plan 03]', () => {
  let repo: InMemoryRepo;
  let registry: ApiKeyRegistry;
  let accounts: AccountsService;
  let keys: KeysService;

  beforeEach(() => {
    repo = new InMemoryRepo();
    registry = new ApiKeyRegistry(repo);
    accounts = new AccountsService(repo);
    keys = new KeysService(registry, repo, accounts);
    repo.seedAccount(ACME, 'full');
    repo.seedAccount(BEACON, 'base');
  });

  it('hash-at-rest (sha256 + timingSafeEqual); secret shown once, never logged', async () => {
    const spies = [
      jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined),
      jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined),
      jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined),
    ];
    const minted = await keys.generate(ACME, { env: 'sandbox' });
    const stored = await repo.getKey(minted.apiKeyId);
    expect(stored?.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(stored)).not.toContain(minted.full); // secret never persisted
    // resolves via the hashed lookup (sha256 + timingSafeEqual)
    expect(await registry.resolveKey(minted.full)).not.toBeNull();
    const body = minted.full.slice('sk_sandbox_'.length);
    for (const spy of spies) {
      for (const call of spy.mock.calls) {
        expect(JSON.stringify(call)).not.toContain(body);
      }
      spy.mockRestore();
    }
  });

  it('unknown / revoked / disabled key → 401 (resolveKey → null)', async () => {
    expect(await registry.resolveKey('sk_sandbox_unknown')).toBeNull();
    const k = await keys.generate(ACME, { env: 'sandbox' });
    await keys.revoke(k.apiKeyId);
    expect(await registry.resolveKey(k.full)).toBeNull();
    const d = await keys.generate(ACME, { env: 'sandbox' });
    await keys.disable(d.apiKeyId);
    expect(await registry.resolveKey(d.full)).toBeNull();
  });

  it('cap 1/5/23 by subscription tier; downgrade disables (not deletes)', async () => {
    expect(accounts.capFor('base')).toBe(1);
    expect(accounts.capFor('standard')).toBe(5);
    expect(accounts.capFor('full')).toBe(23);

    // base account at cap (1) → second mint 409
    await keys.generate(BEACON, { env: 'sandbox' });
    await expect(keys.generate(BEACON, { env: 'sandbox' })).rejects.toBeInstanceOf(
      ConflictException,
    );

    // full account with 2 keys → downgrade to base keeps newest, disables oldest, none deleted
    const oldKey = await keys.generate(ACME, { env: 'sandbox' });
    await new Promise((r) => setTimeout(r, 5));
    const newKey = await keys.generate(ACME, { env: 'sandbox' });
    await accounts.setSubscriptionTier(ACME, 'base');
    expect((await repo.getKey(newKey.apiKeyId))?.status).toBe('active');
    expect((await repo.getKey(oldKey.apiKeyId))?.status).toBe('disabled');
    expect(await repo.getKey(oldKey.apiKeyId)).not.toBeNull(); // disabled, not deleted
  });

  it('rotate = new key + grace window; revoke = immediate 401', async () => {
    const original = await keys.generate(ACME, { env: 'sandbox' });
    const rotated = await keys.rotate(original.apiKeyId);
    expect(rotated.full).not.toBe(original.full);
    const old = await repo.getKey(original.apiKeyId);
    expect(old?.status).toBe('active'); // still honored during grace
    expect(old?.graceUntil).toBeInstanceOf(Date);

    await keys.revoke(rotated.apiKeyId);
    expect(await registry.resolveKey(rotated.full)).toBeNull(); // immediate 401
  });

  it('CR-02: rotated key stops resolving once the grace window lapses', async () => {
    const original = await keys.generate(ACME, { env: 'sandbox' });
    await keys.rotate(original.apiKeyId);

    // Within grace (future graceUntil, set by rotate) the old key still resolves.
    expect(await registry.resolveKey(original.full)).not.toBeNull();

    // Force the grace deadline into the PAST — the rotated-out secret must now be
    // rejected (it previously stayed valid forever; the grace window was a no-op).
    await repo.setKeyGrace(original.apiKeyId, new Date(Date.now() - 1));
    expect(await registry.resolveKey(original.full)).toBeNull();

    // A still-active key with NO graceUntil is unaffected by the gate.
    const fresh = await keys.generate(ACME, { env: 'sandbox' });
    expect(await registry.resolveKey(fresh.full)).not.toBeNull();
  });
});

describe('API key tier ceiling and rotation limits (security review)', () => {
  let repo: InMemoryRepo;
  let registry: ApiKeyRegistry;
  let accounts: AccountsService;
  let keys: KeysService;

  beforeEach(() => {
    repo = new InMemoryRepo();
    registry = new ApiKeyRegistry(repo);
    accounts = new AccountsService(repo);
    keys = new KeysService(registry, repo, accounts);
    repo.seedAccount(ACME, 'full');
    repo.seedAccount(BEACON, 'base');
  });

  it('a downgrade clamps the rate tier as well as the output tier of the surviving key', async () => {
    const k = await keys.generate(ACME, { env: 'sandbox', outputTier: 'full', rateTier: 'full' });
    await accounts.setSubscriptionTier(ACME, 'base');
    const stored = await repo.getKey(k.apiKeyId);
    expect(stored?.outputTier).toBe('base');
    expect(stored?.rateTier).toBe('base');
    const principal = await registry.resolveKey(k.full);
    expect(principal).toMatchObject({ outputTier: 'base', rateTier: 'base' });
  });

  it('resolveKey holds a stale key row to the account tier (no above-tier output or limits)', async () => {
    const k = await keys.generate(BEACON, { env: 'sandbox' });
    // Simulate a row that still carries a higher tier than the account pays for.
    await repo.setKeyOutputTier(k.apiKeyId, 'full');
    await repo.setKeyRateTier(k.apiKeyId, 'full');
    const principal = await registry.resolveKey(k.full);
    expect(principal).toMatchObject({ outputTier: 'base', rateTier: 'base' });
  });

  it('rotate refuses a revoked key, a disabled key and a key already rotated (409)', async () => {
    const revoked = await keys.generate(ACME, { env: 'sandbox' });
    await keys.revoke(revoked.apiKeyId);
    await expect(keys.rotate(revoked.apiKeyId)).rejects.toBeInstanceOf(ConflictException);

    const disabled = await keys.generate(ACME, { env: 'sandbox' });
    await keys.disable(disabled.apiKeyId);
    await expect(keys.rotate(disabled.apiKeyId)).rejects.toBeInstanceOf(ConflictException);

    const once = await keys.generate(ACME, { env: 'sandbox' });
    await keys.rotate(once.apiKeyId);
    await expect(keys.rotate(once.apiKeyId)).rejects.toBeInstanceOf(ConflictException);
  });

  it('rotate cannot mint keys past the cap: repeated rotation of one key is refused', async () => {
    const k = await keys.generate(BEACON, { env: 'sandbox' }); // base: cap 1
    await keys.rotate(k.apiKeyId);
    for (let i = 0; i < 3; i += 1) {
      await expect(keys.rotate(k.apiKeyId)).rejects.toBeInstanceOf(ConflictException);
    }
    // One replacement plus the old key in grace: never more than that.
    expect(await repo.countActive(BEACON)).toBe(2);
  });

  it('a key disabled by a downgrade cannot come back at its old tier through rotate', async () => {
    const older = await keys.generate(ACME, { env: 'sandbox', outputTier: 'full', rateTier: 'full' });
    await new Promise((r) => setTimeout(r, 5));
    await keys.generate(ACME, { env: 'sandbox', outputTier: 'full', rateTier: 'full' });
    await accounts.setSubscriptionTier(ACME, 'base'); // keeps the newest, disables `older`
    expect((await repo.getKey(older.apiKeyId))?.status).toBe('disabled');
    await expect(keys.rotate(older.apiKeyId)).rejects.toBeInstanceOf(ConflictException);
  });

  it("rotate gives the replacement the account's current tier, not the old key's", async () => {
    const k = await keys.generate(ACME, { env: 'sandbox', outputTier: 'full', rateTier: 'full' });
    await repo.setAccountTier(ACME, 'standard'); // the row is not clamped here on purpose
    const minted = await keys.rotate(k.apiKeyId);
    expect(minted.outputTier).toBe('standard');
    expect(minted.rateTier).toBe('standard');
  });

  it('rotating a replacement ends the grace window of the key it replaced', async () => {
    const first = await keys.generate(ACME, { env: 'sandbox' });
    const second = await keys.rotate(first.apiKeyId);
    expect(await registry.resolveKey(first.full)).not.toBeNull(); // in grace
    const third = await keys.rotate(second.apiKeyId);
    expect(await registry.resolveKey(first.full)).toBeNull(); // grace ended
    expect(await registry.resolveKey(second.full)).not.toBeNull(); // now the one in grace
    expect(await registry.resolveKey(third.full)).not.toBeNull();
  });

  it('reactivate clamps the rate tier of a key disabled before a downgrade', async () => {
    const k = await keys.generate(ACME, { env: 'sandbox', outputTier: 'full', rateTier: 'full' });
    await keys.disable(k.apiKeyId);
    await accounts.setSubscriptionTier(ACME, 'standard');
    await keys.reactivate(k.apiKeyId);
    const stored = await repo.getKey(k.apiKeyId);
    expect(stored?.outputTier).toBe('standard');
    expect(stored?.rateTier).toBe('standard');
  });
});
