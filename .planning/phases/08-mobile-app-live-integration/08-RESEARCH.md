# Phase 8: Risk Engine ↔ App Demo Integration — Research

**Researched:** 2026-05-28
**Domain:** Integration / wiring — Plaid Sandbox → NestJS risk engine → DB-as-bus (Postgres NOTIFY) → two consumers (cardholder app + dev/ops monitor); Express→NestJS engine lift; supplemental market-data vendor (Massive)
**Confidence:** HIGH on the existing-codebase ground truth and library versions; MEDIUM on Massive (docs are JS-rendered; auth/pricing confirmed via search, endpoint shapes confirmed via doc fetch); MEDIUM on the per-tick-vs-snapshot transport (deliberately deferred per CONTEXT).

## Summary

This phase is **wiring, not new domain math**. A grep-and-read audit of the codebase shows the substance is far more built than the SPEC's "the gap = this phase" framing implies. The verdict object the SPEC asks for — `{aprTier, aprBps, creditLimitRecommendation, reasonCodes}` — **already exists, is computed, and is persisted to Postgres** (`apps/api/src/risk-engine/risk-engine.service.ts` + `RiskAssessment` Prisma model). The Plaid backend (link-token, public-token exchange, multi-account holdings aggregation, ACATS auth, webhook receiver, scheduled refresh) is **fully implemented** (`apps/api/src/portfolio/`, Phase 4). The eligibility gate with reason codes and portfolio-level reject exists (`apps/api/src/eligibility/`). Dev seed hooks exist (`apps/api/src/dev/dev.controller.ts`). What is genuinely **not built** maps cleanly to the natural seams the planner must wave-structure.

The five real seams: **(A) DB-as-bus** — add a `NOTIFY 'risk_updated:{userId}'` emit on assessment write + a persistent `pg` LISTEN connection + a push transport (SSE recommended) to consumers. The `RiskAssessment` write path already exists; this is an additive emit + a listener + a stream endpoint, not a rewrite. **(B) Real Plaid Link frontend** — replace the mock `PlaidModal.tsx` (which calls `linkAccount()` on local state) with `react-plaid-link`'s `usePlaidLink` hook wired to the already-built `POST /portfolio/link-token` and `POST /portfolio/exchange-token` endpoints. **(C) Engine lift** — port the Express-only sim/lifecycle/SessionStore/SSE-control-surface/listeners/orders layers (`4. Code/risk-engine/backend/src/{sim,risk,analytics,portfolio,sessionstore,routes}`) into NestJS; the math + compute + credit calc already lifted to `apps/api/src/risk-engine/`. **(D) Bearer-token auth + 2 roles** — replace the `x-user-id` header shortcut with a NestJS guard + two scoped roles. **(E) Massive adapter** — a Polygon.io-compatible market-data source that produces the same `{drift, vol, lastClose, logReturns}` `TickerPayload` the Yahoo adapter already produces, plugged into `MarketDataService` with graceful fallback. **(F) Dev/ops monitor** — repoint the existing `4. Code/risk-engine/frontend/` (full simulator UI) at the NestJS API + add cross-portfolio overview + role gate.

**Primary recommendation:** Treat the existing `apps/api` NestJS service as the foundation and build additively. The verdict/persistence/Plaid/eligibility spines are done — do NOT re-derive them. Concentrate effort on the DB-as-bus push layer, the real Plaid Link frontend, the Express→NestJS sim lift (the largest chunk), and the role-gated monitor. Use a raw `pg` `Client` (not the pooled Prisma adapter) for `LISTEN`, and NestJS `@Sse()` for the consumer push. Wire Massive as a Polygon-shaped adapter behind the existing `MarketDataService` interface.

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions
- **D-01:** Primary connect entry = prominent Home/Invest CTA (reusing `LinkedAccountsContext`) **plus** a skippable first-time post-sign-in prompt. Connect is never a forced gate.
- **D-02:** Replace the mock `PlaidModal.tsx` with the real `react-plaid-link` SDK against Plaid **Sandbox** keys. Embed/popup/redirect = planner's choice. Branded intro may be kept or dropped.
- **D-03:** After successful connect → auto-navigate to the Card screen showing the fresh verdict.
- **D-04:** Verdict `{credit limit, LTV, APR tier}` surfaces on the Card screen (reuse Phase 7 D-19/D-20). **Route live values into every existing frontend site that currently shows these (replace mock with live wherever they appear).** New display surfaces = later.
- **D-05:** Unconnected users see an explicit "Connect a brokerage to drop your APR from ~30% to ~12%" prompt.
- **D-06:** Re-assessment triggers: on connect + on Plaid holdings webhook (auto) + on manual pull-to-refresh.
- **D-07:** ALL demo accounts are engine-backed — NO scripted-mock-data verdict path. Supersedes Phase 7's static per-account mock-data model. `DemoContext` holds account identity only; verdict/portfolio data comes from the engine API.
- **D-08:** Users are pre-seeded (bearer-token era, no Cognito signup). Presenter signs in as a seed user, connects Plaid Sandbox live.
- **D-09:** Everything is live — no demo-vs-real data-source routing flag. "Mock" Plaid Sandbox portfolios are treated as real positions.
- **⚠ D-09 planning consideration:** no scripted fallback → **engine reliability is load-bearing for the live demo.** Planner must treat resilience (graceful degradation, last-known values) as first-class.
- **D-10:** Monitor nav = both a cross-portfolio overview list AND an in-dashboard portfolio switcher, drilling into the reused simulator dashboard. **Reuse ALL existing simulator elements — zero deletions/regressions.**
- **D-11:** Dev/ops bearer role gates the entire (separate) monitor frontend; cardholders never reach it.
- **D-12:** Overview rows show full risk detail inline (VaR + concentration + verdict + connection status + last-updated); click → drill into the live-sim dashboard.
- **D-13:** Monitor surfaces full pipeline-health diagnostics per portfolio (Plaid connection status/errors, ingestion failures, engine compute errors, eligibility outcome, assessment staleness, NOTIFY/push delivery) + a live activity/error feed.
- **D-14:** Phase 5.1 eligibility reason codes surface in the monitor (hidden from cardholders).
- **D-15:** Roster = curated matrix — several eligible-connected accounts at different debt levels (Low/Med/High/Critical buckets) + one unconnected + one ineligible + one multi-account.
- **D-16:** Holdings = custom Plaid Sandbox data (curated). Exact per-account compositions = planner-determined (validate against Plaid custom-sandbox capabilities).
- **D-17:** The ineligible account is whatever the Phase 5.1 eligibility filter rejects — the filter is source of truth (planner picks rejecting positions). Don't hardcode a type.
- **D-18:** Demo reset = dev-gated (re-seed + clear connections + reset engine state). **Default operation = accounts PERSIST and verdicts EVOLVE over multiple simulated days.**
- **D-19:** Day advancement = per-account dev-selectable mode — simulated time (variable/accelerated) OR real-time data.
- **D-20:** Verdict drift over days = price-movement-driven for Phase 8 (portfolio value drifts via continuous sim → LTV/credit/bucket update); debt/spend held static.
- **D-21:** Massive's role is DEFERRED behind a blocking research task → produce a readable Massive-capabilities MD → hand to risk-engine team → they decide Massive's role → role question resurfaces. Gate as a blocking task positioned mid-buildout (after Express→NestJS translation + basic wiring; exact position TBD).
- **D-22:** Massive research must validate all four value dimensions: real-time/intraday quotes, fundamentals/reference data, higher reliability/SLA, broader coverage.
- **D-23:** Market-data degradation = graceful fallback (Massive ↔ Yahoo ↔ last-known/cached) — never crash the verdict.
- **D-24:** Bearer-token + CORS; two scoped roles — `cardholder` (own-userId scope) and `dev/ops` (all-portfolios + drive the sim). No Cognito (deferred to AWS migration).

### Claude's Discretion
- Exact `react-plaid-link` integration method (embed/popup/redirect) per app structure (D-02).
- Per-account Sandbox holdings compositions that realize each of the 4 states (D-16).
- Which specific Phase 5.1 reject case the ineligible account uses (D-17).
- Monitor layout/visual details (within the reuse-everything constraint).
- Verdict push transport (WS vs SSE) — planner/research call (deferred this session).

### Deferred Ideas (OUT OF SCOPE)
- **Spend simulator** (seed-param-driven randomized transactions) — future.
- **Verdict push transport granularity** (per-tick SSE vs snapshot+NOTIFY) — manually checked after first buildout. Pick the transport mechanism (this research recommends SSE) but the live-sim **feed granularity** to the app stays deferred.
- **Massive role decision** — gated behind the D-21 blocking research-MD task (mid-buildout).
- **SPEC-noted upgrades:** continuous-stream-to-app verdict feed, full-simulator-as-monitor, rich profile library, byte-identical parity, granular per-error-code Plaid messaging.
- **New Massive-derived engine outputs** — out of scope (Phase 8 parses Massive into the engine's existing outputs only).
- **Verdict on additional app surfaces** beyond current display sites — later stage (D-04).
- **Cognito / real auth** — post-demo AWS migration. Phase 8 does NOT touch Phase 3.
- **`apps/api` → `4. Code/risk-engine/backend/` relocation** — parity-gated, separate todo (`2026-05-28-relocate-nestjs-monorepo-to-4-code.md`). NOT this phase.
- **Production EKS hosting** — demo runs local + Railway; EKS is the production target, not this phase.
- **Real (Plaid Dev/Prod) tokens** — Sandbox only.
- **Decomposition into sub-phases/waves** — deferred to plan-phase (this research surfaces the seams; does not prescribe the split).
</user_constraints>

<phase_requirements>
## Phase Requirements

All 15 are locked in `08-SPEC.md`. Below maps each to the research finding that enables it.

| ID | Description | Research Support |
|----|-------------|------------------|
| Req 1 | Engine lift (Express→NestJS, one service) | `backend/README.md` "What's load-bearing for the 23-street lift" gives a file-by-file lift map. Math+compute already lifted (`apps/api/src/risk-engine/{math,compute}`). Remaining: `sim/`, `risk/{var,credit,alerts,listeners}`, `analytics/`, `portfolio/{orders,log,listeners}`, `sessionstore/`, `routes/sim.js` (REST + SSE). Listener attach order `risk→analytics→portfolio` is load-bearing (CLAUDE.md). |
| Req 2 | Real Plaid Link (Sandbox) | `react-plaid-link` v4.1.1 `usePlaidLink` hook → existing `POST /portfolio/link-token` + `POST /portfolio/exchange-token` (fully built in `portfolio.service.ts`). |
| Req 3 | Plaid holdings → engine input, multi-account aggregated | `portfolio.service.ts` `refreshHoldings` + `getSummary` already aggregate across all items; `risk-input.adapter.ts` `buildInput(userId)` reads ALL `portfolioHolding` rows for a user (multi-account aggregation is already cross-item by userId). |
| Req 4 | Verdict `{credit limit, LTV, APR tier}` | `risk-engine.service.ts` `assess()` **already produces** `{aprTier(12%/30%), aprBps, creditLimitRecommendation, reasonCodes}` + persists `RiskAssessment`. LTV is in `compute/credit.ts` (`blendedLTV/effectiveLTV/adjustedLTV`) — must be surfaced into the verdict object (currently computed but not returned in `RiskAssessment`). |
| Req 5 | APR connect→re-assess→flip | `assess()` keys tier off `summary.activeItemCount > 0 && totalValue > 0`. Re-assess on connect/webhook/refresh (D-06) re-runs `assess()`; tier flips automatically. |
| Req 6 | DB-as-bus on Postgres (NOTIFY) | NOT built. `RiskAssessment.create()` is the write point — add `NOTIFY` + a persistent `pg` LISTEN client + push. See Architecture Patterns. |
| Req 7 | App verdict display (live push ≤5s) | NOT built (app is mock). SSE consumer + React-Query invalidation on `risk_updated`. |
| Req 8 | Dev/ops monitor (zero regression) | `4. Code/risk-engine/frontend/` is the full simulator; repoint + add overview + role gate. |
| Req 9 | Continuous sim ported | Part of Req 1 lift (`sim/` + `driverLoop.js` + SSE). |
| Req 10 | Portfolio source toggle (synthetic↔real) | Sim accepts a positions array; real path = feed `risk-input.adapter` output as the sim's initial positions. |
| Req 11 | Bearer-token + 2 roles | NOT built — `x-user-id` header is the current shortcut. NestJS guard + role decorator. |
| Req 12 | Eligibility → generic access-denied | `eligibility-gate.ts` `evaluateEligibility()` returns `{outcome: 'hard_reject'|'soft_demote'|'eligible', reasonCodes, filteredHoldingIds}`. Cardholder sees ONE generic message; reason codes → monitor only. |
| Req 13 | Plaid failure/cancel handling | `usePlaidLink` `onExit(error, metadata)` — null error = cancel, PlaidLinkError = failure. No partial persist (exchange is server-side + transactional). |
| Req 14 | Massive parse-in (supplemental, smoke-tested) | Polygon-compatible adapter producing `TickerPayload` shape; plugs into `MarketDataService`; Yahoo stays primary; graceful fallback. |
| Req 15 | 4-state demo seed | `dev.controller.ts` `seed-user`/`seed-portfolio` hooks + Plaid Sandbox custom holdings. Eligible-connected / unconnected / ineligible / multi-account. |
</phase_requirements>

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| Plaid Link widget (institution select + auth) | Browser / Client (`react-plaid-link`) | Plaid Hosted Link | Link runs client-side by design; never embed Plaid creds in the app. |
| link-token mint / public→access exchange | API / Backend (`portfolio.service.ts`) | Plaid API | Secrets (PLAID_SECRET, access_token) MUST stay server-side. Already built. |
| Holdings ingest + multi-account aggregation | API / Backend | Postgres | `refreshHoldings` writes `portfolio_holdings`; adapter aggregates by userId. Already built. |
| Eligibility filtering + reason codes | API / Backend (`eligibility/`) | — | Rule logic is sensitive; cardholder gets only a generic denial. Already built. |
| Verdict computation `{limit, LTV, APR}` | API / Backend (`risk-engine.service`) | Market-data (Yahoo/Massive) | Underwriting math; never client-side. Already built (LTV needs surfacing). |
| Risk snapshot persistence + NOTIFY | Database / API | Postgres LISTEN/NOTIFY | Durable bus (answers outage-wipe). Write exists; NOTIFY is new. |
| Push transport to consumers | API / Backend (`@Sse()`) | Browser EventSource | Server owns the stream; clients subscribe + REST-read. New. |
| Continuous sim tick loop + lifecycle | API / Backend (lift target) | — | Long-running server cadence (arch-lock). Currently Express-only. |
| Verdict display (Card screen + all sites) | Browser / Client (`standard-card`) | React Query | Pure display layer; replaces mock. New wiring. |
| Cross-portfolio monitor + live sim view | Browser / Client (`risk-engine/frontend`) | SSE | Repurposed simulator UI, role-gated. New nav + repoint. |
| Bearer-token auth + role scoping | API / Backend (Nest guard) | — | Auth decision belongs in the API tier, not the client. New. |
| Market-data fetch (drift/vol) | API / Backend (`market-data/`) | Yahoo (primary) / Massive (supplemental) | Server-side proxy + cache; never expose vendor keys client-side. Yahoo built; Massive new. |

## Standard Stack

All libraries below are **already in the repo** unless flagged NEW. Versions verified against the installed `apps/api/package.json` and the npm registry on 2026-05-28.

### Core
| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| `@nestjs/common` / `core` / `platform-express` | `^11.0.0` | The one NestJS service | Already the production stack [VERIFIED: apps/api/package.json] |
| `@prisma/client` + `prisma` | `^7.5.0` | ORM / migrations (`RiskAssessment`, `PlaidItem`, `PortfolioHolding`) | Already used; `RiskAssessment` model exists [VERIFIED: schema.prisma] |
| `@prisma/adapter-pg` | `^7.6.0` | Prisma 7 driver adapter over `pg` | Already wired in `prisma.service.ts` [VERIFIED] |
| `pg` | `^8.20.0` (registry latest 8.21.0) | **Raw `Client` for LISTEN/NOTIFY** (Prisma's pooled adapter can't hold a LISTEN) | Already a dependency; reuse for the bus [VERIFIED: apps/api/package.json] |
| `plaid` (Node server SDK) | `^42.2.0` | link-token / exchange / holdings / ACATS | Already built into `portfolio.service.ts` [VERIFIED: installed 42.2.0] |
| `react-plaid-link` | **NEW** `4.1.1` | `usePlaidLink` hook in `standard-card` | Official Plaid React binding; React 16.8–19 [VERIFIED: npm view 4.1.1; CITED: github.com/plaid/react-plaid-link] |
| `@tanstack/react-query` | `^5.83.0` | Cache + invalidate verdict on push | Already in `standard-card` [VERIFIED: package.json] |
| `rxjs` | `^7.8.1` | `@Sse()` returns `Observable<MessageEvent>` | Already a Nest dep [VERIFIED] |

### Supporting
| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| `@nestjs/schedule` | `^6.1.3` | Continuous-sim day-boundary cadence / scheduled refresh | Already used for the 6am refresh cron; reuse for sim driver if not per-session `setInterval` |
| `@nestjs/throttler` | `^6.5.0` | Rate-limit on-demand refresh (1/user/4h) | Already applied to `/portfolio/refresh` |
| `helmet` | `^8.0.0` | Security headers (already in `main.ts`) | Keep |
| `ioredis` | `^5.10.1` | Optional shared ticker cache (multi-pod) | Only if the in-memory cache proves insufficient on Railway; in-memory is fine at demo volume |
| `nestjs-pg-notify` | optional NEW | Wraps `pg-listen` as a Nest transport with `@PgNotifyEventPattern()` | Convenience only — a raw `pg.Client` + `client.on('notification')` is simpler and avoids a dep; recommend raw `pg` [CITED: npmjs.com/package/nestjs-pg-notify] |

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| SSE (`@Sse()`) for verdict push | WebSocket (`@nestjs/websockets` + `socket.io`) | WS is bidirectional + heavier; the verdict push is one-directional server→client. SSE is simpler, auto-reconnects, works over plain HTTP, and the existing Express engine already proves an SSE pattern (`/sim/:id/stream`). **Recommend SSE.** (Transport granularity to the app stays deferred per CONTEXT.) |
| Raw `pg.Client` for LISTEN | `nestjs-pg-notify` / `pg-listen` | The library adds reconnect handling but also a dep + transport abstraction. At demo scale a single long-lived `pg.Client` with manual reconnect is sufficient and transparent. |
| Massive as Yahoo replacement | Massive supplemental only | Per D-21/SPEC Req 14 Massive is supplemental, Yahoo stays primary, role decision deferred. Do NOT make Massive critical-path. |

**Installation (pnpm — NEVER npm, per CLAUDE.md):**
```bash
pnpm --filter @23-street/api add pg                 # already present — no-op
pnpm --filter <standard-card-workspace> add react-plaid-link
```
> ⚠️ `4. Code/risk-engine/` currently uses **npm** standalone (per relocation todo). When the lift lands, reconcile to pnpm. `standard-card` is a Vite app — confirm whether it is a pnpm workspace member or standalone before `pnpm add`.

**Version verification (run before locking the stack):**
```bash
pnpm view react-plaid-link version   # confirm 4.1.1 still current
pnpm view plaid version              # 42.2.0 installed; check for sandbox-relevant changes
```

## Architecture Patterns

### System Architecture Diagram

```
 [standard-card app]                          [dev/ops monitor (risk-engine/frontend)]
        │                                                  │
   usePlaidLink hook                              role-gated (dev/ops bearer)
        │ open()                                           │ SSE + REST
        ▼                                                  ▼
 ┌─────────────────────────── NestJS service (apps/api) ──────────────────────────────┐
 │                                                                                      │
 │  POST /portfolio/link-token ──► Plaid.linkTokenCreate ──► linkToken ──► (to client)  │
 │                                                                                      │
 │  onSuccess(public_token) ─► POST /portfolio/exchange-token                            │
 │        └─► Plaid.itemPublicTokenExchange ─► access_token (AES-GCM, server-only)       │
 │        └─► refreshHoldings() ─► investmentsHoldingsGet ─► portfolio_holdings (Pg)      │
 │                  │  (multi-account: all items for userId aggregate)                   │
 │                  ▼                                                                    │
 │   [trigger: connect | webhook INVESTMENTS_DEFAULT_UPDATE | manual refresh]            │
 │                  ▼                                                                    │
 │  EligibilityService.evaluate ─► {eligible | soft_demote | hard_reject} + reasonCodes  │
 │                  │  (hard_reject → generic denial to cardholder; codes → monitor)     │
 │                  ▼ (eligible)                                                         │
 │  RiskInputAdapter.buildInput(userId) ─► aggregated holdings + coverage report         │
 │                  ▼                                                                    │
 │  MarketData.getTicker(symbol) ─► {drift,vol,logReturns}   [Yahoo primary→Massive→cache]│
 │                  ▼                                                                    │
 │  RiskEngineService.assess() ─► {aprTier, creditLimit, LTV*, reasonCodes}              │
 │                  ▼                                                                    │
 │  prisma.riskAssessment.create()  ──────────►  pg: NOTIFY 'risk_updated:{userId}'      │  ◄── DB-AS-BUS (NEW)
 │                                                          │                            │
 │  [persistent pg.Client LISTEN] ◄─────────────────────────┘                            │
 │                  │                                                                    │
 │                  ▼                                                                    │
 │   @Sse('/risk/stream')  ──► MessageEvent {userId, computedAt}  ──► (to subscribers)   │
 │                                                                                      │
 │   GET /risk/:userId ─► latest RiskAssessment snapshot (consumers REST-read on push)   │
 │                                                                                      │
 │  ── Continuous sim (LIFT TARGET, Express-only today) ──                               │
 │   SessionStore + DriverLoop(setInterval) ─► runTick/runDayBoundary ─►                 │
 │     attachRisk → attachAnalytics → attachPortfolio (ORDER LOAD-BEARING) ─► SSE ticks   │
 └──────────────────────────────────────────────────────────────────────────────────────┘
```
The cardholder app traces: open Link → onSuccess → exchange → ingest → eligible → assess → NOTIFY → SSE push → REST-read verdict → Card screen (≤5s). The monitor traces the same plus the continuous-sim SSE stream and cross-portfolio overview.

### Recommended Project Structure (additive to existing `apps/api/src`)
```
apps/api/src/
├── risk-engine/
│   ├── compute/ math/            # ALREADY LIFTED — do not touch math
│   ├── sim/                      # NEW (lift): state, engine, lifecycle, backtest, prices, seed, driver-loop.service.ts
│   ├── risk/                     # NEW (lift): var, credit, alerts, listeners (credit math already in compute/)
│   ├── analytics/                # NEW (lift): concentration, correlation, perfMetrics, sensitivity, listeners
│   ├── portfolio/                # NEW (lift): orders, log, listeners (engine-internal, distinct from src/portfolio)
│   ├── sessionstore/             # NEW (lift): contract + memory (or postgres-backed)
│   ├── sim.controller.ts         # NEW: REST control surface (port of routes/sim.js)
│   ├── sim.sse.ts (@Sse)         # NEW: tick stream (port of SSE Pattern B)
│   ├── risk-bus.service.ts       # NEW: NOTIFY emit + persistent pg LISTEN client
│   ├── risk-stream.controller.ts # NEW: @Sse('/risk/stream') consumer push
│   └── risk-engine.service.ts    # EXISTS: assess() — surface LTV into verdict
├── auth/                         # NEW: bearer guard + roles decorator + CORS config
└── portfolio/, eligibility/, market-data/  # EXIST — market-data adds massive-market-data.service.ts
```

### Pattern 1: Postgres LISTEN/NOTIFY as the integration bus
**What:** On each `RiskAssessment` write, emit `NOTIFY`. A long-lived `pg.Client` (NOT the Prisma pool) holds the `LISTEN`. The listener fans out to a NestJS event/Subject that an `@Sse()` endpoint subscribes to.
**When to use:** The locked DB-as-bus pattern (SPEC Req 6, CONTEXT D-09 durability).
**Why a raw `pg.Client`:** "you cannot use connection pools" for LISTEN — pooled clients get recycled and drop the subscription. [CITED: spin.atomicobject.com/postgres-listen-notify-events; tom.catshoek.dev/posts/postgres-sse]
```typescript
// risk-bus.service.ts — NEW. Pattern (not from repo; synthesized from cited sources + pg API).
import { Injectable, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { Client } from 'pg';
import { Subject } from 'rxjs';

@Injectable()
export class RiskBusService implements OnModuleInit, OnModuleDestroy {
  private client!: Client;
  readonly updates$ = new Subject<{ userId: string }>();   // SSE endpoint subscribes

  async onModuleInit() {
    this.client = new Client({ connectionString: process.env.DATABASE_URL });
    await this.client.connect();
    await this.client.query('LISTEN risk_updated');         // channel names can't be parameterized
    this.client.on('notification', (msg) => {
      if (msg.payload) this.updates$.next({ userId: msg.payload });
    });
    this.client.on('error', () => { /* reconnect with backoff — demo-grade */ });
  }
  // Emit AFTER the assessment row commits. Channel + payload (Postgres NOTIFY payload max 8000 bytes).
  async publish(userId: string) {
    await this.client.query(`SELECT pg_notify('risk_updated', $1)`, [userId]);
  }
  async onModuleDestroy() { await this.client?.end(); }
}
```
> SPEC says `NOTIFY 'risk_updated:{userId}'` (channel-per-user). **Prefer a single `risk_updated` channel with `userId` in the payload** — Postgres channel names can't be parameterized in SQL and per-user channels would require dynamic `LISTEN`. Filter by `userId` in the consumer. Flag this to the planner as a minor deviation from the SPEC's literal channel naming (functionally equivalent). [ASSUMED — single-channel-with-payload is the standard pattern; confirm acceptable.]

### Pattern 2: NestJS @Sse() consumer push
**What:** Consumers open an EventSource; the server pushes a lightweight `{userId, computedAt}` event on `risk_updated`; the client then REST-reads `GET /risk/:userId` for the full snapshot (push-then-read, per Railway doc Stage 2).
```typescript
// risk-stream.controller.ts — NEW
import { Controller, Sse, Req } from '@nestjs/common';
import { map, filter } from 'rxjs/operators';
@Controller('risk')
export class RiskStreamController {
  constructor(private bus: RiskBusService) {}
  @Sse('stream')
  stream(@Req() req): Observable<MessageEvent> {
    const me = req.userId;                         // from bearer guard
    const role = req.userRole;
    return this.bus.updates$.pipe(
      filter(e => role === 'devops' || e.userId === me),   // cardholder scope (D-24)
      map(e => ({ data: { userId: e.userId } }) as MessageEvent),
    );
  }
}
```
> `@Sse()` returns `Observable<MessageEvent>`; NestJS handles the SSE framing + heartbeat. [CITED: docs.nestjs.com/techniques/server-sent-events]

### Pattern 3: react-plaid-link real flow
```typescript
// PlaidConnect.tsx — replaces PlaidModal mock. Pattern from official README.
import { usePlaidLink } from 'react-plaid-link';
function PlaidConnect({ linkToken, onLinked }: { linkToken: string; onLinked: () => void }) {
  const { open, ready } = usePlaidLink({
    token: linkToken,                              // from POST /portfolio/link-token
    onSuccess: async (publicToken) => {
      await fetch('/portfolio/exchange-token', {   // server exchanges + ingests + (re)assesses
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ publicToken }),
      });
      onLinked();                                  // D-03: auto-navigate to Card; verdict arrives via SSE
    },
    onExit: (err) => {                             // D-13/Req13: null err = cancel; PlaidLinkError = failure
      if (err) showRetry(err); else returnToPreConnect();
    },
  });
  return <button disabled={!ready} onClick={() => open()}>Connect a brokerage</button>;
}
```
[CITED: github.com/plaid/react-plaid-link — usePlaidLink({token,onSuccess,onExit}); supports React 16.8–19]

### Pattern 4: Massive market-data adapter (Polygon-shaped)
Massive is API-compatible with Polygon.io (`/v2/aggs/ticker/{ticker}/range/{multiplier}/{timespan}/{from}/{to}`, `{o,h,l,c,v,vw,t,n}` results, even an official `client-python` fork). The existing `MarketDataService.getTicker()` returns `{drift, vol, lastClose, logReturns}` computed by `computeReturns(closes)`. A Massive adapter fetches daily bars, extracts the `c` (close) series, and feeds the **same** `computeReturns` — producing an identical `TickerPayload`. This is exactly the "parse Massive into existing outputs" requirement (Req 14).
```typescript
// massive-market-data.service.ts — NEW. Produces the EXISTING TickerPayload shape.
const BASE = 'https://api.massive.com';
// Auth: Bearer header (also accepts ?apiKey= like Polygon). [VERIFIED: WebSearch — Bearer token auth]
async fetchDailyCloses(symbol: string, from: string, to: string): Promise<number[]> {
  const url = `${BASE}/v2/aggs/ticker/${symbol}/range/1/day/${from}/${to}`;
  const res = await fetch(url, { headers: { Authorization: `Bearer ${process.env.MASSIVE_API_KEY}` } });
  const json = await res.json();              // { status, results: [{c, t, ...}], ... }
  return json.results.map((r: any) => r.c);   // feed into the existing computeReturns(closes)
}
```
Plug behind `MarketDataService` with **graceful fallback (D-23):** try Yahoo → on failure try Massive → on failure use last-known cached `TickerPayload`. Never throw out of the verdict path.

### Anti-Patterns to Avoid
- **Re-deriving the verdict/credit math.** `risk-engine.service.assess()` + `compute/credit.ts` are done and Beta-6-faithful. Surface LTV; don't rebuild.
- **Re-building the Plaid backend.** link/exchange/holdings/ACATS/webhook/refresh all exist in `portfolio.service.ts`. The frontend is the only Plaid gap.
- **Using the Prisma `PrismaPg` pool for LISTEN.** Pooled connections drop the subscription. Use a dedicated `pg.Client`.
- **Reordering listener attachment** in the lift. `risk → analytics → portfolio` is load-bearing; analytics reads risk's per-tick cache write, portfolio's day-close reads risk's riskLog. (CLAUDE.md + `listeners.test.js` regression anchor.)
- **Making Massive critical-path.** Demo done-state must not depend on Massive (SPEC Req 14). Yahoo primary.
- **Leaking eligibility reason codes to the cardholder.** ONE generic denial; codes → logs + monitor only (Req 12, D-14).
- **Deleting/regressing any simulator-frontend element** when repurposing it as the monitor (D-10, SPEC Req 8 — zero regression).

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Plaid Link UI | A custom institution-select/auth modal (the current mock) | `react-plaid-link` `usePlaidLink` | Plaid owns institution list, OAuth redirects, MFA, error taxonomy; a mock can't exchange a real token |
| public→access token exchange | Custom fetch + token storage | Existing `portfolio.service.exchangePublicToken` | Already handles AES-GCM storage, item upsert, ACATS, initial refresh |
| Multi-account aggregation | Per-account merge logic | Existing `risk-input.adapter.buildInput(userId)` | Already aggregates ALL holdings by userId with coverage report |
| SSE framing / heartbeat / reconnect | Manual `text/event-stream` writer | NestJS `@Sse()` (server) + browser `EventSource` (client) | Standard handles framing, retry, Last-Event-ID |
| Pg notification listener | Polling `risk_assessments` for new rows | `pg.Client` `LISTEN` + `on('notification')` | Push, not poll; durable; near-instant (well under 5s) |
| Drift/vol from prices | New stats code for Massive | Existing `computeReturns(closes)` | One function already produces the `TickerPayload` shape from any close series |
| Credit limit / LTV ladders | New underwriting math | `compute/credit.ts` (`computeBlendedCredit`, ltv tiers) | Beta-6-faithful, tested, line-ref-commented |
| Eligibility rules | New reject logic | `eligibility-gate.evaluateEligibility()` | Returns outcome + reasonCodes + filteredHoldingIds; Phase 5.1 source of truth |

**Key insight:** The verdict spine, Plaid backend, eligibility gate, and market-data abstraction are all built and tested. The phase's risk is concentrated in (a) the Express→NestJS sim lift (largest, fidelity-sensitive) and (b) the brand-new push/auth/frontend glue. Hand-rolling any of the built pieces would re-introduce solved bugs.

## Runtime State Inventory

> This is partly a refactor/migration phase (Express→NestJS lift + the parity-gated relocation is a *separate* deferred todo). State that survives a code change:

| Category | Items Found | Action Required |
|----------|-------------|------------------|
| Stored data | Postgres: `risk_assessments`, `plaid_items`, `portfolio_holdings`, `securities`, `plaid_acats_auth`, `eligibility_evaluations` (Prisma models, `apps/api/prisma/schema.prisma`). Engine-internal Postgres db is named `23-street` (intentionally preserved per naming memory). | New: `NOTIFY` channel + (optionally) `risk_engine_state` / `risk_calcs` tables per Railway doc — confirm whether `risk_assessments` IS the `risk_calcs` table or a new one is added (SPEC says `risk_calcs`-style; codebase has `risk_assessments`). **Planner must reconcile this naming.** [ASSUMED: `risk_assessments` serves the bus; a separate `risk_calcs` is not needed.] |
| Live service config | Plaid Sandbox dashboard: client_id + sandbox secret (env, not git). Webhook URL (ngrok in dev) registered on link-token create. Massive: API key (env). Railway: env vars (`DEMO_*`/`MOCK_*`/`PLAID_*` prefixes only per boundary). | Provision Massive key; set CORS allowlist for the two frontends; set bearer tokens. None are git-tracked. |
| OS-registered state | `@nestjs/schedule` cron (6am UTC refresh) runs in-process (not OS Task Scheduler). Per-session sim `setInterval` driver (in-process). | None at OS level. On Railway, the cron runs in the always-on container (NOT Railway's cron primitive, per boundary doc). |
| Secrets/env vars | `PLAID_CLIENT_ID`, `PLAID_SANDBOX_SECRET`, `LOCAL_SECRET_ENCRYPTION_KEY`, `ACATS_AUTH_ENCRYPTION_KEY`, `DATABASE_URL`, `PLAID_WEBHOOK_URL`. NEW: `MASSIVE_API_KEY`, bearer-token secret/allowlist. | Code reads via `@nestjs/config`; the LISTEN client needs `DATABASE_URL`. Add Massive + auth secrets. |
| Build artifacts / installed packages | `4. Code/risk-engine/` uses **npm** (own `package.json` + `package-lock.json`); the repo is **pnpm-only**. `apps/api` is a pnpm/Turborepo workspace member. | When the lift/relocation lands, reconcile risk-engine to pnpm (relocation todo). For THIS phase the lift target is `apps/api/src/risk-engine/` (stays in the pnpm workspace) — the *relocation* to `4. Code/...` is the separate deferred todo, so no workspace move during Phase 8. |

**The canonical question — after every file is updated, what runtime state persists?** Postgres data (assessments, holdings, items) persists and is intentionally durable (D-18 accounts-evolve-over-days). The lift is purely code-location; the data substrate is unchanged. No OS-level registrations to re-create.

## Common Pitfalls

### Pitfall 1: LISTEN on a pooled / Prisma connection
**What goes wrong:** Subscription silently drops; pushes stop arriving; verdict never reaches the app within 5s.
**Why it happens:** Connection pools recycle clients; Prisma's `PrismaPg` adapter is a pool. LISTEN requires a dedicated persistent connection.
**How to avoid:** A single long-lived `pg.Client` in a Nest provider (`OnModuleInit`/`OnModuleDestroy`), separate from Prisma. Add reconnect-with-backoff on `error`/`end`.
**Warning signs:** Pushes work for minutes then stop; works locally, flaky on Railway (idle-timeout kills the connection).

### Pitfall 2: Lift breaks listener-attachment order → stale cache / wrong verdict
**What goes wrong:** Analytics reads a `cache.pVar99` that risk hasn't written yet; portfolio day-close reads an empty `riskLog`. Subtle numerical divergence that fails the parity gate.
**Why it happens:** NestJS DI does not guarantee `EventEmitter` registration order unless the attach site is explicit. Express used FIFO call order in `routes/sim.js`.
**How to avoid:** Preserve a single explicit attach site (`attachRisk → attachAnalytics → attachPortfolio`) at session create. The `listeners.test.js` "risk pushes riskLog FIRST, portfolio commits portLog SECOND" spec is the regression anchor — port it.
**Warning signs:** Seed-portfolio output diff outside tolerance; parity gate fails on concentration/credit fields specifically.

### Pitfall 3: Verdict object missing LTV
**What goes wrong:** SPEC Req 4 demands `{credit limit, LTV, APR tier}`, but the persisted `RiskAssessment` only carries `aprTier/aprBps/creditLimitRecommendation/reasonCodes` — LTV is computed in `compute/credit.ts` (`adjustedLTV`) but **not surfaced** into the verdict.
**Why it happens:** The MVP placeholder ladder didn't need LTV in the output contract.
**How to avoid:** Add an `ltv` field to the verdict + `RiskAssessment` (Prisma migration) and populate it from `engineResult.compute.credit.adjustedLTV` (or `blendedLTV`). Decide which LTV (planner). Falls back gracefully when the engine path doesn't run.
**Warning signs:** App has nothing to show for the "LTV" tile; collateral-coverage (Phase 7 D-20) has no live source.

### Pitfall 4: Plaid Sandbox custom holdings can't realize all 4 states
**What goes wrong:** The ineligible state (D-17) needs holdings the Phase 5.1 filter actually rejects (e.g., a short position / leveraged ETF / option), but Plaid Sandbox's default test institutions return a fixed holdings set.
**Why it happens:** Sandbox returns canned data unless you use the **custom Sandbox user** (`custom_sandbox` / `/sandbox/public_token/create` with `override_username='user_custom'` + a custom config JSON) to inject specific securities.
**How to avoid:** Validate the custom-Sandbox holdings JSON against the `strategy-classifier.ts` reject conditions before locking seed compositions (D-16/D-17). The repo already has `sandbox-short-stock-spike.spec.ts` + `q5-short-stock-spike.mjs` — reuse those reject fixtures as the ineligible composition. [VERIFIED: files exist in eligibility/ and tools/]
**Warning signs:** Ineligible seed user comes back `eligible`; multi-account seed only links one institution.

### Pitfall 5: 5s freshness budget blown by serial market-data fetches
**What goes wrong:** `tryRunEngine` fetches a ticker per holding; a 10-position portfolio serially could exceed 5s, especially if Yahoo is slow.
**Why it happens:** Network tail latency × N positions.
**How to avoid:** The code already parallelizes (`Promise.all` in `fetchTickerData`) — preserve that. Keep the 5-min in-memory ticker cache warm. Massive's free tier is **5 req/min** — do NOT use Massive as primary for a multi-position portfolio assessment (rate limit would serialize/throttle). Yahoo primary keeps the budget. [VERIFIED: Massive free tier 5 req/min]
**Warning signs:** First assessment after cache-clear is slow; Massive-primary path hits 429s.

### Pitfall 6: CORS / bearer between two frontends and one API
**What goes wrong:** `main.ts` currently calls bare `app.enableCors()` (allow-all) + uses an `x-user-id` header shortcut. Two origins (cardholder + monitor) + role scoping need a real allowlist + a guard.
**How to avoid:** Configure `enableCors({ origin: [cardholderOrigin, monitorOrigin], credentials: true })`; add a bearer guard that resolves `{userId, role}` and attaches to the request; scope `cardholder` to own userId, `devops` to all (D-24). Replace `requireUserId(headers)` reads with the guard's `req.userId`.
**Warning signs:** SSE connection blocked by CORS; a cardholder token reads another user's verdict (SPEC Req 11 acceptance fails).

## Code Examples

### Surfacing LTV into the verdict (Req 4)
```typescript
// risk-engine.service.ts — in the engineResult branch of assess()
if (engineResult) {
  creditLimit = clampCreditLimit(engineResult.compute.credit.creditLim);
  const ltv = engineResult.compute.credit.adjustedLTV;   // ALREADY computed in compute/credit.ts
  // add `ltv` to RiskAssessment (Prisma migration: add column) + return object
}
```

### Triggering re-assessment on the three D-06 events
```typescript
// on connect: exchange-token already calls refreshHoldings → call assess() after.
// on webhook: plaid-webhook.controller INVESTMENTS_DEFAULT_UPDATE → refreshHoldings → assess().
// on manual: POST /portfolio/refresh (throttled 1/user/4h) → assess().
// Each assess() write triggers RiskBusService.publish(userId) → NOTIFY → SSE → app.
```

### NestJS @Sse server-sent events (from official docs)
```typescript
// Source: docs.nestjs.com/techniques/server-sent-events
@Sse('events')
sse(): Observable<MessageEvent> {
  return interval(1000).pipe(map((_) => ({ data: { hello: 'world' } } as MessageEvent)));
}
```

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| Engine compute client-side (Beta-6 monolith) | Backend-resident engine (Phase A/B/C in-tree port) | 2026-05-18→05-22 | The Express backend already hosts the full engine; the lift target is NestJS, not a from-scratch build |
| Plaid mock modal (`linkAccount()` flips local state) | Real `react-plaid-link` + server token exchange | This phase | The only Plaid frontend gap; backend is done |
| Static per-account mock-data verdict (Phase 7) | Unified fully-live engine-backed verdict (D-07) | This phase | `usePortfolioData`/`mockData.ts`-derived `creditLimit` is replaced by live engine API; supersedes Phase 7 D-01/07/12 |
| `x-user-id` header shortcut | Bearer-token + 2 scoped roles | This phase | Demo-grade auth; Cognito still deferred |
| Yahoo-only market data | Yahoo primary + Massive supplemental (role TBD) | This phase | Massive parsed into existing `TickerPayload`; graceful fallback |

**Deprecated/outdated:**
- Phase 7's static-mock-data verdict path — superseded by D-07/D-09 (everything live).
- The SPEC's literal `NOTIFY 'risk_updated:{userId}'` channel-per-user phrasing — prefer single-channel + payload (functionally equivalent; flagged in Assumptions).

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | Single `risk_updated` channel with `userId` in NOTIFY payload (not per-user channel) is acceptable | Pattern 1 | Low — functionally equivalent; if SPEC's literal channel-per-user is required, dynamic LISTEN per connected user is needed (more complex). Confirm with planner. |
| A2 | `risk_assessments` table serves as the DB-bus snapshot store (no separate `risk_calcs` table needed) | Runtime State | Medium — Railway doc lists `risk_calcs` + `risk_engine_state`. If the engine's continuous-sim state must persist separately, a `risk_engine_state` table is additive. Planner should reconcile table naming. |
| A3 | Massive is Polygon.io-API-compatible (endpoint paths + response schema) | Stack / Pattern 4 | Low — confirmed: `/v2/aggs/...` path + `{o,h,l,c,v,vw,t,n}` schema + official `client-python` fork match Polygon exactly. A Polygon-style adapter will work. |
| A4 | Massive Bearer-token auth (also `?apiKey=` like Polygon) | Pattern 4 | Low — WebSearch confirmed Bearer via Authorization header. Verify against live key during the D-21 spike. |
| A5 | The LTV to surface in the verdict is `compute.credit.adjustedLTV` | Pitfall 3 / Code | Medium — could be `blendedLTV` or `effectiveLTV`; planner/risk-engine team picks which LTV the cardholder sees (Phase 7 D-20 collateral-coverage semantics). |
| A6 | `standard-card` can take `react-plaid-link` via pnpm without a workspace conflict | Stack | Low — it's a Vite React app with React 18.3; react-plaid-link supports 16.8–19. Confirm whether it's a workspace member or standalone before `pnpm add`. |
| A7 | The ~5s freshness budget is met by SSE push + parallel ticker fetch + warm cache | Pitfall 5 | Low — NOTIFY→SSE is sub-second; the risk is market-data fetch latency, mitigated by parallel + cache. Massive-primary would risk it (5 req/min). |
| A8 | The dev/ops monitor (`risk-engine/frontend`) repoints to NestJS by changing API base URL only | Req 8 | Medium — the frontend's `lib/api/client.js` targets the Express endpoint shapes (`/api/sim/*`). The lifted NestJS controllers must preserve those paths/shapes, or the frontend's API client needs updates (risk to the zero-regression constraint). |

**The Massive role decision itself (D-21) is intentionally deferred** — this research produces the capabilities findings (the input to the blocking mid-buildout MD); it does not resolve whether Massive supplements or replaces Yahoo.

## Open Questions (RESOLVED)

*All four resolved during `/gsd:plan-phase 8` — resolution + owning plan noted inline.*

1. **Which LTV does the cardholder see?**
   - What we know: `compute/credit.ts` produces `blendedLTV`, `effectiveLTV`, `adjustedLTV`.
   - What's unclear: which one is the "LTV" in the verdict (and whether Phase 7's collateral-coverage tile wants the same number).
   - Recommendation: planner + risk-engine team pick during plan-phase; default to `adjustedLTV` (the utilization-adjusted figure that bounds the credit limit).
   - **RESOLVED → 08-02** (+ 08-01 spec scaffold, 08-PATTERNS § change #1): the verdict surfaces `adjustedLTV`. Carried as a `must_have` truth for risk-engine confirmation at execution.

2. **`risk_calcs` vs `risk_assessments` table naming, and a separate `risk_engine_state`.**
   - What we know: codebase has `risk_assessments`; SPEC/Railway doc reference `risk_calcs` + `risk_engine_state`.
   - What's unclear: whether the continuous-sim's evolving state (D-18 accounts-evolve-over-days) needs its own persisted table or lives in the SessionStore.
   - Recommendation: reuse `risk_assessments` for verdict snapshots; add `risk_engine_state` only if the multi-day sim must survive process restarts (the Express engine explicitly does NOT support cross-restart resume — see backend/README "Cross-restart session resume out of scope").
   - **RESOLVED → 08-02 + 08-06** (+ 08-PATTERNS): `risk_assessments` IS the DB-as-bus snapshot table; no separate `risk_calcs`/`risk_engine_state` added (cross-restart sim resume stays out of scope, consistent with the Express engine).

3. **Does the monitor frontend's API client need rework, or just a base-URL repoint?**
   - What we know: it calls Express `/api/sim/*` + `/api/risk/*` + `/api/analytics/*` shapes via `lib/api/client.js`.
   - What's unclear: whether the NestJS lift preserves those exact paths.
   - Recommendation: the lift SHOULD preserve the `/api/sim/*` REST + SSE contract verbatim so the monitor repoints with a base-URL change only — this directly protects the zero-regression constraint (D-10).
   - **RESOLVED → 08-05 + 08-11**: the lift preserves the `/api/sim/*` REST + SSE contract verbatim (08-05); the monitor is a base-URL-only repoint (08-11), protecting the zero-regression constraint (D-10).

4. **Where exactly in the buildout does the Massive blocking gate sit (D-21)?**
   - What we know: "mid-buildout, after Express→NestJS translation + basic wiring; exact position TBD."
   - Recommendation: planner positions the Massive capabilities-MD spike as a gate between the engine-lift wave and the market-data-supplement wave.
   - **RESOLVED → 08-07**: the Massive capabilities-MD spike is the Wave 3a blocking gate (`checkpoint:decision`), sitting after the engine-lift waves (1–2) and before the Massive adapter (08-09, Wave 4). The role decision (supplement vs replace) remains intentionally deferred to that gate's output — produced, not pre-decided.

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| Postgres (LISTEN/NOTIFY) | DB-as-bus | ✓ (docker-compose + Railway plugin) | 15+ | — (core) |
| `pg` driver | LISTEN client | ✓ | 8.20.0 installed | — |
| Plaid SDK + Sandbox keys | Plaid flow | ✓ SDK / ⚠ keys | plaid 42.2.0 | Keys must be in `.env.local` (dashboard.plaid.com) |
| `react-plaid-link` | App Link UI | ✗ (NEW) | 4.1.1 (registry) | none — required for Req 2 |
| Massive API key | Req 14 supplemental feed | ✗ | — | Yahoo primary covers the demo done-state (Massive is non-critical-path by design) |
| ngrok (webhook dev) | Plaid webhook re-assess (D-06) | ⚠ optional | — | Manual refresh + connect triggers cover re-assess without the webhook locally |
| Redis | shared ticker cache | ✓ (compose/Railway) but optional | ioredis 5.10.1 | In-memory cache is sufficient at demo volume |
| Railway account/project | demo hosting | ⚠ provisioning | — | Local dev works fully without Railway; Railway is the demo URL surface |

**Missing dependencies with no fallback:**
- `react-plaid-link` — must be added (pnpm) to `standard-card`.
- Plaid Sandbox keys — must be configured (free; dashboard.plaid.com).

**Missing dependencies with fallback:**
- Massive API key — Yahoo is primary; the demo does not depend on Massive.
- ngrok — connect + manual-refresh triggers cover re-assessment locally; webhook is one of three triggers (D-06).

## Validation Architecture

> `workflow.nyquist_validation` is `true` (config.json) — section included.

### Test Framework
| Property | Value |
|----------|-------|
| Framework (backend) | Jest `^29.7.0` + ts-jest + `supertest` `^7.0.0` (NestJS standard) [VERIFIED: apps/api/package.json] |
| Framework (engine port-reference) | Node test files `*.test.js` colocated in `4. Code/risk-engine/backend/src` (the parity-suite source) |
| Framework (frontend) | Vitest-style `*.test.js` exist in `risk-engine/frontend`; `standard-card` has no test runner configured (Wave 0 gap if app-level tests wanted) |
| Config file | `apps/api` jest config (NestJS default) ; engine specs run via its own npm scripts |
| Quick run command | `pnpm --filter @23-street/api test -- <pattern>` |
| Full suite command | `pnpm --filter @23-street/api test` (+ the ported engine parity suite) |

### Phase Requirements → Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| Req 1 | Engine parity (seed-portfolio outputs match Express within tolerance) | integration | port `backend/src/**/*.test.js` + a seed-output diff harness | ❌ Wave 0 (parity harness new) |
| Req 1 | Listener attach order preserved | unit | port `listeners.test.js` "risk FIRST, portfolio SECOND" | ✅ exists in Express tree (port it) |
| Req 2/3 | exchange-token → access_token + holdings persist; ≥2 accounts aggregate | integration | `pnpm --filter @23-street/api test portfolio.integration` | ✅ `portfolio/__tests__/portfolio.integration.spec.ts` |
| Req 4 | Verdict returns limit>0 + LTV + APR 12% (connected) / 30% (unconnected) | unit | `pnpm --filter @23-street/api test risk-engine.service` | ✅ `risk-compute.service.spec.ts` (extend for LTV-in-verdict) |
| Req 5 | Connect flips 30%→12% | integration | new spec: unconnected assess → link → re-assess | ❌ Wave 0 |
| Req 6 | NOTIFY observable via psql LISTEN; REST-read latest | integration | new spec: insert assessment → assert NOTIFY + GET /risk/:id | ❌ Wave 0 |
| Req 11 | cardholder token can't read other user; devops reads all | integration (supertest) | new auth-guard spec | ❌ Wave 0 |
| Req 12 | ineligible → generic denial; codes internal only | integration | `pnpm --filter @23-street/api test sandbox-short-stock-spike` (reuse reject fixture) | ✅ `eligibility/sandbox-short-stock-spike.spec.ts` |
| Req 13 | Plaid cancel/error → no orphaned token / partial verdict | integration | new spec: exchange failure leaves no plaid_item row | ❌ Wave 0 |
| Req 14 | Massive smoke reachable + parses into existing outputs | smoke + unit | new: Massive adapter produces TickerPayload; live smoke gated on key | ❌ Wave 0 |
| Req 7/8 | App verdict ≤5s; monitor zero-regression | manual | manual walkthrough (SSE timing + regression pass) | manual-only (justified — UI/timing) |

### Sampling Rate
- **Per task commit:** `pnpm --filter @23-street/api test -- <touched-module>` (sub-30s).
- **Per wave merge:** full `apps/api` jest suite + the ported engine parity suite + seed-output diff within tolerance.
- **Phase gate:** full suite green + the parity gate (suite green + seed diff within tolerance + manual sign-off, per SPEC constraint) before `/gsd-verify-work`. Note this IS the relocation todo's trigger condition — same bar.

### Wave 0 Gaps
- [ ] Engine **parity harness** — runs fixed seed portfolios through Express and NestJS, diffs outputs within a defined numerical tolerance (the SPEC's parity gate). Reuse `tools/beta6-portfolio-fixtures.mjs`.
- [ ] Port `listeners.test.js` (attach-order regression) into the NestJS suite.
- [ ] `risk-bus`/NOTIFY integration spec (insert → assert NOTIFY payload + REST-read).
- [ ] Auth-guard spec (role scoping — cardholder own-scope vs devops all-scope).
- [ ] APR-flip integration spec (unconnected → link → re-assess → 12%).
- [ ] Plaid cancel/error spec (no orphaned token / partial verdict row).
- [ ] Massive adapter unit spec (TickerPayload shape) + a key-gated live smoke.
- [ ] (optional) `standard-card` test runner if app-level verdict-display tests are wanted (currently none configured).

*(Existing infra covers Plaid integration, eligibility reject, and base risk-compute; the bus/auth/parity/Massive specs are net-new.)*

## Security Domain

> `security_enforcement` not set to `false` → included. This is a **demo** with **synthetic Sandbox data only** (Railway boundary) — no real PII/PCI/FCRA scope this phase. Controls below are demo-appropriate, not production-grade (Cognito et al. deferred).

### Applicable ASVS Categories
| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V2 Authentication | yes (demo-grade) | Bearer token (no Cognito) — D-24; pre-seeded users |
| V3 Session Management | partial | Bearer token in Authorization header; SSE connection inherits the bearer; no cookies |
| V4 Access Control | yes | Two scoped roles — cardholder own-userId, devops all-scope; SSE + REST both enforce scope (Req 11) |
| V5 Input Validation | yes | `class-validator`/`class-transformer` DTOs (already in `apps/api`) on link/exchange/refresh bodies |
| V6 Cryptography | yes (already) | access_token + ACATS via AES-GCM (`crypto/aes-gcm.ts`); never hand-roll — already done |
| V7 Error Handling / Logging | yes | Eligibility reason codes to logs/monitor ONLY, never to cardholder (Req 12); pino redaction already configured |
| V9 Communications | yes | CORS allowlist (replace bare `enableCors()`); HTTPS at Railway edge |
| V10 Malicious Code / SCA | yes | pnpm-only (CLAUDE.md); supply-chain hardening is filed + gated (do NOT execute pre-emptively) |

### Known Threat Patterns for this stack
| Pattern | STRIDE | Standard Mitigation |
|---------|--------|---------------------|
| Cardholder reads another user's verdict | Information Disclosure | Role-scoped guard + SSE filter by userId (Req 11) |
| Eligibility rule leakage to cardholder | Information Disclosure | Single generic denial; reason codes server-side only (Req 12, D-14) |
| Plaid access_token exposure | Information Disclosure / Elevation | Token stays server-side (AES-GCM); exchange is server-only; client never sees access_token (already enforced) |
| Forbidden real-data on Railway | Compliance / Tampering | Sandbox-only; env-var prefix allowlist (`DEMO_*`/`MOCK_*`/`PLAID_*`); boundary doc enforcement |
| NOTIFY payload injection | Tampering | Payload is a userId (UUID); parameterized `pg_notify($1)`; validate on receipt |
| SQL injection | Tampering | Prisma parameterized queries throughout; raw SQL limited to `LISTEN`/`pg_notify` with bound params |
| Open CORS allowing rogue origin to read verdicts | Spoofing / Info Disclosure | Replace `app.enableCors()` allow-all with an explicit two-origin allowlist |

## Sources

### Primary (HIGH confidence — codebase + installed versions)
- `apps/api/src/risk-engine/risk-engine.service.ts` — verdict object + persistence ALREADY built (`{aprTier,aprBps,creditLimitRecommendation,reasonCodes}` → `RiskAssessment`)
- `apps/api/src/risk-engine/compute/credit.ts` — credit limit + LTV math (Beta-6 line refs)
- `apps/api/src/risk-engine/risk-input.adapter.ts` — multi-account aggregation by userId + coverage report
- `apps/api/src/portfolio/portfolio.service.ts` + `portfolio/README.md` — full Plaid backend (link/exchange/holdings/ACATS/webhook/refresh)
- `apps/api/src/eligibility/eligibility-gate.ts` — `evaluateEligibility()` outcome + reasonCodes + filteredHoldingIds
- `apps/api/src/market-data/market-data.service.ts` — `TickerPayload {drift,vol,lastClose,logReturns}` + `computeReturns(closes)`
- `apps/api/prisma/schema.prisma` — `RiskAssessment`, `PlaidItem`, `PortfolioHolding`, `Security`, `EligibilityEvaluation`
- `apps/api/src/main.ts` / `app.module.ts` — bootstrap (bare CORS, helmet, pino); module wiring
- `apps/api/src/dev/dev.controller.ts` — `seed-user` / `seed-portfolio` (NODE_ENV-gated)
- `4. Code/risk-engine/backend/README.md` + `CLAUDE.md` — engine architecture, lift map, listener-order rule, SSE Pattern B, cross-restart-out-of-scope
- `4. Code/standard-app/standard-card/src/components/PlaidModal.tsx` — the MOCK (confirmed: `linkAccount()` flips local state, no SDK)
- `4. Code/standard-app/standard-card/src/lib/{LinkedAccountsContext,usePortfolioData}.tsx` — current mock-derived credit/LTV plumbing
- `apps/api/package.json` — installed versions (NestJS 11, Prisma 7.5, plaid 42.2.0, pg 8.20.0)
- `.planning/todos/pending/2026-05-15-railway-demo-pipeline-hosting.md` — DB-as-bus / bearer / Sandbox-only / Railway boundary
- `.planning/todos/pending/2026-05-28-relocate-nestjs-monorepo-to-4-code.md` — parity-gated relocation (NOT this phase)

### Secondary (MEDIUM — official docs / verified search)
- github.com/plaid/react-plaid-link — `usePlaidLink({token,onSuccess,onExit})`; React 16.8–19 [CITED]
- docs.nestjs.com/techniques/server-sent-events — `@Sse()` returns `Observable<MessageEvent>` [CITED]
- spin.atomicobject.com/postgres-listen-notify-events ; tom.catshoek.dev/posts/postgres-sse — LISTEN needs a non-pooled persistent client [CITED]
- massive.com/docs/rest/stocks/aggregates/custom-bars — `/v2/aggs/ticker/{ticker}/range/{m}/{timespan}/{from}/{to}` + `{o,h,l,c,v,vw,t,n}` (Polygon-compatible) [CITED]
- WebSearch — Massive: Bearer auth, free tier 5 req/min + delayed data, paid from $199/mo, US exchanges + OTC + dark pools, history to 2003, official `client-python` (Polygon fork) [VERIFIED via multiple results]
- npm registry — react-plaid-link 4.1.1, pg 8.21.0, @nestjs/event-emitter 3.1.0 [VERIFIED: npm view]

### Tertiary (LOW — flag for validation)
- Massive exact rate-limit on PAID tiers, SLA terms, and precise free-tier delay (15-min?) — not confirmed; resolve in the D-21 capabilities spike with a live key.

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH — installed versions verified; new deps confirmed against registry.
- Architecture / existing-build ground truth: HIGH — read the actual source for verdict, Plaid, eligibility, market-data, schema, mock modal.
- DB-as-bus / SSE pattern: MEDIUM-HIGH — pattern from official Nest docs + cited LISTEN/NOTIFY sources; not yet implemented in-repo.
- Massive: MEDIUM — Polygon-compatibility (paths + schema) confirmed via doc fetch; auth/pricing via search; live-key behavior (rate limits, delay) needs the D-21 spike.
- Pitfalls: HIGH — derived from the codebase's own documented gotchas (listener order, LTV-not-surfaced, cross-restart, table naming) + verified rate-limit constraint.

**Research date:** 2026-05-28
**Valid until:** ~2026-06-27 for stack (stable); Massive findings re-verify at the D-21 spike (vendor docs are fast-moving / JS-rendered).
