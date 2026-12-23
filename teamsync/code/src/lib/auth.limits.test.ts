/**
 * Input limits on withAuth (lib/auth.ts), real database:
 *   - a session cookie over 4 KB is no session: never verified;
 *   - a request log row keeps the route pattern, never more than TEXT.logRoute;
 *   - a Bearer that is not exactly the credential shape is refused before any
 *     credential lookup.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { NextRequest, NextResponse } from 'next/server';
import { SignJWT } from 'jose';
import { v4 as uuidv4 } from 'uuid';
import { TEXT } from '@/lib/limits';
import { MAX_SESSION_TOKEN_CHARS } from '@/lib/session-token';

let mongod: MongoMemoryServer;
let Account: any;
let RequestLog: any;
let ownerId: string;

const SECRET = 'test-secret-auth-limits-0123456789abcdef';

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri();
  process.env.JWT_SECRET = SECRET;
  const { connectDB } = await import('@/lib/db');
  await connectDB();
  Account = (await import('@/models/Account')).default;
  RequestLog = (await import('@/models/RequestLog')).default;
  ownerId = String((await Account.create({ name: 'Limits Owner', email: 'limits@example.com', status: 'active' }))._id);
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
  delete process.env.MONGODB_URI;
  delete process.env.JWT_SECRET;
});

/** A genuine session token for the owner, padded with a claim to about `target` characters. */
async function sessionToken(pad: number): Promise<string> {
  return new SignJWT({ sub: ownerId, jti: uuidv4(), pad: 'p'.repeat(pad) })
    .setProtectedHeader({ alg: 'HS256' })
    .setExpirationTime('1h')
    .sign(new TextEncoder().encode(SECRET));
}

/** The longest genuine token at most `max` characters, and the shortest one over it. */
async function tokensAround(max: number): Promise<{ within: string; over: string }> {
  let pad = Math.floor(max * 0.7);
  let token = await sessionToken(pad);
  while (token.length <= max) token = await sessionToken(++pad);
  const over = token;
  while (token.length > max) token = await sessionToken(--pad);
  return { within: token, over };
}

describe('session cookie size cap (4 KB)', () => {
  it('resolves a genuine token at the cap, and treats a genuine one over it as no session', async () => {
    const { resolveUserFromToken } = await import('@/lib/auth');
    const { within, over } = await tokensAround(MAX_SESSION_TOKEN_CHARS);
    expect(within.length).toBeLessThanOrEqual(MAX_SESSION_TOKEN_CHARS);
    expect(over.length).toBeGreaterThan(MAX_SESSION_TOKEN_CHARS);
    expect(String((await resolveUserFromToken(within))?._id)).toBe(ownerId);
    expect(await resolveUserFromToken(over)).toBeNull();
  });

  it('withAuth answers 401 to a session cookie over the cap', async () => {
    const { withAuth } = await import('@/lib/auth');
    const { over } = await tokensAround(MAX_SESSION_TOKEN_CHARS);
    const handler = withAuth(async () => NextResponse.json({ ok: true }));
    const res = await handler(new NextRequest('http://localhost/api/projects', { headers: { Cookie: `token=${over}` } }), {
      params: Promise.resolve({}),
    });
    expect(res.status).toBe(401);
  });
});

describe('RequestLog.route: the route pattern, at most TEXT.logRoute', () => {
  async function loggedRouteFor(url: string, params: Record<string, string> | undefined): Promise<string> {
    const { withAuth } = await import('@/lib/auth');
    const { makeAuthCookie } = await import('@/test-utils/auth');
    const marker = uuidv4();
    const handler = withAuth(async () => NextResponse.json({ marker }));
    const req = new NextRequest(url, { headers: { Cookie: await makeAuthCookie(ownerId), 'x-marker': marker } });
    const before = await RequestLog.countDocuments({ account_id: ownerId });
    await handler(req, params === undefined ? (undefined as never) : { params: Promise.resolve(params) });
    // The log write is fire-and-forget: wait for it.
    for (let i = 0; i < 50; i++) {
      const rows = await RequestLog.find({ account_id: ownerId }).sort({ _id: -1 }).lean();
      if (rows.length > before) return rows[0].route as string;
      await new Promise((r) => setTimeout(r, 20));
    }
    throw new Error('no request log row was written');
  }

  it('stores the pattern, not the ids, for a dynamic route', async () => {
    const id = new mongoose.Types.ObjectId().toString();
    expect(await loggedRouteFor(`http://localhost/api/accounts/${id}/today`, { id })).toBe('/api/accounts/:id/today');
  });

  it('a 16 KB path segment is stored as its parameter name', async () => {
    const huge = 'z'.repeat(16_000);
    const route = await loggedRouteFor(`http://localhost/api/accounts/${huge}/today`, { id: huge });
    expect(route).toBe('/api/accounts/:id/today');
  });

  it('a long path with no parameters to name is cut to at most TEXT.logRoute', async () => {
    const route = await loggedRouteFor(`http://localhost/api/${'q'.repeat(5_000)}`, undefined);
    expect(route.length).toBeGreaterThan(200);
    expect(route.length).toBeLessThanOrEqual(TEXT.logRoute);
    expect(route.startsWith('/api/qqq')).toBe(true);
  });
});

describe('withAuth Bearer branch: the credential shape is checked before any lookup', () => {
  it('answers 401 to a malformed Bearer without reading MachineCredential', async () => {
    const MachineCredential = (await import('@/models/MachineCredential')).default;
    const { withAuth } = await import('@/lib/auth');
    const handler = withAuth(async () => NextResponse.json({ ok: true }));
    const findOne = vi.spyOn(MachineCredential, 'findOne');
    try {
      for (const bearer of ['mc_short', `mc_${'a'.repeat(11)}_${'b'.repeat(44)}`, `mc_${'a'.repeat(11)}_${'b'.repeat(12_000)}`, 'eyJhbGciOi.x.y']) {
        const res = await handler(
          new NextRequest('http://localhost/api/machine/tags', { headers: { authorization: `Bearer ${bearer}` } }),
          { params: Promise.resolve({}) },
        );
        expect(res.status).toBe(401);
      }
      expect(findOne).not.toHaveBeenCalled();
    } finally {
      findOne.mockRestore();
    }
  });
});
