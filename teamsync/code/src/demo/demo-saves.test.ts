import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { randomUUID } from 'crypto';
import mongoose from 'mongoose';
import { MongoClient } from 'mongodb';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { NextRequest } from 'next/server';
import { runWithRequestContext } from '@/lib/request-context';
import { setDemoCodeKeys, signInWithCode, throughFrontDoor } from '@/test-utils/demo-session';

/**
 * Saves in a code's copy (spec step 3): writes run through the real handlers
 * into the copy, the blocked list answers with the blocked-action toast, the
 * per-code caps, sample projects (no delete; archive and restore work), the
 * two server actions, and logout revoking the session. Every request goes
 * through the front door's request context (test-utils/demo-session.ts).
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

function control<T>(fn: () => Promise<T>): Promise<T> {
  return runWithRequestContext({ requestId: randomUUID(), path: '/test' }, fn);
}

async function visitor(): Promise<{ code: string; codeId: string; cookie: string }> {
  const { createDemoCode } = await import('@/lib/demo-codes');
  const { code, codeId } = await control(() => createDemoCode('Saves test'));
  return { code, codeId, cookie: await signInWithCode(code, freshAddress()) };
}

const copy = (codeId: string) => client.db(`demo_code_${codeId}`);
const actions = (codeId: string) =>
  client.db('demo_control').collection('demo_actions').find({ code_id: codeId }).sort({ at: 1 }).toArray();
const settle = () => new Promise((r) => setTimeout(r, 150));

type Handler = (req: NextRequest, ctx: { params: Promise<Record<string, string>> }) => Promise<Response>;

/** Calls a route handler as the front door would, with `cookie`. */
async function call(
  handler: Handler,
  method: string,
  path: string,
  cookie: string,
  { body, params }: { body?: unknown; params?: Record<string, string> } = {},
): Promise<Response> {
  return throughFrontDoor(cookie, path, () =>
    handler(
      new NextRequest(`http://localhost${path}`, {
        method,
        headers: { cookie, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      }),
      // As Next.js calls a route: no params at all when it has no dynamic segments.
      (params ? { params: Promise.resolve(params) } : {}) as never,
    ),
  );
}

async function setCode(codeId: string, set: Record<string, unknown>) {
  const DemoCode = (await import('@/models/DemoCode')).default;
  const { forgetDemoCodeState } = await import('@/lib/demo-codes');
  await control(() => DemoCode.updateOne({ code_id: codeId }, { $set: set }));
  forgetDemoCodeState(codeId);
}

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri('teamsync-demo-saves-test');
  process.env.JWT_SECRET = 'test-secret-demo-saves-0123456789abcdef';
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

describe('saves', () => {
  it('a write runs through the real handler into the copy, is marked for the save toast, logged as saved and counted', async () => {
    const { codeId, cookie } = await visitor();
    const { POST } = await import('@/app/api/projects/route');
    const res = await call(POST as Handler, 'POST', '/api/projects', cookie, { body: { title: 'Visitor project', tracking_mode: 'manual' } });
    expect(res.status).toBe(201);
    expect(res.headers.get('x-demo-saved')).toBe('1');
    expect(await copy(codeId).collection('projects').findOne({ title: 'Visitor project' })).toBeTruthy();
    await settle();
    expect((await actions(codeId)).map((r) => [r.action, r.outcome])).toEqual([['POST /api/projects', 'saved']]);
    const record = await client.db('demo_control').collection('demo_codes').findOne({ code_id: codeId });
    expect(record!.save_count).toBe(1);
  });

  it('a refused write (bad input) is logged as an error, not a save', async () => {
    const { codeId, cookie } = await visitor();
    const { POST } = await import('@/app/api/projects/route');
    const res = await call(POST as Handler, 'POST', '/api/projects', cookie, { body: { tracking_mode: 'nonsense' } });
    expect(res.status).toBe(400);
    expect(res.headers.get('x-demo-saved')).toBeNull();
    await settle();
    expect((await actions(codeId)).map((r) => r.outcome)).toEqual(['error']);
  });
});

describe('the blocked list', () => {
  it('maps each write to its blocked action, and lets the rest save', async () => {
    const { demoBlockedActionFor } = await import('@/lib/demo-blocked');
    const cases: Array<[string, string, string | null]> = [
      ['POST', '/api/files', 'uploads'],
      ['POST', '/api/updates/t1/regenerate-synopsis', 'ai'],
      ['POST', '/api/admin/rebootstrap', 'admin'],
      ['POST', '/api/machine/token', 'machine'],
      ['PATCH', '/api/auth/accounts/a1/status', 'accounts'],
      ['DELETE', '/api/accounts/a1', 'accounts'],
      ['POST', '/api/projects/p1/github/preview', 'migrate'],
      ['PUT', '/api/projects/p1/repo/file/write', 'repoFiles'],
      ['POST', '/api/projects/p1/repo/merge', 'repoFiles'],
      ['PATCH', '/api/projects/p1/obsidian-mode', 'github'],
      ['POST', '/api/projects/p1/wikilinks/rebuild', 'github'],
      ['POST', '/api/auth/github/unlink', 'github'],
      ['POST', '/api/modules/share', 'github'],
      ['POST', '/api/modules/seed', 'github'],
      // Saves into the copy:
      ['POST', '/api/projects', null],
      ['PATCH', '/api/projects/p1', null],
      ['DELETE', '/api/projects/p1', null],
      ['PATCH', '/api/accounts/a1', null],
      ['POST', '/api/updates/t1/replies', null],
      ['PUT', '/api/projects/p1/todos', null],
      ['POST', '/api/modules', null],
      ['PATCH', '/api/notifications/n1/read', null],
      // Tasks, importing and linking a curated repo, and the repo tab's refresh (spec R2-1):
      ['POST', '/api/projects/p1/inbox', null],
      ['PATCH', '/api/projects/p1/inbox/3', null],
      ['POST', '/api/projects/p1/inbox/3/sub-issues', null],
      ['POST', '/api/projects/p1/repo/refresh', null],
      ['POST', '/api/projects/p1/github/link', null],
      ['POST', '/api/projects/p1/github/unlink', null],
      ['POST', '/api/projects/p1/github/check-access', null],
      ['POST', '/api/projects/import', null],
      ['POST', '/api/github/import/preview', null],
    ];
    for (const [method, path, action] of cases) expect([method, path, demoBlockedActionFor(method, path)]).toEqual([method, path, action]);
  });

  it('a blocked write answers 403 with the blocked-action toast, is logged as blocked and changes nothing', async () => {
    const { codeId, cookie } = await visitor();
    const before = await copy(codeId).collection('updates').find({}).toArray();
    const thread = before[0];
    const route = await import('@/app/api/updates/[threadId]/regenerate-synopsis/route');
    const path = `/api/updates/${thread._id}/regenerate-synopsis`;
    const res = await call(route.POST as Handler, 'POST', path, cookie, { body: {}, params: { threadId: String(thread._id) } });
    expect(res.status).toBe(403);
    expect(res.headers.get('x-demo-blocked')).toBe('ai');
    expect(await res.json()).toMatchObject({ error: 'Demo copy: the AI synopsis is switched off in the demo.' });
    await settle();
    expect((await actions(codeId)).map((r) => [r.action, r.outcome])).toEqual([['POST /api/updates/:threadId/regenerate-synopsis', 'blocked']]);
    expect(await copy(codeId).collection('updates').find({}).toArray()).toEqual(before);
  });
});

describe('sample projects (spec decision 6)', () => {
  it('a sample project can’t be deleted and its flag can’t be cleared; archive and restore work; the visitor’s own project deletes', async () => {
    const { codeId, cookie } = await visitor();
    const sample = (await copy(codeId).collection('projects').findOne({ slug: 'harbor-mobile-2' }))!;
    expect(sample.demo_sample).toBe(true);
    const id = String(sample._id);
    const route = await import('@/app/api/projects/[id]/route');

    const del = await call(route.DELETE as Handler, 'DELETE', `/api/projects/${id}`, cookie, { params: { id } });
    expect(del.status).toBe(403);
    expect(del.headers.get('x-demo-blocked')).toBe('sampleDelete');
    expect(await copy(codeId).collection('projects').findOne({ _id: sample._id })).toBeTruthy();

    const clear = await call(route.PATCH as Handler, 'PATCH', `/api/projects/${id}`, cookie, { body: { demo_sample: false, title: 'Renamed' }, params: { id } });
    expect(clear.status).toBe(200);
    const renamed = (await copy(codeId).collection('projects').findOne({ _id: sample._id }))!;
    expect(renamed.title).toBe('Renamed');
    expect(renamed.demo_sample).toBe(true);

    const archive = await call(route.PATCH as Handler, 'PATCH', `/api/projects/${id}`, cookie, { body: { status: 'archived' }, params: { id } });
    expect(archive.status).toBe(200);
    const list = await import('@/app/api/projects/route');
    const archived = await (await call(list.GET as Handler, 'GET', '/api/projects?status=archived', cookie)).json();
    expect(archived.projects.map((p: { _id: string }) => p._id)).toContain(id);
    const restore = await call(route.PATCH as Handler, 'PATCH', `/api/projects/${id}`, cookie, { body: { status: 'active' }, params: { id } });
    expect(restore.status).toBe(200);
    const active = await (await call(list.GET as Handler, 'GET', '/api/projects', cookie)).json();
    expect(active.projects.map((p: { _id: string }) => p._id)).toContain(id);

    const created = await call(list.POST as Handler, 'POST', '/api/projects', cookie, { body: { title: 'Mine', tracking_mode: 'manual' } });
    const mine = String((await created.json()).project._id);
    const gone = await call(route.DELETE as Handler, 'DELETE', `/api/projects/${mine}`, cookie, { params: { id: mine } });
    expect(gone.status).toBe(200);
    expect(await copy(codeId).collection('projects').findOne({ title: 'Mine' })).toBeNull();
  });
});

describe('per-code caps', () => {
  it('a full copy refuses new saves with the size message, but deletes still go through', async () => {
    const { codeId, cookie } = await visitor();
    const list = await import('@/app/api/projects/route');
    const created = await call(list.POST as Handler, 'POST', '/api/projects', cookie, { body: { title: 'Mine', tracking_mode: 'manual' } });
    const mine = String((await created.json()).project._id);
    await settle();
    await setCode(codeId, { copy_bytes: 6 * 1024 * 1024 });
    const refused = await call(list.POST as Handler, 'POST', '/api/projects', cookie, { body: { title: 'More', tracking_mode: 'manual' } });
    expect(refused.status).toBe(429);
    expect(refused.headers.get('x-demo-limit')).toBe('size');
    const route = await import('@/app/api/projects/[id]/route');
    expect((await call(route.DELETE as Handler, 'DELETE', `/api/projects/${mine}`, cookie, { params: { id: mine } })).status).toBe(200);
  });

  it('500 saves in a day, then the daily message', async () => {
    const { codeId, cookie } = await visitor();
    const now = new Date();
    await client
      .db('demo_control')
      .collection('demo_actions')
      .insertMany(Array.from({ length: 500 }, () => ({ code_id: codeId, at: now, action: 'POST /api/projects', outcome: 'saved' })));
    const list = await import('@/app/api/projects/route');
    const refused = await call(list.POST as Handler, 'POST', '/api/projects', cookie, { body: { title: 'More', tracking_mode: 'manual' } });
    expect(refused.status).toBe(429);
    expect(refused.headers.get('x-demo-limit')).toBe('daily');
    expect(await copy(codeId).collection('projects').findOne({ title: 'More' })).toBeNull();
  });
});

describe('server actions', () => {
  it('the view preference saves into the copy; automated access is blocked and saves nothing', async () => {
    const { codeId, cookie } = await visitor();
    const { setViewPreference } = await import('@/lib/actions/view-preference');
    const { setMachineAccessOptIn } = await import('@/lib/actions/machine-opt-in');
    pageCookie = cookie;
    try {
      await throughFrontDoor(cookie, '/projects', () => setViewPreference('list'));
      expect(await throughFrontDoor(cookie, '/settings', () => setMachineAccessOptIn(true))).toEqual({ blocked: 'machine' });
    } finally {
      pageCookie = '';
    }
    const account = (await copy(codeId).collection('accounts').findOne({ email: 'visitor@demo.teamsync.test' }))!;
    expect(account.view_preference).toBe('list');
    expect(account.machine_access_opt_in).not.toBe(true);
    expect((await actions(codeId)).map((r) => [r.action, r.outcome])).toEqual([
      ['ACTION setViewPreference', 'saved'],
      ['ACTION setMachineAccessOptIn', 'blocked'],
    ]);
  });
});

describe('logout', () => {
  it('revokes the session in demo_control', async () => {
    const { cookie } = await visitor();
    const { POST } = await import('@/app/api/auth/logout/route');
    const res = await throughFrontDoor(cookie, '/api/auth/logout', () =>
      POST(new NextRequest('http://localhost/api/auth/logout', { method: 'POST', headers: { cookie } })),
    );
    expect(res.status).toBe(200);
    const { decodeJwt } = await import('jose');
    const { jti } = decodeJwt(cookie.slice('token='.length));
    expect(await client.db('demo_control').collection('revokedtokens').findOne({ jti })).toBeTruthy();
    const list = await import('@/app/api/projects/route');
    expect((await call(list.GET as Handler, 'GET', '/api/projects', cookie)).status).toBe(401);
  });
});
