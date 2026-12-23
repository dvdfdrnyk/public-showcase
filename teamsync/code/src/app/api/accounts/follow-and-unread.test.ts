/**
 * D1: following a project saves, and the unread badge count stays right.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { NextRequest } from 'next/server';

let mongod: MongoMemoryServer;
let memberId: string;
let cookie: string;
let projectId: string;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri();
  process.env.JWT_SECRET = 'follow-unread-secret-at-least-32-characters';
  const { connectDB } = await import('@/lib/db');
  await connectDB();
  const Account = (await import('@/models/Account')).default;
  const Project = (await import('@/models/Project')).default;
  const { makeAuthCookie } = await import('@/test-utils/auth');
  const member = await Account.create({ name: 'Follower', email: 'fu-member@example.com', status: 'active' });
  memberId = String(member._id);
  cookie = await makeAuthCookie(memberId);
  projectId = String((await Project.create({ title: 'Followable', created_by: member._id }))._id);
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
  delete process.env.MONGODB_URI;
  delete process.env.JWT_SECRET;
});

async function patchPrefs(body: unknown) {
  const { PATCH } = await import('@/app/api/accounts/[id]/notifications/preferences/route');
  return PATCH(
    new NextRequest(`http://localhost/api/accounts/${memberId}/notifications/preferences`, {
      method: 'PATCH',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id: memberId }) },
  );
}

async function follows() {
  const Account = (await import('@/models/Account')).default;
  const account = await Account.findById(memberId).lean<{ followed_projects: Array<{ project_id: unknown; notify_on: Record<string, boolean> }> }>();
  return account!.followed_projects;
}

describe('following a project', () => {
  it('a new follow is saved, with the chosen notification settings', async () => {
    const res = await patchPrefs({ followed_project: { project_id: projectId, notify_on: { thread_reply: false, digest: true } } });
    expect(res.status).toBe(200);
    const saved = await follows();
    expect(saved).toHaveLength(1);
    expect(String(saved[0].project_id)).toBe(projectId);
    expect(saved[0].notify_on.thread_reply).toBe(false);
    expect(saved[0].notify_on.digest).toBe(true);
  });

  it('following again updates the same entry instead of adding a second one', async () => {
    expect((await patchPrefs({ followed_project: { project_id: projectId, notify_on: { thread_reply: true } } })).status).toBe(200);
    const saved = await follows();
    expect(saved).toHaveLength(1);
    expect(saved[0].notify_on.thread_reply).toBe(true);
  });

  it('a follow with no settings still saves, and a missing project is 404', async () => {
    const Project = (await import('@/models/Project')).default;
    const other = String((await Project.create({ title: 'Second', created_by: memberId }))._id);
    expect((await patchPrefs({ followed_project: { project_id: other } })).status).toBe(200);
    expect((await follows()).map((f) => String(f.project_id))).toContain(other);
    expect((await patchPrefs({ followed_project: { project_id: new mongoose.Types.ObjectId().toString() } })).status).toBe(404);
  });
});

describe('the unread count', () => {
  it('"mark all read" sets it to 0 even when it had drifted, and single reads never go below 0', async () => {
    const Account = (await import('@/models/Account')).default;
    const Notification = (await import('@/models/Notification')).default;
    const { markAllAsRead, markAsRead } = await import('@/lib/notifications');

    // A drifted count (higher than the real number of unread notifications).
    await Notification.create({ recipient_id: memberId, type: 'thread_reply', title: 'One', project_id: projectId });
    await Account.updateOne({ _id: memberId }, { $set: { unread_count: 7 } });
    await markAllAsRead(memberId);
    expect((await Account.findById(memberId).lean<{ unread_count: number }>())!.unread_count).toBe(0);

    // A stray unread notification while the count is already 0.
    const stray = await Notification.create({ recipient_id: memberId, type: 'thread_reply', title: 'Two', project_id: projectId });
    await markAsRead(stray._id, memberId);
    expect((await Account.findById(memberId).lean<{ unread_count: number }>())!.unread_count).toBe(0);
  });
});
