import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { NextRequest } from 'next/server';
import { makeAuthCookie } from '@/test-utils/auth';
import { seedAccountSecrets, expectNoAccountSecrets } from '@/test-utils/account-secrets';
import { COUNT } from '@/lib/limits';

let mongod: MongoMemoryServer;
let Account: any;
let testCookie: string;
let testAccountId: string;
let otherCookie: string;
let Project: any;

/** A project that exists, for the ids the route keeps. */
async function makeProject(title = 'Today project'): Promise<string> {
  return String((await Project.create({ title, created_by: new mongoose.Types.ObjectId() }))._id);
}

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri();
  process.env.JWT_SECRET = 'test-secret-today-route';

  const { connectDB } = await import('@/lib/db');
  await connectDB();

  Account = (await import('@/models/Account')).default;
  Project = (await import('@/models/Project')).default;

  const account = await Account.create({
    name: 'Eve',
    email: 'eve@example.com',
    status: 'active',
    tag_color: '#8B5CF6',
  });
  testAccountId = String(account._id);
  testCookie = await makeAuthCookie(testAccountId);

  const other = await Account.create({
    name: 'Frank',
    email: 'frank@example.com',
    status: 'active',
    tag_color: '#EC4899',
  });
  otherCookie = await makeAuthCookie(other._id.toString());
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
  delete process.env.MONGODB_URI;
  delete process.env.JWT_SECRET;
});

describe('PUT /api/accounts/[id]/today', () => {
  it('sets working_on_today to provided project_ids array', async () => {
    const { PUT } = await import('@/app/api/accounts/[id]/today/route');
    const projectId = await makeProject();
    const req = new NextRequest(`http://localhost/api/accounts/${testAccountId}/today`, {
      method: 'PUT',
      headers: { Cookie: testCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ project_ids: [projectId] }),
    });
    const res = await PUT(req, { params: Promise.resolve({ id: testAccountId }) });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.account.working_on_today).toHaveLength(1);
    expect(String(body.account.working_on_today[0])).toBe(projectId);
    expect(body.account.token).toBeUndefined();
  });

  it('clears working_on_today when empty project_ids array provided', async () => {
    const { PUT } = await import('@/app/api/accounts/[id]/today/route');
    const req = new NextRequest(`http://localhost/api/accounts/${testAccountId}/today`, {
      method: 'PUT',
      headers: { Cookie: testCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ project_ids: [] }),
    });
    const res = await PUT(req, { params: Promise.resolve({ id: testAccountId }) });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.account.working_on_today).toHaveLength(0);
  });

  it('returns 403 when id does not match authenticated user', async () => {
    const { PUT } = await import('@/app/api/accounts/[id]/today/route');
    const req = new NextRequest(`http://localhost/api/accounts/${testAccountId}/today`, {
      method: 'PUT',
      headers: { Cookie: otherCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ project_ids: [] }),
    });
    // otherToken authenticates as Frank, but we're updating Eve's id
    const res = await PUT(req, { params: Promise.resolve({ id: testAccountId }) });
    expect(res.status).toBe(403);
  });

  // This route is owner-only (no host override), so the owner is the only
  // caller who ever sees its response.
  it("never returns the account's secret fields, even to the owner", async () => {
    await seedAccountSecrets(testAccountId);
    const { PUT } = await import('@/app/api/accounts/[id]/today/route');
    const req = new NextRequest(`http://localhost/api/accounts/${testAccountId}/today`, {
      method: 'PUT',
      headers: { Cookie: testCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ project_ids: [] }),
    });
    const res = await PUT(req, { params: Promise.resolve({ id: testAccountId }) });
    expect(res.status).toBe(200);
    expectNoAccountSecrets(await res.json());
  });
});

describe('PUT /api/accounts/[id]/today: project_ids is checked', () => {
  async function put(body: unknown) {
    const { PUT } = await import('@/app/api/accounts/[id]/today/route');
    const req = new NextRequest(`http://localhost/api/accounts/${testAccountId}/today`, {
      method: 'PUT',
      headers: { Cookie: testCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return PUT(req, { params: Promise.resolve({ id: testAccountId }) });
  }

  it('refuses a non-array, a non-id entry, an operator object and an oversized list', async () => {
    const tooMany = Array.from({ length: 51 }, () => new mongoose.Types.ObjectId().toString());
    for (const project_ids of ['abc', ['not-an-id'], [{ $gt: '' }], { $ne: null }, tooMany]) {
      expect((await put({ project_ids })).status, JSON.stringify(project_ids).slice(0, 40)).toBe(400);
    }
  });

  it('stores each id once', async () => {
    const pid = await makeProject();
    const res = await put({ project_ids: [pid, pid, pid] });
    expect(res.status).toBe(200);
    expect((await res.json()).account.working_on_today.map(String)).toEqual([pid]);
  });

  it('answers 400, not 500, for invalid JSON and a body that is not an object', async () => {
    const { PUT } = await import('@/app/api/accounts/[id]/today/route');
    for (const raw of ['{not json', 'null', '[]', '"text"', '42']) {
      const req = new NextRequest(`http://localhost/api/accounts/${testAccountId}/today`, {
        method: 'PUT',
        headers: { Cookie: testCookie, 'Content-Type': 'application/json' },
        body: raw,
      });
      const res = await PUT(req, { params: Promise.resolve({ id: testAccountId }) });
      expect(res.status, raw).toBe(400);
      expect(await res.json()).toEqual({ error: 'invalid_body' });
    }
  });

  it('takes exactly COUNT.todayProjects ids and refuses one more', async () => {
    const ids = await Promise.all(Array.from({ length: COUNT.todayProjects + 1 }, (_, i) => makeProject(`P${i}`)));
    const atLimit = await put({ project_ids: ids.slice(0, COUNT.todayProjects) });
    expect(atLimit.status).toBe(200);
    expect((await atLimit.json()).account.working_on_today).toHaveLength(COUNT.todayProjects);
    const over = await put({ project_ids: ids });
    expect(over.status).toBe(400);
    expect(await over.json()).toEqual({ error: 'project_ids must be an array of at most 50 project ids' });
  });

  it('keeps only the ids of projects that exist', async () => {
    const real = await makeProject('Real');
    const gone = new mongoose.Types.ObjectId().toString();
    const res = await put({ project_ids: [gone, real] });
    expect(res.status).toBe(200);
    expect((await res.json()).account.working_on_today.map(String)).toEqual([real]);
    const stored = await Account.findById(testAccountId).lean();
    expect(stored.working_on_today.map(String)).toEqual([real]);
  });
});
