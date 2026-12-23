---
phase: 08-mobile-app-live-integration
plan: 05
subsystem: risk-engine
tags: [sim, rest, sse, control-surface, parity, zero-regression, devops-gate]
requires:
  - 08-04 (SimService surface — createSession/lifecycle/driver/step/snapshot + SessionStore)
  - 08-03 (global BearerAuthGuard + @Roles('devops') + @Public())
provides:
  - "NestJS sim REST control surface at /api/sim/* (14 routes, paths + payloads verbatim)"
  - "NestJS sim SSE tick stream at /api/sim/:id/stream (Pattern B reconnect preserved)"
  - "error-mapping helpers: SessionNotFound->410 SESSION_GONE + orderErrorToStatus + lifecycleReject"
affects:
  - 08-11 (dev/ops monitor repoint — consumes this surface by base-URL change only)
  - 08-06 (DB-as-bus — independent; risk-bus wiring lands separately)
tech-stack:
  added: []
  patterns:
    - "class-level @Roles('devops') gates the whole monitor surface; global guard 403s cardholders"
    - "@Sse returns Observable<MessageEvent>; named events + JSON data reproduce the Express SSE wire format verbatim"
    - "SessionNotFoundError mapped to 410 SESSION_GONE at the controller (frontend withRecovery contract)"
key-files:
  created:
    - apps/api/src/risk-engine/sim.controller.ts
    - apps/api/src/risk-engine/sim.sse.ts
    - apps/api/src/risk-engine/sim/error-mapping.ts
  modified:
    - apps/api/src/risk-engine/sim.module.ts
decisions:
  - "Both SimController + SimSseController share @Controller('api/sim'); no route collision (GET :id/stream vs REST routes). No global prefix in main.ts, so the base path yields /api/sim/* exactly."
  - "/start omits the Express fire-and-forget RFR refresh + tickerCache log-returns lookup (Rule 3) — neither service lifted to apps/api; both non-fatal (startSim getLogReturns defaults to equicorrelation, RFR keeps 0.05 default). Tracked for 08-07 market-data seam."
  - "Pattern B Last-Event-ID replay read via @Req() Express header (NestJS @Sse does not surface it as an arg) — preserves replay-from-index + stale resync verbatim."
metrics:
  duration: ~5min
  tasks: 2
  files: 4
  completed: 2026-05-29
---

# Phase 8 Plan 5: Sim REST + SSE Control Surface Port Summary

1:1 port of the Express `/api/sim/*` REST control surface and SSE tick stream (`routes/sim.js`) into NestJS, preserving all 14 route paths + payload shapes and the Pattern B SSE reconnect contract VERBATIM, devops-role-gated, so the dev/ops monitor (08-11) repoints by a base-URL change only (SPEC Req 8 zero-regression).

## What shipped

- **`error-mapping.ts`** — verbatim port of the two Express mappers: `orderErrorToStatus` (sim.js:107-124, semantic 400/404/409/422, extended with the route-layer codes `INVALID_ORDER_ID`→400, `ORDER_NOT_FOUND`/`RISKLOG_ENTRY_NOT_FOUND`→404 the Express routes returned inline); `sessionGone(err)`/`mapSessionError(fn)` reproducing the `wrap()` SessionNotFoundError→`410 { error: 'SESSION_GONE', message }` (sim.js:176-185) the frontend `withRecovery` keys off; `lifecycleReject(code, message)` for the `/start` 400 `{error, message}` verbatim body; `orderError(code)` building the semantic-status HttpException.
- **`sim.controller.ts`** — `@Controller('api/sim')`, class-level `@Roles('devops')`. 14 routes ported 1:1: `POST /session` (201 `{id}`; calls `SimService.createSession` which does the single explicit attach risk→portfolio→analytics), `GET /:id`, `POST /:id/params` (positions + params merge + `_nextPosId` hydration + driver reschedule on speed change), `POST /:id/{start,pause,resume,stop,reset,step}`, `POST /:id/orders`, `POST /:id/orders/:orderId/cancel` (404 pre-validate), `POST /:id/positions/:posId/trim`, `POST /:id/risklog/:entryId/address` (400/404 pre-validate), `POST /:id/credit/ack`. All return the full post-op snapshot (or `{id}` for session create).
- **`sim.sse.ts`** — `@Sse('api/sim/:id/stream')` returning `Observable<MessageEvent>`, `@Roles('devops')`. Forwards the SessionStore `tick`/`day_boundary`/`orders_update`/`risk_update` (ring-buffered, full entry) + `lifecycle`/`error`/`var_update`/`conc_update` (direct-emit, raw data wrapped with a synthetic id) as named SSE events with JSON `data`. Pattern B reconnect preserved verbatim: on-connect synthetic-lifecycle frame, Last-Event-ID replay-from-index (read via `@Req()` Express header), and a single `resync` frame when the id is older than the ring-buffer floor. SessionNotFound→410. Teardown unsubscribes the listeners on client disconnect.
- **`sim.module.ts`** — both controllers registered in the `controllers` array; `SimModule` is imported+re-exported by `RiskEngineModule` (in `AppModule`), so the full `/api/sim/*` surface is reachable.

## Path/payload parity cross-check (SPEC Req 8 acceptance criterion)

Cross-checked the controller routes against the monitor's REST client `4. Code/risk-engine/frontend/src/lib/api/sim.js` (the backend-endpoint-contract block, lines 32-40 + the D.2 user-action helpers) and the SSE consumer `frontend/src/hooks/useSimulation.js` (`addEventListener` on `tick`/`day_boundary`/`orders_update`/`risk_update`/`lifecycle`/`error`/`var_update`/`conc_update`/`resync`, each `JSON.parse(ev.data)`):

| Frontend client call | NestJS route | Match |
|---|---|---|
| `POST /sim/session` → `{id}` | `POST /api/sim/session` (201 `{id}`) | ✓ |
| `GET /sim/:id` | `GET /api/sim/:id` | ✓ |
| `POST /sim/:id/params` `{positions?,params?}` | `POST /api/sim/:id/params` | ✓ |
| `POST /sim/:id/start` `{seedInput?}` | `POST /api/sim/:id/start` | ✓ |
| `POST /sim/:id/{pause,resume,stop,reset,step}` | same | ✓ |
| `POST /sim/:id/orders` | `POST /api/sim/:id/orders` | ✓ |
| `POST /sim/:id/orders/:orderId/cancel` | same | ✓ |
| `POST /sim/:id/positions/:posId/trim` `{sharesToTrim}` | same | ✓ |
| `POST /sim/:id/risklog/:entryId/address` `{action}` | same | ✓ |
| `POST /sim/:id/credit/ack` | same | ✓ |
| `EventSource /sim/:id/stream` named events | `@Sse('api/sim/:id/stream')` named events | ✓ |
| `410 SESSION_GONE` (withRecovery) | `sessionGone()` 410 `{error:'SESSION_GONE',message}` | ✓ |

(The frontend client's base path is `/api/sim` via `apiPost('/sim/...')` over a `/api`-prefixed client; the NestJS `@Controller('api/sim')` yields the same absolute `/api/sim/*` since main.ts sets no global prefix.) The monitor repoints by base-URL only.

## Verification

- `pnpm --filter api build` — clean (exits 0), both tasks.
- `pnpm --filter api test -- "listener-order|risk-compute"` — 9/9 green (no engine-lift regression).
- Full suite: 132 passed; the only failures are the **Wave-0 RED scaffolds** `risk-bus.spec.ts` (08-06), `massive-adapter.spec.ts` (08-07), `plaid-cancel.spec.ts` (08-07) — each explicitly `// RED until 08-06/08-07` and out of this plan's scope.
- No `npm`/`npx`/`yarn`/`bun` — `pnpm --filter api` throughout (the package `name` is `api`, the plan's `@23-street/api` verify-string translated per the 08-01 STATE.md decision).

## Deviations from Plan

### Auto-fixed / auto-added

**1. [Rule 3 - Blocking] `/start` omits the Express RFR refresh + tickerCache log-returns lookup.**
- **Found during:** Task 1.
- **Issue:** The Express `/start` handler (sim.js:279, 305-316) looked up historical log-returns via `tickerCache.getCachedLogReturns` and fired a fire-and-forget `rfrFetcher.fetchRFR()` to nudge `params.rfr` off its default. Neither the `tickerCache` nor the `rfrFetcher` service was lifted into `apps/api` (08-04 lifted only the engine internals). The controller cannot call them.
- **Fix:** Omitted both. Both are NON-FATAL: `startSim`'s `getLogReturns` defaults to `() => null` (equicorrelation fallback via `params.rho`, lifecycle.ts:86) and the RFR refresh only nudges the 0.05 default. The sim runs and streams correctly without them. Documented inline in the controller header + flagged for the market-data seam (08-07) to restore full parity.
- **Files modified:** apps/api/src/risk-engine/sim.controller.ts
- **Commit:** `fc19a14`.

**2. [Rule 2 - Missing critical functionality] Extended `orderErrorToStatus` with the route-layer codes.**
- **Found during:** Task 1.
- **Issue:** The Express routes returned `404 ORDER_NOT_FOUND` (sim.js:429), `404 RISKLOG_ENTRY_NOT_FOUND` (sim.js:478), and `400 INVALID_ORDER_ID` (sim.js:421) INLINE — they were not in `orderErrorToStatus`. Porting only the switch would have collapsed them to the default 400, breaking status parity for the cancel/risklog pre-validation paths.
- **Fix:** Added those three codes to `orderErrorToStatus` so `orderError(code)` yields the verbatim status. `/start`'s lifecycle reject uses a dedicated `lifecycleReject(code, message)` (400 with the lifecycle's own message) instead of the order mapper.
- **Files modified:** apps/api/src/risk-engine/sim/error-mapping.ts
- **Commit:** `fc19a14`.

## Authentication Gates

None encountered. (The threat model devops-gating is a design constraint applied via `@Roles('devops')`, not a runtime auth gate.)

## Known Stubs

None. The full `/api/sim/*` REST + SSE surface is implemented and wired. The only intentionally-deferred behavior is the RFR/tickerCache enhancement on `/start` (Deviation 1) — non-fatal, documented, owned by 08-07.

## Threat Flags

None. The surface introduced (`/api/sim/*` REST + SSE) is exactly the surface the plan's `<threat_model>` covers (T-08-12 elevation, T-08-13 info-disclosure, T-08-14 DoS). All sim-drive routes + the SSE stream carry `@Roles('devops')` (class-level), satisfying the `mitigate` dispositions — the global guard 403s cardholder tokens before any handler runs.

## Self-Check: PASSED

- Created files present on disk: `sim.controller.ts`, `sim.sse.ts`, `sim/error-mapping.ts` — verified (Write succeeded + build compiled them).
- Modified `sim.module.ts` registers both controllers — verified (build green; RiskEngineModule→AppModule chain confirmed via grep).
- Commits `fc19a14` + `aaf3512` present in `git log`.
- Build green; listener-order|risk-compute 9/9; path/payload parity cross-checked against lib/api/sim.js + useSimulation.js.
