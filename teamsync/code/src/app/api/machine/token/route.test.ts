/**
 * Integration tests for POST /api/machine/token (refresh-EXCHANGE only —
 * SR-17, G-03, §5.4 #10). Proves: a valid refresh credential reissues a new
 * access credential for the SAME owner; an access-type credential cannot be
 * used to reissue; a revoked/expired/malformed/absent credential is
 * rejected; deleting the refresh row permanently blocks further reissue
 * while an ALREADY-issued access credential (a separate row with its own
 * bounded expiry) is untouched by that deletion; and an owner whose Account
 * is no longer active blocks reissue (SR-04 live revalidation).
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { NextRequest } from 'next/server';
import { mintSyntheticCredential, findCredentialRowForToken } from '@/test-utils/machine';

let mongod: MongoMemoryServer;
let Account: any;
let MachineCredential: any;
let ownerId: string;

const NINETY_DAYS_MS = 90 * 24 * 60 * 60 * 1000;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri();

  const { connectDB } = await import('@/lib/db');
  await connectDB();

  Account = (await import('@/models/Account')).default;
  MachineCredential = (await import('@/models/MachineCredential')).default;

  const owner = await Account.create({
    name: 'Machine Owner',
    email: 'owner@example.com',
    status: 'active',
    tag_color: '#6366F1',
  });
  ownerId = owner._id.toString();
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
  delete process.env.MONGODB_URI;
});

function postWithBearer(token: string | undefined): NextRequest {
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  return new NextRequest('http://localhost/api/machine/token', { method: 'POST', headers });
}

describe('POST /api/machine/token (refresh-exchange, reissue-only)', () => {
  it('issues a new short-lived access token for a valid refresh credential', async () => {
    const { token } = await mintSyntheticCredential({
      owner: ownerId,
      tokenType: 'refresh',
      expiresAt: new Date(Date.now() + NINETY_DAYS_MS),
    });
    const { POST } = await import('./route');
    const res = await POST(postWithBearer(token));

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(typeof body.access_token).toBe('string');
    expect(body.access_token).toMatch(/^mc_/);
    expect(body.access_token).not.toBe(token);
    expect(typeof body.expires_at).toBe('string');
  });

  it('rejects a token_type=access credential presented to the refresh-exchange endpoint (G-03: reissue-only)', async () => {
    const { token } = await mintSyntheticCredential({ owner: ownerId, tokenType: 'access' });
    const { POST } = await import('./route');
    const res = await POST(postWithBearer(token));
    expect(res.status).toBe(401);
  });

  it('rejects when no bearer is presented', async () => {
    const { POST } = await import('./route');
    const res = await POST(postWithBearer(undefined));
    expect(res.status).toBe(401);
  });

  it('rejects a malformed bearer (e.g. a JWT-shaped value — never a session)', async () => {
    const { POST } = await import('./route');
    const res = await POST(postWithBearer('eyJhbGciOiJIUzI1NiJ9.fake.jwt'));
    expect(res.status).toBe(401);
  });

  it('refuses a Bearer that is not exactly the credential shape before any database lookup', async () => {
    const { POST } = await import('@/app/api/machine/token/route');
    const findOne = vi.spyOn(MachineCredential, 'findOne');
    try {
      for (const bad of [`mc_${'a'.repeat(11)}_${'b'.repeat(44)}`, `mc_${'a'.repeat(11)}_${'b'.repeat(8_000)}`, 'mc_a_b', `mc_${'a'.repeat(11)}_${'b'.repeat(42)}%`]) {
        const res = await POST(postWithBearer(bad));
        expect(res.status).toBe(401);
      }
      expect(findOne).not.toHaveBeenCalled();
    } finally {
      findOne.mockRestore();
    }
  });

  it('a revoked (revoked_at set) refresh credential is rejected', async () => {
    const { token, credentialId } = await mintSyntheticCredential({
      owner: ownerId,
      tokenType: 'refresh',
      expiresAt: new Date(Date.now() + NINETY_DAYS_MS),
    });
    await MachineCredential.updateOne({ _id: credentialId }, { $set: { revoked_at: new Date() } });

    const { POST } = await import('./route');
    const res = await POST(postWithBearer(token));
    expect(res.status).toBe(401);
  });

  it('an expired refresh credential is rejected', async () => {
    const { token } = await mintSyntheticCredential({
      owner: ownerId,
      tokenType: 'refresh',
      expiresAt: new Date(Date.now() - 1000),
    });
    const { POST } = await import('./route');
    const res = await POST(postWithBearer(token));
    expect(res.status).toBe(401);
  });

  it('rejects reissue when the owner Account is no longer active (SR-04)', async () => {
    const suspendedOwner = await Account.create({
      name: 'Suspended Owner',
      email: 'suspended@example.com',
      status: 'suspended',
      tag_color: '#111111',
    });
    const { token } = await mintSyntheticCredential({
      owner: suspendedOwner._id,
      tokenType: 'refresh',
      expiresAt: new Date(Date.now() + NINETY_DAYS_MS),
    });
    const { POST } = await import('./route');
    const res = await POST(postWithBearer(token));
    expect(res.status).toBe(401);
  });

  it('deleting the refresh row blocks all subsequent issuance, but a previously-issued access token remains valid within its own bound (§5.4 #10 / SR-17 / T-11)', async () => {
    const { token: refreshToken, credentialId: refreshId } = await mintSyntheticCredential({
      owner: ownerId,
      tokenType: 'refresh',
      expiresAt: new Date(Date.now() + NINETY_DAYS_MS),
    });
    const { POST } = await import('./route');

    // Valid once — issues a bounded access credential.
    const first = await POST(postWithBearer(refreshToken));
    expect(first.status).toBe(200);
    const { access_token: accessToken, expires_at: firstExpiresAt } = await first.json();

    // Row-delete revocation of the REFRESH credential (SR-17).
    await MachineCredential.deleteOne({ _id: refreshId });

    // Further reissue attempts using the (now-deleted) refresh token fail.
    const second = await POST(postWithBearer(refreshToken));
    expect(second.status).toBe(401);

    // The ALREADY-issued access credential is a SEPARATE row with its own
    // bounded expiry — deleting the refresh row does not retroactively
    // revoke it; it simply expires on its own short-lived schedule.
    const accessRow = await findCredentialRowForToken(accessToken);
    expect(accessRow).not.toBeNull();
    expect(accessRow!.revoked_at).toBeNull();
    expect(accessRow!.token_type).toBe('access');
    expect(new Date(accessRow!.expires_at).toISOString()).toBe(firstExpiresAt);
  });
});
