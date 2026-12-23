[Showcase](../../../README.md) › [Cloud platform](../../../cloud-platform/README.md) › [Planning](../../../cloud-platform/PLANNING.md) › **Phase 02: Monorepo and infrastructure**

# Phase 02: Monorepo and infrastructure

**Goal:** Stand up the backend skeleton and the AWS platform it runs on: the monorepo with the NestJS API and Prisma, the CDK stacks for staging and production, and a production-grade IAM posture for the AWS Organization (Identity Center with MFA, CDK bootstrap across three accounts, service control policies, an organization-wide CloudTrail and code-managed IAM), ending with the first deploy.

**Back to planning for:** [Cloud platform](../../../cloud-platform/PLANNING.md)

**In this folder:** 10 plans, 10 with execution summaries. See [how to read a phase](../../README.md#how-to-read-a-phase) for what each file type records.

## Plans

| # | What it covers | Plan | Summary |
|---|---|---|---|
| 01 | The monorepo: Turborepo with a NestJS API, structured logging with PII redaction, a health endpoint and a multi-stage Docker image | [Plan](02-01-PLAN.md) | [Summary](02-01-SUMMARY.md) |
| 02 | Prisma on PostgreSQL, a local database in Docker Compose, and a health check that reports database connectivity | [Plan](02-02-PLAN.md) | [Summary](02-02-SUMMARY.md) |
| 03 | The base CDK stacks: a three-tier VPC, Aurora PostgreSQL, Redis, a KMS key, Secrets Manager credentials, the API log group and a WAF | [Plan](02-03-PLAN.md) | [Summary](02-03-SUMMARY.md) |
| 04 | The EKS and pipeline stacks, the Kustomize manifests for staging and production, and a GitHub Actions CI workflow | [Plan](02-04-PLAN.md) | [Summary](02-04-SUMMARY.md) |
| 05 | The compliance folder and the three policy briefs the IAM work builds on: access control, incident response, and data and cloud | [Plan](02-05-PLAN.md) | [Summary](02-05-SUMMARY.md) |
| 06 | IAM Identity Center with two permission sets (everyday infrastructure deploys, and an on-demand SCP enforcer), the developer's user with two-device MFA, and root MFA checked on all three accounts | [Plan](02-06-PLAN.md) | [Summary](02-06-SUMMARY.md) |
| 07 | CDK bootstrap across the three accounts, so deploys chain from the management account into staging and production | [Plan](02-07-PLAN.md) | [Summary](02-07-SUMMARY.md) |
| 08 | The organization and logging stacks in the management account: three SCPs in audit mode, and the organization-wide CloudTrail with 7-year Object Lock | [Plan](02-08-PLAN.md) | [Summary](02-08-SUMMARY.md) |
| 09 | The IAM stack (cross-account audit role, MFA policy, SCP-equivalent policies and the synth-time key-policy check) and the AWS Config admin-access rule in all three accounts | [Plan](02-09-PLAN.md) | [Summary](02-09-SUMMARY.md) |
| 10 | The close-out: each SCP flipped to enforce in turn, the CEO's sign-off on two risk acceptances, a canary deploy, the temporary admin user deleted, and the application stacks deployed to staging and production (the pipeline deferred) | [Plan](02-10-PLAN.md) | [Summary](02-10-SUMMARY.md) |

## Phase documents

| File | What it is |
|---|---|
| [02-06-IDC-VERIFICATION.md](02-06-IDC-VERIFICATION.md) | Plan 06's verification record: Identity Center, the permission sets and root MFA |
| [02-07-BOOTSTRAP-VERIFICATION.md](02-07-BOOTSTRAP-VERIFICATION.md) | Plan 07's verification record: the CDK bootstrap, traced through CloudTrail |
| [02-08-V5A-PREFLIGHT.md](02-08-V5A-PREFLIGHT.md) | Plan 08's pre-flight check that S3 Object Lock behaves as expected before the log bucket was created |
| [02-09-V6-VERIFICATION.md](02-09-V6-VERIFICATION.md) | Plan 09's verification record: the IAM stack and the key-policy check |
| [02-10-FINAL-DEPLOY-GATE.md](02-10-FINAL-DEPLOY-GATE.md) | Plan 10's gate: every upstream check that had to pass before the final deploy |
| [02-10-SCP-ENFORCEMENT-LOG.md](02-10-SCP-ENFORCEMENT-LOG.md) | Plan 10's log of each SCP's flip from audit to enforce |
| [02-10-SCP-OBSERVATION.md](02-10-SCP-OBSERVATION.md) | Plan 10's observation window: CloudTrail checked for anything the SCPs would block, before enforcing them |
| [02-10-Task7-infra-state.md](02-10-Task7-infra-state.md) | Plan 10's infrastructure state and findings before the final deploy |
| [02-10-Task7-pipeline-deferred.md](02-10-Task7-pipeline-deferred.md) | Why the pipeline stack's deploy was deferred, and how to resume it |
| [02-CONTEXT.md](02-CONTEXT.md) | The decisions locked in before planning |
| [02-RESEARCH.md](02-RESEARCH.md) | Technical research for the phase |
| [02-VALIDATION.md](02-VALIDATION.md) | The test strategy: how each requirement gets checked |

---

[Showcase](../../../README.md) › [Cloud platform](../../../cloud-platform/README.md) › [Planning](../../../cloud-platform/PLANNING.md) › **Phase 02: Monorepo and infrastructure**
