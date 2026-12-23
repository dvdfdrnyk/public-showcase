import { NextResponse } from 'next/server';
import mongoose from 'mongoose';
import { withAuth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import ActivityLog from '@/models/ActivityLog';

export const GET = withAuth(async (req, context) => {
  const { id: projectId } = await context.params;
  const { searchParams } = new URL(req.url);
  const requested = parseInt(searchParams.get('days') ?? '90', 10);
  // A non-number (?days=abc) falls back to the default instead of a RangeError.
  const days = Math.max(1, Math.min(365, Number.isFinite(requested) ? requested : 90));
  if (!mongoose.isObjectIdOrHexString(projectId)) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }

  await connectDB();

  // Use UTC date arithmetic throughout to avoid timezone drift between
  // date string computation (toISOString) and local setHours(0,0,0,0)
  const nowUtc = new Date();
  const todayUtcMs = Date.UTC(nowUtc.getUTCFullYear(), nowUtc.getUTCMonth(), nowUtc.getUTCDate());
  const startUtcMs = todayUtcMs - (days - 1) * 86400000;
  const startStr = new Date(startUtcMs).toISOString().slice(0, 10);

  const logs = await ActivityLog.find(
    { project_id: projectId, date: { $gte: startStr } },
    { date: 1, intensity: 1, _id: 0 },
  )
    .sort({ date: 1 })
    .lean();

  // Build complete date range with gaps filled as intensity 0
  const logMap = new Map(logs.map((l) => [l.date, l.intensity ?? 0]));
  const result: { date: string; intensity: number }[] = [];

  for (let i = 0; i < days; i++) {
    const dateStr = new Date(startUtcMs + i * 86400000).toISOString().slice(0, 10);
    result.push({ date: dateStr, intensity: logMap.get(dateStr) ?? 0 });
  }

  // Cache-Control: `private` (auth-gated; keep off any shared/CDN cache) with a
  // 60s window — this is a backward-looking daily-intensity heatmap keyed by
  // project id + `days` (both in the URL). Only today's bucket can change within
  // a cron interval, so a 60s private cache meaningfully cuts repeat heatmap
  // fetches on navigation without showing stale history. `must-revalidate`
  // refetches once stale rather than serving an expired heatmap.
  return NextResponse.json(
    { activity: result },
    { headers: { 'Cache-Control': 'private, max-age=60, must-revalidate' } },
  );
});
