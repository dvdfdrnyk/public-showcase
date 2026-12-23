import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { NextRequest } from 'next/server';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { RETURN_PATH_ESCAPES } from '@/test-utils/return-path-payloads';

let mongod: MongoMemoryServer;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri();
  process.env.JWT_SECRET = 'test-jwt-secret';
  process.env.JWT_EXPIRY = '24h';
  process.env.GITHUB_OAUTH_CLIENT_ID = 'test-oauth-client-id';
  process.env.APP_URL = 'http://localhost:3000';
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
  delete process.env.MONGODB_URI;
  delete process.env.JWT_SECRET;
  delete process.env.JWT_EXPIRY;
  delete process.env.GITHUB_OAUTH_CLIENT_ID;
  delete process.env.APP_URL;
});

describe('GET /api/auth/github/start (Plan 10-03 T1)', () => {
  it.todo('sets oauth_state httpOnly cookie with maxAge 600');
  it.todo('302s to https://github.com/login/oauth/authorize with state param');
  it.todo(
    'authorize URL includes scope read:user user:email read:org (D-NEW-2 + D-NEW-4 enablement)',
  );
  async function stateFor(query: string): Promise<{ nonce: string; return_to?: string }> {
    const { GET } = await import('./route');
    const res = await GET(new NextRequest(`http://localhost:3000/api/auth/github/start${query}`));
    const location = res.headers.get('location') ?? '';
    const state = new URL(location).searchParams.get('state') ?? '';
    const { verifyOAuthState } = await import('@/lib/oauth-state');
    const verified = verifyOAuthState(state);
    if (!verified) throw new Error(`the start route issued a state that does not verify: ${state}`);
    return verified;
  }

  it('?return_to=/foo encodes return_to in state for callback resume', async () => {
    expect((await stateFor('?return_to=%2Fprojects%2Fabc%3Ftab%3Dinbox')).return_to).toBe('/projects/abc?tab=inbox');
    expect((await stateFor('')).return_to).toBeUndefined();
  });

  it('carries only an on-site return_to through the round trip', async () => {
    for (const evil of ['https://evil.com', '//evil.com', '/\\evil.com', '/\t/evil.com']) {
      expect((await stateFor(`?return_to=${encodeURIComponent(evil)}`)).return_to, JSON.stringify(evil)).toBe('/projects');
    }
  });

  it('refuses every escape: dot segments, backslashes, control characters, encodings, schemes', async () => {
    // Sent as the query text an attacker types (lib/safe-return-path.ts).
    for (const query of RETURN_PATH_ESCAPES) {
      expect((await stateFor(`?return_to=${query}`)).return_to, query).toBe('/projects');
    }
  });
  it.todo('does NOT reference link_pending cookie (removed under OAuth-only)');
  it.todo('?force_logout=1 redirects through github.com/logout?return_to=<authorize URL> so the user can switch GitHub accounts');
});
