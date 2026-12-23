---
phase: 13
plan: 13-01
title: CDK scaffold and configuration substrate
subsystem: infra-cdk
tags: [cdk, scaffold, config, app-runner-prep]
requirements: [HOST-02]
dependency_graph:
  requires: []
  provides: [infra-cdk-scaffold, teamsync-config-source-of-truth]
  affects: [13-02, 13-03, 13-04, 13-05, 14, 15]
tech_stack:
  added:
    - aws-cdk-lib ^2.174.0
    - constructs ^10.4.2
    - "@aws-cdk/aws-apprunner-alpha 2.174.0-alpha.0 (exact pin per RESEARCH F2)"
    - awscdk-resources-mongodbatlas ^3.6.0
    - source-map-support ^0.5.21
    - "typescript ~5.7.3 (dev)"
    - "aws-cdk ^2.174.0 CLI (dev)"
    - "ts-node ^10.9.2 (dev)"
  patterns:
    - "CDK app at infra/ parallel to code/ (D-01 — matches 23-street/infra layout)"
    - "Config-by-function: getConfig() returns single TeamSyncConfig (Pattern 2)"
    - "Account ID env-var fallback: CDK_TEAMSYNC_ACCOUNT || <aws-account-id> with 12-digit guard"
    - "App-level tags via cdk.Tags.of(app).add(...) — Project/Environment/ManagedBy (C-08)"
key_files:
  created:
    - infra/.gitignore
    - infra/package.json
    - infra/tsconfig.json
    - infra/cdk.json
    - infra/bin/infra.ts
    - infra/lib/config/environments.ts
    - infra/package-lock.json
  modified: []
decisions:
  - "Header comments on environments.ts cite D-01 (location), D-08 ($50 anchor), C-08 (naming) so future maintainers can trace each field back to its locked decision"
  - "envProps placeholder kept in bin/infra.ts (eslint-disabled) so Plans 13-02/13-04 can drop in stack instantiations without adding boilerplate"
metrics:
  duration_minutes: ~5
  tasks_completed: 7
  files_created: 7
  completed_date: 2026-05-24
---

# Phase 13 Plan 01: CDK scaffold and configuration substrate — Summary

CDK app scaffold for team-sync stood up at `infra/` (repo root, parallel to `code/`) with config-by-function pattern, all dependencies pinned, and `npm run synth` exiting clean on an empty stub app — ready for Plans 13-02 (foundation stack) and 13-04 (App Runner) to drop stacks in.

## What Landed

| Task  | Files                                          | Commit    |
| ----- | ---------------------------------------------- | --------- |
| T01-1 | `infra/.gitignore`                             | `2a5b57f` |
| T01-2 | `infra/package.json`                           | `cfc9f13` |
| T01-3 | `infra/tsconfig.json`                          | `29cedaf` |
| T01-4 | `infra/cdk.json`                               | `3a9227d` |
| T01-5 | `infra/lib/config/environments.ts`             | `257fde8` |
| T01-6 | `infra/bin/infra.ts`                           | `160e67d` |
| T01-7 | `infra/package-lock.json` (after install+synth)| `d2525e2` |

All 7 tasks are `autonomous: true` in the plan; all executed without operator gating.

## Verification Results

1. `ls infra/` shows: `.gitignore`, `bin/`, `cdk.json`, `cdk.out/`, `lib/`, `node_modules/`, `package-lock.json`, `package.json`, `tsconfig.json` — PASS
2. `ls infra/bin/` shows: `infra.ts` — PASS
3. `ls infra/lib/config/` shows: `environments.ts` — PASS
4. `cd infra && npm run typecheck` → exit 0 — PASS
5. `cd infra && npm run synth` → exit 0, output `This app contains no stacks` (expected for empty stub) — PASS
6. No `*.template.json` files emitted under `cdk.out/` (only `manifest.json` + `tree.json`) — PASS

## TeamSyncConfig contract published

`getConfig()` returns the single deploy config consumed by Plans 13-02 / 13-04 onward:

| Field                    | Value                              | Source                  |
| ------------------------ | ---------------------------------- | ----------------------- |
| `account`                | `<aws-account-id>` (env override OK)   | HANDOFF / D-01          |
| `region`                 | `us-east-1`                        | D-01                    |
| `domain`                 | `teamsync.example.com`            | NET-01                  |
| `targetMonthlyBudgetUsd` | `50`                               | D-08                    |
| `ecrRepoName`            | `teamsync-app` (lowercase)         | RESEARCH F3             |
| `appRunnerServiceName`   | `TeamSync-app`                     | C-08                    |
| `costWarnEmail`          | `david@example.com`               | user context            |
| `atlas.projectId`        | `<atlas-project-id>`         | HANDOFF                 |
| `atlas.clusterName`      | `<atlas-cluster>`                 | HANDOFF                 |
| `atlas.databaseName`     | `<atlas-cluster>`                 | NET-04                  |
| `atlas.appUserName`      | `teamsync-app`                     | D-15                    |
| `github.repo`            | `example-org/team-sync`              | D-06                    |
| `github.releaseTagPattern` | `v2.0.*`                         | D-04 / D-06             |

Fail-fast guard: env-var override `CDK_TEAMSYNC_ACCOUNT` is validated against `^\d{12}$` and throws synth-time if malformed.

## Deviations from Plan

None — plan executed exactly as written. Acceptance criteria for all 7 tasks met on first pass; no Rule 1/2/3 auto-fixes required.

Implementation notes added beyond the strict plan text:
- Added small JSDoc comments on each `TeamSyncConfig` field to help downstream plans locate the source of each identifier without re-reading CONTEXT.md. Pure documentation; no behavior change.
- Added an `eslint-disable-next-line` on the `envProps` placeholder in `bin/infra.ts` so the unused-var lint (which Plans 02/04 will satisfy by consuming it) doesn't fail typecheck today.

## Out-of-Scope Notes (deferred to later plans)

- No stacks instantiated yet. Plan 13-02 adds `FoundationStack`; Plan 13-04 adds `AppStack`. Both will import `getConfig` and spread `envProps`.
- No AWS calls made. Per operator constraint, `cdk bootstrap`, `cdk deploy`, and any IAM-touching CLI command are explicitly held — gated on the example.com first-deployment AWS account verification.
- The `code/Dockerfile` is untouched per Pattern 12 (production-ready as-is for App Runner consumption in Plan 13-04).
- `code/package.json` not staged (operator preserves `--webpack` flag manually).

## Worktree

Branch: `worktree-agent-aa7827d58de34c48b`
Spawn-time toplevel: an agent worktree

## Self-Check: PASSED

Files exist (verified via `ls -la`):
- `infra/.gitignore` (129 bytes)
- `infra/package.json`
- `infra/tsconfig.json`
- `infra/cdk.json`
- `infra/bin/infra.ts`
- `infra/lib/config/environments.ts`
- `infra/package-lock.json`

Commits exist (verified via `git log --oneline`):
- `2a5b57f`, `cfc9f13`, `29cedaf`, `3a9227d`, `257fde8`, `160e67d`, `d2525e2`

`npm run synth` exits 0 with empty-app message — consistent with stub-stage expectations.
