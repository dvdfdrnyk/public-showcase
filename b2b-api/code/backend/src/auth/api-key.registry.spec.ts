import { ExecutionContext, Logger, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { createHash } from 'node:crypto';
import { ApiKeyRegistry } from './api-key.registry';
import { ApiKeyGuard } from './api-key.guard';
import { PUBLIC_KEY } from './api-key.decorator';
import type { ApiKeyRepo, KeyRecord } from './key-repo.interface';

// Aligned with test/fixtures/roster.ts (tenantA = full, tenantB = base, at-cap).
// Inlined here so the src-rooted spec does not drag test/ into the tsc program.
const tenantA = { accountId: '11111111-1111-4111-8111-111111111111' };
const tenantB = { accountId: '22222222-2222-4222-8222-222222222222' };

/**
 * In-memory fake of the resolve-path slice of ApiKeyRepo (Prisma impl lands in
 * Plan 08). The registry only ever calls findByPrefix; seeded with real minted
 * keys so resolve exercises real hash-at-rest lookups.
 */
class InMemoryKeyRepo {
  // WR-06: a prefix can map to MULTIPLE records (displayPrefix is not @unique),
  // so store a list per prefix and return all matches.
  private byPrefix = new Map<string, KeyRecord[]>();

  seed(record: KeyRecord) {
    const list = this.byPrefix.get(record.displayPrefix) ?? [];
    list.push(record);
    this.byPrefix.set(record.displayPrefix, list);
  }

  async findByPrefix(displayPrefix: string): Promise<KeyRecord[]> {
    // WR-06: the registry now consumes ALL prefix matches (hash-compares each).
    return this.byPrefix.get(displayPrefix) ?? [];
  }

  /** Narrow to the ApiKeyRepo shape the registry depends on. */
  asRepo(): ApiKeyRepo {
    return this as unknown as ApiKeyRepo;
  }
}

describe('ApiKeyRegistry (hash-at-rest lookup + mint)', () => {
  let repo: InMemoryKeyRepo;
  let registry: ApiKeyRegistry;

  beforeEach(() => {
    repo = new InMemoryKeyRepo();
    registry = new ApiKeyRegistry(repo.asRepo());
  });

  describe('mintKey', () => {
    it('returns full=sk_sandbox_<body>, a 14-char display prefix, and a 64-hex sha256 hash', () => {
      const { full, displayPrefix, hash } = registry.mintKey('sandbox');
      expect(full).toMatch(/^sk_sandbox_[A-Za-z0-9\-_]+$/);
      expect(displayPrefix).toBe(full.slice(0, 14));
      expect(displayPrefix).toHaveLength(14);
      expect(hash).toMatch(/^[0-9a-f]{64}$/);
    });

    it('encodes env in the prefix for live keys', () => {
      const { full } = registry.mintKey('live');
      expect(full.startsWith('sk_live_')).toBe(true);
    });

    it('produces high-entropy, unique secrets across calls', () => {
      const a = registry.mintKey('sandbox');
      const b = registry.mintKey('sandbox');
      expect(a.full).not.toBe(b.full);
      expect(a.hash).not.toBe(b.hash);
      // base64url of 32 random bytes -> 43 chars after the sk_sandbox_ prefix
      expect(a.full.length).toBeGreaterThan('sk_sandbox_'.length + 40);
    });
  });

  describe('resolveKey', () => {
    function seedActiveKey(env: 'sandbox' | 'live', accountId: string) {
      const minted = registry.mintKey(env);
      repo.seed({
        displayPrefix: minted.displayPrefix,
        hash: minted.hash,
        accountId,
        env,
        outputTier: 'full',
        rateTier: 'full',
        apiKeyId: `key-${minted.displayPrefix}`,
        status: 'active',
      });
      return minted.full;
    }

    it('resolves a valid active key to the typed principal', async () => {
      const full = seedActiveKey('sandbox', tenantA.accountId);
      const principal = await registry.resolveKey(full);
      expect(principal).toEqual({
        accountId: tenantA.accountId,
        env: 'sandbox',
        outputTier: 'full',
        rateTier: 'full',
        apiKeyId: expect.stringContaining('key-'),
      });
    });

    it('returns null for an unknown key', async () => {
      const stray = registry.mintKey('sandbox').full;
      expect(await registry.resolveKey(stray)).toBeNull();
    });

    it('returns null for a revoked key (record remains, but not active)', async () => {
      const minted = registry.mintKey('sandbox');
      repo.seed({
        displayPrefix: minted.displayPrefix,
        hash: minted.hash,
        accountId: tenantB.accountId,
        env: 'sandbox',
        outputTier: 'base',
        rateTier: 'base',
        apiKeyId: 'key-revoked',
        status: 'revoked',
      });
      expect(await registry.resolveKey(minted.full)).toBeNull();
    });

    it('returns null for a disabled key (reactivatable record remains)', async () => {
      const minted = registry.mintKey('sandbox');
      repo.seed({
        displayPrefix: minted.displayPrefix,
        hash: minted.hash,
        accountId: tenantB.accountId,
        env: 'sandbox',
        outputTier: 'base',
        rateTier: 'base',
        apiKeyId: 'key-disabled',
        status: 'disabled',
      });
      expect(await registry.resolveKey(minted.full)).toBeNull();
    });

    it('returns null when the prefix collides but the hash differs (timingSafeEqual gate)', async () => {
      const real = registry.mintKey('sandbox');
      const impostor = registry.mintKey('sandbox');
      repo.seed({
        displayPrefix: real.displayPrefix,
        hash: real.hash,
        accountId: tenantA.accountId,
        env: 'sandbox',
        outputTier: 'full',
        rateTier: 'full',
        apiKeyId: 'key-real',
        status: 'active',
      });
      // present a forged full whose body differs (hash mismatch under same prefix)
      const forged = `${real.displayPrefix}${impostor.full.slice(14)}`;
      expect(await registry.resolveKey(forged)).toBeNull();
    });

    it('WR-06: resolves the correct key when two active keys SHARE a prefix', async () => {
      // Force a prefix collision: two distinct active keys with the SAME
      // displayPrefix but different hashes. Before the fix, findByPrefix returned
      // an arbitrary single row, so presenting the OTHER key's secret hit a hash
      // mismatch and spuriously 401'd a VALID key. Now the registry hash-compares
      // every candidate and resolves the right one.
      const keyOne = registry.mintKey('sandbox');
      const keyTwo = registry.mintKey('sandbox');
      const sharedPrefix = keyOne.displayPrefix;
      // keyTwo presented under the shared prefix (its body kept, so its hash holds).
      const keyTwoFull = `${sharedPrefix}${keyTwo.full.slice(14)}`;
      const keyTwoHash = createHash('sha256').update(keyTwoFull).digest('hex');

      repo.seed({
        displayPrefix: sharedPrefix,
        hash: keyOne.hash,
        accountId: tenantA.accountId,
        env: 'sandbox',
        outputTier: 'full',
        rateTier: 'full',
        apiKeyId: 'key-one',
        status: 'active',
      });
      repo.seed({
        displayPrefix: sharedPrefix, // SAME prefix, different hash
        hash: keyTwoHash,
        accountId: tenantB.accountId,
        env: 'sandbox',
        outputTier: 'base',
        rateTier: 'base',
        apiKeyId: 'key-two',
        status: 'active',
      });

      // Both keys resolve to THEIR OWN principal despite the shared prefix.
      const p1 = await registry.resolveKey(keyOne.full);
      const p2 = await registry.resolveKey(keyTwoFull);
      expect(p1?.apiKeyId).toBe('key-one');
      expect(p2?.apiKeyId).toBe('key-two');
    });

    it('returns null on null / malformed input', async () => {
      expect(await registry.resolveKey(null as unknown as string)).toBeNull();
      expect(await registry.resolveKey('')).toBeNull();
      expect(await registry.resolveKey('not-a-key')).toBeNull();
    });
  });

  describe('secret hygiene (T-09-08)', () => {
    it('never passes the raw secret body to any logger call', async () => {
      const spies = [
        jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined),
        jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined),
        jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined),
        jest.spyOn(Logger.prototype, 'debug').mockImplementation(() => undefined),
        jest.spyOn(Logger.prototype, 'verbose').mockImplementation(() => undefined),
      ];

      const minted = registry.mintKey('sandbox');
      repo.seed({
        displayPrefix: minted.displayPrefix,
        hash: minted.hash,
        accountId: tenantA.accountId,
        env: 'sandbox',
        outputTier: 'full',
        rateTier: 'full',
        apiKeyId: 'key-log',
        status: 'active',
      });
      await registry.resolveKey(minted.full);
      await registry.resolveKey('sk_sandbox_unknownbody');

      const secretBody = minted.full.slice('sk_sandbox_'.length);
      for (const spy of spies) {
        for (const call of spy.mock.calls) {
          const serialized = JSON.stringify(call);
          expect(serialized).not.toContain(secretBody);
          expect(serialized).not.toContain(minted.full);
        }
        spy.mockRestore();
      }
    });
  });
});

describe('ApiKeyGuard (resolve → principal-attach, 401, @Public)', () => {
  let repo: InMemoryKeyRepo;
  let registry: ApiKeyRegistry;
  let reflector: Reflector;
  let guard: ApiKeyGuard;

  beforeEach(() => {
    repo = new InMemoryKeyRepo();
    registry = new ApiKeyRegistry(repo.asRepo());
    reflector = new Reflector();
    guard = new ApiKeyGuard(registry, reflector);
  });

  function ctx(authorization?: string, isPublic = false, req: Record<string, unknown> = {}) {
    const request = { headers: { authorization }, ...req };
    jest.spyOn(reflector, 'getAllAndOverride').mockImplementation((key) =>
      key === PUBLIC_KEY ? isPublic : undefined,
    );
    return {
      request,
      ctx: {
        getHandler: () => undefined,
        getClass: () => undefined,
        switchToHttp: () => ({ getRequest: () => request }),
      } as unknown as ExecutionContext,
    };
  }

  it('returns true for @Public() routes without resolving a key', async () => {
    const { ctx: c } = ctx(undefined, true);
    await expect(guard.canActivate(c)).resolves.toBe(true);
  });

  it('throws 401 when the Authorization header is missing', async () => {
    const { ctx: c } = ctx(undefined, false);
    await expect(guard.canActivate(c)).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('throws 401 for an unknown key', async () => {
    const stray = registry.mintKey('sandbox').full;
    const { ctx: c } = ctx(`Bearer ${stray}`);
    await expect(guard.canActivate(c)).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('attaches the principal (account.{id,env} + apiKeyId + tiers) on a valid key', async () => {
    const minted = registry.mintKey('sandbox');
    repo.seed({
      displayPrefix: minted.displayPrefix,
      hash: minted.hash,
      accountId: tenantA.accountId,
      env: 'sandbox',
      outputTier: 'full',
      rateTier: 'standard',
      apiKeyId: 'key-guard',
      status: 'active',
    });
    const { ctx: c, request } = ctx(`Bearer ${minted.full}`);
    await expect(guard.canActivate(c)).resolves.toBe(true);
    expect(request).toMatchObject({
      account: { id: tenantA.accountId, env: 'sandbox' },
      apiKeyId: 'key-guard',
      outputTier: 'full',
      rateTier: 'standard',
    });
  });

  it('throws 401 for a revoked key (T-09-10)', async () => {
    const minted = registry.mintKey('live');
    repo.seed({
      displayPrefix: minted.displayPrefix,
      hash: minted.hash,
      accountId: tenantB.accountId,
      env: 'live',
      outputTier: 'base',
      rateTier: 'base',
      apiKeyId: 'key-revoked-guard',
      status: 'revoked',
    });
    const { ctx: c } = ctx(`Bearer ${minted.full}`);
    await expect(guard.canActivate(c)).rejects.toBeInstanceOf(UnauthorizedException);
  });
});
