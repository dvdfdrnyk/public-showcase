import { withAuth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import { addTagToProject, normalizeTagSlug } from '@/lib/tags';
import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import { COUNT, TEXT, hasForbiddenCharacters, tooLongMessage, tooManyMessage } from '@/lib/limits';

export const POST = withAuth(async (req, context, _user) => {
  const { id } = await context.params;
  if (!mongoose.isObjectIdOrHexString(id)) {
    return NextResponse.json({ error: 'Project not found' }, { status: 404 });
  }
  await connectDB();
  const body = (await req.json().catch(() => null)) as { label?: unknown } | null;
  const label = body?.label;
  // One line that still has a slug after normalizing; the label is stored trimmed.
  if (typeof label !== 'string' || !label.trim() || hasForbiddenCharacters(label.trim()) || !normalizeTagSlug(label)) {
    return NextResponse.json({ error: 'label is required' }, { status: 400 });
  }
  if (label.trim().length > TEXT.tagLabel) {
    return NextResponse.json({ error: tooLongMessage('Tags', TEXT.tagLabel) }, { status: 400 });
  }
  // The project's tag count is capped in the update filter (lib/tags.ts).
  const result = await addTagToProject(id, label);
  if (!result.ok) {
    return result.reason === 'not_found'
      ? NextResponse.json({ error: 'Project not found' }, { status: 404 })
      : NextResponse.json({ error: tooManyMessage('A project', COUNT.tagsPerProject, 'tags') }, { status: 400 });
  }
  return NextResponse.json({ tag: result.tag }, { status: 201 });
});
