import { connectDB } from '@/lib/db';
import ActivityLog from '@/models/ActivityLog';
import { recalculateIntensity } from '@/lib/recalculateIntensity';
import { addProjectContributor } from '@/lib/contributors';

/**
 * Upserts the activity log for a project on a given date.
 * Called by thread-create (type='thread') and reply-create (type='reply') routes.
 * Increments exactly one counter per call — never both.
 * Calls recalculateIntensity() after every upsert.
 */
export async function recordManualActivity(
  projectId: string,
  accountId: string,
  date: string,
  type: 'thread' | 'reply' = 'thread',
): Promise<void> {
  await connectDB();
  const incField = type === 'reply'
    ? { reply_count: 1 }
    : { manual_updates_count: 1 };

  await ActivityLog.updateOne(
    { project_id: projectId, date },
    {
      $inc: incField,
      $addToSet: { contributors: accountId },
      $setOnInsert: {
        total_changes: 0,
        lines_added: 0,
        lines_removed: 0,
        auto_updates_count: 0,
      },
    },
    { upsert: true },
  );

  await addProjectContributor(projectId, accountId);
  await recalculateIntensity(projectId, date);
}
