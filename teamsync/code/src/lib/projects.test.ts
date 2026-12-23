import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

let mongod: MongoMemoryServer;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri();

  const { connectDB } = await import('@/lib/db');
  await connectDB();

  await import('@/models/Project');
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
  delete process.env.MONGODB_URI;
});

describe('getActivitySortedProjects', () => {
  it('sorts project with activity_log entries above project with none', async () => {
    const { getActivitySortedProjects } = await import('@/lib/projects');
    const Project = (await import('@/models/Project')).default;
    const db = mongoose.connection.db!;

    const createdBy = new mongoose.Types.ObjectId();

    const activeProject = await Project.create({
      title: 'Active Project',
      tags: [],
      tracking_mode: 'auto',
      paths: [],
      active_workers: [],
      status: 'active',
      created_by: createdBy,
    });

    // Create inactive project with an old created_at so it becomes sort_tier=2 (dormant)
    // rather than sort_tier=0 (new). New projects (< 7 days, zero logs) sort above active ones.
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
    const inactiveProject = await Project.create({
      title: 'Inactive Project',
      tags: [],
      tracking_mode: 'manual',
      paths: [],
      active_workers: [],
      status: 'active',
      created_by: createdBy,
      created_at: thirtyDaysAgo,
    });

    // Insert activity log for activeProject within last 7 days
    const today = new Date();
    const dateStr = today.toISOString().split('T')[0];
    await db.collection('activitylogs').insertOne({
      project_id: activeProject._id,
      date: dateStr,
      total_changes: 10,
      manual_updates_count: 0,
      reply_count: 0,
    });

    const results = await getActivitySortedProjects({ status: 'active' });
    const titles = results.map((r: { title: string }) => r.title);

    expect(titles.indexOf('Active Project')).toBeLessThan(titles.indexOf('Inactive Project'));

    // Cleanup
    await Project.deleteMany({ _id: { $in: [activeProject._id, inactiveProject._id] } });
    await db.collection('activitylogs').deleteMany({ project_id: activeProject._id });
  });

  it('still includes projects with no activity logs (score=0) in results', async () => {
    const { getActivitySortedProjects } = await import('@/lib/projects');
    const Project = (await import('@/models/Project')).default;

    const newProject = await Project.create({
      title: 'New Project No Activity',
      tags: [],
      tracking_mode: 'manual',
      paths: [],
      active_workers: [],
      status: 'active',
      created_by: new mongoose.Types.ObjectId(),
    });

    const results = await getActivitySortedProjects({ status: 'active' });
    const found = results.some((r: { title: string }) => r.title === 'New Project No Activity');
    expect(found).toBe(true);

    // Cleanup
    await Project.deleteOne({ _id: newProject._id });
  });

  it('excludes archived projects when filter { status: "active" } is applied', async () => {
    const { getActivitySortedProjects } = await import('@/lib/projects');
    const Project = (await import('@/models/Project')).default;

    const archivedProject = await Project.create({
      title: 'Archived Project',
      tags: [],
      tracking_mode: 'manual',
      paths: [],
      active_workers: [],
      status: 'archived',
      created_by: new mongoose.Types.ObjectId(),
    });

    const results = await getActivitySortedProjects({ status: 'active' });
    const found = results.some((r: { title: string }) => r.title === 'Archived Project');
    expect(found).toBe(false);

    // Cleanup
    await Project.deleteOne({ _id: archivedProject._id });
  });
});

describe('resolveProjectByIdOrSlug (v2.0.4 slug URLs)', () => {
  it('resolves by slug when the slug matches (slug hit)', async () => {
    const { resolveProjectByIdOrSlug } = await import('@/lib/projects');
    const Project = (await import('@/models/Project')).default;
    const p = await Project.create({
      title: 'Resolve By Slug',
      tags: [],
      paths: [],
      created_by: new mongoose.Types.ObjectId(),
    });
    const found = await resolveProjectByIdOrSlug(p.slug!);
    expect(found).not.toBeNull();
    expect(String(found!._id)).toBe(String(p._id));
    await Project.deleteOne({ _id: p._id });
  });

  it('falls back to _id when the value is a valid ObjectId and no slug matches', async () => {
    const { resolveProjectByIdOrSlug } = await import('@/lib/projects');
    const Project = (await import('@/models/Project')).default;
    const p = await Project.create({
      title: 'Resolve By Id',
      tags: [],
      paths: [],
      created_by: new mongoose.Types.ObjectId(),
    });
    const found = await resolveProjectByIdOrSlug(String(p._id));
    expect(found).not.toBeNull();
    expect(String(found!._id)).toBe(String(p._id));
    await Project.deleteOne({ _id: p._id });
  });

  it('returns null (no throw) for a non-slug, non-ObjectId string', async () => {
    const { resolveProjectByIdOrSlug } = await import('@/lib/projects');
    await expect(resolveProjectByIdOrSlug('zzz-not-a-slug-or-id')).resolves.toBeNull();
  });

  it('returns null (no throw) for a well-formed ObjectId with no match', async () => {
    const { resolveProjectByIdOrSlug } = await import('@/lib/projects');
    const missing = new mongoose.Types.ObjectId().toString();
    await expect(resolveProjectByIdOrSlug(missing)).resolves.toBeNull();
  });

  it('returns null for empty input', async () => {
    const { resolveProjectByIdOrSlug } = await import('@/lib/projects');
    await expect(resolveProjectByIdOrSlug('')).resolves.toBeNull();
  });
});
