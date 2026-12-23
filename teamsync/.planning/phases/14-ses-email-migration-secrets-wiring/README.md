[Showcase](../../../../README.md) › [TeamSync](../../../README.md) › [Planning](../../README.md) › **Phase 14: SES email migration and secrets wiring**

# Phase 14: SES email migration and secrets wiring

**Goal:** Email moved to Amazon SES with bounce handling, and Secrets Manager wiring.

**Projects:** [TeamSync](../../../README.md)

**In this folder:** 7 plans, 0 with execution summaries. See [how to read a phase](../../../../.planning/README.md#how-to-read-a-phase) for what each file type records.

## Plans

| # | What it covers | Plan | Summary |
|---|---|---|---|
| 01 | Lay the data-model + secret-staging foundation that the rest of Phase 14 builds on | [Plan](14-01-PLAN.md) | None |
| 02 | Build the full email framework library that Phase 14 (and future v2.1 PC-03 inbox emails) depends on | [Plan](14-02-PLAN.md) | None |
| 03 | Extend Phase 13's CDK stacks to wire all 4 secrets + SES infrastructure + SNS event topic + Lambda subscriber | [Plan](14-03-PLAN.md) | None |
| 04 | Implement the boot-time parser for the `GITHUB_APP_SECRET` whole-blob JSON env var (per D-06) | [Plan](14-04-PLAN.md) | None |
| 05 | Migrate the sole v1 nodemailer caller (`code/src/jobs/digest.ts`) to use the new `sendEmail()` lib gate from Plan 14-02, AND extract a reusable `getYesterdayActivity()` helper that Phase 12's git-digest cron will import | [Plan](14-05-PLAN.md) | None |
| 06 | Implement the Lambda handler that processes SES events from SNS, writes EmailEvent docs to MongoDB, and auto-suppresses accounts per D-14 thresholds | [Plan](14-06-PLAN.md) | None |
| 07 | Final wave | [Plan](14-07-PLAN.md) | None |

## Phase documents

| File | What it is |
|---|---|
| [14-CONTEXT.md](14-CONTEXT.md) | The decisions locked in before planning |
| [14-DISCUSSION-LOG.md](14-DISCUSSION-LOG.md) | The questions asked, and the answers that settled each decision |
| [14-FINDINGS.md](14-FINDINGS.md) | Phase 14: FINDINGS |
| [14-PATTERNS.md](14-PATTERNS.md) | Existing code patterns the plans follow |
| [14-RESEARCH.md](14-RESEARCH.md) | Technical research for the phase |
| [PLAN-CHECK-2026-05-21-round2.md](PLAN-CHECK-2026-05-21-round2.md) | Phase 14: Independent Plan-Check Round 2 (2026-05-21) |
| [PLAN-CHECK-2026-05-21.md](PLAN-CHECK-2026-05-21.md) | Phase 14: Independent Plan-Check (2026-05-21) |

---

[Showcase](../../../../README.md) › [TeamSync](../../../README.md) › [Planning](../../README.md) › **Phase 14: SES email migration and secrets wiring**
