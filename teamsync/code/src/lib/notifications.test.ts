import { describe, test, it, expect, beforeAll, afterAll } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

let mongod: MongoMemoryServer;
let seq = 0;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri();

  const { connectDB } = await import('@/lib/db');
  await connectDB();

  await import('@/models/Account');
  await import('@/models/Notification');
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
  delete process.env.MONGODB_URI;
});

async function makeAccount(followed?: {
  projectId: mongoose.Types.ObjectId;
  notify_on?: Record<string, boolean>;
}) {
  const Account = (await import('@/models/Account')).default;
  // Real OAuth accounts always carry a github_id; give each test account a unique one so
  // they don't collide on the sparse-unique index (schema default is an explicit null, which
  // a sparse index still treats as present).
  const doc: Record<string, unknown> = {
    name: `User${seq}`,
    email: `notif-test-${seq}@example.test`,
    status: 'active',
    github_id: 900000000 + seq++,
  };
  if (followed) {
    doc.followed_projects = [
      {
        project_id: followed.projectId,
        notify_on: {
          thread_reply: true,
          thread_mention: true,
          auto_thread_created: true,
          manual_thread_created: true,
          project_added: true,
          project_removed: true,
          digest: true,
          ...(followed.notify_on ?? {}),
        },
      },
    ];
  }
  return Account.create(doc);
}

// Regression: a direct @mention must reach the recipient even when they don't follow the
// project — the whole point of @mention is to pull in someone who isn't watching yet.
// Previously createNotificationsBulk's project-follow guard silently dropped these.
describe('createNotificationsBulk — mention delivery (regression)', () => {
  it('delivers a thread_mention to a recipient who does NOT follow the project', async () => {
    const { createNotificationsBulk } = await import('@/lib/notifications');
    const Notification = (await import('@/models/Notification')).default;
    const projectId = new mongoose.Types.ObjectId();
    const recipient = await makeAccount(); // no followed_projects

    const res = await createNotificationsBulk([
      {
        recipientId: recipient._id as mongoose.Types.ObjectId,
        type: 'thread_mention',
        projectId,
        actorId: new mongoose.Types.ObjectId(),
        title: 'someone mentioned you',
      },
    ]);

    expect(res.created).toBe(1);
    const got = await Notification.countDocuments({
      recipient_id: recipient._id,
      type: 'thread_mention',
    });
    expect(got).toBe(1);
  });

  it('still does NOT deliver a thread_reply to a non-following recipient', async () => {
    const { createNotificationsBulk } = await import('@/lib/notifications');
    const Notification = (await import('@/models/Notification')).default;
    const projectId = new mongoose.Types.ObjectId();
    const recipient = await makeAccount(); // no followed_projects

    const res = await createNotificationsBulk([
      {
        recipientId: recipient._id as mongoose.Types.ObjectId,
        type: 'thread_reply',
        projectId,
        actorId: new mongoose.Types.ObjectId(),
        title: 'someone replied',
      },
    ]);

    expect(res.created).toBe(0);
    const got = await Notification.countDocuments({
      recipient_id: recipient._id,
      type: 'thread_reply',
    });
    expect(got).toBe(0);
  });

  it('honors an explicit per-project mute of thread_mention (follower who muted mentions)', async () => {
    const { createNotificationsBulk } = await import('@/lib/notifications');
    const Notification = (await import('@/models/Notification')).default;
    const projectId = new mongoose.Types.ObjectId();
    const recipient = await makeAccount({ projectId, notify_on: { thread_mention: false } });

    const res = await createNotificationsBulk([
      {
        recipientId: recipient._id as mongoose.Types.ObjectId,
        type: 'thread_mention',
        projectId,
        actorId: new mongoose.Types.ObjectId(),
        title: 'someone mentioned you',
      },
    ]);

    expect(res.created).toBe(0);
    const got = await Notification.countDocuments({
      recipient_id: recipient._id,
      type: 'thread_mention',
    });
    expect(got).toBe(0);
  });
});

describe('notification title and excerpt limits (TEXT.notificationTitle, TEXT.notificationBody)', () => {
  it('createNotification keeps text at the limits and cuts anything longer, never splitting an emoji', async () => {
    const { createNotification } = await import('@/lib/notifications');
    const { TEXT } = await import('@/lib/limits');
    const atLimit = await makeAccount();
    const exact = await createNotification({
      recipientId: atLimit._id as mongoose.Types.ObjectId,
      type: 'account_pending',
      title: 't'.repeat(TEXT.notificationTitle),
      body: 'b'.repeat(TEXT.notificationBody),
    });
    expect(exact?.title).toHaveLength(TEXT.notificationTitle);
    expect(exact?.body).toHaveLength(TEXT.notificationBody);

    const over = await makeAccount();
    const cut = await createNotification({
      recipientId: over._id as mongoose.Types.ObjectId,
      type: 'account_pending',
      // A title built from a long name and a long project title, with an emoji across the limit.
      title: `${'t'.repeat(TEXT.notificationTitle - 1)}\u{1F600}more`,
      body: `${'b'.repeat(TEXT.notificationBody - 1)}\u{1F600}more`,
    });
    expect(cut?.title).toBe('t'.repeat(TEXT.notificationTitle - 1));
    expect(cut?.body).toBe('b'.repeat(TEXT.notificationBody - 1));
  });

  it('createNotificationsBulk cuts the same way', async () => {
    const { createNotificationsBulk } = await import('@/lib/notifications');
    const { TEXT } = await import('@/lib/limits');
    const Notification = (await import('@/models/Notification')).default;
    const recipient = await makeAccount();
    const res = await createNotificationsBulk([
      {
        recipientId: recipient._id as mongoose.Types.ObjectId,
        type: 'account_pending',
        title: 'T'.repeat(TEXT.notificationTitle + 50),
        body: 'B'.repeat(TEXT.notificationBody + 50),
      },
    ]);
    expect(res).toEqual({ created: 1, errors: 0 });
    const stored = await Notification.findOne({ recipient_id: recipient._id }).lean<{ title: string; body: string }>();
    expect(stored?.title).toBe('T'.repeat(TEXT.notificationTitle));
    expect(stored?.body).toBe('B'.repeat(TEXT.notificationBody));
  });
});

describe('createNotification', () => {
  test.todo('inserts notification document with correct fields');
  test.todo('increments recipient unread_count by 1');
  test.todo('returns null when actor is the recipient (no self-notification)');
  test.todo('returns null when in_app_enabled is false');
  test.todo('returns null when notify_on key is false for the event type in followed_projects');
  test.todo('returns null when recipient is not following the project (except direct mentions)');
  test.todo('delivers a thread_mention even when the recipient is not following the project');
  test.todo('truncates body to 140 characters');
});

describe('markAsRead', () => {
  test.todo('sets read: true on the notification');
  test.todo('decrements recipient unread_count by 1');
  test.todo('does not decrement if notification was already read');
});

describe('markAllAsRead', () => {
  test.todo('sets read: true on all unread notifications for recipient');
  test.todo('resets unread_count to 0 on the account');
});
