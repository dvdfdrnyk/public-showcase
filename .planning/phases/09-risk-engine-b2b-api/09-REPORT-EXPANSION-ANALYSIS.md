---
doc: report-expansion-analysis
phase: 09-risk-engine-b2b-api
status: analysis (pre-spec) — feasibility inventory of proposed Free/Paid report fields
created: 2026-06-09
source: codebase exploration (3 parallel Explore passes) over @23-street/risk-core, apps/api/src/risk-engine, 4. Code/risk-engine, 4. Code/b2b-api/backend
note: internal planning artifact — "23-street" codename OK here (see memory feedback_external_doc_naming)
citations: file:symbol references are as-of HEAD 2026-06-09 (b2a719a); re-verify before building if the engines move.
---

# Phase 9 — B2B Report Expansion: Field Feasibility Inventory

## 0. Purpose

The B2B API's underwriting report currently emits only **12 fields** (4 envelope + 8 underwriting scalars). A proposed expansion adds a rich Free + Paid analytics surface. A team member who built the risk engine indicated "these values all exist already and just need routing into the output JSON." This document **verifies that claim field-by-field against the actual code**, classifies each proposed field by build effort, and records the two structural dependencies that gate the whole expansion.

**Headline verdict:** TRUE for a small slice (VaR + concentration are already computed on the B2B path and discarded). NOT true for the bulk of the Paid list — those metrics live in a *different* engine the B2B API does not call, and/or require a real portfolio **time-series history** the single-shot underwrite path does not have, and/or do not exist anywhere.

---

## 1. Architecture reframe (load-bearing context)

There are **three** distinct codebases called "the risk engine." Which one the B2B API consumes determines everything.

| Engine | What it is | Computes | On the B2B report path? |
|---|---|---|---|
| **`@23-street/risk-core`** (`packages/risk-core/`) | TS package; the **only** engine the B2B API imports (`workspace:*`, in-process) | VaR (parametric/MC/historical) + ES99, concentration (HHI/Effective-N/component-VaR/max-weight), correlation matrix (`buildCorrMatrix`), volatility, blended credit/LTV, eligibility. **Single-shot — no time-series/EWMA** (deliberately dropped; `compute/credit.ts:5-9`). | **YES** — `runRiskCompute` is called on every eligible underwrite. |
| **`apps/api/src/risk-engine/`** | NestJS port of the legacy engine; adds the **performance-analytics + simulation** layer | Sharpe/Sortino/Calmar, beta/alpha/IR/tracking-error, drawdown (max/current/series), returns/CAGR, rolling (Sharpe+vol), credit-sensitivity scenarios, SBLOC utilization, live-sim | **NO** — devops/sim-only (`/api/analytics/*` + live-sim), runs over the sim's **fabricated** daily series. |
| **`4. Code/risk-engine/backend/`** | Legacy JS Express engine (the origin the above were ported from) | Same math as the apps/api port | **NO** — not imported by the B2B API anywhere (grep: 0 matches). |

### The key fact about the B2B path
`underwriteFromPortfolio` (`4. Code/b2b-api/backend/src/underwrite/underwrite.service.ts:94-131`) **already calls `runRiskCompute`** (line 115) on every eligible underwrite. `runRiskCompute` (`packages/risk-core/src/compute/run.ts`) returns a full `RiskComputeResult { parametric, mc, hist, concentration, credit, haircut10d, meta{equityMV, weights, sigmas, fallbackRho, correlationCoverage} }` — but the code **consumes only `compute.credit.creditLim` and `compute.credit.adjustedLTV`** (lines 116, 124) and discards the rest.

→ So **VaR + concentration are computed-and-thrown-away on every B2B underwrite.** Surfacing them is a *projection + persistence* job, not a new integration. Everything in the `apps/api` analytics layer is NOT in hand and would need lifting into `@23-street/risk-core` first.

---

## 2. Current report contract & how a field is added

**Output type (source of truth):** `4. Code/b2b-api/backend/src/underwrite/report.types.ts`
- `ReportEnvelope` (never gated): `report_id`, `subject_ref`, `env`, `schema_version`
- 8 tier-gated engine fields: `credit_limit`, `decision_status`, `apr_tier`, `ltv`, `apr_bps`, `computedAt`, `reason_codes`, `inputs{positionCount,totalValue}`

**Tier-gating (single source of truth):** `4. Code/b2b-api/backend/src/underwrite/field-tiers.ts` — `FIELD_TIERS` map keyed by field → `{ minTier: 'base'|'standard'|'full', type }`; `TIER_ORDER=['base','standard','full']` cumulative. The runtime serializer (`report.serializer.ts`) and the OpenAPI generator (`field-tiers.openapi.ts`) both derive from this map and cannot drift (asserted by `field-tiers.spec.ts` + `field-tiers.sot.spec.ts`). Tier is resolved server-side from the API key's `outputTier`, never from client input.

**Storage model (critical):** reports are **computed once at underwrite-time, persisted, then tier-filtered on read** — NOT recomputed on read. The raw portfolio is **deliberately never stored** (Req 8 / D-09). The `reports` table (`prisma/schema.prisma:96-129`) holds only the computed scalars + an `inputsSummary` JSON (`{positionCount, totalValue}`). Read path (`reports.controller.ts:getReport`) does a BOLA-scoped `findOwned`, maps the row → `FullReport`, and `serialize(..., tier)` — no engine call.

### Adding ONE new field = 4 edit sites + a migration (NOT just FIELD_TIERS)
Because reads serve the persisted row:
1. **Capture** the value from the already-returned `RiskComputeResult` (or a newly-invoked computation) inside `underwriteFromPortfolio` (today only `credit.creditLim`/`adjustedLTV` are read).
2. **Store** it — a new `reports` column OR an `analytics` JSON blob + a **Prisma migration** (no analytics column exists today).
3. **`FIELD_TIERS`** entry + add to the `FullReport` type.
4. **Map** it in BOTH `toFullReport` functions (`underwrite.service.ts:203-232` AND `reports.controller.ts:119-148` — a known DRY violation).

> The "edit only FIELD_TIERS" guarantee covers the report **shape** (serialization + OpenAPI), NOT the **production + storage** of the value.

---

## 3. Cross-cutting dependencies (these gate EVERY field)

**DEP-1 — Persistence/migration.** Per §2, even the "route-only" 🟢 fields need a storage column or an `analytics` JSON blob + migration, because reads return the persisted row. Recommend a single nullable `analytics Json?` column on `Report` to absorb the whole expansion in one migration rather than one column per metric.

**DEP-2 — Time-series history pipeline (the deepest hidden cost).** Every field marked ⏳ below is computed over a **series of portfolio values over time**. The single-shot B2B underwrite has **no real history** — the engine's perf metrics currently run over the **sim's fabricated** daily series. For a real B2B caller you'd need: a market-data history pipeline per holding across the timeframe ladder + reconstruction of the portfolio value series (and even then only "current holdings held backward" — there is no holdings-history table; cf. `portfolio-chart.service.ts` header). This is the part that most directly contradicts "just route it."

**DEP-3 — Input fidelity / provenance.** Mode A self-reports per-position `vol` (defaults to `0.30`, `risk-input.adapter.ts:25`) and supplies no returns → `correlationCoverage` 0, correlations fall back to `rho=0.45`. So VaR/concentration are *computable* but low-fidelity unless Mode B/C (real Plaid/market data) feeds them.

**DEP-4 — Data-source gaps.** Liquidity (volume/spreads/order-book/order-flow) and a real market benchmark (for beta/alpha/IR/TE) are not obtainable from the current Yahoo feed; would require Massive or an equivalent provider.

---

## 4. Status legend

- 🟢 **Route-only** — already computed on the B2B path (in `runRiskCompute`), just discarded → capture + persist (DEP-1).
- 🟡 **Lift + wire** — exists in engine code but in `apps/api`/legacy JS, NOT in `@23-street/risk-core` and NOT on the B2B path; must be lifted into the shared engine + invoked.
- 🔴 **Build** — does not exist anywhere (or only over fabricated sim data with no real-input path).
- ⏳ — also requires the time-series history pipeline (DEP-2).

---

## 5. FREE TIER inventory

| # | Field | Status | Engine location (evidence) | Gaps / what's needed |
|---|---|---|---|---|
| F1 | Portfolio Value | ✅ SHIPPED | report field `portfolio_value` (tier `base`), captured into `Report.analytics` at underwrite | **Done 2026-06-09 (Bucket A).** Provisional tier base/Free. |
| F2 | Credit Limit | 🟢 done | `risk-engine.service.ts:67 assess`; already report field `credit_limit` | Already shipped. |
| F3 | Portfolio Return | 🔴 ⏳ | Not computed in production. `costBasis` persisted per-holding (`schema.prisma:88`) but never aggregated | Point-in-time gain = easy (aggregate costBasis vs MV). Return *over time* needs DEP-2. |
| F4 | Historical Performance (1d/5d/1m/3m/6m/1y/2y/3y/5y/10y/max) of value/return/credit | 🔴 ⏳ | `portfolio-chart.service.ts:61 getChart` | Value only, ≤2y, timeframes limited to `1D/1W/1M/3M/1Y/ALL` (no 5d/6m/2y/3y/5y/10y/max). Credit history is a **synthetic overlay** (today's LTV scaled backward, `:137-149`); **no return series**. Needs DEP-2 + extended fetch range; B2B path has no history at all. |
| F5 | Risk-breach notifications + adjustments made | 🟡🔴 ⏳ | Real verdict-changed ping: `risk-bus.service.ts:92 NOTIFY risk_updated` + `GET /risk/stream`. Rich breach log: `risk-engine/risk/alerts.ts` (`checkVaRAlerts`, `checkConcVolAlerts`) + `risk/credit.ts:updateCredit` — **sim-only, in-memory, not persisted** | The only real-path notification is a generic "verdict changed, re-read" ping (no breach payload). A B2B report needs a persisted breach/adjustment **event log** (new table) + the alert logic ported off the sim. |
| F6 | Spending + Utilization | 🔴 | `/portfolio/chart` hardcodes `utilization:0` (`:150`); SBLOC-util math `compute/sensitivity.ts:197 computeSBLOCUtil` is devops-only + needs an `outstanding` input the API doesn't track | The API does not see cardholder spend. Needs a spend/balance data source the B2B path doesn't currently have. |

---

## 6. PAID TIER inventory (everything in Free, plus:)

| # | Field | Status | Engine location (evidence) | Gaps / what's needed |
|---|---|---|---|---|
| P1 | VaR/CVaR — Parametric, Monte Carlo, Historical Simulation | ✅ SHIPPED | report field `var` (tier `full`): `parametric{v90..v999,es99,v99_pct,port_vol_ann}` / `monte_carlo{v90..v999,es99}` / `historical{…}` — captured from `runRiskCompute` into `Report.analytics` | **Done 2026-06-09 (Bucket A).** Was already computed + discarded; now captured. Fidelity still gated by DEP-3 (Mode A inputs weak); `historical` null on empty equity universe. |
| P2 | Concentration — largest position, diversification factors, HHI, Effective N, component VaR | ✅ SHIPPED | report field `concentration` (tier `full`): `hhi, effective_n, max_weight, max_ticker, max_component_var{ticker,value,pct_of_var}` — captured from `runRiskCompute` into `Report.analytics` | **Done 2026-06-09 (Bucket A).** Effective N kept as the diversification proxy (open-decision 8.2). Per-position componentVaR map NOT surfaced (internal ids); only the max contributor. `null` on the denial path. |
| P3 | Credit Sensitivity (scenario analysis) | 🟡 | `apps/api/.../compute/sensitivity.ts computeSensTableRows` (7 equity-shock rows → tier LTV/credit/VaR-haircut) — NOT in risk-core | Lift `computeSensTableRows` into `@23-street/risk-core`, invoke in underwrite, persist. |
| P4 | Drawdown (max / avg daily-weekly-monthly / current) | 🟡🔴 ⏳ | `apps/api/.../analytics/perfMetrics.ts computePerfMetrics` → `maxDD`, `currentDD`, `drawdownSeries[]` (over sim daily series) | max/current = lift + DEP-2. **Avg weekly/monthly drawdown does NOT exist** → build. |
| P5 | Rolling Analytics | 🟡 ⏳ | `analytics/perfMetrics.ts computeRollingMetrics` → rolling **Sharpe + vol only** (default 20d window) | Lift + DEP-2. Only Sharpe & vol roll today; other rolling metrics = build. |
| P6 | Return metrics — total return, CAGR, avg daily-weekly-monthly returns, intraday volatility | 🟡🔴 ⏳ | `analytics/perfMetrics.ts` → `totalReturn`, `annReturn` (CAGR), `annVol` (over sim series) | total/CAGR/annVol = lift + DEP-2. **Avg weekly/monthly returns + intraday volatility do NOT exist** → build. |
| P7 | Portfolio ratios — Sharpe, Sortino, Calmar | 🟡 ⏳ | `analytics/perfMetrics.ts` (`sharpe`, `sortino`, `calmar`) — NOT in risk-core, over sim series | Lift + DEP-2. |
| P8 | Market metrics — beta, alpha, Information Ratio, Tracking Error | 🟡🔴 ⏳ | `analytics/perfMetrics.ts:80-120` (all four) — **benchmark is a synthetic simulated SPY** (`benchMu`/`benchSigma`), not a real index | Lift + DEP-2 + a **real benchmark series** (DEP-4). Values are meaningless until benchmark is real. |
| P9 | Technical — Fibonacci levels, RSI (daily/weekly/monthly) | 🔴 | **Does not exist anywhere** (verified across all trees incl. Beta-6 source) | Net-new build. |
| P10 | Correlation — portfolio-vs-market, position correlation, covariance | 🟡🔴 | Position correlation matrix exists: `packages/risk-core/math/correlation.ts buildCorrMatrix` (+ `analytics/correlation.ts computeCorrHeatmapData`). **Covariance matrix and portfolio-vs-market correlation-as-a-number do NOT exist** (market link is only `beta`) | Position corr: surface from risk-core (computed internally, not in result today). Covariance + port-vs-market corr: build. |
| P11 | Stress Testing Engine (position / asset-class / portfolio vol + correlation + expected drawdowns) | 🟡🔴 | Pieces exist: per-position vol `math/volatility.js blendedVol`, portfolio vol `portVol`, corr `buildCorrMatrix`, scenario shocks (P3) | **No asset-class bucketing anywhere; no "expected-drawdown-by-scenario" engine.** Assemble pieces + build the asset-class + expected-drawdown framing. |
| P12 | Liquidity — ADV/ADTV, spreads, turnover ratio, order-book, order-flow | 🔴 | **Does not exist anywhere** | Net-new build + a market-data source with volume/spreads/order-book (Yahoo can't; DEP-4 → Massive or equiv). |
| P13 | What-If Analysis | 🟡🔴 | Only the credit-sensitivity scenario table (P3) + a backtest mode (`sim/backtest.js`) | **No general add/remove-position what-if.** Build a hypothetical-portfolio projection path. |

---

## 7. Build buckets (for programmatic build-out)

### Bucket A — ✅ SHIPPED 2026-06-09 (route-only: capture already-computed result + persist)
- ✅ **P1 VaR/CVaR** (parametric, MC, historical, ES) — `runRiskCompute().{parametric,mc,hist}` → report `var` (tier `full`)
- ✅ **P2 Concentration** (HHI, Effective N, component VaR, max weight) — `runRiskCompute().concentration` → report `concentration` (tier `full`)
- ✅ **F1 Portfolio Value** → report `portfolio_value` (tier `base`)
- *(F2 Credit Limit, ltv, apr — already shipped)*
- ✅ Shared enabler (DEP-1): `Report.analytics Json?` column + migration `20260609073940_add_report_analytics`; capture in `underwriteFromPortfolio` (`buildReportAnalytics` in `report.analytics.ts`) + `FIELD_TIERS` + a single shared `toFullReportRow` mapper (consolidated the prior FOUR duplicate mappers: underwrite.service, reports.controller, idempotency.interceptor, jobs.controller).
- **Tiers are PROVISIONAL** (portfolio_value=base, var+concentration=full) — Free/Paid → base/standard/full mapping still to be confirmed; re-tiering is a one-line `FIELD_TIERS` edit.
- Verified: full b2b backend suite green (195 pass / 7 skip / 0 fail, BOLA+tenancy e2e incl.) against a fresh `standard_b2b`; typecheck clean. Required a test-infra fix (serial e2e + forceExit; see todo `2026-06-09-b2b-e2e-teardown.md`).

### Bucket B — 🟡 Lift + wire (move from `apps/api` analytics / legacy JS into `@23-street/risk-core`, invoke at underwrite, persist)
- **P3 Credit Sensitivity** (`computeSensTableRows`)
- **P7 Ratios** (Sharpe/Sortino/Calmar) ⏳
- **P5 Rolling** (Sharpe+vol) ⏳
- **P4 Drawdown** (max/current) ⏳
- **P6 Returns** (total/CAGR/annVol) ⏳
- **P8 Market** (beta/alpha/IR/TE) ⏳ + DEP-4 benchmark
- **P10 Correlation** (position matrix — surface from risk-core)
- **P11 Stress** (assemble existing vol/corr/scenario pieces)

### Bucket C — 🔴 Net-new build (or build the missing framing)
- **F3 Portfolio Return** (point-in-time easy; over-time ⏳)
- **F4 Historical Performance ladder** (value extendable; return + real credit history = build) ⏳
- **F5 Risk-breach notification/adjustment event log** (port alert logic off sim + new table) ⏳
- **F6 Spending + Utilization** (needs spend data source)
- **P4/P6 avg weekly/monthly drawdown + returns; intraday vol**
- **P9 Technical** (Fibonacci, RSI)
- **P10 covariance matrix + portfolio-vs-market correlation**
- **P11 asset-class bucketing + expected-drawdown-by-scenario**
- **P12 Liquidity** (DEP-4 data source)
- **P13 general What-If**

### Cross-cutting prerequisites (do first; unblock multiple buckets)
- **DEP-1 storage:** `Report.analytics Json?` + migration + capture/serialize plumbing → unblocks Bucket A immediately.
- **DEP-2 history pipeline:** real per-holding price history + portfolio value-series reconstruction across the timeframe ladder → unblocks ALL ⏳ items.
- **DEP-4 data source:** Massive (or equiv) for benchmark + liquidity → unblocks P8 fidelity + P12.

---

## 8. Open decisions (for the spec)
1. **Storage shape:** one `analytics Json?` blob vs typed columns per metric (blob = simpler migration, weaker query/typing).
2. **"Diversification factor"** (P2): accept Effective N as the proxy, or build a distinct factor?
3. **History semantics** (DEP-2): "current holdings held backward" (cheap, what `/portfolio/chart` does) vs true historical holdings (needs a holdings-history table). Affects every ⏳ field's accuracy.
4. **Provenance/fidelity** (DEP-3): do Paid analytics require Mode B/C (real market data), or ship Mode-A best-effort with a fidelity caveat in the response?
5. **Benchmark** (P8) + **liquidity** (P12) data source: is Massive in-scope for this expansion, or are these deferred?
6. **Scope/timeframe ladder** (F4): which of 1d/5d/1m/3m/6m/1y/2y/3y/5y/10y/max actually ship v1?

---

## 9. Evidence index (as-of HEAD 2026-06-09)
- B2B report contract: `4. Code/b2b-api/backend/src/underwrite/report.types.ts`, `field-tiers.ts`, `report.serializer.ts`, `field-tiers.openapi.ts`
- B2B underwrite + discard point: `4. Code/b2b-api/backend/src/underwrite/underwrite.service.ts:94-131` (consumes only `credit.creditLim`/`adjustedLTV` at :116,124), `risk-input.adapter.ts:25`
- B2B storage: `4. Code/b2b-api/backend/prisma/schema.prisma:96-129`, `reports.repository.ts`, `reports.controller.ts:68-148`
- Shared engine: `packages/risk-core/src/index.ts`, `compute/run.ts` (returns `RiskComputeResult`), `compute/var.ts`, `compute/concentration.ts`, `compute/credit.ts`, `math/correlation.ts`, `math/volatility.ts`
- Perf-analytics (apps/api, devops/sim-only): `apps/api/src/risk-engine/analytics/perfMetrics.ts` (returns/CAGR/Sharpe/Sortino/Calmar/beta/alpha/IR/TE/drawdown/rolling), `compute/sensitivity.ts` (sensitivity + SBLOC), `analytics/correlation.ts`
- Free-tier prod surface: `apps/api/src/portfolio/portfolio.service.ts:272`, `portfolio/chart/portfolio-chart.service.ts:61`, `risk-engine/risk-engine.service.ts:67`, `risk-bus.service.ts:92`, `risk-engine/risk/alerts.ts`, `risk/credit.ts`
- Live-sim (fabricated series): `apps/api/src/risk-engine/live-sim/live-sim.service.ts`, `sim-verdict.ts`
- Legacy JS engine (NOT on B2B path): `4. Code/risk-engine/backend/src/{risk,analytics,math,services}/*`
