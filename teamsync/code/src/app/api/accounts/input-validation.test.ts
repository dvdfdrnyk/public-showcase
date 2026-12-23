/**
 * Input checks on the account-side routes (security sweep): malformed ids,
 * non-object bodies and out-of-range values answer 400/404, never a 500, and
 * nothing is written.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { NextRequest } from 'next/server';
import { makeAuthCookie } from '@/test-utils/auth';
import { COUNT } from '@/lib/limits';

let mongod: MongoMemoryServer;
let memberId: string;
let memberCookie: string;
let hostCookie: string;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri();
  process.env.JWT_SECRET = 'input-validation-secret-at-least-32-characters';
  const { connectDB } = await import('@/lib/db');
  await connectDB();
  const Account = (await import('@/models/Account')).default;
  const { makeAuthCookie } = await import('@/test-utils/auth');
  const member = await Account.create({ name: 'Member', email: 'iv-member@example.com', status: 'active' });
  const host = await Account.create({ name: 'Host', email: 'iv-host@example.com', status: 'active', role: 'host' });
  memberId = String(member._id);
  memberCookie = await makeAuthCookie(memberId);
  hostCookie = await makeAuthCookie(String(host._id));
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
  delete process.env.MONGODB_URI;
  delete process.env.JWT_SECRET;
});

function req(url: string, method: string, cookie: string, body?: unknown) {
  return new NextRequest(url, {
    method,
    headers: { Cookie: cookie, 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
  });
}

describe('notification preferences', () => {
  async function patchPrefs(body: unknown) {
    const { PATCH } = await import('@/app/api/accounts/[id]/notifications/preferences/route');
    return PATCH(req(`http://localhost/api/accounts/${memberId}/notifications/preferences`, 'PATCH', memberCookie, body), {
      params: Promise.resolve({ id: memberId }),
    });
  }

  it('accepts the values the settings page sends', async () => {
    expect((await patchPrefs({ channels: ['email', 'slack', 'email'], digest_time: '07:30' })).status).toBe(200);
    const Account = (await import('@/models/Account')).default;
    const stored = await Account.findById(memberId).lean<{ notification_preferences: { channels: string[]; digest_time: string } }>();
    expect(stored?.notification_preferences.channels).toEqual(['email', 'slack']);
    expect(stored?.notification_preferences.digest_time).toBe('07:30');
  });

  it("keeps a stored 'in_app' channel working: the settings page sends the stored list back", async () => {
    expect((await patchPrefs({ channels: ['in_app', 'email'] })).status).toBe(200);
  });

  it('refuses unknown channels, a bad digest time, bad project ids and a non-object body', async () => {
    expect((await patchPrefs({ channels: ['email', 'pager'] })).status).toBe(400);
    expect((await patchPrefs({ channels: 'email' })).status).toBe(400);
    expect((await patchPrefs({ digest_time: '25:00' })).status).toBe(400);
    expect((await patchPrefs({ digest_time: '9am' })).status).toBe(400);
    expect((await patchPrefs({ unfollow_project: 'not-an-id' })).status).toBe(400);
    expect((await patchPrefs({ followed_project: { project_id: 'nope', notify_on: {} } })).status).toBe(400);
    expect((await patchPrefs('null')).status).toBe(400);
  });
});

describe('notification preferences: limits and the account_pending toggle', () => {
  async function patchPrefsAs(id: string, cookie: string, body: unknown) {
    const { PATCH } = await import('@/app/api/accounts/[id]/notifications/preferences/route');
    return PATCH(req(`http://localhost/api/accounts/${id}/notifications/preferences`, 'PATCH', cookie, body), {
      params: Promise.resolve({ id }),
    });
  }

  it('saves "New account request" (notify_on.account_pending), as Settings sends it', async () => {
    const Account = (await import('@/models/Account')).default;
    const res = await patchPrefsAs(memberId, memberCookie, { notify_on: { account_pending: false } });
    expect(res.status).toBe(200);
    expect((await res.json()).notification_preferences.notify_on.account_pending).toBe(false);
    const stored = await Account.findById(memberId).lean<{ notification_preferences: { notify_on: { account_pending: boolean } } }>();
    expect(stored?.notification_preferences.notify_on.account_pending).toBe(false);
    expect((await patchPrefsAs(memberId, memberCookie, { notify_on: { account_pending: true } })).status).toBe(200);
  });

  it('channels: three entries pass, a fourth is refused before the list is read', async () => {
    expect((await patchPrefsAs(memberId, memberCookie, { channels: ['email', 'slack', 'in_app'] })).status).toBe(200);
    const res = await patchPrefsAs(memberId, memberCookie, { channels: ['email', 'email', 'email', 'email'] });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'invalid_channels' });
  });

  it('followed projects: at most COUNT.followedProjects, capped in the update; a re-follow when full still saves', async () => {
    const Account = (await import('@/models/Account')).default;
    const Project = (await import('@/models/Project')).default;
    const follower = await Account.create({ name: 'Follower', email: 'iv-follower@example.com', status: 'active' });
    const followerId = String(follower._id);
    const cookie = await makeAuthCookie(followerId);
    const [last, extra] = await Promise.all(
      ['Last follow', 'One too many'].map(async (title) => String((await Project.create({ title, created_by: follower._id }))._id)),
    );
    // Fill to one under the cap directly (the ids need not be real projects for this).
    await Account.updateOne(
      { _id: follower._id },
      {
        $set: {
          followed_projects: Array.from({ length: COUNT.followedProjects - 1 }, () => ({
            project_id: new mongoose.Types.ObjectId(),
            notify_on: {},
          })),
        },
      },
    );
    const follow = (project_id: string, notify_on: Record<string, boolean> = {}) =>
      patchPrefsAs(followerId, cookie, { followed_project: { project_id, notify_on } });

    expect((await follow(last)).status).toBe(200);
    const full = await follow(extra);
    expect(full.status).toBe(400);
    expect(await full.json()).toEqual({ error: 'An account can have at most 200 followed projects.' });
    // Changing the toggles of a project already followed is not "full".
    expect((await follow(last, { thread_reply: false })).status).toBe(200);
    const stored = await Account.findById(followerId).lean<{ followed_projects: Array<{ project_id: unknown; notify_on: Record<string, boolean> }> }>();
    expect(stored?.followed_projects).toHaveLength(COUNT.followedProjects);
    expect(stored?.followed_projects.some((f) => String(f.project_id) === extra)).toBe(false);
    expect(stored?.followed_projects.find((f) => String(f.project_id) === last)?.notify_on.thread_reply).toBe(false);
  });
});

describe('notifications list: ?type', () => {
  async function list(query: string) {
    const { GET } = await import('@/app/api/accounts/[id]/notifications/route');
    return GET(req(`http://localhost/api/accounts/${memberId}/notifications${query}`, 'GET', memberCookie), {
      params: Promise.resolve({ id: memberId }),
    });
  }

  it("takes each of the Notification model's types, and no type at all", async () => {
    const Notification = (await import('@/models/Notification')).default;
    const types = (Notification.schema.path('type') as unknown as { enumValues: string[] }).enumValues;
    expect(types).toContain('thread_mention');
    for (const type of types) expect((await list(`?type=${type}`)).status, type).toBe(200);
    expect((await list('')).status).toBe(200);
  });

  it('refuses any other type with 400 instead of quietly matching nothing', async () => {
    for (const type of ['bogus', 'thread_mention ', `${'x'.repeat(65)}`]) {
      const res = await list(`?type=${encodeURIComponent(type)}`);
      expect(res.status, type).toBe(400);
      expect(await res.json()).toEqual({ error: 'invalid_type' });
    }
  });
});

describe('pins: an existing project, at most COUNT.pinnedProjects, throttled', () => {
  async function pin(method: 'POST' | 'DELETE', accountId: string, cookie: string, projectId: string) {
    const { POST, DELETE } = await import('@/app/api/accounts/[id]/pins/[projectId]/route');
    const handler = method === 'POST' ? POST : DELETE;
    return handler(req(`http://localhost/api/accounts/${accountId}/pins/${projectId}`, method, cookie), {
      params: Promise.resolve({ id: accountId, projectId }),
    });
  }

  async function pinner(email: string) {
    const Account = (await import('@/models/Account')).default;
    const account = await Account.create({ name: email.split('@')[0], email, status: 'active' });
    return { id: String(account._id), cookie: await makeAuthCookie(String(account._id)), _id: account._id };
  }

  it('answers 404 for a project that does not exist, and stores nothing', async () => {
    const Account = (await import('@/models/Account')).default;
    const me = await pinner('iv-pin-404@example.com');
    const res = await pin('POST', me.id, me.cookie, new mongoose.Types.ObjectId().toString());
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'project_not_found' });
    expect((await Account.findById(me.id).lean<{ pinned_projects: unknown[] }>())?.pinned_projects).toHaveLength(0);
  });

  it('pins up to the cap; one more is 400 with the shared sentence; a re-pin of a pinned project stays a success', async () => {
    const Account = (await import('@/models/Account')).default;
    const Project = (await import('@/models/Project')).default;
    const me = await pinner('iv-pin-cap@example.com');
    const [last, extra] = await Promise.all(
      ['Last pin', 'Extra pin'].map(async (title) => String((await Project.create({ title, created_by: me._id }))._id)),
    );
    await Account.updateOne(
      { _id: me._id },
      { $set: { pinned_projects: Array.from({ length: COUNT.pinnedProjects - 1 }, () => new mongoose.Types.ObjectId()) } },
    );

    expect((await pin('POST', me.id, me.cookie, last)).status).toBe(200);
    const full = await pin('POST', me.id, me.cookie, extra);
    expect(full.status).toBe(400);
    expect(await full.json()).toEqual({ error: 'An account can have at most 50 pinned projects.' });
    expect((await pin('POST', me.id, me.cookie, last)).status).toBe(200);

    const stored = await Account.findById(me.id).lean<{ pinned_projects: unknown[] }>();
    expect(stored?.pinned_projects).toHaveLength(COUNT.pinnedProjects);
    expect(stored?.pinned_projects.map(String)).not.toContain(extra);

    // Unpinning makes room again.
    expect((await pin('DELETE', me.id, me.cookie, last)).status).toBe(200);
    expect((await pin('POST', me.id, me.cookie, extra)).status).toBe(200);
  });

  it("is throttled per account ('pinToggle')", async () => {
    const Project = (await import('@/models/Project')).default;
    const { RATE_LIMITS } = await import('@/lib/quota');
    const me = await pinner('iv-pin-throttle@example.com');
    const projectId = String((await Project.create({ title: 'Throttled', created_by: me._id }))._id);
    for (let i = 0; i < RATE_LIMITS.pinToggle.limit; i++) {
      expect((await pin(i % 2 ? 'DELETE' : 'POST', me.id, me.cookie, projectId)).status).toBe(200);
    }
    const limited = await pin('POST', me.id, me.cookie, projectId);
    expect(limited.status).toBe(429);
  });
});

describe('unsuppress: a field stored before its limit does not stop the save', () => {
  it('lifts the suppression on an account whose stored name is 90 characters', async () => {
    const Account = (await import('@/models/Account')).default;
    const legacy = 'S'.repeat(90);
    const { insertedId } = await Account.collection.insertOne({
      name: legacy,
      email: 'iv-suppressed@example.com',
      status: 'active',
      email_suppressed: true,
    });
    const { POST } = await import('@/app/api/admin/email-events/[id]/unsuppress/route');
    const id = String(insertedId);
    const res = await POST(req(`http://localhost/api/admin/email-events/${id}/unsuppress`, 'POST', hostCookie), {
      params: Promise.resolve({ id }),
    });
    expect(res.status).toBe(200);
    const stored = await Account.findById(id).lean<{ name: string; email_suppressed: boolean }>();
    expect(stored).toMatchObject({ name: legacy, email_suppressed: false });
  });
});

describe('ids in account-side routes', () => {
  it('pins: a malformed project id is 400, not a 500', async () => {
    const { POST, DELETE } = await import('@/app/api/accounts/[id]/pins/[projectId]/route');
    const ctx = { params: Promise.resolve({ id: memberId, projectId: 'bad' }) };
    expect((await POST(req(`http://localhost/api/accounts/${memberId}/pins/bad`, 'POST', memberCookie), ctx)).status).toBe(400);
    expect((await DELETE(req(`http://localhost/api/accounts/${memberId}/pins/bad`, 'DELETE', memberCookie), ctx)).status).toBe(400);
  });

  it('dismiss: a malformed notification id is 404', async () => {
    const { PATCH } = await import('@/app/api/notifications/[notificationId]/dismiss/route');
    const res = await PATCH(req('http://localhost/api/notifications/bad/dismiss', 'PATCH', memberCookie), {
      params: Promise.resolve({ notificationId: 'bad' }),
    });
    expect(res.status).toBe(404);
  });

  it('account PATCH: a malformed id is 404, a non-object body 400, an over-long avatar_url 400', async () => {
    const { PATCH } = await import('@/app/api/accounts/[id]/route');
    const patch = (id: string, body: unknown) =>
      PATCH(req(`http://localhost/api/accounts/${id}`, 'PATCH', hostCookie, body), { params: Promise.resolve({ id }) });
    expect((await patch('bad', { name: 'x' })).status).toBe(404);
    expect((await patch(memberId, 'null')).status).toBe(400);
    expect((await patch(memberId, { avatar_url: `https://example.com/${'a'.repeat(2100)}` })).status).toBe(400);
  });

  it('account DELETE and host status change: a malformed id is 404', async () => {
    const { DELETE } = await import('@/app/api/accounts/[id]/route');
    expect(
      (await DELETE(req('http://localhost/api/accounts/bad', 'DELETE', hostCookie), { params: Promise.resolve({ id: 'bad' }) }))
        .status,
    ).toBe(404);
    const { PATCH } = await import('@/app/api/auth/accounts/[id]/status/route');
    const res = await PATCH(req('http://localhost/api/auth/accounts/bad/status', 'PATCH', hostCookie, { status: 'active' }), {
      params: Promise.resolve({ id: 'bad' }),
    });
    expect(res.status).toBe(404);
  });
});
