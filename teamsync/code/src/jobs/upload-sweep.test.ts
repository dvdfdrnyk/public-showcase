import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import mongoose from 'mongoose';
import { ObjectId } from 'mongodb';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { KEEP } from '@/lib/limits';

/**
 * The daily upload sweep (jobs/upload-sweep.ts) removes uploads older than
 * KEEP.unattachedUploadMs that nothing uses, and keeps everything else: a file
 * attached to a reply, a profile picture, a file any stored markdown names,
 * and any file younger than the grace period.
 */

let mongod: MongoMemoryServer;
const NOW = new Date('2026-12-21T03:30:00Z');
const OLD = new Date(NOW.getTime() - KEEP.unattachedUploadMs - 60_000);
const YOUNG = new Date(NOW.getTime() - KEEP.unattachedUploadMs + 60_000);

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri();
  const { connectDB } = await import('@/lib/db');
  await connectDB();
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
  delete process.env.MONGODB_URI;
});

const uploader = new ObjectId();

/** Stores one image and backdates it to `uploadedAt`; returns its id. */
async function upload(uploadedAt: Date): Promise<string> {
  const { uploadToGridFS } = await import('@/lib/gridfs');
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from(String(Math.random()))]);
  const { file_id } = await uploadToGridFS(png, 'a.png', 'image/png', uploader);
  await files().updateOne({ _id: new ObjectId(file_id) }, { $set: { uploadDate: uploadedAt } });
  return file_id;
}

const files = () => mongoose.connection.db!.collection('attachments.files');
const chunks = () => mongoose.connection.db!.collection('attachments.chunks');
const exists = async (id: string) => (await files().countDocuments({ _id: new ObjectId(id) })) === 1;

describe('sweepUnattachedUploads', () => {
  it('removes old unattached uploads and keeps every used or young one', async () => {
    const Account = (await import('@/models/Account')).default;
    const Project = (await import('@/models/Project')).default;
    const Update = (await import('@/models/Update')).default;

    const ids = {
      replyAttachment: await upload(OLD),
      avatar: await upload(OLD),
      projectBody: await upload(OLD),
      replyBodyOnly: await upload(OLD),
      threadBodyUpperCase: await upload(OLD),
      synopsis: await upload(OLD),
      synopsisHistory: await upload(OLD),
      todoText: await upload(OLD),
      description: await upload(OLD),
      unusedOld: await upload(OLD),
      unusedOld2: await upload(OLD),
      unusedYoung: await upload(YOUNG),
    };

    await Account.create({
      name: 'Pic',
      email: 'pic@example.com',
      status: 'active',
      avatar_url: `/api/files/${ids.avatar}`,
    });
    const project = await Project.create({
      title: 'Images',
      created_by: uploader,
      project_body: `# Plan\n\n![diagram](/api/files/${ids.projectBody})`,
      description: `see https://teamsync.example.com/api/files/${ids.description}`,
      todos: [{ _id: 't1', text: 'x', subtodos: [{ _id: 's1', text: `look at attachment:${ids.todoText}` }] }],
    });
    await Update.create({
      project_id: project._id,
      date: '2026-12-20',
      source: 'manual',
      authorship: { origin: 'manual' },
      synopsis: `![](attachment:${ids.synopsis})`,
      synopsis_history: [{ body: `old ![](/api/files/${ids.synopsisHistory})`, edited_at: OLD }],
      body: `![](/api/files/${ids.threadBodyUpperCase.toUpperCase()})`,
      replies: [
        {
          author_id: uploader,
          body: `![](attachment:${ids.replyAttachment})`,
          attachments: [
            { file_id: ids.replyAttachment, filename: 'a.png', mime_type: 'image/png', size_bytes: 1, url: `/api/files/${ids.replyAttachment}` },
          ],
        },
        // A reply whose body names a file it has no attachment entry for.
        { author_id: uploader, body: `![](attachment:${ids.replyBodyOnly})` },
      ],
    });

    const { sweepUnattachedUploads } = await import('@/jobs/upload-sweep');
    const result = await sweepUnattachedUploads(NOW);

    expect(result.removed.sort()).toEqual([ids.unusedOld, ids.unusedOld2].sort());
    expect(result.checked).toBe(Object.keys(ids).length - 1); // the young one is not checked
    for (const [what, id] of Object.entries(ids)) {
      const kept = !what.startsWith('unusedOld');
      expect(await exists(id), what).toBe(kept);
    }
    // A removed file's chunks go with it.
    expect(await chunks().countDocuments({ files_id: new ObjectId(ids.unusedOld) })).toBe(0);
    expect(await chunks().countDocuments({ files_id: new ObjectId(ids.replyAttachment) })).toBeGreaterThan(0);
  });

  it('never touches a young upload, and a second run removes nothing more', async () => {
    const young = await upload(new Date(NOW.getTime() - 1_000));
    const { sweepUnattachedUploads } = await import('@/jobs/upload-sweep');
    const result = await sweepUnattachedUploads(NOW);
    expect(result.removed).toEqual([]);
    expect(await exists(young)).toBe(true);
  });

  it('the same upload is removed once it is older than the grace period and still unused', async () => {
    const id = await upload(YOUNG);
    const { sweepUnattachedUploads } = await import('@/jobs/upload-sweep');
    expect((await sweepUnattachedUploads(NOW)).removed).toEqual([]);
    // Two minutes on, it (and the first test's young upload) has passed the grace period.
    const later = new Date(NOW.getTime() + 2 * 60_000);
    expect((await sweepUnattachedUploads(later)).removed).toContain(id);
    expect(await exists(id)).toBe(false);
  });

  it('does nothing in the demo copy (no file storage there)', async () => {
    const id = await upload(OLD);
    process.env.DEMO_MODE = 'true';
    try {
      const { sweepUnattachedUploads } = await import('@/jobs/upload-sweep');
      expect(await sweepUnattachedUploads(NOW)).toEqual({ checked: 0, inUse: 0, removed: [], skipped: 'demo' });
    } finally {
      delete process.env.DEMO_MODE;
    }
    expect(await exists(id)).toBe(true);
  });
});
