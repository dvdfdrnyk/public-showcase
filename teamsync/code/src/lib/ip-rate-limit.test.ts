/**
 * Per-IP rate limits (lib/ip-rate-limit.ts): which requests count against
 * which limit, how the client address is derived, and the counters on a real
 * in-memory MongoDB, shared across instances and kept bounded.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import {
  IP_LIMITS,
  classifyRequest,
  clientAddress,
  normalizeAddress,
  trustedProxyHops,
  checkIpLimit,
  ipLimitApplies,
  resetIpLimitMemory,
  IpRateWindow,
} from './ip-rate-limit';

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
});

// A fixed instant well inside a minute and a day, so windows don't roll mid-test.
const T0 = Date.UTC(2026, 11, 15, 12, 0, 5);

describe('classifyRequest', () => {
  it('puts code sign-in, the sign-in routes, the API and pages in their own classes', () => {
    expect(classifyRequest('POST', '/api/auth/code')).toBe('codeSignIn');
    expect(classifyRequest('GET', '/api/auth/code')).toBe('api');
    for (const p of ['/api/auth/github/start', '/api/auth/github/callback', '/api/auth/logout']) {
      expect(classifyRequest('GET', p), p).toBe('signIn');
    }
    // The team app's machine side has classes of its own; the demo copy (no machine API) keeps the old ones.
    expect(classifyRequest('POST', '/api/machine/token', new Set(), undefined, false)).toBe('machineToken');
    expect(classifyRequest('POST', '/api/machine/token', new Set(), undefined, true)).toBe('signIn');
    expect(classifyRequest('GET', '/api/projects')).toBe('api');
    expect(classifyRequest('GET', '/api/health')).toBe('api');
    expect(classifyRequest('GET', '/projects')).toBe('page');
    expect(classifyRequest('GET', '/login')).toBe('page');
    expect(classifyRequest('GET', '/_next/image')).toBe('page');
  });

  it('does not count static files, but a dotted path that is not a public file is a page', () => {
    const publicFiles = new Set(['/sw.js', '/icon-192x192.png']);
    expect(classifyRequest('GET', '/_next/static/chunks/app.js', publicFiles)).toBeNull();
    expect(classifyRequest('GET', '/sw.js', publicFiles)).toBeNull();
    expect(classifyRequest('GET', '/icon-192x192.png', publicFiles)).toBeNull();
    expect(classifyRequest('GET', '/projects/not-a-file.json', publicFiles)).toBe('page');
  });
});

describe('per-address limits on the machine side (team app)', () => {
  it('classes the token exchange, the machine API and any Bearer request; the demo copy is unchanged', () => {
    const team = (method: string, path: string, authorization?: string) =>
      classifyRequest(method, path, new Set(), authorization, false);
    const demo = (method: string, path: string, authorization?: string) =>
      classifyRequest(method, path, new Set(), authorization, true);

    expect(team('POST', '/api/machine/token')).toBe('machineToken');
    expect(team('POST', '/api/machine/%74oken')).toBe('machineToken'); // an encoded spelling too
    for (const p of ['/api/machine/tags', '/api/machine/projects/abc/inbox', '/api/machine']) {
      expect(team('GET', p), p).toBe('machine');
    }
    // A Bearer credential on any other route costs a lookup too.
    expect(team('GET', '/api/projects', 'Bearer mc_x')).toBe('machine');
    expect(team('GET', '/projects', 'Bearer mc_x')).toBe('machine');
    // Not a Bearer, or a stricter class already: unchanged.
    expect(team('GET', '/api/projects', 'Basic abc')).toBe('api');
    expect(team('GET', '/api/projects')).toBe('api');
    expect(team('GET', '/api/auth/github/start', 'Bearer mc_x')).toBe('signIn');
    expect(team('POST', '/api/auth/code', 'Bearer mc_x')).toBe('codeSignIn');
    // A lookalike prefix is not the machine API.
    expect(team('GET', '/api/machinery')).toBe('api');

    // The demo copy: no machine API, and a Bearer header buys no other limit.
    expect(demo('GET', '/api/machine/tags')).toBe('api');
    expect(demo('GET', '/api/projects', 'Bearer mc_x')).toBe('api');
  });

  it('counts them per address in the team app, where other signed-in requests are not', () => {
    expect(ipLimitApplies('machineToken', '/api/machine/token', false)).toBe(true);
    expect(ipLimitApplies('machine', '/api/machine/tags', false)).toBe(true);
    expect(ipLimitApplies('machine', '/api/projects', false)).toBe(true);
    expect(ipLimitApplies('api', '/api/projects', false)).toBe(false);
    expect(ipLimitApplies('signIn', '/api/auth/logout', false)).toBe(false);
    expect(ipLimitApplies('signIn', '/api/auth/github/start', false)).toBe(true);
  });

  it('allows a healthy client far below the limits: the token exchange 30 a minute, 1,000 a day', async () => {
    expect(IP_LIMITS.machineToken).toEqual([
      { limit: 30, windowMs: 60_000 },
      { limit: 1_000, windowMs: 24 * 60 * 60_000 },
    ]);
    for (let i = 0; i < 30; i++) expect((await checkIpLimit('machineToken', '198.51.100.40', T0)).ok).toBe(true);
    const refused = await checkIpLimit('machineToken', '198.51.100.40', T0);
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.windowMs).toBe(60_000);
  });

  it('the machine API 600 a minute and 100,000 a day per address', async () => {
    expect(IP_LIMITS.machine).toEqual([
      { limit: 600, windowMs: 60_000 },
      { limit: 100_000, windowMs: 24 * 60 * 60_000 },
    ]);
    for (let i = 0; i < 600; i++) expect((await checkIpLimit('machine', '198.51.100.41', T0, { shared: false })).ok).toBe(true);
    expect((await checkIpLimit('machine', '198.51.100.41', T0, { shared: false })).ok).toBe(false);
    // Another address has its own count.
    expect((await checkIpLimit('machine', '198.51.100.42', T0, { shared: false })).ok).toBe(true);
  });
});

describe('client address', () => {
  it('trusts X-Forwarded-For only as far as TRUST_PROXY says', () => {
    expect(trustedProxyHops(undefined)).toBe(0);
    expect(trustedProxyHops('false')).toBe(0);
    expect(trustedProxyHops('true')).toBe(1);
    expect(trustedProxyHops('2')).toBe(2);
    expect(trustedProxyHops('nonsense')).toBe(0);

    // Not behind a trusted proxy: a forged header changes nothing.
    expect(clientAddress('203.0.113.9', '198.51.100.1', 0)).toBe('203.0.113.9');
    // One trusted proxy: the entry it appended, not whatever the client sent first.
    expect(clientAddress('10.0.0.2', '198.51.100.1, 192.0.2.44', 1)).toBe('192.0.2.44');
    // Two trusted proxies: the second entry from the right.
    expect(clientAddress('10.0.0.2', '198.51.100.1, 192.0.2.44, 10.0.0.9', 2)).toBe('192.0.2.44');
    // A garbage header falls back to the socket address.
    expect(clientAddress('203.0.113.9', 'not-an-ip', 1)).toBe('203.0.113.9');
  });

  it('strips ports and the IPv4-mapped prefix, and counts IPv6 by its /64', () => {
    expect(normalizeAddress('::ffff:203.0.113.9')).toBe('203.0.113.9');
    expect(normalizeAddress('203.0.113.9:51234')).toBe('203.0.113.9');
    expect(normalizeAddress('[2001:db8:1:2::5]:443')).toBe('2001:db8:1:2::/64');
    expect(normalizeAddress('2001:db8:1:2:aaaa:bbbb:cccc:dddd')).toBe('2001:db8:1:2::/64');
    expect(normalizeAddress('2001:0db8:0001:0002::ffff')).toBe('2001:db8:1:2::/64');
    expect(normalizeAddress('::1')).toBe('0:0:0:0::/64');
    expect(normalizeAddress('hello')).toBeNull();
  });
});

describe('checkIpLimit', () => {
  it('allows code sign-in 10 times a minute per address, then refuses with Retry-After until the minute ends', async () => {
    for (let i = 0; i < 10; i++) expect((await checkIpLimit('codeSignIn', '198.51.100.7', T0)).ok).toBe(true);
    const refused = await checkIpLimit('codeSignIn', '198.51.100.7', T0);
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.retryAfter).toBe(55);
    // Another address is counted separately.
    expect((await checkIpLimit('codeSignIn', '198.51.100.8', T0)).ok).toBe(true);
    // The next minute starts a new window.
    expect((await checkIpLimit('codeSignIn', '198.51.100.7', T0 + 60_000)).ok).toBe(true);
  });

  it('caps code sign-in at 100 a day per address, across minutes', async () => {
    let allowed = 0;
    for (let minute = 0; minute < 12; minute++) {
      for (let i = 0; i < 10; i++) {
        if ((await checkIpLimit('codeSignIn', '198.51.100.9', T0 + minute * 60_000)).ok) allowed++;
      }
    }
    expect(allowed).toBe(100);
    const refused = await checkIpLimit('codeSignIn', '198.51.100.9', T0 + 20 * 60_000);
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.windowMs).toBe(24 * 60 * 60_000);
  });

  it('shares the count across instances through MongoDB', async () => {
    for (let i = 0; i < 10; i++) await checkIpLimit('codeSignIn', '198.51.100.10', T0);
    resetIpLimitMemory(); // a second instance, or a restart, with no local count
    expect((await checkIpLimit('codeSignIn', '198.51.100.10', T0)).ok).toBe(false);
  });

  it('keeps every counter row bounded: each one expires shortly after its window', async () => {
    await checkIpLimit('api', '198.51.100.11', T0);
    const rows = await IpRateWindow.find({}).lean<{ key: string; window_start: Date; expires_at: Date }[]>();
    expect(rows).toHaveLength(IP_LIMITS.api.length);
    for (const row of rows) {
      const windowMs = Number(row.key.split(':')[1]);
      expect(row.expires_at.getTime()).toBe(row.window_start.getTime() + windowMs + 2 * 60_000);
    }
    const indexes = await IpRateWindow.collection.indexes();
    expect(indexes.find((i) => i.key.expires_at === 1)?.expireAfterSeconds).toBe(0);
  });

  it('refuses an address already over the limit from memory, without a database write', async () => {
    for (let i = 0; i < 11; i++) await checkIpLimit('codeSignIn', '198.51.100.12', T0);
    const spy = vi.spyOn(IpRateWindow, 'findOneAndUpdate');
    expect((await checkIpLimit('codeSignIn', '198.51.100.12', T0)).ok).toBe(false);
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it('still limits from the local count when the database is unreachable', async () => {
    const spy = vi.spyOn(IpRateWindow, 'findOneAndUpdate').mockImplementation(() => {
      throw new Error('database down');
    });
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const verdicts = [];
    for (let i = 0; i < 11; i++) verdicts.push((await checkIpLimit('codeSignIn', '198.51.100.13', T0)).ok);
    expect(verdicts.filter(Boolean)).toHaveLength(10);
    expect(verdicts[10]).toBe(false);
    spy.mockRestore();
    errors.mockRestore();
  });
});
