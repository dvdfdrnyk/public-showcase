# Phase 8: Risk Engine ↔ App Demo Integration - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-05-28
**Phase:** 8-mobile-app-live-integration (expanded → "Risk Engine ↔ App Demo Integration")
**Areas discussed:** Plaid entry point, Verdict surface + refresh, Demo account model, Dev/ops monitor nav, Seed portfolios & roster, Massive supplement strategy, Multi-day simulation, Monitor error/observability

> Requirements were locked by `08-SPEC.md` (15 reqs). This discussion covered implementation (HOW) decisions only.

---

## Plaid Entry Point

| Question | Selected |
|----------|----------|
| Primary connect entry point | **A (Home/Invest CTA)** — user added: **AND** C (post-sign-in prompt for first-time users) |
| Replace mock PlaidModal | **A — real `react-plaid-link` SDK** (embed/popup/redirect per app structure) |
| After successful connect | **A — auto-navigate to Card verdict** |

**Notes:** Connect is reachable from the main app (not a forced gate) since the demo includes unconnected users.

---

## Verdict Surface + Refresh

| Question | Selected |
|----------|----------|
| Where verdict displays | **A — Card screen (D-19/D-20)**, + route live values into **all existing display sites** (more surfaces = later stage) |
| APR incentive (unconnected) | **A — "connect to unlock ~12%" prompt** |
| Re-assessment triggers | **A — connect + Plaid webhook + manual refresh** |

---

## Demo Account Model

| Question | Selected |
|----------|----------|
| Mock accounts vs live pipeline | **C — Unify (mock → engine-backed)** |
| Live user provisioning | **A — pre-seeded 4 states** |
| Data routing | **C — everything live** (mock Plaid portfolios treated as real positions) |

**Notes:** Unified fully-live model supersedes Phase 7's scripted-mock-data path. No scripted fallback → engine reliability is load-bearing (flagged for planning).

---

## Dev/Ops Monitor Navigation

| Question | Selected |
|----------|----------|
| Cross-portfolio layering | **C — Both** (overview list + in-dashboard switcher → reused dashboard) |
| Access model | **A — role-gated separate app** |
| Overview row content | **C — full risk detail inline** |

**Notes:** Reuse all existing simulator elements, zero deletions/regressions (SPEC Req 8).

---

## Seed Portfolios & Roster

| Question | Selected |
|----------|----------|
| Roster organization | **A — curated matrix** (bucket spread + 4 states) |
| Holdings source | **A + C** — custom Sandbox data; exact per-account compositions planner-determined |
| Ineligible case | **Partial A** — use the Phase 5.1 filter as source of truth (expandable later); don't hardcode a specific type |
| Demo reset | **A (dev-gated)** — but accounts **persist + evolve over multiple simulated days** (real-use simulation) |

---

## Massive Supplement Strategy

| Question | Selected |
|----------|----------|
| Role vs Yahoo | **C — defer**: blocking mid-buildout research task → capabilities MD → risk-engine team decides role → question resurfaces |
| Value expected | **All four** (real-time/intraday, fundamentals/reference, reliability/SLA, broader coverage) — pending research MD |
| Degradation behavior | **A — graceful fallback** (Massive↔Yahoo↔cached, never crash) |

**Notes:** Role decision is gated; positioned mid-buildout (after translation + basic wiring), exact position TBD. Research output = a readable MD forwarded to the risk-engine team.

---

## Multi-Day Simulation

| Question | Selected |
|----------|----------|
| Day advancement | **A + C** — per-account dev-selectable: simulated time (variable speed) **or** real-time data |
| Drift driver | **A now (price-movement only)**; spend simulator (B) deferred to future |

**Notes:** Spend-simulator future design: seed params (avg spend/week, avg utilization/month) → randomized per-user transaction generation.

---

## Monitor Error/Observability

| Question | Selected |
|----------|----------|
| Pipeline diagnostics | **A — full pipeline health** (Plaid status/errors, ingestion, compute errors, eligibility, staleness, NOTIFY/push) |
| Eligibility reason codes | **A — surfaced in the monitor** (hidden from cardholders) |
| Activity feed | **A — live event/error feed** |

---

## Claude's Discretion

- `react-plaid-link` integration method (embed/popup/redirect)
- Per-account Sandbox holdings compositions realizing each state
- Which specific Phase 5.1 reject case the ineligible account uses
- Monitor layout/visual details (within reuse-everything constraint)
- Verdict push transport (WS vs SSE) — deferred to planner/research

## Deferred Ideas

- Spend simulator (seed-param-driven randomized transactions)
- Verdict push transport (WS vs SSE)
- Massive role decision (post-research, blocking mid-buildout gate)
- SPEC-noted upgrades: continuous-stream-to-app, full-simulator monitor, rich profile library, byte-identical parity, granular Plaid errors
- New Massive-derived engine outputs (out of scope)
- Verdict on additional app surfaces
- Cognito / real auth (AWS migration)
- `apps/api` → `4. Code/risk-engine/backend/` relocation (parity-gated, separate todo)
