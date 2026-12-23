import { NextResponse } from 'next/server';
import mongoose from 'mongoose';
import { withAuth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import Update from '@/models/Update';
import { recordManualActivity } from '@/lib/recordManualActivity';
import { createNotificationsBulk } from '@/lib/notifications';
import Project from '@/models/Project';
import Account from '@/models/Account';
import { TEXT, hasForbiddenCharacters, tooLongMessage } from '@/lib/limits';

/** Result cap for one project's thread list (pinned first, then the most recent). */
const MAX_THREADS_LISTED = 500;

export const GET = withAuth(async (_req, context) => {
  const { id: projectId } = await context.params;
  if (!mongoose.isObjectIdOrHexString(projectId)) {
    return NextResponse.json({ error: 'Project not found' }, { status: 404 });
  }
  await connectDB();

  const threads = await Update.find({ project_id: projectId })
    .sort({ is_pinned: -1, updated_at: -1 })
    .limit(MAX_THREADS_LISTED)
    .lean();

  return NextResponse.json({ threads }, { status: 200 });
});

export const POST = withAuth(async (req, context, user) => {
  const { id: projectId } = await context.params;
  if (!mongoose.isObjectIdOrHexString(projectId)) {
    return NextResponse.json({ error: 'Project not found' }, { status: 404 });
  }
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ error: 'invalid_body' }, { status: 400 });
  }

  if (!body.synopsis || typeof body.synopsis !== 'string' || body.synopsis.trim() === '') {
    return NextResponse.json({ error: 'synopsis is required' }, { status: 400 });
  }
  // The synopsis is stored trimmed: its limit and characters are checked trimmed.
  if (body.synopsis.trim().length > TEXT.synopsis) {
    return NextResponse.json({ error: tooLongMessage('Synopsis', TEXT.synopsis) }, { status: 400 });
  }
  // One line as typed; an auto thread's markdown synopsis may hold line breaks
  // and tab-indented lines (\n, \r, \t), so editing it must keep working.
  if (hasForbiddenCharacters(body.synopsis.trim().replace(/[\n\r\t]/g, ''))) {
    return NextResponse.json({ error: 'invalid_body' }, { status: 400 });
  }
  // Same cap as a thread body edit (PATCH /api/updates/:id).
  if (body.body !== undefined && typeof body.body !== 'string') {
    return NextResponse.json({ error: 'invalid_body' }, { status: 400 });
  }
  if (typeof body.body === 'string' && body.body.length > TEXT.threadBody) {
    return NextResponse.json({ error: tooLongMessage('Body', TEXT.threadBody) }, { status: 400 });
  }

  await connectDB();
  // No orphan threads: the project must exist.
  if (!(await Project.exists({ _id: projectId }))) {
    return NextResponse.json({ error: 'Project not found' }, { status: 404 });
  }

  const today = new Date().toISOString().slice(0, 10);

  const thread = await Update.create({
    project_id: projectId,
    date: today,
    source: 'manual',
    author_id: user._id,
    authorship: {
      origin: 'manual',
      modified_by: null,
      modified_at: null,
      edit_count: 0,
    },
    synopsis: body.synopsis.trim(),
    synopsis_format: 'plaintext',
    body: body.body ?? '',
    replies: [],
    is_pinned: false,
  });

  await recordManualActivity(projectId, user._id.toString(), today);

  // --- Notifications (fire-and-forget, non-blocking) ---
  let notifErrors = 0;
  try {
    const project = await Project.findById(projectId).lean();
    if (project) {
      // Find all accounts that follow this project (per CONTEXT.md: follow = notifications)
      const followers = await Account.find(
        { 'followed_projects.project_id': new mongoose.Types.ObjectId(projectId) },
        { _id: 1 },
      ).lean();

      const actionUrl = `/projects/${projectId}/threads/${thread._id}`;

      // Batched fan-out to followers — one insertMany + one bulkWrite instead of
      // 3 Atlas round-trips per follower.
      const result = await createNotificationsBulk(
        followers.map((follower) => ({
          recipientId: follower._id as mongoose.Types.ObjectId,
          type: 'manual_thread_created' as const,
          projectId: new mongoose.Types.ObjectId(projectId),
          threadId: thread._id as mongoose.Types.ObjectId,
          actorId: user._id as mongoose.Types.ObjectId,
          title: `${user.name} posted a thread in ${project.title}`,
          body: thread.synopsis,
          actionUrl,
        })),
      );
      notifErrors = result.errors;
    }
  } catch (setupErr) {
    console.error('Notification setup error (non-fatal):', setupErr);
  }

  return NextResponse.json({ thread, _notif: { errors: notifErrors } }, { status: 201 });
});
