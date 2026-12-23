import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import mongoose from 'mongoose';
import { GridFSBucket } from 'mongodb';
import { MongoMemoryServer } from 'mongodb-memory-server';

/**
 * The real copy (no DEMO_MODE) is untouched by the demo's per-request
 * database (lib/demo-db.ts): every model export is the plain mongoose model,
 * queries need no request context and use the default connection, and no
 * demo connection is opened. The demo cluster's own models (DemoCode,
 * DemoAction, RepoChange) are never compiled on the live connection, and
 * refuse any use there. demo-db.test.ts covers the demo copy.
 */

const MODEL_MODULES: Array<[string, () => Promise<unknown>]> = [
  ['Account', async () => (await import('@/models/Account')).default],
  ['ActivityLog', async () => (await import('@/models/ActivityLog')).default],
  ['AuditLog', async () => (await import('@/models/AuditLog')).default],
  ['EmailEvent', async () => (await import('@/models/EmailEvent')).default],
  ['InboxCache', async () => (await import('@/models/InboxCache')).default],
  ['MachineCredential', async () => (await import('@/models/MachineCredential')).default],
  ['ModuleInstall', async () => (await import('@/models/ModuleInstall')).default],
  ['Notification', async () => (await import('@/models/Notification')).default],
  ['Project', async () => (await import('@/models/Project')).default],
  ['RepoCache', async () => (await import('@/models/RepoCache')).default],
  ['RequestLog', async () => (await import('@/models/RequestLog')).default],
  ['RevokedToken', async () => (await import('@/models/RevokedToken')).default],
  ['SchedulerLease', async () => (await import('@/models/SchedulerLease')).default],
  ['Snapshot', async () => (await import('@/models/Snapshot')).default],
  ['SystemConfig', async () => (await import('@/models/SystemConfig')).default],
  ['Update', async () => (await import('@/models/Update')).default],
  ['WikilinkIndex', async () => (await import('@/models/WikilinkIndex')).default],
  ['IpRateWindow', async () => (await import('@/lib/ip-rate-limit')).IpRateWindow],
  ['ActionRateWindow', async () => (await import('@/lib/quota')).ActionRateWindow],
  // Not exported: its module registers it, and scopedModel's own check below covers it.
  ['MachineRateWindow', async () => (await import('@/lib/machine-rate-limit')) && mongoose.models.MachineRateWindow],
];

/** The demo cluster's own models: never on the live connection (lib/demo-admin.ts reaches them). */
const DEMO_ONLY_MODULES: Array<[string, () => Promise<unknown>]> = [
  ['DemoCode', async () => (await import('@/models/DemoCode')).default],
  ['DemoAction', async () => (await import('@/models/DemoAction')).default],
  ['RepoChange', async () => (await import('@/models/RepoChange')).default],
];

let mongod: MongoMemoryServer;

beforeAll(async () => {
  delete process.env.DEMO_MODE;
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri('teamsync-real-copy-test');
  const { connectDB } = await import('@/lib/db');
  await connectDB();
}, 120_000);

afterAll(async () => {
  await mongoose.disconnect();
  await mongod?.stop();
  delete process.env.MONGODB_URI;
});

describe('the real copy (no demo mode)', () => {
  it('every one of the 20 team models is the plain mongoose model', async () => {
    expect(MODEL_MODULES).toHaveLength(20);
    const { scopedModel } = await import('@/lib/demo-db');
    for (const [name, load] of MODEL_MODULES) {
      expect(await load(), name).toBe(mongoose.models[name]);
      expect(scopedModel(mongoose.models[name]), name).toBe(mongoose.models[name]);
    }
  });

  it('the 3 demo-only models are not compiled on the live connection, refuse any use, and leave no collection there', async () => {
    for (const [name, load] of DEMO_ONLY_MODULES) {
      const model = (await load()) as { modelName: string; findOne: unknown };
      expect(model.modelName, name).toBe(name);
      expect(mongoose.models[name], name).toBeUndefined();
      expect(() => model.findOne, name).toThrow(/only on the demo cluster/);
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
    const names = (await mongoose.connection.db!.listCollections().toArray()).map((c) => c.name);
    expect(names.filter((n) => /demo|repo_changes/.test(n))).toEqual([]);
  });

  it('queries run outside any request context, on the default connection', async () => {
    const { getRequestContext } = await import('@/lib/request-context');
    expect(getRequestContext()).toBeUndefined();
    const Project = (await import('@/models/Project')).default;
    const created = await Project.create({
      title: 'Real project',
      status: 'active',
      tracking_mode: 'manual',
      created_by: new mongoose.Types.ObjectId(),
    });
    expect(Project.db).toBe(mongoose.connection);
    expect(await Project.countDocuments({ _id: created._id })).toBe(1);
    const names = (await mongoose.connection.db!.listCollections().toArray()).map((c) => c.name);
    expect(names).toContain('projects');
  });

  it('the activity aggregation and GridFS work as before, and no demo connection is opened', async () => {
    const { getActivitySortedProjects } = await import('@/lib/projects');
    const rows = await getActivitySortedProjects({ status: 'active' });
    expect(rows.map((r: { title: string }) => r.title)).toContain('Real project');
    const { getGridFSBucket } = await import('@/lib/gridfs');
    expect(getGridFSBucket()).toBeInstanceOf(GridFSBucket);
    expect(mongoose.connections).toHaveLength(1);
    expect(mongoose.connection.readyState).toBe(1);
  });
});
