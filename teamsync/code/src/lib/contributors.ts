import mongoose from 'mongoose';
import { connectDB } from '@/lib/db';
import Project from '@/models/Project';

/**
 * Idempotently adds one or more accounts to Project.contributors.
 * Call this at every touch point where an account demonstrates involvement
 * with a project (activity, today toggle, todo claim, thread creation).
 */
export async function addProjectContributor(
  projectId: string | mongoose.Types.ObjectId,
  accountIds: string | mongoose.Types.ObjectId | Array<string | mongoose.Types.ObjectId>,
): Promise<void> {
  await connectDB();
  const ids = Array.isArray(accountIds) ? accountIds : [accountIds];
  if (ids.length === 0) return;
  await Project.updateOne(
    { _id: projectId },
    { $addToSet: { contributors: { $each: ids } } },
  );
}
