import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import mongoose, { Schema, type Model } from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

/**
 * On a fresh database every model of the real copy has its indexes once
 * connectDB has returned (lib/model-indexes.ts). The models are loaded before
 * the connection opens, as route modules load them, which is the case where
 * mongoose's own automatic build fails with bufferCommands off.
 * demo-db.test.ts covers demo_control in the demo copy.
 */

const MODEL_MODULES = [
  () => import('@/models/Account'),
  () => import('@/models/ActivityLog'),
  () => import('@/models/AuditLog'),
  () => import('@/models/EmailEvent'),
  () => import('@/models/InboxCache'),
  () => import('@/models/MachineCredential'),
  () => import('@/models/ModuleInstall'),
  () => import('@/models/Notification'),
  () => import('@/models/Project'),
  () => import('@/models/RepoCache'),
  () => import('@/models/RequestLog'),
  () => import('@/models/RevokedToken'),
  () => import('@/models/SchedulerLease'),
  () => import('@/models/Snapshot'),
  () => import('@/models/SystemConfig'),
  () => import('@/models/Update'),
  () => import('@/models/WikilinkIndex'),
  () => import('@/lib/ip-rate-limit'),
  () => import('@/lib/quota'),
  () => import('@/lib/machine-rate-limit'),
];

interface IndexInfo {
  key: Record<string, unknown>;
  unique?: boolean;
  expireAfterSeconds?: number;
}

interface CheckedModel {
  modelName: string;
  schema: Schema;
  collection: { indexes(): Promise<unknown[]> };
}

async function missingIndexes(model: CheckedModel): Promise<string[]> {
  const built = (await model.collection.indexes()) as IndexInfo[];
  const missing: string[] = [];
  for (const [fields, options] of model.schema.indexes()) {
    const want = JSON.stringify(fields);
    const match = built.find((ix) => JSON.stringify(ix.key) === want);
    const ok =
      match &&
      Boolean(match.unique) === Boolean(options.unique) &&
      match.expireAfterSeconds === options.expireAfterSeconds;
    if (!ok) missing.push(`${model.modelName} ${want} ${JSON.stringify(options)}`);
  }
  return missing;
}

let mongod: MongoMemoryServer;

beforeAll(async () => {
  delete process.env.DEMO_MODE;
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri('teamsync-fresh-indexes-test');
  for (const load of MODEL_MODULES) await load();
  expect(mongoose.connection.readyState).toBe(0);
  const { connectDB } = await import('@/lib/db');
  await connectDB();
}, 120_000);

afterAll(async () => {
  await mongoose.disconnect();
  await mongod?.stop();
  delete process.env.MONGODB_URI;
});

describe('indexes on a fresh database (the real copy)', () => {
  it('every model compiled before the connection opened has all its schema indexes', async () => {
    const names = mongoose.connection.modelNames();
    expect(names).toHaveLength(MODEL_MODULES.length);
    const missing: string[] = [];
    for (const name of names) missing.push(...(await missingIndexes(mongoose.connection.model(name))));
    expect(missing).toEqual([]);
  });

  it('includes the cron lease’s unique key, the audit log’s TTL and the action rate window’s', async () => {
    const db = mongoose.connection.db!;
    const lease = await db.collection('scheduler_lease').indexes();
    expect(lease.some((ix) => ix.key.lease_key === 1 && ix.unique === true)).toBe(true);
    const audit = await db.collection('auditlogs').indexes();
    expect(audit.some((ix) => typeof ix.expireAfterSeconds === 'number' && ix.expireAfterSeconds > 0)).toBe(true);
    const windows = await db.collection('actionratewindows').indexes();
    expect(windows.length).toBeGreaterThan(1);
  });

  it('two instances racing for the cron lease leave one holder and one row', async () => {
    const { acquireLease } = await import('@/jobs/lease');
    const SchedulerLease = (await import('@/models/SchedulerLease')).default;
    // Without the unique index two simultaneous upserts can both insert; one
    // round may not show it, so race several.
    for (let round = 0; round < 25; round++) {
      await SchedulerLease.deleteMany({});
      const won = await Promise.all(['a', 'b', 'c', 'd'].map((id) => acquireLease(`instance-${id}`)));
      expect(await SchedulerLease.countDocuments({}), `round ${round}`).toBe(1);
      expect(won.filter(Boolean), `round ${round}`).toHaveLength(1);
    }
    await SchedulerLease.deleteMany({});
  });

  it('a model compiled after the connection opened gets its indexes on the next connect', async () => {
    const schema = new Schema({ late_key: String }, { autoIndex: false });
    schema.index({ late_key: 1 }, { unique: true });
    const Late = mongoose.model('LateIndexedModel', schema);
    const { connectDB } = await import('@/lib/db');
    await connectDB();
    expect(await missingIndexes(Late)).toEqual([]);
    mongoose.deleteModel('LateIndexedModel');
    await mongoose.connection.db!.dropCollection('lateindexedmodels');
  });

  it('a failed build is logged, not thrown, and later connects do not try it again at once', async () => {
    const { buildIndexesOnce } = await import('./model-indexes');
    const log: string[] = [];
    const owner = {};
    let calls = 0;
    const broken = {
      modelName: 'Broken',
      createIndexes: async () => {
        calls += 1;
        throw new Error('index conflict');
      },
    } as unknown as Model<unknown>;
    await buildIndexesOnce(owner, [broken], (m) => log.push(m));
    await buildIndexesOnce(owner, [broken], (m) => log.push(m));
    expect(calls).toBe(1);
    expect(log).toEqual(['[db] could not build the indexes of Broken: index conflict']);
  });

  it('builds one model at a time, in order, even when two connects ask at once', async () => {
    const { buildIndexesOnce } = await import('./model-indexes');
    const owner = {};
    let running = 0;
    let most = 0;
    const order: string[] = [];
    const model = (modelName: string) => ({
      modelName,
      prepareIndexes: async () => {
        order.push(`prepare ${modelName}`);
      },
      createIndexes: async () => {
        running += 1;
        most = Math.max(most, running);
        await new Promise((resolve) => setTimeout(resolve, 5));
        order.push(`build ${modelName}`);
        running -= 1;
      },
    });
    const first = ['A', 'B', 'C', 'D'].map(model);
    const second = ['C', 'D', 'E', 'F'].map(model);
    await Promise.all([buildIndexesOnce(owner, first), buildIndexesOnce(owner, second)]);
    expect(most).toBe(1);
    expect(order).toEqual(['A', 'B', 'C', 'D', 'E', 'F'].flatMap((n) => [`prepare ${n}`, `build ${n}`]));
  });

  it('a failed prepareIndexes is logged and the build is skipped', async () => {
    const { buildIndexesOnce } = await import('./model-indexes');
    const log: string[] = [];
    let built = false;
    await buildIndexesOnce(
      {},
      [
        {
          modelName: 'Unprepared',
          prepareIndexes: async () => {
            throw new Error('cleanup refused');
          },
          createIndexes: async () => {
            built = true;
          },
        },
      ],
      (m) => log.push(m),
    );
    expect(built).toBe(false);
    expect(log).toEqual(['[db] could not build the indexes of Unprepared: cleanup refused']);
  });
});

describe('the cron lease on a database that already holds duplicate rows', () => {
  // A production database that ran without the unique index can hold two
  // `global` rows. The build must clean that up itself, so a deploy needs no
  // manual delete.
  async function databaseWithDuplicates(name: string) {
    const conn = await mongoose.createConnection(mongod.getUri(name)).asPromise();
    const now = Date.now();
    await conn.db!.collection('scheduler_lease').insertMany([
      { lease_key: 'global', holder_id: 'old', acquired_at: new Date(now - 120_000), expires_at: new Date(now + 60_000) },
      { lease_key: 'global', holder_id: 'newest', acquired_at: new Date(now - 10_000), expires_at: new Date(now + 290_000) },
      { lease_key: 'global', holder_id: 'middle', acquired_at: new Date(now - 60_000), expires_at: new Date(now + 200_000) },
    ]);
    // The real copy's lease schema, with its prepareIndexes, on a database of its own.
    const schema = mongoose.connection.model('SchedulerLease').schema;
    const Lease = conn.model('SchedulerLease', schema, 'scheduler_lease') as unknown as Model<unknown>;
    return { conn, Lease };
  }

  it('without the cleanup, the unique index cannot be built (the case being fixed)', async () => {
    const { conn } = await databaseWithDuplicates('teamsync-lease-dupes-control');
    const failure = await conn.db!
      .collection('scheduler_lease')
      .createIndex({ lease_key: 1 }, { unique: true })
      .then(() => null, (err: Error) => err.message);
    expect(failure).toMatch(/E11000|duplicate key/);
    await conn.close();
  });

  it('keeps the row that expires last, deletes the rest, then builds the unique index', async () => {
    const { conn, Lease } = await databaseWithDuplicates('teamsync-lease-dupes');
    const { buildIndexesOnce } = await import('./model-indexes');
    const log: string[] = [];
    await buildIndexesOnce(conn, [Lease], (m) => log.push(m));
    expect(log).toEqual([]);
    const rows = await conn.db!.collection('scheduler_lease').find({}).toArray();
    expect(rows.map((r) => r.holder_id)).toEqual(['newest']);
    expect(await missingIndexes(Lease)).toEqual([]);
    const indexes = await conn.db!.collection('scheduler_lease').indexes();
    expect(indexes.some((ix) => ix.key.lease_key === 1 && ix.unique === true)).toBe(true);
    await conn.close();
  });
});
