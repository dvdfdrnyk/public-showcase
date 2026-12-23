---
phase: 07-cron-jobs-and-automation
plan: "07"
subsystem: ui, api
tags: [next.js, mongodb, mongoose, typescript, notifications]

# Dependency graph
requires:
  - phase: 07-04
    provides: digest cron job that creates digest_ready notifications
  - phase: 07-05
    provides: follow/unfollow project preferences and followed_projects schema
  - phase: 05-notifications-inbox
    provides: Notification model with digest_ready type
provides:
  - GET /api/digest endpoint filtered to user's followed projects
  - /digest page showing yesterday's threads grouped by project with schedule metadata
affects: [digest-notifications, inbox-links]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - withAuth HOF wrapping GET handler for cookie-based auth
    - Date-scoped Update.find() using date string field (YYYY-MM-DD)
    - Project title lookup via Map after grouping threads by project_id

key-files:
  created:
    - code/src/app/api/digest/route.ts
    - code/src/app/digest/page.tsx
  modified: []

key-decisions:
  - "Digest page uses plain fetch('/api/digest') — cookie auth is automatic, no localStorage token needed"
  - "lastRanAt derived from most recent digest_ready Notification for the user — no separate tracking field"
  - "nextRunTime read from CRON_DIGEST_TIME env var at request time — always current without DB query"

patterns-established:
  - "Date-param API route: url.searchParams.get('date') with fallback to yesterday via Date.now() - 86_400_000"

requirements-completed: [CRON-04, CRON-05]

# Metrics
duration: 5min
completed: 2026-03-18
---

# Phase 7 Plan 07: Digest Page and API Route Summary

**GET /api/digest route + real digest page showing yesterday's threads grouped by project with last-delivered and next-run-time metadata**

## Performance

- **Duration:** 5 min
- **Started:** 2026-03-18T10:22:00Z
- **Completed:** 2026-03-18T10:27:00Z
- **Tasks:** 2
- **Files modified:** 2

## Accomplishments
- GET /api/digest filters threads to user's followed_projects, groups by project, returns nextRunTime from CRON_DIGEST_TIME and lastRanAt from most recent digest_ready notification
- /digest page fetches the route on mount, shows loading state, renders threads in project sections with source badges and synopsis_fallback notes
- TypeScript compiles both files cleanly with zero errors

## Task Commits

Each task was committed atomically:

1. **Task 1: Create GET /api/digest route** - `f7c5889` (feat)
2. **Task 2: Replace digest page stub with real UI** - `a45a901` (feat)

**Plan metadata:** (docs commit follows)

## Files Created/Modified
- `code/src/app/api/digest/route.ts` - GET endpoint: date-scoped thread query for followed projects, grouped by project, with schedule metadata
- `code/src/app/digest/page.tsx` - Client component: fetches /api/digest on mount, renders project groups with thread cards

## Decisions Made
- Digest page uses plain `fetch('/api/digest')` — the httpOnly `token` cookie is sent automatically by the browser. No localStorage token needed (auth pattern is cookie-based per Phase 6 auth overhaul).
- `lastRanAt` is derived from the most recent `digest_ready` Notification for the user — avoids a separate tracking field.
- `nextRunTime` is read from `CRON_DIGEST_TIME` env var at request time — always current, zero DB overhead.

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered
None.

## User Setup Required
None - no external service configuration required.

## Next Phase Readiness
- /digest page is complete; digest_ready notification action_url can now link to /digest
- All Phase 7 digest-related work (CRON-04, CRON-05) is delivered

## Self-Check: PASSED

- `code/src/app/api/digest/route.ts` — FOUND
- `code/src/app/digest/page.tsx` — FOUND
- commit `f7c5889` — FOUND
- commit `a45a901` — FOUND

---
*Phase: 07-cron-jobs-and-automation*
*Completed: 2026-03-18*
