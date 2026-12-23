import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { NextRequest } from 'next/server';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

let mongod: MongoMemoryServer;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri();
  process.env.JWT_SECRET = 'test-jwt-secret';
  process.env.JWT_EXPIRY = '24h';
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
  delete process.env.MONGODB_URI;
  delete process.env.JWT_SECRET;
  delete process.env.JWT_EXPIRY;
});

describe('POST /api/auth/github/unlink (Plan 10-03 T4 — D-NEW-3 + D-10)', () => {
  it.todo('requires withAuth (401 without token)');
  it.todo(
    'clears github_id, github_login, github_oauth_token_enc, github_oauth_refresh_token_enc, github_avatar_url on Account (D-NEW-3 clears BOTH tokens)',
  );
  it.todo('adds current jti to RevokedToken with correct expires_at');

  it('keeps github_id so the same GitHub user can sign back in (no lockout)', async () => {
    const { connectDB } = await import('@/lib/db');
    await connectDB();
    const Account = (await import('@/models/Account')).default;
    const { makeAuthCookie } = await import('@/test-utils/auth');
    const { findOrClaimV1Account } = await import('@/lib/github-app');

    const account = await Account.create({
      name: 'Unlinker',
      email: 'unlinker@example.com',
      status: 'active',
      github_id: 424242,
      github_login: 'unlinker',
      github_avatar_url: 'https://avatars.githubusercontent.com/u/424242',
      github_oauth_token_enc: 'enc-access',
      github_oauth_refresh_token_enc: 'enc-refresh',
    });

    const { POST } = await import('./route');
    const res = await POST(
      new NextRequest('http://localhost/api/auth/github/unlink', {
        method: 'POST',
        headers: { Cookie: await makeAuthCookie(String(account._id)) },
      }),
      { params: Promise.resolve({}) },
    );
    expect(res.status).toBe(200);

    const after = await Account.findById(account._id)
      .select('+github_oauth_token_enc +github_oauth_refresh_token_enc')
      .lean<Record<string, unknown>>();
    expect(after?.github_id).toBe(424242);
    expect(after?.github_login).toBeUndefined();
    expect(after?.github_avatar_url).toBeUndefined();
    expect(after?.github_oauth_token_enc).toBeUndefined();
    expect(after?.github_oauth_refresh_token_enc).toBeUndefined();

    // The next sign-in by the same GitHub user re-attaches to the same account
    // instead of creating a second one with the same email (unique index).
    const signIn = await findOrClaimV1Account({
      github_id: 424242,
      github_login: 'unlinker',
      email: 'unlinker@example.com',
      avatar_url: null,
      access_token_enc: 'enc-access-2',
      refresh_token_enc: 'enc-refresh-2',
    });
    expect(String(signIn.account._id)).toBe(String(account._id));
    expect(signIn.is_new).toBe(false);
    expect(await Account.countDocuments({ email: 'unlinker@example.com' })).toBe(1);
  });
  it.todo('clears the token cookie (Set-Cookie with maxAge 0)');
  it.todo('emits oauth_unlink audit row with success:true (D-10)');
  it.todo('does NOT wrap recordAudit in try/catch (D-NEW-7)');
});
