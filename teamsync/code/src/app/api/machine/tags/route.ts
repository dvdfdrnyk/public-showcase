/**
 * GET /api/machine/tags — machine-facing tag list (SR-11). Dormant until the
 * `withAuth` machine branch ships (plan 21-07).
 *
 * SR-11 field list: `slug` (returned as `_id`, matching `getAllTags()`'s
 * existing shape) + `label`. Reuses `getAllTags()` verbatim (same function
 * the human `/api/tags` route calls) — tags carry no PII/secret fields at
 * all, so there is no separate machine-only aggregation needed here; the
 * shared function is already a minimum-field read.
 */
import { withAuth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import { getAllTags } from '@/lib/tags';
import { NextResponse } from 'next/server';

export const GET = withAuth(async (_req, _context, _user) => {
  await connectDB();
  const tags = await getAllTags();
  return NextResponse.json({ tags });
});
