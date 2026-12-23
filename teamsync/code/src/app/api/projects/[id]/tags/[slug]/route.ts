import { withAuth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import Project from '@/models/Project';
import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import { isUrlSegment } from '@/lib/limits';

export const DELETE = withAuth(async (_req, context, _user) => {
  const { id, slug } = await context.params;
  if (!mongoose.isObjectIdOrHexString(id) || typeof slug !== 'string' || !isUrlSegment('tagSlug', slug)) {
    // The URL allowlist's tag-slug rule (lib/limits.ts): lowercase letters,
    // digits and hyphens, up to 100, so tags saved before the 40-character
    // limit (up to 50) stay removable.
    return NextResponse.json({ error: 'Project not found' }, { status: 404 });
  }
  await connectDB();
  const project = await Project.findByIdAndUpdate(
    id,
    { $pull: { tags: { slug } } },
    { returnDocument: 'after' },
  ).lean();
  if (!project) return NextResponse.json({ error: 'Project not found' }, { status: 404 });
  return NextResponse.json({ project });
});
