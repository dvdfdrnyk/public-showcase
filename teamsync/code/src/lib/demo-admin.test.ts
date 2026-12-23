import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'crypto';
import mongoose from 'mongoose';
import { MongoClient, ObjectId } from 'mongodb';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { NextRequest } from 'next/server';
import { makeAuthCookie } from '@/test-utils/auth';
import { setDemoCodeKeys } from '@/test-utils/demo-session';
import { runWithRequestContext } from '@/lib/request-context';

/**
 * Settings → Demo access in the real copy (spec step 4, lib/demo-admin.ts),
 * against two servers: the live cluster (MONGODB_URI) and the demo cluster
 * (DEMO_MONGODB_URI). Covers New code, Swap (the visitor renamed), Suspend
 * (archive, then drop, freeing the slot), Reactivate (restore or fresh; keep
 * the code or a new one), the slot cap, the host-only guard, and, last, that
 * nothing of the demo's ever reached the live database.
 */

let live: MongoMemoryServer;
let demo: MongoMemoryServer;
let liveClient: MongoClient;
let demoClient: MongoClient;
let hostCookie: string;
let memberCookie: string;

const LIVE_DB = 'teamsync-live';
const control = () => demoClient.db('demo_control');
const copyOf = (codeId: string) => demoClient.db(`demo_code_${codeId}`);

type Handler = (req: NextRequest, ctx: { params: Promise<Record<string, string>> }) => Promise<Response>;

async function call(handler: Handler, method: string, path: string, cookie: string, body?: unknown, params?: Record<string, string>) {
  return runWithRequestContext({ requestId: randomUUID(), path }, () =>
    handler(
      new NextRequest(`http://localhost${path}`, {
        method,
        headers: { cookie, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      }),
      { params: Promise.resolve(params ?? {}) },
    ),
  );
}

const routes = {
  list: async () => (await import('@/app/api/admin/demo-access/route')) as unknown as { GET: Handler; POST: Handler },
  swap: async () => (await import('@/app/api/admin/demo-access/[codeId]/swap/route')) as unknown as { POST: Handler },
  suspend: async () => (await import('@/app/api/admin/demo-access/[codeId]/suspend/route')) as unknown as { POST: Handler },
  reactivate: async () => (await import('@/app/api/admin/demo-access/[codeId]/reactivate/route')) as unknown as { POST: Handler },
};

async function overview(cookie = hostCookie) {
  const { GET } = await routes.list();
  return call(GET, 'GET', '/api/admin/demo-access', cookie);
}

async function create(label: string, code: string) {
  const { POST } = await routes.list();
  return call(POST, 'POST', '/api/admin/demo-access', hostCookie, { label, code });
}

/** A code's copy as the demo copy would have built it (the visitor named after the code). */
async function fakeCopy(codeId: string, code: string): Promise<void> {
  const db = copyOf(codeId);
  await db.collection('accounts').insertMany([
    { _id: new ObjectId(), name: code, email: 'visitor@demo.invalid', role: 'member', created_at: new Date('2026-12-01T10:00:00Z') },
    { _id: new ObjectId(), name: 'Ada Brightwater', email: 'ada@demo.invalid', role: 'host', created_at: new Date('2026-11-01T10:00:00Z') },
  ]);
  await db.collection('accounts').createIndex({ email: 1 }, { unique: true });
  await db.collection('repo_changes').createIndex({ repo: 1, number: 1 }, { unique: true });
  await db.collection('repo_changes').insertOne({ repo: 'teamsync-sample-co/harbor-mobile', number: 11, created: true, fields: { title: 'Visitor task' } });
  await db.collection('projects').insertOne({ title: 'Harbor Mobile 2.0', updated_at: new Date('2026-12-10T08:00:00Z') });
  await control().collection('demo_codes').updateOne(
    { code_id: codeId },
    {
      $set: {
        copy_state: 'ready',
        seeded_at: new Date('2026-12-01T10:00:00Z'),
        dates_offset_ms: 86_400_000,
        dates_offset_days: 1,
        copy_bytes: 4_000,
        save_count: 7,
        last_used_at: new Date(),
      },
    },
  );
}

const codeRecord = (codeId: string) => control().collection('demo_codes').findOne({ code_id: codeId });

beforeAll(async () => {
  delete process.env.DEMO_MODE;
  [live, demo] = await Promise.all([MongoMemoryServer.create(), MongoMemoryServer.create()]);
  process.env.MONGODB_URI = live.getUri(LIVE_DB);
  process.env.DEMO_MONGODB_URI = demo.getUri();
  process.env.JWT_SECRET = 'test-secret-demo-admin-0123456789abcdef';
  process.env.DEMO_SLOT_CAP = '3';
  setDemoCodeKeys();
  liveClient = await MongoClient.connect(live.getUri());
  demoClient = await MongoClient.connect(demo.getUri());
  const { connectDB } = await import('@/lib/db');
  await connectDB();
  // Every model the real copy loads, the demo cluster's own included.
  await Promise.all([import('@/models/DemoCode'), import('@/models/DemoAction'), import('@/models/RepoChange'), import('@/lib/demo-codes')]);
  const Account = (await import('@/models/Account')).default;
  const host = await Account.create({ name: 'Host', email: 'da-host@example.com', status: 'active', role: 'host' });
  const member = await Account.create({ name: 'Member', email: 'da-member@example.com', status: 'active' });
  hostCookie = await makeAuthCookie(String(host._id));
  memberCookie = await makeAuthCookie(String(member._id));
}, 120_000);

afterAll(async () => {
  const { closeDemoAdmin } = await import('@/lib/demo-admin');
  await closeDemoAdmin();
  await mongoose.disconnect();
  await liveClient?.close();
  await demoClient?.close();
  await Promise.all([live?.stop(), demo?.stop()]);
  for (const k of ['MONGODB_URI', 'DEMO_MONGODB_URI', 'JWT_SECRET', 'DEMO_SLOT_CAP', 'DEMO_CODE_HASH_KEY', 'DEMO_CODE_ENCRYPTION_KEY']) delete process.env[k];
});

describe('who may use it', () => {
  it('a host only, in the real copy only, and only where the demo cluster is configured', async () => {
    expect((await overview(memberCookie)).status).toBe(403);
    // As in a demo process: DEMO_MODE, and MONGODB_URI is the demo cluster (the
    // demo copy's connectDB builds demo_control's indexes there).
    const liveUri = process.env.MONGODB_URI;
    process.env.DEMO_MODE = 'true';
    process.env.MONGODB_URI = process.env.DEMO_MONGODB_URI;
    try {
      // The demo copy turns a real session away before the route (401), and the route itself answers 404 there.
      expect((await overview()).status).toBe(401);
      const { demoAccessGuard } = await import('@/app/api/admin/demo-access/_shared');
      expect(demoAccessGuard({ role: 'host' })!.status).toBe(404);
    } finally {
      delete process.env.DEMO_MODE;
      process.env.MONGODB_URI = liveUri;
    }
    const uri = process.env.DEMO_MONGODB_URI;
    delete process.env.DEMO_MONGODB_URI;
    try {
      const res = await overview();
      expect([res.status, (await res.json()).error]).toEqual([503, 'not_configured']);
    } finally {
      process.env.DEMO_MONGODB_URI = uri;
    }
    const ok = await overview();
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ lastUse: null, active: 0, suspended: 0, cap: 3, free: 3, codes: [] });
  });

  it('refuses a demo cluster address that is the live database', async () => {
    const { demoAccessOverview, closeDemoAdmin } = await import('@/lib/demo-admin');
    const uri = process.env.DEMO_MONGODB_URI;
    await closeDemoAdmin();
    process.env.DEMO_MONGODB_URI = process.env.MONGODB_URI;
    try {
      await expect(demoAccessOverview()).rejects.toThrow(/must not be the live database/);
    } finally {
      process.env.DEMO_MONGODB_URI = uri;
    }
  });
});

describe('New code', () => {
  it('stores the code shown, hashed and encrypted only, and lists it decrypted with the summary numbers', async () => {
    const res = await create('Acme · Platform Engineer', 'k7m4-q9tx');
    expect(res.status).toBe(201);
    const made = await res.json();
    expect(made).toMatchObject({ code: 'K7M4-Q9TX', label: 'Acme · Platform Engineer' });
    const record = await codeRecord(made.codeId);
    expect(record).toMatchObject({ status: 'active', label: 'Acme · Platform Engineer', session_counter: 0 });
    expect(JSON.stringify(record)).not.toContain('K7M4');
    const list = await (await overview()).json();
    expect(list).toMatchObject({ active: 1, suspended: 0, cap: 3, free: 2 });
    expect(list.codes[0]).toMatchObject({ codeId: made.codeId, code: 'K7M4-Q9TX', status: 'active', saveCount: 0, archive: null });
  });

  it('refuses a label over 80 characters or with control or invisible characters, before any code is made', async () => {
    for (const label of ['L'.repeat(81), 'Acme\nPlatform', 'Acme\u202EmocA', 'Ac\u200Bme', 'Acme\u0007', '\uFEFFAcme']) {
      const res = await create(label, 'H2RW-8PZD');
      expect(res.status, JSON.stringify(label)).toBe(400);
      expect(await res.json()).toEqual({ error: 'invalid_label' });
    }
    const list = await (await overview()).json();
    expect(list.codes.map((c: { code: string }) => c.code)).not.toContain('H2RW-8PZD');
    // Exactly 80 characters (TEXT.demoLabel) passes the label check: the label
    // is checked first, so what is refused here is the code (0 is not in the alphabet).
    const atLimit = `Globex · ${'G'.repeat(80 - 'Globex · '.length)}`;
    expect(atLimit).toHaveLength(80);
    const res = await create(atLimit, 'H2RW-8PZ0');
    expect([res.status, (await res.json()).error]).toEqual([400, 'invalid_code']);
  });

  it('refuses a missing label, a malformed code, a code in use, and a fourth active code over the cap of 3', async () => {
    expect((await create('  ', 'H2RW-8PZD')).status).toBe(400);
    expect((await create('Initech', 'H2RW-8PZ0')).status).toBe(400); // 0 is not in the alphabet
    const taken = await create('Initech', 'K7M4-Q9TX');
    expect([taken.status, (await taken.json()).error]).toEqual([409, 'code_taken']);
    expect((await create('Initech', 'H2RW-8PZD')).status).toBe(201);
    expect((await create('Globex', 'T9VB-3LKQ')).status).toBe(201);
    const full = await create('Hooli', 'M5NC-6YEF');
    expect([full.status, (await full.json()).error]).toEqual([409, 'slots_full']);
  });
});

describe('Swap, Suspend, Reactivate', () => {
  let codeId: string;

  beforeAll(async () => {
    const list = await (await overview()).json();
    codeId = list.codes.find((c: { code: string }) => c.code === 'K7M4-Q9TX').codeId;
    await fakeCopy(codeId, 'K7M4-Q9TX');
  });

  it('Swap: a new code for the same copy; old sessions end, the visitor is renamed, the data stays', async () => {
    const before = await codeRecord(codeId);
    const { POST } = await routes.swap();
    const res = await call(POST, 'POST', `/api/admin/demo-access/${codeId}/swap`, hostCookie, { code: 'P4QW-RT7S' }, { codeId });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ label: 'Acme · Platform Engineer', oldCode: 'K7M4-Q9TX', code: 'P4QW-RT7S' });
    const after = await codeRecord(codeId);
    const { codeLookupHash } = await import('@/lib/demo-codes');
    expect(after!.lookup_hash).toBe(codeLookupHash('P4QW-RT7S'));
    expect(after!.session_counter).toBe(before!.session_counter + 1);
    const names = (await copyOf(codeId).collection('accounts').find({}).toArray()).map((a) => a.name).sort();
    expect(names).toEqual(['Ada Brightwater', 'P4QW-RT7S']);
    expect(await copyOf(codeId).collection('repo_changes').countDocuments()).toBe(1);
    // A code already in use, and one that is busy, are refused.
    const taken = await call(POST, 'POST', `/api/admin/demo-access/${codeId}/swap`, hostCookie, { code: 'H2RW-8PZD' }, { codeId });
    expect([taken.status, (await taken.json()).error]).toEqual([409, 'code_taken']);
  });

  it('Suspend: the code stops at once, its copy is archived and its database dropped, freeing the slot', async () => {
    const before = await codeRecord(codeId);
    const { POST } = await routes.suspend();
    // Through the route, with its real wait for the demo copy's cached code state.
    const started = Date.now();
    const res = await call(POST, 'POST', `/api/admin/demo-access/${codeId}/suspend`, hostCookie, undefined, { codeId });
    expect(res.status).toBe(200);
    expect(Date.now() - started).toBeGreaterThanOrEqual(5_000);
    expect(await res.json()).toEqual({ label: 'Acme · Platform Engineer', code: 'P4QW-RT7S' });
    const after = await codeRecord(codeId);
    expect(after).toMatchObject({ status: 'suspended', copy_state: 'none', admin_op: null, session_counter: before!.session_counter + 1 });
    const dbs = (await demoClient.db().admin().listDatabases()).databases.map((d) => d.name);
    expect(dbs).not.toContain(`demo_code_${codeId}`);
    const archive = await control().collection('archives').findOne({ code_id: codeId });
    expect(archive).toMatchObject({ save_count: 7, counts: { accounts: 2, repo_changes: 1, projects: 1 } });
    const list = await (await overview()).json();
    expect(list).toMatchObject({ active: 2, suspended: 1, free: 1 });
    expect(list.codes.find((c: { codeId: string }) => c.codeId === codeId)).toMatchObject({
      status: 'suspended',
      archive: { saves: 7 },
    });
    // A second click changes nothing.
    const again = await call(POST, 'POST', `/api/admin/demo-access/${codeId}/suspend`, hostCookie, undefined, { codeId });
    expect(again.status).toBe(200);
  }, 30_000);

  it('Reactivate, restoring its archived changes under a new code: every document and index comes back, the visitor renamed', async () => {
    const { POST } = await routes.reactivate();
    const res = await call(POST, 'POST', `/api/admin/demo-access/${codeId}/reactivate`, hostCookie, { data: 'restore', code: 'Z8XC-V2BN' }, { codeId });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ label: 'Acme · Platform Engineer', code: 'Z8XC-V2BN', data: 'restore' });
    const record = await codeRecord(codeId);
    expect(record).toMatchObject({ status: 'active', copy_state: 'ready', save_count: 7, dates_offset_ms: 86_400_000, dates_offset_days: 1, admin_op: null });
    expect(record!.seeded_at).toEqual(new Date('2026-12-01T10:00:00Z'));
    const db = copyOf(codeId);
    const accounts = await db.collection('accounts').find({}).sort({ created_at: 1 }).toArray();
    expect(accounts.map((a) => a.name)).toEqual(['Ada Brightwater', 'Z8XC-V2BN']);
    expect(accounts[0].created_at).toBeInstanceOf(Date);
    expect(accounts[0]._id).toBeInstanceOf(ObjectId);
    const indexes = (await db.collection('repo_changes').indexes()).map((i) => [i.name, i.unique ?? false]);
    expect(indexes).toContainEqual(['repo_1_number_1', true]);
    expect((await db.collection('accounts').indexes()).map((i) => i.name)).toContain('email_1');
  });

  it('Reactivate on a fresh copy, keeping the code: no copy until the next sign-in seeds one', async () => {
    const { suspendAccessCode } = await import('@/lib/demo-admin');
    await suspendAccessCode(codeId, { settleMs: 0 });
    const { POST } = await routes.reactivate();
    const res = await call(POST, 'POST', `/api/admin/demo-access/${codeId}/reactivate`, hostCookie, { data: 'fresh' }, { codeId });
    expect(await res.json()).toEqual({ label: 'Acme · Platform Engineer', code: 'Z8XC-V2BN', data: 'fresh' });
    expect(await codeRecord(codeId)).toMatchObject({
      status: 'active',
      copy_state: 'none',
      seeded_at: null,
      save_count: 0,
      dates_offset_ms: 0,
    });
    const dbs = (await demoClient.db().admin().listDatabases()).databases.map((d) => d.name);
    expect(dbs).not.toContain(`demo_code_${codeId}`);
  });

  it('Reactivate is refused when every slot is taken, and restore without an archive', async () => {
    const { suspendAccessCode } = await import('@/lib/demo-admin');
    await suspendAccessCode(codeId, { settleMs: 0 });
    // Fill the freed slot.
    expect((await create('Hooli', 'M5NC-6YEF')).status).toBe(201);
    const { POST } = await routes.reactivate();
    const full = await call(POST, 'POST', `/api/admin/demo-access/${codeId}/reactivate`, hostCookie, { data: 'fresh' }, { codeId });
    expect([full.status, (await full.json()).error]).toEqual([409, 'slots_full']);
    const list = await (await overview()).json();
    const hooli = list.codes.find((c: { label: string }) => c.label === 'Hooli');
    await suspendAccessCode(hooli.codeId, { settleMs: 0 });
    await control().collection('archives').deleteOne({ code_id: codeId });
    const none = await call(POST, 'POST', `/api/admin/demo-access/${codeId}/reactivate`, hostCookie, { data: 'restore' }, { codeId });
    expect([none.status, (await none.json()).error]).toEqual([409, 'no_archive']);
    expect(await codeRecord(codeId)).toMatchObject({ status: 'suspended', admin_op: null });
  });

  it('a Suspend that stopped part way is finished by the next one, and never replaces an archive with an empty one', async () => {
    const list = await (await overview()).json();
    const globex = list.codes.find((c: { label: string }) => c.label === 'Globex');
    await fakeCopy(globex.codeId, 'T9VB-3LKQ');
    // As if a Suspend claimed the code and then failed before archiving.
    await control().collection('demo_codes').updateOne({ code_id: globex.codeId }, { $set: { status: 'suspended' } });
    const { suspendAccessCode } = await import('@/lib/demo-admin');
    await suspendAccessCode(globex.codeId, { settleMs: 0 });
    const archive = await control().collection('archives').findOne({ code_id: globex.codeId });
    expect(archive!.counts).toEqual({ accounts: 2, repo_changes: 1, projects: 1 });
    // The copy is gone; a further run (copy_state reset by hand) keeps the archive.
    await control().collection('demo_codes').updateOne({ code_id: globex.codeId }, { $set: { copy_state: 'ready' } });
    await suspendAccessCode(globex.codeId, { settleMs: 0 });
    expect((await control().collection('archives').findOne({ code_id: globex.codeId }))!.counts).toEqual(archive!.counts);
  });

  it('one operation at a time: a code under way is busy', async () => {
    const list = await (await overview()).json();
    const initech = list.codes.find((c: { label: string }) => c.label === 'Initech');
    await control().collection('demo_codes').updateOne({ code_id: initech.codeId }, { $set: { admin_op: 'suspending', admin_op_at: new Date() } });
    const { POST } = await routes.swap();
    const busy = await call(POST, 'POST', `/api/admin/demo-access/${initech.codeId}/swap`, hostCookie, { code: 'W3ER-TY6U' }, { initech: initech.codeId, codeId: initech.codeId });
    expect([busy.status, (await busy.json()).error]).toEqual([409, 'busy']);
    await control().collection('demo_codes').updateOne({ code_id: initech.codeId }, { $set: { admin_op: null, admin_op_at: null } });
  });
});

describe('the audit log', () => {
  it('records each Demo access action, by the code\'s internal id only', async () => {
    const rows = await liveClient.db(LIVE_DB).collection('auditlogs').find({ action: /^demo_code_/ }).toArray();
    const actions = new Set(rows.map((r) => r.action));
    for (const action of ['demo_code_created', 'demo_code_swapped', 'demo_code_suspended', 'demo_code_reactivated']) {
      expect(actions, action).toContain(action);
    }
    for (const row of rows) expect(row.target_path).toMatch(/^demo-code\/[a-z0-9]+$/);
    const text = JSON.stringify(rows);
    for (const code of ['K7M4', 'P4QW', 'Z8XC', 'Acme']) expect(text).not.toContain(code);
  });
});

describe('the live database', () => {
  it('holds nothing of the demo: no demo_control, no copies, no demo collections, and the demo models refuse use there', async () => {
    const liveDbs = (await liveClient.db().admin().listDatabases()).databases.map((d) => d.name).sort();
    expect(liveDbs.filter((n) => !['admin', 'config', 'local'].includes(n))).toEqual([LIVE_DB]);
    const liveCollections = (await liveClient.db(LIVE_DB).listCollections().toArray()).map((c) => c.name);
    expect(liveCollections.filter((n) => /demo|archive|repo_changes/.test(n))).toEqual([]);
    expect(mongoose.models.DemoCode).toBeUndefined();
    const DemoCode = (await import('@/models/DemoCode')).default;
    expect(() => DemoCode.countDocuments).toThrow(/only on the demo cluster/);
    // Everything went to the demo cluster.
    // The admin wrote the codes and the archives; anything else in demo_control
    // is a control model's collection, built by the demo copy's own connect in
    // the test above that ran as the demo copy.
    const demoCollections = (await control().listCollections().toArray()).map((c) => c.name).sort();
    expect(demoCollections).toEqual(expect.arrayContaining(['archives', 'demo_codes']));
    const controlCollections = ['revokedtokens', 'auditlogs', 'ip_rate_windows', 'actionratewindows', 'machineratewindows', 'demo_actions'];
    expect(demoCollections.filter((n) => !['archives', 'demo_codes'].includes(n) && !controlCollections.includes(n))).toEqual([]);
  });
});
