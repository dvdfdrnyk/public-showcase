import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

// Wave 0 stubs — filled in by Plan 02 (implementation task)
// Uses MongoMemoryServer pattern matching projects.test.ts

let mongod: MongoMemoryServer;
let ActivityLog: any;
let projectId: mongoose.Types.ObjectId;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri();
  const { connectDB } = await import('@/lib/db');
  await connectDB();
  ActivityLog = (await import('@/models/ActivityLog')).default;
  projectId = new mongoose.Types.ObjectId();

  // recalculateIntensity derives its 90-day history window from the real clock
  // (`new Date()`). These fixtures use fixed Jan-2026 dates, so once wall-clock
  // time passed ~April 2026 they fell out of the window — the history query
  // returned empty, the function took the first-entry edge case, and every
  // bucket assertion collapsed to intensity 2. Pin "now" inside the fixture
  // range so the window always covers them, regardless of when the suite runs.
  // Only Date is faked (not timers), so mongoose/mongodb I/O is unaffected.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-01-15T12:00:00Z'));
});

afterAll(async () => {
  vi.useRealTimers();
  await mongoose.disconnect();
  await mongod.stop();
  delete process.env.MONGODB_URI;
});

beforeEach(async () => {
  await ActivityLog.deleteMany({});
});

describe('recalculateIntensity()', () => {
  it('maps activityScore=0 to intensity 0 regardless of history', async () => {
    const { recalculateIntensity } = await import('@/lib/recalculateIntensity');

    // Insert a log with zero score + some history entries
    const today = '2026-01-10';
    await ActivityLog.create({
      project_id: projectId,
      date: today,
      total_changes: 0,
      manual_updates_count: 0,
      reply_count: 0,
    });
    // Add enough history to avoid edge case (history.length > 1 check)
    for (let i = 1; i <= 5; i++) {
      await ActivityLog.create({
        project_id: projectId,
        date: `2026-01-0${i}`,
        total_changes: 5,
        manual_updates_count: 2,
        reply_count: 1,
      });
    }

    await recalculateIntensity(projectId.toString(), today);

    const log = await ActivityLog.findOne({ project_id: projectId, date: today }).lean();
    expect(log!.intensity).toBe(0);
  });

  it('first-entry edge case: history.length <= 1 returns intensity 2 when activityScore > 0', async () => {
    const { recalculateIntensity } = await import('@/lib/recalculateIntensity');

    const today = '2026-01-10';
    await ActivityLog.create({
      project_id: projectId,
      date: today,
      total_changes: 0,
      manual_updates_count: 1,
      reply_count: 0,
    });

    await recalculateIntensity(projectId.toString(), today);

    const log = await ActivityLog.findOne({ project_id: projectId, date: today }).lean();
    expect(log!.intensity).toBe(2);
  });

  it('maps activityScore in bottom quartile (<=p25) to intensity 1', async () => {
    const { recalculateIntensity } = await import('@/lib/recalculateIntensity');

    // Build history: 4 entries with scores [3, 3, 9, 9]
    // history query returns all 5 entries (including today's)
    // sorted scores including today (score=3): [3, 3, 3, 9, 9]
    // p25 = idx 1.0 → 3, p50 = idx 2.0 → 3, p75 = idx 3.0 → 9
    // activityScore=3 <= p25=3 → intensity 1
    await ActivityLog.create({ project_id: projectId, date: '2026-01-01', total_changes: 0, manual_updates_count: 1, reply_count: 0 });
    await ActivityLog.create({ project_id: projectId, date: '2026-01-02', total_changes: 0, manual_updates_count: 1, reply_count: 0 });
    await ActivityLog.create({ project_id: projectId, date: '2026-01-03', total_changes: 0, manual_updates_count: 3, reply_count: 0 });
    await ActivityLog.create({ project_id: projectId, date: '2026-01-04', total_changes: 0, manual_updates_count: 3, reply_count: 0 });

    const today = '2026-01-10';
    await ActivityLog.create({ project_id: projectId, date: today, total_changes: 0, manual_updates_count: 1, reply_count: 0 });

    await recalculateIntensity(projectId.toString(), today);

    const log = await ActivityLog.findOne({ project_id: projectId, date: today }).lean();
    expect(log!.intensity).toBe(1);
  });

  it('maps activityScore in second quartile (p25<score<=p50) to intensity 2', async () => {
    const { recalculateIntensity } = await import('@/lib/recalculateIntensity');

    // history (4 prior): [3, 3, 9, 9]
    // today score = 6 (manual=2 → 6)
    // sorted 5 entries including today: [3, 3, 6, 9, 9]
    // p25 = idx 1.0 → 3, p50 = idx 2.0 → 6, p75 = idx 3.0 → 9
    // activityScore=6 > p25=3 AND <=p50=6 → intensity 2
    await ActivityLog.create({ project_id: projectId, date: '2026-01-01', total_changes: 0, manual_updates_count: 1, reply_count: 0 });
    await ActivityLog.create({ project_id: projectId, date: '2026-01-02', total_changes: 0, manual_updates_count: 1, reply_count: 0 });
    await ActivityLog.create({ project_id: projectId, date: '2026-01-03', total_changes: 0, manual_updates_count: 3, reply_count: 0 });
    await ActivityLog.create({ project_id: projectId, date: '2026-01-04', total_changes: 0, manual_updates_count: 3, reply_count: 0 });

    const today = '2026-01-10';
    await ActivityLog.create({ project_id: projectId, date: today, total_changes: 0, manual_updates_count: 2, reply_count: 0 });

    await recalculateIntensity(projectId.toString(), today);

    const log = await ActivityLog.findOne({ project_id: projectId, date: today }).lean();
    expect(log!.intensity).toBe(2);
  });

  it('maps activityScore in third quartile (p50<score<=p75) to intensity 3', async () => {
    const { recalculateIntensity } = await import('@/lib/recalculateIntensity');

    // history (4 prior): [3, 3, 9, 9]
    // today score = 9 (manual=2 → 6, reply=2 → 3, total=9)
    // sorted 5 entries including today: [3, 3, 9, 9, 9]
    // p25 = idx 1.0 → 3, p50 = idx 2.0 → 9, p75 = idx 3.0 → 9
    // Hmm p50=9 so score=9 <=p50=9 → intensity 2, not 3.
    // Use different history to ensure clean third quartile:
    // prior 4 entries: [3, 6, 9, 12], today=9
    // sorted 5: [3, 6, 9, 9, 12]
    // p25=idx1.0=6, p50=idx2.0=9, p75=idx3.0=9
    // score=9 <=p50=9 → intensity 2. Still wrong.
    // Use prior 4: [1, 2, 12, 16], today=9
    // sorted 5: [1, 2, 9, 12, 16]
    // p25=idx1.0=2, p50=idx2.0=9, p75=idx3.0=12
    // score=9 > p25=2, score=9 <= p50=9 → intensity 2. Still wrong.
    // For intensity 3 need score > p50 AND <= p75.
    // Use prior 4: [1, 2, 4, 16], today=9
    // sorted 5: [1, 2, 4, 9, 16]
    // p25=idx1.0=2, p50=idx2.0=4, p75=idx3.0=9
    // score=9 > p50=4 AND score=9 <= p75=9 → intensity 3. YES!
    await ActivityLog.deleteMany({});
    // prior=1 → score = total_changes*1 = 1
    await ActivityLog.create({ project_id: projectId, date: '2026-01-01', total_changes: 1, manual_updates_count: 0, reply_count: 0 });
    // prior=2 → total_changes=2
    await ActivityLog.create({ project_id: projectId, date: '2026-01-02', total_changes: 2, manual_updates_count: 0, reply_count: 0 });
    // prior=4 → total_changes=4
    await ActivityLog.create({ project_id: projectId, date: '2026-01-03', total_changes: 4, manual_updates_count: 0, reply_count: 0 });
    // prior=16 → total_changes=16
    await ActivityLog.create({ project_id: projectId, date: '2026-01-04', total_changes: 16, manual_updates_count: 0, reply_count: 0 });

    const today = '2026-01-10';
    // today score=9 → total_changes=9
    await ActivityLog.create({ project_id: projectId, date: today, total_changes: 9, manual_updates_count: 0, reply_count: 0 });

    await recalculateIntensity(projectId.toString(), today);

    const log = await ActivityLog.findOne({ project_id: projectId, date: today }).lean();
    expect(log!.intensity).toBe(3);
  });

  it('maps activityScore above p75 to intensity 4', async () => {
    const { recalculateIntensity } = await import('@/lib/recalculateIntensity');

    // Use prior 4: [1, 2, 4, 16], today=20
    // sorted 5: [1, 2, 4, 16, 20]
    // p25=idx1.0=2, p50=idx2.0=4, p75=idx3.0=16
    // score=20 > p75=16 → intensity 4
    await ActivityLog.create({ project_id: projectId, date: '2026-01-01', total_changes: 1, manual_updates_count: 0, reply_count: 0 });
    await ActivityLog.create({ project_id: projectId, date: '2026-01-02', total_changes: 2, manual_updates_count: 0, reply_count: 0 });
    await ActivityLog.create({ project_id: projectId, date: '2026-01-03', total_changes: 4, manual_updates_count: 0, reply_count: 0 });
    await ActivityLog.create({ project_id: projectId, date: '2026-01-04', total_changes: 16, manual_updates_count: 0, reply_count: 0 });

    const today = '2026-01-10';
    await ActivityLog.create({ project_id: projectId, date: today, total_changes: 20, manual_updates_count: 0, reply_count: 0 });

    await recalculateIntensity(projectId.toString(), today);

    const log = await ActivityLog.findOne({ project_id: projectId, date: today }).lean();
    expect(log!.intensity).toBe(4);
  });

  it('writes intensity back to ActivityLog document via updateOne', async () => {
    const { recalculateIntensity } = await import('@/lib/recalculateIntensity');

    const today = '2026-01-10';
    const created = await ActivityLog.create({
      project_id: projectId,
      date: today,
      total_changes: 0,
      manual_updates_count: 1,
      reply_count: 0,
    });

    // Initially intensity defaults to 0 (from schema)
    expect(created.intensity).toBe(0);

    await recalculateIntensity(projectId.toString(), today);

    const updated = await ActivityLog.findOne({ project_id: projectId, date: today }).lean();
    // Single entry edge case → intensity 2 (activityScore > 0)
    expect(updated!.intensity).toBe(2);
  });

  it('does not throw when project_id has no ActivityLog documents', async () => {
    const { recalculateIntensity } = await import('@/lib/recalculateIntensity');
    const missingId = new mongoose.Types.ObjectId();
    // Should resolve without throwing
    await expect(recalculateIntensity(missingId.toString(), '2026-01-10')).resolves.toBeUndefined();
  });
});
