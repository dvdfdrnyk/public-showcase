import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { v4 as uuidv4 } from 'uuid';
import { makeAuthCookie } from '@/test-utils/auth';

// getAuthedUser (lib/auth.ts) reads the `token` cookie via next/headers'
// cookies(), which requires a live Next.js request context. Mock it so the
// cookie-replay test can drive the REAL getAuthedUser()/resolveUserFromToken()
// implementation with a synthetic machine token as the cookie value.
vi.mock('next/headers', () => ({
  cookies: vi.fn(),
}));

let mongod: MongoMemoryServer;
let Account: any;
let MachineCredentialModel: any;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri();
  process.env.JWT_SECRET = 'test-secret-machine-auth';

  const { connectDB } = await import('@/lib/db');
  await connectDB();

  Account = (await import('@/models/Account')).default;
  MachineCredentialModel = (await import('@/models/MachineCredential')).default;
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
  delete process.env.MONGODB_URI;
  delete process.env.JWT_SECRET;
});

async function makeActiveAccount() {
  return Account.create({
    name: 'Synthetic Machine Owner',
    email: `owner-${uuidv4()}@example.com`,
    status: 'active',
    tag_color: '#3B82F6',
  });
}

describe('machine-auth: cookie replay (§5.4 #1 / SR-01 / SR-02 / T-01)', () => {
  it('a valid synthetic machine token as a `token` cookie fails resolveUserFromToken', async () => {
    const owner = await makeActiveAccount();
    const { mintSyntheticCredential } = await import('@/test-utils/machine');
    const { token } = await mintSyntheticCredential({ owner: owner._id });

    const { resolveUserFromToken } = await import('@/lib/auth');
    const result = await resolveUserFromToken(token);
    expect(result).toBeNull();
  });

  it('a valid synthetic machine token as a `token` cookie fails getAuthedUser', async () => {
    const owner = await makeActiveAccount();
    const { mintSyntheticCredential } = await import('@/test-utils/machine');
    const { token } = await mintSyntheticCredential({ owner: owner._id });

    const { cookies } = await import('next/headers');
    (cookies as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      get: (name: string) => (name === 'token' ? { value: token } : undefined),
    });

    const { getAuthedUser } = await import('@/lib/auth');
    const result = await getAuthedUser();
    expect(result).toBeNull();
  });
});

describe('machine-auth: opaque format (§5.4 #2 / SR-01)', () => {
  it('parseBearer rejects a real human JWT cookie value', async () => {
    const owner = await makeActiveAccount();
    const { parseBearer } = await import('@/lib/machine-auth');

    const cookieValue = await makeAuthCookie(owner._id.toString());
    const jwt = cookieValue.replace(/^token=/, '');

    expect(parseBearer(jwt)).toBeNull();
  });

  it('parseBearer rejects empty, undefined, and malformed input', async () => {
    const { parseBearer } = await import('@/lib/machine-auth');
    expect(parseBearer(undefined)).toBeNull();
    expect(parseBearer('')).toBeNull();
    expect(parseBearer('not-a-machine-token')).toBeNull();
    expect(parseBearer('mc_tooshort')).toBeNull();
  });

  it("parseBearer accepts exactly mintSecret's shape: mc_, 11 base64url, _, 43 base64url (58 in all)", async () => {
    const { parseBearer, mintSecret } = await import('@/lib/machine-auth');
    for (let i = 0; i < 20; i++) {
      const { token, selector, verifier } = mintSecret();
      expect(token).toMatch(/^mc_[A-Za-z0-9_-]{11}_[A-Za-z0-9_-]{43}$/);
      expect(parseBearer(token)).toEqual({ selector, verifier });
    }
    const sel = 'A_b-C0d1E2f';
    const ver = 'x'.repeat(43);
    expect(parseBearer(`mc_${sel}_${ver}`)).toEqual({ selector: sel, verifier: ver });
    for (const bad of [
      `mc_${sel}_${ver}x`, // one character too long
      `mc_${sel}_${ver.slice(1)}`, // one too short
      `mc_${sel.slice(1)}_${ver}x`, // selector one short
      `mc_${sel}-${ver}`, // wrong separator
      `MC_${sel}_${ver}`, // wrong prefix
      `mc_${sel}_${'x'.repeat(42)}=`, // padding
      `mc_${sel}_${'x'.repeat(42)}.`, // outside base64url
      `mc_${sel}_${'x'.repeat(42)}\u00e9`, // non-ASCII
      ` mc_${sel}_${ver}`, // leading space
      `mc_${sel}_${ver}\n`, // trailing newline
      `mc_${sel}_${'x'.repeat(16_000)}`, // a header-sized verifier
    ]) {
      expect(parseBearer(bad), JSON.stringify(bad.slice(0, 70))).toBeNull();
    }
  });

  it('resolveMachineCaller refuses a malformed Bearer before any database lookup', async () => {
    const { resolveMachineCaller } = await import('@/lib/machine-auth');
    const findOne = vi.spyOn(MachineCredentialModel, 'findOne');
    try {
      for (const bad of ['mc_tooshort', `mc_${'a'.repeat(11)}_${'b'.repeat(44)}`, `mc_${'a'.repeat(11)}_${'b'.repeat(16_000)}`, 'Bearer junk']) {
        expect(await resolveMachineCaller(bad)).toBeNull();
      }
      expect(findOne).not.toHaveBeenCalled();
      // A well-shaped token does reach the lookup (and finds nothing).
      expect(await resolveMachineCaller(`mc_${'a'.repeat(11)}_${'b'.repeat(43)}`)).toBeNull();
      expect(findOne).toHaveBeenCalledTimes(1);
    } finally {
      findOne.mockRestore();
    }
  });

  it('resolveMachineCaller resolves the live owner Account for a valid token', async () => {
    const owner = await makeActiveAccount();
    const { mintSyntheticCredential } = await import('@/test-utils/machine');
    const { token } = await mintSyntheticCredential({ owner: owner._id });

    const { resolveMachineCaller } = await import('@/lib/machine-auth');
    const result = await resolveMachineCaller(token);

    expect(result).not.toBeNull();
    expect(result!.caller._id.toString()).toBe(owner._id.toString());
    expect(result!.caller.status).toBe('active');
  });

  it('resolveMachineCaller rejects an unknown selector and a tampered verifier', async () => {
    const owner = await makeActiveAccount();
    const { mintSyntheticCredential } = await import('@/test-utils/machine');
    const { token } = await mintSyntheticCredential({ owner: owner._id });

    const { resolveMachineCaller } = await import('@/lib/machine-auth');

    // Unknown selector entirely (no such credential row).
    expect(await resolveMachineCaller('mc_00000000000_' + 'a'.repeat(43))).toBeNull();

    // Same selector, tampered verifier — must fail the constant-time compare.
    const tampered = token.slice(0, -1) + (token.endsWith('A') ? 'B' : 'A');
    expect(await resolveMachineCaller(tampered)).toBeNull();
  });
});

describe('machine-auth: live owner revalidation (§5.4 #2 / SR-04 / T-02)', () => {
  it('returns null once the owner transitions to pending', async () => {
    const owner = await makeActiveAccount();
    const { mintSyntheticCredential } = await import('@/test-utils/machine');
    const { token } = await mintSyntheticCredential({ owner: owner._id });
    const { resolveMachineCaller } = await import('@/lib/machine-auth');

    expect(await resolveMachineCaller(token)).not.toBeNull();

    await Account.updateOne({ _id: owner._id }, { $set: { status: 'pending' } });
    expect(await resolveMachineCaller(token)).toBeNull();
  });

  it('returns null for a suspended owner', async () => {
    const owner = await makeActiveAccount();
    const { mintSyntheticCredential } = await import('@/test-utils/machine');
    const { token } = await mintSyntheticCredential({ owner: owner._id });
    const { resolveMachineCaller } = await import('@/lib/machine-auth');

    await Account.updateOne({ _id: owner._id }, { $set: { status: 'suspended' } });
    expect(await resolveMachineCaller(token)).toBeNull();
  });

  it('returns null for a denied owner', async () => {
    const owner = await makeActiveAccount();
    const { mintSyntheticCredential } = await import('@/test-utils/machine');
    const { token } = await mintSyntheticCredential({ owner: owner._id });
    const { resolveMachineCaller } = await import('@/lib/machine-auth');

    await Account.updateOne({ _id: owner._id }, { $set: { status: 'denied' } });
    expect(await resolveMachineCaller(token)).toBeNull();
  });

  it('returns null when the owner Account no longer exists', async () => {
    const owner = await makeActiveAccount();
    const { mintSyntheticCredential } = await import('@/test-utils/machine');
    const { token } = await mintSyntheticCredential({ owner: owner._id });
    const { resolveMachineCaller } = await import('@/lib/machine-auth');

    await Account.deleteOne({ _id: owner._id });
    expect(await resolveMachineCaller(token)).toBeNull();
  });
});

describe('machine-auth: revoked / expired credentials', () => {
  it('returns null for a revoked credential', async () => {
    const owner = await makeActiveAccount();
    const { mintSyntheticCredential } = await import('@/test-utils/machine');
    const { token, credentialId } = await mintSyntheticCredential({ owner: owner._id });

    await MachineCredentialModel.updateOne(
      { _id: credentialId },
      { $set: { revoked_at: new Date() } },
    );

    const { resolveMachineCaller } = await import('@/lib/machine-auth');
    expect(await resolveMachineCaller(token)).toBeNull();
  });

  it('returns null for an already-expired credential', async () => {
    const owner = await makeActiveAccount();
    const { mintSyntheticCredential } = await import('@/test-utils/machine');
    const { token } = await mintSyntheticCredential({
      owner: owner._id,
      expiresAt: new Date(Date.now() - 1000),
    });

    const { resolveMachineCaller } = await import('@/lib/machine-auth');
    expect(await resolveMachineCaller(token)).toBeNull();
  });
});

describe('machine-auth: only access credentials are Bearers (SR-17)', () => {
  it('refuses a refresh credential presented as an access token', async () => {
    const owner = await makeActiveAccount();
    const { mintSyntheticCredential } = await import('@/test-utils/machine');
    const { token } = await mintSyntheticCredential({
      owner: owner._id,
      tokenType: 'refresh',
      expiresAt: new Date(Date.now() + 90 * 24 * 3600 * 1000),
    });
    const { resolveMachineCaller } = await import('@/lib/machine-auth');
    expect(await resolveMachineCaller(token)).toBeNull();
  });
});

describe('machine-auth: no-op on missing bearer', () => {
  it('resolveMachineCaller(undefined) returns null', async () => {
    const { resolveMachineCaller } = await import('@/lib/machine-auth');
    expect(await resolveMachineCaller(undefined)).toBeNull();
  });
});
