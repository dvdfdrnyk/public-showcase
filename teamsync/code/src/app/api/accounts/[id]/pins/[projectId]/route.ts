import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import Account from '@/models/Account';
import Project from '@/models/Project';
import mongoose from 'mongoose';
import { rateLimitResponse } from '@/lib/rate-limit';
import { isDemoMode } from '@/lib/demo';
import { COUNT, tooManyMessage } from '@/lib/limits';

/**
 * Pins live on the account, and `pinned_projects` goes out with the team
 * roster on every load, so the list is bounded: at most COUNT.pinnedProjects
 * pins, each a project that exists. The cap is part of the update's own
 * filter (`pinned_projects.<cap-1>` must not exist yet), so two pins at the
 * same instant can't both slip past it.
 */
const FULL_FILTER_PATH = `pinned_projects.${COUNT.pinnedProjects - 1}`;

// POST /api/accounts/:id/pins/:projectId — add project to pinned_projects
export const POST = withAuth(async (_req, context, user) => {
  const { id: accountId, projectId } = await context.params;
  if (!mongoose.isObjectIdOrHexString(projectId)) {
    return NextResponse.json({ error: 'invalid_project_id' }, { status: 400 });
  }

  // Only allow users to modify their own pins
  if (user._id.toString() !== accountId) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  // A per-account throttle in the team app. The demo copy limits every request
  // per address already and stores nothing per visitor outside its usage records.
  const limited = isDemoMode() ? null : await rateLimitResponse('pinToggle', user._id);
  if (limited) return limited;

  await connectDB();

  const pid = new mongoose.Types.ObjectId(projectId);
  if (!(await Project.exists({ _id: pid }))) {
    return NextResponse.json({ error: 'project_not_found' }, { status: 404 });
  }

  // Adds the pin only while there is room; a pin already there is left as it
  // is ($addToSet), which is a success, not "full".
  const result = await Account.updateOne(
    { _id: user._id, [FULL_FILTER_PATH]: { $exists: false } },
    { $addToSet: { pinned_projects: pid } },
  );
  if (result.matchedCount === 0) {
    const alreadyPinned = await Account.exists({ _id: user._id, pinned_projects: pid });
    if (!alreadyPinned) {
      return NextResponse.json(
        { error: tooManyMessage('An account', COUNT.pinnedProjects, 'pinned projects') },
        { status: 400 },
      );
    }
  }

  return NextResponse.json({ ok: true }, { status: 200 });
});

// DELETE /api/accounts/:id/pins/:projectId — remove project from pinned_projects
export const DELETE = withAuth(async (_req, context, user) => {
  const { id: accountId, projectId } = await context.params;
  if (!mongoose.isObjectIdOrHexString(projectId)) {
    return NextResponse.json({ error: 'invalid_project_id' }, { status: 400 });
  }

  // Only allow users to modify their own pins
  if (user._id.toString() !== accountId) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  // A per-account throttle in the team app. The demo copy limits every request
  // per address already and stores nothing per visitor outside its usage records.
  const limited = isDemoMode() ? null : await rateLimitResponse('pinToggle', user._id);
  if (limited) return limited;

  await connectDB();

  // A pin on a project that was deleted since can still be removed.
  await Account.updateOne(
    { _id: user._id },
    { $pull: { pinned_projects: new mongoose.Types.ObjectId(projectId) } },
  );

  return NextResponse.json({ ok: true }, { status: 200 });
});
