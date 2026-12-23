/**
 * Input limits on the thread routes (lib/limits.ts, release v2.0.9) and the
 * PATCH /api/updates/:threadId pin-toggle bug: a body that isn't a string (or
 * a JSON null) is a 400 and never flips the pin. Real routes, real auth, an
 * in-memory database.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { NextRequest } from 'next/server';
import { COUNT, TEXT } from '@/lib/limits';

let mongod: MongoMemoryServer;
let cookie: string;
let memberId: mongoose.Types.ObjectId;
let projectId: mongoose.Types.ObjectId;
let Update: any;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri();
  process.env.JWT_SECRET = 'thread-input-limits-secret-at-least-32-characters';
  const { connectDB } = await import('@/lib/db');
  await connectDB();
  const Account = (await import('@/models/Account')).default;
  const Project = (await import('@/models/Project')).default;
  Update = (await import('@/models/Update')).default;
  const { makeAuthCookie } = await import('@/test-utils/auth');
  const member = await Account.create({ name: 'Member', email: 'thread-limits@example.com', status: 'active' });
  memberId = member._id as mongoose.Types.ObjectId;
  cookie = await makeAuthCookie(String(member._id));
  projectId = (await Project.create({ title: 'Threads', created_by: memberId }))._id as mongoose.Types.ObjectId;
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
  delete process.env.MONGODB_URI;
  delete process.env.JWT_SECRET;
});

async function newThread(fields: Record<string, unknown> = {}): Promise<string> {
  const thread = await Update.create({
    project_id: projectId,
    date: '2026-12-20',
    source: 'manual',
    author_id: memberId,
    authorship: { origin: 'manual' },
    synopsis: 'A thread',
    body: 'original body',
    is_pinned: false,
    ...fields,
  });
  return String(thread._id);
}
function request(url: string, method: string, init: { json?: unknown; raw?: string } = {}) {
  const hasBody = init.raw !== undefined || 'json' in init;
  return new NextRequest(url, {
    method,
    headers: { Cookie: cookie, ...(hasBody ? { 'Content-Type': 'application/json' } : {}) },
    ...(init.raw !== undefined ? { body: init.raw } : 'json' in init ? { body: JSON.stringify(init.json) } : {}),
  });
}
const ctx = (params: Record<string, string>) => ({ params: Promise.resolve(params) });
async function stored(id: string) {
  return Update.findById(id).lean();
}

// ─────────────────────────────────────────────────────────────────────────────
describe('PATCH /api/updates/:threadId', () => {
  async function patch(id: string, init: { json?: unknown; raw?: string } = {}) {
    const { PATCH } = await import('@/app/api/updates/[threadId]/route');
    return PATCH(request(`http://localhost/api/updates/${id}`, 'PATCH', init), ctx({ threadId: id }));
  }

  it('the thread card\'s pin toggle (a PATCH with no body) still flips the pin, both ways', async () => {
    const id = await newThread();
    const first = await patch(id);
    expect(first.status).toBe(200);
    expect((await first.json()).thread.is_pinned).toBe(true);
    const second = await patch(id);
    expect((await second.json()).thread.is_pinned).toBe(false);
    // A JSON object without a `body` key toggles too, as it always has.
    expect((await (await patch(id, { json: {} })).json()).thread.is_pinned).toBe(true);
  });

  it('a body that is not a string, a JSON null, a non-object or malformed JSON is a 400 and never flips the pin', async () => {
    const id = await newThread();
    for (const init of [
      { json: { body: 42 } },
      { json: { body: null } },
      { json: { body: { $set: { is_pinned: true } } } },
      { json: { body: ['x'] } },
      { json: null },
      { json: [1, 2] },
      { json: 'body' },
      { raw: '{"body": "unterminated' },
    ]) {
      const res = await patch(id, init);
      expect(res.status, JSON.stringify(init)).toBe(400);
      expect((await res.json()).error).toBe('invalid_body');
    }
    const thread = await stored(id);
    expect(thread.is_pinned).toBe(false);
    expect(thread.body).toBe('original body');
  });

  it('a body edit is at most TEXT.threadBody characters (trimmed) and is stored trimmed', async () => {
    const id = await newThread();
    const atLimit = await patch(id, { json: { body: `  ${'b'.repeat(TEXT.threadBody)}  ` } });
    expect(atLimit.status).toBe(200);
    expect((await stored(id)).body).toHaveLength(TEXT.threadBody);
    const over = await patch(id, { json: { body: 'b'.repeat(TEXT.threadBody + 1) } });
    expect(over.status).toBe(400);
    expect((await over.json()).error).toBe('Body must be 20,000 characters or fewer.');
    expect((await stored(id)).is_pinned).toBe(false);
  });

  it('a malformed thread id is a 404', async () => {
    expect((await patch('abcdefghijkl')).status).toBe(404);
  });
});

describe('DELETE /api/updates/:threadId', () => {
  it('a malformed id is a 404 (it used to throw a CastError: a 500)', async () => {
    const { DELETE } = await import('@/app/api/updates/[threadId]/route');
    for (const id of ['not-an-id', 'abcdefghijkl', 'z'.repeat(24)]) {
      const res = await DELETE(request(`http://localhost/api/updates/${id}`, 'DELETE'), ctx({ threadId: id }));
      expect(res.status).toBe(404);
      expect((await res.json()).error).toBe('Thread not found');
    }
    const id = await newThread();
    expect((await DELETE(request(`http://localhost/api/updates/${id}`, 'DELETE'), ctx({ threadId: id }))).status).toBe(200);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
describe('POST /api/updates/:threadId/replies: at most COUNT.repliesPerThread replies', () => {
  async function reply(id: string, json: unknown) {
    const { POST } = await import('@/app/api/updates/[threadId]/replies/route');
    return POST(request(`http://localhost/api/updates/${id}/replies`, 'POST', { json }), ctx({ threadId: id }));
  }
  function replies(n: number) {
    return Array.from({ length: n }, (_, i) => ({
      _id: new mongoose.Types.ObjectId(),
      author_id: memberId,
      body: `r${i}`,
      attachments: [],
      created_at: new Date(),
      edited_at: null,
      edit_count: 0,
    }));
  }

  it('the last free place is taken; the next reply is a 400 with the count sentence', async () => {
    const id = await newThread();
    await Update.collection.updateOne({ _id: new mongoose.Types.ObjectId(id) }, { $set: { replies: replies(COUNT.repliesPerThread - 1) } });
    expect((await reply(id, { body: 'the 500th' })).status).toBe(201);
    const full = await reply(id, { body: 'the 501st' });
    expect(full.status).toBe(400);
    expect((await full.json()).error).toBe('A thread can have at most 500 replies.');
    expect((await stored(id)).replies).toHaveLength(COUNT.repliesPerThread);
  });

  it('the cap holds in the update filter itself: a thread that filled up after it was read is refused, not overfilled', async () => {
    const id = await newThread();
    await Update.collection.updateOne({ _id: new mongoose.Types.ObjectId(id) }, { $set: { replies: replies(COUNT.repliesPerThread) } });
    // The route's first read sees an empty thread (as a request racing others would).
    const actual = await Update.findById(id).lean();
    const spy = vi.spyOn(Update, 'findById').mockReturnValueOnce({ lean: async () => ({ ...actual, replies: [] }) });
    const res = await reply(id, { body: 'racing' });
    spy.mockRestore();
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('A thread can have at most 500 replies.');
    expect((await stored(id)).replies).toHaveLength(COUNT.repliesPerThread);
  });

  it('a thread deleted between the read and the push is a 404, not "full"', async () => {
    const id = await newThread();
    const actual = await Update.findById(id).lean();
    await Update.deleteOne({ _id: id });
    const spy = vi.spyOn(Update, 'findById').mockReturnValueOnce({ lean: async () => actual });
    const res = await reply(id, { body: 'too late' });
    spy.mockRestore();
    expect(res.status).toBe(404);
  });

  it('a reply is at most TEXT.replyBody characters (trimmed), on POST and on PATCH', async () => {
    const id = await newThread();
    const atLimit = await reply(id, { body: `  ${'r'.repeat(TEXT.replyBody)}  ` });
    expect(atLimit.status).toBe(201);
    const replyId = String((await atLimit.json()).reply._id);
    const over = await reply(id, { body: 'r'.repeat(TEXT.replyBody + 1) });
    expect(over.status).toBe(400);
    expect((await over.json()).error).toBe('Reply must be 10,000 characters or fewer.');

    const { PATCH } = await import('@/app/api/updates/[threadId]/replies/[replyId]/route');
    const edit = (body: string) =>
      PATCH(request(`http://localhost/api/updates/${id}/replies/${replyId}`, 'PATCH', { json: { body } }), ctx({ threadId: id, replyId }));
    expect((await edit('e'.repeat(TEXT.replyBody))).status).toBe(200);
    const longEdit = await edit('e'.repeat(TEXT.replyBody + 1));
    expect(longEdit.status).toBe(400);
    expect((await longEdit.json()).error).toBe('Reply must be 10,000 characters or fewer.');
  });

  it('more than COUNT.imagesPerReply attachments is refused before any of them is looked at', async () => {
    const id = await newThread();
    const fake = (i: number) => ({ file_id: `${'0'.repeat(23)}${i}` });
    const res = await reply(id, { body: 'pics', attachments: [fake(1), fake(2), fake(3), fake(4)] });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('A reply can have at most 3 attachments.');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
describe('PATCH /api/updates/:threadId/synopsis', () => {
  async function edit(id: string, synopsis: unknown) {
    const { PATCH } = await import('@/app/api/updates/[threadId]/synopsis/route');
    return PATCH(request(`http://localhost/api/updates/${id}/synopsis`, 'PATCH', { json: { synopsis } }), ctx({ threadId: id }));
  }

  it('at most TEXT.synopsis characters (trimmed); one line, a line break allowed', async () => {
    const id = await newThread();
    expect((await edit(id, 's'.repeat(TEXT.synopsis))).status).toBe(200);
    const over = await edit(id, 's'.repeat(TEXT.synopsis + 1));
    expect(over.status).toBe(400);
    expect((await over.json()).error).toBe('Synopsis must be 2,000 characters or fewer.');
    expect((await edit(id, '## Added\n- a thing')).status).toBe(200);
    expect((await edit(id, '## Added\n\t- an indented thing')).status).toBe(200);
    for (const synopsis of ['evil\u202etxt', 'bell\u0007']) {
      const res = await edit(id, synopsis);
      expect(res.status, JSON.stringify(synopsis)).toBe(400);
      expect((await res.json()).error).toBe('invalid_body');
    }
  });
});
