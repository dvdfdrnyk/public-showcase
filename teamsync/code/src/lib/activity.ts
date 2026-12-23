import ActivityLog from '@/models/ActivityLog';

/**
 * Activity-heatmap series for a project over the last `days` days, with missing
 * days filled as intensity 0. Mirrors GET /api/projects/[id]/activity so a
 * Server Component can build the project-detail ACTIVITY heartbeat directly
 * instead of over loopback HTTP.
 *
 * UTC date arithmetic throughout (matches the route) to avoid timezone drift
 * between the date-string computation and the gap-fill loop. Caller must have an
 * open DB connection (e.g. via a prior `getAuthedUser()`).
 */
export async function getActivitySeries(
  projectId: string,
  days = 90,
): Promise<{ date: string; intensity: number }[]> {
  const clampedDays = Math.max(1, Math.min(365, days));

  const nowUtc = new Date();
  const todayUtcMs = Date.UTC(nowUtc.getUTCFullYear(), nowUtc.getUTCMonth(), nowUtc.getUTCDate());
  const startUtcMs = todayUtcMs - (clampedDays - 1) * 86400000;
  const startStr = new Date(startUtcMs).toISOString().slice(0, 10);

  const logs = await ActivityLog.find(
    { project_id: projectId, date: { $gte: startStr } },
    { date: 1, intensity: 1, _id: 0 },
  )
    .sort({ date: 1 })
    .lean();

  // Build the complete date range with gaps filled as intensity 0.
  const logMap = new Map(logs.map((l) => [l.date, l.intensity ?? 0]));
  const result: { date: string; intensity: number }[] = [];
  for (let i = 0; i < clampedDays; i++) {
    const dateStr = new Date(startUtcMs + i * 86400000).toISOString().slice(0, 10);
    result.push({ date: dateStr, intensity: logMap.get(dateStr) ?? 0 });
  }
  return result;
}
