---
phase: 06-auth-overhaul
plan: 01
subsystem: testing
tags: [vitest, mongodb-memory-server, jwt, auth, tdd, wave-0]

# Dependency graph
requires:
  - phase: 05-notifications-inbox
    provides: established MongoMemoryServer test pattern used in all new stubs
provides:
  - Wave 0 test stubs for all Phase 6 auth routes (register, login, logout, status)
  - Wave 0 test stubs for new JWT-based withAuth (denylist + DB status check)
affects: [06-auth-overhaul plans 02-03 — all stub files are pre-existing RED targets for TDD implementation]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Wave 0 stub: it.todo() stubs created before any implementation, ensuring RED precedes GREEN"
    - "MongoMemoryServer boilerplate: beforeAll creates server + sets MONGODB_URI/JWT_SECRET/JWT_EXPIRY; afterAll disconnects + stops"

key-files:
  created:
    - code/src/app/api/auth/register/route.test.ts
    - code/src/app/api/auth/login/route.test.ts
    - code/src/app/api/auth/logout/route.test.ts
    - code/src/app/api/auth/accounts/[id]/status/route.test.ts
    - code/src/lib/auth.test.ts (replaced old Bearer-token tests with JWT stubs)
  modified: []

key-decisions:
  - "auth.test.ts replaces old Bearer-token withAuth tests — old tests covered current implementation; new stubs cover Phase 6 JWT implementation"
  - "JWT_SECRET and JWT_EXPIRY env vars added to all auth test beforeAll blocks — required by Plan 02 withAuth implementation"

patterns-established:
  - "Wave 0 stubs use it.todo() — Vitest skips todos rather than vacuously passing empty tests"
  - "All new auth test files follow identical MongoMemoryServer boilerplate with JWT env var setup"

requirements-completed: [AUTH-01, AUTH-02, AUTH-03, AUTH-04, AUTH-06]

# Metrics
duration: 5min
completed: 2026-03-18
---

# Phase 6 Plan 01: Wave 0 Auth Test Stubs Summary

**Five test files with 27 it.todo() stubs covering all Phase 6 auth routes and new JWT withAuth before any implementation ships**

## Performance

- **Duration:** 5 min
- **Started:** 2026-03-18T03:16:26Z
- **Completed:** 2026-03-18T03:17:43Z
- **Tasks:** 2
- **Files modified:** 5

## Accomplishments

- Created four new auth route test stub files covering AUTH-01 through AUTH-04 requirements
- Replaced old Bearer-token auth.test.ts with 9 stubs for JWT + denylist + DB status check (AUTH-03, AUTH-04, AUTH-06)
- All 27 stubs skip cleanly (0 failures) — Wave 0 Nyquist rule satisfied before any Plan 02/03 implementation

## Task Commits

Each task was committed atomically:

1. **Task 1: Create Wave 0 test stubs for auth API routes** - `5b354d7` (test)
2. **Task 2: Create auth.test.ts stubs for new withAuth JWT logic** - `fd98c2a` (test)

**Plan metadata:** `f9bfae2` (docs: complete plan)

## Files Created/Modified

- `code/src/app/api/auth/register/route.test.ts` - 3 stubs: create pending account, duplicate email 409, missing fields 400
- `code/src/app/api/auth/login/route.test.ts` - 6 stubs: active/invalid/nonexistent/pending/denied/suspended flows
- `code/src/app/api/auth/logout/route.test.ts` - 3 stubs: jti denylist, cookie clear, 200 ok
- `code/src/app/api/auth/accounts/[id]/status/route.test.ts` - 6 stubs: approve/deny/suspend/reactivate/non-host 403/self-change guard
- `code/src/lib/auth.test.ts` - 9 stubs: JWT validation, denylist check, account status blocks, valid passthrough, request logging

## Decisions Made

- auth.test.ts replaces old Bearer-token withAuth tests rather than adding a separate file — old tests described the current (pre-Phase-6) implementation; new stubs describe what Plan 02 will build
- JWT_SECRET and JWT_EXPIRY added to all beforeAll blocks ahead of Plan 02 which will need them at module load time

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered

None.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- All five Wave 0 stub files are in place — Plan 02 can target them immediately for TDD GREEN pass
- No route.ts implementation files exist yet in auth/ subdirectories — clean slate for Plan 02/03
- Old Bearer-token auth logic in auth.ts is untouched — Plan 02 is responsible for the migration

---
*Phase: 06-auth-overhaul*
*Completed: 2026-03-18*
