---
phase: 08-mobile-app-live-integration
plan: 06
subsystem: api
tags: [postgres, listen-notify, pg, rxjs, sse, nestjs, prisma, risk-engine, db-as-bus]

# Dependency graph
requires:
  - phase: 08-02
    provides: ltv-in-verdict (RiskAssessment.ltv + findLatest snapshot incl. ltv) + nullable ltv column
  - phase: 08-03
    provides: global BearerAuthGuard (req.userId/req.userRole), @Roles, assertOwnScope, DEMO_BEARER_TOKENS pattern
  - phase: 08-04
    provides: risk-engine.service.assess() write site (riskAssessment.create) + findLatest
provides:
  - "RiskBusService: NOTIFY risk_updated emit + dedicated non-pooled pg.Client LISTEN with reconnect-with-backoff"
  - "publish(userId) call wired after the verdict write (persist-then-publish)"
  - "@Sse('risk/stream') scoped consumer push (cardholder own-scope / devops all-scope)"
  - "GET /risk/:userId latest-snapshot REST read (incl. ltv), own-scope enforced"
  - "RiskBusModule registered into AppModule"
affects: [08-08, 08-11, mobile-app, dev-ops-monitor, plaid-fanout]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "DB-as-integration-bus: Postgres LISTEN/NOTIFY single channel + userId payload (08-RESEARCH Pattern 1, A1 deviation)"
    - "Dedicated non-pooled pg.Client for LISTEN (Pitfall 1) with reconnect-with-backoff"
    - "persist-then-publish: NOTIFY fires only after riskAssessment.create commits"
    - "push-then-read: lightweight {userId} SSE event → consumer REST-reads GET /risk/:userId"
    - "rxjs scope filter on the SSE stream (devops || e.userId === me) — per-principal authz"

key-files:
  created:
    - apps/api/src/risk-engine/risk-bus.service.ts
    - apps/api/src/risk-engine/risk-bus.module.ts
    - apps/api/src/risk-engine/risk-stream.controller.ts
    - apps/api/src/risk-engine/risk-read.controller.ts
    - apps/api/src/risk-engine/__tests__/risk-read.controller.spec.ts
  modified:
    - apps/api/src/risk-engine/risk-engine.service.ts
    - apps/api/src/risk-engine/risk-engine.module.ts
    - apps/api/src/app.module.ts
    - apps/api/src/risk-engine/__tests__/risk-bus.spec.ts

key-decisions:
  - "RiskBusService provided/exported from RiskEngineModule (not RiskBusModule) to avoid a circular import — RiskBusModule imports RiskEngineModule for findLatest"
  - "Single risk_updated channel + userId payload (08-RESEARCH A1 accepted deviation from SPEC's literal channel-per-user)"
  - "RiskStreamController registered before RiskReadController so the literal `stream` segment resolves ahead of the `:userId` param route"
  - "GET /risk/:userId returns 404 (NotFoundException) when no snapshot exists — added beyond plan (Rule 2)"
  - "risk-bus RED scaffold rewritten as a live integration test (real LISTEN/NOTIFY round-trip + Prisma-seeded ltv snapshots) instead of the placeholder stub"

patterns-established:
  - "DB-as-bus on Postgres LISTEN/NOTIFY with a dedicated pg.Client provider lifecycle (OnModuleInit/OnModuleDestroy)"
  - "Scoped @Sse stream via rxjs filter on req.userRole/req.userId"

requirements-completed: [SPEC-Req6, SPEC-Req7, SPEC-Req11]

# Metrics
duration: 5min
completed: 2026-05-29
---

# Phase 8 Plan 06: DB-as-bus (NOTIFY + pg LISTEN + scoped SSE + GET /risk/:userId) Summary

**Postgres LISTEN/NOTIFY integration bus: each verdict write fires `NOTIFY risk_updated` carrying the userId, a dedicated non-pooled `pg.Client` holds the LISTEN and fans onto an rxjs Subject, a scoped `@Sse('risk/stream')` pushes per-principal events, and `GET /risk/:userId` REST-reads the latest snapshot (incl. ltv) under own-scope.**

## Performance

- **Duration:** 5 min
- **Started:** 2026-05-29T06:36:56Z
- **Completed:** 2026-05-29T06:41:56Z
- **Tasks:** 2
- **Files modified:** 9 (5 created, 4 modified)

## Accomplishments
- `RiskBusService` — dedicated raw `pg.Client` (NOT the Prisma pool, Pitfall 1) holds `LISTEN risk_updated`, fans every notification onto `updates$`, `publish(userId)` emits via `pg_notify($1,$2)` (bound channel + payload — no injection), reconnect-with-backoff on error/end.
- `publish(userId)` wired into `RiskEngineService.assess()` AFTER `riskAssessment.create` commits (persist-then-publish).
- `@Sse('risk/stream')` scoped consumer push — cardholder sees only its own userId events, devops sees all (rxjs `filter`).
- `GET /risk/:userId` REST read returns `findLatest()` unmodified (ltv preserved), own-scope enforced via `assertOwnScope` (403 cross-user, devops all-scope), 404 when no snapshot.
- `RiskBusModule` wired into `AppModule`; `risk-bus.spec` turned RED→GREEN as a live LISTEN/NOTIFY round-trip.

## Task Commits

1. **Task 1: RiskBusService (NOTIFY + non-pooled pg.Client LISTEN) + publish on write** - `db0944c` (feat) — TDD GREEN
2. **Task 2: scoped @Sse stream + GET /risk/:userId read + module wiring** - `183579c` (feat)

_Note: the 08-01 RED scaffold (`risk-bus.spec.ts`) was rewritten into the GREEN live integration test as part of Task 1._

## Files Created/Modified
- `apps/api/src/risk-engine/risk-bus.service.ts` — NOTIFY emit + dedicated pg.Client LISTEN + reconnect (created)
- `apps/api/src/risk-engine/risk-bus.module.ts` — registers the two controllers; re-exports RiskEngineModule (created)
- `apps/api/src/risk-engine/risk-stream.controller.ts` — `@Sse('stream')` scoped push (created)
- `apps/api/src/risk-engine/risk-read.controller.ts` — `GET /risk/:userId` own-scope read incl. ltv (created)
- `apps/api/src/risk-engine/__tests__/risk-read.controller.spec.ts` — HTTP own-scope + ltv-presence (created)
- `apps/api/src/risk-engine/risk-engine.service.ts` — inject RiskBusService, publish() after create (modified)
- `apps/api/src/risk-engine/risk-engine.module.ts` — provide+export RiskBusService (modified)
- `apps/api/src/app.module.ts` — import RiskBusModule (modified)
- `apps/api/src/risk-engine/__tests__/risk-bus.spec.ts` — RED scaffold → GREEN live round-trip (modified)

## Decisions Made
- **RiskBusService lives in RiskEngineModule, not RiskBusModule.** The plan placed it in `risk-bus.module.ts`, but `RiskEngineService` must inject it AND `RiskBusModule` imports `RiskEngineModule` for `findLatest` — providing it in `RiskBusModule` would create a circular import. Provided + exported from `RiskEngineModule`; `RiskBusModule` re-exports via the import. Net behaviour identical to the plan's intent.
- **Single `risk_updated` channel + userId payload** (08-RESEARCH A1) — the planned/authoritative deviation from SPEC's literal `risk_updated:{userId}`; Postgres channel names can't be parameterised. Consumer filters by userId.
- **Controller registration order** — `RiskStreamController` before `RiskReadController` so `/risk/stream` resolves to the SSE handler, not `:userId = 'stream'`.
- **Live integration test over stub** — the 08-01 scaffold's `readLatestSnapshotStub` placeholder + bare LISTEN-without-trigger was rewritten to (a) actually `publish()` and observe the NOTIFY on an independent pg.Client, (b) seed deterministic connected/unconnected snapshots via Prisma for the ltv assertions, avoiding live market-data dependence.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Missing Critical] RiskBusService relocated to RiskEngineModule to break a circular import**
- **Found during:** Task 1
- **Issue:** Plan put RiskBusService in RiskBusModule, but RiskEngineService injects it and RiskBusModule imports RiskEngineModule (for findLatest) → circular module dependency.
- **Fix:** Provided + exported RiskBusService from RiskEngineModule; RiskBusModule re-exports it via the import and only registers the controllers.
- **Files modified:** apps/api/src/risk-engine/risk-engine.module.ts, apps/api/src/risk-engine/risk-bus.module.ts
- **Verification:** `pnpm --filter api build` clean; all specs GREEN.
- **Committed in:** db0944c / 183579c

**2. [Rule 2 - Missing Critical] GET /risk/:userId returns 404 when no snapshot exists**
- **Found during:** Task 2
- **Issue:** `findLatest()` returns null for a user with no assessment; the plan didn't specify the not-found contract, and returning a null body silently is a correctness gap for the app/monitor consumers.
- **Fix:** Throw `NotFoundException` (404) when `findLatest` is null.
- **Files modified:** apps/api/src/risk-engine/risk-read.controller.ts
- **Verification:** Controller spec covers the populated path; 404 is the standard Nest mapping.
- **Committed in:** 183579c

---

**Total deviations:** 2 auto-fixed (2 missing-critical/blocking).
**Impact on plan:** Both necessary for correctness (module graph would not compile / null-body contract gap). No scope creep — surface and behaviour match the plan's intent.

## Issues Encountered
- **risk_assessments FK → users.** The first spec run hit `risk_assessments_user_id_fkey` because the seeded snapshot rows had no parent `User`. Resolved by upserting the synthetic users before the assessment rows and cascade-deleting them in `afterAll`.

## Threat Flags
None — all new surface (SSE stream, REST read, NOTIFY path) maps to the plan's threat register (T-08-15/16/17/18) and is mitigated.

## User Setup Required
None new. The existing `DEMO_BEARER_TOKENS` + `DEMO_CORS_ORIGINS` (08-03) and `DATABASE_URL` (root `.env`) are the only env the bus/stream/read path needs. The risk-bus + risk-read specs require a live Postgres and an exported `DATABASE_URL`.

## Next Phase Readiness
- The push path is live end-to-end: verdict write → `NOTIFY risk_updated` → dedicated pg.Client LISTEN → `updates$` → scoped `@Sse('risk/stream')`; consumers REST-read `GET /risk/:userId` (incl. ltv).
- Ready for 08-08 (app consumes the stream + snapshot) and 08-11 (dev/ops monitor cross-portfolio read).
- DEFERRED (carry): live-sim feed granularity to the app (per-tick SSE vs snapshot+NOTIFY) stays deferred (D-10 / Railway doc #10) — this plan ships snapshot+NOTIFY only.

## Self-Check: PASSED

All created files verified on disk; both task commits (`db0944c`, `183579c`) present in git log.

---
*Phase: 08-mobile-app-live-integration*
*Completed: 2026-05-29*
