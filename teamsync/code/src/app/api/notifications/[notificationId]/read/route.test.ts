import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { NextRequest } from 'next/server';

/**
 * PATCH /api/notifications/:notificationId/read answers 404 for any
 * notification that is not the caller's, as dismiss does, and changes nothing.
 * Also: the per-person reads (/api/auth/me, the notification list and count,
 * /api/digest) are sent `Cache-Control: no-store`, refusals included.
 */

let mongod: MongoMemoryServer;
let ownerId: string;
let otherId: string;
let ownerCookie: string;
let otherCookie: string;
let projectId: mongoose.Types.ObjectId;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri();
  process.env.JWT_SECRET = 'notification-read-secret-at-least-32-chars';
  const { connectDB } = await import('@/lib/db');
  await connectDB();
  const Account = (await import('@/models/Account')).default;
  const Project = (await import('@/models/Project')).default;
  const { makeAuthCookie } = await import('@/test-utils/auth');
  const owner = await Account.create({ name: 'Owner', email: 'nr-owner@example.com', status: 'active' });
  const other = await Account.create({ name: 'Other', email: 'nr-other@example.com', status: 'active' });
  ownerId = String(owner._id);
  otherId = String(other._id);
  ownerCookie = await makeAuthCookie(ownerId);
  otherCookie = await makeAuthCookie(otherId);
  projectId = (await Project.create({ title: 'Read test', created_by: owner._id }))._id;
}, 120_000);

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
  delete process.env.MONGODB_URI;
  delete process.env.JWT_SECRET;
});

async function markRead(notificationId: string, cookie: string) {
  const { PATCH } = await import('./route');
  return PATCH(
    new NextRequest(`http://localhost/api/notifications/${notificationId}/read`, {
      method: 'PATCH',
      headers: { cookie },
    }),
    { params: Promise.resolve({ notificationId }) },
  );
}

async function unreadOwnerNotification() {
  const Account = (await import('@/models/Account')).default;
  const Notification = (await import('@/models/Notification')).default;
  const n = await Notification.create({ recipient_id: ownerId, type: 'thread_reply', title: 'For the owner', project_id: projectId });
  await Account.updateOne({ _id: ownerId }, { $inc: { unread_count: 1 } });
  return String(n._id);
}

const unreadCount = async (id: string) =>
  (await (await import('@/models/Account')).default.findById(id).lean<{ unread_count: number }>())!.unread_count;

describe('PATCH /api/notifications/:notificationId/read', () => {
  it('marks the caller’s own notification read and lowers their count', async () => {
    const id = await unreadOwnerNotification();
    const before = await unreadCount(ownerId);
    const res = await markRead(id, ownerCookie);
    expect(res.status).toBe(200);
    const Notification = (await import('@/models/Notification')).default;
    expect((await Notification.findById(id).lean<{ read: boolean }>())!.read).toBe(true);
    expect(await unreadCount(ownerId)).toBe(before - 1);
    // Again: still theirs, already read, nothing changes.
    expect((await markRead(id, ownerCookie)).status).toBe(200);
    expect(await unreadCount(ownerId)).toBe(before - 1);
  });

  it('answers 404 for someone else’s notification and leaves it unread', async () => {
    const id = await unreadOwnerNotification();
    const ownerBefore = await unreadCount(ownerId);
    const otherBefore = await unreadCount(otherId);
    const res = await markRead(id, otherCookie);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'Notification not found' });
    const Notification = (await import('@/models/Notification')).default;
    expect((await Notification.findById(id).lean<{ read: boolean }>())!.read).toBe(false);
    expect(await unreadCount(ownerId)).toBe(ownerBefore);
    expect(await unreadCount(otherId)).toBe(otherBefore);
  });

  it('answers 404 for a notification that does not exist or a malformed id', async () => {
    expect((await markRead(String(new mongoose.Types.ObjectId()), ownerCookie)).status).toBe(404);
    expect((await markRead('not-an-id', ownerCookie)).status).toBe(404);
  });

  it('answers 401 without a session', async () => {
    const id = await unreadOwnerNotification();
    expect((await markRead(id, '')).status).toBe(401);
  });
});

describe('per-person reads are never stored', () => {
  async function get(path: string, params: Record<string, string>, cookie: string, load: () => Promise<{ GET: unknown }>) {
    const { GET } = (await load()) as {
      GET: (req: NextRequest, ctx: { params: Promise<Record<string, string>> }) => Promise<Response>;
    };
    return GET(new NextRequest(`http://localhost${path}`, { headers: { cookie } }), { params: Promise.resolve(params) });
  }

  const routes = (): Array<{ path: string; params: Record<string, string>; load: () => Promise<{ GET: unknown }> }> => [
    { path: '/api/auth/me', params: {}, load: () => import('@/app/api/auth/me/route') },
    {
      path: `/api/accounts/${ownerId}/notifications`,
      params: { id: ownerId },
      load: () => import('@/app/api/accounts/[id]/notifications/route'),
    },
    {
      path: `/api/accounts/${ownerId}/notifications/count`,
      params: { id: ownerId },
      load: () => import('@/app/api/accounts/[id]/notifications/count/route'),
    },
    { path: '/api/digest', params: {}, load: () => import('@/app/api/digest/route') },
  ];

  it('sends Cache-Control: no-store on the answer, a refusal and a 403', async () => {
    for (const r of routes()) {
      const ok = await get(r.path, r.params, ownerCookie, r.load);
      expect([r.path, ok.status, ok.headers.get('cache-control')]).toEqual([r.path, 200, 'no-store']);
      const refused = await get(r.path, r.params, '', r.load);
      expect([r.path, refused.status, refused.headers.get('cache-control')]).toEqual([r.path, 401, 'no-store']);
    }
    const forbidden = await get(`/api/accounts/${ownerId}/notifications/count`, { id: ownerId }, otherCookie, () =>
      import('@/app/api/accounts/[id]/notifications/count/route'),
    );
    expect([forbidden.status, forbidden.headers.get('cache-control')]).toEqual([403, 'no-store']);
  });
});
