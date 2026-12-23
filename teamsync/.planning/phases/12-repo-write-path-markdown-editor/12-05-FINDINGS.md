---
phase: 12
plan: "12-05"
title: "Digest-to-git cron — findings + unverified items + UAT probes"
completed: 2026-05-25
worktree: "an agent worktree"
worktree_branch: worktree-agent-abd0638ac3079a4ed
commits: [964ffb1, d30042f, 869eb5b, 17e9e86, cd23327]
---

# Plan 12-05 Findings — Digest-to-git cron

## Build status

**Files added (2 new):**
- `code/src/jobs/digest-to-git.ts` — 266 lines (Phase 12-owned entry point per D-NEW-12-B)
- `code/src/jobs/digest-to-git.test.ts` — 364 lines (5 unit tests + 7 it.todo)

**Files modified (1):**
- `code/src/jobs/scheduler.ts` — +19 / -2 lines (D-21 sequential dispatch wiring)

**Files NOT modified (constraint preserved):**
- `code/src/jobs/digest.ts` (Phase 14's entry — D-NEW-12-B forbids inlining)
- `code/src/lib/email/templates/loader.ts` (Phase 14's template loader)
- `code/package.json` (no new dependencies — `--webpack` flag survives)

**Test summary:**
- 5 passing unit tests (Vitest, 16ms test exec, 274ms total)
- 7 it.todo blocks:
  - 5 UAT-9a..9e scenarios (Plan 12-06 manual UAT runbook)
  - 2 scheduler-integration placeholders (deferred to Phase 15 or Plan 12-06)

**TypeScript:** `npx tsc --noEmit` exits 0.

**Commits (5, one per task):**
- `964ffb1` feat(12-05): T1 digest-to-git.ts skeleton + helpers
- `d30042f` feat(12-05): T2 implement commitDigestsToGit() body
- `869eb5b` feat(12-05): T3 wire commitDigestsToGit into cron scheduler after email digest
- `17e9e86` test(12-05): T4 unit tests for per-project skip, success, errors, grouping
- `cd23327` test(12-05): T5 UAT it.todo scenarios for Plan 12-06

---

## Signature reconciliation

The Plan 12-05 doc was written against aspirational Phase 14 + Plan 12-01 signatures. Main's actual signatures diverge in three places. 12-05 adapted to main's reality without modifying any upstream files.

### Divergence 1 — `commitAndPush` argument shape

**Plan stub:**
```ts
await commitAndPush({
  account_id: 'system-bot',
  repo: { owner: repo.owner, name: repo.name },
  branch: repo.default_branch,
  path,
  content: md,
  sha: undefined,
  message: commitMessage,
  author: TEAM_SYNC_BOT_AUTHOR,
});
// returns { sha, htmlUrl }
```

**Main's actual signature** (`code/src/lib/github/write.ts:129`):
```ts
export interface CommitAndPushArgs {
  owner: string;          // flat, NOT nested under `repo`
  name: string;
  path: string;
  content: string;
  message: string;
  branch?: string;
  sha?: string;
  octokit: Octokit;       // REQUIRED — bot identity comes through here, NOT via an `author` arg
  account: AccountDocument; // REQUIRED — for git_commit_pushed audit attribution
}
// returns { commit_sha: string; content_sha: string }
```

**How 12-05 adapted:**
- Pass flat `owner` / `name` (matches `repo.owner` / `repo.name` from the Project doc).
- Obtain the bot Octokit via `await getInstallationOctokit()` from `@/lib/github-app`. Bot authorship on GitHub is conferred by the installation token (Phase 10 D-16 + RESEARCH Q11/Q14), NOT by a constructor arg.
- Synthesize an `AccountDocument` with `_id = new mongoose.Types.ObjectId(SYSTEM_ACTOR_ID)` (sentinel from Phase 10 D-NEW-8 / `code/src/models/AuditLog.ts:17`). Only `_id` is consulted by `commitAndPush` for audit attribution.
- Use returned `result.commit_sha` (NOT `result.sha`) when recording the `digest_committed` audit.
- `TEAM_SYNC_BOT_AUTHOR` is still imported (and re-exposed via `_internals` for tests) so downstream verification + audit metadata can reference the canonical bot identity constant.

### Divergence 2 — `commitAndPush` emits its OWN audit row

Main's `commitAndPush` calls `recordAudit({action: 'git_commit_pushed', ...})` internally on every successful push (`code/src/lib/github/write.ts:205-214`). It is NOT configurable to suppress this row. Consequence: a successful digest commit produces **TWO** AuditLog rows:

1. `git_commit_pushed` — auto-emitted by `commitAndPush` (account_id = SYSTEM_ACTOR_ID, success=true)
2. `digest_committed` — explicitly emitted by `commitDigestsToGit` (account_id = SYSTEM_ACTOR_ID, success=true, digest_project_count=N, commit_message=...)

Both share `repo` + `target_path` + `branch` + `sha`. Downstream queries can pair them by timestamp or join on (account_id, repo, target_path, sha). This is documented in the file header of `digest-to-git.ts`. Plan 12-06's UAT runbook should be told to expect **2 audit rows per successful digest commit**, not 1.

A future optimization (defer to v2.1) could add a `suppressAudit` flag to `commitAndPush` (parallel to `deleteFile`'s `suppressAudit` per D-NEW-12-A) to eliminate the duplicate. Not done here because it would require modifying Plan 12-01's locked file.

### Divergence 3 — digest.hbs template variable shape

**Plan stub:**
```ts
md = renderTemplate('digest', { date, project_name, threads }, 'text');
```

**Main's actual template** (`code/src/lib/email/templates/digest.hbs`):
```handlebars
team-sync Daily Digest — {{date}}
{{threadCount}} thread{{#unless (eq threadCount 1)}}s{{/unless}} from yesterday:
{{#each threadSummaries}}
• {{this.title}}: {{this.synopsis}}
{{/each}}
View full digest: {{appUrl}}/digest
```

The template uses `{date, threadCount, threadSummaries, appUrl}` — NOT `{date, project_name, threads}`.

**How 12-05 adapted:** Pass the shape the template actually consumes:
```ts
md = renderTemplate('digest', {
  date: yesterdayDate,
  threadCount: threads.length,
  threadSummaries: threads,
  appUrl,
  project_name, // also passed — available to future template revisions
}, 'text');
```

The Phase 14 `ThreadSummary` shape (`{project_id, project_name, title, synopsis}`) already exposes `title` and `synopsis`, so passing `threads` as `threadSummaries` works without re-mapping. `project_name` is passed alongside so a future digest.hbs revision can render a per-project header without 12-05 needing to change.

### Divergence 4 — `recordAudit` required-field shape

`recordAudit` requires both `account_id` AND `success: boolean`. The plan stub omitted both. 12-05 passes `account_id: SYSTEM_ACTOR_ID` (string sentinel — `recordAudit` coerces to ObjectId per `code/src/lib/audit.ts:100-108`) and `success: true|false` on every emission.

### Divergence 5 — scheduler import path style

Plan acceptance gate expected `import { commitDigestsToGit } from '@/jobs/digest-to-git'` (with `@/` alias). The existing `scheduler.ts` uses relative imports (`./digest`, `./reset-today-status`). 12-05 followed the existing file's convention: `from './digest-to-git'`. Functionally identical (both resolve to the same module); this matches code style consistency over plan-text literal match.

---

## Unverified runtime items

The following CANNOT be validated by unit tests; they require a real cron tick with real infrastructure. Plan 12-06 UAT must cover them.

1. **GitHub App installation Octokit actually exists at runtime.** `getInstallationOctokit()` reads `GITHUB_APP_ID`, `GITHUB_APP_PRIVATE_KEY`, `GITHUB_APP_INSTALLATION_ID` env vars at call-time. If any are unset on the production scheduler host, `commitDigestsToGit()` throws on the first project — caught by the scheduler-level try/catch but produces no commits + no useful per-project audit rows. Plan 12-06 UAT should include a "smoke test the App installation reachable" probe before the multi-project scenarios.

2. **Bot commit identity surfaces as `teamsync-app[bot]` on GitHub.** Unit tests mock `getInstallationOctokit` to return a tagged stub; they cannot prove the real installation token produces a bot-authored commit. UAT-9b covers this.

3. **GPG-signed commits land with the green "Verified" badge.** Phase 10 D-16 sets this up via the GitHub App's GPG key registration; 12-05 inherits the signing contract but cannot validate it without a real push. UAT-9b also covers.

4. **`commitAndPush` Contents-API call succeeds for a `create` (no `sha`)** — main's behavior on PUT without sha for an already-existing file is to return a 422 (per GitHub Contents API docs). Since `digests/YYYY-MM-DD.md` is keyed on yesterday's date, a second cron tick on the same day (e.g., a retry) would conflict. The current code doesn't handle this — it would be caught and audited as `digest_commit_failed`. Plan 12-06 UAT should include a "trigger digest twice for the same day" probe to verify the idempotency-or-fail-loudly behavior.

5. **Multi-project cron tick performance.** Sequential per-project loop. For N=10 projects with single-file PUTs at ~300ms each, the digest cron runs ~3 seconds. For N=100, ~30 seconds. node-cron callbacks are not preempted, so a slow digest tick will overlap with the next tick. Not a problem at v2.0 scale (<10 projects); add to deferred-perf-investigation if N>30.

6. **Real `getYesterdayActivity()` join with `Project.findById()` ordering.** Unit tests mock both. If a project is deleted between the activity fetch and the findById call, we skip silently (defensive `if (!project) continue`). Real Mongo behavior at that race window is untested. Low likelihood (project deletion mid-cron-tick is uncommon).

7. **Two-audit-rows-per-commit downstream impact.** CISO queries that aggregate by `action='digest_committed'` get accurate counts. Queries by `action='git_commit_pushed'` see digest rows as elevated baseline (Phase 12 user commits + Phase 14 digest commits). Document this in Phase 15 audit-dashboard work or CISO query reference.

---

## Manual UAT probes

Concrete operator steps mirror Phase 14's FINDINGS style. Each maps to a UAT-9x scenario in `digest-to-git.test.ts`.

### UAT-9a — Multi-project commit + per-project skip

**Setup:**
1. Pick 4 v2-mode projects with linked repos (call them A, B, C, D).
2. Seed yesterday-dated Updates in A, B, C (3 per project for visibility); leave D empty.
3. Confirm at least one follower account has `notification_preferences.daily_digest = true` and follows A, B, C, D.

**Trigger:**
- Either wait for the scheduled tick (`CRON_DIGEST_TIME`, default 09:00 local), OR
- Add a temporary admin route handler that invokes `await runMorningDigest(); await commitDigestsToGit();` sequentially (mirror scheduler). Plan 12-06 already references this in LOW-2.

**Verify:**
- A's GitHub repo has new file `digests/YYYY-MM-DD.md` (yesterday's date).
- B's GitHub repo has new file `digests/YYYY-MM-DD.md`.
- C's GitHub repo has new file `digests/YYYY-MM-DD.md`.
- D's GitHub repo has NO new file.
- Mongo `auditlogs` collection contains:
  - 3× `digest_committed` rows (for A, B, C; each with `digest_project_count=1` if no cross-project followers; check `commit_message` matches D-20 format)
  - 1× `digest_skipped_no_activity` row (for D, `digest_skip_reason='zero_activity'`)
  - 3× `git_commit_pushed` rows (auto from `commitAndPush` — see signature reconciliation Divergence 2)

### UAT-9b — Bot identity + signature

**Trigger:** UAT-9a setup. Pick the commit SHA from A's repo.

**Verify in GitHub web UI:**
- Author displays as `teamsync-app[bot]` (or your app's bot login).
- Commit detail page shows a green "Verified" GPG badge.
- Commit message starts with `chore(team-sync): daily digest YYYY-MM-DD —` followed by thread count and project count.

### UAT-9c — Rate-limit graceful failure

**Setup:**
- Exhaust the App-bot's GitHub API rate-limit budget on the prod host (or wire a feature flag that throws a 429 from the bot Octokit's `request` method) just before the digest cron tick.
- Have multi-project activity ready (per UAT-9a).

**Trigger:** UAT-9a trigger.

**Verify:**
- Mongo `auditlogs` contains `digest_commit_failed` with `digest_skip_reason='rate_limited'`, `http_status=429`, `success: false`.
- The loop did NOT abort on the first 429 — other projects either committed (if their per-call rate budget recovered) or were also classified as `rate_limited` (acceptable). No uncaught exception in scheduler logs.

### UAT-9d — Email-then-git ordering

**Setup:** UAT-9a setup.

**Trigger:** Wait for or fire the cron tick.

**Verify in scheduler log stream (CloudWatch or local console):**
- A line `[scheduler] Firing morning digest` appears at cron-tick time.
- All `[digest] ...` lines (from Phase 14's `runMorningDigest`) appear BEFORE any `digest-to-git`-emitted lines or `digest_committed` audit emissions in MongoDB.
- If `runMorningDigest` errors out and is caught, `[scheduler] runMorningDigest failed:` appears, AND `commitDigestsToGit` still runs (D-21 independent paths).

### UAT-9e — D-NEW-12-B contract verification

**Static verification** (no cron tick needed):

```bash
# Phase 14 helpers consumed
grep "getYesterdayActivity" code/src/jobs/digest-to-git.ts   # → 2+ hits
grep "renderTemplate" code/src/jobs/digest-to-git.ts          # → 2+ hits

# Phase 14 file unmodified by Phase 12
git diff phase-14-merge-sha..HEAD -- code/src/jobs/digest.ts
# → expected empty

git diff phase-14-merge-sha..HEAD -- code/src/lib/email/templates/loader.ts
# → expected empty

# No outer-scope refs in Phase 12-owned file
grep -E "(^|[^.\w])linkedRepoProjects([^\w]|$)" code/src/jobs/digest-to-git.ts
# → expected empty
```

---

## Potential issues observed during analysis

1. **Double-audit on success** (see Signature reconciliation Divergence 2). Surfaces as elevated `git_commit_pushed` counts in CISO queries. Mitigation options: (a) add `suppressAudit` to `commitAndPush` similar to D-NEW-12-A's `deleteFile.suppressAudit`; (b) document the double-row pattern in CISO query reference. Recommend (a) in v2.1 to avoid downstream surprise.

2. **digest_committed `account_id = SYSTEM_ACTOR_ID`** matches the Phase 10 sentinel pattern, but means `.populate('account_id')` returns null on these rows. Filterable by `account_id` exact match. CISO query writers must be told this pattern applies to digest rows (already in scope for SETUP.md per D-NEW-8; verify Plan 14 SETUP.md addendum mentions digest).

3. **`Project.findById()` does NOT enforce v2-mode constraint at lookup time.** The pre('save') hook only fires on `save()`, not `findById`. If a project's `github_repos.length > 1` slipped in via a bypass route, `commitDigestsToGit` would still commit to `github_repos[0]` and silently ignore [1..N]. Phase 12's `commitDigestsToGit` should arguably either: (a) skip projects with `github_repos.length > 1`, or (b) emit a warning audit row. Not done in 12-05 because the v2.0 contract is "length 0 or 1, period." Flag for Phase 15 audit hardening.

4. **Date computation race window.** `yesterday()` is called once at the top of `commitDigestsToGit`. If the cron tick fires near midnight UTC and the JS Date arithmetic falls on the boundary (e.g., 23:59:59.999 → 24:00:00.001 transition), the wrong day's date could be selected. Phase 14's `getYesterdayActivity` has the same risk — they're consistent with each other, so the email digest and git digest will use the same date even if it's the "wrong" one. Acceptable.

5. **`project_name` ambiguity when multiple accounts follow the same project with different names locally.** `getYesterdayActivity` returns whatever `Update.project_id` `.populate('project_id').name` resolves to at fetch time — the canonical Project name. 12-05's `byProject` accumulator takes the FIRST `project_name` it sees per `project_id`; if two account rows for the same project have different `project_name` values (shouldn't happen with population, but defensively…), the first wins. Not a real issue with current data shape; flag for v2.1 schema clarification.

6. **GitHub Contents API + create-new-file on a path that exists**: As noted in unverified-items #4. Mitigation: change `digests/YYYY-MM-DD.md` to `digests/YYYY-MM-DD-<run-id>.md` for retry-safe semantics, OR add `try { GET; sha = result.sha } catch (404) { sha = undefined }` ahead of the PUT. Defer to v2.1 — current behavior fails loudly with `digest_commit_failed`, which is the audit-correct outcome for an unexpected re-run.

7. **No telemetry on digest rendering time / commit duration.** A slow GitHub or slow renderTemplate would silently inflate cron-tick duration. Add structured logging (e.g., `console.time` blocks) in Phase 15 if cron observability becomes a need.

---

## Suggested UAT-test scenarios (auto-runnable in Plan 12-06 / Phase 15)

Frame as `it.todo` for now; convert to real Vitest when test infrastructure for end-to-end-with-real-Mongo lands.

```ts
it.todo('integration: getYesterdayActivity + commitDigestsToGit against a real seeded Mongo + mocked GitHub end-to-end');
it.todo('integration: scheduler.startScheduler registers BOTH runMorningDigest and commitDigestsToGit on the same cron expression (parse node-cron internal state OR use a fake-timer + spy approach)');
it.todo('integration: when both digest paths fire and runMorningDigest throws synchronously, commitDigestsToGit still runs (scheduler-level isolation D-21)');
it.todo('integration: when commitDigestsToGit throws synchronously, runMorningDigest already completed (D-21 ordering preserved under exception conditions)');
it.todo('regression: digests/YYYY-MM-DD.md path collision on same-day re-run produces a digest_commit_failed audit and does NOT corrupt the existing file');
it.todo('regression: project with github_repos.length > 1 (forbidden in v2.0 but defensive) does NOT crash commitDigestsToGit — either skips or emits a warning audit');
it.todo('regression: digest_committed AND git_commit_pushed rows for the same successful commit can be paired by (account_id, repo, target_path, sha, timestamp window)');
```

---

## Downstream readiness

**Plan 12-06 UAT runbook:** ✅ Can rely on the it.todo scenario specs appended in T5 of `digest-to-git.test.ts`. The 5 UAT-9a..9e scenarios cover:
- D-19 per-project scoping (9a)
- D-07 bot identity + signature (9b)
- D-22 rate-limit classification (9c)
- D-21 email-then-git ordering (9d)
- D-NEW-12-B contract verification (9e)

**Recommendation for Plan 12-06:** Add a "Scenario 9 details" subsection to its UAT runbook that REFERENCES `code/src/jobs/digest-to-git.test.ts` line 358+ ("UAT (manual — run during Plan 12-06)" describe block) as the canonical scenario spec. The runbook should describe operator setup (seed Update activity in N projects yesterday-dated, pick a host account, etc.) but the verification steps live with the test file.

**Phase 15 audit-dashboard work:** Plan accordingly for digest rows producing 2 audit rows per successful commit. Either filter by `action='digest_committed'` (canonical 1-per-commit) or aggregate by sha to deduplicate.

**Phase 14 contract drift watch:** If Phase 14 ever changes `ThreadSummary` shape OR `getYesterdayActivity` return type OR the `digest.hbs` template variable surface, Plan 12-05 will need a follow-up. The unit tests would catch (1) by type errors, (2) by mock-shape failures, and (3) silently by rendering wrong content. Add a smoke probe in the v2.1 CI: "render digest.hbs with the digest-to-git test fixtures and snapshot-compare."
