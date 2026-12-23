import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { NextRequest } from 'next/server';
import { makeAuthCookie } from '@/test-utils/auth';

let mongod: MongoMemoryServer;
let Account: any;
let Project: any;
let Update: any;
let ActivityLog: any;
let testCookie: string;
let testUserId: mongoose.Types.ObjectId;
let testProjectId: mongoose.Types.ObjectId;
let testThreadId: mongoose.Types.ObjectId;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri();
  process.env.JWT_SECRET = 'test-secret-replies-create';
  const { connectDB } = await import('@/lib/db');
  await connectDB();
  Account = (await import('@/models/Account')).default;
  Project = (await import('@/models/Project')).default;
  Update = (await import('@/models/Update')).default;
  ActivityLog = (await import('@/models/ActivityLog')).default;
  const account = await Account.create({ name: 'Test User', email: 'test-replies@example.com', status: 'active' });
  testUserId = account._id;
  testCookie = await makeAuthCookie(account._id.toString());
  const project = await Project.create({ title: 'Test Project', status: 'active', tracking_mode: 'manual', created_by: testUserId });
  testProjectId = project._id;
  const thread = await Update.create({ project_id: testProjectId, date: '2026-03-16', source: 'manual', author_id: testUserId, authorship: { origin: 'manual' }, synopsis: 'test thread' });
  testThreadId = thread._id;
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
  delete process.env.MONGODB_URI;
  delete process.env.JWT_SECRET;
});

beforeEach(async () => {
  await ActivityLog.deleteMany({});
  // Reset thread replies between tests
  await Update.updateOne({ _id: testThreadId }, { $set: { replies: [] } });
});

describe('POST /api/updates/:threadId/replies', () => {
  it('adds reply sub-document to thread replies array, returns 201 with reply object', async () => {
    const { POST } = await import('@/app/api/updates/[threadId]/replies/route');
    const req = new NextRequest(`http://localhost/api/updates/${testThreadId}/replies`, {
      method: 'POST',
      headers: { 'cookie': testCookie, 'content-type': 'application/json' },
      body: JSON.stringify({ body: 'Test reply' }),
    });
    const context = { params: Promise.resolve({ threadId: testThreadId.toString() }) };
    const res = await POST(req, context);
    const data = await res.json();
    expect(res.status).toBe(201);
    expect(data.reply.body).toBe('Test reply');
  });

  it('bumps updated_at on the parent thread document', async () => {
    const { POST } = await import('@/app/api/updates/[threadId]/replies/route');
    const before = await Update.findById(testThreadId).lean();
    const req = new NextRequest(`http://localhost/api/updates/${testThreadId}/replies`, {
      method: 'POST',
      headers: { 'cookie': testCookie, 'content-type': 'application/json' },
      body: JSON.stringify({ body: 'Updated reply' }),
    });
    const context = { params: Promise.resolve({ threadId: testThreadId.toString() }) };
    await POST(req, context);
    const after = await Update.findById(testThreadId).lean();
    // updated_at should have changed
    expect(after!.updated_at?.getTime()).toBeGreaterThanOrEqual((before!.updated_at ?? new Date(0)).getTime());
  });

  it('upserts activity_logs with reply_count incremented (not manual_updates_count)', async () => {
    const { POST } = await import('@/app/api/updates/[threadId]/replies/route');
    const req = new NextRequest(`http://localhost/api/updates/${testThreadId}/replies`, {
      method: 'POST',
      headers: { 'cookie': testCookie, 'content-type': 'application/json' },
      body: JSON.stringify({ body: 'Activity check reply' }),
    });
    const context = { params: Promise.resolve({ threadId: testThreadId.toString() }) };
    await POST(req, context);

    const today = new Date().toISOString().slice(0, 10);
    const log = await ActivityLog.findOne({ project_id: testProjectId, date: today }).lean();
    expect(log).not.toBeNull();
    expect(log!.reply_count).toBe(1);
    expect(log!.manual_updates_count).toBe(0);
  });

  it('stores attachments array on reply when provided', async () => {
    const { POST } = await import('@/app/api/updates/[threadId]/replies/route');
    const { uploadToGridFS } = await import('@/lib/gridfs');
    const upload = await uploadToGridFS(Buffer.from('png-bytes'), 'test.png', 'image/png', testUserId);
    const req = new NextRequest(`http://localhost/api/updates/${testThreadId}/replies`, {
      method: 'POST',
      headers: { 'cookie': testCookie, 'content-type': 'application/json' },
      body: JSON.stringify({ body: 'Reply with attachment', attachments: [upload] }),
    });
    const context = { params: Promise.resolve({ threadId: testThreadId.toString() }) };
    const res = await POST(req, context);
    const data = await res.json();
    expect(res.status).toBe(201);
    expect(data.reply.attachments).toHaveLength(1);
    expect(data.reply.attachments[0].file_id).toBe(upload.file_id);
  });

  it('rebuilds stored attachment fields from the uploaded file, ignoring client-sent values', async () => {
    const { POST } = await import('@/app/api/updates/[threadId]/replies/route');
    const { uploadToGridFS } = await import('@/lib/gridfs');
    const upload = await uploadToGridFS(Buffer.from('png-bytes'), 'real.png', 'image/png', testUserId);
    const forged = { ...upload, filename: 'forged.png', size_bytes: 1, url: 'https://elsewhere.example/x.png' };
    const req = new NextRequest(`http://localhost/api/updates/${testThreadId}/replies`, {
      method: 'POST',
      headers: { 'cookie': testCookie, 'content-type': 'application/json' },
      body: JSON.stringify({ body: 'Reply with forged fields', attachments: [forged] }),
    });
    const res = await POST(req, { params: Promise.resolve({ threadId: testThreadId.toString() }) });
    expect(res.status).toBe(201);
    const stored = (await Update.findById(testThreadId).lean())!.replies[0].attachments[0];
    expect(stored.filename).toBe('real.png');
    expect(stored.size_bytes).toBe(upload.size_bytes);
    expect(stored.url).toBe(`/api/files/${upload.file_id}`);
  });

  it("returns 403 and stores nothing when an attachment is another member's upload", async () => {
    const { POST } = await import('@/app/api/updates/[threadId]/replies/route');
    const { uploadToGridFS } = await import('@/lib/gridfs');
    const someoneElse = new mongoose.Types.ObjectId();
    const upload = await uploadToGridFS(Buffer.from('png-bytes'), 'theirs.png', 'image/png', someoneElse);
    const req = new NextRequest(`http://localhost/api/updates/${testThreadId}/replies`, {
      method: 'POST',
      headers: { 'cookie': testCookie, 'content-type': 'application/json' },
      body: JSON.stringify({ body: 'Reply with their file', attachments: [upload] }),
    });
    const res = await POST(req, { params: Promise.resolve({ threadId: testThreadId.toString() }) });
    expect(res.status).toBe(403);
    expect((await Update.findById(testThreadId).lean())!.replies).toHaveLength(0);
  });

  it('returns 400 for an attachment whose file_id is not a file id', async () => {
    const { POST } = await import('@/app/api/updates/[threadId]/replies/route');
    const req = new NextRequest(`http://localhost/api/updates/${testThreadId}/replies`, {
      method: 'POST',
      headers: { 'cookie': testCookie, 'content-type': 'application/json' },
      body: JSON.stringify({ body: 'Reply with a bad attachment', attachments: [{ file_id: 'file-id-1' }] }),
    });
    const res = await POST(req, { params: Promise.resolve({ threadId: testThreadId.toString() }) });
    expect(res.status).toBe(400);
  });

  it('returns 400 when body is missing', async () => {
    const { POST } = await import('@/app/api/updates/[threadId]/replies/route');
    const req = new NextRequest(`http://localhost/api/updates/${testThreadId}/replies`, {
      method: 'POST',
      headers: { 'cookie': testCookie, 'content-type': 'application/json' },
      body: JSON.stringify({}),
    });
    const context = { params: Promise.resolve({ threadId: testThreadId.toString() }) };
    const res = await POST(req, context);
    expect(res.status).toBe(400);
  });

  it('returns 404 when thread does not exist', async () => {
    const { POST } = await import('@/app/api/updates/[threadId]/replies/route');
    const fakeId = new mongoose.Types.ObjectId();
    const req = new NextRequest(`http://localhost/api/updates/${fakeId}/replies`, {
      method: 'POST',
      headers: { 'cookie': testCookie, 'content-type': 'application/json' },
      body: JSON.stringify({ body: 'Reply to missing thread' }),
    });
    const context = { params: Promise.resolve({ threadId: fakeId.toString() }) };
    const res = await POST(req, context);
    expect(res.status).toBe(404);
  });

  it('returns 401 when no auth token', async () => {
    const { POST } = await import('@/app/api/updates/[threadId]/replies/route');
    const req = new NextRequest(`http://localhost/api/updates/${testThreadId}/replies`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ body: 'Unauthorized reply' }),
    });
    const context = { params: Promise.resolve({ threadId: testThreadId.toString() }) };
    const res = await POST(req, context);
    expect(res.status).toBe(401);
  });
});

describe('reply and synopsis size bounds (a thread is one Mongo document)', () => {
  async function postReply(body: unknown, threadId = testThreadId.toString()) {
    const { POST } = await import('@/app/api/updates/[threadId]/replies/route');
    return POST(
      new NextRequest(`http://localhost/api/updates/${threadId}/replies`, {
        method: 'POST',
        headers: { cookie: testCookie, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
      { params: Promise.resolve({ threadId }) },
    );
  }

  it('refuses a reply body over 10,000 characters (TEXT.replyBody), a null body and a malformed thread id', async () => {
    const long = await postReply({ body: 'x'.repeat(10_001) });
    expect(long.status).toBe(400);
    expect((await long.json()).error).toBe('Reply must be 10,000 characters or fewer.');
    expect((await postReply(null)).status).toBe(400);
    expect((await postReply({ body: 'hi' }, 'not-an-id')).status).toBe(404);
    expect((await Update.findById(testThreadId).lean())!.replies).toHaveLength(0);
  });

  it('stores each attachment once and refuses more than 3', async () => {
    const { uploadToGridFS } = await import('@/lib/gridfs');
    const uploads = [];
    for (let i = 0; i < 4; i++) uploads.push(await uploadToGridFS(Buffer.from(`png-${i}`), `a${i}.png`, 'image/png', testUserId));

    const four = await postReply({ body: 'four', attachments: uploads });
    expect(four.status).toBe(400);
    expect((await four.json()).error).toBe('A reply can have at most 3 attachments.');
    // The raw list is capped at COUNT.imagesPerReply before any item is looked at.
    expect((await postReply({ body: 'five', attachments: [uploads[0], uploads[0], uploads[0], uploads[0], uploads[1]] })).status).toBe(400);
    const dupes = await postReply({ body: 'dupes', attachments: [uploads[0], uploads[0], uploads[1]] });
    expect(dupes.status).toBe(201);
    expect((await dupes.json()).reply.attachments.map((a: { file_id: string }) => a.file_id)).toEqual([
      uploads[0].file_id,
      uploads[1].file_id,
    ]);
  });

  it('keeps only the last 50 earlier synopses and refuses an over-long synopsis', async () => {
    const { PATCH } = await import('@/app/api/updates/[threadId]/synopsis/route');
    const edit = (synopsis: unknown) =>
      PATCH(
        new NextRequest(`http://localhost/api/updates/${testThreadId}/synopsis`, {
          method: 'PATCH',
          headers: { cookie: testCookie, 'content-type': 'application/json' },
          body: JSON.stringify({ synopsis }),
        }),
        { params: Promise.resolve({ threadId: testThreadId.toString() }) },
      );
    expect((await edit('x'.repeat(2_001))).status).toBe(400);
    for (let i = 0; i < 53; i++) expect((await edit(`version ${i}`)).status).toBe(200);
    const thread = (await Update.findById(testThreadId).lean()) as { synopsis: string; synopsis_history: Array<{ body: string }> };
    expect(thread.synopsis).toBe('version 52');
    expect(thread.synopsis_history).toHaveLength(50);
    expect(thread.synopsis_history.at(-1)?.body).toBe('version 51');
  });
});
