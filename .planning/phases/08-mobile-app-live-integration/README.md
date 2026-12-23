[Showcase](../../../README.md) › [Planning](../../README.md) › **Phase 08: Mobile app live integration**

# Phase 08: Mobile app live integration

**Goal:** Wire the risk engine, Plaid Link and the app into one live vertical slice: connecting a brokerage produces a live verdict.

**Back to planning for:** [Card app](../../../card-app/PLANNING.md) · [Card API](../../../card-api/PLANNING.md) · [Risk engine monitor](../../../risk-engine/PLANNING.md)

**In this folder:** 12 plans, 12 with execution summaries. See [how to read a phase](../../README.md#how-to-read-a-phase) for what each file type records.

## Plans

| # | What it covers | Plan | Summary |
|---|---|---|---|
| 01 | Wave 0 RED Test Scaffolds | [Plan](08-01-PLAN.md) | [Summary](08-01-SUMMARY.md) |
| 02 | Surface LTV into the consumer verdict | [Plan](08-02-PLAN.md) | [Summary](08-02-SUMMARY.md) |
| 03 | Bearer Guard + Scoped Roles + CORS Allowlist | [Plan](08-03-PLAN.md) | [Summary](08-03-SUMMARY.md) |
| 04 | Engine Lift Core (sim / SessionStore / listeners) | [Plan](08-04-PLAN.md) | [Summary](08-04-SUMMARY.md) |
| 05 | Sim REST + SSE Control Surface Port | [Plan](08-05-PLAN.md) | [Summary](08-05-SUMMARY.md) |
| 06 | DB-as-bus (NOTIFY + pg LISTEN + scoped SSE + GET /risk/:userId) | [Plan](08-06-PLAN.md) | [Summary](08-06-SUMMARY.md) |
| 07 | Massive Capabilities Gate | [Plan](08-07-PLAN.md) | [Summary](08-07-SUMMARY.md) |
| 08 | Real Plaid Link + Live Verdict Wiring | [Plan](08-08-PLAN.md) | [Summary](08-08-SUMMARY.md) |
| 09 | Massive Market-Data Adapter (Supplement-Fallback) | [Plan](08-09-PLAN.md) | [Summary](08-09-SUMMARY.md) |
| 10 | 4-State Demo Seed Roster + GET /dev/roster | [Plan](08-10-PLAN.md) | [Summary](08-10-SUMMARY.md) |
| 11 | dev/ops Monitor (Risk Engine Simulator Repurpose) | [Plan](08-11-PLAN.md) | [Summary](08-11-SUMMARY.md) |
| 12 | SPEC Req 1 Parity Gate | [Plan](08-12-PLAN.md) | [Summary](08-12-SUMMARY.md) |

## Phase documents

| File | What it is |
|---|---|
| [08-CONTEXT.md](08-CONTEXT.md) | The decisions locked in before planning |
| [08-DEMO-WALKTHROUGH.md](08-DEMO-WALKTHROUGH.md) | Phase 8 Demo Walkthrough |
| [08-DISCUSSION-LOG.md](08-DISCUSSION-LOG.md) | The questions asked, and the answers that settled each decision |
| [08-MANUAL-VERIFY-DEFERRED.md](08-MANUAL-VERIFY-DEFERRED.md) | Phase 08: Deferred Manual Verification Sweep |
| [08-PATTERNS.md](08-PATTERNS.md) | Existing code patterns the plans follow |
| [08-RESEARCH.md](08-RESEARCH.md) | Technical research for the phase |
| [08-REVIEW-FIX.md](08-REVIEW-FIX.md) | The fixes applied for the review findings |
| [08-REVIEW.md](08-REVIEW.md) | A code review of the phase's changes |
| [08-SPEC.md](08-SPEC.md) | The phase's requirements |
| [08-VALIDATION.md](08-VALIDATION.md) | The test strategy: how each requirement gets checked |
| [08-VERIFICATION.md](08-VERIFICATION.md) | A goal-backward check that the phase delivered what it promised |
| [08-demo-account-picker.png](08-demo-account-picker.png) | Screenshot: demo account picker |
| [MASSIVE-CAPABILITIES.md](MASSIVE-CAPABILITIES.md) | Massive Capabilities: Risk-Engine Input MD (D-21 / D-22) |

---

[Showcase](../../../README.md) › [Planning](../../README.md) › **Phase 08: Mobile app live integration**
