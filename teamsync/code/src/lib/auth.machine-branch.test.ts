/**
 * End-to-end integration tests for `withAuth`'s machine (Bearer) branch
 * (plan 21-07; §5.4 #1/#3/#7/#8/#12 + SR-13 rate-limit). These tests drive
 * the REAL `withAuth`, the REAL `resolveMachineCaller` (plan 21-01), the REAL
 * `isAllowlisted`/`isHostAdminRoute`/`isWriteMethod` (plan 21-02), the REAL
 * `overRateLimit`/`bumpLastUsed`/`logMachineCall` (plan 21-04), and a real
 * `MongoMemoryServer` — deliberately NOT the mocked-auth style most route
 * tests in this codebase use, because the property under test IS the
 * dispatch/enforcement chain itself (auth.ts:withAuth), not any one route's
 * business logic.
 *
 * A trivial `withAuth(GET)` echo handler is mounted at real
 * `MACHINE_ALLOWLIST`/`HOST_ADMIN_ROUTES` path STRINGS (no actual route file
 * is imported) — this proves withAuth's own guard chain against the live
 * policy data, independent of any one `/api/machine/**` route's handler code
 * (already covered by plan 21-06's route-level tests).
 */
import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { NextRequest, NextResponse } from 'next/server';
import { v4 as uuidv4 } from 'uuid';
import { makeAuthCookie } from '@/test-utils/auth';

let mongod: MongoMemoryServer;
let Account: any;
let RequestLog: any;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri();
  process.env.JWT_SECRET = 'test-secret-auth-machine-branch';

  const { connectDB } = await import('@/lib/db');
  await connectDB();

  Account = (await import('@/models/Account')).default;
  RequestLog = (await import('@/models/RequestLog')).default;
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
  delete process.env.MONGODB_URI;
  delete process.env.JWT_SECRET;
});

afterEach(() => {
  delete process.env.MACHINE_RATE_LIMIT_WINDOW_MS;
  delete process.env.MACHINE_RATE_LIMIT_MAX;
});

async function makeActiveAccount(overrides: Record<string, unknown> = {}) {
  return Account.create({
    name: `Owner-${uuidv4()}`,
    email: `owner-${uuidv4()}@example.com`,
    status: 'active',
    tag_color: '#3B82F6',
    role: 'member',
    ...overrides,
  });
}

/** A trivial handler that echoes the caller id — proves withAuth hands the
 * handler the LIVE owner Account, never anything derived from the credential
 * itself. */
function makeEchoHandler() {
  return async (_req: NextRequest, _context: { params: Promise<Record<string, string>> }, user: any) =>
    NextResponse.json({ callerId: user._id.toString() });
}

// Real MACHINE_ALLOWLIST entry (plan 21-02, machine-allowlist.ts) — no
// dynamic segment, simplest positive case.
const ALLOWLISTED_PATH = 'http://localhost/api/machine/tags';
// Not a MACHINE_ALLOWLIST entry at all — deny-by-default (§5.4 #7).
const NON_ALLOWLISTED_PATH = 'http://localhost/api/machine/definitely-not-a-real-route';
// Real HOST_ADMIN_ROUTES pattern (`/api/accounts/:id`) — unconditional
// exclusion regardless of the caller's own role (G-07 / §5.4 #3).
const HOST_ADMIN_PATH = 'http://localhost/api/accounts/000000000000000000000000';

describe('withAuth machine branch — accept path + audit fidelity (§5.4 #8)', () => {
  it('a valid Bearer credential on an allowlisted GET runs the handler with the live owner and writes an awaited machine RequestLog row', async () => {
    const owner = await makeActiveAccount();
    const { mintSyntheticCredential } = await import('@/test-utils/machine');
    const { token, credentialId } = await mintSyntheticCredential({ owner: owner._id });

    const { withAuth } = await import('@/lib/auth');
    const handler = withAuth(makeEchoHandler());

    const req = new NextRequest(ALLOWLISTED_PATH, {
      method: 'GET',
      headers: { authorization: `Bearer ${token}` },
    });
    const res = await handler(req, { params: Promise.resolve({}) });

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.callerId).toBe(owner._id.toString());

    // logMachineCall is awaited inside withAuth before the response returns
    // (SR-12) — the row must already exist by the time we query for it.
    const rows = await RequestLog.find({ acting_credential_id: credentialId }).lean();
    expect(rows).toHaveLength(1);
    expect(rows[0].auth_method).toBe('machine');
    expect(rows[0].on_behalf_of.toString()).toBe(owner._id.toString());
    expect(rows[0].outcome).toBe('success');
    expect(rows[0].route).toBe('/api/machine/tags');
    // The machine branch never sets account_id (that's the human path's
    // field) — attribution is via on_behalf_of/acting_credential_id only.
    expect(rows[0].account_id).toBeUndefined();
  });
});

describe('withAuth machine branch — cookie replay (§5.4 #1 / T-01)', () => {
  it('the SAME machine credential presented as a `token` cookie (not Bearer) is rejected with 401', async () => {
    const owner = await makeActiveAccount();
    const { mintSyntheticCredential } = await import('@/test-utils/machine');
    const { token } = await mintSyntheticCredential({ owner: owner._id });

    const { withAuth } = await import('@/lib/auth');
    const handler = withAuth(makeEchoHandler());

    const req = new NextRequest(ALLOWLISTED_PATH, {
      method: 'GET',
      headers: { Cookie: `token=${token}` },
    });
    const res = await handler(req, { params: Promise.resolve({}) });
    expect(res.status).toBe(401);
  });
});

describe('withAuth machine branch — write denial (§5.4 #12 / GATE-4)', () => {
  it('a valid Bearer credential on a non-GET method is denied with 403, even on an otherwise-allowlisted path', async () => {
    const owner = await makeActiveAccount();
    const { mintSyntheticCredential } = await import('@/test-utils/machine');
    const { token } = await mintSyntheticCredential({ owner: owner._id });

    const { withAuth } = await import('@/lib/auth');
    const handler = withAuth(makeEchoHandler());

    const req = new NextRequest(ALLOWLISTED_PATH, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}` },
    });
    const res = await handler(req, { params: Promise.resolve({}) });
    expect(res.status).toBe(403);
  });
});

describe('withAuth machine branch — deny-by-default (§5.4 #7 / SR-05)', () => {
  it('a valid Bearer credential on a fabricated non-allowlisted route is denied with 403', async () => {
    const owner = await makeActiveAccount();
    const { mintSyntheticCredential } = await import('@/test-utils/machine');
    const { token } = await mintSyntheticCredential({ owner: owner._id });

    const { withAuth } = await import('@/lib/auth');
    const handler = withAuth(makeEchoHandler());

    const req = new NextRequest(NON_ALLOWLISTED_PATH, {
      method: 'GET',
      headers: { authorization: `Bearer ${token}` },
    });
    const res = await handler(req, { params: Promise.resolve({}) });
    expect(res.status).toBe(403);
  });
});

describe('withAuth machine branch — unconditional host-admin exclusion (§5.4 #3 / G-07)', () => {
  it('a Bearer credential owned by a HOST is still denied 403 on a host-admin route (exclusion is not role-gated)', async () => {
    const hostOwner = await makeActiveAccount({ role: 'host' });
    const { mintSyntheticCredential } = await import('@/test-utils/machine');
    const { token } = await mintSyntheticCredential({ owner: hostOwner._id });

    const { withAuth } = await import('@/lib/auth');
    const handler = withAuth(makeEchoHandler());

    const req = new NextRequest(HOST_ADMIN_PATH, {
      method: 'GET',
      headers: { authorization: `Bearer ${token}` },
    });
    const res = await handler(req, { params: Promise.resolve({}) });
    expect(res.status).toBe(403);
  });
});

describe('withAuth machine branch — rate limit (SR-13)', () => {
  it('exceeding the configured per-window max returns 429 for subsequent requests in the same window', async () => {
    process.env.MACHINE_RATE_LIMIT_WINDOW_MS = '60000';
    process.env.MACHINE_RATE_LIMIT_MAX = '2';

    const owner = await makeActiveAccount();
    const { mintSyntheticCredential } = await import('@/test-utils/machine');
    const { token } = await mintSyntheticCredential({ owner: owner._id });

    const { withAuth } = await import('@/lib/auth');
    const handler = withAuth(makeEchoHandler());

    const makeReq = () =>
      new NextRequest(ALLOWLISTED_PATH, {
        method: 'GET',
        headers: { authorization: `Bearer ${token}` },
      });

    const r1 = await handler(makeReq(), { params: Promise.resolve({}) });
    const r2 = await handler(makeReq(), { params: Promise.resolve({}) });
    const r3 = await handler(makeReq(), { params: Promise.resolve({}) });

    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);
    expect(r3.status).toBe(429);
  });
});

describe('withAuth machine branch — human cookie path unaffected', () => {
  it('a normal JWT cookie still authenticates exactly as before (jwtVerify algorithm pin aside)', async () => {
    const human = await makeActiveAccount();
    const cookie = await makeAuthCookie(human._id.toString());

    const { withAuth } = await import('@/lib/auth');
    const handler = withAuth(makeEchoHandler());

    const req = new NextRequest(ALLOWLISTED_PATH, {
      method: 'GET',
      headers: { Cookie: cookie },
    });
    const res = await handler(req, { params: Promise.resolve({}) });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.callerId).toBe(human._id.toString());
  });

  it('a request with neither a Bearer header nor a cookie is rejected with 401', async () => {
    const { withAuth } = await import('@/lib/auth');
    const handler = withAuth(makeEchoHandler());
    const req = new NextRequest(ALLOWLISTED_PATH, { method: 'GET' });
    const res = await handler(req, { params: Promise.resolve({}) });
    expect(res.status).toBe(401);
  });

  it('a malformed Authorization header (non-Bearer scheme) falls through to the cookie path and 401s with no cookie', async () => {
    const { withAuth } = await import('@/lib/auth');
    const handler = withAuth(makeEchoHandler());
    const req = new NextRequest(ALLOWLISTED_PATH, {
      method: 'GET',
      headers: { authorization: 'Basic dXNlcjpwYXNz' },
    });
    const res = await handler(req, { params: Promise.resolve({}) });
    expect(res.status).toBe(401);
  });
});
