import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { NextRequest } from 'next/server';
import { makeAuthCookie } from '@/test-utils/auth';

let mongod: MongoMemoryServer;
let Account: any;
let Project: any;
let Update: any;
let testUserId: mongoose.Types.ObjectId;
let _testProjectId: mongoose.Types.ObjectId;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri();
  process.env.JWT_SECRET = 'test-secret-updates-pin';
  const { connectDB } = await import('@/lib/db');
  await connectDB();
  Account = (await import('@/models/Account')).default;
  Project = (await import('@/models/Project')).default;
  Update = (await import('@/models/Update')).default;
  const account = await Account.create({ name: 'Test User', email: 'test-pin@example.com', status: 'active' });
  testUserId = account._id;
  const project = await Project.create({ title: 'Test Project', status: 'active', tracking_mode: 'manual', created_by: testUserId });
  _testProjectId = project._id;
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
  delete process.env.MONGODB_URI;
  delete process.env.JWT_SECRET;
});

beforeEach(async () => {
  await Update.deleteMany({});
});

describe('PATCH /api/updates/:threadId (pin/unpin)', () => {
  it.todo('sets is_pinned=true when thread is currently unpinned');
  it.todo('sets is_pinned=false when thread is currently pinned (toggle)');
  it.todo('returns 404 when thread does not exist');
  it.todo('returns 401 when no auth token');
});

describe('DELETE /api/updates/:threadId: attachment files in storage', () => {
  async function upload(): Promise<string> {
    const { uploadToGridFS } = await import('@/lib/gridfs');
    return (await uploadToGridFS(Buffer.from('png-bytes'), 'shot.png', 'image/png', testUserId)).file_id;
  }

  async function fileExists(fileId: string): Promise<boolean> {
    const { getGridFSBucket } = await import('@/lib/gridfs');
    return (await getGridFSBucket().find({ _id: new mongoose.Types.ObjectId(fileId) }).toArray()).length > 0;
  }

  async function makeThread(fileIds: string[]): Promise<string> {
    const thread = await Update.create({
      project_id: _testProjectId,
      date: '2026-12-14',
      source: 'manual',
      author_id: testUserId,
      authorship: { origin: 'manual' },
      synopsis: 'thread with attachments',
      replies: [
        {
          author_id: testUserId,
          body: 'see attached',
          attachments: fileIds.map((id) => ({
            file_id: id,
            filename: 'shot.png',
            mime_type: 'image/png',
            size_bytes: 9,
            url: `/api/files/${id}`,
          })),
        },
      ],
    });
    return String(thread._id);
  }

  it('deletes the thread and its files, but keeps a file another reply or a profile picture still uses', async () => {
    const onlyHere = await upload();
    const sharedWithReply = await upload();
    const avatar = await upload();
    const threadId = await makeThread([onlyHere, sharedWithReply, avatar]);
    await makeThread([sharedWithReply]);
    await Account.updateOne({ _id: testUserId }, { $set: { avatar_url: `/api/files/${avatar}` } });

    const { DELETE } = await import('@/app/api/updates/[threadId]/route');
    const req = new NextRequest(`http://localhost/api/updates/${threadId}`, {
      method: 'DELETE',
      headers: { cookie: await makeAuthCookie(String(testUserId)) },
    });
    const res = await DELETE(req, { params: Promise.resolve({ threadId }) });
    expect(res.status).toBe(200);

    expect(await Update.findById(threadId)).toBeNull();
    expect(await fileExists(onlyHere)).toBe(false);
    expect(await fileExists(sharedWithReply)).toBe(true);
    expect(await fileExists(avatar)).toBe(true);
  });
});

describe('PATCH /api/updates/:threadId (body edit): collaborative, but recorded', () => {
  it("records who edited another member's thread body, when, and the edit count", async () => {
    const editor = await Account.create({ name: 'Editor', email: 'thread-editor@example.com', status: 'active' });
    const thread = await Update.create({
      project_id: _testProjectId,
      date: '2026-12-14',
      source: 'manual',
      author_id: testUserId,
      authorship: { origin: 'manual' },
      synopsis: 's',
      body: 'original',
    });
    const { PATCH } = await import('./route');
    const req = new NextRequest(`http://localhost/api/updates/${thread._id}`, {
      method: 'PATCH',
      headers: { Cookie: await makeAuthCookie(String(editor._id)), 'Content-Type': 'application/json' },
      body: JSON.stringify({ body: 'rewritten by someone else' }),
    });
    const res = await PATCH(req, { params: Promise.resolve({ threadId: String(thread._id) }) });
    expect(res.status).toBe(200);
    const stored = await Update.findById(thread._id).lean();
    expect(stored.body).toBe('rewritten by someone else');
    expect(String(stored.authorship.modified_by)).toBe(String(editor._id));
    expect(stored.authorship.modified_at).toBeInstanceOf(Date);
    expect(stored.authorship.edit_count).toBe(1);
  });

  it('answers 404 for an id that is not an ObjectId', async () => {
    const { PATCH } = await import('./route');
    const req = new NextRequest('http://localhost/api/updates/not-an-id', {
      method: 'PATCH',
      headers: { Cookie: await makeAuthCookie(String(testUserId)), 'Content-Type': 'application/json' },
      body: JSON.stringify({ body: 'x' }),
    });
    expect((await PATCH(req, { params: Promise.resolve({ threadId: 'not-an-id' }) })).status).toBe(404);
  });
});
