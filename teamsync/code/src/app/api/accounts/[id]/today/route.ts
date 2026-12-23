import { withAuth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import { Account } from '@/models';
import Project from '@/models/Project';
import { addProjectContributor } from '@/lib/contributors';
import { ACCOUNT_SECRET_PROJECTION } from '@/lib/accounts';
import { COUNT } from '@/lib/limits';
import { NextRequest, NextResponse } from 'next/server';
import mongoose from 'mongoose';

const MAX_TODAY_PROJECTS = COUNT.todayProjects;

export const PUT = withAuth(async (req: NextRequest, context, user) => {
  const { id } = await context.params;

  // Only the authenticated user can update their own today status
  if (id !== String(user._id)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  // A body that isn't a JSON object is a 400, not a 500.
  const body: unknown = await req.json().catch(() => null);
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ error: 'invalid_body' }, { status: 400 });
  }
  const { project_ids } = body as { project_ids?: unknown };

  // A short list of project ids: each one costs a write below, and the list is
  // stored on the account and shown on the team page.
  const requested: unknown = project_ids ?? [];
  if (
    !Array.isArray(requested) ||
    requested.length > MAX_TODAY_PROJECTS ||
    !requested.every((pid) => typeof pid === 'string' && mongoose.isObjectIdOrHexString(pid))
  ) {
    return NextResponse.json(
      { error: `project_ids must be an array of at most ${MAX_TODAY_PROJECTS} project ids` },
      { status: 400 },
    );
  }
  const unique = [...new Set((requested as string[]).map((pid) => pid.toLowerCase()))];

  await connectDB();

  // Only projects that exist: the list is read back as project ids on the
  // team page. A project deleted since the client last loaded is dropped.
  const existing = unique.length
    ? await Project.find({ _id: { $in: unique } }, { _id: 1 }).lean<Array<{ _id: unknown }>>()
    : [];
  const found = new Set(existing.map((p) => String(p._id)));
  const projectIds = unique.filter((pid) => found.has(pid));

  const account = await Account.findByIdAndUpdate(
    id,
    { $set: { working_on_today: projectIds } },
    { returnDocument: 'after', projection: ACCOUNT_SECRET_PROJECTION },
  ).lean();

  if (!account) return NextResponse.json({ error: 'Account not found' }, { status: 404 });

  // Mark this account as a contributor to every project they're working on today
  await Promise.all(projectIds.map((pid) => addProjectContributor(pid, id)));

  return NextResponse.json({ account });
});
