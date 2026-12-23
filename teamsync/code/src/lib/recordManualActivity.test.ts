import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

let mongod: MongoMemoryServer;
let ActivityLog: any;
let projectId: mongoose.Types.ObjectId;
let accountId: mongoose.Types.ObjectId;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri();
  const { connectDB } = await import('@/lib/db');
  await connectDB();
  ActivityLog = (await import('@/models/ActivityLog')).default;
  projectId = new mongoose.Types.ObjectId();
  accountId = new mongoose.Types.ObjectId();
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
  delete process.env.MONGODB_URI;
});

beforeEach(async () => {
  await ActivityLog.deleteMany({});
});

describe('recordManualActivity()', () => {
  it('increments manual_updates_count when type="thread" (default)', async () => {
    const { recordManualActivity } = await import('@/lib/recordManualActivity');
    const date = '2026-01-10';

    await recordManualActivity(projectId.toString(), accountId.toString(), date, 'thread');

    const log = await ActivityLog.findOne({ project_id: projectId, date }).lean();
    expect(log).not.toBeNull();
    expect(log!.manual_updates_count).toBe(1);
    expect(log!.reply_count).toBe(0);
  });

  it('increments reply_count when type="reply"', async () => {
    const { recordManualActivity } = await import('@/lib/recordManualActivity');
    const date = '2026-01-10';

    await recordManualActivity(projectId.toString(), accountId.toString(), date, 'reply');

    const log = await ActivityLog.findOne({ project_id: projectId, date }).lean();
    expect(log).not.toBeNull();
    expect(log!.reply_count).toBe(1);
    expect(log!.manual_updates_count).toBe(0);
  });

  it('defaults to type="thread" when no 4th argument provided', async () => {
    const { recordManualActivity } = await import('@/lib/recordManualActivity');
    const date = '2026-01-10';

    await recordManualActivity(projectId.toString(), accountId.toString(), date);

    const log = await ActivityLog.findOne({ project_id: projectId, date }).lean();
    expect(log!.manual_updates_count).toBe(1);
    expect(log!.reply_count).toBe(0);
  });

  it('initializes numeric fields on first upsert via $setOnInsert', async () => {
    const { recordManualActivity } = await import('@/lib/recordManualActivity');
    const date = '2026-01-10';

    await recordManualActivity(projectId.toString(), accountId.toString(), date);

    const log = await ActivityLog.findOne({ project_id: projectId, date }).lean();
    expect(log!.total_changes).toBe(0);
    expect(log!.lines_added).toBe(0);
    expect(log!.lines_removed).toBe(0);
    expect(log!.auto_updates_count).toBe(0);
  });

  it('calls recalculateIntensity after upsert (intensity is set on ActivityLog)', async () => {
    const { recordManualActivity } = await import('@/lib/recordManualActivity');
    const date = '2026-01-10';

    await recordManualActivity(projectId.toString(), accountId.toString(), date);

    // recalculateIntensity was called: first-entry edge case → intensity 2
    const log = await ActivityLog.findOne({ project_id: projectId, date }).lean();
    expect(log!.intensity).toBe(2);
  });
});
