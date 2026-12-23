[Showcase](../../../README.md) › [Underwriting system](../../../underwriting-system/README.md) › [Planning](../../../underwriting-system/PLANNING.md) › **Phase 10: MCA parser**

# Phase 10: MCA parser

**Goal:** The functional build of the broker desk: the project skeletons and Postgres schema, the Python parse worker with penny reconciliation, the merchant scrub and fraud signals, lender criteria and matching with the fit score, review and send, offer tracking and the 10 React screens (18 of 19 plans done; the hosting plan stopped at the account sign-in).

**Back to planning for:** [Underwriting system](../../../underwriting-system/PLANNING.md)

**In this folder:** 19 plans, 18 with execution summaries. See [how to read a phase](../../README.md#how-to-read-a-phase) for what each file type records.

## Plans

| # | What it covers | Plan | Summary |
|---|---|---|---|
| 01 | Wave 0 Foundation | [Plan](10-01-PLAN.md) | [Summary](10-01-SUMMARY.md) |
| 02 | Prisma Schema + SQLAlchemy Mirror | [Plan](10-02-PLAN.md) | [Summary](10-02-SUMMARY.md) |
| 03 | Synthetic Acceptance Fixtures | [Plan](10-03-PLAN.md) | [Summary](10-03-SUMMARY.md) |
| 04 | NestJS Structural Foundation (Auth + Tenancy + Audit) | [Plan](10-04-PLAN.md) | [Summary](10-04-SUMMARY.md) |
| 05 | Python Parse-Worker Core | [Plan](10-05-PLAN.md) | [Summary](10-05-SUMMARY.md) |
| 06 | Deal Intake + Consent Gate | [Plan](10-06-PLAN.md) | [Summary](10-06-SUMMARY.md) |
| 07 | Reconciliation Gate + Graceful Failure Ladder | [Plan](10-07-PLAN.md) | [Summary](10-07-SUMMARY.md) |
| 08 | SSE Emit Side + FE Shell | [Plan](10-08-PLAN.md) | [Summary](10-08-SUMMARY.md) |
| 09 | Merchant Scrub Profile | [Plan](10-09-PLAN.md) | [Summary](10-09-SUMMARY.md) |
| 10 | Lender Criteria Engine | [Plan](10-10-PLAN.md) | [Summary](10-10-SUMMARY.md) |
| 11 | Matching Engine | [Plan](10-11-PLAN.md) | [Summary](10-11-SUMMARY.md) |
| 12 | Cross-cutting invariants (metering + 5-min bound + req-14 lints) | [Plan](10-12-PLAN.md) | [Summary](10-12-SUMMARY.md) |
| 13 | Review + Simulated Send | [Plan](10-13-PLAN.md) | [Summary](10-13-SUMMARY.md) |
| 14 | Submission Tracking + Manual Responses + Offer Comparison | [Plan](10-14-PLAN.md) | [Summary](10-14-SUMMARY.md) |
| 15 | SUS Screens | [Plan](10-15-PLAN.md) | [Summary](10-15-SUMMARY.md) |
| 16 | SPEC Acceptance Gate | [Plan](10-16-PLAN.md) | [Summary](10-16-SUMMARY.md) |
| 17 | Duplicate Detection + Fraud-Signal Breadth | [Plan](10-17-PLAN.md) | [Summary](10-17-SUMMARY.md) |
| 18 | Analytics Dashboard + Team/Identity Admin | [Plan](10-18-PLAN.md) | [Summary](10-18-SUMMARY.md) |
| 19 | Wire the full local docker-compose stack (dedicated Postgres + NestJS API + Python worker + Vite FE) and deploy to Railway dev so the SUS MVP is shareable for internal bug-testing (D-22) | [Plan](10-19-PLAN.md) | None |

## Phase documents

| File | What it is |
|---|---|
| [10-CONTEXT.md](10-CONTEXT.md) | The decisions locked in before planning |
| [10-DISCUSSION-LOG.md](10-DISCUSSION-LOG.md) | The questions asked, and the answers that settled each decision |
| [10-FIT-SCORE-FORMULA.md](10-FIT-SCORE-FORMULA.md) | SUS Fit-Score Formula (Plan 10-11, req 10/13, D-13/D-14) |
| [10-MANUAL-VERIFY-DEFERRED.md](10-MANUAL-VERIFY-DEFERRED.md) | Phase 10: Deferred Manual Verification Sweep |
| [10-PATTERNS.md](10-PATTERNS.md) | Existing code patterns the plans follow |
| [10-PHASE-INTENT.md](10-PHASE-INTENT.md) | Phase 10: Standard Underwriting System (MCA broker underwriting platform) |
| [10-RESEARCH.md](10-RESEARCH.md) | Technical research for the phase |
| [10-SPEC.md](10-SPEC.md) | The phase's requirements |
| [10-VALIDATION.md](10-VALIDATION.md) | The test strategy: how each requirement gets checked |
| [deferred-items.md](deferred-items.md) | Deferred Items: Phase 10 (MCA Parser) |

---

[Showcase](../../../README.md) › [Underwriting system](../../../underwriting-system/README.md) › [Planning](../../../underwriting-system/PLANNING.md) › **Phase 10: MCA parser**
