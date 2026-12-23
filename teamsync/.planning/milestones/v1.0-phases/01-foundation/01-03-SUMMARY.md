---
phase: 01-foundation
plan: "03"
subsystem: auth
tags: [bearer-token, middleware, next.js, mongodb, mongoose, vitest, seed]

# Dependency graph
requires:
  - phase: 01-foundation-01-02
    provides: connectDB(), Account model with token field and unique index

provides:
  - withAuth HOF wrapping Next.js 15 App Router handlers
  - AuthedHandler type for typed route handlers
  - Protected GET /api/health smoke-test endpoint
  - src/scripts/seed.ts one-time account provisioning
  - code/.env.example documenting all required environment variables

affects: [02-projects-tags, 03-threads-replies, 04-activity-heartbeat, 05-notifications, 06-cron-jobs]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "withAuth HOF: all App Router route handlers wrapped with withAuth for auth"
    - "Bearer token auth: Authorization header parsed, token looked up in Account collection"
    - "lean() query: Account.findOne({ token }).lean<AccountDocument>() for plain JS object"
    - "Next.js 15 params: context.params typed as Promise<Record<string, string>>"

key-files:
  created:
    - src/lib/auth.ts
    - src/app/api/health/route.ts
    - src/scripts/seed.ts
    - code/.env.example
  modified:
    - src/lib/auth.test.ts

key-decisions:
  - "withAuth returns RouteHandler (no user param) wrapping AuthedHandler (with user param) — callers never deal with token extraction"
  - "Account.findOne().lean() used to return a plain JS object, avoiding Mongoose document overhead in handlers"

patterns-established:
  - "All App Router GET/POST/PATCH/DELETE handlers exported as withAuth(async (req, context, user) => ...) — never export raw handlers"
  - "Seed script uses findOneAndUpdate with upsert:true — safe to re-run without creating duplicates"

requirements-completed: [FOUND-05, FOUND-06]

# Metrics
duration: 2min
completed: 2026-03-14
---

# Phase 1 Plan 03: Auth API Routes Summary

**Bearer token withAuth HOF using Account.findOne().lean(), protected /api/health smoke-test, and seed script for team account provisioning**

## Performance

- **Duration:** 2 min
- **Started:** 2026-03-14T19:13:30Z
- **Completed:** 2026-03-14T19:15:16Z
- **Tasks:** 2
- **Files modified:** 5

## Accomplishments
- `withAuth` higher-order function that validates Bearer tokens against the Account collection and injects the AccountDocument into every handler
- Protected `GET /api/health` endpoint as a smoke-test target (returns 401 without token, user info with valid token)
- `src/scripts/seed.ts` upserts 3 initial team accounts and prints Bearer tokens to stdout; runnable via `npm run seed`
- `.env.example` documents all 4 required environment variables (MONGODB_URI, SEED_ACCOUNTS, ANTHROPIC_API_KEY, NEXT_PUBLIC_APP_URL)

## Task Commits

Each task was committed atomically:

1. **Task 1: RED - withAuth failing tests** - `0d21f8c` (test)
2. **Task 1: GREEN - withAuth implementation + health route** - `99d36cf` (feat)
3. **Task 2: Seed script and .env.example** - `2d72a1d` (feat)

_Note: TDD task has two commits (test RED → feat GREEN)_

## Files Created/Modified
- `src/lib/auth.ts` - withAuth HOF and AuthedHandler type export
- `src/app/api/health/route.ts` - Protected health-check GET endpoint
- `src/scripts/seed.ts` - One-time team account seeding script
- `.env.example` - All required environment variables with descriptions
- `src/lib/auth.test.ts` - 3 withAuth unit tests (previously stub todos)

## Decisions Made
- `withAuth` returns a `RouteHandler` wrapping an `AuthedHandler` — outer type omits `user`, inner type includes it. Callers never deal with token extraction.
- `Account.findOne({ token }).lean<AccountDocument>()` returns a plain JS object — avoids Mongoose document overhead and makes the user object simpler to pass through handlers.

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered

None.

## User Setup Required

None - no external service configuration required for this plan alone. To use the seed script, `.env.local` must be created from `.env.example` with a valid `MONGODB_URI`.

## Next Phase Readiness

- Auth foundation complete. Every future API route can import `withAuth` and `AuthedHandler` from `src/lib/auth.ts`.
- Phase 2 (Projects & Tags) can immediately use `withAuth` on all project endpoints.
- Phase 1 is fully complete: DB connection (Plan 01), all 5 Mongoose models (Plan 02), and auth middleware (Plan 03).

## Self-Check: PASSED

- FOUND: code/src/lib/auth.ts
- FOUND: code/src/app/api/health/route.ts
- FOUND: code/src/scripts/seed.ts
- FOUND: .env.example
- FOUND: .planning/phases/01-foundation/01-03-SUMMARY.md
- FOUND commit: 0d21f8c (test: failing withAuth tests)
- FOUND commit: 99d36cf (feat: withAuth + health route)
- FOUND commit: 2d72a1d (feat: seed + .env.example)
- All 11 tests green across 3 test files
- npx tsc --noEmit: no errors

---
*Phase: 01-foundation*
*Completed: 2026-03-14*
