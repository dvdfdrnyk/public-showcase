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
  process.env.JWT_SECRET = 'test-secret-accounts-list';

  const { connectDB } = await import('@/lib/db');
  await connectDB();

  Account = (await import('@/models/Account')).default;

  const alice = await Account.create({
    name: 'Alice',
    email: 'alice@example.com',
    status: 'active',
    tag_color: '#3B82F6',
    password_hash: 'bcrypt$fake-hash',
    github_oauth_token_enc: 'enc:fake-access-token',
    github_oauth_refresh_token_enc: 'enc:fake-refresh-token',
  });
  await Account.create([
    { name: 'Bob', email: 'bob@example.com', status: 'active', tag_color: '#10B981' },
    { name: 'Carol', email: 'carol@example.com', status: 'active', tag_color: '#F59E0B' },
  ]);
  testCookie = await makeAuthCookie(alice._id.toString());
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
  delete process.env.MONGODB_URI;
  delete process.env.JWT_SECRET;
});

describe('GET /api/accounts', () => {
  it('returns all account documents', async () => {
    const { GET } = await import('@/app/api/accounts/route');
    const req = new NextRequest('http://localhost/api/accounts', {
      method: 'GET',
      headers: { Cookie: testCookie },
    });
    const res = await GET(req, { params: Promise.resolve({}) });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.accounts).toHaveLength(3);
  });

  it('does not return secret-bearing fields in any account', async () => {
    const { GET } = await import('@/app/api/accounts/route');
    const req = new NextRequest('http://localhost/api/accounts', {
      method: 'GET',
      headers: { Cookie: testCookie },
    });
    const res = await GET(req, { params: Promise.resolve({}) });
    const body = await res.json();
    for (const account of body.accounts) {
      expect(account.token).toBeUndefined();
      expect(account.password_hash).toBeUndefined();
      expect(account.github_oauth_token_enc).toBeUndefined();
      expect(account.github_oauth_refresh_token_enc).toBeUndefined();
    }
  });

  it('projects only the roster display fields (drops self-only + secret fields)', async () => {
    // v2.0.7 perf-leftovers item 5: getAllAccounts went from a negative
    // projection (strip 3 secrets, ship everything else) to an explicit positive
    // projection of only what list consumers render. Guard both halves: the
    // rendered fields survive, the heavy self-only fields do not.
    const { GET } = await import('@/app/api/accounts/route');
    const req = new NextRequest('http://localhost/api/accounts', {
      method: 'GET',
      headers: { Cookie: testCookie },
    });
    const res = await GET(req, { params: Promise.resolve({}) });
    const body = await res.json();

    const alice = body.accounts.find((a: any) => a.email === 'alice@example.com');
    expect(alice).toBeDefined();
    // Fields the roster consumers actually render (TeamPage / settings / mention
    // picker / assignee picker) must all be present.
    expect(alice.name).toBe('Alice');
    expect(alice.email).toBe('alice@example.com');
    expect(alice.status).toBe('active');
    expect(alice.tag_color).toBe('#3B82F6');
    expect(alice).toHaveProperty('role');
    expect(alice).toHaveProperty('working_on_today');
    expect(alice).toHaveProperty('pinned_projects');
    expect(alice).toHaveProperty('github_login');
    expect(alice).toHaveProperty('github_avatar_url');
    expect(alice).toHaveProperty('avatar_url');

    // Self-only / non-display fields must NOT be shipped to every signed-in
    // client on the roster (they load from /api/auth/me or /api/accounts/[id]).
    for (const account of body.accounts) {
      expect(account.notification_preferences).toBeUndefined();
      expect(account.preload_prefs).toBeUndefined();
      expect(account.followed_projects).toBeUndefined();
      expect(account.active_projects).toBeUndefined();
      expect(account.unread_count).toBeUndefined();
      expect(account.view_preference).toBeUndefined();
    }
  });

  it('returns 401 when no auth token provided', async () => {
    const { GET } = await import('@/app/api/accounts/route');
    const req = new NextRequest('http://localhost/api/accounts', { method: 'GET' });
    const res = await GET(req, { params: Promise.resolve({}) });
    expect(res.status).toBe(401);
  });
});
