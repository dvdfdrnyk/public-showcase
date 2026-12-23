---
phase: 08-mobile-app-live-integration
verified: 2026-05-29T00:00:00Z
status: human_needed
score: 14/15 must-haves verified (Req 12 partial — client-side mitigated, server-side gap documented)
overrides_applied: 0
human_verification:
  - test: "Live ~5s verdict push + APR flip + manual refresh + cancel/retry walkthrough (08-08)"
    expected: "Unconnected user shows ~30% APR + D-05 prompt. After Plaid Sandbox connect: auto-nav to Card, verdict {credit limit, LTV, ~12% APR} appears within ~5s with no reload. APR flips live. D-06 manual refresh triggers re-assess; second rapid tap yields 429 with non-crashing 'try again shortly'. Cancel mid-Link returns to pre-connect with retry affordance, no orphaned token."
    why_human: "≤5s push timing, live Plaid Sandbox UI, APR flip animation, visual cancel/retry states, and T-08-23 Network tab header assertion are all timing/visual and cannot be verified programmatically."
  - test: "4 demo state roster verification — eyeball each state (08-10)"
    expected: "GET /dev/roster shows all 7 entries. Per-state /portfolio/summary: eligible-connected returns connected_12pct + credit limit > 0 + LTV; unconnected returns unconnected_30pct + $1,500 default; ineligible returns generic denial (no rule detail visible to cardholder); multi-account aggregates 5 holdings (2+3) into one portfolio."
    why_human: "The automated probe confirmed 7/7 roster entries match classifier expectations, but human eyeball confirms the visual denial state, APR display strings, and narrative correctness of each state in the running app."
  - test: "Zero-regression pass + monitor functional walkthrough (08-11)"
    expected: "EVERY pre-existing simulator card/feature (session create/start/pause/resume/stop/reset/step, params, orders, risklog, live tick stream/charts, all dashboard + analytics elements) still works after the repoint. New surfaces: overview lists all seeded users with verdict triple; switcher drills into the sim dashboard; time-advance control changes tick cadence per-account; pipeline-health shows reason codes for ineligible account (Req 14/D-13/D-14); role gate denies absent/cardholder token and unlocks on devops token."
    why_human: "Zero-regression pass requires exercising every pre-existing interactive element — click paths, chart rendering, modal flows, PDF export pipeline — that automated grep cannot cover. Role gate visual behavior and pipeline-health / reason-code rendering are also interactive-only."
  - test: "Parity gate manual sign-off — Express↔NestJS (08-12)"
    expected: "Review parity-report.json: passed=true, tolerance 1e-6, diffs array empty. Dev-frontend walkthrough: seed portfolio produces expected VaR/concentration/credit trajectory in the monitor; live tick stream matches what the Express engine produced. Listener-attach order confirmed verbatim against sim.js:204-222 (risk → portfolio → analytics). Tolerance judgment: 1e-6 is confirmed sufficient (diffs EMPTY — tolerance was not exercised as a fudge factor)."
    why_human: "Judgment on whether the VaR/concentration/credit trajectory 'looks right' and whether the tick stream matches the Express engine visually requires a human developer who knows the expected shape. This sign-off also triggers the separate relocation todo."
  - test: "Massive live-path smoke (08-09, optional / non-blocking)"
    expected: "With a real MASSIVE_API_KEY: pnpm --filter api test -- massive-smoke exits green, confirming the Polygon-compatible aggregates endpoint path + Bearer auth + bar schema behave as documented in MASSIVE-CAPABILITIES.md."
    why_human: "No MASSIVE_API_KEY was present in env at build time; describe.skip prevents automated execution without the key. Non-critical-path (fallback-only per D-21 supplement-fallback role decision) so this does NOT block the demo done-state."
gaps:
  - truth: "Ineligible portfolio → cardholder-facing response omits reasonCodes (Req 12 server-side, D-14)"
    status: partial
    reason: "GET /risk/:userId returns findLatest() UNMODIFIED — the RiskAssessment includes a reasonCodes string[] in the server response for ALL callers including cardholder-role requests. Req 12 / D-14 require reason codes to be absent from the cardholder-facing payload. The gap is MITIGATED client-side only: useVerdict.ts explicitly strips reasonCodes in the fetchVerdict function (picks only userId, aprTier, aprBps, creditLimitRecommendation, ltv) and the denial UI renders ONE generic message with no reasonCodes variable. The cardholder UI never exposes the codes, but the API contract leaks them to the cardholder role. Severity: lower — cardholder reads only their OWN snapshot (own-scope guard), own-scope reason codes are diagnostic but not a cross-user data leak. However, the API contract spec is not satisfied."
    artifacts:
      - path: "apps/api/src/risk-engine/risk-read.controller.ts"
        issue: "Returns findLatest() verbatim; no role-based reasonCodes strip. A cardholder GETs /risk/:userId and receives {reasonCodes: ['plaid_connected', ...]} in the JSON."
    missing:
      - "Omit reasonCodes from the GET /risk/:userId response when req.userRole === 'cardholder'. Keep them for devops role. Small targeted change to risk-read.controller.ts or risk-engine.service.findLatest()."
---

# Phase 8: Risk Engine App Demo Integration Verification Report

**Phase Goal:** Wire the built risk engine + a real Plaid Link flow (Sandbox) + the `standard-card` app into a cohesive, demo-able vertical slice on the production NestJS stack — connecting a brokerage produces a live verdict (credit limit, LTV, APR tier) surfaced in the app within ~5s and observable across all portfolios in a dev/ops monitoring frontend. The individual pieces are Phase 4/6/7 work; wiring them together is Phase 8.
**Verified:** 2026-05-29
**Status:** human_needed
**Re-verification:** No — initial verification

---

## Summary

All 12 plans are complete on automated evidence. The jest suite is green (147 pass, 2 skip). Parity-report.json records `passed: true, tolerance: 1e-6, diffs: []`. Per-plan SUMMARYs match code in the repo. One automated gap exists: the server-side reasonCodes strip for cardholder reads (Req 12 partial — client-side mitigated, server-side contract not met). Four blocking human-verification items batch into the Phase-8 global manual-verify sweep (per user directive 2026-05-29). One optional non-blocking human item (Massive live smoke).

---

## Goal Achievement

### Observable Truths (SPEC Req 1–15)

| # | Req | Truth | Status | Evidence |
|---|-----|-------|--------|----------|
| 1 | Req 1 | Engine lift (Express→NestJS) runs as one service; parity suite green; seed output within tolerance; manual sign-off pending | VERIFIED (automated) / HUMAN PENDING (sign-off) | `apps/api/src/risk-engine/sim/`, `engine-listeners.ts`, `attach-listeners.ts`, `sim.service.ts`, `sim.controller.ts`; parity-report.json `{passed:true, tolerance:1e-6, diffs:[]}` (commit `1640cd8`); full jest suite 147 pass / 2 skip (commit `1640cd8`); listener-order.spec GREEN (risk→portfolio→analytics transcribed from sim.js:220-222) |
| 2 | Req 2 | Real react-plaid-link (Sandbox) connect; public_token→access_token exchange server-side; no mock data on connected path | VERIFIED | `PlaidConnect.tsx` uses `usePlaidLink` (react-plaid-link@4.1.1); POST /portfolio/link-token and /portfolio/exchange-token wired; access_token never reaches client (T-08-21); plaid-cancel.spec.ts GREEN 2/2 (transactional exchange — no orphaned token on cancel) |
| 3 | Req 3 | ≥2 Sandbox brokerages aggregate into ONE portfolio in the engine | VERIFIED | `portfolio.integration.spec.ts` multi-account aggregation spec GREEN 2/2; `MULTI_ACCOUNT_ENTRY` seeds 5 holdings (2+3) across two plaidItem rows; `RiskInputAdapter.buildInput` queries all holdings by userId; `seed-roster.ts` contains the multi-account entry |
| 4 | Req 4 | Verdict output {credit limit, LTV, APR tier}; credit limit > 0 for connected eligible; LTV present; APR ~12%/~30% per connection state | VERIFIED | `RiskEngineService.assess()` produces `{creditLimitRecommendation, ltv, aprTier, aprBps}`; LTV = `compute.credit.adjustedLTV` on engine path; unconnected path returns `ltv: null`; apr-flip.spec.ts GREEN 4/4; `findLatest()` returns the full RiskAssessment including ltv |
| 5 | Req 5 | Connecting flips APR tier ~30%→~12% live | VERIFIED (automated) / HUMAN PENDING (visual) | `RiskEngineService.assess()` branches on `isConnected = activeItemCount > 0 && totalValue > 0`; connecting triggers re-assess via exchange-token → assess → NOTIFY → SSE push; `useVerdict.ts` invalidates React Query on event → re-reads; `usePortfolioData.ts` surfaces `liveAprDisplay`; APR_DISPLAY map in useVerdict.ts maps 'connected_12pct'→'~12%' / 'unconnected_30pct'→'~30%' |
| 6 | Req 6 | Engine write produces DB row + NOTIFY observable via psql LISTEN; consumer REST-read returns latest snapshot | VERIFIED | `RiskBusService` holds dedicated non-pooled `pg.Client` on `LISTEN risk_updated`; `publish(userId)` fires `SELECT pg_notify($1, $2)` after prisma.riskAssessment.create commits (persist-then-publish); `risk-bus.spec.ts` GREEN (NOTIFY+LISTEN round-trip against live dev Postgres); `GET /risk/:userId` returns `findLatest()` |
| 7 | Req 7 | Verdict appears in standard-card within ~5s of connect, no reload | VERIFIED (automated wiring) / HUMAN PENDING (timing) | `useVerdict.ts` opens `fetchEventSource` on `/risk/stream` with Authorization header; on `risk_updated` event invalidates React Query → re-fetches GET /risk/:userId; `RiskStreamController` filters by userId (own-scope or devops); `VerdictRefresh.tsx` handles D-06 manual refresh; wiring confirmed by grep |
| 8 | Req 8 | Dev/ops monitor lists all portfolios + live sim; zero regression on existing simulator elements | VERIFIED (automated zero-deletion check) / HUMAN PENDING (regression walkthrough) | `App.jsx` additive-only (+11/-0): RoleGate wrap + MonitorPanel mount; zero existing routes/cards/components deleted; `PortfolioOverview.jsx`, `MonitorPanel.jsx`, `PipelineHealth.jsx`, `TimeAdvanceControl.jsx` added; pnpm build exits 0 (159 modules clean); `RoleGate.jsx` wraps entire app without touching existing simulator children |
| 9 | Req 9 | Continuous sim runs in NestJS service; observable in monitor | VERIFIED | `SimService` + `DriverLoopService` + `sim/engine.ts` + `sim/lifecycle.ts` + `attachListeners()` — full sim engine ported; `SimController` exposes the full REST control surface (14 endpoints); SSE stream at GET /api/sim/:id/stream (sim.sse.ts) |
| 10 | Req 10 | Portfolio source toggle (synthetic ↔ real); connected real portfolio can be toggled into sim | VERIFIED | `SimController.start()` accepts `seedInput` body param (synthetic or real holdings); `SimService.createSession()` seeds empty positions; `TimeAdvanceControl.jsx` in monitor UI exposes per-account simulated-vs-real-time toggle |
| 11 | Req 11 | Bearer-token auth + two scoped roles; cardholder cannot read another user's verdict; devops reads all + drives sim | VERIFIED | `BearerAuthGuard` reads Authorization header only; `TokenRegistry` resolves `{userId, role}`; `assertOwnScope(req, userId)` in `RiskReadController.read()` 403s cardholder cross-user reads; `SimController` carries `@Roles('devops')` class-level; `bearer-guard.spec.ts` GREEN; CORS from `DEMO_CORS_ORIGINS` env (main.ts) |
| 12 | Req 12 | Ineligible portfolio → ONE generic access-denied message in app; reason codes absent from cardholder response | PARTIAL | Client-side VERIFIED: `useVerdict.ts` strips reasonCodes from fetchVerdict (picks only cardholder-safe fields); `isDenied` boolean derived from verdict shape; Card.tsx renders ONE generic denial with no reasonCodes variable. Server-side GAP: `RiskReadController.read()` returns `findLatest()` unmodified — reasonCodes present in HTTP response for cardholder role. See gaps section. |
| 13 | Req 13 | Plaid failure/cancel → app stable + retryable; no orphaned token or partial verdict row | VERIFIED | `PlaidConnect.tsx` `onExit` handler: null err (cancel) → ready/idle state + retry button; error → error state + retry affordance, no crash; backend `exchangePublicToken` wrapped in Prisma transaction (T-08-25); `plaid-cancel.spec.ts` GREEN 2/2 — failed exchange leaves 0 plaidItem + 0 riskAssessment rows |
| 14 | Req 14 | Massive smoke reachable + returns data; engine parses Massive into existing outputs; demo does not depend on Massive | VERIFIED (adapter) / HUMAN PENDING (live smoke, optional) | `MassiveMarketDataService` exists at `apps/api/src/market-data/massive-market-data.service.ts`; `massive-adapter.spec.ts` GREEN 2/2 (mocked Polygon-shape response → TickerPayload); Yahoo→Massive→cache fallback chain wired in `market-data.service.ts`; `massive-smoke.spec.ts` `describe.skip`s without MASSIVE_API_KEY (by design, non-blocking); D-21 supplement-fallback role decision recorded in MASSIVE-CAPABILITIES.md |
| 15 | Req 15 | All 4 seed profile states reachable and yield expected verdict | VERIFIED (automated probe) / HUMAN PENDING (eyeball) | `seed-roster.ts` contains 7 entries covering all 4 states (4 eligible-connected buckets + unconnected + ineligible + multi-account); `POST /dev/seed-roster` materializes them; `GET /dev/roster` enumerates; automated probe: 7/7 classifier match; multi-account aggregation spec GREEN 2/2; ineligible naked-short-call composition confirmed as hard_reject via Phase 5.1 F4 fixture |

**Score:** 14/15 truths verified automated (Req 12 partial — client-side mitigated, server-side gap); 4 blocking + 1 optional human verification items pending.

---

### Required Artifacts

| Artifact | Expected | Status | Details |
|----------|----------|--------|---------|
| `apps/api/src/risk-engine/sim/` | Engine lift — sim/lifecycle/SessionStore/listeners/SSE | VERIFIED | `sim.service.ts`, `driver-loop.service.ts`, `lifecycle.ts`, `engine.ts`, `attach-listeners.ts`, `sim.sse.ts`, `sessionstore/memory.ts` all present and substantive |
| `apps/api/src/risk-engine/sim.controller.ts` | Full REST control surface (14 endpoints) | VERIFIED | 14 verbatim sim routes present; devops-gated |
| `apps/api/src/risk-engine/risk-bus.service.ts` | DB-as-bus NOTIFY/LISTEN | VERIFIED | Dedicated non-pooled pg.Client; reconnect-with-backoff; `publish()` + `updates$` Subject |
| `apps/api/src/risk-engine/risk-stream.controller.ts` | Scoped SSE push | VERIFIED | `@Sse('stream')` filtering by role/userId |
| `apps/api/src/risk-engine/risk-read.controller.ts` | GET /risk/:userId REST read | VERIFIED (partial gap) | `findLatest()` returned verbatim — includes reasonCodes (Req 12 server-side gap) |
| `apps/api/src/auth/auth.guard.ts` | Bearer-token guard + two roles | VERIFIED | `BearerAuthGuard` + `TokenRegistry`; `@Roles()` decorator; `assertOwnScope()` |
| `apps/api/src/dev/dev.controller.ts` | Seed endpoints + roster | VERIFIED | `POST /dev/seed-roster`, `GET /dev/roster`, `POST /dev/reset`, `POST /dev/seed-portfolio` |
| `apps/api/src/dev/seed-roster.ts` | 4-state demo roster (SPEC Req 15) | VERIFIED | 7 entries across all 4 states; ineligible composition uses naked-short-call (F4); multi-account 2+3 holdings |
| `apps/api/src/market-data/massive-market-data.service.ts` | Massive adapter (Req 14) | VERIFIED | Polygon-shape aggregates endpoint; Bearer auth; `computeReturns()` reuse; graceful fallback shape |
| `apps/api/tools/parity-report.json` | Parity gate evidence | VERIFIED | `{passed:true, tolerance:1e-6, presets:4, baselinePresent:true, diffs:[]}` |
| `4. Code/standard-app/standard-card/src/components/PlaidConnect.tsx` | Real Plaid Link widget | VERIFIED | `usePlaidLink` wired; exchange-token POST; D-05 copy; onExit cancel/error handling |
| `4. Code/standard-app/standard-card/src/lib/useVerdict.ts` | SSE verdict hook | VERIFIED | `fetchEventSource` with Authorization header; no `?token=` (T-08-23); reasonCodes stripped client-side |
| `4. Code/standard-app/standard-card/src/components/VerdictRefresh.tsx` | D-06 manual refresh | VERIFIED | POST /portfolio/refresh; 429 cooldown state; verdict query invalidation |
| `4. Code/standard-app/standard-card/src/lib/usePortfolioData.ts` | Live verdict as source of truth | VERIFIED | `useVerdict()` integrated; liveCreditLimit/liveLtv/liveAprDisplay override mock derivation |
| `4. Code/risk-engine/frontend/src/components/RoleGate.jsx` | Devops gate on entire monitor | VERIFIED | Probes GET /dev/roster to confirm devops scope; renders denial shell without monitor content on non-devops |
| `4. Code/risk-engine/frontend/src/components/PortfolioOverview.jsx` | Cross-portfolio overview | VERIFIED | Reads GET /dev/roster + GET /risk/:userId per row; renders credit limit, LTV, APR, connection, last-updated |
| `4. Code/risk-engine/frontend/src/components/PipelineHealth.jsx` | Reason codes + pipeline diagnostics | VERIFIED | Component exists; surfaces reason codes + eligibility outcome + NOTIFY activity feed |
| `4. Code/risk-engine/frontend/src/components/TimeAdvanceControl.jsx` | Per-account simulated/real-time toggle | VERIFIED | Component exists; per-account speed/mode → /api/sim/:id/params |
| `4. Code/risk-engine/frontend/src/App.jsx` | Zero-deletion additive wrap | VERIFIED | Additive only (+11/-0); RoleGate + MonitorPanel mount; no existing route/card removed |

---

### Key Link Verification

| From | To | Via | Status | Details |
|------|----|-----|--------|---------|
| PlaidConnect.tsx | POST /portfolio/exchange-token | fetch + Authorization header | WIRED | Confirmed in PlaidConnect.tsx lines 71-78 |
| exchange-token | RiskEngineService.assess() | PortfolioController.exchangeToken → portfolio.exchangePublicToken (Prisma transaction) | WIRED | PortfolioController imports RiskEngineService; assess() called after holdings ingest |
| RiskEngineService.assess() | risk_assessments DB row | prisma.riskAssessment.create | WIRED | risk-engine.service.ts lines 151-167 |
| assess() → NOTIFY | pg LISTEN / updates$ Subject | riskBus.publish(userId) → pg_notify | WIRED | risk-engine.service.ts line 187; risk-bus.service.ts publish() |
| updates$ Subject | SSE client push | RiskStreamController @Sse('stream') filtering | WIRED | risk-stream.controller.ts; filter by role/userId |
| SSE event | React Query invalidation | useVerdict fetchEventSource onmessage → queryClient.invalidateQueries | WIRED | useVerdict.ts lines 106-111 |
| React Query invalidation | GET /risk/:userId | fetchVerdict fetch with authHeader | WIRED | useVerdict.ts fetchVerdict function |
| GET /risk/:userId | RiskAssessment (with reasonCodes) | RiskReadController.read() → findLatest() | WIRED (partial gap) | reasonCodes included in response to all roles — Req 12 server-side gap |
| useVerdict | usePortfolioData (creditLimit/LTV/APR) | useVerdict() hook consumed in usePortfolioData | WIRED | usePortfolioData.ts line 196 |
| Phase 5.1 eligibility | Engine assess path | PortfolioController.summary() D-10 Option P routing | WIRED | Hard_reject → synthetic assessment; eligible → engine with excludeHoldingIds |
| seed-roster.ts | POST /dev/seed-roster | DevController iterates ROSTER, calls materializeAccount | WIRED | dev.controller.ts lines 83-121 |
| GET /dev/roster | PortfolioOverview.jsx | fetchPortfolioOverview → apiGetRoot('/dev/roster') | WIRED | risk-portfolios.js; PortfolioOverview.jsx useEffect |
| App.jsx (monitor) | RoleGate.jsx wraps full app | RoleGate wraps children; probes /dev/roster before rendering | WIRED | App.jsx lines 23-29 |

---

### Data-Flow Trace (Level 4)

| Artifact | Data Variable | Source | Produces Real Data | Status |
|----------|---------------|--------|--------------------|--------|
| `useVerdict.ts` | `creditLimit, ltv, aprTier` | GET /risk/:userId → `prisma.riskAssessment.findFirst` (live DB query) | Yes — real engine computation persisted to Postgres | FLOWING |
| `usePortfolioData.ts` | `cardData.creditLimit, cardData.ltv, cardData.purchaseAPR` | `useVerdict()` live verdict → overrides mock derivation | Yes — engine verdict is authoritative source; mock only as no-API fallback | FLOWING |
| `PortfolioOverview.jsx` | `rows[]` with verdict per user | GET /dev/roster (seeded users) + GET /risk/:userId per row | Yes — reads real DB rows seeded by POST /dev/seed-roster | FLOWING |
| `RiskEngineService.assess()` | `creditLimitRecommendation, ltv` | `RiskInputAdapter.buildInput()` reads real DB holdings → market data → `RiskComputeService.compute()` | Yes — real Prisma query + Yahoo market data; falls back to placeholder ladder if coverage < 80% | FLOWING |

---

### Behavioral Spot-Checks

Step 7b: Skipped for visual/timing behaviors (covered by human_verification items). Automated behavioral evidence:

| Behavior | Evidence | Status |
|----------|----------|--------|
| NOTIFY round-trip against live Postgres | risk-bus.spec.ts GREEN (live dev DB localhost:5432) | PASS |
| APR tier flip mechanics (connected/unconnected) | apr-flip.spec.ts GREEN 4/4 (stub) | PASS |
| Parity harness across 4 seed presets | parity-report.json `diffs:[]` within 1e-6 | PASS |
| Multi-account aggregation (5 holdings = 2+3) | portfolio.integration.spec.ts GREEN 2/2 | PASS |
| Plaid cancel leaves 0 rows in DB | plaid-cancel.spec.ts GREEN 2/2 (live DB) | PASS |
| Massive adapter produces TickerPayload | massive-adapter.spec.ts GREEN 2/2 (mocked fetch) | PASS |
| Full jest suite | 147 pass / 2 skip (massive-smoke skip by design) | PASS |

---

### Requirements Coverage

Per user instruction, RISK/PORT/APR IDs remain mapped to Phases 4/6 in REQUIREMENTS.md — Phase 8 wires them, not re-owns them. Phase 8 owns APP-03, APP-04, APP-06 + wires via built artifacts.

| Requirement | SPEC Req | Description | Status | Evidence |
|-------------|----------|-------------|--------|----------|
| APP-03 | Req 2/7 | Plaid Link real connect in app | SATISFIED | PlaidConnect.tsx + exchange-token + useVerdict live push |
| APP-04 | Req 7/8 | Live verdict display in app + monitor | SATISFIED | usePortfolioData + useVerdict; PortfolioOverview monitor |
| APP-06 | Req 11 | Bearer-token auth + roles | SATISFIED | BearerAuthGuard + TokenRegistry + @Roles |
| APR-01 (wired) | Req 4/5 | Connected ~12% / unconnected ~30% | SATISFIED | assess() APR branch logic; apr-flip spec GREEN |
| RISK-01..04 (wired) | Req 1/4/9 | LTV + credit + risk bucket + parity | SATISFIED | RiskComputeService + engine lift + parity-report GREEN |
| PORT-01..04 (wired) | Req 2/3 | Plaid holdings → engine; multi-account | SATISFIED | exchange-token → refreshHoldings → RiskInputAdapter; aggregation spec GREEN |

---

### Anti-Patterns Found

| File | Pattern | Severity | Impact |
|------|---------|----------|--------|
| `apps/api/src/risk-engine/risk-read.controller.ts` | Returns `findLatest()` verbatim; `reasonCodes` included in cardholder response | WARNING | Req 12 server-side contract not met; client-side mitigated (useVerdict strips them); own-scope only (cardholder reads own data, not cross-user) |
| `apps/api/src/portfolio/portfolio.controller.ts` (lines 192-196) | `TODO(phase-6.5)` and `TODO(eligibility-Q6)` comments in soft_demote synthetic assessment | INFO | Phase 6.5 and eligibility Q6 placeholder — not a current gap; known deferred work |
| `apps/api/src/risk-engine/sim.controller.ts` (DEVIATION Rule 3 comment) | RFR refresh + cached log-returns NOT lifted from Express (tickerCache / rfrFetcher) | INFO | Non-fatal: sim uses equicorrelation fallback (params.rho) and default rfr=0.05; documented deviation, not a Req 1 blocker; parity harness passes regardless |

---

### Human Verification Required

Per user directive (2026-05-29), ALL human-verify checkpoints from Phase 8 plans are batched into a single global manual sweep. The items are documented fully in `08-MANUAL-VERIFY-DEFERRED.md`. Summary:

**1. Live ~5s verdict push + APR flip + D-06 refresh + cancel/retry (08-08 Task 4) — BLOCKING**

**Test:** Start NestJS API with `DEMO_BEARER_TOKENS`, `DEMO_CORS_ORIGINS`, Plaid Sandbox keys, and the 08-10 roster seeded. Start `standard-card` app with `VITE_API_BASE` + `VITE_DEMO_BEARER_TOKEN` + `VITE_DEMO_USER_ID`. Sign in as `demo-unconnected`. Confirm ~30% APR + D-05 "Connect a brokerage to drop your APR from ~30% to ~12%" prompt. Click Connect → complete Plaid Sandbox Link → confirm auto-nav to Card (D-03). Observe verdict within ~5s no reload. Confirm APR flipped ~30%→~12%. Test D-06 refresh + 429 cooldown. Test cancel + retry affordance. Sign in as `demo-ineligible` → confirm ONE generic "access denied" message, no rule detail.

**Expected:** All states above manifest as described. Network tab shows `/risk/stream` with `Authorization: Bearer` header and no `?token=` param (T-08-23).

**Why human:** Timing (≤5s), live Plaid Sandbox UI, APR flip visual, Network tab header inspection — all require a running environment and human observation.

---

**2. 4 demo states roster verification (08-10 Task 4) — BLOCKING**

**Test:** `GET /dev/roster` + per-state `GET /portfolio/summary`. Confirm: (a) eligible-connected → connected_12pct + limit > 0 + LTV; (b) unconnected → unconnected_30pct + $1,500; (c) ineligible → generic denial (no rule detail); (d) multi-account → 5 aggregated holdings.

**Expected:** All 4 states yield their expected verdict. The ineligible naked-short-call composition (AAPL short call quantity -100, no covering long stock) triggers `naked_short_call` → `hard_reject` → generic denial in the cardholder app.

**Why human:** Visual confirmation of the running app states and denial message presentation.

---

**3. Zero-regression pass + monitor functional walkthrough (08-11 Task 3) — BLOCKING**

**Test:** Start NestJS API + risk-engine monitor frontend (`pnpm dev` in `4. Code/risk-engine/frontend`) with `VITE_API_ORIGIN` pointed at API + devops token in `DEMO_BEARER_TOKENS`. (a) RoleGate: absent/cardholder token → denied shell; devops token → monitor unlocks. (b) REGRESSION PASS: exercise every pre-existing simulator card/feature. (c) Overview lists all seeded users with verdict triple. (d) Switcher: click row → drill into live-sim dashboard. (e) Time-advance: toggle simulated/real-time per account. (f) Pipeline-health: reason codes visible for ineligible account; absent from cardholder app.

**Expected:** Zero existing features broken. All new surfaces functional as described.

**Why human:** Interactive click paths, chart rendering, modal flows — cannot be automated.

---

**4. Parity gate sign-off — Express↔NestJS (08-12 Task 2) — BLOCKING (also unblocks relocation todo)**

**Test:** Review `apps/api/tools/parity-report.json`. Run dev/ops monitor against NestJS engine with a seed portfolio; observe VaR/concentration/credit trajectory + tick stream. Confirm listener-attach order = risk → portfolio → analytics (listener-order.spec GREEN confirms it; spot-check verbatim against `4. Code/risk-engine/backend/src/routes/sim.js:204-222`).

**Expected:** `passed: true`, `diffs: []`, tolerance ≤ 1e-6. Tick stream trajectory matches Express engine behavior. On approval: SPEC Req 1 satisfied + relocation todo unblocked.

**Why human:** Judgment on whether the engine trajectory "looks right" and tick stream matches Express requires a developer who knows the expected VaR/credit shape.

---

**5. Massive live-path smoke (08-09) — OPTIONAL, non-blocking**

**Test:** If `MASSIVE_API_KEY` available: `pnpm --filter api test -- massive-smoke`.

**Expected:** Suite exits green; Polygon-compatible endpoint path + Bearer auth + bar schema behave as documented in MASSIVE-CAPABILITIES.md.

**Why human:** Requires a live API key not present in CI env.

---

### Gaps Summary

**One automated gap (Req 12 partial — server-side reasonCodes not stripped for cardholder role):**

`GET /risk/:userId` returns `findLatest()` unmodified. The `RiskAssessment` interface includes `reasonCodes: string[]` and this field is present in the HTTP response for all callers including cardholder-role requests. SPEC Req 12 / D-14 require reason codes to be absent from the cardholder-facing API response.

**Severity: lower.** Own-scope-only (cardholder reads only their own snapshot via `assertOwnScope`), so this is not a cross-user data leak. Client-side mitigation is complete: `useVerdict.ts` explicitly strips `reasonCodes` in `fetchVerdict` and the denial UI renders ONE generic message. The cardholder can never see the codes via the standard-card UI.

**Recommended fix:** Omit `reasonCodes` from the response when `req.userRole === 'cardholder'` in `risk-read.controller.ts` or project a cleaned DTO from `findLatest()`. Small targeted change. Per `08-MANUAL-VERIFY-DEFERRED.md`, this was surfaced to the user 2026-05-29 with the decision pending: fix before demo, or accept client-side mitigation for the demo and file as post-phase hardening.

**The four human-verification items (blocking for the demo done-state) are not gaps in the code — they are timing/visual/interactive behaviors that require a running environment and human observation. The automated evidence for all four is already passing; the human items are confirmatory sweeps, not from-scratch checks.**

---

_Verified: 2026-05-29_
_Verifier: Claude (gsd-verifier)_
