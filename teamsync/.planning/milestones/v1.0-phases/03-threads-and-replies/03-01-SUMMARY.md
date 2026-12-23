---
phase: 03-threads-and-replies
plan: 01
subsystem: testing
tags: [vitest, mongodb-memory-server, mongoose, activity-log, test-stubs]

# Dependency graph
requires:
  - phase: 02-projects-tags
    provides: Project model, Account model, ActivityLog model, connectDB pattern, withAuth HOF
provides:
  - recordManualActivity() shared lib function for upsert of ActivityLog on manual writes
  - 6 Wave 0 test stub files with it.todo() entries covering all Phase 3 API routes
affects: [03-02, 03-03, 03-04, 03-05, 03-06, 03-07, 03-08]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Wave 0 test stubs use it.todo() so Vitest skips rather than vacuously passes"
    - "Shared lib function wraps ActivityLog upsert — callers never direct-write the collection"
    - "MongoMemoryServer setup/teardown boilerplate established for all Phase 3 test files"

key-files:
  created:
    - code/src/lib/recordManualActivity.ts
    - code/src/app/api/projects/[id]/updates/route.test.ts
    - code/src/app/api/updates/[threadId]/route.test.ts
    - code/src/app/api/updates/[threadId]/synopsis/route.test.ts
    - code/src/app/api/updates/[threadId]/replies/route.test.ts
    - code/src/app/api/updates/[threadId]/replies/[replyId]/route.test.ts
    - code/src/app/api/files/route.test.ts
  modified: []

key-decisions:
  - "recordManualActivity() calls connectDB() internally — callers do not need to invoke it separately (same pattern as existing lib functions)"
  - "recalculateIntensity() deliberately excluded from recordManualActivity — Phase 4 scope boundary enforced at code level"
  - "$setOnInsert initializes total_changes/lines_added/lines_removed/auto_updates_count on first upsert — avoids null fields on new activity log documents"
  - "Pre-existing Phase 2 test regressions (projects/route.test.ts soft-delete, active-only filter) logged to deferred-items.md — out of scope for 03-01"

patterns-established:
  - "Activity recording: Always via recordManualActivity() — never direct ActivityLog upserts"
  - "Wave 0 test scaffold: MongoMemoryServer + it.todo() pattern established for all Phase 3 route test files"

requirements-completed: [THRD-01, THRD-02, THRD-03, THRD-04, THRD-05, THRD-06, THRD-07, THRD-08, THRD-10]

# Metrics
duration: 3min
completed: 2026-03-16
---

# Phase 3 Plan 01: Wave 0 Test Stubs and recordManualActivity() Lib Summary

**ActivityLog upsert extracted into recordManualActivity() shared lib, plus 6 it.todo() Wave 0 test scaffold files covering all Phase 3 API routes**

## Performance

- **Duration:** 3 min
- **Started:** 2026-03-16T13:18:18Z
- **Completed:** 2026-03-16T13:21:52Z
- **Tasks:** 2
- **Files modified:** 7 created, 0 modified

## Accomplishments
- `recordManualActivity()` exported from `src/lib/recordManualActivity.ts` — upserts ActivityLog with $inc manual_updates_count, $addToSet contributors, $setOnInsert defaults; no Phase 4 intensity recalculation
- 6 Wave 0 test stub files created with MongoMemoryServer setup/teardown blocks and it.todo() entries — all 42 todos skipped green by Vitest
- Phase 3 route directories created: `projects/[id]/updates/`, `updates/[threadId]/`, `updates/[threadId]/synopsis/`, `updates/[threadId]/replies/`, `updates/[threadId]/replies/[replyId]/`, `files/`

## Task Commits

Each task was committed atomically:

1. **Task 1: Create recordManualActivity() shared lib function** - `c32f7d6` (feat)
2. **Task 2: Create all 6 Wave 0 test stub files** - `ce0176f` (test)

## Files Created/Modified
- `code/src/lib/recordManualActivity.ts` - Shared ActivityLog upsert function; called by thread-create and reply-create routes
- `code/src/app/api/projects/[id]/updates/route.test.ts` - THRD-01 (GET list) and THRD-02 (POST create) stubs
- `code/src/app/api/updates/[threadId]/route.test.ts` - THRD-10 (pin/unpin PATCH) stubs
- `code/src/app/api/updates/[threadId]/synopsis/route.test.ts` - THRD-06 and THRD-07 (edit synopsis) stubs
- `code/src/app/api/updates/[threadId]/replies/route.test.ts` - THRD-03 (POST reply) stubs
- `code/src/app/api/updates/[threadId]/replies/[replyId]/route.test.ts` - THRD-04 (PATCH reply) and THRD-05 (DELETE reply) stubs
- `code/src/app/api/files/route.test.ts` - THRD-08 (POST upload, GET stream) stubs

## Decisions Made
- `recordManualActivity()` calls `connectDB()` internally so callers don't need to manage connection setup (consistent with auth.ts and db.ts patterns)
- `recalculateIntensity()` deliberately excluded — comment in JSDoc reminds future implementors it's Phase 4 scope
- `$setOnInsert` used to initialize numeric fields on first upsert, preventing null field issues on newly-created ActivityLog documents

## Deviations from Plan

None - plan executed exactly as written.

### Out-of-Scope Discovery (Logged, Not Fixed)
Pre-existing Phase 2 test regressions discovered during full suite run:
- `src/app/api/projects/route.test.ts` — `GET returns only active projects` (expected 1, got 2 — test isolation issue)
- `src/app/api/projects/[id]/route.test.ts` — `DELETE sets status to archived` (body.project undefined)

Both failures existed before this plan's changes (last modified in Phase 2 commit 7f877a1). Logged to `.planning/phases/03-threads-and-replies/deferred-items.md` per scope boundary rule.

## Issues Encountered
Pre-existing Phase 2 test failures detected during full suite run; confirmed pre-existing via git log. Not caused by Phase 3 work. Documented and deferred.

## User Setup Required
None - no external service configuration required.

## Next Phase Readiness
- Wave 0 scaffolding complete — all Phase 3 route test files exist before any route is implemented (Nyquist compliance)
- `recordManualActivity()` ready to import in thread-create (03-02) and reply-create (03-03) routes
- Pre-existing Phase 2 test regressions should be reviewed/fixed before or alongside Phase 3 implementation to maintain clean CI

---
*Phase: 03-threads-and-replies*
*Completed: 2026-03-16*
