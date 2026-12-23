---
phase: 06-auth-overhaul
plan: 03
subsystem: auth
tags: [jwt, bcryptjs, jose, uuid, nextjs, mongodb, cookie-auth, api-routes]

# Dependency graph
requires:
  - phase: 06-02
    provides: withAuth HOF, RevokedToken model, Account model with status/role/password_hash
provides:
  - POST /api/auth/register (public — creates pending account)
  - POST /api/auth/login (public — sets httpOnly JWT cookie)
  - POST /api/auth/logout (withAuth — adds jti to denylist, clears cookie)
  - GET /api/auth/me (withAuth — returns current user without password_hash)
  - GET /api/auth/host-info (public — returns host email)
  - PATCH /api/auth/accounts/:id/status (withAuth + host-only — approve/deny/suspend/reactivate)
  - Accounts list excludes password_hash (not token) in projection
affects: [06-04, 06-05, 06-06, 06-07]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - Status gate pattern in login (return 200 with redirect field for non-active statuses)
    - httpOnly cookie auth pattern (set on login, clear on logout)
    - Host-only guard pattern (user.role !== 'host' -> 403)
    - Self-modification guard (target._id === user._id -> 400)
    - Public route pattern (host-info — no withAuth)

key-files:
  created:
    - code/src/app/api/auth/register/route.ts
    - code/src/app/api/auth/login/route.ts
    - code/src/app/api/auth/logout/route.ts
    - code/src/app/api/auth/me/route.ts
    - code/src/app/api/auth/host-info/route.ts
    - code/src/app/api/auth/accounts/[id]/status/route.ts
  modified:
    - code/src/app/api/accounts/route.ts

key-decisions:
  - "Login status gate returns 200+redirect for pending/denied/suspended (not 401) — client redirects by reading response body"
  - "httpOnly cookie maxAge hardcoded to 86400 (24h) matching JWT_EXPIRY='24h' — no parser complexity for v1"
  - "Allowed statuses in PATCH route include 'pending' to allow re-pending if needed"
  - "password_hash excluded from /api/accounts list via {password_hash: 0} projection — never expose hashes"

patterns-established:
  - "Auth routes under src/app/api/auth/ — separate namespace from resource routes"
  - "Public routes export async function GET/POST — no withAuth wrapper"
  - "Protected routes export const GET/POST/PATCH = withAuth(...)"
  - "me route destructures user to omit password_hash before returning"

requirements-completed: [AUTH-01, AUTH-02, AUTH-03, AUTH-04, AUTH-05]

# Metrics
duration: 12min
completed: 2026-03-18
---

# Phase 06 Plan 03: Auth API Routes Summary

**Six httpOnly-cookie JWT auth routes — register/login/logout/me/host-info plus host-only account status PATCH — completing the full auth API surface**

## Performance

- **Duration:** 12 min
- **Started:** 2026-03-18T07:16:50Z
- **Completed:** 2026-03-18T07:29:00Z
- **Tasks:** 2
- **Files modified:** 7

## Accomplishments
- Implemented all six auth API routes with correct status codes, error handling, and guard patterns
- Login correctly gates on account status: returns 200+redirect for pending/denied/suspended, 200+cookie for active
- Logout adds jti to revoked_tokens denylist then clears the httpOnly cookie
- Host-only PATCH route enforces role guard and prevents self-modification
- Accounts list projection updated to exclude password_hash instead of the removed token field

## Task Commits

Each task was committed atomically:

1. **Task 1: register, login, logout, me, host-info routes** - `40af470` (feat)
2. **Task 2: host status PATCH + accounts list fix** - `37f9490` (feat)

**Note:** Plans 01 and 02 were also executed as prerequisites in this session:
- Plan 02 withAuth + models + test fixes: `097ec52` (feat)

## Files Created/Modified
- `code/src/app/api/auth/register/route.ts` - POST /api/auth/register (public, creates pending account)
- `code/src/app/api/auth/login/route.ts` - POST /api/auth/login (credential verify, status gate, JWT cookie)
- `code/src/app/api/auth/logout/route.ts` - POST /api/auth/logout (withAuth, denylist jti, clear cookie)
- `code/src/app/api/auth/me/route.ts` - GET /api/auth/me (withAuth, returns user without password_hash)
- `code/src/app/api/auth/host-info/route.ts` - GET /api/auth/host-info (public, returns host email)
- `code/src/app/api/auth/accounts/[id]/status/route.ts` - PATCH (withAuth + host-only)
- `code/src/app/api/accounts/route.ts` - Updated projection: password_hash: 0 (was token: 0)

## Decisions Made
- Login status gate returns 200 with `{ redirect: '/path' }` for non-active statuses (not 401) — client reads body to decide where to navigate
- httpOnly cookie `maxAge` hardcoded to 86400s (24h) matching `JWT_EXPIRY='24h'` — avoids over-engineering a parser
- PATCH allowed statuses include 'pending' so host can re-pend an account if needed
- password_hash excluded via projection on accounts list endpoint — never expose hashes in responses

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Fixed 12 existing test files failing due to Account schema change**
- **Found during:** Prerequisites check (Plan 02 dependent work)
- **Issue:** Account schema now requires `status` field; all 14 existing test files created accounts without `status`, causing `ValidationError: Account validation failed: status: Path status is required`
- **Fix:** Added `status: 'active'` to all Account.create calls; updated auth headers from Bearer to Cookie using `makeAuthCookie` helper; converted `new Request(...)` to `new NextRequest(...)` in updates and replies tests
- **Files modified:** 14 test files, created `code/src/test-utils/auth.ts`
- **Verification:** Full test suite: 92 passed, 0 failed, 87 todo
- **Committed in:** `097ec52` (Plan 02 task commit)

---

**Total deviations:** 1 auto-fixed (Rule 1 - Bug)
**Impact on plan:** The schema change was a necessary cascade from Plan 02. Auto-fix restored full test suite green. No scope creep.

## Issues Encountered
- Plans 01 and 02 had uncommitted/partially committed work at session start. Plan 01 test stubs were committed (`5b354d7`). Plan 02 Account model changes were committed (`c774a48`) but withAuth replacement, migration script, and dependencies were not yet done. Completed Plan 02 fully before executing Plan 03.
- Existing test files used `new Request(...)` for some route tests — these don't have `req.cookies` and caused TypeError in withAuth. Fixed by converting to `NextRequest`.

## Note on Bearer auth tests

Per Plan 03's NOTE: existing API tests that sent `Authorization: Bearer <token>` headers are now updated to use cookie-based auth in this session (via the linter + manual fixes). This was done as part of the cascade fix rather than deferred to Plan 05.

## Next Phase Readiness
- All six auth API routes are live: register, login, logout, me, host-info, accounts/:id/status
- Plans 04 and 05 can now consume these routes
- Full test suite green: 92 passing, 0 failing

---
*Phase: 06-auth-overhaul*
*Completed: 2026-03-18*
