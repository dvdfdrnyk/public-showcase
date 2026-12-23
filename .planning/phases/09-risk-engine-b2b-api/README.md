[Showcase](../../../README.md) › [Planning](../../README.md) › **Phase 09: Risk engine B2B API**

# Phase 09: Risk engine B2B API

**Goal:** Sell the risk engine to lenders as a multi-tenant API: three ways in (raw holdings, Plaid Hosted Link, a delegated Plaid token), reports trimmed by tier, API keys, rate limits, a developer dashboard and a WAF gateway. 14 plans executed, UAT signed off.

**Back to planning for:** [risk-core](../../../risk-core/PLANNING.md) · [B2B API](../../../b2b-api/PLANNING.md)

**In this folder:** 14 plans, 14 with execution summaries. See [how to read a phase](../../README.md#how-to-read-a-phase) for what each file type records.

## Plans

| # | What it covers | Plan | Summary |
|---|---|---|---|
| 01 | Wave-0 Scaffolding + Parity Baseline | [Plan](09-01-PLAN.md) | [Summary](09-01-SUMMARY.md) |
| 02 | D-24 Engine Extraction + [BLOCKING] Parity Gate | [Plan](09-02-PLAN.md) | [Summary](09-02-SUMMARY.md) |
| 03 | API-Key Auth Subsystem | [Plan](09-03-PLAN.md) | [Summary](09-03-SUMMARY.md) |
| 04 | FIELD_TIERS Single-Source-of-Truth + Serializer + OpenAPI Generator | [Plan](09-04-PLAN.md) | [Summary](09-04-SUMMARY.md) |
| 05 | Postgres Persistence Schema + BOLA Reports Repository + Append-Only Audit | [Plan](09-05-PLAN.md) | [Summary](09-05-SUMMARY.md) |
| 06 | Mode-A Raw-Holdings Synchronous Underwrite + Safe-Error Filter | [Plan](09-06-PLAN.md) | [Summary](09-06-SUMMARY.md) |
| 07 | Hybrid Rate Limiting (D-11 full algo) + Shadow Cost Meter | [Plan](09-07-PLAN.md) | [Summary](09-07-SUMMARY.md) |
| 08 | Multi-tenant App Wiring + [BLOCKING] Migration + BOLA/Tenancy e2e | [Plan](09-08-PLAN.md) | [Summary](09-08-SUMMARY.md) |
| 09 | Mode B (Plaid Hosted Link) + Mode C (Delegated Token) | [Plan](09-09-PLAN.md) | [Summary](09-09-SUMMARY.md) |
| 10 | Async-Bulk pg-boss Job Class + Idempotency-Key Interceptor | [Plan](09-10-PLAN.md) | [Summary](09-10-SUMMARY.md) |
| 11 | Versioned OpenAPI 3 Spec from FIELD_TIERS + Decorators + Getting-Started | [Plan](09-11-PLAN.md) | [Summary](09-11-SUMMARY.md) |
| 12 | API Gateway + WAF (Traefik + Coraza/OWASP-CRS) | [Plan](09-12-PLAN.md) | [Summary](09-12-SUMMARY.md) |
| 13 | Self-Service Developer Dashboard (D-15/16) | [Plan](09-13-PLAN.md) | [Summary](09-13-SUMMARY.md) |
| 14 | LendAPI Integration Research Markdown | [Plan](09-14-PLAN.md) | [Summary](09-14-SUMMARY.md) |

## Phase documents

| File | What it is |
|---|---|
| [09-CONTEXT.md](09-CONTEXT.md) | The decisions locked in before planning |
| [09-DEMO-WALKTHROUGH.md](09-DEMO-WALKTHROUGH.md) | The original walkthrough for running and demoing the API end to end, with the original monorepo's steps. To run this copy, see the [B2B API README](../../../b2b-api/README.md) |
| [09-DISCUSSION-LOG.md](09-DISCUSSION-LOG.md) | The questions asked, and the answers that settled each decision |
| [09-HUMAN-UAT.md](09-HUMAN-UAT.md) | User acceptance testing: the gateway, the dashboard and the security fixes, all passed |
| [09-PATTERNS.md](09-PATTERNS.md) | Existing code patterns the plans follow |
| [09-PHASE-INTENT.md](09-PHASE-INTENT.md) | The phase intent: the founder's framing, the data-flow decision, scoped keys and open gates |
| [09-REPORT-EXPANSION-ANALYSIS.md](09-REPORT-EXPANSION-ANALYSIS.md) | Which extra report fields are feasible and at what cost: the input to phase 9.1 |
| [09-RESEARCH.md](09-RESEARCH.md) | Technical research for the phase |
| [09-REVIEW-FIX.md](09-REVIEW-FIX.md) | The fixes applied for the review findings |
| [09-REVIEW.md](09-REVIEW.md) | A code review of the phase's changes |
| [09-SPEC.md](09-SPEC.md) | The phase's requirements |
| [09-VALIDATION.md](09-VALIDATION.md) | The test strategy: how each requirement gets checked |
| [09-VERIFICATION.md](09-VERIFICATION.md) | A goal-backward check that the phase delivered what it promised |
| [deferred-items.md](deferred-items.md) | Out-of-scope issues found during execution, deferred |

---

[Showcase](../../../README.md) › [Planning](../../README.md) › **Phase 09: Risk engine B2B API**
