---
phase: 08-mobile-app-live-integration
plan: 03
subsystem: auth
tags: [bearer-token, nestjs, guard, cors, rbac, roles, reflector]

requires:
  - phase: 08-01
    provides: "RED bearer-guard spec (apps/api/src/auth/__tests__/bearer-guard.spec.ts), guarded-require RED scaffold pattern"
provides:
  - "BearerAuthGuard (CanActivate) resolving { userId, role } onto req from a DEMO_BEARER_TOKENS env registry"
  - "@Roles('cardholder'|'devops') decorator + role enforcement (403)"
  - "@Public() decorator to exempt routes from the global guard"
  - "assertOwnScope(req, targetUserId) own-scope helper for :userId routes (cardholder can't read another user)"
  - "Global APP_GUARD registration — every route authed by default"
  - "Two-origin CORS allowlist via DEMO_CORS_ORIGINS (no allow-all)"
  - "All x-user-id header shortcuts migrated to req.userId"
affects: [08-04, 08-06, 08-07]

tech-stack:
  added: []
  patterns:
    - "Global APP_GUARD (BearerAuthGuard) with @Public() opt-out for probes/webhook/dev/internal routes"
    - "Reflector-driven @Roles role enforcement at the guard"
    - "Controller-side assertOwnScope for :userId-parameterised own-scope (guard sets req.userId/userRole)"
    - "Demo bearer-token registry sourced from env JSON (D-08/D-24, no Cognito)"

key-files:
  created:
    - apps/api/src/auth/token-registry.ts
    - apps/api/src/auth/auth.guard.ts
    - apps/api/src/auth/roles.decorator.ts
    - apps/api/src/auth/auth.module.ts
  modified:
    - apps/api/src/auth/__tests__/bearer-guard.spec.ts
    - apps/api/src/app.module.ts
    - apps/api/src/main.ts
    - apps/api/src/portfolio/portfolio.controller.ts
    - apps/api/src/portfolio/portfolio.controller.spec.ts
    - apps/api/src/health/health.controller.ts
    - apps/api/src/portfolio/webhooks/plaid-webhook.controller.ts
    - apps/api/src/dev/dev.controller.ts
    - apps/api/src/market-data/market-data.controller.ts
    - apps/api/src/portfolio/README.md
    - .env.example

key-decisions:
  - "Guard file named auth.guard.ts (plan-authoritative); the 08-01 RED spec's `../bearer-auth.guard` import was corrected to `../auth.guard`."
  - "RED stub spec rewritten as a real supertest integration test (bootstrapped Nest app + APP_GUARD + test risk/sim controllers) per the spec's own 08-03 replacement note."
  - "Four route classes marked @Public() to keep existing signal paths intact under the global guard: /health probes, Plaid-signature webhook, NODE_ENV-gated /dev seeding, 23-street-internal /market data."
  - "assertOwnScope is exercised on the test :userId route; portfolio.controller has no :userId param routes (all own-user via req.userId), so the helper's production :userId use lands with the risk REST route in 08-04."

patterns-established:
  - "Global APP_GUARD + @Public() opt-out is the auth baseline for all future routes."
  - "User identity always comes from req.userId (set by the guard) — never a client-supplied header."

requirements-completed: [SPEC-Req11]

duration: 6min
completed: 2026-05-29
---

# Phase 8 Plan 03: Bearer Guard + Scoped Roles + CORS Allowlist Summary

**Demo bearer-token auth (env-sourced token registry → BearerAuthGuard resolving {userId, role}), two scoped roles (cardholder own-scope / devops all-scope) enforced via @Roles + assertOwnScope, the x-user-id header shortcut removed everywhere, and CORS locked to a two-origin DEMO_CORS_ORIGINS allowlist — no Cognito (deferred to AWS migration, D-24).**

## Performance

- **Duration:** ~6 min
- **Started:** 2026-05-29T05:52:18Z
- **Completed:** 2026-05-29T05:57:59Z
- **Tasks:** 2
- **Files modified:** 15 (4 created, 11 modified)

## Accomplishments
- `TokenRegistry` parses `DEMO_BEARER_TOKENS` env JSON into a `{userId, role}` map, validates shape, and never logs token values (T-08-09).
- `BearerAuthGuard` (CanActivate, mirrors `PlaidWebhookGuard`): parses `Authorization: Bearer`, 401 on missing/invalid (T-08-05), attaches `req.userId`/`req.userRole`, enforces `@Roles(...)` with 403 (T-08-07), skips `@Public()` routes.
- `@Roles` + `@Public` decorators and `assertOwnScope` helper (T-08-06) shipped in `roles.decorator.ts`.
- Guard registered globally via `APP_GUARD`; every route is authed by default.
- All 8 `requireUser(headers)` / `x-user-id` call sites in `portfolio.controller.ts` migrated to `req.userId`; the helper deleted.
- CORS allow-all replaced with the two-origin `DEMO_CORS_ORIGINS` allowlist (T-08-08).
- bearer-guard spec rewritten RED→GREEN as a supertest integration test (8/8 passing).

## Task Commits

1. **Task 1: Bearer guard + roles decorator + token registry + module** (tdd) — `a94ce85` (feat)
2. **Task 2: Wire guard globally, migrate requireUser call sites, CORS allowlist** — `f051eda` (feat)

_TDD note: the RED spec already existed from 08-01; Task 1 implemented GREEN and rewrote the stub spec into a real integration test in the same commit (single feat commit rather than separate test/feat — the RED artifact predates this plan)._

## Files Created/Modified
- `apps/api/src/auth/token-registry.ts` — env-sourced demo bearer-token → {userId, role} registry; never logs tokens
- `apps/api/src/auth/auth.guard.ts` — `BearerAuthGuard` CanActivate: 401 / @Roles 403 / @Public skip / attaches req identity
- `apps/api/src/auth/roles.decorator.ts` — `Roles`, `Public`, `assertOwnScope`, `AuthedRequest` type
- `apps/api/src/auth/auth.module.ts` — provides + exports the guard and registry
- `apps/api/src/auth/__tests__/bearer-guard.spec.ts` — supertest integration test (401/403/200 across cardholder/devops; import corrected to `../auth.guard`)
- `apps/api/src/app.module.ts` — imports AuthModule, registers BearerAuthGuard as APP_GUARD
- `apps/api/src/main.ts` — `enableCors()` allow-all → two-origin `DEMO_CORS_ORIGINS` allowlist
- `apps/api/src/portfolio/portfolio.controller.ts` — deleted `requireUser` + all `x-user-id` sites → `@Req() req.userId`
- `apps/api/src/portfolio/portfolio.controller.spec.ts` — 6 call sites migrated to `{ userId } as any` req shape
- `apps/api/src/health/health.controller.ts` — `@Public()` (EKS probes)
- `apps/api/src/portfolio/webhooks/plaid-webhook.controller.ts` — `@Public()` (Plaid-signature authed)
- `apps/api/src/dev/dev.controller.ts` — class-level `@Public()` (NODE_ENV-gated seeding)
- `apps/api/src/market-data/market-data.controller.ts` — class-level `@Public()` (23-street-internal market data)
- `apps/api/src/portfolio/README.md` — auth docs updated (x-user-id → bearer)
- `.env.example` — documented `DEMO_BEARER_TOKENS` + `DEMO_CORS_ORIGINS`

## Decisions Made
- **Guard filename reconciliation:** plan `files_modified` + `must_haves.artifacts` name the file `auth.guard.ts`; the 08-01 RED spec imported `../bearer-auth.guard`. Followed the plan (authoritative) and corrected the spec import to `../auth.guard`. Documented as drift.
- **Spec rewrite:** the RED `stubGuardedRiskRead` helper (hardcoded 500) was replaced by a bootstrapped Nest app + supertest, exactly as the spec's own comment said 08-03 should do. The test now exercises the real guard end-to-end.
- **@Public() exemption set:** without it the global guard would 401 the EKS health probe, break the ES256-signature-verified Plaid webhook, block NODE_ENV-gated dev seeding (CLI/fixtures), and the 23-street-internal market-data fetch surface. All four marked `@Public()`.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Migrated portfolio.controller.spec.ts call sites broken by the signature change**
- **Found during:** Task 2
- **Issue:** `portfolio.controller.spec.ts` called `controller.summary({ 'x-user-id': 'u1' })` 6×; after the migration `summary` takes `@Req() req: AuthedRequest` reading `req.userId`, so the build (`tsc`) failed with TS2353.
- **Fix:** Replaced the 6 call args with `{ userId: 'u1', userRole: 'cardholder' } as any`.
- **Files modified:** apps/api/src/portfolio/portfolio.controller.spec.ts
- **Verification:** `pnpm --filter api build` clean; portfolio.controller.spec 6/6 GREEN.
- **Committed in:** `f051eda`

**2. [Rule 3 - Blocking] @Public() exemptions for non-bearer routes**
- **Found during:** Task 2
- **Issue:** Registering BearerAuthGuard as a global APP_GUARD would 401 routes that legitimately carry no bearer token: `/health` (EKS probes), `/webhooks/plaid` (Plaid-signature authed, not a bearer client), `/dev/*` (CLI seeding), `/market/*` (internal fetch). Breaking the verified webhook signal path is a correctness regression.
- **Fix:** Added a `@Public()` decorator (in roles.decorator.ts) honoured by the guard via Reflector; applied to the four route classes/handlers.
- **Files modified:** roles.decorator.ts, auth.guard.ts, health.controller.ts, plaid-webhook.controller.ts, dev.controller.ts, market-data.controller.ts
- **Verification:** Build clean; bearer-guard spec covers the guard path; webhook controller retains its own `PlaidWebhookGuard`.
- **Committed in:** `a94ce85` (decorator) + `f051eda` (application)

**3. [Rule 2 - Missing Critical] Documentation + env wiring for the new auth surface**
- **Found during:** Task 2
- **Issue:** `portfolio/README.md` still documented the removed `x-user-id` header; the new `DEMO_BEARER_TOKENS` / `DEMO_CORS_ORIGINS` env vars were undiscoverable (absent from `.env.example`).
- **Fix:** Updated README auth note; appended both env vars with usage + threat notes to `.env.example`.
- **Files modified:** apps/api/src/portfolio/README.md, .env.example
- **Verification:** grep confirms `x-user-id` only remains as a "removed" reference; env example documents both vars.
- **Committed in:** `f051eda`

---

**Total deviations:** 3 auto-fixed (1 bug, 1 blocking, 1 missing critical)
**Impact on plan:** All necessary for correctness/security under a global guard. No scope creep — every change is a direct consequence of removing `x-user-id` and adding `APP_GUARD`.

## Verify-String / Spec Drift (per plan caveats)
- Plan verify strings used `--filter @23-street/api`; the package `name` is `api`, so all commands ran with `--filter api` (per STATE 08-01 decision + project constraints).
- The 08-01 RED spec imported the guard from `../bearer-auth.guard`; the plan's authoritative artifact is `auth.guard.ts`. Reconciled by creating `auth.guard.ts` and correcting the spec import.
- `assertOwnScope` on `:userId` routes: `portfolio.controller.ts` has no `:userId`-parameterised routes (all routes are own-user via `req.userId`), so the helper is verified on the test `:userId` route here; its production `:userId` use lands with the risk REST route in **08-04**.

## Issues Encountered
- `plaid-cancel.spec.ts` fails (2 assertions) — this is an **intentional Wave-0 RED scaffold for 08-07 (Req 13)** that returns hardcoded non-zero row counts by design. It is unrelated to this plan's auth work (out of scope per the executor Scope Boundary). Left untouched; will go GREEN in 08-07.

## Known Stubs
- None introduced by this plan. (`DEMO_BEARER_TOKENS` is config, not a code stub; demo-grade opaque tokens are the D-24 design, not a placeholder to be wired.)

## Next Phase Readiness
- 08-04 (engine lift / risk REST + SSE) can read `req.userId` / `req.userRole` set by this guard and call `assertOwnScope(req, :userId)` on the `GET /risk/:userId` route + the SSE scope filter.
- **User setup:** `DEMO_BEARER_TOKENS` and `DEMO_CORS_ORIGINS` must be set in the local `.env`/`.env.local` before the API will authenticate any request or accept any browser origin (defaults reject all). See `.env.example`.

## Self-Check: PASSED

All 4 created auth files + the SUMMARY exist on disk; both task commits (`a94ce85`, `f051eda`) are in git history.

---
*Phase: 08-mobile-app-live-integration*
*Completed: 2026-05-29*
