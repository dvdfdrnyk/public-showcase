import { connectDB } from '@/lib/db';
import ActivityLog from '@/models/ActivityLog';

export async function recalculateIntensity(
  projectId: string,
  date: string,
): Promise<void> {
  await connectDB();
  const log = await ActivityLog.findOne({ project_id: projectId, date }).lean();
  if (!log) return;

  const activityScore =
    (log.total_changes ?? 0) * 1.0 +
    (log.manual_updates_count ?? 0) * 3.0 +
    (log.reply_count ?? 0) * 1.5;

  const ninetyDaysAgo = new Date();
  ninetyDaysAgo.setDate(ninetyDaysAgo.getDate() - 90);
  const ninetyDaysAgoStr = ninetyDaysAgo.toISOString().slice(0, 10);

  const history = await ActivityLog.find(
    { project_id: projectId, date: { $gte: ninetyDaysAgoStr } },
    { total_changes: 1, manual_updates_count: 1, reply_count: 1 },
  ).lean();

  // First-entry edge case: single entry or no prior history → default to intensity 2
  if (history.length <= 1) {
    await ActivityLog.updateOne(
      { project_id: projectId, date },
      { $set: { intensity: activityScore === 0 ? 0 : 2 } },
    );
    return;
  }

  const scores = history.map(
    (h) =>
      (h.total_changes ?? 0) * 1.0 +
      (h.manual_updates_count ?? 0) * 3.0 +
      (h.reply_count ?? 0) * 1.5,
  );

  const intensity =
    activityScore === 0
      ? 0
      : activityScore <= percentile(scores, 25)
        ? 1
        : activityScore <= percentile(scores, 50)
          ? 2
          : activityScore <= percentile(scores, 75)
            ? 3
            : 4;

  await ActivityLog.updateOne(
    { project_id: projectId, date },
    { $set: { intensity } },
  );
}

function percentile(arr: number[], p: number): number {
  if (arr.length === 0) return 0;
  const sorted = [...arr].sort((a, b) => a - b);
  const idx = (p / 100) * (sorted.length - 1);
  const lower = Math.floor(idx);
  const upper = Math.ceil(idx);
  return sorted[lower] + (sorted[upper] - sorted[lower]) * (idx - lower);
}
