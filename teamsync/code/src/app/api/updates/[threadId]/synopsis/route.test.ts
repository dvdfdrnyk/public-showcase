import { describe, it, beforeAll, afterAll, beforeEach, expect } from 'vitest';
import { NextRequest } from 'next/server';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { makeAuthCookie } from '@/test-utils/auth';

let mongod: MongoMemoryServer;
let Account: any;
let Project: any;
let Update: any;
let testCookie: string;
let testUserId: mongoose.Types.ObjectId;
let testProjectId: mongoose.Types.ObjectId;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri();
  process.env.JWT_SECRET = 'test-secret-synopsis';
  const { connectDB } = await import('@/lib/db');
  await connectDB();
  Account = (await import('@/models/Account')).default;
  Project = (await import('@/models/Project')).default;
  Update = (await import('@/models/Update')).default;
  const account = await Account.create({ name: 'Test User', email: 'test-synopsis@example.com', status: 'active' });
  testUserId = account._id;
  testCookie = await makeAuthCookie(account._id.toString());
  const project = await Project.create({ title: 'Test Project', status: 'active', tracking_mode: 'manual', created_by: testUserId });
  testProjectId = project._id;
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

async function makePatchRequest(threadId: string, body: unknown, cookie?: string): Promise<Response> {
  const { PATCH } = await import('./route');
  const url = `http://localhost/api/updates/${threadId}/synopsis`;
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (cookie) headers['Cookie'] = cookie;
  const req = new NextRequest(url, {
    method: 'PATCH',
    headers,
    body: JSON.stringify(body),
  });
  return PATCH(req, { params: Promise.resolve({ threadId }) });
}

describe('PATCH /api/updates/:threadId/synopsis', () => {
  it('archives previous synopsis in synopsis_history[] before overwriting', async () => {
    const thread = await Update.create({
      project_id: testProjectId,
      date: '2026-03-16',
      source: 'manual',
      author_id: testUserId,
      authorship: { origin: 'manual', modified_by: null, modified_at: null, edit_count: 0 },
      synopsis: 'Original synopsis',
    });

    const res = await makePatchRequest(thread._id.toString(), { synopsis: 'New synopsis' }, testCookie);
    expect(res.status).toBe(200);

    const updated = await Update.findById(thread._id).lean();
    expect(updated.synopsis_history).toHaveLength(1);
    expect(updated.synopsis_history[0].body).toBe('Original synopsis');
    expect(updated.synopsis_history[0].reason).toBeNull();
  });

  it('sets new synopsis text on the thread document', async () => {
    const thread = await Update.create({
      project_id: testProjectId,
      date: '2026-03-16',
      source: 'manual',
      author_id: testUserId,
      authorship: { origin: 'manual', modified_by: null, modified_at: null, edit_count: 0 },
      synopsis: 'Old text',
    });

    const res = await makePatchRequest(thread._id.toString(), { synopsis: '  Trimmed synopsis  ' }, testCookie);
    expect(res.status).toBe(200);

    const updated = await Update.findById(thread._id).lean();
    expect(updated.synopsis).toBe('Trimmed synopsis');
  });

  it('updates authorship.modified_by and authorship.modified_at', async () => {
    const before = new Date();
    const thread = await Update.create({
      project_id: testProjectId,
      date: '2026-03-16',
      source: 'manual',
      author_id: testUserId,
      authorship: { origin: 'manual', modified_by: null, modified_at: null, edit_count: 0 },
      synopsis: 'Some synopsis',
    });

    const res = await makePatchRequest(thread._id.toString(), { synopsis: 'Updated synopsis' }, testCookie);
    expect(res.status).toBe(200);

    const updated = await Update.findById(thread._id).lean();
    expect(updated.authorship.modified_by.toString()).toBe(testUserId.toString());
    expect(updated.authorship.modified_at).toBeInstanceOf(Date);
    expect(updated.authorship.modified_at.getTime()).toBeGreaterThanOrEqual(before.getTime());
  });

  it('increments authorship.edit_count', async () => {
    const thread = await Update.create({
      project_id: testProjectId,
      date: '2026-03-16',
      source: 'manual',
      author_id: testUserId,
      authorship: { origin: 'manual', modified_by: null, modified_at: null, edit_count: 0 },
      synopsis: 'Some synopsis',
    });

    await makePatchRequest(thread._id.toString(), { synopsis: 'Edit 1' }, testCookie);
    await makePatchRequest(thread._id.toString(), { synopsis: 'Edit 2' }, testCookie);

    const updated = await Update.findById(thread._id).lean();
    expect(updated.authorship.edit_count).toBe(2);
  });

  it('does NOT change authorship.origin (immutability check)', async () => {
    const thread = await Update.create({
      project_id: testProjectId,
      date: '2026-03-16',
      source: 'manual',
      author_id: testUserId,
      authorship: { origin: 'manual', modified_by: null, modified_at: null, edit_count: 0 },
      synopsis: 'Some synopsis',
    });

    const res = await makePatchRequest(thread._id.toString(), { synopsis: 'Updated synopsis' }, testCookie);
    expect(res.status).toBe(200);

    const updated = await Update.findById(thread._id).lean();
    expect(updated.authorship.origin).toBe('manual');
  });

  it('returns 400 when synopsis body is empty string', async () => {
    const thread = await Update.create({
      project_id: testProjectId,
      date: '2026-03-16',
      source: 'manual',
      author_id: testUserId,
      authorship: { origin: 'manual', modified_by: null, modified_at: null, edit_count: 0 },
      synopsis: 'Some synopsis',
    });

    const res = await makePatchRequest(thread._id.toString(), { synopsis: '   ' }, testCookie);
    expect(res.status).toBe(400);

    const resNoSynopsis = await makePatchRequest(thread._id.toString(), {}, testCookie);
    expect(resNoSynopsis.status).toBe(400);
  });

  it('returns 404 when thread does not exist', async () => {
    const fakeId = new mongoose.Types.ObjectId().toString();
    const res = await makePatchRequest(fakeId, { synopsis: 'Some text' }, testCookie);
    expect(res.status).toBe(404);
  });

  it('returns 401 when no auth token', async () => {
    const thread = await Update.create({
      project_id: testProjectId,
      date: '2026-03-16',
      source: 'manual',
      author_id: testUserId,
      authorship: { origin: 'manual', modified_by: null, modified_at: null, edit_count: 0 },
      synopsis: 'Some synopsis',
    });

    const res = await makePatchRequest(thread._id.toString(), { synopsis: 'New synopsis' });
    expect(res.status).toBe(401);
  });
});
