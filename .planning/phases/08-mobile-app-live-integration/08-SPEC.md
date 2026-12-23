# Phase 8: Risk Engine ↔ App Demo Integration — Specification

> Expanded in place from the original Phase 8 "Mobile App — Live Integration." The individual pieces are Phase 4 (Plaid) / 6 (risk engine) / 7 (app) work; **wiring them together into a cohesive, demo-able vertical slice is Phase 8.**

**Created:** 2026-05-28
**Ambiguity score:** 0.14 (gate: ≤ 0.20)
**Requirements:** 15 locked

## Goal

Wire the built risk engine, a real Plaid Link flow, and the `standard-card` app together — on the production NestJS stack against Plaid **Sandbox** — so that connecting a brokerage produces a live risk verdict (**credit limit, LTV, APR tier**) surfaced in the app within ~5s and observable across all portfolios in a dev/ops monitoring frontend.

## Background

Grounded in the current codebase:

- **Built risk engine** = standalone **Express + React** at `4. Code/risk-engine/`. Computes VaR / SBLOC-LTV / concentration + a credit calc (`risk/credit.js`) over **seeded/generated portfolios + Yahoo** prices; **in-memory** (Map + immer + EventEmitter); SSE per-tick stream. It has **no Plaid input**, **no consumer-facing verdict object**, **no auth**, **no DB persistence**.
- **`apps/api` (NestJS)** already holds the lifted **math + compute** (`risk-engine/compute/{var,credit,concentration,sensitivity}` + `math/*`), the **Plaid `portfolio` module** (client/refresh/secrets/webhooks — Phase 4), **`eligibility`** (Phase 5.1, with reason codes + portfolio-level reject), **`market-data`** (Yahoo), `risk-input.adapter.ts`, and `prisma`. The **sim engine, lifecycle, driver loop, SessionStore, SSE/REST control surface, listeners, and order-mutation layers are NOT yet lifted** — they remain Express-only.
- **`standard-card`** app: Plaid is a **MOCK** (`src/components/PlaidModal.tsx` — no `react-plaid-link`, no token exchange; `linkAccount` flips local state; data from `mockData.ts`). No backend wiring.
- **Railway demo-boundary doc** (`.planning/todos/pending/2026-05-15-railway-demo-pipeline-hosting.md`) locks: **DB-as-bus on Postgres** (snapshots + `NOTIFY`), **bearer-token** auth, **Plaid Sandbox only**, demo → Railway / production → EKS.

**The gap (= this phase):** finish the Express→NestJS lift into one service, build the real Plaid Link flow, feed Plaid holdings into the engine, emit the verdict over a DB-as-bus API/webhook layer, surface it in the app + a dev/ops monitor, port the continuous sim, integrate Massive as a supplemental feed, and gate access with bearer-token role tiers.

## Requirements

1. **Engine lift (Express→NestJS, one service)**: Port the remaining engine layers into the single NestJS service.
   - Current: `apps/api/src/risk-engine/` has math + compute only; sim engine, lifecycle, driver loop, SessionStore, SSE/REST control surface, listeners (`risk→analytics→portfolio`), and order/portfolio-mutation layers are Express-only at `4. Code/risk-engine/backend/`.
   - Target: the full engine runs inside the one NestJS service, preserving listener-attachment order and Beta-6 math fidelity.
   - Acceptance: the NestJS service exposes the sim/SSE/REST control surface; ported parity suite is green; fixed seed-portfolio outputs match the Express engine within a defined numerical tolerance; manual dev-frontend walkthrough signs off.

2. **Real Plaid Link flow (Sandbox)**: `standard-card` gets a real Plaid Link connection, replacing the mock.
   - Current: `PlaidModal.tsx` is a labeled mock (no `react-plaid-link`, no token exchange; accounts from `mockData.ts`).
   - Target: real `react-plaid-link` widget → backend `link/token` + `link/exchange` against **Plaid Sandbox** keys → access token persisted; production-shape code (same client/secrets/DTOs production will use).
   - Acceptance: in test, completing the Sandbox Link flow exchanges a `public_token` → `access_token` server-side and persists a linked item; the connected path uses no mock data.

3. **Plaid holdings → engine input, multi-account aggregated**: ingested Sandbox holdings feed the engine; ≥2 accounts aggregate into one portfolio.
   - Current: engine consumes seeded portfolios; no live Plaid→engine path; `risk-input.adapter.ts` exists but isn't fed from a live connection.
   - Target: holdings (ticker/qty/value/cost basis) from ALL linked accounts aggregate into ONE portfolio passed to the engine via the adapter (full PORT-02).
   - Acceptance: a user with ≥2 linked Sandbox brokerages produces one aggregated portfolio in the engine; aggregated holdings count = sum across accounts.

4. **Verdict computation + output {credit limit, LTV, APR tier}**: engine emits the consumer-facing verdict.
   - Current: engine computes credit/LTV internally (SSE/sim-shaped); no `{credit limit, LTV, APR tier}` object for consumers.
   - Target: engine produces a RiskProfile `{credit limit, LTV, APR tier}` from the portfolio; APR tier = ~12% (connected) / ~30% (unconnected) per APR-01; credit limit + LTV from the engine's existing credit calc.
   - Acceptance: verdict for a connected eligible user returns credit limit > 0, an LTV value, and APR tier ~12%; for an unconnected user returns APR ~30%.

5. **APR connect→re-assess→flip**: connecting flips the tier live.
   - Current: no connection-state-driven re-assessment.
   - Target: a connected-state change triggers re-assessment; tier flips ~30%→~12% (assessment-time evaluation — NOT LendAPI's ongoing-transition rule engine).
   - Acceptance: a demo user starting unconnected (~30%) connects via Plaid → re-assessment → verdict updates to ~12% + real limit/LTV, surfaced live in-app.

6. **Risk Engine API / webhook fan-out on DB-as-bus (Postgres)**: durable integration bus.
   - Current: engine state in-memory; no DB persistence; no consumer fan-out.
   - Target: engine writes risk snapshots to Postgres (`risk_calcs` + engine-state tables); emits `NOTIFY 'risk_updated:{userId}'` on write; consumers receive a push (WS/SSE) then REST-read the latest snapshot.
   - Acceptance: an engine write produces a DB row + a NOTIFY observable via `psql LISTEN`; a consumer REST-read returns the latest snapshot for that user.

7. **App verdict display (live push, ≤ ~5s)**: cardholder app shows `{credit limit, LTV, APR tier}`, fresh.
   - Current: app shows mock data; no backend verdict.
   - Target: app subscribes to the push, fetches the verdict on `risk_updated`, displays credit limit + LTV + APR tier with no manual refresh.
   - Acceptance: after connecting in test, the verdict appears in-app within ~5s with no reload/restart. *(Continuous-stream to the app is a noted future upgrade if ~5s proves too slow.)*

8. **Dev/ops monitoring frontend (cross-portfolio + live sim; zero regression)**: the repurposed simulator frontend.
   - Current: `4. Code/risk-engine/frontend/` is the standalone single-session simulator (against Express).
   - Target: repointed at the NestJS API; gains a cross-portfolio list (all demo users + latest verdict) + a live continuous-sim view for a selected portfolio. **ALL existing simulator elements preserved — zero deletions/regressions.**
   - Acceptance: monitor lists all seeded users with their latest verdict AND shows the live sim for a selected portfolio; a regression pass confirms every pre-existing simulator card/feature still works. *(Full-simulator-as-monitor + continuous-stream are noted end-of-buildout upgrades.)*

9. **Continuous simulation ported + accessible**: the GBM/Merton sim runs server-side in NestJS.
   - Current: continuous sim (tick loop + SSE) is Express-only.
   - Target: ported into the NestJS service; observable via the dev/ops monitor.
   - Acceptance: a sim session runs in the NestJS service and streams ticks observable in the dev/ops monitor.

10. **Portfolio source toggle (synthetic ↔ real)**: the sim accepts both sources.
    - Current: sim runs on synthetic/seeded portfolios only.
    - Target: engine/sim accepts both synthetic and real-Plaid-derived portfolios; synthetic is the default; selecting a connected real portfolio as the sim source is a toggle, available once the Plaid→engine path (Req 3) is wired.
    - Acceptance: toggling a connected portfolio into the sim runs the sim on its real holdings. *(New Massive-derived outputs are excluded — see Req 14.)*

11. **Bearer-token auth + two scoped roles**: minimal demo access control.
    - Current: no auth on the engine/API; `standard-card` uses a mock session.
    - Target: bearer-token + CORS; `cardholder` role scoped to its own userId; `dev/ops` role reads across all portfolios + drives the sim. No Cognito.
    - Acceptance: a cardholder token cannot read another user's verdict (denied/empty); a dev/ops token reads all portfolios + can drive the sim.

12. **Eligibility integration — generic access-denied**: ineligible portfolios fail closed without leaking rules.
    - Current: Phase 5.1 eligibility produces reason codes + portfolio-level reject in `apps/api`.
    - Target: an ineligible / portfolio-level reject → cardholder app shows ONE **generic "access denied" message, identical for all filter-failure reasons** (no rule-specifics). Phase 5.1 reason codes are preserved internally (logs + dev/ops monitor) and never sent to the cardholder.
    - Acceptance: an ineligible Sandbox portfolio → app renders the generic denial gracefully (no crash/blank, no rule detail); the specific reason code is present in logs/monitor but absent from the cardholder-facing response.

13. **Plaid failure / cancel handling**: graceful + retryable.
    - Current: the mock modal just closes.
    - Target: Link cancel/failure → app returns to pre-connect state, shows a retry affordance, no crash, no partial/corrupt verdict persisted.
    - Acceptance: cancel mid-Link → app stable + retryable; simulated Link error → clear message + retry; no orphaned access token or partial verdict row. *(Granular per-error-code messaging is a noted debug-time upgrade.)*

14. **Massive parse-in (supplemental, smoke-tested)**: new market-data vendor wired without changing outputs.
    - Current: market data = Yahoo only (`market-data` module); no Massive.
    - Target: Massive (docs: https://massive.com/docs) is researched; the engine is modified to accept/parse Massive market data into its **existing** outputs; Yahoo stays the primary feed; Massive is wired + smoke-tested. New Massive-derived outputs are out of scope.
    - Acceptance: a Massive smoke test is reachable + returns data; the engine parses Massive-sourced data and produces its existing outputs unchanged in shape; the demo done-state does NOT depend on Massive being the primary feed.
    - **⮕ This is the V1 contract (accurate as shipped). LONG-TERM (set 2026-06-01): Massive becomes the PERMANENT PRIMARY and Yahoo is fully retired in the v2 demo — paid-tier-gated, identical outputs.** See `MASSIVE-CAPABILITIES.md` (LONG-TERM DIRECTION banner) + `.planning/todos/pending/2026-06-01-massive-primary-swap-v2.md`. The v1 supplement-fallback above stands until the paid trigger fires.

15. **Demo seed data — 4 key states**: fixtures + Sandbox cover the verdict surface.
    - Current: no seeded demo users for the live pipeline.
    - Target: seed fixtures + Plaid Sandbox provide ≥4 profiles: eligible-connected (→~12%), unconnected (→~30%), ineligible/portfolio-reject (→generic denial), and multi-account (≥2 brokerages aggregated).
    - Acceptance: each of the 4 states is reachable in the demo and yields its expected verdict outcome. *(A rich profile library is a noted end-of-buildout upgrade.)*

## Boundaries

**In scope:**
- Express→NestJS engine lift into one service (sim + lifecycle + SessionStore + listeners + SSE/REST control surface + orders)
- Real `react-plaid-link` flow against Plaid **Sandbox** + token exchange + holdings ingest
- Plaid holdings → engine input, with multi-account aggregation
- Verdict output `{credit limit, LTV, APR tier}` + connect→re-assess→tier-flip
- Risk Engine API/webhook layer on **DB-as-bus (Postgres + NOTIFY)**
- App verdict display with live push (~5s)
- Dev/ops monitoring frontend (cross-portfolio + live sim), reusing all existing simulator elements with zero regression
- Continuous simulation ported to NestJS + portfolio source toggle (synthetic ↔ real)
- Bearer-token auth + two scoped roles (cardholder / dev-ops)
- Eligibility integration with a generic access-denied cardholder message
- Plaid failure/cancel handling
- Massive integration as a supplemental feed (parsed into existing outputs, smoke-tested)
- 4-state demo seed data

**Out of scope:**
- **Cognito / real auth** — deferred to the AWS migration; demo uses bearer-token (locked this session)
- **LendAPI ongoing tier-transition rule engine** — Phase 6.5; demo's tier flip is assessment-time re-evaluation only
- **New Massive-derived outputs** — later upgrade; Phase 8 only parses Massive into the engine's *existing* outputs
- **Production EKS hosting** — demo runs local + Railway; EKS is the production target, not this phase
- **`apps/api` → `4. Code/risk-engine/backend/` relocation** — separate parity-gated todo (`2026-05-28-relocate-nestjs-monorepo-to-4-code.md`), executed only after this lift is verified
- **Real (Plaid Development/Production) tokens** — Sandbox only, per the Railway demo boundary
- **Noted future upgrades (explicitly NOT this phase):** continuous-stream-to-app, full-simulator-as-monitor, rich profile library, byte-identical parity, granular Plaid error messaging
- **IBKR / collateral custody** (Phase 5, post-MVP); **cashback / inactivity fee / Metro 2 furnishing** (Phase 6.5)
- **Decomposition into sub-phases/waves** — deferred to `/gsd:discuss-phase 8` / `/gsd:plan-phase 8` (user chose "decide after spec-phase")

## Constraints

- **DB-as-bus on Postgres**: engine writes snapshots + `NOTIFY 'risk_updated:{userId}'`; consumers push-then-REST-read.
- **Auth**: bearer-token + CORS; two roles (cardholder own-scope / dev-ops all-scope); no Cognito.
- **Plaid Sandbox only** — no Development/Production tokens (Railway demo boundary; market data via Massive/Yahoo is fine — public data).
- **One NestJS service**; the lift must preserve the `risk → analytics → portfolio` listener-attachment order and Beta-6 math fidelity (Z-constants verbatim, line-ref comments).
- **Verdict freshness** ≤ ~5s after holdings ingest, via push (not manual refresh).
- **Existing risk-engine frontend**: zero deletions / regressions — every element reused.
- **Massive** = supplemental; Yahoo stays primary; Massive parsed into existing outputs only.
- **Hosting**: local + Railway (dev). EKS is production (out of this phase).
- **Parity gate** (before the Express tree is replaced per the relocation todo): ported test suite green + seed-portfolio output diff within a defined tolerance + manual sign-off. (Tighten toward byte-identical only if the tolerance proves too ambiguous to discriminate.)
- **Package manager**: pnpm per CLAUDE.md. Note: the existing `4. Code/risk-engine/` uses npm standalone — reconcile to pnpm when the NestJS service lands there.

## Acceptance Criteria

- [ ] NestJS service exposes the full sim/SSE/REST control surface; parity suite green; seed-portfolio outputs match Express within tolerance + manual sign-off
- [ ] Real Plaid Link (Sandbox) completes `public_token` → `access_token` exchange server-side; connected path uses no mock data
- [ ] A user with ≥2 linked Sandbox brokerages yields ONE aggregated portfolio in the engine
- [ ] Verdict returns credit limit > 0 + LTV + APR ~12% for a connected eligible user; APR ~30% for an unconnected user
- [ ] Connecting via Plaid triggers re-assessment and flips the in-app tier ~30% → ~12% live
- [ ] Engine write produces a Postgres row + a `risk_updated` NOTIFY observable via `psql LISTEN`; consumer REST-read returns the latest snapshot
- [ ] Verdict appears in `standard-card` within ~5s of connect, no reload/restart
- [ ] Dev/ops monitor lists all seeded users + latest verdict AND shows a live sim for a selected portfolio; regression pass confirms no existing simulator feature broke
- [ ] Continuous sim runs in the NestJS service and streams ticks to the monitor
- [ ] A connected real portfolio can be toggled into the sim and runs on its real holdings
- [ ] A cardholder token cannot read another user's verdict; a dev/ops token can read all + drive the sim
- [ ] An ineligible Sandbox portfolio renders a single generic access-denied message (no rule detail) gracefully; specific reason code present only in logs/monitor
- [ ] Plaid cancel/error leaves the app stable + retryable with no orphaned token or partial verdict row
- [ ] Massive smoke test reachable + returns data; engine parses Massive data into existing outputs; demo does not depend on Massive as primary feed
- [ ] All 4 seed profile states (eligible-connected / unconnected / ineligible / multi-account) reachable in-demo and yield their expected verdict

## Ambiguity Report

| Dimension          | Score | Min  | Status | Notes                                                        |
|--------------------|-------|------|--------|--------------------------------------------------------------|
| Goal Clarity       | 0.86  | 0.75 | ✓      | Verdict = {credit limit, LTV, APR tier}; full live spine     |
| Boundary Clarity   | 0.88  | 0.70 | ✓      | Extensive in/out lists; upgrades explicitly deferred         |
| Constraint Clarity | 0.84  | 0.65 | ✓      | DB-as-bus / bearer-token / Sandbox / parity bar / no-regression |
| Acceptance Criteria| 0.88  | 0.70 | ✓      | 15 pass/fail criteria incl. edge cases                       |
| **Ambiguity**      | 0.14  | ≤0.20| ✓      |                                                              |

Status: ✓ = met minimum. No dimension below minimum.

## Interview Log

| Round | Perspective     | Question summary                          | Decision locked                                                              |
|-------|-----------------|-------------------------------------------|------------------------------------------------------------------------------|
| 1     | Researcher/Goal | App verdict fields + source               | `{credit limit, LTV, APR tier}`; limit+LTV from engine credit calc; APR per APR-01 |
| 1     | Researcher      | Phase "done" end-state                    | Full live spine incl. dev/ops monitor must work                              |
| 1     | Boundary Keeper | Massive's role in this phase              | Yahoo primary; Massive parsed into existing outputs, wired+smoke, not critical-path |
| 2     | Simplifier      | Verdict freshness                         | Live push ~5s (continuous-stream = future upgrade)                           |
| 2     | Simplifier      | Dev/ops monitor minimum                   | Cross-portfolio + live sim; reuse all existing frontend, zero regression     |
| 2     | Boundary Keeper | APR tier mechanic                         | Connect→re-assess→flip 30%→12% (LendAPI transition out of scope)             |
| 3     | Failure Analyst | Plaid failure/cancel                      | Graceful + retryable (granular errors = debug upgrade)                       |
| 3     | Failure Analyst | Ineligible portfolio                      | Generic access-denied (no rule leak); reason codes internal only            |
| 3     | Failure Analyst | Multi-account                             | Required — ≥2 brokerages aggregate into one verdict                          |
| 4     | Seed Closer     | Parity gate bar                           | Suite green + output diff within tolerance + manual sign-off                 |
| 4     | Seed Closer     | Auth / role model                         | Bearer-token, two scoped roles (cardholder / dev-ops)                        |
| 4     | Seed Closer     | Demo seed profiles                        | 4 key states now; rich library = end-of-buildout upgrade                     |

---

*Phase: 08-mobile-app-live-integration (expanded → "Risk Engine ↔ App Demo Integration")*
*Spec created: 2026-05-28*
*Next step: /gsd-discuss-phase 8 — implementation decisions (HOW: credit-limit $ derivation, re-assessment triggers, monitor layout, WS/SSE transport mechanics, DI structure)*
