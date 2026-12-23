import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { NextRequest } from 'next/server';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { makeAuthCookie } from '@/test-utils/auth';

/**
 * Per-file authorization for GET /api/files/:fileId (lib/file-access.ts).
 *
 * TeamSync has no teams or per-project membership: every active member can
 * read every project's threads. So "has access to the resource the file is
 * attached to" means the file is attached to a reply (by its uploader) on a
 * thread whose project exists, or is its uploader's profile picture. A member
 * asking for a file that isn't attached to anything they can reach (an upload
 * never posted, a deleted reply's file, a file on a deleted project's thread,
 * or someone else's file pasted into their own reply) gets 403.
 */

let mongod: MongoMemoryServer;
let Account: any;
let Project: any;
let Update: any;
let uploaderId: string;
let uploaderCookie: string;
let otherId: string;
let otherCookie: string;
let threadId: string;

// Real PNG signature bytes: the GET route serves by the bytes, not the label.
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('-per-file-authz-test-bytes')]);

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri();
  process.env.JWT_SECRET = 'test-secret-file-authz';
  const { connectDB } = await import('@/lib/db');
  await connectDB();
  Account = (await import('@/models/Account')).default;
  Project = (await import('@/models/Project')).default;
  Update = (await import('@/models/Update')).default;

  const uploader = await Account.create({ name: 'Uploader', email: 'uploader@example.com', status: 'active' });
  const other = await Account.create({ name: 'Other Member', email: 'other@example.com', status: 'active' });
  uploaderId = String(uploader._id);
  otherId = String(other._id);
  uploaderCookie = await makeAuthCookie(uploaderId);
  otherCookie = await makeAuthCookie(otherId);

  threadId = await makeThread('Visible project');
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
  delete process.env.MONGODB_URI;
  delete process.env.JWT_SECRET;
});

async function makeThread(title: string): Promise<string> {
  const project = await Project.create({ title, status: 'active', tracking_mode: 'manual', created_by: uploaderId });
  const thread = await Update.create({
    project_id: project._id,
    date: '2026-12-14',
    source: 'manual',
    author_id: uploaderId,
    authorship: { origin: 'manual' },
    synopsis: `${title} thread`,
  });
  return String(thread._id);
}

async function upload(asAccountId: string) {
  const { uploadToGridFS } = await import('@/lib/gridfs');
  return uploadToGridFS(PNG, 'shot.png', 'image/png', asAccountId);
}

/** A file stored the way uploads were before they carried `uploaded_by`. */
async function legacyUpload(): Promise<string> {
  const { getGridFSBucket } = await import('@/lib/gridfs');
  const stream = getGridFSBucket().openUploadStream('old.png', { metadata: { contentType: 'image/png' } });
  await pipeline(Readable.from(PNG), stream);
  return String(stream.id);
}

async function callGet(fileId: string, cookie?: string) {
  const { GET } = await import('@/app/api/files/[fileId]/route');
  const headers: Record<string, string> = cookie ? { Cookie: cookie } : {};
  const req = new NextRequest(`http://localhost/api/files/${fileId}`, { method: 'GET', headers });
  return GET(req, { params: Promise.resolve({ fileId }) });
}

async function postReply(cookie: string, onThread: string, attachments: unknown[]) {
  const { POST } = await import('@/app/api/updates/[threadId]/replies/route');
  const req = new NextRequest(`http://localhost/api/updates/${onThread}/replies`, {
    method: 'POST',
    headers: { cookie, 'content-type': 'application/json' },
    body: JSON.stringify({ body: 'see screenshot', attachments }),
  });
  return POST(req, { params: Promise.resolve({ threadId: onThread }) });
}

async function deleteReply(cookie: string, onThread: string, replyId: string) {
  const { DELETE } = await import('@/app/api/updates/[threadId]/replies/[replyId]/route');
  const req = new NextRequest(`http://localhost/api/updates/${onThread}/replies/${replyId}`, {
    method: 'DELETE',
    headers: { cookie },
  });
  return DELETE(req, { params: Promise.resolve({ threadId: onThread, replyId }) });
}

async function patchAvatar(cookie: string, accountId: string, avatarUrl: string) {
  const { PATCH } = await import('@/app/api/accounts/[id]/route');
  const req = new NextRequest(`http://localhost/api/accounts/${accountId}`, {
    method: 'PATCH',
    headers: { Cookie: cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ avatar_url: avatarUrl }),
  });
  return PATCH(req, { params: Promise.resolve({ id: accountId }) });
}

describe('GET /api/files/:fileId per-file authorization', () => {
  it('rejects an unauthenticated request with 401, even for a file on a visible thread', async () => {
    const file = await upload(uploaderId);
    expect((await postReply(uploaderCookie, threadId, [file])).status).toBe(201);
    expect((await callGet(file.file_id)).status).toBe(401);
  });

  it('lets a member who can read the thread read a file attached to a reply in it', async () => {
    const file = await upload(uploaderId);
    expect((await postReply(uploaderCookie, threadId, [file])).status).toBe(201);

    const res = await callGet(file.file_id, otherCookie);
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('image/png');
    // Set by the route, never by the proxy (proxy.test.ts says why).
    expect(res.headers.get('Cache-Control')).toBe('private, max-age=31536000, immutable');
    expect(Buffer.from(await res.arrayBuffer()).equals(PNG)).toBe(true);
  });

  it('lets the uploader read their own upload before it is attached to anything', async () => {
    const file = await upload(uploaderId);
    expect((await callGet(file.file_id, uploaderCookie)).status).toBe(200);
  });

  it('denies another member an upload that is not attached to anything (403)', async () => {
    const file = await upload(uploaderId);
    const res = await callGet(file.file_id, otherCookie);
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: 'Forbidden' });
  });

  it('removes the file once its reply is deleted, so nobody can read it', async () => {
    const file = await upload(uploaderId);
    const posted = await postReply(uploaderCookie, threadId, [file]);
    const { reply } = await posted.json();
    expect((await callGet(file.file_id, otherCookie)).status).toBe(200);

    expect((await deleteReply(uploaderCookie, threadId, String(reply._id))).status).toBe(200);
    expect((await callGet(file.file_id, otherCookie)).status).toBe(404);
    expect((await callGet(file.file_id, uploaderCookie)).status).toBe(404);
  });

  it('denies other members a file left behind by a reply deleted before cleanup existed, but serves the uploader', async () => {
    const file = await upload(uploaderId);
    const posted = await postReply(uploaderCookie, threadId, [file]);
    const { reply } = await posted.json();

    // What reply DELETE used to do: clear the attachments, keep the file.
    await Update.updateOne(
      { _id: threadId, 'replies._id': reply._id },
      { $set: { 'replies.$.body': '[deleted]', 'replies.$.attachments': [] } },
    );
    expect((await callGet(file.file_id, otherCookie)).status).toBe(403);
    expect((await callGet(file.file_id, uploaderCookie)).status).toBe(200);
  });

  it('denies a file attached to a thread whose project no longer exists', async () => {
    const goneThreadId = await makeThread('Deleted project');
    const file = await upload(uploaderId);
    expect((await postReply(uploaderCookie, goneThreadId, [file])).status).toBe(201);
    expect((await callGet(file.file_id, otherCookie)).status).toBe(200);

    const thread = await Update.findById(goneThreadId).lean();
    await Project.deleteOne({ _id: thread.project_id });
    expect((await callGet(file.file_id, otherCookie)).status).toBe(403);
  });

  it("does not let a member gain access by attaching another member's file to their own reply", async () => {
    const file = await upload(uploaderId);

    // Through the API: the reply route refuses the attachment.
    expect((await postReply(otherCookie, threadId, [file])).status).toBe(403);
    expect((await callGet(file.file_id, otherCookie)).status).toBe(403);

    // A reference stored some other way (data from before the write check)
    // still grants nothing: the reply's author is not the file's uploader.
    await Update.updateOne(
      { _id: threadId },
      {
        $push: {
          replies: {
            author_id: otherId,
            body: 'not mine',
            attachments: [{ ...file, url: `/api/files/${file.file_id}` }],
          },
        },
      },
    );
    expect((await callGet(file.file_id, otherCookie)).status).toBe(403);
  });

  it('serves a profile picture to every member once its owner saves it as their avatar', async () => {
    const file = await upload(uploaderId);
    expect((await callGet(file.file_id, otherCookie)).status).toBe(403);

    expect((await patchAvatar(uploaderCookie, uploaderId, file.url)).status).toBe(200);
    expect((await callGet(file.file_id, otherCookie)).status).toBe(200);

    // The settings page re-sends the current avatar on every save.
    expect((await patchAvatar(uploaderCookie, uploaderId, file.url)).status).toBe(200);
  });

  it("refuses an avatar pointing at another member's file, on any account", async () => {
    const file = await upload(uploaderId);
    expect((await patchAvatar(otherCookie, otherId, file.url)).status).toBe(403);
    expect((await patchAvatar(otherCookie, uploaderId, file.url)).status).toBe(403);
    expect((await callGet(file.file_id, otherCookie)).status).toBe(403);
  });

  describe('the type served comes from the bytes, not the stored label', () => {
    const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
    const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');

    async function stored(bytes: Buffer, label: string, name: string) {
      const { uploadToGridFS } = await import('@/lib/gridfs');
      return uploadToGridFS(bytes, name, label, uploaderId);
    }

    it('displays an old upload labelled image/jpg as JPEG', async () => {
      const file = await stored(JPEG, 'image/jpg', 'photo.jpg');
      const res = await callGet(file.file_id, uploaderCookie);
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toBe('image/jpeg');
      expect(res.headers.get('content-disposition')).toMatch(/^inline/);
    });

    it('keeps an SVG a download, whatever its label says', async () => {
      for (const label of ['image/svg+xml', 'image/png']) {
        const file = await stored(SVG, label, 'drawing.svg');
        const res = await callGet(file.file_id, uploaderCookie);
        expect(res.status).toBe(200);
        expect(res.headers.get('content-type'), label).toBe('application/octet-stream');
        expect(res.headers.get('content-disposition'), label).toMatch(/^attachment/);
      }
    });

    it('still serves a correctly labelled PNG inline', async () => {
      const file = await upload(uploaderId);
      const res = await callGet(file.file_id, uploaderCookie);
      expect(res.headers.get('content-type')).toBe('image/png');
      expect(res.headers.get('content-disposition')).toMatch(/^inline/);
    });
  });

  describe('files stored before uploads were stamped with their uploader', () => {
    it('stay readable to members through the reply that references them', async () => {
      const fileId = await legacyUpload();
      await Update.updateOne(
        { _id: threadId },
        {
          $push: {
            replies: {
              author_id: uploaderId,
              body: 'old screenshot',
              attachments: [
                { file_id: fileId, filename: 'old.png', mime_type: 'image/png', size_bytes: PNG.length, url: `/api/files/${fileId}` },
              ],
            },
          },
        },
      );
      expect((await callGet(fileId, otherCookie)).status).toBe(200);
    });

    it('are denied to everyone when nothing references them', async () => {
      const fileId = await legacyUpload();
      expect((await callGet(fileId, otherCookie)).status).toBe(403);
      expect((await callGet(fileId, uploaderCookie)).status).toBe(403);
    });

    it('cannot be attached to a new reply, since no uploader can be proven', async () => {
      const fileId = await legacyUpload();
      expect((await postReply(uploaderCookie, threadId, [{ file_id: fileId }])).status).toBe(403);
    });
  });
});
