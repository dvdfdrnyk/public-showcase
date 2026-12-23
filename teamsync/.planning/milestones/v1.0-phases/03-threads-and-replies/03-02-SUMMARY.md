---
phase: 03-threads-and-replies
plan: 02
subsystem: api
tags: [mongodb, mongoose, nextjs, threads, activity-logs]

# Dependency graph
requires:
  - phase: 03-01
    provides: route stubs (test.todo files), recordManualActivity lib, Update model
provides:
  - GET /api/projects/:id/updates — thread list sorted pinned-first then updated_at desc
  - POST /api/projects/:id/updates — manual thread creation with activity log upsert
  - PATCH /api/updates/:threadId — pin/unpin toggle using returnDocument:'after'
affects: [03-03, 03-04, 03-05, 03-06, 03-07, 03-08]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "withAuth HOF wraps all route handlers — auth injection at HOF layer"
    - "returnDocument:'after' in findByIdAndUpdate for updated document return"
    - "Fetch-then-update pattern for is_pinned toggle (read current, negate in $set)"
    - "recordManualActivity() called after thread create — activity log upserted centrally"

key-files:
  created:
    - code/src/app/api/projects/[id]/updates/route.ts
    - code/src/app/api/updates/[threadId]/route.ts
  modified: []

key-decisions:
  - "Fetch-then-update for pin toggle: findById().lean() then findByIdAndUpdate() — avoids race condition where $bit toggle could fail on null"
  - "POST validates synopsis trim() === '' to reject whitespace-only input"
  - "authorship set inline at create time with dot-notation fields — never $set entire authorship object"

patterns-established:
  - "PATCH toggle pattern: fetch current → compute new value → $set with returnDocument:'after'"
  - "Manual thread creation always calls recordManualActivity() after Update.create()"

requirements-completed: [THRD-01, THRD-02, THRD-07, THRD-10]

# Metrics
duration: 2min
completed: 2026-03-16
---

# Phase 3 Plan 02: Thread List and Create Route Summary

**GET/POST thread list+create route and PATCH pin/unpin toggle, covering THRD-01/02/07/10 with withAuth, sort order, and recordManualActivity integration**

## Performance

- **Duration:** 2 min
- **Started:** 2026-03-16T13:25:30Z
- **Completed:** 2026-03-16T13:27:12Z
- **Tasks:** 2
- **Files modified:** 2

## Accomplishments
- GET /api/projects/:id/updates returns threads sorted `{ is_pinned: -1, updated_at: -1 }` (pinned-first)
- POST /api/projects/:id/updates creates manual threads with `source='manual'`, `authorship.origin='manual'`, calls `recordManualActivity()`
- PATCH /api/updates/:threadId toggles `is_pinned` using fetch-then-negate pattern with `returnDocument:'after'`
- All 34 test stubs remain as `todo` (no failures introduced), 2 pre-existing test failures unaffected

## Task Commits

Each task was committed atomically:

1. **Task 1: Implement GET + POST /api/projects/[id]/updates** - `fab381c` (feat)
2. **Task 2: Implement PATCH /api/updates/[threadId] pin/unpin toggle** - `3d39bd1` (feat)

## Files Created/Modified
- `code/src/app/api/projects/[id]/updates/route.ts` - GET list handler + POST create handler with auth, validation, and activity log upsert
- `code/src/app/api/updates/[threadId]/route.ts` - PATCH pin/unpin toggle handler

## Decisions Made
- Used fetch-then-update (findById then findByIdAndUpdate) for pin toggle rather than $bit operator — more explicit and readable
- POST validates `synopsis.trim() === ''` to reject whitespace-only values, matching the 400 spec
- `authorship` fields set inline at create time; never uses `$set: { authorship: {...} }` to preserve immutable `origin` field

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered
None

## User Setup Required
None - no external service configuration required.

## Next Phase Readiness
- Thread list and create routes are live; PATCH pin/unpin route is live
- Wave 2 is complete; Plan 03 (reply routes) and Plan 04 (reply edit/delete) can proceed
- All test stubs remain as todos — ready for Plan 05 integration when full implementations are tested

---
*Phase: 03-threads-and-replies*
*Completed: 2026-03-16*
