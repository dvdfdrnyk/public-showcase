import mongoose from 'mongoose';
import { connectDB } from '@/lib/db';
import Notification, { NotificationDocument } from '@/models/Notification';
import Account from '@/models/Account';
import { TEXT } from '@/lib/limits';

type NotificationType = NotificationDocument['type'];

/**
 * `text` cut to at most `max` characters, never splitting a surrogate pair.
 * A notification's title is built from a member's name and a project title,
 * and its excerpt from a message, so both are cut to the Notification model's
 * limits (TEXT.notificationTitle, TEXT.notificationBody) before they are stored.
 */
function cut(text: string, max: number): string {
  return text.length <= max ? text : text.slice(0, max).replace(/[\uD800-\uDBFF]$/, '');
}

interface CreateNotificationInput {
  recipientId: mongoose.Types.ObjectId;
  type: NotificationType;
  projectId?: mongoose.Types.ObjectId | null;
  threadId?: mongoose.Types.ObjectId | null;
  replyId?: mongoose.Types.ObjectId | null;
  actorId?: mongoose.Types.ObjectId | null;
  title: string;
  body?: string | null;
  actionUrl?: string | null;
}

function getNotifyOnKey(type: NotificationType): string {
  const map: Record<NotificationType, string> = {
    thread_reply: 'thread_reply',
    thread_mention: 'thread_mention',
    auto_thread_created: 'auto_thread_created',
    manual_thread_created: 'manual_thread_created',
    project_added: 'project_added',
    project_removed: 'project_removed',
    digest_ready: 'digest',
    account_pending: 'account_pending',
  };
  return map[type];
}

export async function createNotification(
  input: CreateNotificationInput,
): Promise<NotificationDocument | null> {
  const { recipientId, type, projectId, threadId, replyId, actorId, title, body, actionUrl } =
    input;

  await connectDB();

  // Guard 1: Don't notify a user about their own actions
  if (actorId && actorId.equals(recipientId)) return null;

  // Guard 2: Check recipient's global in_app_enabled preference
  const account = await Account.findById(recipientId).lean();
  if (!account) return null;
  if (!account.notification_preferences.in_app_enabled) return null;

  // Guard 3: If project-scoped, check followed_projects membership and per-project toggle.
  // Exception: a direct @mention is a targeted notification — deliver it even when the
  // recipient does not follow the project (the whole point of @mention is to pull in
  // someone who isn't already watching). We still honor an explicit per-project mute and
  // the global in_app_enabled guard above.
  if (projectId) {
    const notifyOnKey = getNotifyOnKey(type);
    const isDirectMention = type === 'thread_mention';
    const followEntry = (account.followed_projects ?? []).find(
      (f: { project_id: mongoose.Types.ObjectId; notify_on: Record<string, boolean> }) =>
        f.project_id.equals(projectId),
    );
    if (!followEntry) {
      if (!isDirectMention) return null; // non-followers get no project-scoped notifs except direct mentions
    } else if ((followEntry.notify_on as Record<string, boolean>)[notifyOnKey] === false) {
      return null; // recipient explicitly muted this event type for this project
    }
  }

  // Insert notification
  const notification = await Notification.create({
    recipient_id: recipientId,
    type,
    read: false,
    dismissed: false,
    project_id: projectId ?? null,
    thread_id: threadId ?? null,
    reply_id: replyId ?? null,
    actor_id: actorId ?? null,
    title: cut(title, TEXT.notificationTitle),
    body: body ? cut(body, TEXT.notificationBody) : '',
    action_url: actionUrl ?? null,
  });

  // Increment unread count
  await Account.updateOne({ _id: recipientId }, { $inc: { unread_count: 1 } });

  return notification;
}

/**
 * Batched fan-out of notifications. Replaces the "loop createNotification() per
 * recipient" pattern (which cost 3 sequential Atlas round-trips — findById +
 * create + $inc — PER recipient, i.e. 3N for N recipients) with a fixed ~3
 * round-trips regardless of N:
 *   1. one Account.find({ _id: { $in } }) to load every recipient's prefs,
 *   2. one Notification.insertMany() for all surviving docs,
 *   3. one Account.bulkWrite() to bump unread counts.
 *
 * Applies the SAME three guards as createNotification, per input, in-memory:
 * self-notify skip, global in_app_enabled, and (for project-scoped types) the
 * followed-project membership + per-project notify_on toggle. Inputs that fail a
 * guard are silently dropped (matching createNotification returning null).
 *
 * Multiple inputs for the same recipient each produce their own notification and
 * each count toward that recipient's unread increment (e.g. a user who is both a
 * reply recipient and @mentioned gets two notifications, unread += 2).
 */
export async function createNotificationsBulk(
  inputs: CreateNotificationInput[],
): Promise<{ created: number; errors: number }> {
  if (inputs.length === 0) return { created: 0, errors: 0 };

  await connectDB();

  // Guard 1 (self-notify) up front — cheap, no DB needed.
  const candidates = inputs.filter(
    (i) => !(i.actorId && i.actorId.equals(i.recipientId)),
  );
  if (candidates.length === 0) return { created: 0, errors: 0 };

  // One query for every recipient's preference data (replaces N findById calls).
  const recipientIds = [
    ...new Map(candidates.map((i) => [i.recipientId.toString(), i.recipientId])).values(),
  ];
  const accounts = await Account.find(
    { _id: { $in: recipientIds } },
    { notification_preferences: 1, followed_projects: 1 },
  ).lean();
  const accountById = new Map(accounts.map((a) => [a._id.toString(), a]));

  const docs: Record<string, unknown>[] = [];
  for (const input of candidates) {
    const account = accountById.get(input.recipientId.toString());
    if (!account) continue;

    // Guard 2: global in_app_enabled preference.
    if (!account.notification_preferences?.in_app_enabled) continue;

    // Guard 3: project-scoped follow membership + per-project toggle.
    // Exception: thread_mention is direct/targeted — deliver even to non-followers so an
    // @mention can pull in someone who isn't watching the project yet. An explicit
    // per-project mute (and the global in_app_enabled guard above) is still honored.
    if (input.projectId) {
      const notifyOnKey = getNotifyOnKey(input.type);
      const isDirectMention = input.type === 'thread_mention';
      const followEntry = (account.followed_projects ?? []).find(
        (f: { project_id: mongoose.Types.ObjectId; notify_on: Record<string, boolean> }) =>
          f.project_id.equals(input.projectId!),
      );
      if (!followEntry) {
        if (!isDirectMention) continue;
      } else if ((followEntry.notify_on as Record<string, boolean>)[notifyOnKey] === false) {
        continue;
      }
    }

    docs.push({
      recipient_id: input.recipientId,
      type: input.type,
      read: false,
      dismissed: false,
      project_id: input.projectId ?? null,
      thread_id: input.threadId ?? null,
      reply_id: input.replyId ?? null,
      actor_id: input.actorId ?? null,
      title: cut(input.title, TEXT.notificationTitle),
      body: input.body ? cut(input.body, TEXT.notificationBody) : '',
      action_url: input.actionUrl ?? null,
    });
  }

  if (docs.length === 0) return { created: 0, errors: 0 };

  // One insert for all surviving notifications. ordered:false so one bad doc
  // doesn't abort the rest.
  try {
    await Notification.insertMany(docs, { ordered: false });
  } catch (e) {
    // Partial-failure path is rare at team scale; log and skip the unread bump
    // (better to under-count the badge than to inflate it for un-inserted docs).
    console.error('createNotificationsBulk: insertMany failed:', e);
    return { created: 0, errors: docs.length };
  }

  // One bulkWrite to bump each recipient's unread_count by how many they got.
  const incByRecipient = new Map<string, number>();
  for (const d of docs) {
    const key = (d.recipient_id as mongoose.Types.ObjectId).toString();
    incByRecipient.set(key, (incByRecipient.get(key) ?? 0) + 1);
  }
  const bulkOps = [...incByRecipient.entries()].map(([id, n]) => ({
    updateOne: {
      filter: { _id: new mongoose.Types.ObjectId(id) },
      update: { $inc: { unread_count: n } },
    },
  }));
  if (bulkOps.length > 0) {
    await Account.bulkWrite(bulkOps);
  }

  return { created: docs.length, errors: 0 };
}

/**
 * Marks one of `recipientId`'s notifications read. Returns false when there is
 * no such notification of theirs (another person's, a deleted one, or a
 * malformed id), so the route can answer 404 without saying which; true when it
 * is theirs, read now or already.
 */
export async function markAsRead(
  notificationId: mongoose.Types.ObjectId | string,
  recipientId: mongoose.Types.ObjectId | string,
): Promise<boolean> {
  if (!mongoose.isValidObjectId(notificationId)) return false;
  await connectDB();

  const result = await Notification.updateOne(
    { _id: notificationId, recipient_id: recipientId, read: false },
    { $set: { read: true } },
  );

  if (result.modifiedCount > 0) {
    // Never below zero, even if the stored count had drifted.
    await Account.updateOne({ _id: recipientId, unread_count: { $gt: 0 } }, { $inc: { unread_count: -1 } });
    return true;
  }
  return Boolean(await Notification.exists({ _id: notificationId, recipient_id: recipientId }));
}

export async function markAllAsRead(
  recipientId: mongoose.Types.ObjectId | string,
): Promise<void> {
  await connectDB();

  await Notification.updateMany(
    { recipient_id: recipientId, read: false },
    { $set: { read: true } },
  );

  // Everything is read now, so the count is zero: set it, don't subtract (a
  // drifted count used to stay wrong, or go negative).
  await Account.updateOne({ _id: recipientId }, { $set: { unread_count: 0 } });
}

/**
 * Sends auto_thread_created notifications to all accounts that follow the given project
 * and have auto_thread_created enabled in their per-project notify_on config.
 *
 * Called by Phase 6 CRON after a new auto-thread is created. Not called from thread
 * creation routes — those only produce manual_thread_created notifications.
 *
 * Phase 6 usage:
 *   import { triggerAutoThreadCreatedNotifications } from '@/lib/notifications';
 *   await triggerAutoThreadCreatedNotifications(projectId, cronActorId, threadId, title, synopsis);
 */
export async function triggerAutoThreadCreatedNotifications(
  projectId: mongoose.Types.ObjectId,
  creatorId: mongoose.Types.ObjectId,
  threadId: mongoose.Types.ObjectId,
  projectTitle: string,
  threadSynopsis: string,
): Promise<void> {
  await connectDB();

  // Find all accounts that follow this project
  const followers = await Account.find(
    { 'followed_projects.project_id': projectId },
    { _id: 1 },
  ).lean();

  const actionUrl = `/projects/${projectId}/threads/${threadId}`;

  // Batched fan-out — one insertMany + one bulkWrite instead of 3 round-trips
  // per follower (this runs once per active project on the nightly cron, so the
  // old per-follower serialization compounded across the whole run).
  await createNotificationsBulk(
    followers.map((follower) => ({
      recipientId: follower._id as mongoose.Types.ObjectId,
      type: 'auto_thread_created' as const,
      projectId,
      threadId,
      actorId: creatorId,
      title: `New activity detected in ${projectTitle}`,
      body: threadSynopsis,
      actionUrl,
    })),
  );
}
