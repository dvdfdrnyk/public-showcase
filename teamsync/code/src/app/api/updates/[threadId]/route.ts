import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import Update from '@/models/Update';
import { deleteUnreferencedFiles } from '@/lib/file-access';
import mongoose from 'mongoose';
import { TEXT, tooLongMessage } from '@/lib/limits';

/**
 * What a PATCH asks for. The thread card sends no body at all to toggle the
 * pin, and `{ body: string }` to edit the thread's text. A JSON object without
 * a `body` key also toggles the pin (as it always has); anything else (a
 * malformed or non-object body, JSON `null`, a `body` that isn't a string) is
 * a bad request, so it can never flip the pin by accident.
 */
type PatchIntent = { kind: 'pin' } | { kind: 'body'; body: string } | { kind: 'bad' };

async function readPatchIntent(req: Request): Promise<PatchIntent> {
  const text = await req.text().catch(() => null);
  if (text === null) return { kind: 'bad' };
  if (text.trim() === '') return { kind: 'pin' };
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { kind: 'bad' };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { kind: 'bad' };
  if (!Object.prototype.hasOwnProperty.call(parsed, 'body')) return { kind: 'pin' };
  const body = (parsed as { body?: unknown }).body;
  return typeof body === 'string' ? { kind: 'body', body } : { kind: 'bad' };
}

export const PATCH = withAuth(async (req, context, user) => {
  const { threadId } = await context.params;
  if (!mongoose.isObjectIdOrHexString(threadId)) {
    return NextResponse.json({ error: 'Thread not found' }, { status: 404 });
  }

  const intent = await readPatchIntent(req);
  if (intent.kind === 'bad') {
    return NextResponse.json({ error: 'invalid_body' }, { status: 400 });
  }
  // The body is stored trimmed, so its limit is checked trimmed.
  const newBody = intent.kind === 'body' ? intent.body.trim() : '';
  if (newBody.length > TEXT.threadBody) {
    return NextResponse.json({ error: tooLongMessage('Body', TEXT.threadBody) }, { status: 400 });
  }

  await connectDB();

  const current = await Update.findById(threadId).lean();
  if (!current) {
    return NextResponse.json({ error: 'Thread not found' }, { status: 404 });
  }

  if (intent.kind === 'body') {
    // Body update: updated_at refreshes (content edit). Any member may
    // edit a thread's body (collaborative, like the synopsis), so the edit is
    // recorded the way synopsis edits are: who, when, and how many edits.
    const thread = await Update.findByIdAndUpdate(
      threadId,
      {
        $set: {
          body: newBody,
          'authorship.modified_by': user._id,
          'authorship.modified_at': new Date(),
        },
        $inc: { 'authorship.edit_count': 1 },
      },
      { returnDocument: 'after' },
    ).lean();
    return NextResponse.json({ thread }, { status: 200 });
  }

  // Pin toggle — suppress updated_at mutation (Plan 03-11)
  const thread = await Update.findByIdAndUpdate(
    threadId,
    { $set: { is_pinned: !current.is_pinned } },
    { returnDocument: 'after', timestamps: false },
  ).lean();

  return NextResponse.json({ thread }, { status: 200 });
});

export const DELETE = withAuth(async (_req, context, user) => {
  const { threadId } = await context.params;
  // A malformed id would throw a CastError in findById: it names no thread.
  if (!mongoose.isObjectIdOrHexString(threadId)) {
    return NextResponse.json({ error: 'Thread not found' }, { status: 404 });
  }
  await connectDB();

  const thread = await Update.findById(threadId).lean();
  if (!thread) {
    return NextResponse.json({ error: 'Thread not found' }, { status: 404 });
  }

  // Only the thread author may delete
  const requesterId = user._id.toString();
  // thread.author_id may be null for auto-generated threads — '' never matches a real user ID
  const authorId = (thread.author_id as { toString(): string } | null)?.toString() ?? '';
  if (requesterId !== authorId) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  // Collect all GridFS file IDs from every reply's attachments
  const fileIds = (thread.replies ?? []).flatMap((reply: { attachments?: { file_id: string }[] }) =>
    (reply.attachments ?? []).map((a: { file_id: string }) => a.file_id).filter(Boolean),
  );

  await Update.findByIdAndDelete(threadId);

  // Then delete the files, keeping any another reply or a profile picture
  // still uses. Runs after the thread is gone so its own replies don't count.
  // A storage failure leaves files behind (readable only by their uploader)
  // and must not fail the delete itself.
  try {
    await deleteUnreferencedFiles(fileIds);
  } catch (e) {
    console.error(`Attachment cleanup error (thread ${threadId}):`, e);
  }

  return NextResponse.json({ ok: true }, { status: 200 });
});
