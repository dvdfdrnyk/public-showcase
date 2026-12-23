import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

let mongod: MongoMemoryServer;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri();
  process.env.JWT_SECRET = 'test-jwt-secret';
  process.env.JWT_EXPIRY = '24h';

  const { connectDB } = await import('@/lib/db');
  await connectDB();
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
  delete process.env.MONGODB_URI;
  delete process.env.JWT_SECRET;
  delete process.env.JWT_EXPIRY;
});

describe('Project schema — github_repos length validator + classification field (D-05 + D-NEW-9 + Phase 16 D-10)', () => {
  it.todo('creates project with github_repos=[] and classification=null by default (v1 mode)');
  it.todo("creates project with github_repos.length=1 and classification='coding' (v2 coding mode)");
  it.todo("creates project with github_repos.length=1 and classification='outreach' (v2 outreach mode)");
  it.todo('rejects .save() when github_repos.length > 1');
  // Phase 16 D-10: enum constraint dropped — free-form classification strings
  // are now accepted at schema-level. Route-level enum check (D-11) preserves
  // the migrate wizard contract; this assertion no longer applies.
  it.todo("accepts classification='mssuite' (free-form per D-10, no enum constraint)");
  it.todo('allows project query mixed v1 and v2 docs in same result set');
});

describe('Project slug — auto-generation + collision handling + freeze-on-create (v2.0.4)', () => {
  it('derives a slug from the title via normalizeSlug on create', async () => {
    const Project = (await import('./Project')).default;
    const p = await Project.create({
      title: '23-street Project',
      tags: [],
      paths: [],
      created_by: new mongoose.Types.ObjectId(),
    });
    expect(p.slug).toBe('23-street-project');
    await Project.deleteOne({ _id: p._id });
  });

  it('appends -2, -3 on slug collisions', async () => {
    const Project = (await import('./Project')).default;
    const createdBy = new mongoose.Types.ObjectId();
    const a = await Project.create({ title: 'Widget', tags: [], paths: [], created_by: createdBy });
    const b = await Project.create({ title: 'Widget', tags: [], paths: [], created_by: createdBy });
    const c = await Project.create({ title: 'Widget', tags: [], paths: [], created_by: createdBy });
    expect(a.slug).toBe('widget');
    expect(b.slug).toBe('widget-2');
    expect(c.slug).toBe('widget-3');
    await Project.deleteMany({ _id: { $in: [a._id, b._id, c._id] } });
  });

  it('freezes the slug on rename (does NOT regenerate)', async () => {
    const Project = (await import('./Project')).default;
    const p = await Project.create({
      title: 'Original Name',
      tags: [],
      paths: [],
      created_by: new mongoose.Types.ObjectId(),
    });
    expect(p.slug).toBe('original-name');
    p.title = 'Renamed Thing';
    await p.save();
    expect(p.slug).toBe('original-name');
    await Project.deleteOne({ _id: p._id });
  });

  it('generateUniqueSlug appends until the injected exists() returns false', async () => {
    const { generateUniqueSlug } = await import('./Project');
    const taken = new Set(['report', 'report-2']);
    const slug = await generateUniqueSlug('Report', async (c) => taken.has(c));
    expect(slug).toBe('report-3');
  });

  it('generateUniqueSlug falls back to "project" for an all-symbol title', async () => {
    const { generateUniqueSlug } = await import('./Project');
    const slug = await generateUniqueSlug('!!!', async () => false);
    expect(slug).toBe('project');
  });
});

describe('Project schema — E-11 Phase 5 changelog versioning fields (§4.7)', () => {
  const createdBy = new mongoose.Types.ObjectId();

  it('defaults changelog_mode to "date" and changelog_cadence_days to 7 (no label)', async () => {
    const Project = (await import('./Project')).default;
    const p = await Project.create({ title: 'Changelog Defaults', created_by: createdBy });
    expect(p.changelog_mode).toBe('date');
    expect(p.changelog_cadence_days).toBe(7);
    // Optional label is unset → undefined (no backfill needed for old docs).
    expect(p.changelog_label).toBeUndefined();
    await Project.deleteOne({ _id: p._id });
  });

  it('reads back defaults on a document written before the field existed (backward-compat)', async () => {
    const Project = (await import('./Project')).default;
    // Insert a raw doc that omits the changelog_* fields entirely, mirroring a
    // pre-migration document, then hydrate it through the model.
    const { insertedId } = await mongoose.connection
      .collection('projects')
      .insertOne({ title: 'Legacy Changelog', created_by: createdBy });
    const doc = await Project.findById(insertedId);
    expect(doc?.changelog_mode).toBe('date');
    expect(doc?.changelog_cadence_days).toBe(7);
    await Project.deleteOne({ _id: insertedId });
  });

  it('persists a set version-mode config', async () => {
    const Project = (await import('./Project')).default;
    const p = await Project.create({
      title: 'Versioned Changelog',
      created_by: createdBy,
      changelog_mode: 'version',
      changelog_cadence_days: 14,
      changelog_label: 'mvp',
    });
    const reloaded = await Project.findById(p._id).lean();
    expect(reloaded?.changelog_mode).toBe('version');
    expect(reloaded?.changelog_cadence_days).toBe(14);
    expect(reloaded?.changelog_label).toBe('mvp');
    await Project.deleteOne({ _id: p._id });
  });

  it('rejects an invalid changelog_mode (enum) on create', async () => {
    const Project = (await import('./Project')).default;
    await expect(
      Project.create({
        title: 'Bad Mode',
        created_by: createdBy,
        changelog_mode: 'weekly',
      }),
    ).rejects.toThrow();
  });

  it('rejects a cadence below 1 (min validator) on create', async () => {
    const Project = (await import('./Project')).default;
    await expect(
      Project.create({
        title: 'Bad Cadence',
        created_by: createdBy,
        changelog_cadence_days: 0,
      }),
    ).rejects.toThrow();
  });

  it('rejects a label longer than 50 characters (maxlength) on create', async () => {
    const Project = (await import('./Project')).default;
    await expect(
      Project.create({
        title: 'Bad Label',
        created_by: createdBy,
        changelog_label: 'x'.repeat(51),
      }),
    ).rejects.toThrow();
  });
});
