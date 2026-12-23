import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { randomUUID } from 'crypto';
import mongoose from 'mongoose';
import { MongoClient } from 'mongodb';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { NextRequest } from 'next/server';
import { runWithRequestContext } from '@/lib/request-context';
import { setDemoCodeKeys, signInWithCode, throughFrontDoor } from '@/test-utils/demo-session';

/**
 * David (browser pass): "the user can change their name away from the access
 * code. please ensure that this does not somehow break / remove their access
 * and that access is tied to their account, not their name."
 *
 * A demo visitor starts as "Demo Visitor" (v2.0.11; before, they were named
 * after their access code). After a rename: the
 * session and saves keep working; signing out and back in with the code
 * works (sign-in finds the visitor by its fixed demo email, never by name);
 * Settings -> Demo access still shows the code and label; the action log and
 * the save count stay on the code's internal id; notifications, threads and
 * mentions still resolve; and a seeded member's name is refused (409, N6).
 * Swap renames the visitor to the new code only while it still carries the
 * old code as its name.
 */

const pageCookie = '';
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
const freshAddress = () => `198.51.100.${100 + ++addressSeq}`;
const control = <T,>(fn: () => Promise<T>) => runWithRequestContext({ requestId: randomUUID(), path: '/test' }, fn);
const copy = (codeId: string) => client.db(`demo_code_${codeId}`);

/** Settings -> Demo access runs in the real copy, which reaches the demo cluster through DEMO_MONGODB_URI. */
async function asRealCopy<T>(fn: () => Promise<T>): Promise<T> {
  delete process.env.DEMO_MODE;
  process.env.DEMO_MONGODB_URI = mongod.getUri();
  try {
    return await fn();
  } finally {
    process.env.DEMO_MODE = 'true';
    delete process.env.DEMO_MONGODB_URI;
  }
}

type Handler = (req: NextRequest, ctx: { params: Promise<Record<string, string>> }) => Promise<Response>;

async function call(handler: Handler, method: string, path: string, cookie: string, { body, params }: { body?: unknown; params?: Record<string, string> } = {}) {
  return throughFrontDoor(cookie, path, () =>
    handler(
      new NextRequest(`http://localhost${path}`, {
        method,
        headers: { cookie, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      }),
      (params ? { params: Promise.resolve(params) } : {}) as never,
    ),
  );
}

async function me(cookie: string): Promise<{ status: number; user?: { _id: string; name: string } }> {
  const { GET } = await import('@/app/api/auth/me/route');
  const res = await call(GET as unknown as Handler, 'GET', '/api/auth/me', cookie, { params: {} });
  return { status: res.status, user: res.status === 200 ? (await res.json()).user : undefined };
}

async function rename(cookie: string, id: string, name: string) {
  const { PATCH } = await import('@/app/api/accounts/[id]/route');
  return call(PATCH as unknown as Handler, 'PATCH', `/api/accounts/${id}`, cookie, { body: { name }, params: { id } });
}

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri('teamsync-visitor-rename-test');
  process.env.JWT_SECRET = 'test-secret-visitor-rename-0123456789ab';
  process.env.DEMO_MODE = 'true';
  setDemoCodeKeys();
  client = await MongoClient.connect(mongod.getUri());
  const { connectDB } = await import('@/lib/db');
  await connectDB();
}, 120_000);

afterAll(async () => {
  const { closeDemoAdmin } = await import('@/lib/demo-admin');
  await closeDemoAdmin();
  await client?.close();
  await mongoose.disconnect();
  await mongod?.stop();
  for (const k of ['MONGODB_URI', 'JWT_SECRET', 'DEMO_MODE', 'DEMO_CODE_HASH_KEY', 'DEMO_CODE_ENCRYPTION_KEY']) delete process.env[k];
});

describe('a demo visitor who renames away from the access code', () => {
  it('keeps access, saves, its code in Settings, its log and counts, and its notifications and threads', async () => {
    const { createDemoCode } = await import('@/lib/demo-codes');
    const { code, codeId } = await control(() => createDemoCode('Rename test'));
    let cookie = await signInWithCode(code, freshAddress());

    const before = await me(cookie);
    expect(before.status).toBe(200);
    expect(before.user?.name).toBe('Demo Visitor');
    const visitorId = before.user!._id;

    // The rename (normalized, N6).
    const renamed = await rename(cookie, visitorId, '  Riley   Park ');
    expect(renamed.status).toBe(200);
    expect((await renamed.json()).account.name).toBe('Riley Park');

    // The session keeps working, as the same account.
    const after = await me(cookie);
    expect(after.status).toBe(200);
    expect(after.user?._id).toBe(visitorId);
    expect(after.user?.name).toBe('Riley Park');

    // Saves keep working and stay on the code's internal id.
    const { POST: createProject } = await import('@/app/api/projects/route');
    const made = await call(createProject as unknown as Handler, 'POST', '/api/projects', cookie, {
      body: { title: 'After the rename', status: 'active', tracking_mode: 'manual', paths: [], tags: [] },
    });
    expect(made.status).toBe(201);
    await new Promise((r) => setTimeout(r, 150));
    const actions = await client.db('demo_control').collection('demo_actions').find({ code_id: codeId }).toArray();
    // The rename and the new project are logged as saves on the code's id.
    expect(actions.filter((a) => a.outcome === 'saved').length).toBeGreaterThanOrEqual(2);
    expect(actions.some((a) => String(a.action).includes('/api/accounts/'))).toBe(true);
    expect(await client.db('demo_control').collection('demo_actions').countDocuments({ code_id: { $ne: codeId } })).toBe(0);
    const record = await client.db('demo_control').collection('demo_codes').findOne({ code_id: codeId });
    expect(record?.save_count).toBeGreaterThanOrEqual(2);
    expect(record?.label).toBe('Rename test');

    // Sign out, then back in with the same code: the same account, the chosen name kept.
    const { POST: logout } = await import('@/app/api/auth/logout/route');
    const out = await call(logout as unknown as Handler, 'POST', '/api/auth/logout', cookie, { params: {} });
    expect(out.status).toBeLessThan(400);
    cookie = await signInWithCode(code, freshAddress());
    const again = await me(cookie);
    expect(again.status).toBe(200);
    expect(again.user?._id).toBe(visitorId);
    expect(again.user?.name).toBe('Riley Park');

    // Settings -> Demo access still lists the code and its label, with its usage.
    const { demoAccessOverview } = await import('@/lib/demo-admin');
    const overview = await asRealCopy(() => demoAccessOverview());
    const listed = JSON.stringify(overview);
    expect(listed).toContain(code);
    expect(listed).toContain('Rename test');
    expect(listed).not.toContain('Riley Park');

    // The seeded notifications still reach the visitor (by id, not name).
    const { GET: notifications } = await import('@/app/api/accounts/[id]/notifications/route');
    const listedNotes = await call(notifications as unknown as Handler, 'GET', `/api/accounts/${visitorId}/notifications`, cookie, { params: { id: visitorId } });
    expect(listedNotes.status).toBe(200);
    const notes = await listedNotes.json();
    expect((notes.notifications ?? notes.items ?? notes).length).toBeGreaterThan(0);

    // Threads still resolve their authors.
    const project = await copy(codeId).collection('projects').findOne({ title: 'Harbor Mobile 2.0' });
    const { GET: updates } = await import('@/app/api/projects/[id]/updates/route');
    const threads = await call(updates as unknown as Handler, 'GET', `/api/projects/${project!._id}/updates`, cookie, { params: { id: String(project!._id) } });
    expect(threads.status).toBe(200);
    const list = (await threads.json()).threads as Array<Record<string, unknown>>;
    expect(list.length).toBeGreaterThan(0);
    // Each thread's author (by id) is still an account in the copy.
    const ids = new Set((await copy(codeId).collection('accounts').find({}, { projection: { _id: 1 } }).toArray()).map((a) => String(a._id)));
    const authored = list.filter((t) => t.author_id);
    expect(authored.length).toBeGreaterThan(0);
    for (const t of authored) expect(ids.has(String(t.author_id))).toBe(true);

    // Mentions follow the new name, not the code.
    const { parseMentions } = await import('@/lib/mentions');
    const jonah = await copy(codeId).collection('accounts').findOne({ name: 'Jonah Vell' });
    const byNewName = await throughFrontDoor(cookie, '/test', () => parseMentions('thanks @Riley Park', jonah!._id));
    expect(byNewName.map(String)).toEqual([visitorId]);
    const byCode = await throughFrontDoor(cookie, '/test', () => parseMentions(`thanks @${code}`, jonah!._id));
    expect(byCode).toEqual([]);

    // A seeded member's name is taken (N6): 409, by key.
    const taken = await rename(cookie, visitorId, 'JONAH  vell');
    expect(taken.status).toBe(409);
  });
});

describe('Swap renames the visitor only while it still carries the old code', () => {
  it('keeps a chosen name; a visitor still named after the old code takes the new one', async () => {
    const { createDemoCode, generateAccessCode } = await import('@/lib/demo-codes');
    const { swapAccessCode } = await import('@/lib/demo-admin');

    // A visitor who chose a name.
    const chosen = await control(() => createDemoCode('Swap keeps the name'));
    const chosenCookie = await signInWithCode(chosen.code, freshAddress());
    const chosenId = (await me(chosenCookie)).user!._id;
    expect((await rename(chosenCookie, chosenId, 'Morgan Lee')).status).toBe(200);
    const swappedChosen = await asRealCopy(() => swapAccessCode(chosen.codeId, generateAccessCode()));
    const kept = await copy(chosen.codeId).collection('accounts').findOne({ _id: new mongoose.Types.ObjectId(chosenId) });
    expect(kept?.name).toBe('Morgan Lee');
    expect(swappedChosen.code).not.toBe(chosen.code);

    // A visitor still named after the code (a copy seeded before v2.0.11).
    const plain = await control(() => createDemoCode('Swap renames'));
    const plainCookie = await signInWithCode(plain.code, freshAddress());
    const plainId = (await me(plainCookie)).user!._id;
    await copy(plain.codeId).collection('accounts').updateOne({ _id: new mongoose.Types.ObjectId(plainId) }, { $set: { name: plain.code } });
    const swappedPlain = await asRealCopy(() => swapAccessCode(plain.codeId, generateAccessCode()));
    const renamedToNew = await copy(plain.codeId).collection('accounts').findOne({ _id: new mongoose.Types.ObjectId(plainId) });
    expect(renamedToNew?.name).toBe(swappedPlain.code);
    // ...and the next sign-in, with the new code, names them "Demo Visitor" (E2).
    const again = await signInWithCode(swappedPlain.code, freshAddress());
    expect((await me(again)).user?.name).toBe('Demo Visitor');

    // A visitor seeded since v2.0.11 keeps "Demo Visitor" through a swap.
    const fresh = await control(() => createDemoCode('Swap keeps the default'));
    const freshId = (await me(await signInWithCode(fresh.code, freshAddress()))).user!._id;
    await asRealCopy(() => swapAccessCode(fresh.codeId, generateAccessCode()));
    const freshAfter = await copy(fresh.codeId).collection('accounts').findOne({ _id: new mongoose.Types.ObjectId(freshId) });
    expect(freshAfter?.name).toBe('Demo Visitor');
  });
});
