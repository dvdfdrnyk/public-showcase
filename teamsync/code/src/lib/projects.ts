import mongoose from 'mongoose';
import Project from '@/models/Project';
import ActivityLog from '@/models/ActivityLog';
import { isUrlSegment } from '@/lib/limits';

/**
 * Resolve a project by its human-readable slug OR its raw ObjectId (v2.0.4 slug
 * URLs — both forms are accepted during and after the transition). Slug is tried
 * FIRST because that is what internal links now emit; the `_id` fallback keeps
 * old bookmarks / notification deep-links working. The ObjectId cast is guarded
 * by `isValid` so an arbitrary non-slug string can never throw a CastError — it
 * simply resolves to `null`. Returns a lean plain object (callers serialize it).
 */
export async function resolveProjectByIdOrSlug(idOrSlug: string) {
  // The URL allowlist's rule for a project reference (lib/limits.ts): a slug
  // of lowercase letters, digits and hyphens, or a 24-hex id. Anything else
  // names no project and reaches no query.
  if (!idOrSlug || !isUrlSegment('projectRef', idOrSlug)) return null;
  const bySlug = await Project.findOne({ slug: idOrSlug }).lean();
  if (bySlug) return bySlug;
  if (mongoose.isObjectIdOrHexString(idOrSlug)) {
    return Project.findById(idOrSlug).lean();
  }
  return null;
}

export async function getActivitySortedProjects(filter: Record<string, unknown>) {
  const sevenDaysAgo = new Date();
  sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
  const sevenDaysAgoStr = sevenDaysAgo.toISOString().split('T')[0];
  const sevenDaysAgoDate = sevenDaysAgo;

  // For sparkline: fetch last 7 days intensity values (default window).
  // Client fetches extended data separately when user switches to 90d/1y window.

  return Project.aggregate([
    { $match: filter },
    // Single correlated lookup: the last-7-days activity slice (indexed on
    // {project_id, date}). Drives activity_score, sparkline_data, and the
    // sort_tier active-vs-dormant split.
    //
    // The former SECOND lookup — an all-time `$count` of activity_logs — has been
    // removed. It fed ONLY the sort_tier "brand new" (tier 0) branch, which is
    // reached only when created_at is within the last 7 days. For a project
    // created in the last 7 days every activity_log necessarily has a date inside
    // the 7-day window (a log can't predate its project), so "zero all-time logs"
    // is exactly "recent_activity is empty". We therefore derive the tier-0 test
    // from `$size(recent_activity)` and skip a second correlated subquery per
    // project. (The only inputs that could diverge are corrupt logs back-dated
    // before their project's creation — which shouldn't exist; treating such a
    // project as "new" is the more sensible reading anyway.)
    {
      $lookup: {
        // The model's real collection name. The literal 'activity_logs' used here
        // before never matched Mongoose's default ('activitylogs'), so the lookup
        // always came back empty: no sparklines and no active-first sort.
        from: ActivityLog.collection.name,
        let: { projectId: '$_id' },
        pipeline: [
          {
            $match: {
              $expr: { $eq: ['$project_id', '$$projectId'] },
              date: { $gte: sevenDaysAgoStr },
            },
          },
          { $project: { date: 1, intensity: 1, total_changes: 1, manual_updates_count: 1, reply_count: 1, _id: 0 } },
          { $sort: { date: 1 } },
        ],
        as: 'recent_activity',
      },
    },
    {
      $addFields: {
        activity_score: {
          $sum: {
            $map: {
              input: '$recent_activity',
              as: 'log',
              in: {
                $add: [
                  { $multiply: ['$$log.total_changes', 1] },
                  { $multiply: [{ $ifNull: ['$$log.manual_updates_count', 0] }, 3] },
                  { $multiply: [{ $ifNull: ['$$log.reply_count', 0] }, 1.5] },
                ],
              },
            },
          },
        },
        // sparkline_data: array of intensity values for last 7 days (ordered oldest->newest)
        sparkline_data: {
          $map: {
            input: '$recent_activity',
            as: 'log',
            in: { $ifNull: ['$$log.intensity', 0] },
          },
        },
      },
    },
    // sort_tier reads activity_score, so it needs its own stage: fields set in
    // one $addFields stage can't see each other (in a single stage every
    // project read as score 0 and landed in tier 2, "dormant").
    {
      $addFields: {
        // sort_tier:
        //   0 = new (created < 7 days ago AND no recent activity logs — equivalent
        //       to "no all-time logs" for a <7-day-old project; see lookup note)
        //   1 = active (has recent activity_score > 0)
        //   2 = dormant (has logs but no recent activity, OR an older project)
        sort_tier: {
          $cond: [
            {
              $and: [
                { $gte: ['$created_at', sevenDaysAgoDate] },
                { $eq: [{ $size: '$recent_activity' }, 0] },
              ],
            },
            0,
            {
              $cond: [
                { $gt: ['$activity_score', 0] },
                1,
                2,
              ],
            },
          ],
        },
      },
    },
    // Server-side sort: tier ascending (0->2), score descending within tier, title alphabetical
    { $sort: { sort_tier: 1, activity_score: -1, title: 1 } },
    // Drop the lookup scratch array from the response
    { $project: { recent_activity: 0 } },
  ]);
}
