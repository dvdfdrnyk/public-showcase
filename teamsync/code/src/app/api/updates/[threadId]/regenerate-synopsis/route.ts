import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import Update, { UpdateDocument } from '@/models/Update';
import { generateSynopsis } from '@/jobs/utils/synopsis';
import mongoose from 'mongoose';

type FileChangeEntry = UpdateDocument['file_changes'][number];

const RETRY_WINDOW_MS = 30_000;

export const POST = withAuth(async (req, context) => {
  const { threadId } = await context.params;
  await connectDB();

  if (!mongoose.isObjectIdOrHexString(threadId)) {
    return NextResponse.json({ error: 'Not eligible for regeneration' }, { status: 400 });
  }

  // Rate limit: one attempt per thread every 30 seconds. Checking and stamping
  // are ONE conditional update, so concurrent requests can't all pass the check
  // and each start an AI call: only the request that sets the stamp proceeds.
  const now = new Date();
  const thread = await Update.findOneAndUpdate(
    {
      _id: threadId,
      synopsis_fallback: true,
      $or: [
        { last_synopsis_attempt_at: null },
        { last_synopsis_attempt_at: { $lte: new Date(now.getTime() - RETRY_WINDOW_MS) } },
      ],
    },
    { $set: { last_synopsis_attempt_at: now } },
    { returnDocument: 'before', timestamps: false },
  ).lean();

  if (!thread) {
    const current = await Update.findById(threadId, { synopsis_fallback: 1, last_synopsis_attempt_at: 1 }).lean();
    if (!current || !current.synopsis_fallback) {
      return NextResponse.json({ error: 'Not eligible for regeneration' }, { status: 400 });
    }
    const elapsed = now.getTime() - new Date(current.last_synopsis_attempt_at ?? 0).getTime();
    const retryAfter = Math.max(1, Math.ceil((RETRY_WINDOW_MS - elapsed) / 1000));
    return NextResponse.json(
      { error: 'Rate limited', retryAfter },
      { status: 429, headers: { 'Retry-After': String(retryAfter) } },
    );
  }

  // Build contributor names from file_changes for the synopsis prompt
  const contributorNames = [
    ...new Set(
      (thread.file_changes ?? [])
        .map((fc: FileChangeEntry) => (fc.contributor_id ? fc.contributor_id.toString() : null))
        .filter(Boolean) as string[],
    ),
  ];

  const synopsis = await generateSynopsis(
    // Project title is not on the thread — use a generic label
    `project ${thread.project_id.toString()}`,
    (thread.file_changes ?? []).map((fc: FileChangeEntry) => ({
      path: fc.path,
      action: fc.action,
      lines_changed: fc.lines_changed ?? null,
      contributor_id: fc.contributor_id ? fc.contributor_id.toString() : null,
      contributor_name: null,
    })),
    contributorNames,
  );

  if (!synopsis) {
    return NextResponse.json(
      { error: 'Synopsis generation failed — try again later' },
      { status: 503 },
    );
  }

  await Update.updateOne(
    { _id: threadId },
    {
      $set: {
        synopsis,
        synopsis_fallback: false,
        last_synopsis_attempt_at: now,
      },
    },
  );

  const updated = await Update.findById(threadId).lean();
  return NextResponse.json({ thread: updated }, { status: 200 });
});
