import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth';
import { noStore } from '@/lib/no-store';
import { connectDB } from '@/lib/db';
import Update from '@/models/Update';
import Project from '@/models/Project';
import Notification from '@/models/Notification';
import { isRealDate } from '@/lib/limits';

export const GET = noStore(withAuth(async (req, _context, user) => {
  await connectDB();

  const url = new URL(req.url);
  const dateParam = url.searchParams.get('date');
  // A real calendar date (YYYY-MM-DD within RANGE.year): it filters the
  // threads and is echoed back in the response.
  if (dateParam !== null && !isRealDate(dateParam)) {
    return NextResponse.json({ error: 'invalid_date' }, { status: 400 });
  }
  const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  const queryDate = dateParam ?? yesterday;

  const currentUserId = user._id.toString();
  const followedEntries = user.followed_projects ?? [];
  const followedProjectIds = followedEntries.map((fp) => fp.project_id);

  if (followedProjectIds.length === 0) {
    return NextResponse.json({
      current_user_id: currentUserId,
      date: queryDate,
      nextRunTime: process.env.CRON_DIGEST_TIME ?? '09:00',
      lastRanAt: null,
      projects: [],
      all_followed: [],
    });
  }

  // Fetch titles for ALL followed projects (for the management section)
  const allFollowedProjects = await Project.find(
    { _id: { $in: followedProjectIds } },
    { title: 1 },
  ).lean();
  const allProjectTitleMap = new Map(allFollowedProjects.map((p) => [p._id.toString(), p.title]));

  const allFollowed = followedEntries.map((fp) => ({
    project_id: fp.project_id.toString(),
    project_title: allProjectTitleMap.get(fp.project_id.toString()) ?? 'Unknown project',
    notify_on: fp.notify_on,
  }));

  // Find last digest_ready notification for this user (most recent)
  const lastDigestNotif = await Notification.findOne(
    { recipient_id: user._id, type: 'digest_ready' },
    { created_at: 1 },
    { sort: { created_at: -1 } },
  ).lean();

  // Fetch threads for followed projects on the queried date
  const threads = await Update.find(
    { project_id: { $in: followedProjectIds }, date: queryDate },
    { project_id: 1, synopsis: 1, source: 1, synopsis_fallback: 1, created_at: 1 },
  ).lean();

  if (threads.length === 0) {
    return NextResponse.json({
      current_user_id: currentUserId,
      date: queryDate,
      nextRunTime: process.env.CRON_DIGEST_TIME ?? '09:00',
      lastRanAt: lastDigestNotif?.created_at?.toISOString() ?? null,
      projects: [],
      all_followed: allFollowed,
    });
  }

  // Group threads by project
  const grouped = new Map<string, typeof threads>();
  for (const thread of threads) {
    const pid = thread.project_id.toString();
    if (!grouped.has(pid)) grouped.set(pid, []);
    grouped.get(pid)!.push(thread);
  }

  const projectGroups = Array.from(grouped.entries()).map(([pid, projectThreads]) => ({
    project_id: pid,
    project_title: allProjectTitleMap.get(pid) ?? 'Unknown project',
    threads: projectThreads.map((t) => ({
      _id: t._id.toString(),
      synopsis: t.synopsis,
      source: t.source,
      synopsis_fallback: t.synopsis_fallback ?? false,
      created_at: t.created_at.toISOString(),
    })),
  }));

  return NextResponse.json({
    current_user_id: currentUserId,
    date: queryDate,
    nextRunTime: process.env.CRON_DIGEST_TIME ?? '09:00',
    lastRanAt: lastDigestNotif?.created_at?.toISOString() ?? null,
    projects: projectGroups,
    all_followed: allFollowed,
  });
}));
