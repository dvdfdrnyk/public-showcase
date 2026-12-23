# Phase 8: Risk Engine ↔ App Demo Integration - Pattern Map

**Mapped:** 2026-05-28
**Files analyzed:** 18 new/modified files across 6 seams
**Analogs found:** 16 / 18 (2 net-new with partial analogs)

> This is a WIRING phase against an existing, heavily-built codebase. Analogs are abundant and load-bearing. The verdict spine, Plaid backend, eligibility gate, and market-data layer are DONE — new files copy their patterns; they do NOT re-derive them. Read RESEARCH.md `## Anti-Patterns to Avoid` + `## Don't Hand-Roll` alongside this map.
>
> **Package manager:** pnpm only (never npm) per CLAUDE.md. Any install command in a plan must be `pnpm --filter <workspace> add <pkg>`. `4. Code/risk-engine/` is currently npm-standalone — reconcile only when/if the lift lands there (out of scope this phase; lift target is `apps/api/src/risk-engine/`, inside the pnpm workspace).

## File Classification

| New/Modified File | Role | Data Flow | Closest Analog | Match Quality |
|-------------------|------|-----------|----------------|---------------|
| `apps/api/src/risk-engine/risk-bus.service.ts` | service (NEW) | event-driven (pub-sub) | `4. Code/risk-engine/backend/src/sessionstore/memory.js` (EventEmitter substrate) + `apps/api/src/portfolio/secrets/plaid-secrets.service.ts` (OnModuleInit provider) | role-match |
| `apps/api/src/risk-engine/risk-stream.controller.ts` | controller (NEW, @Sse) | streaming (server→client) | `4. Code/risk-engine/backend/src/routes/sim.js` GET `/:id/stream` (SSE) + `apps/api/src/market-data/market-data.controller.ts` (Nest controller shape) | role-match |
| `apps/api/src/risk-engine/risk-engine.service.ts` (MODIFY: surface LTV + call bus.publish) | service | CRUD + transform | itself (lines 94-149 — verdict write path) | exact (self) |
| `apps/api/prisma/schema.prisma` + new migration (add `ltv` to RiskAssessment) | model + migration | CRUD | `RiskAssessment` model (schema.prisma:127-141) + `20260508221918_add_risk_assessments/migration.sql` | exact |
| `apps/api/src/risk-engine/sim/*` (lift: state/engine/lifecycle/driver-loop/seed) | service (NEW, lift) | streaming + event-driven | `4. Code/risk-engine/backend/src/sim/*` (1:1 port source) | exact (port) |
| `apps/api/src/risk-engine/{risk,analytics,portfolio}/listeners.ts` (lift) | service (NEW, lift) | event-driven | `4. Code/risk-engine/backend/src/risk/listeners.js` (+ analytics/portfolio siblings) | exact (port) |
| `apps/api/src/risk-engine/sessionstore/*` (lift) | store (NEW, lift) | event-driven | `4. Code/risk-engine/backend/src/sessionstore/{contract,memory}.js` | exact (port) |
| `apps/api/src/risk-engine/sim.controller.ts` + `sim.sse.ts` (lift REST+SSE control surface) | controller (NEW, lift) | request-response + streaming | `4. Code/risk-engine/backend/src/routes/sim.js` | exact (port) |
| `apps/api/src/market-data/massive-market-data.service.ts` (NEW) | service (NEW) | request-response (fetch+transform) | `apps/api/src/market-data/yahoo-finance.service.ts` + `market-data.service.ts` (`computeReturns`/`TickerPayload`) | exact (sibling adapter) |
| `apps/api/src/auth/*` (bearer guard + role decorator + CORS) | middleware (NEW) | request-response | `apps/api/src/portfolio/webhooks/plaid-webhook.guard.ts` (Nest guard) + `portfolio.controller.ts` `requireUser()` (the shortcut being replaced) | role-match |
| `apps/api/src/main.ts` (MODIFY: CORS allowlist) | config | — | itself (main.ts:12 `app.enableCors()`) | exact (self) |
| `apps/api/src/dev/dev.controller.ts` (MODIFY/EXTEND: 4-state seed) | controller | CRUD | itself (`seed-user`/`seed-portfolio`) | exact (self) |
| `4. Code/standard-app/standard-card/src/components/PlaidConnect.tsx` (replaces `PlaidModal.tsx`) | component (REPLACE) | request-response | `PlaidModal.tsx` (mock being replaced) + RESEARCH Pattern 3 (`usePlaidLink`) | role-match |
| `standard-card/src/lib/LinkedAccountsContext.tsx` (MODIFY: real link-token/exchange) | provider | request-response | itself (mock `linkAccount`) + `portfolio.controller.ts` link/exchange endpoints | role-match |
| `standard-card/src/lib/useVerdict.ts` (NEW: live verdict via SSE + React Query) | hook (NEW) | streaming → CRUD | `usePortfolioData.ts` (the mock-derived hook being replaced) | role-match |
| `standard-card/src/lib/usePortfolioData.ts` (MODIFY/REPLACE mock→live) | hook | transform | itself (mock derivation) | exact (self) |
| dev/ops monitor frontend (repoint `4. Code/risk-engine/frontend/`) + cross-portfolio overview + role gate | component (REUSE) | streaming + CRUD | `4. Code/risk-engine/frontend/src/lib/api/sim.js` (the `/api/sim/*` client — PRESERVE) | exact (reuse-all) |
| `apps/api/src/risk-engine/risk-engine.module.ts` (MODIFY: wire bus + stream + sim) | config | — | `portfolio.module.ts` (module wiring shape) | role-match |

## Pattern Assignments

### `apps/api/src/risk-engine/risk-engine.service.ts` (MODIFY — service, CRUD+transform)

**Analog:** itself. This is the verdict spine. RESEARCH Pitfall 3 + Code Examples are authoritative.

**The two surgical changes (do NOT rewrite the file):**

1. **Surface LTV into the verdict.** In the `engineResult` branch (currently lines 98-103), the LTV is already computed in `compute/credit.ts` but discarded. Add it:
```typescript
// risk-engine.service.ts ~line 99, engineResult branch of assess()
if (engineResult) {
  creditLimit = clampCreditLimit(engineResult.compute.credit.creditLim);
  const ltv = engineResult.compute.credit.adjustedLTV;  // ALREADY computed; pick adjustedLTV per RESEARCH A5/Open-Q1
  // → add `ltv` to the RiskAssessment.create() data + the returned RiskAssessment object
}
```
Add `ltv: number | null` to the `RiskAssessment` interface (lines 20-28), the `prisma.riskAssessment.create({ data: {...} })` block (lines 134-149), and `findLatest`'s mapping (lines 180-194). Fallback paths (placeholder ladder, unconnected, eligibility-synthetic) set `ltv: null`.

2. **Publish on the bus after the row commits.** The `prisma.riskAssessment.create()` at line 134 IS the write point. Immediately after it commits (after line 149), call `this.riskBus.publish(userId)`. Inject `RiskBusService` in the constructor (lines 42-47) following the existing DI pattern.

**Existing connect→reassess→flip mechanic (preserve):** the tier already keys off `summary.activeItemCount > 0 && summary.totalValue > 0` (line 91). Connecting flips it for free — no new logic. The three D-06 re-assess triggers (connect / webhook / manual refresh) all re-enter `assess()` (RESEARCH Code Examples "Triggering re-assessment").

---

### `apps/api/src/risk-engine/risk-bus.service.ts` (NEW — service, pub-sub)

**Analog:** `apps/api/src/portfolio/secrets/plaid-secrets.service.ts` (OnModuleInit provider lifecycle shape) + the Express `sessionstore/memory.js` EventEmitter substrate. Full reference pattern is RESEARCH **Pattern 1** (synthesized + cited).

**Critical constraints (RESEARCH Pitfall 1):**
- Use a dedicated raw `pg.Client` (NOT the Prisma `PrismaPg` pool — pooled connections drop the LISTEN). `pg` 8.20.0 is already installed.
- `OnModuleInit`: `connect()` → `LISTEN risk_updated` → `client.on('notification', ...)` → push `userId` onto an `rxjs Subject` (`updates$`).
- `OnModuleDestroy`: `client.end()`.
- `publish(userId)`: `SELECT pg_notify('risk_updated', $1)` — **single channel + userId in payload**, NOT the SPEC's literal per-user channel (RESEARCH A1: Postgres channel names can't be parameterized; flag as a minor accepted deviation; filter by userId at the consumer).
- Add reconnect-with-backoff on `error`/`end` (Railway idle-timeout kills idle connections — Pitfall 1 warning sign).

Use `@nestjs/config` to read `DATABASE_URL` (consistent with the rest of `apps/api`).

---

### `apps/api/src/risk-engine/risk-stream.controller.ts` (NEW — controller, @Sse streaming)

**Analog:** Nest `@Sse()` (RESEARCH **Pattern 2** + Code Examples, cited from docs.nestjs.com). Controller shape copies `market-data.controller.ts`. The SSE *semantics* (heartbeat, scope filtering) copy the Express `routes/sim.js` GET `/:id/stream` (lines 501-624).

```typescript
@Controller('risk')
export class RiskStreamController {
  constructor(private bus: RiskBusService) {}
  @Sse('stream')
  stream(@Req() req): Observable<MessageEvent> {
    const me = req.userId; const role = req.userRole;   // from bearer guard
    return this.bus.updates$.pipe(
      filter(e => role === 'devops' || e.userId === me),  // D-24 cardholder own-scope
      map(e => ({ data: { userId: e.userId } }) as MessageEvent),
    );
  }
}
```
Push-then-read: the SSE event carries only `{userId, computedAt}`; consumers then REST-read `GET /risk/:userId` (a new findLatest-backed endpoint — copy `portfolio.controller.ts` `@Get('summary')` shape, lines 123-236, but role-scoped). NestJS handles SSE framing/heartbeat (Express's manual 15s `: ping` heartbeat at sim.js:609 is NOT needed — but the Express sim-stream lift below DOES still need it).

---

### Engine lift — `apps/api/src/risk-engine/{sim,risk,analytics,portfolio,sessionstore}/*` + `sim.controller.ts` + `sim.sse.ts` (NEW, port)

**Analog:** 1:1 port from `4. Code/risk-engine/backend/src/*`. This is the largest, fidelity-sensitive chunk. Read `4. Code/risk-engine/CLAUDE.md` "Architecture decisions" + `4. Code/risk-engine/backend/README.md` lift mapping table before touching.

**LOAD-BEARING rules carried verbatim to NestJS (CLAUDE.md + RESEARCH Pitfall 2):**

1. **Listener-attachment order is load-bearing.** The Express attach site (`routes/sim.js` POST `/session`, lines 220-222) attaches `risk → portfolio → analytics` (note: D.3a reordered from the older `risk → analytics → portfolio` — read sim.js:204-219 for the exact current order + rationale before porting). The regression anchor is `4. Code/risk-engine/backend/src/risk/listeners.test.js` "risk pushes riskLog FIRST, portfolio commits portLog SECOND" — **port this test**. In NestJS, preserve ONE explicit attach site (DI does not guarantee EventEmitter registration order).

2. **Listener structure to copy** (`risk/listeners.js`, fully read): each domain exports `attachXxxListeners(store, sessionId)`, registers `tick` + `day_boundary` handlers via `store.on(...)`, each handler opens its own `store.withSession` producer, and wraps its body in a try/catch swallowing `SessionNotFoundError` (eviction-mid-tick race). The cadence gate is `equityMV > 0 && tick % varCadence(params.speed) === 0` (listeners.js:70).

3. **SSE control surface** (`routes/sim.js`, fully read): the REST routes (`/session`, `/:id`, `/:id/params`, `/:id/{start,pause,resume,stop,reset,step}`, order/risklog routes) + GET `/:id/stream` with Pattern B reconnect (Last-Event-ID replay + `resync` on stale). **PRESERVE the `/api/sim/*` path + payload contract verbatim** so the monitor frontend repoints with a base-URL change only (RESEARCH A8/Open-Q3 — protects the zero-regression constraint). Lift the `wrap()` SessionNotFoundError→410 helper (sim.js:176-185) and `orderErrorToStatus` (sim.js:107-124).

4. **Beta-6 fidelity:** Z-constants verbatim, top-of-file Beta-6 line-ref comments preserved (CLAUDE.md). Math + compute are already lifted (`apps/api/src/risk-engine/{math,compute}`) — do NOT touch them.

5. **Driver loop:** per-session `setInterval` (`sim/driverLoop.js`). RESEARCH notes `@nestjs/schedule` is available but the per-session setInterval pattern ports directly.

---

### `apps/api/src/market-data/massive-market-data.service.ts` (NEW — service, fetch+transform)

**Analog:** `apps/api/src/market-data/yahoo-finance.service.ts` + `market-data.service.ts` (both fully read). This is the cleanest analog match in the phase.

**Pattern (RESEARCH Pattern 4 + Don't Hand-Roll):** Massive is Polygon-compatible. The new adapter fetches daily bars (`/v2/aggs/ticker/{symbol}/range/1/day/{from}/{to}`, Bearer auth via `MASSIVE_API_KEY`), extracts the `c` (close) series, and feeds the **existing** `computeReturns(closes)` (market-data.service.ts:86) to produce the **identical** `TickerPayload {drift, vol, lastClose, logReturns, ...}` (market-data.service.ts:20-27). Copy the `HttpException` error-shape pattern from `market-data.service.ts:44-74` (`{code, message}` + status).

**Plug behind `MarketDataService` with graceful fallback (D-23):** Yahoo primary → Massive → last-known cached payload. Never throw out of the verdict path. RESEARCH Pitfall 5: do NOT make Massive primary for multi-position assessments (free tier 5 req/min would throttle the ≤5s budget). The Massive *role decision* is gated behind the D-21 mid-buildout capabilities-MD research task — wire the adapter + smoke test only this phase.

---

### `apps/api/src/auth/*` (NEW — bearer guard + role decorator + CORS)

**Analog (partial — net-new auth, but Nest-guard shape exists):** `apps/api/src/portfolio/webhooks/plaid-webhook.guard.ts` is the closest existing `CanActivate` guard. The thing being *replaced* is the `requireUser(headers)` `x-user-id` shortcut in `portfolio.controller.ts` (lines 21-26) — every `@Headers()`+`requireUser` call site (8 of them in portfolio.controller.ts alone) migrates to reading `req.userId` from the guard.

**Pattern (RESEARCH Pitfall 6 + Security Domain):**
- A `CanActivate` bearer guard resolves `{userId, role}` from the `Authorization: Bearer <token>` header and attaches to the request.
- A `@Roles('cardholder'|'devops')` decorator + role-check. `cardholder` scoped to own userId; `devops` reads all portfolios + drives the sim (D-24).
- SSE + REST both enforce scope (RESEARCH Req 11 acceptance: a cardholder token cannot read another user's verdict).
- `main.ts` (MODIFY line 12): replace bare `app.enableCors()` with `enableCors({ origin: [cardholderOrigin, monitorOrigin], credentials: true })` — two-origin allowlist.

No Cognito (deferred to AWS migration). Use `class-validator` DTOs (already in `apps/api`) on any new auth bodies.

---

### `apps/api/prisma/schema.prisma` + new migration (MODIFY — model + migration)

**Analog:** the `RiskAssessment` model (schema.prisma:127-141) + the `20260508221918_add_risk_assessments/migration.sql` (fully read — shows the exact CREATE TABLE / index / FK shape to mirror).

**Change:** add `ltv Decimal? @map("ltv") @db.Decimal(8,6)` (or a nullable Float — planner picks precision) to `RiskAssessment`. Generate the migration via `pnpm --filter @23-street/api exec prisma migrate dev --name add_ltv_to_risk_assessment` (pnpm, never npm). RESEARCH A2/Open-Q2: `risk_assessments` IS the DB-bus snapshot table — do NOT add a separate `risk_calcs`. Add `risk_engine_state` ONLY if the multi-day sim must survive process restarts (Express engine explicitly does not support cross-restart resume — likely not needed; planner reconciles).

---

### `apps/api/src/dev/dev.controller.ts` (MODIFY/EXTEND — controller, CRUD)

**Analog:** itself (fully read). `seed-user` + `seed-portfolio` are the existing NODE_ENV-gated seed hooks. The 4-state roster (D-15: eligible-connected at varying debt / unconnected / ineligible / multi-account) extends these.

**Pattern + reuse (RESEARCH Pitfall 4 + Req 15):** the ineligible composition must use holdings the Phase 5.1 filter actually rejects — **reuse the existing reject fixtures** `apps/api/src/eligibility/sandbox-short-stock-spike.spec.ts` + `tools/q5-short-stock-spike.mjs` rather than inventing a reject type (D-17: the filter is source of truth). Multi-account = ≥2 `plaidItem` rows for one userId (the adapter already aggregates by userId). For real Plaid Sandbox curated holdings (D-16), validate the custom-Sandbox JSON against `strategy-classifier.ts` reject conditions before locking.

---

### `standard-card/src/components/PlaidConnect.tsx` (REPLACE `PlaidModal.tsx`) + `LinkedAccountsContext.tsx` (MODIFY)

**Analog:** the mock `PlaidModal.tsx` (fully read — 717 lines; the branded intro + institution tiles can be kept or dropped per D-02 since Plaid Link owns institution-select). Real pattern is RESEARCH **Pattern 3** (`usePlaidLink`, cited).

**Pattern:**
```typescript
import { usePlaidLink } from 'react-plaid-link';   // NEW dep — pnpm add to standard-card
const { open, ready } = usePlaidLink({
  token: linkToken,                                  // from POST /portfolio/link-token
  onSuccess: async (publicToken) => {
    await fetch('/portfolio/exchange-token', {       // server exchanges + ingests + reassesses
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ publicToken }),
    });
    onLinked();                                      // D-03: auto-navigate to Card; verdict arrives via SSE
  },
  onExit: (err) => { if (err) showRetry(err); else returnToPreConnect(); },  // Req 13: null=cancel, error=failure
});
```
- The backend endpoints (`POST /portfolio/link-token`, `POST /portfolio/exchange-token`) already exist (`portfolio.controller.ts:39-53`) and are production-shape. The frontend is the ONLY Plaid gap (RESEARCH Don't Hand-Roll).
- `LinkedAccountsContext.tsx`: replace the local-state `linkAccount(id)` (currently just mutates a `linkedIds` array, lines 37-39) with the real link-token-fetch → `open()` → exchange flow. Preserve the context's public shape (`isLinked`/`linkedIds`) so existing consumers don't break (D-01 reuses this plumbing).
- D-05: unconnected users get the "Connect a brokerage to drop your APR from ~30% to ~12%" prompt.
- Confirm `standard-card` is a pnpm workspace member vs standalone before `pnpm add react-plaid-link` (RESEARCH A6).

---

### `standard-card/src/lib/usePortfolioData.ts` (MODIFY mock→live) + `useVerdict.ts` (NEW)

**Analog:** `usePortfolioData.ts` (fully read — the mock derivation hook). This is the D-07/D-09 supersession: the mock `mockData.ts`/`portfolioHistory.ts`-derived `creditLimit`/`averageLTV`/`utilization` (lines 227-243) are replaced by live engine API values.

**Pattern:** a `useVerdict` hook subscribes to the SSE stream (`EventSource` against `/risk/stream` with the bearer) and, on a `risk_updated` event for the user, invalidates a `@tanstack/react-query` query that REST-reads `GET /risk/:userId` (push-then-read; RESEARCH Req 7). `@tanstack/react-query` 5.83 is already in `standard-card`. **Route live values into every existing display site** that currently shows credit limit / available / utilization / LTV (D-04 — replace mock with live wherever they appear; the Card screen per Phase 7 D-19/D-20 is primary). `DemoContext` keeps account *identity* only (D-07). Eligibility hard-reject → render ONE generic "access denied" (D-14/Req 12 — never leak reason codes to the cardholder).

---

### dev/ops monitor — repoint `4. Code/risk-engine/frontend/` (REUSE-ALL) + overview + role gate

**Analog:** `4. Code/risk-engine/frontend/src/lib/api/sim.js` (fully read — the `/api/sim/*` REST client with `withRecovery` 410-recovery). This is a **preserve-don't-rebuild** target (D-10 / Req 8 — zero deletions/regressions).

**Critical (RESEARCH A8/Open-Q3):** the monitor's API client (`lib/api/sim.js` + `lib/api/{risk,analytics,portfolio}.js` + `lib/api/client.js`) targets the Express `/api/sim/*` endpoint shapes. The NestJS lift MUST preserve those paths/payloads verbatim so the monitor repoints with a **base-URL change only**. If the lift diverges, the frontend client needs rework — directly threatening the zero-regression constraint. Treat path/payload parity as a lift acceptance criterion.

**Additive (do not delete existing simulator elements):** cross-portfolio overview list (D-12: rows show VaR + concentration + verdict + connection status + last-updated) + in-dashboard portfolio switcher drilling into the reused sim dashboard. Full pipeline-health diagnostics + activity/error feed (D-13). Phase 5.1 reason codes surface here (D-14, hidden from cardholders). The whole monitor frontend is role-gated to `devops` (D-11).

## Shared Patterns

### Authentication / Authorization
**Source:** new `apps/api/src/auth/*`; analog `portfolio/webhooks/plaid-webhook.guard.ts` (`CanActivate` shape).
**Apply to:** every `apps/api` controller (replace `requireUser(headers)` x-user-id shortcut), the `@Sse()` stream (filter by userId/role), and the monitor frontend gate.
```typescript
// The shortcut being replaced — portfolio.controller.ts:21-26
function requireUser(headers): string { const v = headers['x-user-id']; ... }   // → req.userId from guard
```
Cardholder = own-userId scope; devops = all-portfolios + drive-sim (D-24).

### Error handling — graceful degradation (D-09 reliability is load-bearing)
**Source:** `market-data.service.ts:44-74` (`HttpException {code, message}` + status); `risk-engine.service.ts:254-271` (`fetchTickerData` returns null on failure → caller falls back to placeholder ladder).
**Apply to:** Massive adapter (Yahoo→Massive→cache fallback), the verdict path (last-known values on engine miss), and the SSE/bus (reconnect-with-backoff). There is NO scripted fallback in the demo — every failure mode degrades gracefully, never crashes the verdict.

### Listener-attachment order (Beta-6 fidelity)
**Source:** `4. Code/risk-engine/backend/src/risk/listeners.js` + `routes/sim.js:204-222`; regression anchor `risk/listeners.test.js`.
**Apply to:** every lifted listener module + the single Nest attach site. Load-bearing; reorder = stale-cache numerical divergence (RESEARCH Pitfall 2). Port the attach-order test.

### Persist-then-publish (DB-as-bus)
**Source:** `risk-engine.service.ts:134-149` (`prisma.riskAssessment.create()`) — the write point.
**Apply to:** every assessment write — `publish(userId)` fires AFTER the row commits (mirror the `portfolio.controller.ts:87-91` post-commit fan-out pattern where the event publish runs after the `$transaction` resolves).

### REST/SSE contract preservation
**Source:** `4. Code/risk-engine/frontend/src/lib/api/sim.js` (the `/api/sim/*` contract).
**Apply to:** the entire engine lift — preserve paths + payloads so the monitor repoints by base-URL only (zero-regression constraint).

## No Analog Found

| File | Role | Data Flow | Reason |
|------|------|-----------|--------|
| `apps/api/src/auth/*` (bearer guard + roles) | middleware | request-response | No auth layer exists yet — `x-user-id` header shortcut is the current stand-in. Nest `CanActivate` *shape* exists (`plaid-webhook.guard.ts`) but role-scoped bearer auth is net-new. Use RESEARCH Security Domain + Pitfall 6. |
| `apps/api/src/risk-engine/risk-bus.service.ts` (pg LISTEN/NOTIFY) | service | pub-sub | No Postgres LISTEN/NOTIFY consumer exists in `apps/api`. The Express `sessionstore/memory.js` uses an in-process EventEmitter (different substrate). Use RESEARCH Pattern 1 (synthesized + cited) — raw `pg.Client`, single channel + payload. |

## Metadata

**Analog search scope:** `apps/api/src/{risk-engine,portfolio,market-data,eligibility,dev,auth}`, `apps/api/prisma`, `apps/api/src/main.ts`, `4. Code/risk-engine/backend/src/{sim,risk,analytics,portfolio,sessionstore,routes}`, `4. Code/risk-engine/frontend/src/lib/api`, `4. Code/standard-app/standard-card/src/{components,lib}`.
**Files scanned:** ~110 (glob) + 15 read in full / targeted.
**Pattern extraction date:** 2026-05-28
