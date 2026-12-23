import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

let mongod: MongoMemoryServer;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri();

  const { connectDB } = await import('@/lib/db');
  await connectDB();

  // Ensure Project model is registered
  await import('@/models/Project');
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
  delete process.env.MONGODB_URI;
});

describe('normalizeTagSlug', () => {
  it("converts 'My Tag!' to 'my-tag'", async () => {
    const { normalizeTagSlug } = await import('@/lib/tags');
    expect(normalizeTagSlug('My Tag!')).toBe('my-tag');
  });

  it("converts '  React JS  ' to 'react-js'", async () => {
    const { normalizeTagSlug } = await import('@/lib/tags');
    expect(normalizeTagSlug('  React JS  ')).toBe('react-js');
  });

  it("converts 'Special@#Chars!' to 'specialchars'", async () => {
    const { normalizeTagSlug } = await import('@/lib/tags');
    expect(normalizeTagSlug('Special@#Chars!')).toBe('specialchars');
  });
});

describe('addTagToProject', () => {
  it('reuses existing slug label when slug already exists on another project', async () => {
    const { addTagToProject } = await import('@/lib/tags');
    const Project = (await import('@/models/Project')).default;

    // Create a project that already has the 'ml' slug with label 'ML'
    const existingProject = await Project.create({
      title: 'Existing Project',
      tags: [{ slug: 'ml', label: 'ML' }],
      tracking_mode: 'manual',
      paths: [],
      active_workers: [],
      status: 'active',
      created_by: new mongoose.Types.ObjectId(),
    });

    // Create a second project to add the tag to
    const newProject = await Project.create({
      title: 'New Project',
      tags: [],
      tracking_mode: 'manual',
      paths: [],
      active_workers: [],
      status: 'active',
      created_by: new mongoose.Types.ObjectId(),
    });

    // Adding 'ML' (different casing) should reuse existing label 'ML'
    const result = await addTagToProject(newProject._id.toString(), 'ML');
    expect(result).toEqual({ ok: true, tag: { slug: 'ml', label: 'ML' } });

    // Cleanup
    await Project.deleteMany({ _id: { $in: [existingProject._id, newProject._id] } });
  });

  it("uses user's input as label when slug does not exist anywhere", async () => {
    const { addTagToProject } = await import('@/lib/tags');
    const Project = (await import('@/models/Project')).default;

    const project = await Project.create({
      title: 'Tag Test Project',
      tags: [],
      tracking_mode: 'manual',
      paths: [],
      active_workers: [],
      status: 'active',
      created_by: new mongoose.Types.ObjectId(),
    });

    const result = await addTagToProject(project._id.toString(), 'Brand New Tag');
    expect(result).toEqual({ ok: true, tag: { slug: 'brand-new-tag', label: 'Brand New Tag' } });

    // Cleanup
    await Project.deleteOne({ _id: project._id });
  });

  it('does not create a duplicate when the same slug is added twice (dedup by slug)', async () => {
    const { addTagToProject } = await import('@/lib/tags');
    const Project = (await import('@/models/Project')).default;

    const project = await Project.create({
      title: 'Dedup Test Project',
      tags: [],
      tracking_mode: 'manual',
      paths: [],
      active_workers: [],
      status: 'active',
      created_by: new mongoose.Types.ObjectId(),
    });

    // Two inputs that normalize to the same slug 'e2e-test-tag'
    await addTagToProject(project._id.toString(), 'E2E Test Tag!!');
    await addTagToProject(project._id.toString(), 'e2e   test   TAG');

    const fresh = await Project.findById(project._id).lean();
    const matching = (fresh!.tags as { slug: string }[]).filter((t) => t.slug === 'e2e-test-tag');
    expect(matching).toHaveLength(1);

    // Cleanup
    await Project.deleteOne({ _id: project._id });
  });
});

describe('addTagToProject: at most COUNT.tagsPerProject tags, capped in the update filter', () => {
  it('adds up to the cap, then answers full (adding a slug the project has is still fine), and not_found for no project', async () => {
    const { addTagToProject } = await import('@/lib/tags');
    const { COUNT } = await import('@/lib/limits');
    const Project = (await import('@/models/Project')).default;

    const almostFull = Array.from({ length: COUNT.tagsPerProject - 1 }, (_, i) => ({ slug: `cap-${i}`, label: `Cap ${i}` }));
    const project = await Project.create({ title: 'Cap Project', tags: almostFull, created_by: new mongoose.Types.ObjectId() });
    const id = project._id.toString();

    // The last free place.
    expect(await addTagToProject(id, 'Last One')).toEqual({ ok: true, tag: { slug: 'last-one', label: 'Last One' } });
    // One over.
    expect(await addTagToProject(id, 'One Too Many')).toEqual({ ok: false, reason: 'full' });
    // Re-adding a slug the full project already carries changes nothing and is not an error.
    expect(await addTagToProject(id, 'cap 3')).toEqual({ ok: true, tag: { slug: 'cap-3', label: 'Cap 3' } });

    const stored = await Project.findById(id).lean<{ tags: Array<{ slug: string }> }>();
    expect(stored!.tags).toHaveLength(COUNT.tagsPerProject);
    expect(stored!.tags.some((t) => t.slug === 'one-too-many')).toBe(false);

    expect(await addTagToProject(new mongoose.Types.ObjectId().toString(), 'Anything')).toEqual({ ok: false, reason: 'not_found' });
    await Project.deleteOne({ _id: project._id });
  });
});

describe('getAllTags', () => {
  it('returns all distinct tags sorted by _id (slug)', async () => {
    const { getAllTags } = await import('@/lib/tags');
    const Project = (await import('@/models/Project')).default;

    const p1 = await Project.create({
      title: 'Project Alpha',
      tags: [
        { slug: 'zebra', label: 'Zebra' },
        { slug: 'apple', label: 'Apple' },
      ],
      tracking_mode: 'manual',
      paths: [],
      active_workers: [],
      status: 'active',
      created_by: new mongoose.Types.ObjectId(),
    });

    const p2 = await Project.create({
      title: 'Project Beta',
      tags: [{ slug: 'mango', label: 'Mango' }],
      tracking_mode: 'manual',
      paths: [],
      active_workers: [],
      status: 'active',
      created_by: new mongoose.Types.ObjectId(),
    });

    const tags = await getAllTags();
    const slugs = tags.map((t) => t._id);

    // Should be sorted alphabetically
    expect(slugs.indexOf('apple')).toBeLessThan(slugs.indexOf('mango'));
    expect(slugs.indexOf('mango')).toBeLessThan(slugs.indexOf('zebra'));

    // Each tag should have a label
    const appleTag = tags.find((t) => t._id === 'apple');
    expect(appleTag?.label).toBe('Apple');

    // Cleanup
    await Project.deleteMany({ _id: { $in: [p1._id, p2._id] } });
  });
});
