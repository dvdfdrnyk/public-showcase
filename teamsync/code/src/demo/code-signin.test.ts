import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { randomUUID } from 'crypto';
import mongoose from 'mongoose';
import { MongoClient } from 'mongodb';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { NextRequest } from 'next/server';
import { SignJWT, decodeJwt } from 'jose';
import { runWithRequestContext } from '@/lib/request-context';
import {
  TEST_ADDRESS,
  postCode,
  sessionCookieFrom,
  setDemoCodeKeys,
  signInWithCode,
  throughFrontDoor,
} from '@/test-utils/demo-session';

/**
 * Sign-in with an access code (spec step 2): checking a code, the first
 * sign-in building the code's copy once, sessions bound to the code's id and
 * counter, the attempt limits, usage and the action log, return visits
 * (R2-2), and codes kept out of logs. Requests run through the front door's
 * request context (test-utils/demo-session.ts).
 */

let pageCookie = '';
vi.mock('next/headers', async (importOriginal) => {
  const actual = await importOriginal<typeof import('next/headers')>();
  const value = () => /token=([^;]+)/.exec(pageCookie)?.[1];
  return {
    ...actual,
    cookies: async () => ({
      get: (name: string) => (name === 'token' && value() ? { name, value: value()! } : undefined),
      getAll: () => (value() ? [{ name: 'token', value: value()! }] : []),
      has: (name: string) => name === 'token' && Boolean(value()),
      set: () => undefined,
      delete: () => undefined,
    }),
    headers: async () => new Headers(),
  };
});

let mongod: MongoMemoryServer;
let client: MongoClient;
let addressSeq = 0;
const freshAddress = () => `198.51.100.${++addressSeq}`;

/** Runs `fn` as a request with no access code (for demo_control reads and writes). */
function control<T>(fn: () => Promise<T>): Promise<T> {
  return runWithRequestContext({ requestId: randomUUID(), path: '/test' }, fn);
}

async function newCode(label = 'Test company'): Promise<{ code: string; codeId: string }> {
  const { createDemoCode } = await import('@/lib/demo-codes');
  return control(() => createDemoCode(label));
}

async function codeRecord(codeId: string) {
  const DemoCode = (await import('@/models/DemoCode')).default;
  return control(() => DemoCode.findOne({ code_id: codeId }).lean<Record<string, unknown>>());
}

async function setCode(codeId: string, set: Record<string, unknown>) {
  const DemoCode = (await import('@/models/DemoCode')).default;
  const { forgetDemoCodeState } = await import('@/lib/demo-codes');
  await control(() => DemoCode.updateOne({ code_id: codeId }, { $set: set }));
  forgetDemoCodeState(codeId);
}

const copy = (codeId: string) => client.db(`demo_code_${codeId}`);

async function listProjects(cookie: string): Promise<Response> {
  const { GET } = await import('@/app/api/projects/route');
  return throughFrontDoor(cookie, '/api/projects', () =>
    GET(new NextRequest('http://localhost/api/projects', { headers: { cookie } }), { params: Promise.resolve({}) }),
  );
}

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri('teamsync-code-signin-test');
  process.env.JWT_SECRET = 'test-secret-code-signin-0123456789abcdef';
  process.env.DEMO_MODE = 'true';
  setDemoCodeKeys();
  client = await MongoClient.connect(mongod.getUri());
  const { connectDB } = await import('@/lib/db');
  await connectDB();
}, 120_000);

afterAll(async () => {
  await client?.close();
  await mongoose.disconnect();
  await mongod?.stop();
  for (const k of ['MONGODB_URI', 'JWT_SECRET', 'DEMO_MODE', 'DEMO_CODE_HASH_KEY', 'DEMO_CODE_ENCRYPTION_KEY']) delete process.env[k];
});

describe('checking a code', () => {
  it('a good code answers ok, without signing in or building the copy', async () => {
    const { code, codeId } = await newCode();
    const res = await postCode({ code: code.toLowerCase().replace('-', ' ') }, { address: freshAddress() });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(res.headers.get('set-cookie')).toBeNull();
    expect((await codeRecord(codeId))!.copy_state).toBe('none');
    const dbs = (await client.db().admin().listDatabases()).databases.map((d) => d.name);
    expect(dbs).not.toContain(`demo_code_${codeId}`);
  });

  it('a wrong, malformed, missing or suspended code gets the same generic message', async () => {
    const { DEMO_CODE_FAILED_MESSAGE } = await import('@/lib/demo');
    const suspended = await newCode();
    await setCode(suspended.codeId, { status: 'suspended' });
    for (const body of [{ code: 'ABCD-EFGH' }, { code: 'nope' }, {}, 'not json', { code: suspended.code }]) {
      const res = await postCode(body, { address: freshAddress() });
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ error: DEMO_CODE_FAILED_MESSAGE });
    }
  });

  it('answers 404 outside demo mode, and refuses a cross-site POST', async () => {
    const { POST } = await import('@/app/api/auth/code/route');
    process.env.DEMO_MODE = 'false';
    try {
      expect((await POST(new NextRequest('http://localhost/api/auth/code', { method: 'POST', body: '{}' }))).status).toBe(404);
    } finally {
      process.env.DEMO_MODE = 'true';
    }
    const res = await throughFrontDoor('', '/api/auth/code', () =>
      POST(new NextRequest('http://localhost/api/auth/code', { method: 'POST', body: '{}', headers: { 'sec-fetch-site': 'cross-site' } })),
    );
    expect(res.status).toBe(403);
  });
});

describe('signing in', () => {
  it('builds the code’s copy at the first sign-in, with the visitor named "Demo Visitor", and a session that carries only the code’s id', async () => {
    const { code, codeId } = await newCode();
    const before = Date.now();
    const cookie = await signInWithCode(code, freshAddress());
    const payload = decodeJwt(cookie.slice('token='.length));
    expect(payload).toMatchObject({ code: codeId, sc: 0, status: 'active', role: 'member' });
    expect(JSON.stringify(payload)).not.toContain(code);

    expect(await copy(codeId).collection('projects').countDocuments()).toBe(7);
    const visitor = await copy(codeId).collection('accounts').findOne({ email: 'visitor@demo.teamsync.test' });
    // E2 (v2.0.11): David's text, exactly; never the code.
    expect(visitor!.name).toBe('Demo Visitor');
    expect(await copy(codeId).collection('accounts').countDocuments({ name: code })).toBe(0);

    const record = (await codeRecord(codeId))!;
    expect(record.copy_state).toBe('ready');
    expect((record.first_used_at as Date).getTime()).toBeGreaterThanOrEqual(before - 1000);
    expect((record.last_used_at as Date).getTime()).toBeGreaterThanOrEqual(before - 1000);
    expect(record.copy_bytes as number).toBeGreaterThan(10_000);
  });

  it('a visitor still named after the code (seeded before v2.0.11) becomes "Demo Visitor" at the next sign-in; a chosen name is kept', async () => {
    const visitorEmail = 'visitor@demo.teamsync.test';
    // Never renamed: the old seed named the visitor after the code.
    const legacy = await newCode();
    await signInWithCode(legacy.code, freshAddress());
    await copy(legacy.codeId).collection('accounts').updateOne({ email: visitorEmail }, { $set: { name: legacy.code } });
    await signInWithCode(legacy.code, freshAddress());
    expect((await copy(legacy.codeId).collection('accounts').findOne({ email: visitorEmail }))!.name).toBe('Demo Visitor');

    // Renamed: the visitor's own choice stays, and nobody else is touched.
    const chosen = await newCode();
    await signInWithCode(chosen.code, freshAddress());
    await copy(chosen.codeId).collection('accounts').updateOne({ email: visitorEmail }, { $set: { name: 'Riley Park' } });
    const othersBefore = await copy(chosen.codeId).collection('accounts').find({ email: { $ne: visitorEmail } }).sort({ email: 1 }).toArray();
    await signInWithCode(chosen.code, freshAddress());
    expect((await copy(chosen.codeId).collection('accounts').findOne({ email: visitorEmail }))!.name).toBe('Riley Park');
    const othersAfter = await copy(chosen.codeId).collection('accounts').find({ email: { $ne: visitorEmail } }).sort({ email: 1 }).toArray();
    expect(othersAfter.map((a) => a.name)).toEqual(othersBefore.map((a) => a.name));
  });

  it('a double submit seeds the copy once', async () => {
    const { code, codeId } = await newCode();
    const address = freshAddress();
    expect((await postCode({ code }, { address })).status).toBe(200);
    const both = await Promise.all([postCode({ code, confirm: true }, { address }), postCode({ code, confirm: true }, { address })]);
    expect(both.map((r) => r.status)).toEqual([200, 200]);
    const projects = await copy(codeId).collection('projects').find({}).toArray();
    expect(projects).toHaveLength(7);
    expect(new Set(projects.map((p) => p.slug)).size).toBe(7);
    expect(await copy(codeId).collection('accounts').countDocuments()).toBe(6);
  });

  it('signing in again later keeps the copy and its changes', async () => {
    const { code, codeId } = await newCode();
    await signInWithCode(code, freshAddress());
    await copy(codeId).collection('projects').updateOne({ slug: 'harbor-mobile-2' }, { $set: { title: 'Renamed by the visitor' } });
    const ids = (await copy(codeId).collection('projects').find({}).toArray()).map((p) => String(p._id)).sort();
    await signInWithCode(code, freshAddress());
    const after = await copy(codeId).collection('projects').find({}).toArray();
    expect(after.map((p) => String(p._id)).sort()).toEqual(ids);
    expect(after.find((p) => p.slug === 'harbor-mobile-2')!.title).toBe('Renamed by the visitor');
  });

  it('the session reaches the code’s own copy through the front door, on routes and pages', async () => {
    const { code } = await newCode();
    const cookie = await signInWithCode(code, freshAddress());
    const res = await listProjects(cookie);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect((Array.isArray(body) ? body : body.projects).length).toBe(7);

    pageCookie = cookie;
    try {
      const Page = (await import('@/app/projects/page')).default;
      await expect(throughFrontDoor(cookie, '/projects', () => Page({ searchParams: Promise.resolve({}) } as never))).resolves.toBeTruthy();
    } finally {
      pageCookie = '';
    }
  });

  it('Swap and Suspend end the session: routes answer 401, pages go to /login with the "no longer active" message', async () => {
    const { code, codeId } = await newCode();
    const cookie = await signInWithCode(code, freshAddress());
    expect((await listProjects(cookie)).status).toBe(200);
    const Page = (await import('@/app/projects/page')).default;
    const render = () => throughFrontDoor(cookie, '/projects', () => Page({ searchParams: Promise.resolve({}) } as never));

    await setCode(codeId, { session_counter: 1 }); // what Swap does
    const refused = await listProjects(cookie);
    expect(refused.status).toBe(401);
    // The client turns this into "This access code is no longer active." (components/demo/DemoToasts.tsx).
    expect(refused.headers.get('x-demo-code-inactive')).toBe('1');
    pageCookie = cookie;
    try {
      await expect(render()).rejects.toMatchObject({ digest: expect.stringContaining('/login?error=code_inactive') });
      await setCode(codeId, { session_counter: 0, status: 'suspended' }); // what Suspend does (and raises the counter)
      expect((await listProjects(cookie)).status).toBe(401);
      await expect(render()).rejects.toMatchObject({ digest: expect.stringContaining('/login?error=code_inactive') });
    } finally {
      pageCookie = '';
    }
  });

  it('a sign-in right after Settings reactivates a code works at once, despite the cached suspended state', async () => {
    const { code, codeId } = await newCode();
    await signInWithCode(code, freshAddress());
    const DemoCode = (await import('@/models/DemoCode')).default;
    const { demoCodeState } = await import('@/lib/demo-codes');
    // Suspended, and that state cached (as a refused request would leave it)...
    await control(() => DemoCode.updateOne({ code_id: codeId }, { $set: { status: 'suspended' }, $inc: { session_counter: 1 } }));
    await control(() => demoCodeState(codeId, Date.now()));
    expect((await control(() => demoCodeState(codeId)))!.status).toBe('suspended');
    // ...then reactivated in Settings (another process: no cache reset here).
    await control(() => DemoCode.updateOne({ code_id: codeId }, { $set: { status: 'active' }, $inc: { session_counter: 1 } }));
    const cookie = await signInWithCode(code, freshAddress());
    expect((await listProjects(cookie)).status).toBe(200);
  });

  it('a session names only its own code: under another code, forged, or revoked, it is refused', async () => {
    const a = await newCode();
    const b = await newCode();
    const cookieA = await signInWithCode(a.code, freshAddress());
    await signInWithCode(b.code, freshAddress());
    const { GET } = await import('@/app/api/projects/route');
    const asB = await runWithRequestContext({ requestId: 'x', path: '/api/projects', demoCodeId: b.codeId }, () =>
      GET(new NextRequest('http://localhost/api/projects', { headers: { cookie: cookieA } }), { params: Promise.resolve({}) }),
    );
    expect(asB.status).toBe(401);

    const forged = await new SignJWT({ sub: 'x', code: a.codeId, sc: 0, status: 'active', jti: 'j' })
      .setProtectedHeader({ alg: 'HS256' })
      .setExpirationTime('1h')
      .sign(new TextEncoder().encode('not-the-demo-key-0123456789abcdef0123'));
    expect((await listProjects(`token=${forged}`)).status).toBe(401);

    const RevokedToken = (await import('@/models/RevokedToken')).default;
    const { jti, exp } = decodeJwt(cookieA.slice('token='.length));
    await control(() => RevokedToken.create({ jti, expires_at: new Date((exp as number) * 1000) }));
    expect((await listProjects(cookieA)).status).toBe(401);
  });
});

describe('attempt limits', () => {
  it('5 failed attempts a minute per address, then "Too many attempts"; good codes don’t count; other addresses go on', async () => {
    const { DEMO_TOO_MANY_ATTEMPTS_MESSAGE } = await import('@/lib/demo');
    const { code } = await newCode();
    const address = freshAddress();
    for (let i = 0; i < 3; i++) expect((await postCode({ code }, { address })).status).toBe(200);
    for (let i = 0; i < 5; i++) expect((await postCode({ code: 'ZZZZ-ZZZZ' }, { address })).status).toBe(401);
    const refused = await postCode({ code: 'ZZZZ-ZZZZ' }, { address });
    expect(refused.status).toBe(429);
    expect(await refused.json()).toEqual({ error: DEMO_TOO_MANY_ATTEMPTS_MESSAGE });
    expect((await postCode({ code }, { address })).status).toBe(429);
    expect((await postCode({ code }, { address: freshAddress() })).status).toBe(200);
  });

  it('an overall limit holds across all addresses', async () => {
    const { IpRateWindow } = await import('@/lib/ip-rate-limit');
    const hour = 3_600_000;
    const start = new Date(Date.now() - (Date.now() % hour));
    const key = `code-signin:all:${hour}`;
    await control(() => IpRateWindow.updateOne({ key, window_start: start }, { $set: { count: 300, expires_at: new Date(start.getTime() + 2 * hour) } }, { upsert: true }));
    try {
      expect((await postCode({ code: 'ZZZZ-ZZZZ' }, { address: freshAddress() })).status).toBe(429);
    } finally {
      await control(() => IpRateWindow.updateOne({ key, window_start: start }, { $set: { count: 0 } }));
    }
  });

  it('the counts never hold an address', async () => {
    const rows = await client.db('demo_control').collection('ip_rate_windows').find({}).toArray();
    expect(rows.length).toBeGreaterThan(0);
    const text = JSON.stringify(rows);
    expect(text).not.toContain('198.51.100');
    expect(text).not.toContain(TEST_ADDRESS);
  });
});

// Saves, the blocked list, the caps and the action log: demo-saves.test.ts.
describe('usage', () => {
  it('requests record the code’s last use, at most once a minute', async () => {
    const { code, codeId } = await newCode();
    const cookie = await signInWithCode(code, freshAddress());
    const old = new Date(Date.now() - 3_600_000);
    await setCode(codeId, { last_used_at: old });
    expect((await listProjects(cookie)).status).toBe(200);
    await new Promise((r) => setTimeout(r, 100));
    expect(((await codeRecord(codeId))!.last_used_at as Date).getTime()).toBeGreaterThan(Date.now() - 10_000);
    await setCode(codeId, { last_used_at: old });
    expect((await listProjects(cookie)).status).toBe(200);
    await new Promise((r) => setTimeout(r, 100));
    expect(((await codeRecord(codeId))!.last_used_at as Date).getTime()).toBe(old.getTime());
  });
});

describe('return visits (R2-2)', () => {
  it('after about 12 hours away, every date in the copy moves forward by the time away; changes stay', async () => {
    const { code, codeId } = await newCode();
    await signInWithCode(code, freshAddress());
    const away = 30 * 3_600_000;
    const lastUse = new Date(Date.now() - away);
    // Made during the last visit, an hour before it ended.
    const visitorProject = { _id: new mongoose.Types.ObjectId(), title: 'Made by the visitor', created_at: new Date(lastUse.getTime() - 3_600_000) };
    await copy(codeId).collection('projects').insertOne(visitorProject);
    const thread = (await copy(codeId).collection('updates').findOne({}))!;
    const activity = (await copy(codeId).collection('activitylogs').findOne({}))!;

    await setCode(codeId, { last_used_at: lastUse });
    await signInWithCode(code, freshAddress());

    const DAY = 86_400_000;
    const days = Math.floor(Date.now() / DAY) - Math.floor(lastUse.getTime() / DAY);
    const shiftDay = (d: string) => new Date(new Date(`${d}T00:00:00Z`).getTime() + days * DAY).toISOString().slice(0, 10);
    const thread2 = (await copy(codeId).collection('updates').findOne({ _id: thread._id }))!;
    const moved = thread2.created_at.getTime() - thread.created_at.getTime();
    expect(Math.abs(moved - (away - 60_000))).toBeLessThan(5_000);
    expect(thread2.date).toBe(shiftDay(thread.date));
    const activity2 = (await copy(codeId).collection('activitylogs').findOne({ _id: activity._id }))!;
    expect(activity2.date).toBe(shiftDay(activity.date));
    const mine = (await copy(codeId).collection('projects').findOne({ _id: visitorProject._id }))!;
    expect(mine.title).toBe('Made by the visitor');
    expect(Math.abs(mine.created_at.getTime() - visitorProject.created_at.getTime() - (away - 60_000))).toBeLessThan(5_000);
    expect(mine.created_at.getTime()).toBeLessThan(Date.now());
    expect((await codeRecord(codeId))!.dates_shifted_at).toBeTruthy();
  });

  it('a session still valid after 12+ hours away gets the move on its next request, once', async () => {
    const { code, codeId } = await newCode();
    const cookie = await signInWithCode(code, freshAddress());
    const thread = (await copy(codeId).collection('updates').findOne({}))!;
    const away = 20 * 3_600_000;
    await setCode(codeId, { last_used_at: new Date(Date.now() - away) });
    expect((await listProjects(cookie)).status).toBe(200);
    const moved = (await copy(codeId).collection('updates').findOne({ _id: thread._id }))!;
    expect(Math.abs(moved.created_at.getTime() - thread.created_at.getTime() - (away - 60_000))).toBeLessThan(5_000);
    // The move set last use to now: the next request moves nothing.
    await listProjects(cookie);
    const again = (await copy(codeId).collection('updates').findOne({ _id: thread._id }))!;
    expect(again.created_at.getTime()).toBe(moved.created_at.getTime());
  });

  it('within 12 hours, nothing moves', async () => {
    const { code, codeId } = await newCode();
    await signInWithCode(code, freshAddress());
    const thread = (await copy(codeId).collection('updates').findOne({}))!;
    await setCode(codeId, { last_used_at: new Date(Date.now() - 2 * 3_600_000) });
    await signInWithCode(code, freshAddress());
    const thread2 = (await copy(codeId).collection('updates').findOne({ _id: thread._id }))!;
    expect(thread2.created_at.getTime()).toBe(thread.created_at.getTime());
    expect(thread2.date).toBe(thread.date);
  });
});

describe('codes never in URLs or logs', () => {
  it('a sign-in writes the code into no log line, response header or demo_control record', async () => {
    const { code, codeId } = await newCode();
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) => vi.spyOn(console, level));
    try {
      const address = freshAddress();
      const responses = [
        await postCode({ code: 'ZZZZ-ZZZZ' }, { address }),
        await postCode({ code }, { address }),
        await postCode({ code, confirm: true }, { address }),
      ];
      const cookie = sessionCookieFrom(responses[2]);
      await listProjects(cookie);
      for (const res of responses) {
        for (const [, value] of res.headers) expect(value).not.toContain(code);
        expect(await res.text()).not.toContain(code);
      }
      for (const spy of spies) for (const call of spy.mock.calls) expect(JSON.stringify(call)).not.toContain(code);
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
    for (const name of ['demo_codes', 'demo_actions', 'ip_rate_windows']) {
      const docs = await client.db('demo_control').collection(name).find({}).toArray();
      expect(JSON.stringify(docs)).not.toContain(code);
    }
    expect(((await codeRecord(codeId))!.code_enc as string).includes(code)).toBe(false);
  });
});
