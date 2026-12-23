import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import Account from '@/models/Account';
import Notification from '@/models/Notification';
import Project from '@/models/Project';
import mongoose from 'mongoose';
import { COUNT, RANGE, tooManyMessage } from '@/lib/limits';

// 'in_app' is a documented channel (.claude/TEAM-SYNC.md) that accounts may
// have stored; the settings page sends the stored list back with each toggle,
// so refusing it would make every Email/Slack toggle fail for such an account.
const CHANNELS = ['email', 'slack', 'in_app'];
const DIGEST_TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

// The account-wide toggles Settings → Notifications sends, each one a field
// of `notification_preferences.notify_on` on the Account model.
const NOTIFY_ON_KEYS = [
  'thread_reply', 'thread_mention', 'auto_thread_created',
  'project_added', 'project_removed', 'digest', 'account_pending',
];

// A follow is one entry on the account: the list is capped in the update's own
// filter (`followed_projects.<cap-1>` must not exist yet).
const FOLLOW_FULL_PATH = `followed_projects.${COUNT.followedProjects - 1}`;

export const PATCH = withAuth(async (req, context, user) => {
  const { id } = await context.params;

  if (user._id.toString() !== id) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ error: 'invalid_body' }, { status: 400 });
  }
  // Project ids must be ObjectIds (a bad one used to throw a 500).
  for (const projectId of [body.followed_project?.project_id, body.unfollow_project]) {
    if (projectId !== undefined && (typeof projectId !== 'string' || !mongoose.isObjectIdOrHexString(projectId))) {
      return NextResponse.json({ error: 'invalid_project_id' }, { status: 400 });
    }
  }
  // Channels: at most one of each, checked before the list is walked.
  if (
    body.channels !== undefined &&
    (!Array.isArray(body.channels) ||
      body.channels.length > CHANNELS.length ||
      !body.channels.every((c: unknown) => CHANNELS.includes(c as string)))
  ) {
    return NextResponse.json({ error: 'invalid_channels' }, { status: 400 });
  }
  await connectDB();

  const userId = user._id;

  // Build partial $set using dot-notation so only provided keys are updated.
  const $set: Record<string, unknown> = {};
  const arrayFilters: Record<string, unknown>[] = [];
  let followSaved = false;

  // Global notify_on toggles
  if (body.notify_on && typeof body.notify_on === 'object') {
    for (const key of NOTIFY_ON_KEYS) {
      if (typeof body.notify_on[key] === 'boolean') {
        $set[`notification_preferences.notify_on.${key}`] = body.notify_on[key];
      }
    }
  }

  // Per-project followed_projects notify_on update
  // body.followed_project = { project_id: string, notify_on: { ... } }
  if (body.followed_project && typeof body.followed_project.project_id === 'string') {
    const projectId = new mongoose.Types.ObjectId(body.followed_project.project_id);
    const validFollowKeys = [
      'thread_reply', 'thread_mention', 'auto_thread_created', 'manual_thread_created',
      'project_added', 'project_removed', 'digest',
    ];
    const followNotifyOn = body.followed_project.notify_on ?? {};
    const notifyOn: Record<string, boolean> = {};
    for (const key of validFollowKeys) {
      if (typeof followNotifyOn[key] === 'boolean') {
        notifyOn[key] = followNotifyOn[key];
        $set[`followed_projects.$[entry].notify_on.${key}`] = followNotifyOn[key];
      }
    }
    // A NEW follow: the entry doesn't exist yet, and the $[entry] update below
    // only changes existing entries, so following a project used to save
    // nothing while the modal reported success. Add the entry first (once).
    if (!(await Project.exists({ _id: projectId }))) {
      return NextResponse.json({ error: 'project_not_found' }, { status: 404 });
    }
    const pushed = await Account.updateOne(
      { _id: userId, 'followed_projects.project_id': { $ne: projectId }, [FOLLOW_FULL_PATH]: { $exists: false } },
      { $push: { followed_projects: { project_id: projectId, notify_on: notifyOn } } },
    );
    // Nothing pushed: either the project is followed already (its toggles are
    // updated below) or the list is full.
    if (pushed.matchedCount === 0 && !(await Account.exists({ _id: userId, 'followed_projects.project_id': projectId }))) {
      return NextResponse.json(
        { error: tooManyMessage('An account', COUNT.followedProjects, 'followed projects') },
        { status: 400 },
      );
    }
    followSaved = true;
    if (Object.keys($set).some((k) => k.startsWith('followed_projects'))) {
      arrayFilters.push({ 'entry.project_id': projectId });
    }
  }

  if (body.channels !== undefined) {
    // The channels the settings page offers, each once (checked above).
    $set['notification_preferences.channels'] = [...new Set(body.channels as string[])];
  }

  if (body.digest_time !== undefined) {
    // 24-hour HH:MM, as the settings page sends it.
    if (typeof body.digest_time !== 'string' || !DIGEST_TIME.test(body.digest_time)) {
      return NextResponse.json({ error: 'invalid_digest_time' }, { status: 400 });
    }
    $set['notification_preferences.digest_time'] = body.digest_time;
  }

  if (typeof body.in_app_enabled === 'boolean') {
    $set['notification_preferences.in_app_enabled'] = body.in_app_enabled;
  }

  if (typeof body.daily_digest === 'boolean') {
    $set['notification_preferences.daily_digest'] = body.daily_digest;
  }

  // E-06 Phase 2: per-user project-preload (cache-warming) prefs. Partial —
  // only provided keys are written, using dot-notation so the others keep their
  // stored/default value. max_projects is coerced to a positive integer and
  // clamped to a sane ceiling (matches the warmer's MAX_PROJECTS_CEILING).
  if (body.preload_prefs && typeof body.preload_prefs === 'object') {
    const pp = body.preload_prefs as Record<string, unknown>;
    for (const key of ['enabled', 'contributor', 'following', 'active_only'] as const) {
      if (typeof pp[key] === 'boolean') {
        $set[`preload_prefs.${key}`] = pp[key];
      }
    }
    if (typeof pp.max_projects === 'number' && Number.isFinite(pp.max_projects)) {
      $set['preload_prefs.max_projects'] = Math.min(
        RANGE.preloadProjects.max,
        Math.max(RANGE.preloadProjects.min, Math.floor(pp.max_projects)),
      );
    }
  }

  // Unfollow project — auto-dismiss unread notifications on unfollow
  // body.unfollow_project = projectId string
  if (typeof body.unfollow_project === 'string') {
    const projectId = new mongoose.Types.ObjectId(body.unfollow_project);

    // 1. Remove the followed_projects entry for this project
    await Account.updateOne(
      { _id: userId },
      { $pull: { followed_projects: { project_id: projectId } } },
    );

    // 2. Auto-dismiss all unread, non-dismissed notifications from this project
    await Notification.updateMany(
      {
        recipient_id: userId,
        project_id: projectId,
        read: false,
        dismissed: false,
      },
      { $set: { dismissed: true, dismissed_at: new Date() } },
    );

    return NextResponse.json({ ok: true }, { status: 200 });
  }

  if (Object.keys($set).length === 0 && !followSaved) {
    return NextResponse.json({ error: 'No valid fields to update' }, { status: 400 });
  }

  const updateOptions: Record<string, unknown> = { returnDocument: 'after' };
  if (arrayFilters.length > 0) {
    updateOptions.arrayFilters = arrayFilters;
  }

  const updated = await Account.findByIdAndUpdate(
    id,
    { $set: { ...$set, updated_at: new Date() } },
    updateOptions,
  ).lean();

  if (!updated) {
    return NextResponse.json({ error: 'Account not found' }, { status: 404 });
  }

  return NextResponse.json(
    {
      notification_preferences: updated.notification_preferences,
      followed_projects: updated.followed_projects,
      preload_prefs: updated.preload_prefs,
    },
    { status: 200 },
  );
});
