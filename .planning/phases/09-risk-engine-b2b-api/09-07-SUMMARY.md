---
phase: 09-risk-engine-b2b-api
plan: 07
subsystem: ratelimit + metering
tags: [rate-limiting, nestjs-throttler, hybrid-algorithm, d-11, shadow-meter, pricing-sot, costs-md, d-14]

# Dependency graph
requires:
  - phase: 09-03
    provides: "ApiKeyGuard-attached principal (req.apiKeyId + req.rateTier) the limiter keys on; AuthedRequest/Tier types"
provides:
  - "ApiKeyThrottlerGuard — extends @nestjs/throttler ThrottlerGuard; per-key (getTracker=apiKeyId, per-IP fallback) + tier-scoped named throttlers; D-11 FULL hybrid algo; 429 + Retry-After + {error,limit,remaining,reset} + masked logger.warn alert"
  - "throttlerConfig — named throttler array: per-min tiers (base/standard/full 6/30/60) + rolling daily quota (daily-* ttl 86_400_000, 60/300/600) + burst (3/2s) + per-ip (120/min); all env-overridable"
  - "RatelimitModule — ThrottlerModule.forRoot(config) + ApiKeyThrottlerGuard provider/export for Plan 08's ordered APP_GUARD registration"
  - "MeteringService — increment(MeterEvent) shadow meter accruing simulated cost across all D-14 dimensions into per-key + per-tier accumulators; query() returns counts + simulatedCostUsd + breakdown; NO billing"
  - "PRICING (pricing.config.ts) — flat `as const` central pricing SoT; every cost a one-line-editable constant"
  - "MeteringModule — providers/exports [MeteringService] for UnderwriteModule (Plan 06) + ReportsModule (Plan 05) + dashboard (Plan 13)"
  - "COSTS.md — file:line index of every pricing constant + D-14 dimension coverage"
affects: [09-05, 09-06, 09-08, 09-13]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Tier-scoped named-throttler gating: handleRequest skips (returns pass) the per-min/daily throttlers that do not match req.rateTier, so a base-tier key is never gated by the full 60/min tier; burst + per-ip always apply"
    - "Custom 429 contract via throwThrottlingException override: parse the fired throttler from the namespaced storage key, set Retry-After to that throttler's window reset, throw structured body + masked alert"
    - "Central pricing SoT as a flat `as const` map (FIELD_TIERS philosophy) + a companion COSTS.md file:line index for one-line edits"
    - "In-memory shadow meter accumulators (per-key + per-tier); flush-to-table is the flagged production upgrade"

key-files:
  created:
    - "4. Code/b2b-api/backend/src/ratelimit/throttler.config.ts"
    - "4. Code/b2b-api/backend/src/ratelimit/api-key-throttler.guard.ts"
    - "4. Code/b2b-api/backend/src/ratelimit/ratelimit.module.ts"
    - "4. Code/b2b-api/backend/src/ratelimit/api-key-throttler.guard.spec.ts"
    - "4. Code/b2b-api/backend/src/metering/pricing.config.ts"
    - "4. Code/b2b-api/backend/src/metering/metering.service.ts"
    - "4. Code/b2b-api/backend/src/metering/metering.module.ts"
    - "4. Code/b2b-api/backend/src/metering/metering.service.spec.ts"
    - "4. Code/b2b-api/backend/COSTS.md"
  modified:
    - "4. Code/b2b-api/backend/src/ratelimit/ratelimit.spec.ts (Wave-0 RED stub turned GREEN)"
    - "4. Code/b2b-api/backend/src/metering/metering.spec.ts (Wave-0 RED stub turned GREEN)"

key-decisions:
  - "Gated tier-scoping in handleRequest (not @Throttle route decorators): the guard runs as a global APP_GUARD with no per-route metadata, so it filters the named throttlers per-request by req.rateTier (per-min tier + daily-${rateTier}) + the always-on burst/per-ip. Non-applicable throttlers return pass so canActivate's every() is unaffected."
  - "Retry-After + structured body via throwThrottlingException override rather than an exception filter: keeps the 429 contract co-located with the guard and lets it read the fired throttler's window (daily yields hours, burst seconds) from the namespaced storage key."
  - "Shadow meter is in-memory per-key + per-tier accumulators; subscriptionMonthlyUsd is a per-account monthly figure surfaced by the dashboard (Plan 13), not a per-request accrual, so increment() accrues the other four dimensions."

requirements-completed: ["Req 6", "Req 11", "D-11", "D-12", "D-13", "D-14"]

# Metrics
duration: 25min
completed: 2026-06-03
---

# Phase 09 Plan 07: Hybrid Rate Limiting (D-11 full algo) + Shadow Cost Meter Summary

**The D-11 FULL hybrid rate limiter — per-key (apiKeyId) + per-IP tracking gating each request on the per-min tier (6/30/60), the rolling daily quota (ttl 86_400_000, 60/300/600), a small burst (3/2s), and a per-IP safety cap (120/min), returning 429 + Retry-After + `{error,limit,remaining,reset}` + a masked alert — plus the usage+cost SHADOW meter with a one-line-editable central pricing SoT and a COSTS.md file:line index, computing a simulated cost across all D-14 dimensions with NO real billing.**

## Performance

- **Duration:** ~25 min
- **Started:** 2026-06-03T15:20:02Z (Wed Jun 3, 11:20 AM EDT)
- **Completed:** 2026-06-03T15:44:55Z (Wed Jun 3, 11:44 AM EDT)
- **Tasks:** 2
- **Files modified:** 11 (9 created + 2 Wave-0 stubs turned GREEN)

## Accomplishments

- **Task 1 — D-11 full hybrid limiter:** `throttler.config.ts` exports the complete named throttler array — the three per-min tiers (`base`/`standard`/`full` 6/30/60, ttl 60s), the three rolling daily tiers (`daily-base`/`daily-standard`/`daily-full`, **ttl 86_400_000**, 60/300/600), the `burst` throttler (3 / 2s), and the `per-ip` cap (120/min), all env-overridable with those defaults. `ApiKeyThrottlerGuard extends ThrottlerGuard`: `getTracker` returns `req.apiKeyId ?? req.ips[0] ?? req.ip` (per-key, per-IP fallback), `generateKey` namespaces storage by throttler name, `handleRequest` gates each request on exactly the four throttlers that apply to its key (its per-min tier + its daily tier + burst + per-ip) and skips the other tiers, and `throwThrottlingException` emits **429 + Retry-After** (whole seconds to the fired throttler's reset — daily ~hours, burst ~seconds) + body `{error:'rate_limited', limit, remaining:0, reset}` (D-13) + a `logger.warn` alert naming the fired throttler + masked apiKeyId + tier. The Wave-0 `ratelimit.spec.ts` stub is GREEN.
- **Task 2 — shadow meter + pricing SoT + COSTS.md:** `pricing.config.ts` is a flat `as const` `PRICING` with every D-14 dimension as a one-line-editable constant (perRequest, perUnderwriteCompute, marketDataPerCall, subscriptionMonthly{base,standard,full}, overagePerRequest{...}, outputTierPremium{...}). `MeteringService.increment(MeterEvent)` accrues the simulated per-request cost across all applicable dimensions into per-key + per-tier accumulators; `query({apiKeyId?|tier?})` returns `{counts, simulatedCostUsd, breakdown}`; there is **no** payment SDK / charge / payment-intent call anywhere (Req 11). `COSTS.md` indexes each constant by `pricing.config.ts:<line>`. The Wave-0 `metering.spec.ts` stub is GREEN.

## Task Commits

1. **Task 1: D-11 full hybrid rate limiter** — `530154a` (feat)
2. **Task 2: Shadow cost meter + central pricing config + COSTS.md** — `e552c07` (feat)

_TDD: each task's named spec + the turned-GREEN Wave-0 stub were committed alongside the GREEN implementation._

## Files Created/Modified

- `src/ratelimit/throttler.config.ts` — named throttler array (per-min + daily 86_400_000 + burst + per-ip) + env-overridable limits + MINUTE_MS/DAY_MS/PER_MIN_LIMITS/DAILY_LIMITS/BURST/PER_IP exports; Redis flagged not built.
- `src/ratelimit/api-key-throttler.guard.ts` — ApiKeyThrottlerGuard: getTracker/generateKey/handleRequest/throwThrottlingException overrides.
- `src/ratelimit/ratelimit.module.ts` — ThrottlerModule.forRoot(config) + guard provider/export.
- `src/ratelimit/api-key-throttler.guard.spec.ts` — 9 tests (config not-reduced, getTracker, per-min 429 contract, fresh-pass, per-key isolation, daily quota, burst flood, per-IP cap).
- `src/ratelimit/ratelimit.spec.ts` — Wave-0 stub GREEN (D-11 full-algo anchor + 429 contract anchor).
- `src/metering/pricing.config.ts` — flat `as const` PRICING + PricingDimension type.
- `src/metering/metering.service.ts` — MeteringService.increment/query + in-memory per-key/per-tier accumulators.
- `src/metering/metering.module.ts` — providers/exports [MeteringService].
- `src/metering/metering.service.spec.ts` — 5 tests (known-sequence cost match, breakdown, non-underwrite path, no-billing surface, empty query).
- `src/metering/metering.spec.ts` — Wave-0 stub GREEN (all-dimensions sequence + no-billing/COSTS.md anchor).
- `COSTS.md` — file:line index of all 12 pricing constants + dimension coverage + no-billing note.

## Decisions Made

- **Tier-scoping lives in `handleRequest`, not in `@Throttle` route decorators.** The guard is a global APP_GUARD with no per-route throttler metadata, so it filters `this.throttlers` per-request by `req.rateTier`: the per-min tier named by the tier, `daily-${tier}`, and the always-on `burst` + `per-ip`. Non-applicable named throttlers return `true` (pass) so the base `canActivate`'s `continues.every(...)` is unaffected — a base-tier key is therefore never gated by the `full` 60/min counter.
- **Custom 429 via `throwThrottlingException` override.** Keeps the D-13 contract (Retry-After + structured body + alert) co-located with the guard. Retry-After is derived from the *fired* throttler's window (parsed from the namespaced storage key `${name}:${tracker}`), so a daily-quota breach yields a multi-hour value and a burst breach a couple seconds.
- **`subscriptionMonthlyUsd` is not a per-request accrual.** It is a per-account monthly figure; `increment()` accrues the other four per-request dimensions, and the dashboard cost view (Plan 13) surfaces the monthly subscription alongside the metered totals. COSTS.md documents this split.

## Deviations from Plan

None — plan executed exactly as written. (No Rule 1-4 deviations.)

One in-task spec correction (not a plan deviation): the initial per-min-tier and per-key-isolation tests issued 6 rapid requests expecting only the per-min cap to bind, but the **burst guard (3/2s) correctly fired first** on the tight loop — proving the burst layer works. The tests were adjusted to seed the per-min counter directly (mirroring the daily-quota test technique) so the per-min tier is exercised in isolation, while a dedicated burst test asserts the short-window flood path. No source change was needed; the burst behavior was correct.

## Issues Encountered

- **Pre-existing `app.module.spec.ts` failure (out of scope, unchanged).** As recorded in 09-03-SUMMARY and `deferred-items.md`, the app.module smoke spec throws when `DATABASE_URL` is unset (Prisma v7 constructor). It is owned by Plan 08 and was not touched here. All Plan-07 suites (4 suites / 18 tests) pass.

## User Setup Required

None — no external service configuration. The throttler storage is in-memory (single-instance demo; Redis is the flagged multi-instance upgrade) and the shadow meter is in-memory (flush-to-table is the flagged production upgrade). All rate numbers default to 6/30/60 (per-min), 60/300/600 (daily), 3/2s (burst), 120 (per-IP) and read from env (`RATE_LIMIT_*`).

## Next Phase Readiness

- **Plan 08 (app.module wiring) — APP_GUARD ORDERING IS MANDATORY:** register `ApiKeyThrottlerGuard` as an `APP_GUARD` **AFTER** `ApiKeyGuard`, so `req.apiKeyId` + `req.rateTier` are attached before the limiter's `getTracker`/`handleRequest` run. With no apiKeyId (public/unauth routes) the limiter degrades to per-IP only. Import `RatelimitModule` (exports the guard + ThrottlerModule).
- **Plan 06 (underwrite) + Plan 05 (report fetch) — STABLE METERING SURFACE:** call `MeteringService.increment(event)` **once per request**. Signature:
  ```ts
  increment(event: {
    apiKeyId: string; accountId: string; tier: Tier; endpoint: string;
    isUnderwrite?: boolean; marketDataCalls?: number; isOverage?: boolean;
  }): { simulatedCostUsd: number; breakdown: CostBreakdown }
  ```
  Underwrite path: `isUnderwrite: true` (+ `marketDataCalls` if applicable). Report-fetch path: omit `isUnderwrite`. Import `MeteringModule` into both modules.
- **Plan 13 (dashboard):** read `MeteringService.query({apiKeyId?|tier?})` for the per-key/per-tier cost breakdown; surface `PRICING.subscriptionMonthlyUsd[tier]` separately.

## D-11 Compliance Note

The D-11 LOCKED decision is delivered in FULL, NOT reduced to fixed-window-only:
- **per-min fixed-window tiers** — base/standard/full 6/30/60 (D-12)
- **rolling daily quota** — `daily-*` throttlers with **ttl 86_400_000** (60/300/600)
- **small burst** — `burst` throttler 3 / 2s
- **per-IP safety cap** — `per-ip` 120/min, underneath the per-key tiers

The grep gate (`86_400_000` + `burst` present in throttler.config.ts) passes; specs assert all four layers fire.

## Test Results

- `pnpm --filter @23-street/b2b-api-backend test api-key-throttler.guard` → 9 passed.
- `pnpm --filter @23-street/b2b-api-backend test metering.service` → 5 passed.
- `src/ratelimit` + `src/metering` together → **4 suites / 18 tests passed**.
- `tsc --noEmit` clean.
- Task 1 grep gate: `D-11 full-algorithm throttler guard OK`.
- Task 2 grep gate: `shadow meter OK - increment present, no billing`.

## Self-Check: PASSED

All 9 created files + the 2 turned-GREEN Wave-0 stubs + SUMMARY.md verified present on disk; both task commits (`530154a`, `e552c07`) verified in git log.
