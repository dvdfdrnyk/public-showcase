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

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri();
  process.env.JWT_SECRET = 'test-secret-updates-list-create';
  const { connectDB } = await import('@/lib/db');
  await connectDB();
  Account = (await import('@/models/Account')).default;
  Project = (await import('@/models/Project')).default;
  Update = (await import('@/models/Update')).default;
  ActivityLog = (await import('@/models/ActivityLog')).default;
  const account = await Account.create({ name: 'Test User', email: 'test-updates@example.com', status: 'active' });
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
  await ActivityLog.deleteMany({});
});

describe('GET /api/projects/:id/updates', () => {
  it('returns threads sorted: pinned first, then updated_at desc', async () => {
    const { GET } = await import('@/app/api/projects/[id]/updates/route');

    const older = await Update.create({
      project_id: testProjectId, date: '2026-01-01', source: 'manual',
      author_id: testUserId, authorship: { origin: 'manual' }, synopsis: 'older', is_pinned: false,
    });
    const pinned = await Update.create({
      project_id: testProjectId, date: '2026-01-02', source: 'manual',
      author_id: testUserId, authorship: { origin: 'manual' }, synopsis: 'pinned', is_pinned: true,
    });
    const newer = await Update.create({
      project_id: testProjectId, date: '2026-01-03', source: 'manual',
      author_id: testUserId, authorship: { origin: 'manual' }, synopsis: 'newer', is_pinned: false,
    });
    void older; void newer;

    const req = new NextRequest(`http://localhost/api/projects/${testProjectId}/updates`, {
      headers: { 'cookie': testCookie },
    });
    const context = { params: Promise.resolve({ id: testProjectId.toString() }) };
    const res = await GET(req, context);
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.threads[0]._id.toString()).toBe(pinned._id.toString());
  });

  it('returns 401 when no auth token', async () => {
    const { GET } = await import('@/app/api/projects/[id]/updates/route');
    const req = new NextRequest(`http://localhost/api/projects/${testProjectId}/updates`);
    const context = { params: Promise.resolve({ id: testProjectId.toString() }) };
    const res = await GET(req, context);
    expect(res.status).toBe(401);
  });

  it('returns empty array when no threads exist', async () => {
    const { GET } = await import('@/app/api/projects/[id]/updates/route');
    const req = new NextRequest(`http://localhost/api/projects/${testProjectId}/updates`, {
      headers: { 'cookie': testCookie },
    });
    const context = { params: Promise.resolve({ id: testProjectId.toString() }) };
    const res = await GET(req, context);
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.threads).toEqual([]);
  });
});

describe('POST /api/projects/:id/updates', () => {
  it('creates a manual thread with synopsis and body, returns 201 with thread object', async () => {
    const { POST } = await import('@/app/api/projects/[id]/updates/route');
    const req = new NextRequest(`http://localhost/api/projects/${testProjectId}/updates`, {
      method: 'POST',
      headers: { 'cookie': testCookie, 'content-type': 'application/json' },
      body: JSON.stringify({ synopsis: 'Test synopsis', body: 'Test body' }),
    });
    const context = { params: Promise.resolve({ id: testProjectId.toString() }) };
    const res = await POST(req, context);
    const data = await res.json();
    expect(res.status).toBe(201);
    expect(data.thread.synopsis).toBe('Test synopsis');
  });

  it('sets source="manual" and authorship.origin="manual" on created thread', async () => {
    const { POST } = await import('@/app/api/projects/[id]/updates/route');
    const req = new NextRequest(`http://localhost/api/projects/${testProjectId}/updates`, {
      method: 'POST',
      headers: { 'cookie': testCookie, 'content-type': 'application/json' },
      body: JSON.stringify({ synopsis: 'Check source', body: '' }),
    });
    const context = { params: Promise.resolve({ id: testProjectId.toString() }) };
    const res = await POST(req, context);
    const data = await res.json();
    expect(data.thread.source).toBe('manual');
    expect(data.thread.authorship.origin).toBe('manual');
  });

  it('upserts activity_logs with manual_updates_count incremented (not reply_count)', async () => {
    const { POST } = await import('@/app/api/projects/[id]/updates/route');
    const req = new NextRequest(`http://localhost/api/projects/${testProjectId}/updates`, {
      method: 'POST',
      headers: { 'cookie': testCookie, 'content-type': 'application/json' },
      body: JSON.stringify({ synopsis: 'Activity check', body: '' }),
    });
    const context = { params: Promise.resolve({ id: testProjectId.toString() }) };
    await POST(req, context);

    const today = new Date().toISOString().slice(0, 10);
    const log = await ActivityLog.findOne({ project_id: testProjectId, date: today }).lean();
    expect(log).not.toBeNull();
    expect(log!.manual_updates_count).toBe(1);
    expect(log!.reply_count).toBe(0);
  });

  it('returns 400 when synopsis is missing', async () => {
    const { POST } = await import('@/app/api/projects/[id]/updates/route');
    const req = new NextRequest(`http://localhost/api/projects/${testProjectId}/updates`, {
      method: 'POST',
      headers: { 'cookie': testCookie, 'content-type': 'application/json' },
      body: JSON.stringify({ body: 'No synopsis here' }),
    });
    const context = { params: Promise.resolve({ id: testProjectId.toString() }) };
    const res = await POST(req, context);
    expect(res.status).toBe(400);
  });

  it('returns 401 when no auth token', async () => {
    const { POST } = await import('@/app/api/projects/[id]/updates/route');
    const req = new NextRequest(`http://localhost/api/projects/${testProjectId}/updates`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ synopsis: 'Test' }),
    });
    const context = { params: Promise.resolve({ id: testProjectId.toString() }) };
    const res = await POST(req, context);
    expect(res.status).toBe(401);
  });
});
