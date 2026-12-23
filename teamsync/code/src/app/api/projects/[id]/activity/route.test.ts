import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { NextRequest } from 'next/server';
import { makeAuthCookie } from '@/test-utils/auth';

let mongod: MongoMemoryServer;
let Account: any;
let ActivityLog: any;
let testCookie: string;
let testProjectId: mongoose.Types.ObjectId;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri();
  process.env.JWT_SECRET = 'test-secret-activity-route';

  const { connectDB } = await import('@/lib/db');
  await connectDB();

  Account = (await import('@/models/Account')).default;
  ActivityLog = (await import('@/models/ActivityLog')).default;

  const account = await Account.create({
    name: 'Activity Test User',
    email: 'activity-test@example.com',
    status: 'active',
  });
  testCookie = await makeAuthCookie(account._id.toString());

  testProjectId = new mongoose.Types.ObjectId();
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
  delete process.env.MONGODB_URI;
  delete process.env.JWT_SECRET;
});

beforeEach(async () => {
  await ActivityLog.deleteMany({});
});

describe('GET /api/projects/:id/activity', () => {
  it('returns padded array of length equal to ?days= param (default 90)', async () => {
    const { GET } = await import('./route');

    const req = new NextRequest(
      `http://localhost/api/projects/${testProjectId}/activity`,
      { headers: { Cookie: testCookie } },
    );
    const res = await GET(req, {
      params: Promise.resolve({ id: testProjectId.toString() }),
    });
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.activity).toHaveLength(90);
  });

  it('?days=7 returns exactly 7 entries', async () => {
    const { GET } = await import('./route');

    const req = new NextRequest(
      `http://localhost/api/projects/${testProjectId}/activity?days=7`,
      { headers: { Cookie: testCookie } },
    );
    const res = await GET(req, {
      params: Promise.resolve({ id: testProjectId.toString() }),
    });
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.activity).toHaveLength(7);
  });

  it('fills missing dates with intensity 0 (no activity_log gaps in output)', async () => {
    const { GET } = await import('./route');

    // Insert one log entry for today
    const today = new Date().toISOString().slice(0, 10);
    await ActivityLog.create({
      project_id: testProjectId,
      date: today,
      intensity: 3,
    });

    const days = 7;
    const req = new NextRequest(
      `http://localhost/api/projects/${testProjectId}/activity?days=${days}`,
      { headers: { Cookie: testCookie } },
    );
    const res = await GET(req, {
      params: Promise.resolve({ id: testProjectId.toString() }),
    });
    const body = await res.json();

    expect(body.activity).toHaveLength(days);

    // Today's entry should have intensity 3
    const todayEntry = body.activity.find(
      (e: { date: string; intensity: number }) => e.date === today,
    );
    expect(todayEntry).toBeDefined();
    expect(todayEntry.intensity).toBe(3);

    // All other entries should have intensity 0
    const otherEntries = body.activity.filter(
      (e: { date: string; intensity: number }) => e.date !== today,
    );
    expect(otherEntries.every((e: { date: string; intensity: number }) => e.intensity === 0)).toBe(
      true,
    );
  });

  it('empty project (no activity_logs) returns all-zero intensity array', async () => {
    const { GET } = await import('./route');

    const emptyProjectId = new mongoose.Types.ObjectId();
    const days = 30;
    const req = new NextRequest(
      `http://localhost/api/projects/${emptyProjectId}/activity?days=${days}`,
      { headers: { Cookie: testCookie } },
    );
    const res = await GET(req, {
      params: Promise.resolve({ id: emptyProjectId.toString() }),
    });
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.activity).toHaveLength(days);
    expect(
      body.activity.every((e: { date: string; intensity: number }) => e.intensity === 0),
    ).toBe(true);
  });

  it('response shape: { activity: Array<{ date: string; intensity: number }> }', async () => {
    const { GET } = await import('./route');

    const req = new NextRequest(
      `http://localhost/api/projects/${testProjectId}/activity?days=3`,
      { headers: { Cookie: testCookie } },
    );
    const res = await GET(req, {
      params: Promise.resolve({ id: testProjectId.toString() }),
    });
    const body = await res.json();

    expect(body).toHaveProperty('activity');
    expect(Array.isArray(body.activity)).toBe(true);
    body.activity.forEach((entry: unknown) => {
      expect(entry).toMatchObject({
        date: expect.any(String),
        intensity: expect.any(Number),
      });
    });
  });

  it('dates in response are in ascending order (oldest first)', async () => {
    const { GET } = await import('./route');

    const days = 14;
    const req = new NextRequest(
      `http://localhost/api/projects/${testProjectId}/activity?days=${days}`,
      { headers: { Cookie: testCookie } },
    );
    const res = await GET(req, {
      params: Promise.resolve({ id: testProjectId.toString() }),
    });
    const body = await res.json();

    const dates: string[] = body.activity.map((e: { date: string; intensity: number }) => e.date);
    const sorted = [...dates].sort();
    expect(dates).toEqual(sorted);
  });

  it('returns 401 without auth token', async () => {
    const { GET } = await import('./route');

    const req = new NextRequest(
      `http://localhost/api/projects/${testProjectId}/activity?days=7`,
    );
    const res = await GET(req, {
      params: Promise.resolve({ id: testProjectId.toString() }),
    });

    expect(res.status).toBe(401);
  });
});
