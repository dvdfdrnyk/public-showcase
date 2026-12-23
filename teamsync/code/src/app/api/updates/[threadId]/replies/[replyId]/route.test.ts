import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { NextRequest } from 'next/server';
import { makeAuthCookie } from '@/test-utils/auth';

let mongod: MongoMemoryServer;
let Account: any;
let Project: any;
let _Update: any;
let testUserId: mongoose.Types.ObjectId;
let _otherUserId: mongoose.Types.ObjectId;
let _testProjectId: mongoose.Types.ObjectId;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri();
  process.env.JWT_SECRET = 'test-secret-reply-edit';
  const { connectDB } = await import('@/lib/db');
  await connectDB();
  Account = (await import('@/models/Account')).default;
  Project = (await import('@/models/Project')).default;
  _Update = (await import('@/models/Update')).default;
  const account = await Account.create({ name: 'Author', email: 'author@example.com', status: 'active' });
  const other = await Account.create({ name: 'Other', email: 'other@example.com', status: 'active' });
  testUserId = account._id;
  _otherUserId = other._id;
  const project = await Project.create({ title: 'Test Project', status: 'active', tracking_mode: 'manual', created_by: testUserId });
  _testProjectId = project._id;
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
  delete process.env.MONGODB_URI;
  delete process.env.JWT_SECRET;
});

describe('PATCH /api/updates/:threadId/replies/:replyId', () => {
  it.todo('updates reply body, sets edited_at to current time, increments edit_count');
  it.todo('returns 403 when requesting user is not the reply author');
  it.todo('returns 404 when thread or reply does not exist');
  it.todo('returns 401 when no auth token');
});

describe('DELETE /api/updates/:threadId/replies/:replyId', () => {
  it.todo('sets reply body to "[deleted]" and clears attachments array');
  it.todo('returns 403 when requesting user is not the reply author');
  it.todo('returns 404 when thread or reply does not exist');
  it.todo('returns 401 when no auth token');
});

describe('DELETE /api/updates/:threadId/replies/:replyId: attachment files in storage', () => {
  async function upload(): Promise<string> {
    const { uploadToGridFS } = await import('@/lib/gridfs');
    return (await uploadToGridFS(Buffer.from('png-bytes'), 'shot.png', 'image/png', testUserId)).file_id;
  }

  async function fileExists(fileId: string): Promise<boolean> {
    const { getGridFSBucket } = await import('@/lib/gridfs');
    return (await getGridFSBucket().find({ _id: new mongoose.Types.ObjectId(fileId) }).toArray()).length > 0;
  }

  /** A thread with one reply by the test author per entry in `replies`, each attaching those file ids. */
  async function makeThread(replies: string[][]) {
    const thread = await _Update.create({
      project_id: _testProjectId,
      date: '2026-12-14',
      source: 'manual',
      author_id: testUserId,
      authorship: { origin: 'manual' },
      synopsis: 'thread with attachments',
      replies: replies.map((fileIds) => ({
        author_id: testUserId,
        body: 'see attached',
        attachments: fileIds.map((id) => ({
          file_id: id,
          filename: 'shot.png',
          mime_type: 'image/png',
          size_bytes: 9,
          url: `/api/files/${id}`,
        })),
      })),
    });
    return { threadId: String(thread._id), replyIds: thread.replies.map((r: { _id: unknown }) => String(r._id)) };
  }

  async function deleteReply(threadId: string, replyId: string, asUserId: mongoose.Types.ObjectId) {
    const { DELETE } = await import('@/app/api/updates/[threadId]/replies/[replyId]/route');
    const req = new NextRequest(`http://localhost/api/updates/${threadId}/replies/${replyId}`, {
      method: 'DELETE',
      headers: { cookie: await makeAuthCookie(String(asUserId)) },
    });
    return DELETE(req, { params: Promise.resolve({ threadId, replyId }) });
  }

  it("deletes the reply's attachment files from storage", async () => {
    const a = await upload();
    const b = await upload();
    const { threadId, replyIds } = await makeThread([[a, b]]);

    expect((await deleteReply(threadId, replyIds[0], testUserId)).status).toBe(200);
    expect(await fileExists(a)).toBe(false);
    expect(await fileExists(b)).toBe(false);
  });

  it('keeps a file that another reply or a profile picture still uses', async () => {
    const onlyHere = await upload();
    const sharedWithReply = await upload();
    const avatar = await upload();
    const first = await makeThread([[onlyHere, sharedWithReply, avatar]]);
    const second = await makeThread([[sharedWithReply]]);
    await Account.updateOne({ _id: testUserId }, { $set: { avatar_url: `/api/files/${avatar}` } });

    expect((await deleteReply(first.threadId, first.replyIds[0], testUserId)).status).toBe(200);
    expect(await fileExists(onlyHere)).toBe(false);
    expect(await fileExists(sharedWithReply)).toBe(true);
    expect(await fileExists(avatar)).toBe(true);

    // Once the last reply using it is deleted, the shared file goes too.
    expect((await deleteReply(second.threadId, second.replyIds[0], testUserId)).status).toBe(200);
    expect(await fileExists(sharedWithReply)).toBe(false);
  });

  it("leaves the files alone when someone other than the reply's author tries to delete it", async () => {
    const a = await upload();
    const { threadId, replyIds } = await makeThread([[a]]);

    expect((await deleteReply(threadId, replyIds[0], _otherUserId)).status).toBe(403);
    expect(await fileExists(a)).toBe(true);
  });
});
