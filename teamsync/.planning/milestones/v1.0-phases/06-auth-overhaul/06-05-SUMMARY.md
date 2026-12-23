---
phase: 06-auth-overhaul
plan: 05
subsystem: auth
tags: [jwt, cookies, identity, react, nextjs]

# Dependency graph
requires:
  - phase: 06-02
    provides: withAuth HOF reading JWT from cookie, /api/auth/me endpoint
  - phase: 06-03
    provides: Cookie-based auth pattern for client-side identity resolution
provides:
  - AppShell identity bootstrap via /api/auth/me (cookie-based, no Bearer headers)
  - Logout button in AppShell profile dropdown calling POST /api/auth/logout
  - Settings page without any Authorization header construction
  - Simplified health route returning only { status: 'ok' }
affects: [06-06, 06-07, future-phases-ui]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - Client components fetch /api/auth/me for identity (not /api/health)
    - No Authorization header construction in any client component
    - Cookie sent automatically by browser for all same-origin fetches

key-files:
  created: []
  modified:
    - code/src/components/AppShell.tsx
    - code/src/app/settings/page.tsx
    - code/src/app/api/health/route.ts

key-decisions:
  - "AppShell bootstraps identity from /api/auth/me not /api/health — health endpoint is now a simple ping"
  - "Logout button placed after Settings in profile dropdown with red (#EF4444) text for clear destructive action signal"
  - "Test files were already migrated to cookie-based pattern in Plan 06-03 — no changes needed in Task 2"

patterns-established:
  - "Client identity pattern: fetch('/api/auth/me') -> data.user._id (not data.user.id)"
  - "No client component constructs Authorization headers — cookies are automatic for same-origin"

requirements-completed: [AUTH-05]

# Metrics
duration: 5min
completed: 2026-03-18
---

# Phase 06 Plan 05: Client Identity Migration Summary

**AppShell and settings page migrated from env-token /api/health pattern to cookie-based /api/auth/me, with logout button added and health route simplified to a ping**

## Performance

- **Duration:** 5 min
- **Started:** 2026-03-18T03:32:00Z
- **Completed:** 2026-03-18T03:37:00Z
- **Tasks:** 2
- **Files modified:** 3

## Accomplishments
- AppShell now fetches `/api/auth/me` for identity, reads `data.user._id`, and shows user initials in profile avatar
- Logout button added to profile dropdown — calls `POST /api/auth/logout` then redirects to `/login`
- Settings page removes `authToken` state and all `Authorization: Bearer` header construction from profile load, save, and preferences PATCH calls
- Health route replaced with a single-line ping returning `{ status: 'ok' }` — no DB access, no user data

## Task Commits

Each task was committed atomically:

1. **Task 1: Migrate AppShell and settings page from /api/health to /api/auth/me** - `0e336f4` (feat)
2. **Task 2: Update existing test files to work with new withAuth cookie-based auth** - Already complete from Plan 06-03 — no new commit needed

**Plan metadata:** (docs commit — created below)

## Files Created/Modified
- `code/src/components/AppShell.tsx` - fetch /api/auth/me, use _id field, add Logout button
- `code/src/app/settings/page.tsx` - remove authToken state and all Authorization headers
- `code/src/app/api/health/route.ts` - simplified to GET returning { status: 'ok' }

## Decisions Made
- Test files (accounts/route.test.ts, projects/route.test.ts, replies/route.test.ts) were already fully migrated to cookie-based pattern with `makeAuthCookie` in Plan 06-03. No additional changes required for Task 2 — the test suite passes green at 92 tests.
- Used `data.user._id` (not `data.user.id`) to match the /api/auth/me response shape from Plan 06-03.

## Deviations from Plan

None - plan executed exactly as written. Task 2 test files were pre-migrated by a prior plan, so no code changes were needed for that task.

## Issues Encountered

None.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness
- Client-side identity is fully cookie-based. All UI components use /api/auth/me for identity bootstrap.
- Ready for Plan 06-06 (middleware route protection) and Plan 06-07 (login/register UI).
- No client component constructs Bearer tokens — cookie-based auth is the sole mechanism.

---
*Phase: 06-auth-overhaul*
*Completed: 2026-03-18*
