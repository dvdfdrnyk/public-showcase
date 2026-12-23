/**
 * Integration tests for GET /api/machine/accounts (§5.4 #4/#6, SR-06/SR-10/
 * SR-11). Route-level proof mirroring `code/src/lib/machine-projection.test.ts`
 * (the lib-level proof) — this file proves the SAME guarantees hold end to
 * end through the actual `withAuth(GET)` HTTP handler, not just the
 * underlying `getMachineRoster()` function.
 *
 * The `withAuth` machine (Bearer) branch does not exist yet (plan 21-07)
 * — a Bearer request 401s until then, per this plan's objective note — so
 * this test drives the route through the EXISTING human cookie path
 * (`makeAuthCookie`), exactly like every other route test in this codebase.
 * The route's own business logic (source data exclusively from
 * `getMachineRoster()`) is identical regardless of which `withAuth` branch
 * resolves the caller.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { NextRequest } from 'next/server';
import { makeAuthCookie } from '@/test-utils/auth';

let mongod: MongoMemoryServer;
let Account: any;
let testCookie: string;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri();
  process.env.JWT_SECRET = 'test-secret-machine-accounts';

  const { connectDB } = await import('@/lib/db');
  await connectDB();

  Account = (await import('@/models/Account')).default;

  const caller = await Account.create({
    name: 'Machine Caller',
    email: 'caller@example.com',
    status: 'active',
    tag_color: '#6366F1',
  });
  testCookie = await makeAuthCookie(caller._id.toString());

  await Account.create({
    name: 'Alice (opted-in)',
    email: 'alice@example.com',
    status: 'active',
    tag_color: '#3B82F6',
    github_login: 'alice-gh',
    machine_access_opt_in: true,
    password_hash: 'bcrypt$fake-hash-alice',
    github_oauth_token_enc: 'enc:fake-access-token-alice',
    github_oauth_refresh_token_enc: 'enc:fake-refresh-token-alice',
  });

  await Account.create({
    name: 'Bob (explicitly opted-out)',
    email: 'bob@example.com',
    status: 'active',
    tag_color: '#10B981',
    github_login: 'bob-gh',
    machine_access_opt_in: false,
    password_hash: 'bcrypt$fake-hash-bob',
    github_oauth_token_enc: 'enc:fake-access-token-bob',
    github_oauth_refresh_token_enc: 'enc:fake-refresh-token-bob',
  });

  // Raw driver insert — bypasses Mongoose's create()-time schema default, so
  // machine_access_opt_in is genuinely ABSENT (pre-existing-document
  // simulation), same technique as machine-projection.test.ts.
  await mongoose.connection.collection('accounts').insertOne({
    name: 'Carol (field absent)',
    email: 'carol@example.com',
    status: 'active',
    role: 'member',
    tag_color: '#F59E0B',
    github_login: 'carol-gh',
    password_hash: 'bcrypt$fake-hash-carol',
    github_oauth_token_enc: 'enc:fake-access-token-carol',
    github_oauth_refresh_token_enc: 'enc:fake-refresh-token-carol',
  });
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
  delete process.env.MONGODB_URI;
  delete process.env.JWT_SECRET;
});

async function call(): Promise<Response> {
  const { GET } = await import('./route');
  const req = new NextRequest('http://localhost/api/machine/accounts', {
    method: 'GET',
    headers: { Cookie: testCookie },
  });
  return GET(req, { params: Promise.resolve({}) });
}

describe('GET /api/machine/accounts', () => {
  it('returns every non-system account', async () => {
    const res = await call();
    expect(res.status).toBe(200);
    const body = await res.json();
    // caller + Alice + Bob + Carol = 4
    expect(body.accounts).toHaveLength(4);
  });

  it('never returns the OAuth token blobs or the password-hash field, for any account (§5.4 #4, SR-06/T-04)', async () => {
    const res = await call();
    const body = await res.json();
    for (const account of body.accounts) {
      expect(account.password_hash).toBeUndefined();
      expect(account.github_oauth_token_enc).toBeUndefined();
      expect(account.github_oauth_refresh_token_enc).toBeUndefined();
      expect(account.token).toBeUndefined();
    }
  });

  it('returns email + github_login only for the opted-in account (§5.4 #6, SR-10/T-07)', async () => {
    const res = await call();
    const body = await res.json();
    const alice = body.accounts.find((a: any) => a.name === 'Alice (opted-in)');
    const bob = body.accounts.find((a: any) => a.name === 'Bob (explicitly opted-out)');
    const carol = body.accounts.find((a: any) => a.name === 'Carol (field absent)');
    expect(alice).toBeDefined();
    expect(bob).toBeDefined();
    expect(carol).toBeDefined();

    expect(alice.email).toBe('alice@example.com');
    expect(alice.github_login).toBe('alice-gh');

    // Explicitly opted-out AND field-absent are both gated off identically —
    // no positive backfill (SR-10/G-10).
    expect(bob.email).toBeUndefined();
    expect(bob.github_login).toBeUndefined();
    expect(carol.email).toBeUndefined();
    expect(carol.github_login).toBeUndefined();
  });

  it('returns 401 when no auth token is provided', async () => {
    const { GET } = await import('./route');
    const req = new NextRequest('http://localhost/api/machine/accounts', { method: 'GET' });
    const res = await GET(req, { params: Promise.resolve({}) });
    expect(res.status).toBe(401);
  });
});
