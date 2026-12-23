---
phase: 2
slug: monorepo-infrastructure
status: draft
nyquist_compliant: false
wave_0_complete: false
created: 2026-03-26
---

# Phase 2 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property               | Value                                       |
| ---------------------- | ------------------------------------------- |
| **Framework**          | jest 29.x (NestJS default)                  |
| **Config file**        | `apps/api/jest.config.ts` — Wave 0 installs |
| **Quick run command**  | `pnpm --filter api test --passWithNoTests`  |
| **Full suite command** | `pnpm turbo test`                           |
| **Estimated runtime**  | ~30 seconds                                 |

---

## Sampling Rate

- **After every task commit:** Run `pnpm --filter api test --passWithNoTests`
- **After every plan wave:** Run `pnpm turbo test`
- **Before `/gsd:verify-work`:** Full suite must be green
- **Max feedback latency:** 30 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Test Type | Automated Command                                | File Exists | Status     |
| ------- | ---- | ---- | ----------- | --------- | ------------------------------------------------ | ----------- | ---------- |
| 2-01-01 | 01   | 0    | FOUND-01    | build     | `pnpm turbo build`                               | ❌ W0       | ⬜ pending |
| 2-01-02 | 01   | 1    | FOUND-01    | build     | `pnpm turbo build`                               | ❌ W0       | ⬜ pending |
| 2-02-01 | 02   | 1    | FOUND-02    | e2e       | `curl http://localhost:3000/health`              | ❌ W0       | ⬜ pending |
| 2-02-02 | 02   | 1    | FOUND-02    | unit      | `pnpm --filter api test --passWithNoTests`       | ❌ W0       | ⬜ pending |
| 2-03-01 | 03   | 2    | FOUND-03    | migration | `pnpm --filter api prisma migrate status`        | ❌ W0       | ⬜ pending |
| 2-04-01 | 04   | 2    | FOUND-05    | infra     | `aws cloudformation describe-stacks`             | manual      | ⬜ pending |
| 2-05-01 | 05   | 2    | FOUND-06    | log       | `pnpm --filter api start:dev 2>&1 \| grep level` | ❌ W0       | ⬜ pending |
| 2-06-01 | 06   | 3    | FOUND-07    | ci        | `gh workflow run ci.yml`                         | ❌ W0       | ⬜ pending |

_Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky_

---

## Wave 0 Requirements

- [ ] `apps/api/src/__tests__/health.spec.ts` — stub health endpoint test for FOUND-02
- [ ] `apps/api/src/__tests__/app.module.spec.ts` — stub module load test for FOUND-02
- [ ] `apps/api/jest.config.ts` — jest config if not scaffolded by NestJS CLI
- [ ] `packages/tsconfig/base.json` — shared TS config stub for FOUND-01

_Wave 0 must be committed before any feature tasks begin._

---

## Manual-Only Verifications

| Behavior                      | Requirement | Why Manual                              | Test Instructions                                                         |
| ----------------------------- | ----------- | --------------------------------------- | ------------------------------------------------------------------------- |
| CDK deploys staging stack     | FOUND-05    | Requires AWS account credentials        | `cd infra && npx cdk deploy --context env=staging` — verify stack outputs |
| ArgoCD syncs to EKS           | FOUND-07    | Requires live EKS cluster               | Check ArgoCD UI app health status shows Synced/Healthy                    |
| CodePipeline triggers on push | FOUND-07    | Requires AWS account and GitHub webhook | Push to main, verify pipeline starts in AWS console                       |
| Aurora connection from local  | FOUND-03    | Requires VPC access / bastion           | `pnpm --filter api prisma migrate status` against staging DB URL          |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 30s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
