/**
 * Host approval, end to end: GitHub sign-in → pending → host approves or denies
 * → the member signs in (or is refused). Real database, real callback, real
 * host status route and real withAuth; only the four GitHub calls are stubbed.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { NextRequest } from 'next/server';
import { SignJWT } from 'jose';

let currentGitHubUser = { id: 0, login: '', email: '' };

vi.mock('@/lib/github-app', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/github-app')>();
  return {
    ...actual,
    exchangeCodeForToken: vi.fn(async () => ({ access_token: 'gho_test', refresh_token: 'ghr_test' })),
    verifyOrgMembership: vi.fn(async () => true),
    getPrimaryVerifiedEmail: vi.fn(async () => currentGitHubUser.email),
    getAuthenticatedUser: vi.fn(async () => ({
      id: currentGitHubUser.id,
      login: currentGitHubUser.login,
      avatar_url: null,
    })),
  };
});
vi.mock('@/lib/warm/project-warmer', () => ({ warmProjectsForUser: vi.fn() }));

let mongod: MongoMemoryServer;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri();
  process.env.JWT_SECRET = 'approval-test-jwt-secret-at-least-32-characters';
  process.env.JWT_EXPIRY = '24h';
  process.env.APP_URL = 'http://localhost:3000';
  process.env.GITHUB_OAUTH_ENC_KEY = 'a'.repeat(64);
  const { connectDB } = await import('@/lib/db');
  await connectDB();
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
  delete process.env.MONGODB_URI;
  delete process.env.JWT_SECRET;
  delete process.env.JWT_EXPIRY;
  delete process.env.APP_URL;
  delete process.env.GITHUB_OAUTH_ENC_KEY;
});

async function signIn(user: { id: number; login: string; email: string }) {
  currentGitHubUser = user;
  const { issueOAuthState } = await import('@/lib/oauth-state');
  const state = issueOAuthState();
  const { GET } = await import('./route');
  const res = await GET(
    new NextRequest(`http://localhost:3000/api/auth/github/callback?code=c&state=${encodeURIComponent(state)}`, {
      headers: { Cookie: `oauth_state=${state}` },
    }),
  );
  const tokenCookie = res.cookies.get('token')?.value;
  return { status: res.status, location: res.headers.get('location'), sessionToken: tokenCookie || null };
}

async function accountFor(githubId: number) {
  const Account = (await import('@/models/Account')).default;
  return Account.findOne({ github_id: githubId }).lean<{ _id: mongoose.Types.ObjectId; role: string; status: string }>();
}

async function setStatus(hostToken: string, accountId: string, status: string) {
  const { PATCH } = await import('@/app/api/auth/accounts/[id]/status/route');
  return PATCH(
    new NextRequest(`http://localhost:3000/api/auth/accounts/${accountId}/status`, {
      method: 'PATCH',
      headers: { Cookie: `token=${hostToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    }),
    { params: Promise.resolve({ id: accountId }) },
  );
}

async function me(sessionToken: string) {
  const { GET } = await import('@/app/api/auth/me/route');
  return GET(new NextRequest('http://localhost:3000/api/auth/me', { headers: { Cookie: `token=${sessionToken}` } }), {
    params: Promise.resolve({}),
  });
}

const HOST = { id: 1001, login: 'first-user', email: 'first@example.com' };
const NEWCOMER = { id: 1002, login: 'newcomer', email: 'newcomer@example.com' };
const REJECTED = { id: 1003, login: 'rejected', email: 'rejected@example.com' };

describe('host approval for new GitHub sign-ins', () => {
  let hostToken = '';

  it('the first account becomes host and is active at once', async () => {
    const res = await signIn(HOST);
    expect(res.status).toBe(302);
    expect(res.location).toBe('http://localhost:3000/projects');
    expect(res.sessionToken).toBeTruthy();
    hostToken = res.sessionToken!;
    expect(await accountFor(HOST.id)).toMatchObject({ role: 'host', status: 'active' });
  });

  it('a later new account is pending: it lands on /pending with no session', async () => {
    const res = await signIn(NEWCOMER);
    expect(res.status).toBe(302);
    expect(res.location).toBe('http://localhost:3000/pending');
    expect(res.sessionToken).toBeNull();
    expect(await accountFor(NEWCOMER.id)).toMatchObject({ role: 'member', status: 'pending' });

    // Signing in again before approval changes nothing.
    const again = await signIn(NEWCOMER);
    expect(again.location).toBe('http://localhost:3000/pending');
    expect(again.sessionToken).toBeNull();
  });

  it('withAuth refuses a session that claims a pending account (live status check)', async () => {
    const pending = await accountFor(NEWCOMER.id);
    const forged = await new SignJWT({ sub: String(pending!._id), status: 'active', jti: 'forged-jti' })
      .setProtectedHeader({ alg: 'HS256' })
      .setExpirationTime('1h')
      .sign(new TextEncoder().encode(process.env.JWT_SECRET!));
    expect((await me(forged)).status).toBe(401);
  });

  it('after a host approves, the member signs in normally', async () => {
    const pending = await accountFor(NEWCOMER.id);
    const approve = await setStatus(hostToken, String(pending!._id), 'active');
    expect(approve.status).toBe(200);

    const res = await signIn(NEWCOMER);
    expect(res.location).toBe('http://localhost:3000/projects');
    expect(res.sessionToken).toBeTruthy();
    expect((await me(res.sessionToken!)).status).toBe(200);
    expect(await accountFor(NEWCOMER.id)).toMatchObject({ role: 'member', status: 'active' });
  });

  it('a denied account is refused at sign-in, with no session', async () => {
    await signIn(REJECTED);
    const pending = await accountFor(REJECTED.id);
    expect(pending).toMatchObject({ status: 'pending' });
    expect((await setStatus(hostToken, String(pending!._id), 'denied')).status).toBe(200);

    const res = await signIn(REJECTED);
    // Its own code, not the org gate's `denied`, so the login page gives the real reason.
    expect(res.location).toBe('http://localhost:3000/login?error=access_denied');
    expect(res.sessionToken).toBeNull();
  });

  it('a suspended account is refused at sign-in, with no session', async () => {
    const member = await accountFor(NEWCOMER.id);
    expect((await setStatus(hostToken, String(member!._id), 'suspended')).status).toBe(200);
    const res = await signIn(NEWCOMER);
    expect(res.location).toBe('http://localhost:3000/login?error=suspended');
    expect(res.sessionToken).toBeNull();
    // Reactivate, as Team Management does, and they're back.
    expect((await setStatus(hostToken, String(member!._id), 'active')).status).toBe(200);
    expect((await signIn(NEWCOMER)).sessionToken).toBeTruthy();
  });

  it('a returning active member keeps their status and signs straight in', async () => {
    const res = await signIn(HOST);
    expect(res.location).toBe('http://localhost:3000/projects');
    expect(res.sessionToken).toBeTruthy();
    expect(await accountFor(HOST.id)).toMatchObject({ role: 'host', status: 'active' });
  });

  it('only a host can approve', async () => {
    const Account = (await import('@/models/Account')).default;
    const waiting = await Account.create({ name: 'Waiting', email: 'waiting@example.com', status: 'pending' });
    const member = await signIn(NEWCOMER);
    const res = await setStatus(member.sessionToken!, String(waiting._id), 'active');
    expect(res.status).toBe(403);
    expect((await Account.findById(waiting._id).lean<{ status: string }>())?.status).toBe('pending');
  });
});
