---
type: phase-codebase-reference
phase: 06-risk-engine-credit-modeling
codebase: 4. Code/risk-engine
created: 2026-05-08
status: stable across re-scopes — describes the source codebase, not Phase 6's task plan
companion_docs:
  - .planning/phases/06-risk-engine-credit-modeling/06-CONTEXT.md
  - .planning/phases/06-risk-engine-credit-modeling/06-RESEARCH.md
  - .planning/research/RISK-ENGINE-INPUTS.md
  - .planning/todos/pending/2026-05-08-risk-engine-backend-lift.md
  - 4. Code/risk-engine/PHASE-06-FOLLOWUPS.md  (graduated from .planning/todos/pending/ 2026-05-26)
source_of_truth_docs:
  - 4. Code/risk-engine/CLAUDE.md
  - 4. Code/risk-engine/README.md
  - 4. Code/risk-engine/TODO.md
  - 4. Code/risk-engine/TESTING.md
  - 4. Code/risk-engine/DEVIATIONS.md
  - 4. Code/risk-engine/frontend/README.md
  - 4. Code/risk-engine/backend/README.md
self_name: refactor-v1 (the codebase calls itself this internally to keep Beta 6 line refs coherent)
---

# Phase 6 — V1 Risk Engine Codebase Reference

## Why this file exists

The v1 risk-engine codebase at `4. Code/risk-engine/` is the **port-reference source-of-truth** for Phase 6's post-MVP scope (LTV-derived limit / VaR / drawdown / concentration math on the actual portfolio).

Phase 6's existing `06-CONTEXT.md`, `06-RESEARCH.md`, and 5 `06-NN-PLAN.md` files were authored 2026-03-24/30 against the **debt-to-portfolio LTV + risk-bucket + liquidation-pipeline** scope. Per the 2026-05-01 business-model decision (`PROJECT.md` row), MVP risk engine becomes **APR-tier-assignment + unsecured-credit risk**, and the actual VaR / drawdown / concentration math is **post-MVP**. The 2026-03 phase artifacts are flagged stale pending the LendAPI rescoping cycle (see `.planning/todos/pending/2026-05-01-lendapi-gsd-rescoping-plan.md` Tier 4).

This file is a **sibling overlay**, not a supersession:

- It does NOT replace `06-CONTEXT.md` / `06-RESEARCH.md` / the 5 plans — those get rewritten on re-scope.
- It IS stable across re-scopes because it describes the source codebase (which doesn't change with 23-street's planning shifts), not Phase 6's task plan.
- Future re-scope cycles can consume this file directly; the codebase mapping below survives the rewrite.

---

## TL;DR

The v1 risk-engine is a **Vite+React + Node/Express monolith** ported from `SBLOC_Portfolio_Risk_Engine_Beta_6.html` (a 9,945-line standalone HTML app). It runs end-to-end as an interactive portfolio risk simulator. Two boundaries matter for 23-street:

1. **The simulation engine, VaR / drawdown / concentration math, and per-tick state mutations all live in the v1 frontend (`src/lib/`).** They are not in the v1 backend. 23-street ports the math from `src/lib/{sim, risk, analytics, portfolio, math}` into NestJS.
2. **The v1 backend is a thin proxy** (Yahoo Finance + ^IRX risk-free rate + saved-portfolios CRUD). 23-street ports concerns 1 and 2 into `apps/api/src/market-data/`. Concern 3 (saved portfolios) is dropped — 23-street stores risk assessments via Prisma.

The lift discipline (listener-attachment-order, Beta 6 line refs, hardcoded Z-constants, atomic cross-slice mutations) is documented in `4. Code/risk-engine/CLAUDE.md` "Architecture decisions" — those rules carry verbatim to NestJS.

---

## What's in-tree

```
4. Code/risk-engine/
├── CLAUDE.md          # contributor guide; READ FIRST before any port work
├── README.md          # top-level Status section
├── TODO.md            # v1 codebase pending work (most items do NOT lift)
├── TESTING.md         # manual smoke-test recipes + Vitest test inventory
├── DEVIATIONS.md      # intentional Beta 6 divergences
├── frontend/
│   ├── README.md      # frontend layout + 23-street lift mapping table
│   └── src/
│       ├── lib/
│       │   ├── sim/         # simulation engine (lifts to apps/api/src/risk-engine/sim/)
│       │   ├── risk/        # VaR + credit + alerts (lifts)
│       │   ├── analytics/   # concentration + sensitivity + perf metrics (lifts)
│       │   ├── portfolio/   # day-cadence handlers + presets + orders (lifts)
│       │   ├── math/        # PRNG + stats + correlation + vol (lifts)
│       │   ├── time/        # calendar utilities (lifts)
│       │   ├── api/         # frontend HTTP client (does not lift)
│       │   ├── export/      # PDF / CSV / ZIP / JSON (does not lift)
│       │   └── utils/       # format + plotly utilities (format.js lifts; rest does not)
│       ├── components/      # UI tree (does not lift)
│       ├── store/           # Zustand+immer slices (rewritten in lift)
│       └── hooks/           # useSimulation (rewritten in lift)
└── backend/
    ├── README.md      # backend layout + 23-street lift mapping table
    └── src/
        ├── routes/    # tickers / rfr / portfolios (tickers + rfr lift; portfolios does not)
        ├── services/  # yahooFinance + cache + portfolioStore (yahoo + cache lift)
        ├── utils/     # computeReturns (lifts)
        ├── middleware/  # errorHandler + requestLogger (does not lift; NestJS supplies these)
        └── config/    # env config (does not lift; @nestjs/config replaces)
```

Sub-gitignores in `frontend/.gitignore` and `backend/.gitignore` cover `node_modules/`, `.env`, `data/portfolios.json`, `dist/`. The codebase is committed to 23-street under `4. Code/risk-engine/` (see commit `733f6ed`); 23-street **does not import from it at runtime** — it's a port-reference checkout.

---

## What carries to 23-street (lift mapping)

The full lift mapping per file lives in:
- `4. Code/risk-engine/frontend/README.md` — "What's load-bearing for the 23-street lift" table (12 rows: lib/sim, lib/risk, lib/analytics, lib/portfolio, lib/math, lib/time, lib/api, lib/export, lib/utils, components, store, hooks)
- `4. Code/risk-engine/backend/README.md` — "What's load-bearing for the 23-street lift" table (10 rows: routes, services, utils, middleware, config, server bootstrap)

Lift work itself is tracked in `.planning/todos/pending/2026-05-08-risk-engine-backend-lift.md` (5-tier breakdown). Plaid → engine input mapping in `.planning/research/RISK-ENGINE-INPUTS.md`.

---

## Architectural discipline that carries verbatim

Sourced from `4. Code/risk-engine/CLAUDE.md` — these are the rules that hold the v1 port together AND must be preserved through the 23-street NestJS port. Reorder or skip any of them and the underwriting math becomes unreliable in subtle ways.

### 1. Listener-attachment order: `risk → analytics → portfolio`

The v1 engine (`lib/sim/engine.js`) doesn't import risk, analytics, or portfolio modules. It exposes `onTick(handler)` and `onDayBoundary(handler)` registries. Each domain module exports `attachXxxListeners()` and registers via the engine's `useSimulation` hook in this exact order:

1. **risk** — writes `cache.varValues` + `cache.haircut10d` on the tick. Day-boundary listener pushes `riskLog` entries.
2. **analytics** — reads risk's tick-cache writes. `updateConcentration` depends on `cache.varValues` already populated.
3. **portfolio** — day-boundary listener (`lockPortLogDay`) reads `riskLog` entries pushed by risk during the same dispatch.

Reorder this and downstream listeners see stale cache. **Carries to 23-street**: in NestJS, the listener pattern translates to `@nestjs/event-emitter` (or a hand-rolled service-event registry) with the same registration order.

### 2. Engine has no risk / analytics knowledge

`lib/sim/engine.js` is a pure orchestrator. The v1 codebase enforces this so a domain module can be removed or replaced with a one-line change at the call site. **Carries to 23-street**: the NestJS `RiskEngineService` orchestrator should not import risk/analytics math directly — it should attach listeners to a `SimulationService` event stream the same way.

### 3. Beta 6 line refs in every ported module's top comment

Every ported `src/lib/` module has a top-of-file comment with the Beta 6 line range it ports (e.g., `/* Ported from Beta 6 lines 5973–6018 (runTick) */`). **Carries to 23-street**: NestJS files MUST preserve those refs in their top comment so the audit path back to Beta 6 stays intact.

### 4. Hardcoded normal-distribution constants (jstat dropped)

`Z90 / Z95 / Z99 / Z995 / Z999 / PHI99` are hardcoded to 16 digits in `lib/risk/var.js` + `alerts.js`. Beta 6 imported `jstat` (~80 KB) solely for `normal.inv` + `normal.pdf` at fixed quantiles. The v1 port dropped the dep. **Carries to 23-street**: NestJS port keeps the same constants; no jstat dep on the server side either.

### 5. Atomic cross-slice mutations

Some v1 actions touch multiple Zustand slices in a single `useStore.setState(draft => …)` immer transaction (e.g. `addCapital` bumps `sim.capitalChangedToday` while mutating `paramsSlice`; `placeOrder` mutates positions[], sim.prices[], sim.openPrices[], etc. atomically). The invariant: `positions.length === sim.prices.length` at all times. **Carries to 23-street**: in NestJS this becomes `prisma.$transaction()` for any operation that mutates multiple tables in lockstep.

### 6. Hardcoded MVP-relevant rules carried from CLAUDE.md to monitor during the lift

- **Closing-day snapshot in `dayEvent`**: `runDayBoundary` snapshots `closing.{prices, prevDayPrices, dailyHigh, dailyLow, ...}` BEFORE next-day mutations overwrite them. The snapshot rides on `dayEvent` to listeners. The 23-street port must replicate this: portfolio's day-cadence handler reads pre-mutation values that the engine has already overwritten in its own state.
- **Limit-order cancel must refund cash**: `cancelLmtOrder` in `lib/portfolio/orders.js` refunds reserved cash before splicing. The bare `removeLmtOrder` store action doesn't. UI cancel buttons go through `cancelLmtOrder`. Carries to 23-street: order-flow services must refund-then-remove, not the reverse.

### 7. v1-only rules that DO NOT carry

These are React/Plotly-bound and have no NestJS analog:

- Subscribe-outside-React for per-tick Plotly charts (`useStore.subscribe` + `Plotly.extendTraces`)
- StrictMode double-mount idempotency (`attachXxxListeners` returns idempotent detach)
- Lazy `import('plotly.js-dist-min')` to split the ~4.7 MB Plotly chunk
- Don't capture immer draft references for use after `setState` (Zustand+immer specific)

The underlying lesson behind the immer-draft rule — *don't escape a transactional context with mutable references* — is universal, but the concrete failure mode (revoked proxy throwing on `.get`) is frontend-bound.

---

## Deviations that carry to the 23-street port

Sourced from `4. Code/risk-engine/DEVIATIONS.md`. The v1 codebase has 9 logged deviations from Beta 6. **Only ONE carries to 23-street NestJS:**

- **`jstat` dependency dropped** (`lib/risk/var.js`, `lib/risk/alerts.js`) — Z-constants hardcoded to 16 digits. 23-street NestJS port preserves the hardcoded constants; no jstat dep server-side.

The other 8 deviations are UI/export-flow only (CSV2 P&L join, CSV3 missing rate, loadPreset append name preservation, Generate Portfolio store-driven approach, Export PDF popup + auto-pause + overlay, Export PDF Page 2 pagination, Export PDF parallel toImage retry, Confirm-on-remove popup). They do not affect the math being lifted.

---

## Test discipline that carries

Sourced from `4. Code/risk-engine/TESTING.md`. The v1 codebase has 83 Vitest tests across 8 files:

| Test file | What it covers | Carries to 23-street NestJS port? |
|---|---|---|
| `src/lib/math/prng.test.js` | mulberry32 reproducibility, randN01 distribution, poissonSample | **carries** — translates to Jest tests under the ported math module |
| `src/lib/math/stats.test.js` | pearson edge cases, cholesky reconstruction + eps floor | **carries** |
| `src/lib/math/correlation.test.js` | buildCorrMatrix shape + fallback, correlatedNormals all branches | **carries** |
| `src/lib/math/volatility.test.js` | portVol production + fallback paths, blendedVol switchover at day 20 | **carries** |
| `src/lib/risk/var.test.js` | parametricVaR closed-form, mcVaR seeded determinism + parametric agreement, histVaR CSV deterministic + n=1 fat-tail | **carries** |
| `src/lib/sim/engine.test.js` | tick + day-boundary listeners fire in registration order, event.params is a non-revoked usable object, detach idempotent | **carries** (the immer-draft assertion translates into a NestJS-equivalent assertion about service-state references) |
| `src/lib/sim/lifecycle.test.js` | end-to-end smoke: loadPreset → fetchPositionData → startSim → 390 ticks + day-boundary | **carries** as a NestJS integration test against `RiskEngineService.assess()` |
| `src/lib/portfolio/csvUpload.test.js` | parser tests | **does not carry** — CSV upload is UI-bound; engine input adapter handles Plaid-derived holdings |

The manual TESTING.md walkthroughs (modal flows, chart interactions, log displays, export flows) are **UI-bound and do not carry**. The Backend smoke-test curl recipes for `/api/tickers/:symbol` and `/api/rfr` inform 23-street's `/market/tickers/:symbol` and `/market/rfr` integration tests.

---

## Open follow-ups (v1-codebase side)

Open TODO items in the v1 codebase are tracked at `4. Code/risk-engine/PHASE-06-FOLLOWUPS.md` (graduated from `.planning/todos/pending/` to in-tree 2026-05-26). All current items are UI / export-flow polish — none affect the 23-street lift.

---

## Cross-references

### 23-street planning (consumed by GSD workflows)
- [`06-CONTEXT.md`](./06-CONTEXT.md) — phase context (currently stale; pending re-scope per LendAPI rescoping cycle). When re-scoped, this file (`06-V1-CODEBASE.md`) supplies the source-codebase mapping the rewrite will need.
- [`06-RESEARCH.md`](./06-RESEARCH.md) — phase research (currently stale; pending re-scope).
- [`06-01-PLAN.md`](./06-01-PLAN.md) … [`06-05-PLAN.md`](./06-05-PLAN.md) — 5 plans (currently stale; pending re-scope).
- `.planning/research/RISK-ENGINE-INPUTS.md` — Plaid → engine input mapping, gap analysis, fallback policy
- `.planning/todos/pending/2026-05-08-risk-engine-backend-lift.md` — 5-tier 23-street lift plan
- `4. Code/risk-engine/PHASE-06-FOLLOWUPS.md` — v1-codebase-side follow-ups (graduated from `.planning/todos/pending/` to in-tree 2026-05-26)
- `.planning/STATE.md` — current project position; Resume update stanza for the in-tree port reference

### Source-of-truth docs (in-tree codebase)
- `4. Code/risk-engine/CLAUDE.md` — contributor guide (architectural decisions, mindset, listener-attachment-order rule)
- `4. Code/risk-engine/README.md` — top-level Status section
- `4. Code/risk-engine/TODO.md` — v1 pending work + reverse-chronological changelog
- `4. Code/risk-engine/TESTING.md` — manual smoke-test recipes + Vitest inventory
- `4. Code/risk-engine/DEVIATIONS.md` — intentional Beta 6 divergences
- `4. Code/risk-engine/frontend/README.md` — frontend layout + 23-street lift mapping
- `4. Code/risk-engine/backend/README.md` — backend layout + 23-street lift mapping
