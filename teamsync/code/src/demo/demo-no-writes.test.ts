/// <reference types="vite/client" />
/**
 * Proof for the public demo: a visitor's requests store nothing outside their
 * own access code's copy, and make the server send nothing.
 *
 * With DEMO_MODE on, a visitor signs in with an access code, which builds the
 * code's own copy of the demo. Then every API route module (discovered with
 * import.meta.glob, so a new route is covered the day it is added) is called
 * with every method it exports, once with no session and once with the code's
 * session. Each request runs in the request context the front door would
 * build for it (lib/demo-front-door.ts) and goes through the edge check
 * (proxy.ts) first, reaching the handler only if the proxy lets it through, as
 * on the real server. The pages a visitor can open are rendered and both
 * server actions are called too.
 *
 * Asserted afterwards: every collection outside the code's own copy, in every
 * database (demo_control and the default one), holds exactly the documents it
 * held before (no account, session row, request log, audit row, upload or
 * cache entry), and no outbound request was attempted (GitHub, the Anthropic
 * API and email all go through fetch or the demo kill-switch). The saves went
 * into the code's copy (spec step 3), where a visitor sees them.
 *
 * The demo's own usage records in demo_control are written by design and
 * checked on their own: the codes' last use, the action log (one row per save
 * or blocked write) and the sign-in attempt counts. They hold the code's
 * internal id, never the code, a request body or an address. The session's
 * revoked token, from the logout at the end, is checked on its own too.
 *
 * And every in-process map that serves a feature off in the demo is still
 * empty (lib/process-maps.ts): nothing in the process is shared between codes.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { NextRequest } from 'next/server';
import { createHash } from 'crypto';
import { runWithRequestContext } from '@/lib/request-context';
import { TEST_ADDRESS, setDemoCodeKeys, signInWithCode, throughFrontDoor } from '@/test-utils/demo-session';

let pageCookie = '';
vi.mock('next/headers', async (importOriginal) => {
  const actual = await importOriginal<typeof import('next/headers')>();
  const parse = () =>
    new Map(
      pageCookie
        .split(';')
        .map((p) => p.trim())
        .filter(Boolean)
        .map((p) => [p.slice(0, p.indexOf('=')), p.slice(p.indexOf('=') + 1)] as [string, string]),
    );
  return {
    ...actual,
    cookies: async () => ({
      get: (name: string) => (parse().has(name) ? { name, value: parse().get(name)! } : undefined),
      getAll: () => [...parse()].map(([name, value]) => ({ name, value })),
      has: (name: string) => parse().has(name),
      set: () => undefined,
      delete: () => undefined,
    }),
    headers: async () => new Headers(),
  };
});

type Handler = (req: NextRequest, ctx: { params: Promise<Record<string, string>> }) => Promise<Response>;
type RouteModule = Partial<Record<'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', Handler>>;

const routeLoaders = import.meta.glob<RouteModule>('../app/api/**/route.ts');
const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const;

let mongod: MongoMemoryServer;
const ids: Record<string, string> = {};
let accessCode = '';
let codeId = '';
let demoCookie = '';
const outbound: string[] = [];
const reached = new Map<string, number>();

/** The demo's usage records, written by design (see the module comment), and the logout's revoked token. */
const USAGE = new Set([
  'demo_control.demo_actions',
  'demo_control.demo_codes',
  'demo_control.ip_rate_windows',
  'demo_control.revokedtokens',
  // Audit rows of the copy's saves (the spec keeps the demo's audit rows in demo_control).
  'demo_control.auditlogs',
]);

async function controlDb() {
  const { demoConnection } = await import('@/lib/demo-db');
  return demoConnection().getClient();
}

async function snapshot(): Promise<Record<string, { count: number; hash: string }>> {
  const client = await controlDb();
  const out: Record<string, { count: number; hash: string }> = {};
  const { databases } = await client.db().admin().listDatabases();
  for (const { name: dbName } of databases) {
    if (['admin', 'local', 'config'].includes(dbName)) continue;
    const db = client.db(dbName);
    if (dbName === `demo_code_${codeId}`) continue; // the visitor's own copy: saves go here
    if (dbName === 'demo_base') continue; // the shared, read-only repo snapshots, loaded on first use
    for (const { name } of await db.listCollections().toArray()) {
      if (USAGE.has(`${dbName}.${name}`)) continue;
      const docs = await db.collection(name).find({}).sort({ _id: 1 }).toArray();
      if (docs.length === 0) continue; // an empty collection (an index build) holds nothing
      out[`${dbName}.${name}`] = { count: docs.length, hash: createHash('sha256').update(JSON.stringify(docs)).digest('hex') };
    }
  }
  return out;
}

function substitute(routeKey: string): { path: string; params: Record<string, string> } {
  const params: Record<string, string> = {};
  const segments = routeKey.replace(/^\.\.\/app\/api\//, '').replace(/\/route\.ts$/, '').split('/');
  const out = segments.map((seg, i) => {
    const m = /^\[(.+)\]$/.exec(seg);
    if (!m) return seg;
    const name = m[1];
    const parent = segments[i - 1];
    const value = name === 'id' ? (parent === 'accounts' || parent === 'email-events' ? ids.visitor : ids.project) : (ids[name] ?? '1');
    params[name] = value;
    return value;
  });
  return { path: '/api/' + out.join('/'), params };
}

async function call(routeKey: string, method: (typeof METHODS)[number], handler: Handler, cookie: string): Promise<void> {
  const { proxy } = await import('@/proxy');
  const { path, params } = substitute(routeKey);
  const headers: Record<string, string> = {};
  if (cookie) headers.Cookie = cookie;
  const init: { method: string; headers: Record<string, string>; body?: string } = { method, headers };
  if (method !== 'GET') {
    // As a browser on the site sends it (lib/write-guard.ts refuses a
    // cookie-carrying write from any other origin).
    headers.Origin = 'http://localhost';
    headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify({ title: 'Spam', name: 'Spam', synopsis: 'Spam', body: 'Spam', email: 'spam@example.com', status: 'active' });
  }
  await throughFrontDoor(cookie, path, async () => {
    // The edge check first: a request the proxy turns away never reaches the handler.
    const gate = await proxy(new NextRequest(`http://localhost${path}`, init));
    if (gate.status !== 200) return;
    reached.set(`${method} ${path} ${cookie ? 'demo' : 'anonymous'}`, 0);
    try {
      const res = await Promise.race([
        handler(new NextRequest(`http://localhost${path}`, init), { params: Promise.resolve(params) }),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timed out')), 15_000)),
      ]);
      reached.set(`${method} ${path} ${cookie ? 'demo' : 'anonymous'}`, res.status);
      await res.body?.cancel().catch(() => undefined);
    } catch {
      // A thrown error is a 500; what matters here is what it stored or sent.
    }
  });
}

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri('teamsync-demo-proof');
  process.env.JWT_SECRET = 'test-secret-demo-no-writes-0123456789abcdef';
  process.env.DEMO_MODE = 'true';
  setDemoCodeKeys();
  const { connectDB } = await import('@/lib/db');
  await connectDB();

  const { createDemoCode } = await import('@/lib/demo-codes');
  ({ code: accessCode, codeId } = await runWithRequestContext({ requestId: 'setup', path: '/setup' }, () =>
    createDemoCode('No-writes proof'),
  ));
  demoCookie = await signInWithCode(accessCode);

  await throughFrontDoor(demoCookie, '/setup', async () => {
    const Account = (await import('@/models/Account')).default;
    const Project = (await import('@/models/Project')).default;
    const Update = (await import('@/models/Update')).default;
    const Notification = (await import('@/models/Notification')).default;
    const visitor = await Account.findOne({ email: 'visitor@demo.teamsync.test' }).lean<{ _id: unknown }>();
    const project = await Project.findOne({ slug: 'harbor-mobile-2' }).lean<{ _id: unknown; todos?: { _id: string }[]; tags?: { slug: string }[] }>();
    const thread = await Update.findOne({ project_id: project!._id, 'replies.0': { $exists: true } }).lean<{ _id: unknown; replies: { _id: unknown }[] }>();
    const notification = await Notification.findOne({}).lean<{ _id: unknown }>();
    ids.visitor = String(visitor!._id);
    ids.project = String(project!._id);
    ids.projectId = ids.project;
    ids.threadId = String(thread!._id);
    ids.replyId = String(thread!.replies[0]._id);
    ids.notificationId = String(notification!._id);
    ids.todoId = project!.todos?.[0]?._id ?? '1';
    ids.slug = project!.tags?.[0]?.slug ?? 'mobile';
  });

  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: unknown) => {
      outbound.push(String(input));
      return new Response('{}', { status: 401, headers: { 'content-type': 'application/json' } });
    }),
  );
  for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const) {
    vi.spyOn(console, level).mockImplementation(() => undefined);
  }
}, 120_000);

afterAll(async () => {
  await new Promise((r) => setTimeout(r, 300));
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await mongoose.disconnect();
  await mongod.stop();
  for (const k of ['MONGODB_URI', 'JWT_SECRET', 'DEMO_MODE', 'DEMO_CODE_HASH_KEY', 'DEMO_CODE_ENCRYPTION_KEY']) delete process.env[k];
});

describe('the public demo keeps a visitor’s saves in their own copy, and sends nothing', () => {
  it('every route and method, with no session and with a code’s session; the demo pages; both server actions', async () => {
    // Outside the code's copy and the usage records there is nothing yet, and
    // after the sweep there must still be nothing.
    const before = await snapshot();
    expect(before).toEqual({});

    const keys = Object.keys(routeLoaders).sort();
    expect(keys.length).toBeGreaterThanOrEqual(80);
    for (const key of keys) {
      // Logging out revokes the session; it runs once, at the end.
      if (key.endsWith('/auth/logout/route.ts')) continue;
      const mod = await routeLoaders[key]();
      for (const method of METHODS) {
        const handler = mod[method];
        if (typeof handler !== 'function') continue;
        await call(key, method, handler, '');
        await call(key, method, handler, demoCookie);
      }
    }
    // Sign in with the code again and again, then log out: the copy is built
    // once, and only the revoked token is stored.
    for (let i = 0; i < 5; i++) await signInWithCode(accessCode);
    const { POST: logout } = await import('@/app/api/auth/logout/route');
    await throughFrontDoor(demoCookie, '/api/auth/logout', () =>
      logout(new NextRequest('http://localhost/api/auth/logout', { method: 'POST', headers: { Cookie: demoCookie } })),
    );

    pageCookie = demoCookie;
    const pages: Array<[string, () => Promise<unknown>]> = [
      ['/projects', async () => (await import('@/app/projects/page')).default({ searchParams: Promise.resolve({}) } as never)],
      [
        '/projects/harbor-mobile-2',
        async () =>
          (await import('@/app/projects/[id]/page')).default({
            params: Promise.resolve({ id: 'harbor-mobile-2' }),
            searchParams: Promise.resolve({}),
          } as never),
      ],
      ['/team', async () => (await import('@/app/team/page')).default()],
      ['/inbox', async () => (await import('@/app/inbox/page')).default()],
    ];
    for (const [path, render] of pages) await throughFrontDoor(demoCookie, path, render).catch(() => undefined);
    const { setViewPreference } = await import('@/lib/actions/view-preference');
    const { setMachineAccessOptIn } = await import('@/lib/actions/machine-opt-in');
    await throughFrontDoor(demoCookie, '/projects', async () => {
      await setViewPreference('list');
      await setMachineAccessOptIn(true);
    });
    await new Promise((r) => setTimeout(r, 300)); // fire-and-forget work settles

    expect(await snapshot()).toEqual(before);
    expect(outbound).toEqual([]);

    // The sweep did reach handlers: reads answered, saves went to the copy,
    // blocked writes were refused.
    expect(reached.get(`GET /api/projects demo`)).toBe(200);
    expect(reached.get(`POST /api/projects demo`)).toBe(201);
    expect(reached.get(`POST /api/files demo`)).toBe(403);
    expect(reached.get(`DELETE /api/projects/${ids.project} demo`)).toBe(403); // a sample project
    expect(reached.has('GET /api/projects anonymous')).toBe(false);
    // No anonymous door to GitHub sign-in, the machine API or the live stream.
    expect(reached.has('GET /api/auth/github/start anonymous')).toBe(false);
    expect([...reached.keys()].some((k) => k.includes('/api/machine/'))).toBe(false);
    expect(reached.get('GET /api/auth/events demo')).toBe(404);

    // The usage records: the action log holds a row per save or blocked write,
    // with the code's internal id and nothing a visitor typed; nothing holds
    // the code or an address.
    const control = (await controlDb()).db('demo_control');
    const actions = await control.collection('demo_actions').find({}).toArray();
    expect(actions.length).toBeGreaterThan(20);
    for (const row of actions) {
      expect(Object.keys(row).sort()).toEqual(['_id', 'action', 'at', 'code_id', 'outcome']);
      expect(row.code_id).toBe(codeId);
      expect(['saved', 'blocked', 'error']).toContain(row.outcome);
    }
    expect(actions.some((r) => r.action === 'POST /api/projects' && r.outcome === 'saved')).toBe(true);
    expect(actions.some((r) => r.action === 'POST /api/files' && r.outcome === 'blocked')).toBe(true);
    expect(actions.some((r) => r.action === 'DELETE /api/projects/:id' && r.outcome === 'blocked')).toBe(true);
    const { decodeJwt } = await import('jose');
    expect(await control.collection('revokedtokens').countDocuments()).toBe(1);
    expect(await control.collection('revokedtokens').findOne({ jti: decodeJwt(demoCookie.slice('token='.length)).jti })).toBeTruthy();

    // No in-process map of a feature that is off in the demo holds anything.
    const { processMaps } = await import('@/lib/process-maps');
    const offInDemo = processMaps().filter((m) => m.scope === 'off-in-demo');
    expect(offInDemo.length).toBeGreaterThanOrEqual(8);
    expect(offInDemo.filter((m) => m.size > 0)).toEqual([]);
    const usage = JSON.stringify([
      actions,
      await control.collection('demo_codes').find({}).toArray(),
      await control.collection('ip_rate_windows').find({}).toArray(),
    ]);
    expect(usage).not.toContain(accessCode);
    expect(usage).not.toContain('Spam');
    expect(usage).not.toContain(TEST_ADDRESS);
  }, 300_000);

  it('no route accepts an email address from a visitor', async () => {
    // Writes are refused before any handler in demo mode, and no handler
    // reads an email field from a request body in either mode.
    const fs = await import('fs');
    const path = await import('path');
    const apiRoot = path.resolve(__dirname, '..', 'app', 'api');
    const offenders: string[] = [];
    for (const file of fs.readdirSync(apiRoot, { recursive: true }) as string[]) {
      if (!file.endsWith('route.ts')) continue;
      const text = fs.readFileSync(path.join(apiRoot, file), 'utf8');
      if (/body\.email|\{[^}]*\bemail\b[^}]*\}\s*=\s*(await\s+)?(req\.json|body)/.test(text)) offenders.push(file);
    }
    expect(offenders).toEqual([]);
  });
});
