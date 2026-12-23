import mongoose from 'mongoose';
import { renderTemplate } from '@/lib/email/templates/loader';
import { getYesterdayActivity, type ThreadSummary } from '@/jobs/digest';
import { commitAndPush, TEAM_SYNC_BOT_AUTHOR } from '@/lib/github/write';
import { getInstallationOctokit } from '@/lib/github-app';
import { recordAudit } from '@/lib/audit';
import { connectDB } from '@/lib/db';
import Project, { type ProjectDocument } from '@/models/Project';
import { SYSTEM_ACTOR_ID } from '@/models/AuditLog';
import type { AccountDocument } from '@/models/Account';

/**
 * Phase 12 Plan 12-05 (D-NEW-12-B) — per-project git-digest cron path.
 *
 * Phase 12 OWNS this entry point. Phase 14's `digest.ts` is NOT modified — the
 * email digest path and the git digest path share helpers (`getYesterdayActivity`
 * + `renderTemplate`) but live in separate files.
 *
 * Phase 14 LOCKED contracts consumed here:
 *   - `renderTemplate(name, vars, variant): string` from `@/lib/email/templates/loader`
 *     (Plan 14-02; reuses Phase 14's `digest.hbs` Handlebars template).
 *   - `getYesterdayActivity(): Promise<Array<{account, project_id, project_name, threads}>>`
 *     from `@/jobs/digest` (Plan 14-05).
 *
 * Plan 12-01 LOCKED contracts consumed here:
 *   - `commitAndPush({owner, name, path, content, message, branch?, sha?, octokit, account})`
 *     returns `{commit_sha, content_sha}` and emits its own `git_commit_pushed` audit row
 *     (D-22) at the lib boundary in addition to the `digest_committed` audit emitted here.
 *   - `TEAM_SYNC_BOT_AUTHOR` — the App-bot identity. Bot authorship surfaces via the
 *     installation Octokit (`getInstallationOctokit()`); the constant is exposed for
 *     downstream verification + audit metadata.
 *
 * **Signature reconciliation (12-05 vs plan doc):**
 *   The plan stub passed `author: TEAM_SYNC_BOT_AUTHOR` + `account_id: 'system-bot'`
 *   to `commitAndPush`. Main's actual `commitAndPush` does NOT accept `author` (bot
 *   identity is conferred by the installation Octokit) and requires a real
 *   `account: AccountDocument` for audit attribution. We bridge this by:
 *     (a) Constructing a synthetic AccountDocument bearing `SYSTEM_ACTOR_ID` as `_id`
 *         for the per-call audit attribution. The audit row downstream consumers care
 *         about is `digest_committed` (D-22), which we emit explicitly here.
 *     (b) Sourcing the Octokit from `getInstallationOctokit()` so the GitHub-side
 *         commit author surfaces as the App-bot identity (matches RESEARCH Q11 +
 *         RESEARCH Q14 + D-07; signing is conferred by GitHub Apps' GPG infrastructure
 *         per Phase 10 D-16).
 *     (c) Importing `TEAM_SYNC_BOT_AUTHOR` so the audit metadata + the test surface
 *         can verify the bot identity contract.
 *
 *   The `commitAndPush` lib also internally emits a `git_commit_pushed` audit row.
 *   This means a successful digest commit produces TWO audit rows:
 *     1. `git_commit_pushed` (auto, by commitAndPush — D-22)
 *     2. `digest_committed` (explicit, by this module — D-22)
 *   Both are tagged with the bot's SYSTEM_ACTOR_ID. Downstream queries can join on
 *   `repo` + `target_path` + `timestamp` to pair them when needed.
 *
 * Cron registration: scheduled in `@/jobs/scheduler` AFTER `runMorningDigest` (D-21).
 * Both invocations are wrapped in independent try/catch at the scheduler level so a
 * failure in either path doesn't block the other.
 */

// ─────────────────────────────────────────────────────────────────────────────
// Internal helpers
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Returns YYYY-MM-DD for yesterday (UTC). Matches Phase 14's `runMorningDigest`
 * date computation so the email digest and the git digest share the same date key.
 */
function yesterday(): string {
  return new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
}

/**
 * Identity for YYYY-MM-DD strings; provided as a named helper for clarity in
 * commit messages and file paths (RESEARCH Q16 naming).
 */
function formatDate(d: string): string {
  return d;
}

/**
 * Classify caught errors into the schema-allowed `digest_skip_reason` enum
 * (D-22). Returns undefined for un-classified errors — `recordAudit` will then
 * omit the field instead of writing an invalid value.
 */
function classifyDigestError(err: unknown): 'rate_limited' | 'permission_denied' | undefined {
  if (!err || typeof err !== 'object') return undefined;
  const e = err as { status?: number; name?: string };
  if (e.status === 429 || e.name === 'RateLimitError') return 'rate_limited';
  if (e.status === 403) return 'permission_denied';
  return undefined;
}

/**
 * Build a synthetic AccountDocument for bot-driven `recordAudit` attribution.
 * Holds the SYSTEM_ACTOR_ID sentinel as `_id` (matches Phase 10 D-NEW-8 +
 * Phase 14's pattern for system-originated rows). Only the `_id` field is
 * consulted by `commitAndPush` / `recordAudit`; the remainder is a structural
 * stub satisfying the AccountDocument shape for TypeScript.
 */
function makeBotAuditAccount(): AccountDocument {
  return {
    _id: new mongoose.Types.ObjectId(SYSTEM_ACTOR_ID),
  } as unknown as AccountDocument;
}

// ─────────────────────────────────────────────────────────────────────────────
// commitDigestsToGit — main entry point
// ─────────────────────────────────────────────────────────────────────────────

/**
 * D-NEW-12-B entry point: per-project git-digest cron.
 *
 * Iterates each linked-repo project, computes its yesterday activity from
 * Phase 14's `getYesterdayActivity()` helper, groups by project_id, and
 * commits `digests/YYYY-MM-DD.md` to each project's repo with the App-bot
 * identity. Skips projects with zero activity (D-19).
 *
 * Called by the cron scheduler AFTER `runMorningDigest()` per D-21. Wrapped
 * in an outer try/catch by the scheduler so failures here don't block the
 * email path (and vice versa).
 */
export async function commitDigestsToGit(): Promise<void> {
  await connectDB();
  const yesterdayDate = yesterday();

  // Phase 14 Plan 14-05 helper — flat list per (account, project) tuple.
  const activity = await getYesterdayActivity();

  // Group by project_id (Phase 14's helper returns one row per (account, project)
  // tuple). After grouping: one entry per project, with the union of threads
  // across every account that follows that project.
  const byProject = new Map<string, { project_name: string; threads: ThreadSummary[] }>();
  for (const { project_id, project_name, threads } of activity) {
    const existing = byProject.get(project_id);
    if (existing) {
      existing.threads.push(...threads);
    } else {
      byProject.set(project_id, { project_name, threads: [...threads] });
    }
  }

  // Per-project commit loop.
  for (const [project_id, { project_name, threads }] of byProject) {
    const digestPath = `digests/${formatDate(yesterdayDate)}.md`;

    // D-19 PER-PROJECT skip (MEDIUM-3 clarification): zero activity here means
    // THIS project has no threads, regardless of other projects' activity.
    if (threads.length === 0) {
      await recordAudit({
        account_id: SYSTEM_ACTOR_ID,
        action: 'digest_skipped_no_activity',
        target_path: digestPath,
        success: true,
        digest_skip_reason: 'zero_activity',
      });
      continue;
    }

    // Load the project document to access github_repos.
    let project: ProjectDocument | null;
    try {
      project = await Project.findById(project_id);
    } catch {
      project = null;
    }
    if (!project) continue; // defensive: project deleted between activity fetch and now

    // v1-project skip (no linked repo): no audit row, just skip — v1 projects
    // are out of scope for the git digest path entirely.
    if (!project.github_repos || project.github_repos.length === 0) continue;

    const repo = project.github_repos[0];
    const distinctProjects = new Set(threads.map(t => t.project_id)).size;
    const commitMessage = `chore(team-sync): daily digest ${formatDate(yesterdayDate)} — ${threads.length} threads across ${distinctProjects} project(s)`;

    // D-18 — render via Phase 14's locked Handlebars template. Template vars
    // match the digest.hbs surface ({date, threadCount, threadSummaries, appUrl})
    // — NOT the plan stub's {date, project_name, threads}.
    const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000';
    let md: string;
    try {
      md = renderTemplate(
        'digest',
        {
          date: yesterdayDate,
          threadCount: threads.length,
          threadSummaries: threads,
          appUrl,
          project_name, // available to future template revisions
        },
        'text',
      );
    } catch (err) {
      await recordAudit({
        account_id: SYSTEM_ACTOR_ID,
        action: 'digest_commit_failed',
        repo: { owner: repo.owner, name: repo.name },
        target_path: digestPath,
        success: false,
        error_message: `template render failed: ${(err as Error).message}`,
        commit_message: `template render failed: ${(err as Error).message}`,
      });
      continue;
    }

    try {
      const botOctokit = await getInstallationOctokit();
      const botAccount = makeBotAuditAccount();

      const result = await commitAndPush({
        owner: repo.owner,
        name: repo.name,
        path: digestPath,
        content: md,
        message: commitMessage,
        branch: repo.default_branch,
        sha: undefined, // create-new-file semantics; digests/YYYY-MM-DD.md is unique per day
        octokit: botOctokit, // bot identity (D-07 + RESEARCH Q11/Q14) — surfaces as TEAM_SYNC_BOT_AUTHOR on GitHub
        account: botAccount, // SYSTEM_ACTOR_ID sentinel for the commitAndPush git_commit_pushed audit
      });

      await recordAudit({
        account_id: SYSTEM_ACTOR_ID,
        action: 'digest_committed',
        repo: { owner: repo.owner, name: repo.name },
        target_path: digestPath,
        branch: repo.default_branch,
        sha: result.commit_sha,
        success: true,
        digest_project_count: distinctProjects,
        commit_message: commitMessage,
      });
    } catch (err) {
      const skipReason = classifyDigestError(err);
      const status = (err as { status?: number } | undefined)?.status;
      await recordAudit({
        account_id: SYSTEM_ACTOR_ID,
        action: 'digest_commit_failed',
        repo: { owner: repo.owner, name: repo.name },
        target_path: digestPath,
        branch: repo.default_branch,
        success: false,
        error_message: err instanceof Error ? err.message : String(err),
        commit_message: err instanceof Error ? err.message : String(err),
        ...(typeof status === 'number' ? { http_status: status } : {}),
        ...(skipReason ? { digest_skip_reason: skipReason } : {}),
      });
      // DO NOT re-throw — D-21 contract: per-project failures are logged, loop continues.
    }
  }
}

// Re-export the type for tests that want to construct mock thread summaries without
// importing from `@/jobs/digest` directly.
export type { ThreadSummary };

// Expose internal helpers for tests + the bot-author constant for downstream
// inspection. TEAM_SYNC_BOT_AUTHOR is re-exposed so callers can verify the bot
// identity contract without re-importing from `@/lib/github/write`.
export const _internals = {
  yesterday,
  formatDate,
  classifyDigestError,
  makeBotAuditAccount,
  TEAM_SYNC_BOT_AUTHOR,
};
