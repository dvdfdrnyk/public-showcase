# Phase 8: Risk Engine ↔ App Demo Integration - Context

**Gathered:** 2026-05-28
**Status:** Ready for planning

<domain>
## Phase Boundary

Wire the built risk engine + a real Plaid Link flow (Sandbox) + the `standard-card` app into a cohesive, demo-able vertical slice on the production NestJS stack — connecting a brokerage produces a live verdict (credit limit, LTV, APR tier) surfaced in the app within ~5s and observable across all portfolios in a dev/ops monitoring frontend. The individual pieces are Phase 4 (Plaid) / 6 (risk engine) / 7 (app) work; **wiring them together is Phase 8.**

</domain>

<spec_lock>
## Requirements (locked via SPEC.md)

**15 requirements are locked.** See `08-SPEC.md` for full requirements, boundaries, and acceptance criteria. Downstream agents MUST read `08-SPEC.md` before planning or implementing. Requirements are not duplicated here.

**In scope (from SPEC.md):** Express→NestJS engine lift (one service); real `react-plaid-link` (Sandbox) + token exchange + holdings ingest; Plaid holdings → engine input with multi-account aggregation; verdict output {credit limit, LTV, APR tier} + connect→re-assess→flip; Risk Engine API/webhook on DB-as-bus (Postgres + NOTIFY); app verdict display with live push (~5s); dev/ops monitoring frontend (cross-portfolio + live sim), reusing all existing simulator elements with zero regression; continuous sim ported + synthetic↔real portfolio toggle; bearer-token + two scoped roles; eligibility integration with generic access-denied; Plaid failure handling; Massive as a supplemental feed (parsed into existing outputs, smoke-tested); 4-state demo seed data.

**Out of scope (from SPEC.md):** Cognito/real auth (AWS migration); LendAPI ongoing tier-transition; new Massive-derived outputs; production EKS hosting; the `apps/api`→`4. Code/risk-engine/backend/` relocation (separate parity-gated todo); real (Dev/Prod) Plaid tokens; continuous-stream-to-app, full-simulator-as-monitor, rich profile library, byte-identical parity, granular Plaid errors; IBKR/collateral custody; cashback/inactivity-fee/Metro 2; decomposition into sub-phases/waves (deferred to plan-phase).

</spec_lock>

<decisions>
## Implementation Decisions

### Plaid Connection Flow
- **D-01:** Primary connect entry point = a prominent **Home/Invest CTA** (reusing the existing `LinkedAccountsContext` plumbing) **plus** a **skippable first-time post-sign-in prompt**. Connect is never a forced one-time gate (the demo also features unconnected users).
- **D-02:** Replace the custom 3-step mock `PlaidModal.tsx` with the **real `react-plaid-link` SDK** against Plaid **Sandbox** keys. Embed vs popup vs redirect = planner's choice per the app's structure. The branded intro may be kept or dropped — institution-select + auth are owned by Plaid Link.
- **D-03:** After a successful connect → **auto-navigate to the Card screen** showing the freshly-computed verdict (the payoff moment).

### Verdict Surfacing & Refresh
- **D-04:** Verdict {credit limit, LTV, APR tier} surfaces on the **Card screen** (reuse existing credit-limit/available/utilization per Phase 7 D-19 + collateral coverage per D-20). **Route the live values into every existing frontend site that currently shows these (replace mock with live wherever they appear).** Adding new display surfaces is a later stage.
- **D-05:** For an **unconnected** user, show an explicit **"Connect a brokerage to drop your APR from ~30% to ~12%"** prompt — drives the connect moment and makes the incentive legible.
- **D-06:** Re-assessment triggers: **on connect + on Plaid holdings webhook (auto) + on manual pull-to-refresh** (covers RISK-03 recalc-on-change + demo liveness).

### Demo Account Model — UNIFIED FULLY-LIVE
- **D-07:** **All demo accounts are engine-backed** — there is NO scripted-mock-data verdict path. This **supersedes Phase 7's static per-account mock-data model** (07-CONTEXT D-01/D-07/D-12). `DemoContext` now holds account *identity*; all verdict/portfolio data comes from the engine API.
- **D-08:** Users are **pre-seeded** (bearer-token era, no Cognito signup). A presenter signs in as a seed user and connects Plaid Sandbox live.
- **D-09:** **Everything is live** — no demo-vs-real data-source routing flag. "Mock" Plaid Sandbox portfolios are **treated as real positions** for the demo; the engine produces real verdicts from them.
- **⚠ Planning consideration:** because there is no scripted fallback, **engine reliability is load-bearing for the live demo** — the planner should treat resilience (graceful degradation, last-known values) as a first-class concern.

### Dev/Ops Monitoring Frontend
- **D-10:** Navigation = **both** a cross-portfolio **overview list** AND an **in-dashboard portfolio switcher**, drilling into the **reused existing simulator dashboard** for the selected portfolio. **Reuse ALL existing simulator elements — zero deletions/regressions** (SPEC Req 8).
- **D-11:** Access = the **dev/ops bearer role gates the entire (separate) monitor frontend**; cardholders never reach it.
- **D-12:** Overview rows show **full risk detail inline** (VaR + concentration + verdict + connection status + last-updated); click → drill into the live-sim dashboard.
- **D-13:** Monitor surfaces **full pipeline-health diagnostics** per portfolio (Plaid connection status/errors, ingestion failures, engine compute errors, eligibility outcome, assessment staleness, NOTIFY/push delivery) + a **live activity/error feed** (connections, assessments, NOTIFY emissions, errors).
- **D-14:** The internal **Phase 5.1 eligibility reason codes surface in the monitor** (the detail hidden from cardholders) — closes the "reason codes internal/dev-visible" loop from the SPEC.

### Demo Seed Data & Roster
- **D-15:** Roster = a **curated matrix** — several eligible-connected accounts at different debt levels (covering Low/Med/High/Critical buckets, preserving the Phase 7 narrative) + one unconnected + one ineligible + one multi-account.
- **D-16:** Holdings = **custom Plaid Sandbox data** (curated). The **exact per-account compositions that trigger each state are planner-determined** (validate against Plaid's custom-sandbox capabilities).
- **D-17:** The **ineligible** account is whatever the **Phase 5.1 eligibility filter rejects** — the filter is the source of truth (planner picks rejecting positions). The filter can be expanded later if riskier position types aren't caught.
- **D-18:** Demo reset = a **dev-gated** reset (re-seed users + clear connections + reset engine state). **But default operation = accounts PERSIST and their verdicts EVOLVE over multiple simulated days** (real-use simulation) — reinforces the durable DB-as-bus substrate + the continuous-sim port.

### Multi-Day Simulation
- **D-19:** Day advancement = **per-account dev-selectable mode** — an account runs either on **simulated time** (variable/accelerated speed, the engine's day-boundary cadence) **or** on **real-time data**.
- **D-20:** Verdict drift over days is **price-movement-driven for Phase 8** (portfolio value drifts via the continuous sim → LTV/credit/bucket update); debt/spend held static. (Spend simulation = deferred, see Deferred Ideas.)

### Massive Market-Data Vendor
- **D-21:** Massive's **role is DEFERRED behind a blocking research task**: produce a readable **Massive-capabilities MD** → hand to the risk-engine team → they decide Massive's role → **the role question resurfaces and is answered then.** Gate this as a **blocking task positioned mid-buildout** (after the Express→NestJS translation + basic wiring; exact position TBD).
- **D-22:** Research must validate **all four value dimensions**: real-time/intraday quotes, fundamentals/reference data, higher reliability/SLA, broader price/instrument coverage.
- **D-23:** Market-data degradation = **graceful fallback** (Massive ↔ Yahoo ↔ last-known/cached) — never crash the verdict.

### Auth (reaffirming SPEC)
- **D-24:** Bearer-token + CORS; two scoped roles — `cardholder` (own-userId scope) and `dev/ops` (all-portfolios + drive the sim). No Cognito (deferred to AWS migration).

### Claude's Discretion
- Exact `react-plaid-link` integration method (embed/popup/redirect) per app structure (D-02).
- Per-account Sandbox holdings compositions that realize each of the 4 states (D-16).
- Which specific Phase 5.1 reject case the ineligible account uses (D-17).
- Monitor layout/visual details (within the reuse-everything constraint).
- Verdict push transport (WS vs SSE) — see Deferred Ideas; planner/research call.

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Locked requirements
- `.planning/phases/08-mobile-app-live-integration/08-SPEC.md` — **Locked requirements — MUST read before planning.** 15 reqs + boundaries + acceptance criteria.

### Built risk engine (Express — the lift source)
- `4. Code/risk-engine/CLAUDE.md` — architecture decisions, listener-attachment-order rule, Beta-6 fidelity rules
- `4. Code/risk-engine/REFACTOR-JOURNAL.md` — Phase A/B/C/D + 29-slice history; `in-tree-port-wrapped`
- `4. Code/risk-engine/backend/README.md` — endpoints, SSE event types, lift mapping table
- `4. Code/risk-engine/frontend/README.md` — the simulator frontend (becomes the dev/ops monitor)
- `4. Code/risk-engine/SBLOC_Portfolio_Risk_Engine_Beta_6.html` — Beta-6 source of truth

### NestJS target (lift destination — already partial)
- `apps/api/src/risk-engine/` — lifted math + compute (`var/credit/concentration/sensitivity`, `math/*`, `risk-compute.service.ts`, `risk-engine.service.ts`, `risk-input.adapter.ts`)
- `apps/api/src/portfolio/` — Plaid module (client/refresh/secrets/webhooks) — Phase 4
- `apps/api/src/eligibility/` — Phase 5.1 filter (reason codes, portfolio-level reject)
- `apps/api/src/market-data/` — Yahoo proxy + cache (Massive plugs in alongside)

### The app
- `4. Code/standard-app/standard-card/` — the cardholder app **(renamed from `sterling-portfolio`; Phase 7 refs use the old path)**. Key files: `src/components/PlaidModal.tsx` (mock — to replace), `src/lib/LinkedAccountsContext.tsx`, `src/lib/usePortfolioData.ts`, `src/lib/mockData.ts`, `src/pages/{Card,Home,Invest}.tsx`

### Eligibility spec (for the ineligible state)
- `.planning/research/COLLATERAL-ELIGIBILITY.md` — authoritative eligibility spec
- `.planning/research/PLAID-COLLATERAL-FILTER-MAPPING.md` — Plaid field → classifier mapping
- `.planning/phases/5.1-collateral-eligibility-filter/5.1-CONTEXT.md` — eligibility decisions

### Prior phase context
- `.planning/phases/07-mobile-app-demo-experience/07-CONTEXT.md` — app architecture (DemoContext, screens), credit-limit formula (D-12 = 25% of portfolio × weighted liquidity discount), Card-screen metrics (D-19/D-20). **Note: D-07's static-mock-data model is SUPERSEDED by this phase's unified-live model.**
- `.planning/phases/06-risk-engine-credit-modeling/06-CONTEXT.md` — risk engine + APR/credit decisions

### Plaid → engine inputs
- `.planning/research/RISK-ENGINE-INPUTS.md` — Plaid → engine input mapping, gap analysis, fallback policy

### Hosting / architecture boundary
- `.planning/todos/pending/2026-05-15-railway-demo-pipeline-hosting.md` — DB-as-bus, bearer-token, Sandbox-only, demo→Railway/prod→EKS (reconciled with this session)
- `.planning/todos/pending/2026-05-28-relocate-nestjs-monorepo-to-4-code.md` — parity-gated relocation of the NestJS service → `4. Code/risk-engine/backend/` (post-lift)

### Massive (for the D-21 blocking research task)
- https://massive.com/docs — Massive API docs (research → capabilities MD)

### Requirements
- `.planning/REQUIREMENTS.md` — APP-03/04/06, APR-01, RISK-01..04, PORT-01..04

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- **The entire `4. Code/risk-engine/frontend/`** — becomes the dev/ops monitor (reuse all elements, zero regression per D-10).
- **`apps/api` modules already lifted** — risk-engine math/compute, Plaid `portfolio`, `eligibility`, `market-data`. The lift's remaining work is the sim/lifecycle/SessionStore/SSE control-surface/listeners/orders (Express-only today).
- **standard-card app** — `DemoContext` (account identity), `LinkedAccountsContext` + `PlaidModal` (mock → real), Card-screen credit metrics (D-19/D-20), `@tanstack/react-query`, `framer-motion`, `shadcn/ui`, `react-router-dom`.
- **Engine credit-limit calc** already exists (`risk/credit.js` → `computeBlendedCredit`/`ltvFromMV`; formula per Phase 6/D-12).

### Established Patterns
- **Listener-attachment order `risk → analytics → portfolio`** — load-bearing; MUST preserve through the NestJS lift (CLAUDE.md).
- **DB-as-bus** — engine writes `risk_calcs` + `NOTIFY 'risk_updated:{userId}'`; consumers push (WS/SSE) then REST-read.
- **APP-01 account-type routing** — now simplified to "all live" (D-09); `DemoContext` carries identity only.
- **Beta-6 math fidelity** — Z-constants verbatim, line-ref comments preserved in the port.

### Integration Points
- Plaid Link → backend `link/token` + `link/exchange` (Sandbox) → holdings ingest → `risk-input.adapter` → engine → `risk_calcs` + NOTIFY → push → app/monitor REST-read.
- Eligibility filter sits between ingest and the engine (Phase 5.1) — produces the verdict tier or the portfolio-level reject (→ generic cardholder denial, reason codes to monitor).
- Massive plugs into `market-data` alongside Yahoo (role TBD per D-21).

</code_context>

<specifics>
## Specific Ideas

- App was **renamed `sterling-portfolio` → `standard-card`** — Phase 7's canonical refs point at the stale path; use `standard-card`.
- Credit-limit formula = **25% of portfolio value × weighted liquidity discount** (Phase 7 D-12 / Phase 6).
- Cardholder-facing copy: **"Connect a brokerage to drop your APR from ~30% to ~12%."**
- Eligibility rejection shows a **single generic "access denied" message for ALL filter-failure reasons** — no rule-specifics to the cardholder (reason codes live only in logs + the monitor).
- Plaid Sandbox portfolios are **"treated as real"** — the pipeline runs them through the real engine as if production holdings.
- Spend-simulator future design (user's words): seed params like *"avg spend per week: $1k"* or *"avg credit-line utilization per month: 70%"*, with a small simulator generating a randomized per-user transaction list per spec.

</specifics>

<deferred>
## Deferred Ideas

- **Spend simulator** — future addition (D-20): seed-param-driven (avg spend/week, avg utilization/month) randomized per-user transaction generation. Not Phase 8 (engine is price-driven only now).
- **Verdict push transport (WS vs SSE)** — explicitly deferred this session; planner/research decides (Railway doc decision #10 also defers it). Granularity manually checked after first buildout.
- **Massive role decision** — gated behind the D-21 blocking research-MD task (mid-buildout); the role question resurfaces post-research.
- **SPEC-noted upgrades** (not Phase 8): continuous-stream-to-app verdict feed, full-simulator-as-monitor, rich profile library, byte-identical parity, granular per-error-code Plaid messaging.
- **New Massive-derived engine outputs** — out of scope per SPEC (Phase 8 parses Massive into existing outputs only).
- **Verdict on additional app surfaces** beyond the current display sites — later stage (D-04).
- **Cognito / real auth** — post-demo AWS migration.
- **`apps/api` → `4. Code/risk-engine/backend/` relocation** — parity-gated, separate todo (`2026-05-28-relocate-nestjs-monorepo-to-4-code.md`).
- **Unify mock accounts → engine-backed as a deeper upgrade** — partially adopted now (D-07); richer temporal/spend realism is the later upgrade.

### Reviewed Todos (not folded)
None — no pending todos matched Phase 8 (`todo.match-phase 8` returned empty).

</deferred>

---

*Phase: 08-mobile-app-live-integration (expanded → "Risk Engine ↔ App Demo Integration")*
*Context gathered: 2026-05-28*
