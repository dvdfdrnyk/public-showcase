---
phase: 08-mobile-app-live-integration
reviewed: 2026-05-29T08:35:13Z
depth: standard
files_reviewed: 39
files_reviewed_list:
  - apps/api/src/auth/auth.guard.ts
  - apps/api/src/auth/roles.decorator.ts
  - apps/api/src/auth/token-registry.ts
  - apps/api/src/auth/auth.module.ts
  - apps/api/src/main.ts
  - apps/api/src/app.module.ts
  - apps/api/src/risk-engine/risk-engine.service.ts
  - apps/api/src/risk-engine/risk-bus.service.ts
  - apps/api/src/risk-engine/risk-bus.module.ts
  - apps/api/src/risk-engine/risk-stream.controller.ts
  - apps/api/src/risk-engine/risk-read.controller.ts
  - apps/api/src/risk-engine/risk-engine.module.ts
  - apps/api/src/risk-engine/sim.controller.ts
  - apps/api/src/risk-engine/sim.sse.ts
  - apps/api/src/risk-engine/sim.module.ts
  - apps/api/src/risk-engine/sim/error-mapping.ts
  - apps/api/src/risk-engine/sim/driver-loop.service.ts
  - apps/api/src/risk-engine/sim/sim.service.ts
  - apps/api/src/risk-engine/sim/session-store.provider.ts
  - apps/api/src/risk-engine/sim/attach-listeners.ts
  - apps/api/src/market-data/market-data.service.ts
  - apps/api/src/market-data/massive-market-data.service.ts
  - apps/api/src/market-data/market-data.module.ts
  - apps/api/src/market-data/market-data.controller.ts
  - apps/api/src/dev/dev.controller.ts
  - apps/api/src/dev/seed-roster.ts
  - apps/api/src/dev/dev.module.ts
  - apps/api/src/portfolio/portfolio.service.ts
  - apps/api/src/portfolio/portfolio.controller.ts
  - apps/api/src/portfolio/webhooks/plaid-webhook.controller.ts
  - 4. Code/standard-app/standard-card/src/components/PlaidConnect.tsx
  - 4. Code/standard-app/standard-card/src/components/VerdictRefresh.tsx
  - 4. Code/standard-app/standard-card/src/lib/useVerdict.ts
  - 4. Code/standard-app/standard-card/src/lib/LinkedAccountsContext.tsx
  - 4. Code/standard-app/standard-card/src/lib/apiConfig.ts
  - 4. Code/standard-app/standard-card/src/lib/usePortfolioData.ts
  - 4. Code/risk-engine/frontend/src/lib/api/client.js
  - 4. Code/risk-engine/frontend/src/components/RoleGate.jsx
  - 4. Code/risk-engine/frontend/src/components/PortfolioOverview.jsx
  - 4. Code/risk-engine/frontend/src/components/PipelineHealth.jsx
  - 4. Code/risk-engine/frontend/src/components/MonitorPanel.jsx
findings:
  critical: 3
  warning: 8
  info: 6
  total: 17
status: issues_found
---

# Phase 8: Code Review Report

**Reviewed:** 2026-05-29T08:35:13Z
**Depth:** standard
**Files Reviewed:** 39 (+ 1 supporting file `risk-portfolios.js` traced for cross-file confirmation)
**Status:** issues_found

## Summary

Phase 8 wires the built risk engine into an investor demo: a pre-seeded bearer-auth guard with own-scope/role enforcement, a DB-as-bus over a dedicated `pg.Client` LISTEN, scoped SSE controllers, a Massive→Yahoo→cache market-data fallback, a transactional Plaid exchange, and the cardholder/dev-ops frontends.

The transactional Plaid exchange, the token-redaction discipline, the persist-then-publish bus ordering, and the Yahoo→Massive→cache no-throw fallback are all sound and match their stated threat models. The auth guard correctly reads the Authorization header (not `?token=`) and the cardholder snapshot strips `reasonCodes` server-side.

However, there is a **load-bearing integration contradiction** in the dev/ops monitor's sim tick stream: it is server-gated with `@Roles('devops')` but the monitor opens it with the native browser `EventSource`, which cannot send an Authorization header — so the whole live sim stream gets rejected (CR-01). Two further criticals: the unconnected/empty `getSummary` path persists a phantom risk row and publishes a NOTIFY on every poll (CR-02 — actually a write-on-read defect), and the cardholder denial signal is structurally unreachable so denied users silently render as `unconnected` with a stale verdict (CR-03). Plus eight warnings (CORS misconfig that defeats `credentials:true`, a stale-LISTEN publish silently dropping verdict pushes, dev-seed reset PII surface, etc.).

## Critical Issues

### CR-01: dev/ops sim tick stream is `@Roles('devops')`-gated but opened with native `EventSource` (no auth header) — the live monitor stream is unreachable

**File:** `apps/api/src/risk-engine/sim.sse.ts:66` + `4. Code/risk-engine/frontend/src/lib/sim/sessionBootstrap.js:322`
**Issue:** `SimSseController` carries a class-level `@Roles('devops')`, so the global `BearerAuthGuard` requires a valid bearer token in the `Authorization` header before the handler runs. `BearerAuthGuard.extractBearer` reads ONLY `req.headers['authorization']` (auth.guard.ts:47, 69-77) — there is deliberately no `?token=` query fallback (confirmed against the `/risk/stream` design note in risk-portfolios.js:21-27). But the monitor opens the sim stream via the **native browser `EventSource`**:

```js
const es = new EventSource(`/api/sim/${encodeURIComponent(id)}/stream`);
```

`EventSource` cannot set request headers, so no bearer is sent → the guard 401s (or 403s) every connection. The monitor's entire live tick/var/conc/orders stream never connects. The `sim.sse.ts:26-31` header comment hand-waves this ("the monitor passes the bearer via the query/cookie path its client already uses") but no query/cookie path exists in the guard, and the actual client uses raw `EventSource`. Note the contrast: the sibling `/risk/stream` reader (`openHeaderSse`, risk-portfolios.js:33-82) was correctly built on `fetch` + `ReadableStream` precisely to carry the header — the sim stream was not.
**Fix:** Repoint the sim stream off native `EventSource` onto the same header-authenticated `fetch`/`ReadableStream` reader used for `/risk/stream` (the `@microsoft/fetch-event-source` pattern the cardholder app uses in useVerdict.ts, or the inline `openHeaderSse` reader). E.g.:
```js
// sessionBootstrap.js — replace `new EventSource(url)` with a header-aware reader
import { fetchEventSource } from '@microsoft/fetch-event-source';
fetchEventSource(`${ORIGIN}/api/sim/${encodeURIComponent(id)}/stream`, {
  headers: { Authorization: `Bearer ${getBearerToken()}` },
  signal: controller.signal,
  onmessage(ev) { /* dispatch ev.event / ev.data */ },
});
```
If native `EventSource` must stay, the only header-free auth options are an `httpOnly` cookie checked by the guard (then CORS `credentials` must be correct — see WR-01) or accepting a documented `?token=` query exemption for this one stream (rejected by the locked threat model, so not recommended).

### CR-02: `GET /portfolio/summary` writes a `riskAssessment` row and fires a NOTIFY on every read for unconnected/empty users — write-on-read + verdict-push storm

**File:** `apps/api/src/portfolio/portfolio.controller.ts:163-166` → `apps/api/src/risk-engine/risk-engine.service.ts:151-187`
**Issue:** `summary()` is a `GET` (read) endpoint, but on the `eligibilityOutcome === null` fall-through (the truly-unconnected user, and the first-ever-pending user — both documented as expected at portfolio.controller.ts:133-162) it calls `this.riskEngine.assess(userId, summary)`. `assess()` unconditionally `prisma.riskAssessment.create(...)` (risk-engine.service.ts:151) **and** `await this.riskBus.publish(userId)` (line 187) on every invocation. So every poll of a read endpoint by an unconnected cardholder inserts a new DB row and emits a `risk_updated` NOTIFY. With the cardholder app polling/SSE-invalidating (`useVerdict` re-reads on each event), this is a self-amplifying loop: read → write → NOTIFY → SSE event → client invalidates → re-read → write → NOTIFY… It both leaks unbounded rows and floods the bus. (The connected `eligible` path also writes-on-read, but that path is at least gated by eligibility; the unconnected fall-through has no gate at all and is the demo's most-hit state per the roster.)
**Fix:** A read endpoint must not persist or publish. Either (a) have `summary()` call a read-only assessment that returns the synthetic unconnected verdict without `create()`/`publish()` for the `null`/unconnected branch, or (b) split `assess()` into `computeAssessment()` (pure) + an explicit `persistAndPublish()` invoked only from the genuine re-assess triggers (connect / webhook / manual refresh). The unconnected $1,500 default is a constant — it never needs a persisted row per read.

### CR-03: cardholder `isDenied` signal is unreachable — hard-rejected users render as `unconnected` with a stale/zero verdict instead of a denial

**File:** `4. Code/standard-app/standard-card/src/lib/useVerdict.ts:130-132` + `apps/api/src/portfolio/portfolio.controller.ts:173-187`
**Issue:** `useVerdict` derives the generic denial flag as:
```js
const isDenied = Boolean(
  raw && raw.aprTier === "unconnected_30pct" && raw.creditLimitRecommendation === 0,
);
```
This reads from `GET /risk/:userId` (`findLatest`). But the only place a `creditLimitRecommendation: 0` + `unconnected_30pct` shape is produced is the **synthetic** hard-reject object built inline in `portfolio.controller.ts:173-185` — which is returned from `GET /portfolio/summary` and **never persisted**. `assess()` (the only writer of `riskAssessment` rows) clamps every connected limit to a floor of `CONNECTED_LIMIT_FLOOR = 1_000` (risk-engine.service.ts:300-307) and never writes a 0 limit, and the unconnected branch writes `UNCONNECTED_DEFAULT_LIMIT = 1_500` (line 132). So `findLatest` can never return `creditLimitRecommendation === 0`. A hard-rejected cardholder reading `/risk/:userId` therefore gets either no row (404 → `isDenied=false`) or a stale prior verdict — never the denial. The denial UI is dead code on the live read path.
**Fix:** Make the denial state reachable on the persisted read path. Either persist the hard-reject verdict (with an explicit `denied` marker, not a magic `0`+tier combination) so `findLatest` returns it, or have `useVerdict` read the denial from the same `/portfolio/summary` response that actually computes it. Relying on an in-band sentinel (`limit===0 && tier==='unconnected_30pct'`) that no writer ever produces is the core defect; introduce an explicit boolean/enum field on the snapshot instead.

## Warnings

### WR-01: CORS `credentials: true` paired with an array origin allowlist that can be empty — silently blocks the app, and credentials are unusable cross-origin without per-request reflection

**File:** `apps/api/src/main.ts:14-17`
**Issue:** `app.enableCors({ origin: (process.env.DEMO_CORS_ORIGINS ?? '').split(',').filter(Boolean), credentials: true })`. Two problems: (1) if `DEMO_CORS_ORIGINS` is unset/empty the origin array is `[]`, which Nest/`cors` treats as "no origin allowed" — every browser request from the app is silently CORS-blocked with no log, a confusing demo failure. (2) `credentials: true` requires the response `Access-Control-Allow-Origin` to echo the exact request origin (never `*`); an array works with the `cors` package, but combined with `credentials` it must reflect the matched origin — fine here, but if anyone later "fixes" the empty-array case by defaulting to `*` or `true`, credentials will break or, worse, allow all origins with credentials. Given the bearer is sent as a header (not a cookie) `credentials: true` appears unnecessary today.
**Fix:** Fail loud if the allowlist is empty in non-test (`logger.warn`/throw at bootstrap), and drop `credentials: true` unless an `httpOnly` cookie auth path is actually used (e.g. if CR-01 is solved via cookie). Validate the parsed origins are absolute URLs.

### WR-02: `RiskBusService.publish()` silently drops the verdict push when the LISTEN client is mid-reconnect — verdicts computed during a Railway idle-drop are never delivered

**File:** `apps/api/src/risk-engine/risk-bus.service.ts:75-81`
**Issue:** `publish()` early-returns with a `logger.warn` when `this.client` is null. `this.client` is set to null during `scheduleReconnect()` (line 124) and stays null for the entire backoff window (up to 10s, line 50). Any `assess()` that commits a verdict during that window calls `publish()`, hits the null guard, and the NOTIFY is dropped — the consumer never gets the push and the verdict is invisible until the next unrelated event or a manual refresh. The persist-then-publish ordering is correct, but the publish has no durability when the dedicated client is down. The DB row is committed, so the data is not lost, but the "live push ≤5s" contract (Req 7) silently fails during reconnect.
**Fix:** `pg_notify` does not require the listening client — it can run on ANY connection, including the Prisma pool. Route `publish()` through a short-lived query on the pooled connection (or a separate always-available client) so it does not depend on the LISTEN client's state. Alternatively, queue dropped userIds and flush on reconnect. At minimum, the publish path must not share fate with the LISTEN socket.

### WR-03: dev-only `assess()` invariant uses `process.env.NODE_ENV` at call time but the engine path can run in a request where env was never production-pinned — and the throw is on the verdict path

**File:** `apps/api/src/risk-engine/risk-engine.service.ts:87-95`
**Issue:** The D-10 invariant throws a raw `Error` when a non-eligible `eligibilityOutcome` reaches `assess()` in non-production. This is a guard, but it throws an unmapped `Error` from inside the verdict computation, which Nest renders as a 500. The defensive fallback in `portfolio.controller.ts:218-226` intentionally passes `eligibilityOutcome: eligibilityOutcome.outcome` (a non-eligible value) into `assess()` "so the dev-only invariant fires" — meaning in dev/test, the documented-as-unreachable defensive branch produces a hard 500 on a real cardholder request rather than degrading. If that branch is ever reachable (the comments themselves call it "should be unreachable"), a dev/staging demo crashes the summary endpoint.
**Fix:** Make the invariant a `logger.error` + metric in dev rather than a throw, OR ensure the defensive fallback path does NOT route through the throwing invariant (compute the synthetic fallback directly instead of calling `assess()` with a poisoned tag). A correctness guard should not convert a defensive branch into a 500.

### WR-04: `POST /dev/reset` and `/dev/seed-roster` are `@Public()` and only gated by `NODE_ENV !== 'production'` — destructive, unauthenticated, deletes real user data in staging

**File:** `apps/api/src/dev/dev.controller.ts:43, 155-176, 194-197`
**Issue:** The entire `DevController` is `@Public()` (exempt from the bearer guard) and `DevModule` is only excluded when `NODE_ENV === 'production'`. `POST /dev/reset` calls `deleteMany` on `portfolioHolding`, `plaidItem`, and `riskAssessment` for every roster user and clears the in-memory sim store — with NO authentication. Any unauthenticated party who can reach a staging/preview/Railway-PR deployment (where `NODE_ENV` is typically `development` or unset, not `production`) can wipe seeded data and engine state at will. The "NODE_ENV-gated" claim is the only control, and staging environments routinely run non-production NODE_ENV.
**Fix:** Gate dev endpoints on an explicit allowlist env (e.g. `DEV_ENDPOINTS_ENABLED === 'true'`) AND require the devops bearer (`@Roles('devops')`) rather than `@Public()`. `NODE_ENV !== 'production'` is too coarse — staging is not production but is internet-reachable. At minimum require a shared secret header for these destructive routes.

### WR-05: `PipelineHealth` reads `verdict.inputs.holdings.length` but the snapshot's `inputs` never contains a `holdings` field — "Holdings ingested" is always blank

**File:** `4. Code/risk-engine/frontend/src/components/PipelineHealth.jsx:47` vs `apps/api/src/risk-engine/risk-engine.service.ts:159-165, 213-219`
**Issue:** `PipelineHealth` computes `const holdingsCount = verdict?.inputs?.holdings?.length;`. But the persisted/returned `inputs` shape is `{ totalPortfolioValue, activeItemCount, lastPortfolioRefresh }` (written at risk-engine.service.ts:159-165, read back at 213-219). There is no `inputs.holdings` array anywhere. So `holdingsCount` is always `undefined`, and the "Holdings ingested" health cell always renders `'—'` (connected) or `'0'` — never the real count. The dev/ops diagnostic is silently wrong.
**Fix:** Either surface `activeItemCount` (which exists) as the proxy, or add a real holdings count to the snapshot `inputs` payload and read it. Reading a field that the contract never produces is a latent display bug.

### WR-06: `PortfolioOverview` / `PipelineHealth` infer "denied" from `verdict.reasonCodes.length > 0`, but EVERY engine verdict carries reason codes — eligible users render as "denied"

**File:** `4. Code/risk-engine/frontend/src/components/PortfolioOverview.jsx:34-41` + `PipelineHealth.jsx:49-53`
**Issue:** `verdictTier()` returns `'denied'` whenever `Array.isArray(v.reasonCodes) && v.reasonCodes.length > 0`, and `PipelineHealth` sets eligibility to `'hard reject'` on the same condition. But the engine ALWAYS pushes reason codes for a clean run — `assess()` pushes `'engine_v1_blended_ltv', 'plaid_connected', 'portfolio_present'` (risk-engine.service.ts:118) for an eligible connected user. So a perfectly eligible connected portfolio has a non-empty `reasonCodes` and renders as **"denied"** in the monitor. The reason-code presence is not a denial signal; the denial is encoded elsewhere (an `eligibility_hard_reject` code, or the synthetic 0-limit shape that never persists per CR-03).
**Fix:** Detect denial by the specific reason code (`reasonCodes.includes('eligibility_hard_reject')`) or by an explicit denial field on the snapshot — not by mere presence of any reason code.

### WR-07: SSE `Observable` per-subscriber listener attach in `sim.sse.ts` re-runs `getSession`/`getRingBuffer` but the live-listener attach has a race the catch only partially covers

**File:** `apps/api/src/risk-engine/sim.sse.ts:132-164`
**Issue:** Inside the `Observable` subscribe body, listeners are attached in a loop and `store.on(...)` may throw `SessionNotFoundError` if the session is evicted between `getSession` (line 85) and the `on()` calls. The catch (148-164) handles that by unsubscribing the listeners registered SO FAR and completing — good. But the unsubscribe loop only iterates `unsubscribes` accumulated before the throw; if `store.on` throws on, say, the 3rd of 8 listeners, the first 2 are torn down correctly. However, the teardown function returned at line 168 is only wired on the success path; if a non-`SessionNotFoundError` throws at line 152 (`subscriber.error(err); return;`) the already-registered listeners are NOT detached — a listener leak on the session's EventEmitter for any unexpected error type. Given each reconnect re-subscribes, repeated unexpected errors leak listeners and can hit the `MaxListenersExceededWarning` / unbounded growth.
**Fix:** In the catch block, always unsubscribe every accumulated listener before `subscriber.error(err)` on the non-`SessionNotFoundError` branch too (move the unsubscribe loop above the `instanceof` check, or wrap the whole attach in a try/finally that tears down on any throw).

### WR-08: `removeItem` deletes the access token and Plaid item before confirming ownership — cross-user token invalidation / item-not-found leakage

**File:** `apps/api/src/portfolio/portfolio.service.ts:293-306`
**Issue:** `removeItem(userId, itemId)` fetches and invalidates the access token (`secrets.getAccessToken(userId, itemId)` then `secrets.invalidate(userId, itemId)`) and calls Plaid `itemRemove` BEFORE the ownership check `if (!item || item.userId !== userId) throw new NotFoundException`. The secrets calls are keyed by `(userId, itemId)` so a cross-user call likely no-ops, but the ordering means side effects (Plaid `itemRemove`, secret invalidation) run against attacker-supplied `itemId` values before ownership is verified. The controller passes `req.userId` so the `userId` is trusted, but `itemId` is attacker-controlled and the ownership/existence check happens last. If the secrets vault is keyed only by `itemId` (not verified here), this is a cross-tenant invalidation primitive.
**Fix:** Resolve the item and assert `item.userId === userId` FIRST; only then invalidate secrets and call Plaid `itemRemove`. Never run external side effects against an unverified `itemId`.

## Info

### IN-01: `setParams` uses `any[]` / `Record<string, any>` body and blindly `Object.assign`s client params onto session state

**File:** `apps/api/src/risk-engine/sim.controller.ts:92-114`
**Issue:** The `/params` body is typed `{ positions?: any[]; params?: Record<string, any> }` and `Object.assign(draft.params, params)` merges arbitrary client keys into engine params with no validation. Devops-gated, so blast radius is limited to a trusted operator, but a malformed `speed` (NaN/negative) flows into `rescheduleDriver` → `speedToMs` → `DriverLoopService.reschedule` which throws `RangeError` (driver-loop.service.ts:94-96), surfacing as a 500.
**Fix:** Validate `params` against the known param schema (at least `speed` finiteness) before merge; reject unknown keys.

### IN-02: `apiConfig.ts` derives `getUserId()` from a separate `VITE_DEMO_USER_ID` env var, decoupled from the bearer token

**File:** `4. Code/standard-app/standard-card/src/lib/apiConfig.ts:46-56`
**Issue:** `setBearerToken` and `setUserId` are independent setters; the comment claims userId is "decoded from the demo token map" but it is actually a separate env var that must be kept in sync manually. A demo "sign-in-as" that swaps the token without also swapping the userId leaves `useVerdict` reading `GET /risk/<wrong-userId>` — which `assertOwnScope` will 403, or (if both happen to be the same principal) read the wrong user. Demo-only, but a footgun.
**Fix:** Resolve userId server-side (`GET /me` returning the bearer's principal) instead of a parallel client env var, or bundle `{token, userId}` as one atomic `setIdentity()`.

### IN-03: `MassiveMarketDataService` is constructed outside DI in tests via `process.env.MASSIVE_API_KEY` default, bypassing ConfigService

**File:** `apps/api/src/market-data/massive-market-data.service.ts:63-68`
**Issue:** The constructor falls back to `process.env.MASSIVE_API_KEY` when no `apiKey` option is passed. The DI factory (market-data.module.ts:30-33) passes the ConfigService value, but the dual-source (env vs config) is an inconsistency that can mask a misconfigured key in one path. Key is correctly never logged (verified).
**Fix:** Prefer a single source (ConfigService) and pass it explicitly everywhere; keep the env fallback only for the standalone-test constructor and document it.

### IN-04: `MonitorPanel` stream `useEffect` re-subscribes whenever `pushActivity` identity changes; `pushActivity` is `useCallback`-stable but the dependency coupling is fragile

**File:** `4. Code/risk-engine/frontend/src/components/MonitorPanel.jsx:43-61`
**Issue:** The shared stream effect depends on `[pushActivity]`. `pushActivity` is memoized with `[]` deps so it is stable, but `setRefreshTick`/`setStreamStatus` are referenced inside without being deps (fine for setters). If `pushActivity` ever gains a dependency, the stream would tear down and reconnect on every change — reopening the `/risk/stream` connection. Works today; brittle.
**Fix:** Use a ref for the activity-push callback or an empty dependency array with setters referenced directly (all stable), to make the single-connection intent explicit.

### IN-05: `usePortfolioData` computes `collateralCoverage`/`utilization` with `creditLimit` denominators that can be the live engine value of 0

**File:** `4. Code/standard-app/standard-card/src/lib/usePortfolioData.ts:251-252, 279`
**Issue:** `availableCredit = creditLimit - balance` and `collateralCoverage: totalValue / creditLimit` use `creditLimit = liveCreditLimit ?? mockCreditLimit`. `utilization` guards `creditLimit === 0`, but `collateralCoverage` at line 279 divides by `creditLimit` guarded only on `totalValue === 0`, so a live `creditLimit` of 0 (denied) yields `Infinity` for `collateralCoverage`. Cosmetic (denied users should show the generic denial), but `Infinity` can leak into a chart/label.
**Fix:** Guard the `creditLimit === 0` case for `collateralCoverage` too (return 0 or null).

### IN-06: `seed-roster.ts` hardcodes a future option `expiration_date: '2026-12-19'` — fixture rots after that date

**File:** `apps/api/src/dev/seed-roster.ts:217`
**Issue:** The ineligible roster's naked-short-call leg hardcodes `expiration_date: '2026-12-19'`. Once that date passes, the option is expired and the strategy-classifier's behavior on an expired contract may differ from the intended `naked_short_call` hard-reject, silently breaking the demo's "ineligible" state. Today's date is 2026-05-29, so it works now, but it is a dated fixture.
**Fix:** Compute the expiration relative to `now` (e.g. `now + 6 months`, rounded to a third Friday) so the fixture stays valid over time.

---

_Reviewed: 2026-05-29T08:35:13Z_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: standard_
