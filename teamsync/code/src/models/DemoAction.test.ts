import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import mongoose from 'mongoose';
import { MongoClient } from 'mongodb';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { KEEP } from '@/lib/limits';

/**
 * The demo's action log expires after KEEP.demoActionDays: a TTL index on
 * `at`, built on demo_control when the demo copy connects (lib/demo-db.ts),
 * also on a deployment whose collection still has the old `{ at: -1 }` index
 * or an `{ at: 1 }` index without the TTL. DEMO_MODE is set before any model
 * loads, as in the demo process.
 */

const TTL_SECONDS = KEEP.demoActionDays * 24 * 60 * 60;

let mongod: MongoMemoryServer;
let client: MongoClient;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri('teamsync-demo-action-test');
  process.env.DEMO_MODE = 'true';
  client = await MongoClient.connect(mongod.getUri());
});

afterAll(async () => {
  await client.close();
  await mongoose.disconnect();
  await mongod.stop();
  delete process.env.MONGODB_URI;
  delete process.env.DEMO_MODE;
});

const actions = () => client.db('demo_control').collection('demo_actions');

describe('demo_control.demo_actions', () => {
  it('declares a TTL of KEEP.demoActionDays on `at`', async () => {
    const { DemoActionSchema, DEMO_ACTION_TTL_SECONDS } = await import('@/models/DemoAction');
    expect(DEMO_ACTION_TTL_SECONDS).toBe(TTL_SECONDS);
    const onAt = DemoActionSchema.indexes().filter(([fields]) => Object.keys(fields).join() === 'at');
    expect(onAt).toHaveLength(1);
    expect(onAt[0][0]).toEqual({ at: 1 });
    expect(onAt[0][1]).toMatchObject({ expireAfterSeconds: TTL_SECONDS });
  });

  it('connecting builds the TTL on an existing deployment, replacing the old indexes on `at`', async () => {
    // A deployment from before the TTL: the old newest-first index, plus an
    // `{ at: 1 }` built without a TTL (createIndexes alone would refuse to change it).
    await actions().insertOne({ code_id: 'abc', at: new Date(), action: 'POST /api/x', outcome: 'saved' });
    await actions().createIndex({ at: -1 });
    await actions().createIndex({ at: 1 });

    await import('@/models/DemoAction');
    const { connectDB } = await import('@/lib/db');
    await connectDB();

    const indexes = await actions().indexes();
    const onAt = indexes.filter((ix) => Object.keys(ix.key).join() === 'at');
    expect(onAt).toHaveLength(1);
    expect(onAt[0].key).toEqual({ at: 1 });
    expect(onAt[0].expireAfterSeconds).toBe(TTL_SECONDS);
    // The per-code index stays, and so do the rows.
    expect(indexes.some((ix) => JSON.stringify(ix.key) === JSON.stringify({ code_id: 1, at: -1 }))).toBe(true);
    expect(await actions().countDocuments()).toBe(1);
  });

  it("runs update validators on the demo copy's own connections too", async () => {
    const DemoAction = (await import('@/models/DemoAction')).default;
    const { runWithRequestContext } = await import('@/lib/request-context');
    await runWithRequestContext({ requestId: 'r', path: '/test' }, async () => {
      await expect(DemoAction.updateOne({ code_id: 'abc' }, { $set: { action: 'x'.repeat(301) } })).rejects.toThrow(/action/);
      await expect(DemoAction.updateOne({ code_id: 'abc' }, { $set: { outcome: 'deleted' } })).rejects.toThrow(/outcome/);
      await DemoAction.updateOne({ code_id: 'abc' }, { $set: { action: 'x'.repeat(300) } });
    });
    expect((await actions().findOne({ code_id: 'abc' }))?.action).toHaveLength(300);
  });

  it('builds the TTL on a fresh demo_control too, and running again changes nothing', async () => {
    await actions().drop();
    const DemoAction = (await import('@/models/DemoAction')).default as unknown as {
      prepareIndexes(): Promise<string[]>;
    };
    const { runWithRequestContext } = await import('@/lib/request-context');
    const asControl = <T,>(fn: () => Promise<T>) => runWithRequestContext({ requestId: 'r', path: '/test' }, fn);
    expect(await asControl(() => DemoAction.prepareIndexes())).toEqual([]);
    await asControl(() => (DemoAction as unknown as mongoose.Model<unknown>).createIndexes());
    const ttl = (await actions().indexes()).find((ix) => ix.expireAfterSeconds !== undefined);
    expect(ttl).toMatchObject({ key: { at: 1 }, expireAfterSeconds: TTL_SECONDS });
    expect(await asControl(() => DemoAction.prepareIndexes())).toEqual([]);
  });
});
