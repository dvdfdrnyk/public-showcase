import { NextResponse } from 'next/server';
import { clampSynopsis } from '@/jobs/utils/synopsis';
import { withAuth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import Update from '@/models/Update';
import mongoose from 'mongoose';
import { MAX_SYNOPSIS_HISTORY } from '@/lib/upload-constants';
import { TEXT, hasForbiddenCharacters, tooLongMessage } from '@/lib/limits';

export const PATCH = withAuth(async (req, context, user) => {
  const { threadId } = await context.params;
  if (!mongoose.isObjectIdOrHexString(threadId)) {
    return NextResponse.json({ error: 'Thread not found' }, { status: 404 });
  }
  const body = (await req.json().catch(() => null)) as { synopsis?: unknown } | null;
  if (!body || typeof body !== 'object') {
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

  await connectDB();

  // Read current synopsis to archive it before overwriting
  const current = await Update.findById(threadId).lean();
  if (!current) {
    return NextResponse.json({ error: 'Thread not found' }, { status: 404 });
  }

  const newSynopsis = body.synopsis.trim();
  const now = new Date();

  await Update.updateOne(
    { _id: threadId },
    {
      // Keep only the most recent MAX_SYNOPSIS_HISTORY earlier versions, so
      // repeated edits can't grow the thread document without bound.
      $push: {
        synopsis_history: {
          $each: [
            {
              // Archived as it was, cut to the history's cap: a synopsis stored
              // before the 2,000-character limit must not block every later edit.
              body: clampSynopsis(String(current.synopsis ?? '')),
              edited_by: user._id,
              edited_at: now,
              reason: null,
            },
          ],
          $slice: -MAX_SYNOPSIS_HISTORY,
        },
      },
      $set: {
        synopsis: newSynopsis,
        'authorship.modified_by': user._id,
        'authorship.modified_at': now,
        updated_at: now,
      },
      $inc: { 'authorship.edit_count': 1 },
    },
  );

  const updated = await Update.findById(threadId).lean();

  return NextResponse.json({ thread: updated }, { status: 200 });
});
