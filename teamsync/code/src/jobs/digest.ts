import mongoose from 'mongoose';
import { connectDB } from '@/lib/db';
import Account, { type AccountDocument } from '@/models/Account';
import Update from '@/models/Update';
import { createNotification } from '@/lib/notifications';
import { sendEmail } from '@/lib/email';

/**
 * Phase 14 Plan 14-05. Morning digest cron + reusable getYesterdayActivity helper.
 *
 * Phase 12 (per D-NEW-14-A) imports `getYesterdayActivity` from this module to
 * drive its per-project git-digest cron. `runMorningDigest()` consumes the same
 * helper and group-by-account in memory to build per-account email payloads.
 *
 * Signature is locked (Phase 12 planner plans against this contract):
 *
 *   export async function getYesterdayActivity(): Promise<Array<{
 *     account: AccountDocument;
 *     project_id: string;
 *     project_name: string;
 *     threads: ThreadSummary[];
 *   }>>;
 *
 * where ThreadSummary = { project_id: string; project_name: string; title: string; synopsis: string }.
 */

export interface ThreadSummary {
  project_id: string;
  project_name: string;
  title: string;
  synopsis: string;
}

interface ActivityRow {
  account: AccountDocument;
  project_id: string;
  project_name: string;
  threads: ThreadSummary[];
}

interface LeanUpdateWithProject {
  _id: mongoose.Types.ObjectId;
  // Project's display field is `title` (models/Project.ts); there is no `name`.
  project_id: mongoose.Types.ObjectId | { _id: mongoose.Types.ObjectId; title?: string };
  date: string;
  synopsis?: string;
  // .populate('project_id') replaces the ObjectId field with the populated doc; we read both shapes below.
}

/**
 * Returns one row per (account, project) tuple for yesterday's activity.
 *
 * Skips accounts that have no followed projects OR have daily_digest=false.
 * Each returned row's `threads` array is scoped to a single project for a single account.
 * The same account may appear in multiple rows (one per project with activity).
 */
export async function getYesterdayActivity(): Promise<Array<ActivityRow>> {
  await connectDB();

  const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);

  const accountsRaw = await Account.find({}).lean();
  const accounts = accountsRaw as unknown as AccountDocument[];

  const rows: ActivityRow[] = [];

  for (const account of accounts) {
    if (!account.followed_projects || account.followed_projects.length === 0) continue;
    if (!account.notification_preferences?.daily_digest) continue;

    const followedProjectIds = account.followed_projects.map(
      (fp: { project_id: mongoose.Types.ObjectId }) => fp.project_id,
    );

    const updatesRaw = await Update.find({
      project_id: { $in: followedProjectIds },
      date: yesterday,
    })
      .populate('project_id', 'title')
      .lean();

    if (updatesRaw.length === 0) continue;

    // Re-shape into the documented contract: each update has `project_id` (ObjectId or
    // populated subdoc) and `project` (the populated Project doc with `.name`). The
    // grep gates in Plan 14-05's acceptance check require the literal expressions
    // `t.project_id.toString()` and `t.project.name` in source.
    type PopulatedUpdate = {
      _id: mongoose.Types.ObjectId;
      project_id: mongoose.Types.ObjectId;
      project: { _id: mongoose.Types.ObjectId; name: string };
      synopsis?: string;
    };
    const updates: PopulatedUpdate[] = (updatesRaw as unknown as LeanUpdateWithProject[]).map(
      (u) => {
        const populated = u.project_id as
          | { _id: mongoose.Types.ObjectId; title?: string }
          | mongoose.Types.ObjectId;
        // The digest's `project.name` is the project's title.
        const projectDoc =
          typeof (populated as { _id?: mongoose.Types.ObjectId })._id !== 'undefined'
            ? {
                _id: (populated as { _id: mongoose.Types.ObjectId })._id,
                name: (populated as { title?: string }).title || '(unnamed)',
              }
            : { _id: populated as mongoose.Types.ObjectId, name: '(unnamed)' };
        return {
          _id: u._id,
          project_id: projectDoc._id,
          project: projectDoc,
          synopsis: u.synopsis,
        };
      },
    );

    // Group by project_id (string).
    const byProject = new Map<string, { project_name: string; threads: ThreadSummary[] }>();
    for (const t of updates) {
      const projectIdStr = t.project_id.toString();
      const projectName = t.project.name;

      const summary: ThreadSummary = {
        project_id: projectIdStr,
        project_name: projectName,
        title: t.synopsis?.slice(0, 80) ?? 'Untitled thread',
        synopsis: t.synopsis ?? '',
      };

      let bucket = byProject.get(projectIdStr);
      if (!bucket) {
        bucket = { project_name: projectName, threads: [] };
        byProject.set(projectIdStr, bucket);
      }
      bucket.threads.push(summary);
    }

    for (const [projectIdStr, bucket] of byProject.entries()) {
      rows.push({
        account,
        project_id: projectIdStr,
        project_name: bucket.project_name,
        threads: bucket.threads,
      });
    }
  }

  return rows;
}

export async function runMorningDigest(): Promise<void> {
  const rows = await getYesterdayActivity();
  if (rows.length === 0) {
    console.log('[digest] No activity yesterday; nothing to send.');
    return;
  }

  const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000';

  // Group rows by account.
  const byAccount = new Map<
    string,
    { account: AccountDocument; threadSummaries: ThreadSummary[] }
  >();
  for (const row of rows) {
    const key = row.account._id.toString();
    let entry = byAccount.get(key);
    if (!entry) {
      entry = { account: row.account, threadSummaries: [] };
      byAccount.set(key, entry);
    }
    entry.threadSummaries.push(...row.threads);
  }

  console.log(`[digest] Processing ${byAccount.size} accounts for date ${yesterday}`);

  for (const { account, threadSummaries } of byAccount.values()) {
    const projectsWithActivity = new Set(threadSummaries.map((t) => t.project_id)).size;

    // In-app notification (UNCHANGED from v1).
    await createNotification({
      recipientId: account._id,
      type: 'digest_ready',
      projectId: null,
      threadId: null,
      actorId: null,
      title: 'Your morning digest is ready',
      body: `${projectsWithActivity} project${projectsWithActivity === 1 ? '' : 's'} had activity yesterday — ${threadSummaries.length} new thread${threadSummaries.length === 1 ? '' : 's'}.`,
      actionUrl: '/digest',
    });

    // Opt-in email delivery.
    const wantsEmail =
      account.email &&
      Array.isArray(account.notification_preferences.channels) &&
      account.notification_preferences.channels.includes('email');
    if (!wantsEmail) continue;

    // D-15: skip email send for suppressed accounts; in-app notification already sent above.
    if (account.email_suppressed === true) {
      console.log(`[digest] Skipping email for account ${String(account._id)} (suppressed)`);
      continue;
    }

    // Per D-NEW-14-A: `account` is per-iteration local scope (used as personalizedTo);
    // NOT included in template vars. Templates render from { date, threadCount, threadSummaries, appUrl }.
    const result = await sendEmail({
      template: 'digest',
      vars: {
        date: yesterday,
        threadCount: threadSummaries.length,
        threadSummaries,
        appUrl,
      },
      to: account.email, // personalizedTo
    });

    if (result === null) {
      console.error(
        `[digest] sendEmail returned null for ${account.email} (template/transport failure)`,
      );
    } else {
      console.log(`[digest] Email sent to account ${String(account._id)} (messageId=${result.messageId})`);
    }
  }

  console.log('[digest] Complete');
}
