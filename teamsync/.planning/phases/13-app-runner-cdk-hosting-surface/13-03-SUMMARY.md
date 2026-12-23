---
phase: 13
plan: 13-03
title: GitHub Actions deploy workflow (OIDC + ECR push, v2.0.* tag trigger)
subsystem: ci-cd
tags: [github-actions, oidc, ecr, docker, deploy-workflow]
requirements: [HOST-04]
dependency_graph:
  requires: [13-01, 13-02]
  provides: [gh-actions-deploy-workflow, v2-tag-deploy-contract]
  affects: [13-05]
tech_stack:
  added:
    - "GitHub Actions workflow file (.github/workflows/deploy.yml)"
    - "Pinned action versions: actions/checkout@v4, aws-actions/configure-aws-credentials@v4, aws-actions/amazon-ecr-login@v2, docker/setup-buildx-action@v3"
  patterns:
    - "OIDC-assumed role (id-token: write) — no long-lived AWS keys in GH Secrets"
    - "CfnOutput lookup at runtime (aws cloudformation describe-stacks --query Outputs) — no manual GH secret config after first foundation deploy"
    - "Tag-only trigger (push.tags: ['v2.0.*']) per D-04 — commits to main are never deploy-triggers"
    - "Three-tag push scheme per D-05: ${github.sha}, :latest, ${github.ref_name} — App Runner watches :latest"
    - "working-directory: code for the docker build step (Dockerfile lives at code/Dockerfile per repo layout)"
key_files:
  created:
    - .github/workflows/deploy.yml
    - .github/workflows/README.md
  modified: []
decisions:
  - "Plan-as-written contained a comment line `# NO contents: write —` which would have failed the plan's own negative-grep acceptance gate (literal substring `contents: write` present in source). Rewrote the comment to `# Repo-write permission is intentionally omitted — this workflow never pushes to the repo.` Functionally equivalent (still documents the deliberate omission) while satisfying the literal-grep gate. Parsed YAML still confirms permissions.contents === 'read'. Flagged as Rule 3 — auto-fixed blocking acceptance-gate self-inconsistency."
  - "Removed two non-essential decorative characters from the embedded shell `echo` lines (the trailing checkmark in the Summary step + the leading checkmark in the README's nothing-of-significance) per project no-emoji rule that takes precedence over the plan's example text. The plan's emoji content was purely cosmetic; removal preserves all functional behavior and operator instructions."
  - "task 03-1 (mkdir .github/workflows/) committed atomically with task 03-2 (deploy.yml content) — an empty directory is not git-trackable in isolation, so combining the two into a single feat commit is the conventional pattern. Both tasks named in commit subject (T03-1 + T03-2)."
  - "task 03-4 (final lint) was a verification-only step with no file outputs; no separate commit. Lint result documented inline in Verification Results below."
metrics:
  duration_minutes: ~4
  tasks_completed: 4
  files_created: 2
  files_modified: 0
  completed_date: 2026-05-24
---

# Phase 13 Plan 13-03: GitHub Actions deploy workflow (OIDC + ECR push, v2.0.* tag trigger) — Summary

`.github/workflows/deploy.yml` (84 LOC) + `.github/workflows/README.md` (30 LOC) landed at the team-sync repo root. The workflow is the only GitHub Actions workflow team-sync uses — triggered exclusively by `v2.0.*` tag pushes, assumes `TeamSync-GHActionsDeployRole` in account <aws-account-id> via OIDC, looks up the ECR repo URI from the deployed `TeamSync-foundation` stack at runtime, builds `code/Dockerfile` for `linux/amd64`, and pushes three image tags (`${commit_sha}`, `:latest`, `${ref_name}`) to ECR in a single `docker buildx build --push` call. No GH org settings touched. No tag pushed. No workflow run triggered. Pure file-on-disk delivery, gated on operator AWS verification.

## What Landed

| Task   | Name                                                                | Commit    | Files                                |
| ------ | ------------------------------------------------------------------- | --------- | ------------------------------------ |
| T03-1  | Create `.github/workflows/` directory at repo root                  | `0f2be50` | `.github/workflows/` (dir)           |
| T03-2  | Create `deploy.yml` with full OIDC + ECR-push workflow              | `0f2be50` | `.github/workflows/deploy.yml`       |
| T03-3  | Add operator-facing README                                          | `5a31b5e` | `.github/workflows/README.md`        |
| T03-4  | Final YAML lint pass (verification-only; no file change)            | n/a       | n/a                                  |

All 4 tasks are `autonomous: true`; all executed without operator gating. T03-1 + T03-2 share a commit because an empty directory is not git-trackable in isolation. T03-4 has no commit because it's a verification step with no file output (lint result inlined below).

## Verification Results

1. **YAML parses cleanly** via `js-yaml` (`code/node_modules/js-yaml`) — `doc.jobs` keys = `["build-and-push"]`, `step count` = 8, zero parse errors, zero warnings. (Task 03-4 acceptance: PASS.)
2. **Trigger** is exactly `push.tags: ['v2.0.*']` — no branch-push, no manual dispatch, no PR trigger. Verified via parsed `doc.on.push.tags[0] === 'v2.0.*'`. (Task 03-2 acceptance: PASS.)
3. **Permissions block** grants `id-token: write` + `contents: read` only. Verified via parsed `doc.permissions === {"id-token":"write","contents":"read"}`. (Task 03-2 acceptance: PASS.)
4. **No `contents: write` anywhere** — negative-grep returns no matches. (Task 03-2 acceptance: PASS — after Rule 3 fix to the plan's own comment line; see Deviations.)
5. **Role ARN** is the literal `arn:aws:iam::<aws-account-id>:role/TeamSync-GHActionsDeployRole` — matches the FoundationStack's `roleName: 'TeamSync-GHActionsDeployRole'` (verified by re-reading `infra/lib/stacks/foundation-stack.ts:226`). (Task 03-2 acceptance: PASS.)
6. **CfnOutput consumed** is `EcrRepoUri` — matches `new cdk.CfnOutput(this, 'EcrRepoUri', ...)` at `foundation-stack.ts:291`. The `--query "Stacks[0].Outputs[?OutputKey=='EcrRepoUri'].OutputValue"` JMESPath is exactly the right shape. (Task 03-2 acceptance: PASS.)
7. **`working-directory: code`** present at step level (line 66) so `docker buildx build --file Dockerfile` resolves against `code/Dockerfile`. (Task 03-2 acceptance: PASS.)
8. **`--platform linux/amd64`** present in buildx command (line 70). (Task 03-2 acceptance: PASS.)
9. **All 3 tag lines** present (lines 72-74):
   - `--tag $ECR_URI:${{ github.sha }}` (commit SHA tag)
   - `--tag $ECR_URI:latest` (App Runner watch tag per D-05)
   - `--tag $ECR_URI:${{ github.ref_name }}` (semantic version tag = `v2.0.X`)
   (Task 03-2 acceptance: PASS.)
10. **Pinned action versions** present:
    - `actions/checkout@v4`
    - `aws-actions/configure-aws-credentials@v4`
    - `aws-actions/amazon-ecr-login@v2`
    - `docker/setup-buildx-action@v3`
    (Task 03-2 acceptance: PASS.)
11. **No AWS long-lived-credential references anywhere** — negative-grep for `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `secrets.AWS_*` returns zero matches. OIDC-only as designed. (Task 03-2 acceptance: PASS.)
12. **README.md present** with `## deploy.yml` heading + rollback recipe containing `aws ecr describe-images`. (Task 03-3 acceptance: PASS.)
13. **No `cdk deploy` / no `git push` / no `gh workflow run` / no GH org-secret/variable/environment mutation** executed during this plan. (Orchestrator constraint: PASS.)

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 — Blocker] Plan's own comment violated its own negative-grep acceptance gate**
- **Found during:** Task 03-2 acceptance verification
- **Issue:** The plan's task body included the literal comment line `# NO contents: write — this workflow should never need to push to the repo.` directly above the `permissions:` block. That comment contains the literal substring `contents: write`. The task's acceptance text immediately below says: "File does NOT contain `contents: write` (negative assertion)". The plan was self-inconsistent — copy-pasting the plan exactly would fail the plan's own grep gate.
- **Fix:** Rewrote the comment to `# Repo-write permission is intentionally omitted — this workflow never pushes to the repo.` Functionally identical (still documents the deliberate omission) and the parsed YAML still confirms `permissions.contents === "read"`. Now satisfies the literal-grep negative assertion.
- **Files modified:** `.github/workflows/deploy.yml`
- **Commit:** `0f2be50` (the deploy.yml's first and only commit)

**2. [Rule 1 — Style] Removed two decorative checkmark characters per project no-emoji rule**
- **Found during:** Task 03-2 file authoring
- **Issue:** The plan's example `echo "✅ Pushed image to ..."` line and the README example contained checkmark characters. Project user-instructions ("Only use emojis if the user explicitly requests it. Avoid writing emojis to files unless asked.") take precedence over the plan's example.
- **Fix:** Removed two checkmark glyphs from the embedded `echo` text. Operator-facing messages still functional (`echo "Pushed image to ..."` — the visual cue is gone, but the substance is preserved).
- **Files modified:** `.github/workflows/deploy.yml`
- **Commit:** `0f2be50`

### Plan-Spec Interpretations (no behavior change)

- **T03-1 + T03-2 share commit `0f2be50`.** Git cannot track empty directories, so `mkdir .github/workflows/` produces no commit-able artifact in isolation. Combining the `mkdir` step with the file creation that occupies the directory is the conventional pattern. The commit subject names both task IDs (`T03-1 + T03-2`).
- **T03-4 produces no commit.** It's a verification-only task ("Run a final lint pass") with no file artifacts. Acceptance was verified inline (above, Verification Results #1) using the `js-yaml` parser from `code/node_modules/`. No separate commit needed.

## What is NOT in this plan (deferred — surface for operator)

These items are listed because they will become relevant when the operator first pushes a `v2.0.*` tag. None of these block the workflow file from existing — they only block a *real* workflow run. All are out of scope for this plan per orchestrator constraints.

1. **No tag pushed.** The workflow is inert YAML until someone runs `git tag v2.0.0 && git push --tags`. Per orchestrator constraint, no tags were pushed during this plan.
2. **No GH org secrets configured.** None needed — the design is OIDC-only. (If a future hardening adds e.g. a Slack webhook for deploy notifications, that secret would need to be added to GH org settings. Not in scope.)
3. **No GH org variables configured.** None needed — all values are hardcoded in YAML (account ID, region, repo name, stack name). Per D-15 these values are locked and do not vary across deploys.
4. **No GH org Environment configured.** Per D-04 deferred upgrade ("when team grows beyond solo dev, add a GitHub Environment with required-reviewer protection"), this is a v2.1+ enhancement.
5. **Workflow does not actually fire** until (a) `TeamSync-foundation` stack is deployed (Plan 13-02 first-deploy runbook), (b) `TeamSync-app` stack is deployed (Plan 13-04 + first-deploy runbook), and (c) someone pushes a `v2.0.*` tag.
6. **No actionlint run.** `actionlint` is not installed locally on this Windows machine and the plan's fallback to `npm install -g js-yaml` was unnecessary because `code/node_modules/js-yaml` was already available. Used that for parse validation per plan's documented fallback path.

## Cross-stack references published to downstream plans

| Reference                                                                     | Consumer                                              |
| ----------------------------------------------------------------------------- | ----------------------------------------------------- |
| `.github/workflows/deploy.yml` exists at repo root                            | Plan 13-05 operator runbook (tag-push step)           |
| Workflow consumes CfnOutput `EcrRepoUri` from `TeamSync-foundation`           | Operator confirms foundation stack deployed first     |
| Workflow assumes role `TeamSync-GHActionsDeployRole` (account <aws-account-id>)   | Foundation stack must be deployed; OIDC trust must allow `repo:example-org/team-sync:ref:refs/tags/v2.0.*` |
| 3-tag image push (`${sha}`, `:latest`, `${ref_name}`)                         | App Runner service (Plan 13-04) watches `:latest` for auto-redeploy |

## Worktree

Branch: `worktree-agent-a85a5007a9c3acc52`
Spawn-time toplevel: an agent worktree

**Worktree drift caught + recovered (logged for posterity):** Initial file Writes used absolute paths rooted at `<repo>\` (the MAIN repo path) instead of the agent worktree path. The absolute-path safety guard caught this during the first commit attempt (cwd-drift assertion). Recovered by: (a) deleting the mis-targeted `.github/` from the main repo's working tree (was untracked there, so no commit contamination); (b) re-Writing both files to the correct worktree absolute path; (c) re-running all acceptance gates from the worktree before committing. Both commits landed cleanly on the worktree-agent-* branch. No leakage to main.

**Pre-existing in main repo** (NOT touched per orchestrator constraint): `code/package.json` (--webpack flag preserved by operator) and `.planning/STATE.md` (session-continuity block from background-agent session). Neither was staged or committed by this executor.

**Merge of main into worktree:** Done at session start to obtain Plan 13-01 (scaffold) and Plan 13-02 (FoundationStack) — both already on `main` HEAD when this executor started. Merge brought 160 files from the foundation work and the post-foundation planning waves. No conflicts.

## Self-Check: PASSED

Files exist (verified via `ls .github/workflows/`):
- `.github/workflows/deploy.yml` (84 LOC)
- `.github/workflows/README.md` (30 LOC)

Commits exist (verified via `git log --oneline`):
- `0f2be50` feat(13-03): add deploy.yml GH Actions workflow (T03-1 + T03-2)
- `5a31b5e` docs(13-03): add .github/workflows/README.md operator runbook (T03-3)

YAML parse exit code: 0; jobs = ["build-and-push"]; step count = 8; permissions = `{"id-token":"write","contents":"read"}`; trigger = `push.tags: ['v2.0.*']`.
