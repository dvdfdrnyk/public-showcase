import { NextResponse } from 'next/server';
import mongoose from 'mongoose';
import { withAuth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import Update from '@/models/Update';
import { recordManualActivity } from '@/lib/recordManualActivity';
import { createNotificationsBulk } from '@/lib/notifications';
import { parseMentions } from '@/lib/mentions';
import { resolveOwnedAttachments } from '@/lib/file-access';
import Project from '@/models/Project';
import { COUNT, TEXT, tooLongMessage, tooManyMessage } from '@/lib/limits';

/**
 * The update filter's "the thread still has room for one more reply" clause:
 * the reply at index COUNT.repliesPerThread - 1 doesn't exist yet. A schema
 * validator on `$push` sees only the pushed items, so the cap is enforced in
 * the filter, atomically with the push.
 */
const ROOM_FOR_ONE_MORE_REPLY = { [`replies.${COUNT.repliesPerThread - 1}`]: { $exists: false } };
const THREAD_FULL = tooManyMessage('A thread', COUNT.repliesPerThread, 'replies');

export const POST = withAuth(async (req, context, user) => {
  const { threadId } = await context.params;
  if (!mongoose.isObjectIdOrHexString(threadId)) {
    return NextResponse.json({ error: 'Thread not found' }, { status: 404 });
  }
  const body = (await req.json().catch(() => null)) as { body?: unknown; attachments?: unknown } | null;
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ error: 'invalid_body' }, { status: 400 });
  }

  if (!body.body || typeof body.body !== 'string' || body.body.trim() === '') {
    return NextResponse.json({ error: 'body is required' }, { status: 400 });
  }
  // The reply is stored trimmed, so its limit is checked trimmed.
  if (body.body.trim().length > TEXT.replyBody) {
    return NextResponse.json({ error: tooLongMessage('Reply', TEXT.replyBody) }, { status: 400 });
  }
  // The composer attaches at most COUNT.imagesPerReply images: a longer list
  // is refused before any of its items is looked at.
  if (Array.isArray(body.attachments) && body.attachments.length > COUNT.imagesPerReply) {
    return NextResponse.json(
      { error: tooManyMessage('A reply', COUNT.imagesPerReply, 'attachments') },
      { status: 400 },
    );
  }

  await connectDB();

  const thread = await Update.findById(threadId).lean();
  if (!thread) {
    return NextResponse.json({ error: 'Thread not found' }, { status: 404 });
  }
  if ((thread.replies ?? []).length >= COUNT.repliesPerThread) {
    return NextResponse.json({ error: THREAD_FULL }, { status: 400 });
  }

  // A reply may only attach files the caller uploaded: attaching a file is what
  // makes it readable to the thread's members (lib/file-access.ts).
  const attachmentCheck = await resolveOwnedAttachments(user, body.attachments);
  if (!attachmentCheck.ok) {
    return NextResponse.json({ error: attachmentCheck.error }, { status: attachmentCheck.status });
  }

  const newReply = {
    _id: new mongoose.Types.ObjectId(),
    author_id: user._id,
    body: body.body.trim(),
    attachments: attachmentCheck.attachments,
    created_at: new Date(),
    edited_at: null,
    edit_count: 0,
  };

  const pushed = await Update.updateOne(
    { _id: threadId, ...ROOM_FOR_ONE_MORE_REPLY },
    {
      $push: { replies: newReply },
      $set: { updated_at: new Date() },
    },
  );
  if (pushed.matchedCount === 0) {
    // The filter missed: the thread was deleted meanwhile, or it filled up.
    return (await Update.exists({ _id: threadId }))
      ? NextResponse.json({ error: THREAD_FULL }, { status: 400 })
      : NextResponse.json({ error: 'Thread not found' }, { status: 404 });
  }

  const today = new Date().toISOString().slice(0, 10);
  await recordManualActivity(thread.project_id.toString(), user._id.toString(), today, 'reply');

  // --- Notifications (fire-and-forget, non-blocking) ---
  let notifErrors = 0;
  try {
    const actionUrl = `/projects/${thread.project_id}/threads/${threadId}`;

    // Collect unique recipient IDs for thread_reply:
    // thread creator (if manual), contributors[], all prior reply author_ids
    const replyRecipientSet = new Set<string>();

    if (thread.source === 'manual' && thread.author_id) {
      replyRecipientSet.add(thread.author_id.toString());
    }
    for (const contributorId of thread.contributors ?? []) {
      replyRecipientSet.add(contributorId.toString());
    }
    for (const existingReply of thread.replies ?? []) {
      if (existingReply.author_id) {
        replyRecipientSet.add(existingReply.author_id.toString());
      }
    }
    // Remove the current reply author — createNotification's self-notify rule also catches this,
    // but removing here avoids unnecessary DB lookups.
    replyRecipientSet.delete(user._id.toString());

    const project = await Project.findById(thread.project_id).lean();
    const projectTitle = project?.title ?? 'Unknown project';

    // Build the whole fan-out — thread_reply recipients + @mention recipients —
    // and send it as ONE batched insert instead of 3 Atlas round-trips per
    // recipient. parseMentions runs AFTER the reply is saved (unchanged).
    const mentionedIds = await parseMentions(newReply.body, user._id);

    const notifInputs: Parameters<typeof createNotificationsBulk>[0] = [
      ...[...replyRecipientSet].map((recipientIdStr) => ({
        recipientId: new mongoose.Types.ObjectId(recipientIdStr),
        type: 'thread_reply' as const,
        projectId: thread.project_id as mongoose.Types.ObjectId,
        threadId: new mongoose.Types.ObjectId(threadId),
        replyId: newReply._id as mongoose.Types.ObjectId,
        actorId: user._id as mongoose.Types.ObjectId,
        title: `${user.name} replied to a thread in ${projectTitle}`,
        body: newReply.body,
        actionUrl,
      })),
      ...mentionedIds.map((mentionedId) => ({
        recipientId: mentionedId,
        type: 'thread_mention' as const,
        projectId: thread.project_id as mongoose.Types.ObjectId,
        threadId: new mongoose.Types.ObjectId(threadId),
        replyId: newReply._id as mongoose.Types.ObjectId,
        actorId: user._id as mongoose.Types.ObjectId,
        title: `${user.name} mentioned you in ${projectTitle}`,
        body: newReply.body,
        actionUrl,
      })),
    ];

    const result = await createNotificationsBulk(notifInputs);
    notifErrors = result.errors;
  } catch (setupErr) {
    // Setup errors (DB lookups, parseMentions) — can't count per-recipient
    console.error('Notification setup error (non-fatal):', setupErr);
  }

  return NextResponse.json({ reply: newReply, _notif: { errors: notifErrors } }, { status: 201 });
});
