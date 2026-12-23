/**
 * The request guard server.ts runs before Next.js: body size limits and the
 * per-IP rate limit, with the 429 a client actually receives.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { checkBodySize, guardRequest, getPublicFiles, MAX_ACCESS_CODE_BODY_BYTES, MAX_BODY_BYTES, MAX_UPLOAD_BODY_BYTES } from './request-guard';
import { resetIpLimitMemory, IpRateWindow } from './ip-rate-limit';
import { BYTES, COUNT, TEXT } from './limits';

let mongod: MongoMemoryServer;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri();
  const { connectDB } = await import('./db');
  await connectDB();
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
  delete process.env.MONGODB_URI;
});

beforeEach(async () => {
  resetIpLimitMemory();
  await IpRateWindow.deleteMany({});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  delete process.env.TRUST_PROXY;
  delete process.env.DEMO_MODE;
});

function req(method: string, remoteAddress: string, headers: Record<string, string> = {}) {
  return { method, headers, socket: { remoteAddress } };
}

const T0 = Date.UTC(2026, 11, 15, 12, 0, 5);

describe('body size', () => {
  it('refuses a declared body over the limit with 413, and an undeclared streamed body with 411', () => {
    expect(checkBodySize('POST', '/api/projects', { 'content-length': String(MAX_BODY_BYTES) })).toBeNull();
    expect(checkBodySize('POST', '/api/projects', { 'content-length': String(MAX_BODY_BYTES + 1) })?.status).toBe(413);
    expect(checkBodySize('PATCH', '/api/projects/1', { 'transfer-encoding': 'chunked' })?.status).toBe(411);
    expect(checkBodySize('POST', '/api/projects', { 'content-length': 'abc' })?.status).toBe(400);
    expect(checkBodySize('GET', '/api/projects', {})).toBeNull();
  });

  it('fits the largest bodies a route accepts: a merge of two repo files, a full task list', () => {
    // Two files at the read cap, each line JSON-escaped (\n becomes two bytes).
    const file = ('x'.repeat(63) + '\n').repeat(BYTES.repoFile / 64);
    const merge = JSON.stringify({ path: 'docs/a.md', local_content: file, ancestor_content: file, base_sha: 'a'.repeat(40), message: 'm' });
    expect(Buffer.byteLength(merge, 'utf8')).toBeGreaterThan(2 * BYTES.repoFile);
    expect(checkBodySize('POST', '/api/projects/1/repo/merge', { 'content-length': String(Buffer.byteLength(merge, 'utf8')) })).toBeNull();
    // Every task at the longest text, in a script that takes 3 bytes a character.
    const todo = { _id: 'a'.repeat(24), text: '漢'.repeat(TEXT.todoText), completed: false, completed_at: null, created_at: new Date(0).toISOString() };
    const tasks = JSON.stringify({ todos: Array.from({ length: COUNT.todoNodes }, () => todo) });
    expect(Buffer.byteLength(tasks, 'utf8')).toBeLessThanOrEqual(MAX_BODY_BYTES);
    // And the longest project body, in the same script.
    const body = JSON.stringify({ title: 'Notes', project_body: '漢'.repeat(TEXT.projectBody) });
    expect(checkBodySize('PATCH', '/api/projects/1', { 'content-length': String(Buffer.byteLength(body, 'utf8')) })).toBeNull();
  });

  it('gives the access-code sign-in 1 KB, however the path is spelled', () => {
    expect(MAX_ACCESS_CODE_BODY_BYTES).toBe(1024);
    for (const path of ['/api/auth/code', '/api/auth/%63ode', '/api/auth/./code', '//api/auth/code']) {
      expect(checkBodySize('POST', path, { 'content-length': '1024' })).toBeNull();
      expect(checkBodySize('POST', path, { 'content-length': '1025' })?.status).toBe(413);
    }
    // Other routes keep the general cap.
    expect(checkBodySize('POST', '/api/auth/codes', { 'content-length': '1025' })).toBeNull();
  });

  it('refuses a URL outside the allowlist before anything else: an empty 400 for the API, the not-found page for a page', async () => {
    for (const path of ['/api/projects/%E0%A4%A', '/api/projects/%', '/api/projects/My%20Project', '/api/accounts/zzz']) {
      const refused = await guardRequest(req('GET', '203.0.113.40'), path, T0);
      expect(refused?.status, path).toBe(400);
      expect(refused?.body, path).toBe('');
      expect(refused?.notFoundPage, path).toBe(false);
    }
    for (const path of ['/projects/%E0%A4%A', '/projects/%', '/projects/Not%20A%20Slug', '/x/%zz']) {
      const refused = await guardRequest(req('GET', '203.0.113.40'), path, T0);
      expect(refused?.status, path).toBe(404);
      expect(refused?.notFoundPage, path).toBe(true);
    }
    // Query values the app reads are checked too (from req.url).
    const badQuery = { ...req('GET', '203.0.113.40'), url: '/api/projects/x/inbox?page=1e3' };
    expect((await guardRequest(badQuery, '/api/projects/x/inbox', T0))?.status).toBe(400);
    // Well-formed values pass.
    expect(await guardRequest(req('GET', '203.0.113.40'), '/projects/onboarding-redesign', T0)).toBeNull();
    const goodQuery = { ...req('GET', '203.0.113.40'), url: '/api/projects/x/inbox?page=2&per_page=100' };
    expect(await guardRequest(goodQuery, '/api/projects/x/inbox', T0)).toBeNull();
  });

  it('gives uploads room for one image and no more', () => {
    expect(checkBodySize('POST', '/api/files', { 'content-length': String(MAX_UPLOAD_BODY_BYTES) })).toBeNull();
    expect(checkBodySize('POST', '/api/files', { 'content-length': String(MAX_UPLOAD_BODY_BYTES + 1) })?.status).toBe(413);
  });
});

describe('guardRequest in demo mode: every request counts, in memory only', () => {
  beforeEach(() => {
    process.env.DEMO_MODE = 'true';
  });

  it('answers a burst of code sign-in with 429, Retry-After and no-store, after 10 in a minute', async () => {
    const statuses: number[] = [];
    let last = null;
    for (let i = 0; i < 15; i++) {
      last = await guardRequest(req('POST', '203.0.113.20'), '/api/auth/code', T0);
      statuses.push(last?.status ?? 200);
    }
    expect(statuses.filter((s) => s === 200)).toHaveLength(10);
    expect(statuses.slice(10)).toEqual([429, 429, 429, 429, 429]);
    expect(last?.headers['Retry-After']).toBe('55');
    expect(last?.headers['Cache-Control']).toBe('no-store');
    expect(JSON.parse(last!.body)).toEqual({ error: 'rate_limited' });
  });

  it('limits API reads too: the 301st request in a minute from one address is refused', async () => {
    for (let i = 0; i < 300; i++) expect(await guardRequest(req('GET', '203.0.113.21'), '/api/projects', T0)).toBeNull();
    expect((await guardRequest(req('GET', '203.0.113.21'), '/api/projects', T0))?.status).toBe(429);
    // Pages have their own allowance.
    expect(await guardRequest(req('GET', '203.0.113.21'), '/projects', T0)).toBeNull();
  });

  it('limits the sign-in routes at 20 a minute per address', async () => {
    for (let i = 0; i < 20; i++) expect(await guardRequest(req('GET', '203.0.113.22'), '/api/auth/github/start', T0)).toBeNull();
    expect((await guardRequest(req('GET', '203.0.113.22'), '/api/auth/github/callback', T0))?.status).toBe(429);
  });

  it('ignores a forged X-Forwarded-For unless TRUST_PROXY is set', async () => {
    // Untrusted: rotating the header does not escape the limit.
    for (let i = 0; i < 10; i++) {
      await guardRequest(req('POST', '203.0.113.23', { 'x-forwarded-for': `198.51.100.${i}` }), '/api/auth/code', T0);
    }
    expect((await guardRequest(req('POST', '203.0.113.23', { 'x-forwarded-for': '198.51.100.99' }), '/api/auth/code', T0))?.status).toBe(429);

    // Behind one trusted proxy: each forwarded client has its own count.
    process.env.TRUST_PROXY = 'true';
    expect(await guardRequest(req('POST', '203.0.113.23', { 'x-forwarded-for': '198.51.100.99' }), '/api/auth/code', T0)).toBeNull();
  });

  it('never counts static files', async () => {
    // A file git tracks in public/ (sw.js is a build output, absent on a fresh checkout such as CI's).
    const files = getPublicFiles();
    expect(files.has('/offline.html')).toBe(true);
    for (let i = 0; i < 400; i++) expect(await guardRequest(req('GET', '203.0.113.24'), '/offline.html', T0)).toBeNull();
    expect(await IpRateWindow.countDocuments({})).toBe(0);
  });

  it('checks the body size before counting the request', async () => {
    const refused = await guardRequest(req('POST', '203.0.113.25', { 'content-length': '50000000' }), '/api/projects', T0);
    expect(refused?.status).toBe(413);
    expect(await IpRateWindow.countDocuments({})).toBe(0);
  });

  it('stores nothing per visitor: no address reaches the database', async () => {
    for (let i = 0; i < 50; i++) await guardRequest(req('GET', '203.0.113.26'), '/api/projects', T0);
    await guardRequest(req('POST', '203.0.113.26'), '/api/auth/code', T0);
    expect(await IpRateWindow.countDocuments({})).toBe(0);
  });

  it('logs a refused visitor by the keyed hash of the address, never the address', async () => {
    const previous = process.env.DEMO_CODE_HASH_KEY;
    process.env.DEMO_CODE_HASH_KEY = 'ab'.repeat(32);
    const warn = vi.mocked(console.warn);
    warn.mockClear();
    try {
      for (let i = 0; i < 11; i++) await guardRequest(req('POST', '203.0.113.27'), '/api/auth/code', T0);
      const lines = warn.mock.calls.map((call) => String(call[0])).filter((line) => line.startsWith('[rate-limit]'));
      expect(lines).toHaveLength(1);
      expect(lines[0]).not.toContain('203.0.113.27');
      const { addressKey } = await import('./address-key');
      expect(lines[0]).toContain(addressKey('203.0.113.27'));
    } finally {
      if (previous === undefined) delete process.env.DEMO_CODE_HASH_KEY;
      else process.env.DEMO_CODE_HASH_KEY = previous;
    }
  });
});

describe('guardRequest in the team app: only GitHub sign-in and machine requests count per IP', () => {
  it("never throttles a team's signed-in traffic, however many members share one address", async () => {
    // Five members polling all day behind one office address or a load
    // balancer without TRUST_PROXY: far past the demo's 300 a minute.
    for (let i = 0; i < 1_000; i++) {
      expect(await guardRequest(req('GET', '203.0.113.30'), '/api/notifications/count', T0)).toBeNull();
    }
    for (let i = 0; i < 400; i++) expect(await guardRequest(req('GET', '203.0.113.30'), '/projects', T0)).toBeNull();
    for (let i = 0; i < 50; i++) {
      expect(await guardRequest(req('POST', '203.0.113.30'), '/api/auth/logout', T0)).toBeNull();
    }
    // None of it touched the database either.
    expect(await IpRateWindow.countDocuments({})).toBe(0);
  });

  it('limits machine token exchanges per address at 30 a minute', async () => {
    for (let i = 0; i < 30; i++) expect(await guardRequest(req('POST', '203.0.113.32'), '/api/machine/token', T0)).toBeNull();
    expect((await guardRequest(req('POST', '203.0.113.32'), '/api/machine/token', T0))?.status).toBe(429);
    // Another address is counted on its own.
    expect(await guardRequest(req('POST', '203.0.113.33'), '/api/machine/token', T0)).toBeNull();
  });

  it('counts a request carrying a Bearer credential per address on any path, and a cookie request not at all', async () => {
    const bearer = req('GET', '203.0.113.34', { authorization: 'Bearer mc_x' });
    for (let i = 0; i < 600; i++) expect(await guardRequest(bearer, '/api/projects', T0)).toBeNull();
    expect((await guardRequest(bearer, '/api/projects', T0))?.status).toBe(429);
    // The same address without the header is a member's browser: never counted.
    expect(await guardRequest(req('GET', '203.0.113.34'), '/api/projects', T0)).toBeNull();
  });

  it('still limits the GitHub sign-in start and callback at 20 a minute, with the shared counter', async () => {
    for (let i = 0; i < 20; i++) expect(await guardRequest(req('GET', '203.0.113.31'), '/api/auth/github/start', T0)).toBeNull();
    expect((await guardRequest(req('GET', '203.0.113.31'), '/api/auth/github/callback', T0))?.status).toBe(429);
    expect(await IpRateWindow.countDocuments({})).toBeGreaterThan(0);
  });
});
