import { describe, it, expect, vi, beforeEach } from 'vitest';
import mongoose from 'mongoose';

/**
 * Plan 12-05 unit tests for `commitDigestsToGit` (per RESEARCH Q19).
 *
 * Mocks every external dependency so the per-project loop / grouping logic /
 * audit-emission contract can be exercised hermetically:
 *   - @/lib/db                          → connectDB (no-op)
 *   - @/jobs/digest                     → getYesterdayActivity (mocked rows)
 *   - @/lib/email/templates/loader      → renderTemplate (mocked body)
 *   - @/lib/github/write                → commitAndPush + TEAM_SYNC_BOT_AUTHOR
 *   - @/lib/github-app                  → getInstallationOctokit (returns stub)
 *   - @/lib/audit                       → recordAudit (mocked spy)
 *   - @/models/Project                  → Project.findById (mocked per id)
 *
 * D-NEW-12-B contract assertions:
 *   - 5 explicit `it(...)` tests (per acceptance criteria)
 *   - 5 `it.todo(...)` blocks under "UAT (manual — run during Plan 12-06)" describe
 *     (Task T5; appended at the bottom of this file)
 */

// ─────────────────────────────────────────────────────────────────────────────
// Mocks — vi.mock factories are hoisted; keep them self-contained.
// ─────────────────────────────────────────────────────────────────────────────

vi.mock('@/lib/db', () => ({ connectDB: vi.fn().mockResolvedValue(undefined) }));

vi.mock('@/jobs/digest', () => ({
  getYesterdayActivity: vi.fn(),
}));

vi.mock('@/lib/email/templates/loader', () => ({
  renderTemplate: vi.fn(),
}));

vi.mock('@/lib/github/write', () => ({
  commitAndPush: vi.fn(),
  TEAM_SYNC_BOT_AUTHOR: {
    name: 'team-sync',
    email: 'noreply@teamsync.example.com',
    githubLogin: 'teamsync-app[bot]',
  },
}));

vi.mock('@/lib/github-app', () => ({
  // Returning a tagged stub lets us assert the bot Octokit was the one passed in.
  getInstallationOctokit: vi.fn().mockResolvedValue({ __botOctokit: true }),
}));

vi.mock('@/lib/audit', () => ({
  recordAudit: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/models/Project', () => {
  const findById = vi.fn();
  return { default: { findById } };
});

vi.mock('@/models/AuditLog', () => ({
  SYSTEM_ACTOR_ID: '000000000000000000000000',
}));

import { getYesterdayActivity, type ThreadSummary } from '@/jobs/digest';
import { renderTemplate } from '@/lib/email/templates/loader';
import { commitAndPush } from '@/lib/github/write';
import { getInstallationOctokit } from '@/lib/github-app';
import { recordAudit } from '@/lib/audit';
import Project from '@/models/Project';

const mockGetYesterdayActivity = getYesterdayActivity as unknown as ReturnType<typeof vi.fn>;
const mockRenderTemplate = renderTemplate as unknown as ReturnType<typeof vi.fn>;
const mockCommitAndPush = commitAndPush as unknown as ReturnType<typeof vi.fn>;
const mockGetInstallationOctokit = getInstallationOctokit as unknown as ReturnType<typeof vi.fn>;
const mockRecordAudit = recordAudit as unknown as ReturnType<typeof vi.fn>;
const mockProjectFindById = (Project as unknown as { findById: ReturnType<typeof vi.fn> }).findById;

// ─────────────────────────────────────────────────────────────────────────────
// Test helpers
// ─────────────────────────────────────────────────────────────────────────────

function makeThreadSummary(project_id: string, project_name = 'Project A', title = 'thread title', synopsis = 'synopsis text'): ThreadSummary {
  return { project_id, project_name, title, synopsis };
}

function makeAccount() {
  return {
    _id: new mongoose.Types.ObjectId(),
  } as unknown as { _id: mongoose.Types.ObjectId };
}

function makeV2Project(github_repos = [{ owner: 'o', name: 'r', default_branch: 'main' }]) {
  return { github_repos };
}

function makeV1Project() {
  return { github_repos: [] };
}

// Deterministic yesterday date — matches the implementation's UTC slice.
function expectedYesterdayDate(): string {
  return new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
}

// ─────────────────────────────────────────────────────────────────────────────
// Tests
// ─────────────────────────────────────────────────────────────────────────────

describe('commitDigestsToGit', () => {
  let commitDigestsToGit: () => Promise<void>;

  beforeEach(async () => {
    vi.clearAllMocks();
    // Re-establish default stub behavior after clearAllMocks resets implementations.
    mockGetInstallationOctokit.mockResolvedValue({ __botOctokit: true });
    mockRecordAudit.mockResolvedValue(undefined);
    mockRenderTemplate.mockReturnValue('# rendered digest body\n');
    mockCommitAndPush.mockResolvedValue({ commit_sha: 'abc', content_sha: 'def' });

    const mod = await import('./digest-to-git');
    commitDigestsToGit = mod.commitDigestsToGit;
  });

  it('skips a project with zero activity and emits digest_skipped_no_activity audit (per-project D-19)', async () => {
    const account = makeAccount();
    mockGetYesterdayActivity.mockResolvedValue([
      { account, project_id: 'p1', project_name: 'P1', threads: [] },
    ]);
    // Project lookup should never happen for a zero-activity skip, but stub defensively.
    mockProjectFindById.mockResolvedValue(makeV2Project());

    await commitDigestsToGit();

    expect(mockCommitAndPush).toHaveBeenCalledTimes(0);
    expect(mockRecordAudit).toHaveBeenCalledTimes(1);
    const skipCall = mockRecordAudit.mock.calls[0][0];
    expect(skipCall.action).toBe('digest_skipped_no_activity');
    expect(skipCall.digest_skip_reason).toBe('zero_activity');
    expect(skipCall.target_path).toBe(`digests/${expectedYesterdayDate()}.md`);
    expect(skipCall.account_id).toBe('000000000000000000000000');
  });

  it('commits with bot Octokit + emits digest_committed audit on success (D-07 + D-20 + D-22)', async () => {
    const account = makeAccount();
    const t1 = makeThreadSummary('p1', 'P1', 'first thread', 'synopsis');
    const t2 = makeThreadSummary('p1', 'P1', 'second thread', 'synopsis');
    const t3 = makeThreadSummary('p1', 'P1', 'third thread', 'synopsis');
    mockGetYesterdayActivity.mockResolvedValue([
      { account, project_id: 'p1', project_name: 'P1', threads: [t1, t2, t3] },
    ]);
    mockProjectFindById.mockResolvedValue(makeV2Project([
      { owner: 'octo', name: 'repo1', default_branch: 'main' },
    ]));

    await commitDigestsToGit();

    expect(mockCommitAndPush).toHaveBeenCalledTimes(1);
    const callArgs = mockCommitAndPush.mock.calls[0][0];
    expect(callArgs.owner).toBe('octo');
    expect(callArgs.name).toBe('repo1');
    expect(callArgs.path).toBe(`digests/${expectedYesterdayDate()}.md`);
    expect(callArgs.branch).toBe('main');
    expect(callArgs.message).toBe(
      `chore(team-sync): daily digest ${expectedYesterdayDate()} — 3 threads across 1 project(s)`,
    );
    // Bot Octokit threaded through (D-07 + RESEARCH Q11/Q14)
    expect(callArgs.octokit).toEqual({ __botOctokit: true });
    // SYSTEM_ACTOR_ID account threaded through for the commitAndPush audit attribution.
    expect((callArgs.account._id as mongoose.Types.ObjectId).toString()).toBe(
      '000000000000000000000000',
    );

    // digest_committed audit emitted with the locked field set (D-22).
    const committedCall = mockRecordAudit.mock.calls.find(
      ([row]) => row.action === 'digest_committed',
    );
    expect(committedCall).toBeDefined();
    if (committedCall) {
      const audit = committedCall[0];
      expect(audit.action).toBe('digest_committed');
      expect(audit.digest_project_count).toBe(1);
      expect(audit.sha).toBe('abc');
      expect(audit.success).toBe(true);
      expect(audit.commit_message).toBe(
        `chore(team-sync): daily digest ${expectedYesterdayDate()} — 3 threads across 1 project(s)`,
      );
      expect(audit.account_id).toBe('000000000000000000000000');
    }
  });

  it('emits digest_commit_failed and CONTINUES loop when template render fails for one project (D-21 isolation)', async () => {
    const account = makeAccount();
    const tA = makeThreadSummary('pA');
    const tB = makeThreadSummary('pB');
    mockGetYesterdayActivity.mockResolvedValue([
      { account, project_id: 'pA', project_name: 'A', threads: [tA] },
      { account, project_id: 'pB', project_name: 'B', threads: [tB] },
    ]);
    mockProjectFindById.mockImplementation(async (id: string) => {
      if (id === 'pA' || id === 'pB') {
        return makeV2Project([{ owner: 'o', name: id, default_branch: 'main' }]);
      }
      return null;
    });
    // First render throws (pA fails); second succeeds (pB renders).
    mockRenderTemplate
      .mockImplementationOnce(() => {
        throw new Error('template explosion');
      })
      .mockImplementation(() => '# pB body\n');

    await commitDigestsToGit();

    // pA's commitAndPush is never called (template failed first); pB's IS called.
    expect(mockCommitAndPush).toHaveBeenCalledTimes(1);
    const pBCall = mockCommitAndPush.mock.calls[0][0];
    expect(pBCall.name).toBe('pB');

    // pA emits digest_commit_failed; pB emits digest_committed.
    const failedCall = mockRecordAudit.mock.calls.find(
      ([row]) => row.action === 'digest_commit_failed',
    );
    const committedCall = mockRecordAudit.mock.calls.find(
      ([row]) => row.action === 'digest_committed',
    );
    expect(failedCall).toBeDefined();
    expect(committedCall).toBeDefined();
    if (failedCall) {
      const row = failedCall[0];
      expect(row.repo.name).toBe('pA');
      expect(row.success).toBe(false);
      expect(row.error_message ?? row.commit_message).toContain('template');
    }
    if (committedCall) {
      const row = committedCall[0];
      expect(row.repo.name).toBe('pB');
      expect(row.success).toBe(true);
    }
  });

  it('classifies rate_limited errors and emits digest_skip_reason="rate_limited" on commit failure (D-22)', async () => {
    const account = makeAccount();
    const t = makeThreadSummary('p1', 'P1');
    mockGetYesterdayActivity.mockResolvedValue([
      { account, project_id: 'p1', project_name: 'P1', threads: [t] },
    ]);
    mockProjectFindById.mockResolvedValue(makeV2Project());
    // Simulate GitHub returning 429.
    const rateErr = Object.assign(new Error('rate limited'), {
      name: 'RateLimitError',
      status: 429,
    });
    mockCommitAndPush.mockRejectedValue(rateErr);

    await commitDigestsToGit();

    const failedCall = mockRecordAudit.mock.calls.find(
      ([row]) => row.action === 'digest_commit_failed',
    );
    expect(failedCall).toBeDefined();
    if (failedCall) {
      const row = failedCall[0];
      expect(row.digest_skip_reason).toBe('rate_limited');
      expect(row.http_status).toBe(429);
      expect(row.success).toBe(false);
    }
  });

  it('groups rows from multiple accounts under the same project_id and writes ONE commit per project (D-NEW-12-B MEDIUM-3 PER-PROJECT scoping)', async () => {
    const accountA = makeAccount();
    const accountB = makeAccount();
    const accountC = makeAccount();
    const accountD = makeAccount();

    const t1 = makeThreadSummary('pA', 'A', 't1', 'syn1');
    const t2 = makeThreadSummary('pA', 'A', 't2', 'syn2');
    const t3 = makeThreadSummary('pA', 'A', 't3', 'syn3');
    const t4 = makeThreadSummary('pC', 'C', 't4', 'syn4');

    mockGetYesterdayActivity.mockResolvedValue([
      { account: accountA, project_id: 'pA', project_name: 'A', threads: [t1, t2] },
      { account: accountA, project_id: 'pB', project_name: 'B', threads: [] }, // zero
      { account: accountB, project_id: 'pA', project_name: 'A', threads: [t3] }, // same project as accountA
      { account: accountC, project_id: 'pC', project_name: 'C', threads: [t4] },
      { account: accountD, project_id: 'pD', project_name: 'D', threads: [] }, // zero
    ]);

    mockProjectFindById.mockImplementation(async (id: string) => {
      if (id === 'pA') return makeV2Project([{ owner: 'o', name: 'a-repo', default_branch: 'main' }]);
      if (id === 'pB') return makeV1Project(); // v1-mode, no repo
      if (id === 'pC') return makeV2Project([{ owner: 'o', name: 'c-repo', default_branch: 'main' }]);
      return null; // pD never queried (zero activity short-circuit) but stay defensive
    });

    await commitDigestsToGit();

    // EXACTLY two commits (one for pA, one for pC); pB skipped (v1-mode), pD skipped (zero activity).
    expect(mockCommitAndPush).toHaveBeenCalledTimes(2);
    const repos = mockCommitAndPush.mock.calls.map(([args]) => args.name).sort();
    expect(repos).toEqual(['a-repo', 'c-repo']);

    // pA's commit message reflects the grouped thread count (t1 + t2 + t3 = 3).
    const pACall = mockCommitAndPush.mock.calls.find(([args]) => args.name === 'a-repo');
    expect(pACall).toBeDefined();
    if (pACall) {
      const args = pACall[0];
      expect(args.message).toContain('3 threads');
      // distinctProjects for pA = new Set([t1.project_id, t2.project_id, t3.project_id]).size = 1
      expect(args.message).toContain('1 project(s)');
    }

    // pC's commit message has 1 thread + 1 project.
    const pCCall = mockCommitAndPush.mock.calls.find(([args]) => args.name === 'c-repo');
    expect(pCCall).toBeDefined();
    if (pCCall) {
      const args = pCCall[0];
      expect(args.message).toContain('1 threads');
      expect(args.message).toContain('1 project(s)');
    }

    // Per-project skip audits: pB AND pD both emit digest_skipped_no_activity.
    // pB has post-group threads.length === 0 (no threads at all) so it hits the
    // zero-activity skip; pD is also zero. The pB row is "zero activity" semantically
    // because zero-skip fires BEFORE the v1-project check in the loop.
    const skipCalls = mockRecordAudit.mock.calls.filter(
      ([row]) => row.action === 'digest_skipped_no_activity',
    );
    expect(skipCalls.length).toBe(2);

    // Two digest_committed rows.
    const committedCalls = mockRecordAudit.mock.calls.filter(
      ([row]) => row.action === 'digest_committed',
    );
    expect(committedCalls.length).toBe(2);
    const pACommittedRow = committedCalls.find(([row]) => row.repo.name === 'a-repo');
    expect(pACommittedRow).toBeDefined();
    if (pACommittedRow) {
      expect(pACommittedRow[0].digest_project_count).toBe(1);
    }
  });

  // Integration-level scheduler tests live as `it.todo` placeholders below;
  // the scheduler.ts wiring is exercised by Plan 12-06 UAT scenarios.
  it.todo('scheduler invokes commitDigestsToGit AFTER runMorningDigest in a single cron tick (D-21)');
  it.todo('scheduler-level try/catch isolates runMorningDigest failure from commitDigestsToGit invocation (D-21 independent paths)');
});

// ─────────────────────────────────────────────────────────────────────────────
// UAT scenarios (Task T5) — manual UAT spec exercised during Plan 12-06.
//
// These are it.todo blocks intentionally — they describe operator-driven
// scenarios that require real linked-repo projects, real GitHub PAT, real
// Mongo, and a real cron tick. They are NOT runnable as unit tests; they are
// documented here so Plan 12-06's UAT runbook can reference this file as the
// single source of truth for the end-to-end contract.
// ─────────────────────────────────────────────────────────────────────────────

describe('UAT (manual — run during Plan 12-06)', () => {
  it.todo('UAT-9a: multi-project per-project commit and per-project skip — set up yesterday-activity in projects A, B, C; project D has zero activity. Trigger cron (admin route OR wait for scheduled tick). Verify: A repo gets digests/YYYY-MM-DD.md; B repo gets digests/YYYY-MM-DD.md; C repo gets digests/YYYY-MM-DD.md; D repo gets NO file. AuditLog contains: digest_committed for A + digest_committed for B + digest_committed for C + digest_skipped_no_activity for D (D-19 per-project scoping verified).');
  it.todo('UAT-9b: bot identity + signature — open the commit SHA on GitHub web UI for the digest commit in project A. Verify: author shows team-sync bot (App identity, "teamsync-app[bot]"); commit is GPG-signed (green "Verified" badge); commit message matches D-20 format "chore(team-sync): daily digest YYYY-MM-DD — N threads across M project(s)".');
  it.todo('UAT-9c: rate-limit graceful failure — manually exhaust GitHub rate limit for the App-bot (or stub a 429 via a feature flag), then trigger cron with multi-project activity. Verify: AuditLog contains digest_commit_failed with digest_skip_reason="rate_limited" and http_status=429; the loop continued (other projects either committed or were retried per their own cron tick).');
  it.todo('UAT-9d: email-then-git ordering — verify in cron logs (CloudWatch or local console) that "[scheduler] Firing morning digest" appears, then "runMorningDigest" log lines appear BEFORE commitDigestsToGit-related log lines (D-21 sequential dispatch in the same callback). Both paths run in the same cron tick; ordering is preserved.');
  it.todo('UAT-9e: D-NEW-12-B contract verification — grep code/src/jobs/digest-to-git.ts for `getYesterdayActivity` and `renderTemplate` imports; verify Phase 14 helpers are consumed directly (no re-implementation). grep code/src/jobs/digest.ts — verify NO Phase 12 modifications to Phase 14 file (Phase 14 owns digest.ts; Phase 12 only adds digest-to-git.ts).');
});
