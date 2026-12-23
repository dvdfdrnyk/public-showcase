import mongoose from 'mongoose';
import { connectDB } from '@/lib/db';
import Project from '@/models/Project';
import Update from '@/models/Update';
import ActivityLog from '@/models/ActivityLog';
import { detectGitChanges, FileChange } from './utils/git-detection';
import { detectLocalChanges } from './utils/local-detection';
import { clampSynopsis, generateSynopsis } from './utils/synopsis';
import { readChangelogNarrative } from './utils/changelog-ingest';
import { triggerAutoThreadCreatedNotifications } from '@/lib/notifications';
import { recalculateIntensity } from '@/lib/recalculateIntensity';
import { addProjectContributor } from '@/lib/contributors';

// Sentinel "system" actor for notification attribution — no real account has this ID
const SYSTEM_ACTOR_ID = new mongoose.Types.ObjectId('000000000000000000000000');

const FALLBACK_SYNOPSIS = 'Auto-generated — synopsis unavailable.';

/**
 * Phase 15 Plan 15-03 T03-2: optional `{dryRun}` argument.
 *
 * When `dryRun: true`, all external side effects are skipped (no Update insert,
 * no notifications, no contributor adds, no intensity recalc). Detection scans
 * still run + log what WOULD have happened so the admin's Dry Run button (Plan
 * 15-07) gives a visible execution preview. AuditLog entries for the cron run
 * are written by scheduler.ts (cron-driven) or /api/admin/cron-fire (manual);
 * this function does NOT emit them itself (lane separation per D-09).
 */
export async function runAutoDetect(options?: { dryRun?: boolean }): Promise<void> {
  const dryRun = options?.dryRun ?? false;
  await connectDB();
  const today = new Date().toISOString().slice(0, 10);

  const projects = await Project.find({
    status: 'active',
    tracking_mode: { $in: ['auto', 'hybrid'] },
  }).lean();

  console.log(`[auto-detect] ${dryRun ? 'DRY_RUN: ' : ''}Scanning ${projects.length} auto/hybrid projects`);

  // Bounded parallelism: process up to CONCURRENCY projects at a time. Each
  // project hits Atlas + (for git paths) GitHub, so an unbounded Promise.all over
  // every project would hammer both — the cap keeps that pressure constant
  // regardless of how many auto/hybrid projects exist. Implemented with a plain
  // shared-cursor worker pool (no new deps): CONCURRENCY workers pull the next
  // index off `cursor` until the list is drained.
  //
  // Error isolation is preserved exactly as the prior serial loop: the per-project
  // try/catch lives inside the worker, so one project throwing logs + continues
  // without aborting the others (a rejected processProject never escapes a worker,
  // so the Promise.all over workers never short-circuits).
  const CONCURRENCY = 5;
  let cursor = 0;
  async function worker(): Promise<void> {
    while (cursor < projects.length) {
      const index = cursor++;
      const project = projects[index];
      try {
        await processProject(project, today, dryRun);
      } catch (err) {
        console.error(
          `[auto-detect] Failed project ${project._id}:`,
          err instanceof Error ? err.message : err,
        );
        // continue to next project
      }
    }
  }
  const workerCount = Math.min(CONCURRENCY, projects.length);
  await Promise.all(Array.from({ length: workerCount }, () => worker()));

  console.log(`[auto-detect] ${dryRun ? 'DRY_RUN ' : ''}Complete`);
}

async function processProject(
  project: Awaited<ReturnType<typeof Project.find>>[number],
  today: string,
  dryRun: boolean,
): Promise<void> {
  const allFileChanges: FileChange[] = [];

  for (const pathEntry of project.paths) {
    const changes =
      pathEntry.type === 'git'
        ? await detectGitChanges(pathEntry.path, pathEntry.branch)
        : await detectLocalChanges(project._id.toString(), pathEntry.path);
    allFileChanges.push(...changes);
  }

  if (allFileChanges.length === 0) {
    console.log(`[auto-detect] No changes for project ${project.title} — skipping`);
    return;
  }

  // Contributor IDs for activity log (deduplicated)
  const contributorIds = [
    ...new Set(allFileChanges.filter((c) => c.contributor_id).map((c) => c.contributor_id!)),
  ];
  const contributorNames = [
    ...new Set(allFileChanges.filter((c) => c.contributor_name).map((c) => c.contributor_name!)),
  ];

  // Synopsis source precedence (E-11 Phase 4, SPEC §4.6):
  //   1. The developer's committed changelog narrative under
  //      <repoPath>/.teamsync/changelog/ (authored by /teamsync:changelog). This
  //      is the E-11 loop closing: no server-side ANTHROPIC key required.
  //   2. Else generateSynopsis() (backward-compat; only returns non-null when
  //      ANTHROPIC_API_KEY is set — a no-op in prod).
  //   3. Else the generic FALLBACK_SYNOPSIS.
  //
  // Multi-path projects: read the changelog from each git path and use the FIRST
  // non-empty narrative (paths are ordered; the first configured git checkout
  // with a changelog wins — keep it simple, no merging across paths).
  let changelogNarrative: string | null = null;
  for (const pathEntry of project.paths) {
    if (pathEntry.type !== 'git') continue;
    changelogNarrative = readChangelogNarrative(pathEntry.path);
    if (changelogNarrative) break;
  }

  let synopsis: string;
  let hasFallback: boolean;
  let synopsisSource: 'changelog' | 'ai' | 'fallback';
  if (changelogNarrative) {
    // A committed changelog can be any length: the stored synopsis is cut to
    // TEXT.synopsis (an AI synopsis already is, in generateSynopsis).
    synopsis = clampSynopsis(changelogNarrative);
    hasFallback = false;
    synopsisSource = 'changelog';
  } else {
    // Generate synopsis (may return null when no API key / on API failure). In
    // dry-run we still call it since it's the most useful preview signal — admin
    // wants to see what would have been written. Only invoked when there is no
    // committed changelog, so no wasted API call when the changelog is present.
    const synopsisText = await generateSynopsis(project.title, allFileChanges, contributorNames);
    if (synopsisText !== null) {
      synopsis = synopsisText;
      hasFallback = false;
      synopsisSource = 'ai';
    } else {
      synopsis = FALLBACK_SYNOPSIS;
      hasFallback = true;
      synopsisSource = 'fallback';
    }
  }

  // DRY-RUN: log what would happen + skip ALL DB mutations + notifications.
  if (dryRun) {
    console.log(
      `[auto-detect] DRY_RUN: would create Update for project ${project.title} with ${allFileChanges.length} file changes (synopsis source: ${synopsisSource})`,
    );
    return;
  }

  // Create the auto-thread
  const thread = await Update.create({
    project_id: project._id,
    date: today,
    source: 'auto',
    author_id: null,
    authorship: {
      origin: 'auto',
      modified_by: null,
      modified_at: null,
      edit_count: 0,
    },
    synopsis,
    synopsis_format: 'markdown',
    body: '',
    file_changes: allFileChanges.map((c) => ({
      path: c.path,
      action: c.action,
      lines_changed: c.lines_changed,
      contributor_id: c.contributor_id ? new mongoose.Types.ObjectId(c.contributor_id) : null,
    })),
    contributors: contributorIds.map((id) => new mongoose.Types.ObjectId(id)),
    synopsis_fallback: hasFallback,
    last_synopsis_attempt_at: null,
    is_pinned: false,
  });

  console.log(
    `[auto-detect] Created thread ${thread._id} for project ${project.title} (synopsis source: ${synopsisSource})`,
  );

  // Upsert activity log — increment auto_updates_count, not manual_updates_count
  await ActivityLog.updateOne(
    { project_id: project._id, date: today },
    {
      $inc: {
        auto_updates_count: 1,
        total_changes: allFileChanges.length,
      },
      $addToSet: {
        contributors: { $each: contributorIds.map((id) => new mongoose.Types.ObjectId(id)) },
      },
      $setOnInsert: {
        manual_updates_count: 0,
        reply_count: 0,
        lines_added: 0,
        lines_removed: 0,
      },
    },
    { upsert: true },
  );

  if (contributorIds.length > 0) {
    await addProjectContributor(project._id, contributorIds.map((id) => new mongoose.Types.ObjectId(id)));
  }
  await recalculateIntensity(project._id.toString(), today);

  // Fire auto_thread_created notifications
  await triggerAutoThreadCreatedNotifications(
    project._id as mongoose.Types.ObjectId,
    SYSTEM_ACTOR_ID,
    thread._id as mongoose.Types.ObjectId,
    project.title,
    synopsis,
  );
}
