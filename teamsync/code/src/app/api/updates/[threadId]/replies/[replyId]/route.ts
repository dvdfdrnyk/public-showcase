import { NextResponse } from 'next/server';
import mongoose from 'mongoose';
import { TEXT, tooLongMessage } from '@/lib/limits';
import { withAuth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import Update from '@/models/Update';
import { deleteUnreferencedFiles } from '@/lib/file-access';

export const PATCH = withAuth(async (req, context, user) => {
  const { threadId, replyId } = await context.params;
  if (!mongoose.isObjectIdOrHexString(threadId) || !mongoose.isObjectIdOrHexString(replyId)) {
    return NextResponse.json({ error: 'Reply not found' }, { status: 404 });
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

  await connectDB();

  // Find thread and locate reply to check authorship
  const thread = await Update.findById(threadId).lean();
  if (!thread) {
    return NextResponse.json({ error: 'Thread not found' }, { status: 404 });
  }

  const reply = thread.replies.find(
    (r: { _id: { toString(): string }; author_id: { toString(): string } }) =>
      r._id.toString() === replyId,
  );
  if (!reply) {
    return NextResponse.json({ error: 'Reply not found' }, { status: 404 });
  }

  if (reply.author_id.toString() !== user._id.toString()) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const now = new Date();

  const updated = await Update.findOneAndUpdate(
    { _id: threadId, 'replies._id': replyId },
    {
      $set: {
        'replies.$.body': body.body.trim(),
        'replies.$.edited_at': now,
        updated_at: now,
      },
      $inc: { 'replies.$.edit_count': 1 },
    },
    { returnDocument: 'after' },
  ).lean();

  return NextResponse.json({ thread: updated }, { status: 200 });
});

export const DELETE = withAuth(async (_req, context, user) => {
  const { threadId, replyId } = await context.params;
  if (!mongoose.isObjectIdOrHexString(threadId) || !mongoose.isObjectIdOrHexString(replyId)) {
    return NextResponse.json({ error: 'Reply not found' }, { status: 404 });
  }

  await connectDB();

  const thread = await Update.findById(threadId).lean();
  if (!thread) {
    return NextResponse.json({ error: 'Thread not found' }, { status: 404 });
  }

  const reply = thread.replies.find(
    (r: { _id: { toString(): string }; author_id: { toString(): string } }) =>
      r._id.toString() === replyId,
  );
  if (!reply) {
    return NextResponse.json({ error: 'Reply not found' }, { status: 404 });
  }

  if (reply.author_id.toString() !== user._id.toString()) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const updated = await Update.findOneAndUpdate(
    { _id: threadId, 'replies._id': replyId },
    {
      $set: {
        'replies.$.body': '[deleted]',
        'replies.$.attachments': [],
        updated_at: new Date(),
      },
    },
    { returnDocument: 'after' },
  ).lean();

  // Remove the reply's attachment files from storage too, as deleting a whole
  // thread does, but keep any file another reply or a profile picture still
  // uses. Runs after the attachments are cleared so this reply doesn't count.
  // A storage failure leaves files behind (readable only by their uploader)
  // and must not fail the delete itself.
  const fileIds = (reply.attachments ?? [])
    .map((a: { file_id?: string }) => a.file_id)
    .filter((id: string | undefined): id is string => Boolean(id));
  try {
    await deleteUnreferencedFiles(fileIds);
  } catch (e) {
    console.error(`Attachment cleanup error (reply ${replyId}):`, e);
  }

  return NextResponse.json({ thread: updated }, { status: 200 });
});
