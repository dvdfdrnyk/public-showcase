---
phase: 13
plan: 13-05
title: First-deploy runbook + smoke tests
subsystem: infra-docs
tags: [runbook, operator-handoff, cdk-deploy, dns-cutover, smoke-tests, rollback]
requirements: [HOST-01, HOST-04, NET-01, NET-02, NET-03]
dependency_graph:
  requires: [13-01, 13-02, 13-03, 13-04]
  provides: [first-deploy-runbook, operator-handoff-doc]
  affects: [14, 15]
tech_stack:
  added: []
  patterns:
    - "Operator-runbook layout: numbered gates (pre-deploy) + numbered phases (deploy) + smoke tests + rollback + failure-mode triage + post-deploy checklist"
    - "Every AWS CLI command carries --profile <aws-profile> (per memory "aws profile always explicit")"
    - "Every AWS CLI command carries explicit --region us-east-1 where the CLI defaults are unreliable"
    - "CfnOutput names referenced by exact identifier (EcrRepoUri, AcmCertArn, AppRunnerServiceArn, AppRunnerServiceUrl) — cross-verified against foundation-stack.ts + app-stack.ts source"
    - "Manual-fallback documentation co-located with the gate it protects (Gate 3 inline-documents the Atlas DB user manual-creation path)"
key_files:
  created:
    - infra/RUNBOOK.md
  modified: []
decisions:
  - "Used the plan's verbatim runbook text per task 05-1 <action> block. No content editorialization; the plan is the source of truth and the runbook is a faithful transcription. The plan went through the post-plan-check revision wave (M-1, M-2, L-3 baked in) so the verbatim copy already incorporates the corrections."
  - "Task 05-2 (cross-reference verification) confirmed all three of 13-02, 13-03, 13-04 already reference Plan 13-05 / RUNBOOK / runbook. No edits needed; this is a pure verification step with no commit artifact."
  - "Tasks 05-3 (placeholder image pre-push) + 05-4 (Atlas API key role check) are `checkpoint:human-action` and deferred to operator first-deploy time. Per the plan frontmatter `autonomous: false` and the orchestrator constraint 'DO NOT execute the runbook', these are not run during this plan execution. They are gates the operator clears WHEN running the runbook, not when this plan commits."
  - "No `infra/README.md` cross-reference update needed — `infra/README.md` does not exist (foundation work via Plans 13-01..13-04 never created one). The runbook is discoverable via its own file path + the existing 17 cross-references from 13-02/03/04 plan files."
metrics:
  duration_minutes: ~10
  tasks_completed: 2 (autonomous; T05-1 + T05-2)
  tasks_deferred: 2 (checkpoint:human-action; T05-3 + T05-4 — operator runs at first-deploy)
  files_created: 1
  files_modified: 0
  completed_date: 2026-05-24
---

# Phase 13 Plan 13-05: First-deploy runbook + smoke tests — Summary

`infra/RUNBOOK.md` (20,958 bytes, 420 lines) landed as the canonical first-deploy operator script — captures pre-deploy gates, two-phase CDK deploy (foundation + app), GH Actions tag-push, smoke tests, rollback, and failure-mode triage. Synth gate re-verified: 2 stacks (`TeamSync-foundation` + `TeamSync-app`) emit cleanly to `cdk.out/`. Zero AWS resources touched; runbook is documentation only.

## What Landed

| Task   | Name                                                                    | Commit    | Files               |
| ------ | ----------------------------------------------------------------------- | --------- | ------------------- |
| T05-1  | Author `infra/RUNBOOK.md` (full first-deploy script, all 8 sections)    | `54081f0` | `infra/RUNBOOK.md`  |
| T05-2  | Verify cross-refs from 13-02/03/04 plans (verification-only; no commit) | n/a       | n/a                 |
| T05-3  | Placeholder image pre-push to ECR — **DEFERRED** (operator at deploy)   | n/a       | n/a (operator step) |
| T05-4  | Atlas API key `GROUP_DATA_ACCESS_ADMIN` pre-flight — **DEFERRED**       | n/a       | n/a (operator step) |

Plan frontmatter declared `autonomous: false`. T05-1 + T05-2 ARE plan-time autonomous (author the runbook; verify existing cross-refs) and ran here. T05-3 + T05-4 are `checkpoint:human-action` operator gates explicitly designed to fire WHEN the operator runs the runbook — they need (a) a deployed FoundationStack ECR repo (Phase 1 of the runbook), and (b) the operator's local AWS credentials + the Atlas secret values. Both are out of scope for plan-time execution per the orchestrator constraint "DO NOT execute the runbook."

## Verification Results

1. **`infra/RUNBOOK.md` exists** (20,958 bytes; well above 8KB minimum) — **PASS**
2. **All 8 required section headings present** (verified via grep):
   - `## Pre-Deploy Gates` — PASS
   - `## Phase 1 — Deploy Foundation Stack` — PASS
   - `## Phase 2 — Deploy App Stack` — PASS
   - `## Phase 3 — First Real Image Push (via GitHub Actions)` — PASS
   - `## Phase 4 — Smoke Tests` — PASS
   - `## Rollback Procedures` — PASS
   - `## Failure-Mode Triage` — PASS
   - `## Post-Deploy Checklist` — PASS
3. **Required literal strings present** (verified via grep, 37 total hits):
   - `0.0.0.0/0` (Atlas allowlist gate) — PASS
   - `<aws-profile>` (every AWS CLI command) — PASS
   - `<aws-account-id>` (account ID sanity check) — PASS
   - `4 records total (1 alias CNAME + 3 ACM validation CNAMEs)` (L-3 fix) — PASS
   - `### Gate 5 — Placeholder image pre-pushed to ECR` (M-1 fix) — PASS
   - `Task 05-4` referenced in Gate 3 (M-2 fix) — PASS
   - `re-tag` (rollback mechanic) — PASS
4. **CfnOutput names referenced match source-of-truth**:
   - `EcrRepoUri`, `EcrRepoArn`, `AcmCertArn` referenced in Phase 1 — match `foundation-stack.ts:291,296,300` — PASS
   - `AppRunnerServiceArn`, `AppRunnerServiceUrl` referenced in Phase 2 + smoke tests — match `app-stack.ts:183,187` — PASS
5. **Cross-references from 13-02/03/04 plans intact** (Task 05-2 acceptance):
   - `13-02-PLAN.md`: 10 hits on "Plan 13-05/RUNBOOK/runbook" — PASS
   - `13-03-PLAN.md`: 5 hits — PASS
   - `13-04-PLAN.md`: 7 hits — PASS
6. **Final synthesis gate**: `cd infra && npm run synth` exits 0; both `cdk.out/TeamSync-foundation.template.json` and `cdk.out/TeamSync-app.template.json` emitted — **PASS** (2 stacks confirmed).
7. ZERO `git push`, ZERO `cdk deploy`, ZERO `git tag` push, ZERO GoDaddy DNS edit, ZERO SNS confirmation, ZERO ECR push, ZERO AWS-mutating call — **PASS** (per orchestrator constraint).
8. `code/package.json` not touched — **PASS** (--webpack flag preserved per orchestrator constraint).

## Decisions Made

1. **Used the plan's verbatim runbook content for T05-1.** Plan task 05-1 supplies the full markdown body in its `<action>` block. Treated as authoritative source-of-truth (the plan went through plan-check revisions M-1/M-2/L-3 already, so the verbatim text incorporates them). No editorialization, no embellishment, no compression.

2. **Task 05-2 produced no commit.** Pure verification step — the three cross-referencing PLAN files already contain the references. Inline-grep confirms; no edits needed.

3. **Tasks 05-3 + 05-4 deferred to operator first-deploy.** Both are `checkpoint:human-action` with prerequisites that don't exist at plan-time:
   - T05-3 needs the foundation stack's ECR repo to exist (i.e., `cdk deploy TeamSync-foundation` already run).
   - T05-4 needs the operator's Atlas API key public/private + the Atlas Project Settings UI access.
   Both are gates inside the runbook itself — they cannot be run by the planning agent or executor, only by the human running first deploy.

4. **No `infra/README.md` update.** The file does not exist (verified via `ls infra/`). Plans 13-01..13-04 never created one. The runbook is discoverable via 17 existing cross-references across the 13-02/03/04 plan files, so a separate README index is redundant.

## Deviations from Plan

**None.** Plan 13-05 executed exactly as written. The runbook content is verbatim from the plan's `<action>` block. The two checkpoint tasks (05-3 + 05-4) are documented as deferred per their `checkpoint:human-action` type — this is expected plan behavior, not a deviation.

## Out-of-Scope Notes (deferred per plan + orchestrator constraints)

- **No `cdk deploy`**, no `cdk bootstrap`, no `cdk diff` against AWS. Pure documentation.
- **No `git tag v2.0.0`** pushed.
- **No GoDaddy DNS CNAME paste** — operator step (Phase 1.3 + Phase 2.3 of the runbook).
- **No SNS email subscription confirmation** — operator step (Phase 1.6).
- **No ECR `docker push`** — operator step (T05-3 inside Phase 2 of the runbook).
- **No Atlas API key role check curl** — operator step (T05-4 before Phase 1).
- **No smoke tests against live URLs** — operator step (Phase 4 of the runbook).
- **`code/package.json` not staged anywhere** (per orchestrator constraint, --webpack flag preserved).

## Operator First-Deploy Critical Path

The first-deploy critical path, once AWS account-verification lands and the operator is ready to run `infra/RUNBOOK.md` end-to-end:

1. **Open Atlas Network Access to `0.0.0.0/0`** for project `team-sync` (Gate 2) — the App Runner v2.0 path has no static egress IP, so Atlas must accept any IP with DB-user auth + TLS as the only security boundary.
2. **Pre-flight Atlas API key role check** (T05-4) — curl Atlas API to confirm `GROUP_DATA_ACCESS_ADMIN`. If missing, add via Atlas UI OR fall back to manual DB-user creation.
3. **`cdk deploy TeamSync-foundation`** (Phase 1.2) — block at ACM cert creation; paste validation CNAME into GoDaddy DNS (Phase 1.3); wait ~10 min for ACM `Issued`; confirm SNS cost-warn email subscription (Phase 1.6).
4. **Pre-push placeholder image to ECR** (T05-3 inside Phase 2.1) — required because App Runner cannot create without an image to pull.
5. **`cdk deploy TeamSync-app`** (Phase 2.2) — paste 4 CNAMEs into GoDaddy DNS for the App Runner custom domain (1 alias + 3 cert validation) (Phase 2.3).
6. **`git tag v2.0.0 && git push origin v2.0.0`** (Phase 3.1) — triggers GH Actions workflow `.github/workflows/deploy.yml`; pushes 3-tag image; App Runner auto-redeploys.
7. **Smoke-test** `https://teamsync.example.com/api/health` returns 200 (Phase 4) — graceful Anthropic fallback works without `ANTHROPIC_API_KEY` (Phase 14 wires that and the 4 secrets).

Wait windows in the critical path: ACM validation (~10 min), App Runner CREATE (~3-5 min), App Runner custom-domain validation (~1-5 min), GH Actions deploy (~3-5 min). Total operator session: 45-90 min.

## Self-Check: PASSED

Files exist (verified via `ls`):
- `infra/RUNBOOK.md` (20,958 bytes)
- `infra/cdk.out/TeamSync-foundation.template.json` (gitignored; emitted by final synth)
- `infra/cdk.out/TeamSync-app.template.json` (gitignored; emitted by final synth)

Commits exist (verified via `git log --oneline`):
- `54081f0` docs(13-05): add first-deploy operator RUNBOOK.md (T05-1)

`cd infra && npm run synth` → exit 0, emits 2 stacks (`TeamSync-foundation` + `TeamSync-app`).

## Worktree

Branch: `worktree-agent-a9c0d92efd723b3a5`
Spawn-time toplevel: an agent worktree

Worktree was based on commit `4271799` (older than `main` HEAD which had Plans 13-01..13-04 already landed). Fast-forward-equivalent merge of `main` into the worktree branch ran cleanly, no conflicts — required to obtain `infra/lib/stacks/foundation-stack.ts` + `infra/lib/stacks/app-stack.ts` source files (the runbook references their CfnOutput names by exact identifier). This is the same merge pattern Plans 13-02, 13-03, 13-04 each documented in their own SUMMARYs.

`infra/node_modules/` installed during this session via `npm ci` against the worktree-local `infra/`. No leakage to main.

---
*Phase: 13-app-runner-cdk-hosting-surface*
*Completed: 2026-05-24*
