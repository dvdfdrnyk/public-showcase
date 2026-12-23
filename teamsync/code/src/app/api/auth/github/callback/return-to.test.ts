/**
 * The OAuth callback sends a signed-in member to the state's `return_to`, checked
 * again here (lib/safe-return-path.ts), since the state round-trips through the
 * browser. Real database and real callback; only the four GitHub calls are stubbed.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { NextRequest } from 'next/server';
import { RETURN_PATH_ESCAPES, leavesSite, received } from '@/test-utils/return-path-payloads';

vi.mock('@/lib/github-app', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/github-app')>();
  return {
    ...actual,
    exchangeCodeForToken: vi.fn(async () => ({ access_token: 'gho_test', refresh_token: 'ghr_test' })),
    verifyOrgMembership: vi.fn(async () => true),
    getPrimaryVerifiedEmail: vi.fn(async () => 'first@example.com'),
    getAuthenticatedUser: vi.fn(async () => ({ id: 2001, login: 'first-user', avatar_url: null })),
  };
});
vi.mock('@/lib/warm/project-warmer', () => ({ warmProjectsForUser: vi.fn() }));

let mongod: MongoMemoryServer;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri();
  process.env.JWT_SECRET = 'return-to-test-jwt-secret-at-least-32-characters';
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

/** Signs in (the first account is an active team admin) with `return_to` in the state. */
async function landsOn(returnTo: string): Promise<string | null> {
  // A state this server signed, carrying the given return path as is.
  const { issueOAuthState } = await import('@/lib/oauth-state');
  const state = issueOAuthState(returnTo);
  const { GET } = await import('./route');
  const res = await GET(
    new NextRequest(`http://localhost:3000/api/auth/github/callback?code=c&state=${encodeURIComponent(state)}`, {
      headers: { Cookie: `oauth_state=${state}` },
    }),
  );
  expect(res.status).toBe(302);
  return res.headers.get('location');
}

describe('GET /api/auth/github/callback: return_to', () => {
  it('goes to an on-site path', async () => {
    expect(await landsOn('/projects/abc?tab=inbox')).toBe('http://localhost:3000/projects/abc?tab=inbox');
  });

  it('refuses every escape the start route would have read', async () => {
    for (const query of RETURN_PATH_ESCAPES) {
      expect(await landsOn(received(query)), query).toBe('http://localhost:3000/projects');
    }
  });

  it('never leaves the site even for a signed state carrying the raw text', async () => {
    const SITE = 'http://localhost:3000';
    for (const query of RETURN_PATH_ESCAPES) {
      const location = (await landsOn(query)) ?? '';
      expect(location.startsWith(`${SITE}/`), query).toBe(true);
      expect(leavesSite(location.slice(SITE.length)), query).toBe(false);
    }
  });
});
