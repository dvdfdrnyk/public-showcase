import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { randomUUID } from 'crypto';
import mongoose from 'mongoose';
import { MongoClient } from 'mongodb';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { runWithRequestContext } from '@/lib/request-context';
import { setDemoCodeKeys, signInWithCode, throughFrontDoor } from '@/test-utils/demo-session';

/**
 * The demo copy's per-request database (lib/demo-db.ts): each access code has
 * its own database, the control models share demo_control, and nothing
 * resolves without a request context. The real copy is covered by
 * demo-db.real.test.ts.
 *
 * DEMO_MODE is set before any model loads, as in the demo process.
 */

let pageCookie = '';
vi.mock('next/headers', async (importOriginal) => {
  const actual = await importOriginal<typeof import('next/headers')>();
  return {
    ...actual,
    cookies: async () => ({
      get: (name: string) =>
        name === 'token' && pageCookie ? { name, value: pageCookie } : undefined,
      getAll: () => (pageCookie ? [{ name: 'token', value: pageCookie }] : []),
      has: (name: string) => name === 'token' && Boolean(pageCookie),
      set: () => undefined,
      delete: () => undefined,
    }),
    headers: async () => new Headers(),
  };
});

const DEFAULT_DB = 'teamsync-demo-db-test';
const PER_CODE_COLLECTIONS = ['accounts', 'projects', 'updates', 'activitylogs', 'notifications', 'moduleinstalls', 'repo_changes'];

let mongod: MongoMemoryServer;
let client: MongoClient;

/** Runs `fn` as a request for access code `code` (no code when undefined). */
function asCode<T>(code: string | undefined, fn: () => Promise<T>): Promise<T> {
  return runWithRequestContext({ requestId: randomUUID(), path: '/test', demoCodeId: code }, fn);
}

async function collectionNames(db: string): Promise<string[]> {
  return (await client.db(db).listCollections().toArray()).map((c) => c.name).sort();
}

async function rawIds(db: string, collection: string): Promise<string[]> {
  const docs = await client.db(db).collection(collection).find({}, { projection: { _id: 1 } }).toArray();
  return docs.map((d) => String(d._id)).sort();
}

const models = () =>
  Promise.all([
    import('@/models/Account'),
    import('@/models/Project'),
    import('@/models/Update'),
    import('@/models/ActivityLog'),
    import('@/models/Notification'),
  ]).then(([a, p, u, l, n]) => ({
    Account: a.default,
    Project: p.default,
    Update: u.default,
    ActivityLog: l.default,
    Notification: n.default,
  }));

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri(DEFAULT_DB);
  process.env.JWT_SECRET = 'test-secret-demo-db-0123456789abcdef';
  process.env.DEMO_MODE = 'true';
  client = await MongoClient.connect(mongod.getUri());
  const { connectDB } = await import('@/lib/db');
  await connectDB();

  // Two codes, each seeded into its own database.
  const { seedDemoData } = await import('@/demo/seed');
  await asCode('alpha', () => seedDemoData());
  await asCode('bravo', () => seedDemoData());

  // Bravo then diverges: no activity history, plus a project of its own with a
  // thread, a notification and a day of activity.
  const { Account, Project, Update, ActivityLog, Notification } = await models();
  await asCode('bravo', async () => {
    const visitor = await Account.findOne({ email: 'visitor@demo.teamsync.test' }).lean<{ _id: unknown }>();
    await ActivityLog.deleteMany({});
    const project = await Project.create({
      title: 'Bravo only',
      slug: 'bravo-only',
      status: 'active',
      tracking_mode: 'manual',
      created_by: visitor!._id,
      created_at: new Date(Date.now() - 30 * 86_400_000),
    });
    const today = new Date().toISOString().slice(0, 10);
    await Update.create({
      project_id: project._id,
      date: today,
      source: 'manual',
      author_id: visitor!._id,
      authorship: { origin: 'manual' },
      synopsis: 'Bravo thread',
    });
    await Notification.create({
      recipient_id: visitor!._id,
      type: 'project_added',
      title: 'Bravo notification',
      body: 'Only in bravo',
      project_id: project._id,
    });
    await ActivityLog.create({ project_id: project._id, date: today, total_changes: 5, intensity: 3 });
  });
}, 120_000);

afterAll(async () => {
  await client?.close();
  await mongoose.disconnect();
  await mongod?.stop();
  delete process.env.MONGODB_URI;
  delete process.env.JWT_SECRET;
  delete process.env.DEMO_MODE;
});

describe('two access codes never see each other’s data', () => {
  it('projects', async () => {
    const { Project } = await models();
    const alpha = await asCode('alpha', () => Project.find({}).lean<Array<{ _id: unknown; slug: string }>>());
    const bravo = await asCode('bravo', () => Project.find({}).lean<Array<{ _id: unknown; slug: string }>>());
    expect(alpha.map((p) => String(p._id)).sort()).toEqual(await rawIds('demo_code_alpha', 'projects'));
    expect(bravo.map((p) => String(p._id)).sort()).toEqual(await rawIds('demo_code_bravo', 'projects'));
    expect(alpha).toHaveLength(7);
    expect(bravo).toHaveLength(8);
    expect(alpha.some((p) => p.slug === 'bravo-only')).toBe(false);
    expect(bravo.some((p) => p.slug === 'bravo-only')).toBe(true);
    const alphaIds = new Set(alpha.map((p) => String(p._id)));
    expect(bravo.some((p) => alphaIds.has(String(p._id)))).toBe(false);
  });

  it('threads', async () => {
    const { Update } = await models();
    const alpha = await asCode('alpha', () => Update.find({}).lean<Array<{ _id: unknown; synopsis: string }>>());
    const bravo = await asCode('bravo', () => Update.find({}).lean<Array<{ _id: unknown; synopsis: string }>>());
    expect(alpha.map((t) => String(t._id)).sort()).toEqual(await rawIds('demo_code_alpha', 'updates'));
    expect(bravo.map((t) => String(t._id)).sort()).toEqual(await rawIds('demo_code_bravo', 'updates'));
    expect(bravo.length).toBe(alpha.length + 1);
    expect(alpha.some((t) => t.synopsis === 'Bravo thread')).toBe(false);
    expect(bravo.some((t) => t.synopsis === 'Bravo thread')).toBe(true);
  });

  it('notifications', async () => {
    const { Account, Notification } = await models();
    const read = (code: string) =>
      asCode(code, async () => {
        const visitor = await Account.findOne({ email: 'visitor@demo.teamsync.test' }).lean<{ _id: unknown }>();
        return Notification.find({ recipient_id: visitor!._id }).lean<Array<{ title: string }>>();
      });
    const alpha = await read('alpha');
    const bravo = await read('bravo');
    expect(alpha.length).toBeGreaterThan(0);
    expect(bravo.length).toBe(alpha.length + 1);
    expect(alpha.some((n) => n.title === 'Bravo notification')).toBe(false);
    expect(bravo.some((n) => n.title === 'Bravo notification')).toBe(true);
  });

  it('the activity aggregation (the projects list’s lookup by ActivityLog.collection.name)', async () => {
    const { getActivitySortedProjects } = await import('@/lib/projects');
    type Row = { slug: string; sparkline_data: number[] };
    const alpha: Row[] = await asCode('alpha', () => getActivitySortedProjects({ status: 'active' }));
    const bravo: Row[] = await asCode('bravo', () => getActivitySortedProjects({ status: 'active' }));
    // Alpha keeps its seeded history; bravo's was cleared, so its lookup finds
    // none for the same sample project, and finds bravo's own new day.
    expect(alpha.find((p) => p.slug === 'harbor-mobile-2')!.sparkline_data.length).toBeGreaterThan(0);
    expect(bravo.find((p) => p.slug === 'harbor-mobile-2')!.sparkline_data).toEqual([]);
    expect(alpha.some((p) => p.slug === 'bravo-only')).toBe(false);
    expect(bravo.find((p) => p.slug === 'bravo-only')!.sparkline_data).toEqual([3]);
  });

  it('concurrent requests for the two codes stay apart', async () => {
    const { Project } = await models();
    const codes = Array.from({ length: 30 }, (_, i) => (i % 2 === 0 ? 'alpha' : 'bravo'));
    const counts = await Promise.all(
      codes.map((code) =>
        asCode(code, async () => {
          await new Promise((r) => setTimeout(r, Math.random() * 15));
          const n = await Project.countDocuments({});
          await new Promise((r) => setImmediate(r));
          return { code, n, again: await Project.countDocuments({}) };
        }),
      ),
    );
    for (const { code, n, again } of counts) {
      expect(n).toBe(code === 'alpha' ? 7 : 8);
      expect(again).toBe(n);
    }
  });
});

describe('where the data lands', () => {
  it('the seed’s direct inserts go to the code’s own database, and the default database stays empty', async () => {
    expect(await client.db('demo_code_alpha').collection('accounts').countDocuments()).toBe(6);
    expect(await client.db('demo_code_alpha').collection('projects').countDocuments()).toBe(7);
    expect(await collectionNames(DEFAULT_DB)).toEqual([]);
    expect(mongoose.connection.readyState).toBe(0);
  });

  it('a code’s database holds only the per-code collections; the control models use demo_control', async () => {
    const RevokedToken = (await import('@/models/RevokedToken')).default;
    const { ActionRateWindow } = await import('@/lib/quota');
    const { Project, ActivityLog } = await models();
    await asCode('alpha', async () => {
      expect(Project.db.name).toBe('demo_code_alpha');
      expect(ActivityLog.collection.name).toBe('activitylogs');
      expect(RevokedToken.db.name).toBe('demo_control');
      await RevokedToken.create({ jti: 'alpha-jti', expires_at: new Date(Date.now() + 60_000) });
      await ActionRateWindow.findOne({});
    });
    for (const code of ['alpha', 'bravo']) {
      const names = await collectionNames(`demo_code_${code}`);
      expect(names.every((n) => PER_CODE_COLLECTIONS.includes(n))).toBe(true);
      expect(names).toContain('projects');
    }
    expect(await collectionNames('demo_control')).toContain('revokedtokens');
    expect(await client.db('demo_control').collection('revokedtokens').countDocuments()).toBe(1);
    // RevokedToken was loaded after the last connectDB, so its build is
    // mongoose's own (Model.init), started when it was compiled there.
    await asCode(undefined, () => RevokedToken.init());
    const indexes = await client.db('demo_control').collection('revokedtokens').indexes();
    expect(indexes.some((ix) => ix.expireAfterSeconds === 0)).toBe(true);
    expect(await collectionNames(DEFAULT_DB)).toEqual([]);
  });

  it('connectDB builds every control model’s indexes on demo_control (lib/model-indexes.ts)', async () => {
    await Promise.all([
      import('@/models/RevokedToken'),
      import('@/models/AuditLog'),
      import('@/lib/ip-rate-limit'),
      import('@/lib/quota'),
      import('@/lib/machine-rate-limit'),
      import('@/models/DemoCode'),
      import('@/models/DemoAction'),
    ]);
    const { CONTROL_MODELS } = await import('@/lib/demo-db');
    const { connectDB } = await import('@/lib/db');
    await connectDB();
    const missing: string[] = [];
    for (const name of CONTROL_MODELS) {
      const base = mongoose.models[name];
      expect(base, name).toBeDefined();
      const built = await client.db('demo_control').collection(base.collection.collectionName).indexes();
      for (const [fields, options] of base.schema.indexes()) {
        const match = built.find((ix) => JSON.stringify(ix.key) === JSON.stringify(fields));
        const ok =
          match &&
          Boolean(match.unique) === Boolean(options.unique) &&
          match.expireAfterSeconds === options.expireAfterSeconds;
        if (!ok) missing.push(`${name} ${JSON.stringify(fields)}`);
      }
    }
    expect(missing).toEqual([]);
    expect(await collectionNames(DEFAULT_DB)).toEqual([]);
    expect(mongoose.connection.readyState).toBe(0);
  });
});

describe('fails closed', () => {
  it('a model used outside a request is refused', async () => {
    const { DemoDatabaseError } = await import('@/lib/demo-db');
    const { Project, Account } = await models();
    const RevokedToken = (await import('@/models/RevokedToken')).default;
    expect(() => Project.find({})).toThrow(DemoDatabaseError);
    expect(() => Account.findOne({})).toThrow(/outside a request/);
    expect(() => RevokedToken.findOne({})).toThrow(/outside a request/);
    expect(() => new Project({ title: 'x' })).toThrow(/outside a request/);
    const { getActivitySortedProjects } = await import('@/lib/projects');
    await expect(getActivitySortedProjects({ status: 'active' })).rejects.toThrow(DemoDatabaseError);
  });

  it('a request without an access code gets no per-code data, but reaches demo_control', async () => {
    const { Project } = await models();
    const RevokedToken = (await import('@/models/RevokedToken')).default;
    await asCode(undefined, async () => {
      expect(() => Project.find({})).toThrow(/without an access code/);
      expect(await RevokedToken.findOne({ jti: 'nope' }).lean()).toBeNull();
    });
  });

  it('a malformed access code id is refused', async () => {
    const { Project } = await models();
    await asCode('../admin', async () => {
      expect(() => Project.find({})).toThrow(/malformed access code id/);
    });
    await asCode('', async () => {
      expect(() => Project.find({})).toThrow(/without an access code/);
    });
  });

  it('every other model is refused, even with a code', async () => {
    const others = await Promise.all([
      import('@/models/SystemConfig'),
      import('@/models/RequestLog'),
      import('@/models/InboxCache'),
      import('@/models/RepoCache'),
      import('@/models/WikilinkIndex'),
      import('@/models/Snapshot'),
      import('@/models/SchedulerLease'),
      import('@/models/EmailEvent'),
      import('@/models/MachineCredential'),
    ]);
    await asCode('alpha', async () => {
      for (const mod of others) {
        expect(() => mod.default.findOne({})).toThrow(/is not available in the demo/);
      }
    });
  });

  it('GridFS is refused', async () => {
    const { getGridFSBucket } = await import('@/lib/gridfs');
    await asCode('alpha', async () => {
      expect(() => getGridFSBucket()).toThrow(/File storage is switched off in demo mode/);
    });
  });

  it('a query that bypassed the routing fails on the unopened default connection', async () => {
    const base = mongoose.models.Project;
    expect(base).toBeDefined();
    await asCode('alpha', async () => {
      await expect(base.findOne({}).exec()).rejects.toThrow(/initial connection/);
    });
  });
});

describe('a page with no request context refuses', () => {
  it('the projects page renders for a code, and refuses outside a request (as when prerendered)', async () => {
    // Alpha's copy was seeded above: give it an access code record, and sign in.
    setDemoCodeKeys();
    const DemoCode = (await import('@/models/DemoCode')).default;
    const { codeLookupHash, encryptAccessCode } = await import('@/lib/demo-codes');
    await asCode(undefined, () =>
      DemoCode.create({
        code_id: 'alpha',
        lookup_hash: codeLookupHash('ALPH-AAAA'),
        code_enc: encryptAccessCode('ALPH-AAAA'),
        label: 'Alpha',
        copy_state: 'ready',
      }),
    );
    const cookie = await signInWithCode('ALPH-AAAA');
    pageCookie = cookie.slice('token='.length);
    const { DemoDatabaseError } = await import('@/lib/demo-db');
    const Page = (await import('@/app/projects/page')).default;
    try {
      await expect(throughFrontDoor(cookie, '/projects', () => Page({ searchParams: Promise.resolve({}) } as never))).resolves.toBeTruthy();
      await expect(Page({ searchParams: Promise.resolve({}) } as never)).rejects.toThrow(DemoDatabaseError);
      // The same session in a request for another code is no session there.
      await expect(asCode('bravo', () => Page({ searchParams: Promise.resolve({}) } as never))).rejects.toThrow(
        /NEXT_REDIRECT/,
      );
    } finally {
      pageCookie = '';
    }
  });
});
