---
phase: 04-activity-and-heartbeat
plan: "02"
subsystem: api
tags: [mongoose, vitest, mongodb, activity-logs, intensity, heartbeat]

# Dependency graph
requires:
  - phase: 04-01
    provides: Wave 0 stub files for recalculateIntensity.test.ts
  - phase: 03-threads-and-replies
    provides: recordManualActivity(), thread-create and reply-create routes, ActivityLog model with reply_count field
provides:
  - recalculateIntensity() pure lib function with percentile bucket algorithm
  - recordManualActivity() modified to split thread vs reply counters
  - Both route POST handlers call recalculateIntensity after every upsert
  - Full test coverage for recalculateIntensity, recordManualActivity, both routes
affects:
  - 04-03 (activity route)
  - 04-04 (heartbeat graph)
  - 06-cron-jobs (auto-thread activity recording)

# Tech tracking
tech-stack:
  added: []
  patterns:
    - MongoMemoryServer for lib function integration tests (no vi.mock)
    - type parameter with default value for backward-compatible function extension
    - TDD red-green with real DB (not mocked) for pure lib functions

key-files:
  created:
    - code/src/lib/recalculateIntensity.ts
    - code/src/lib/recalculateIntensity.test.ts
    - code/src/lib/recordManualActivity.test.ts
  modified:
    - code/src/lib/recordManualActivity.ts
    - code/src/app/api/updates/[threadId]/replies/route.ts
    - code/src/app/api/projects/[id]/updates/route.test.ts
    - code/src/app/api/updates/[threadId]/replies/route.test.ts

key-decisions:
  - "recalculateIntensity() called inside recordManualActivity() (not in routes) — single call site, consistent across both thread and reply paths"
  - "type param default='thread' preserves backward compatibility with existing thread-create route caller"
  - "Test pattern uses MongoMemoryServer for lib function tests — same as projects.test.ts pattern, no vi.mock needed"

patterns-established:
  - "Lib function tests: MongoMemoryServer with dynamic import in beforeAll, deleteMany in beforeEach"
  - "Route tests: Authorization: Bearer header format (not x-auth-token)"

requirements-completed:
  - ACTV-02
  - ACTV-03
  - ACTV-04

# Metrics
duration: 7min
completed: 2026-03-17
---

# Phase 4 Plan 02: Intensity Recalculation Pipeline Summary

**Percentile-bucket intensity algorithm (0-4 scale) wired into both thread-create and reply-create paths via recalculateIntensity() + split reply_count counter in recordManualActivity()**

## Performance

- **Duration:** ~7 min
- **Started:** 2026-03-17T18:35:00Z
- **Completed:** 2026-03-17T18:41:30Z
- **Tasks:** 2
- **Files modified:** 7

## Accomplishments
- `recalculateIntensity()` implemented with full percentile algorithm — maps composite activity score to intensity 0-4 relative to 90-day project history
- First-entry edge case: history.length <= 1 with activityScore > 0 yields intensity 2 (neutral default, never overstates)
- `recordManualActivity()` split: `type='thread'` increments `manual_updates_count`, `type='reply'` increments `reply_count`; both call `recalculateIntensity()` after every upsert
- 8 tests for `recalculateIntensity()`, 5 for `recordManualActivity()`, full real integration tests for both route handlers (replaced all todos)

## Task Commits

Each task was committed atomically:

1. **Task 1: Implement recalculateIntensity() and fill test stubs** - `d1021c8` (feat)
2. **Task 2: Split reply_count in recordManualActivity and update routes** - `aecc30d` (feat)

## Files Created/Modified
- `code/src/lib/recalculateIntensity.ts` - Pure lib function; percentile bucket algorithm; writes intensity to ActivityLog
- `code/src/lib/recalculateIntensity.test.ts` - 8 real integration tests covering all intensity buckets and edge cases
- `code/src/lib/recordManualActivity.ts` - Added `type: 'thread' | 'reply'` param (default='thread'); calls recalculateIntensity after upsert
- `code/src/lib/recordManualActivity.test.ts` - New: 5 integration tests for type split and intensity side-effect
- `code/src/app/api/updates/[threadId]/replies/route.ts` - Changed recordManualActivity call to pass `'reply'` as 4th arg
- `code/src/app/api/projects/[id]/updates/route.test.ts` - Real tests replacing todos; asserts `manual_updates_count` incremented
- `code/src/app/api/updates/[threadId]/replies/route.test.ts` - Real tests replacing todos; asserts `reply_count` incremented

## Decisions Made
- Placed `recalculateIntensity()` call inside `recordManualActivity()` rather than at the route level — avoids duplicating the call in both routes, enforces invariant that every manual activity upsert recalculates intensity
- Used `type` parameter with default `'thread'` instead of overloading — the thread-create route (`updates/route.ts`) needs no change; only replies/route.ts adds the `'reply'` argument

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Test data math for third-quartile intensity test case**
- **Found during:** Task 1 (recalculateIntensity test stubs)
- **Issue:** Initial test used `manual=2, reply=1` for p50<score<=p75 case, but the history query includes today's entry, shifting p50 to equal the test score (score <= p50 mapped to intensity 2, not 3)
- **Fix:** Rewrote the test with numeric history [1, 2, 4, 16] so p50=4 and p75=9; test score=9 correctly falls in [p50, p75] → intensity 3
- **Files modified:** code/src/lib/recalculateIntensity.test.ts
- **Committed in:** d1021c8 (Task 1 commit)

**2. [Rule 1 - Bug] Test files used x-auth-token header instead of Authorization: Bearer**
- **Found during:** Task 2 (route test implementation)
- **Issue:** withAuth() reads `req.headers.get('authorization')` expecting `Bearer <token>` format; tests were sending `x-auth-token` which caused 401 responses
- **Fix:** Changed all route test headers to `'authorization': 'Bearer ${testToken}'`
- **Files modified:** route.test.ts files for both routes
- **Committed in:** aecc30d (Task 2 commit)

**3. [Rule 1 - Bug] Attachments test sent plain string array instead of attachment object array**
- **Found during:** Task 2 (replies route test)
- **Issue:** Test sent `attachments: ['file-id-1']` but Update schema defines attachments as objects with file_id/filename/mime_type/size_bytes/url fields — Mongoose CastError
- **Fix:** Test now sends a complete attachment object matching the schema
- **Files modified:** code/src/app/api/updates/[threadId]/replies/route.test.ts
- **Committed in:** aecc30d (Task 2 commit)

---

**Total deviations:** 3 auto-fixed (all Rule 1 — test correctness bugs)
**Impact on plan:** All fixes were in test files (math errors, wrong auth header, wrong schema shape). Implementation matches plan spec exactly. No scope creep.

## Issues Encountered
- 2 pre-existing test failures in `projects/route.test.ts` and `projects/[id]/route.test.ts` — both were failing before this plan's work. Out of scope per deviation rules; logged here for awareness. My changes net-improved the test suite (was 4 failures, now 2).

## User Setup Required
None - no external service configuration required.

## Next Phase Readiness
- Intensity pipeline is complete: both thread-create and reply-create paths now record activity AND recalculate intensity on every POST
- `GET /api/projects/:id/activity` route (Plan 03) can now rely on `intensity` field being populated in `activity_logs`
- Heartbeat graph (Plan 04) can safely query `activity_logs.intensity` — field is always set after any thread or reply is posted

---
*Phase: 04-activity-and-heartbeat*
*Completed: 2026-03-17*

## Self-Check: PASSED
- code/src/lib/recalculateIntensity.ts: FOUND
- code/src/lib/recalculateIntensity.test.ts: FOUND
- code/src/lib/recordManualActivity.ts: FOUND
- code/src/lib/recordManualActivity.test.ts: FOUND
- .planning/phases/04-activity-and-heartbeat/04-02-SUMMARY.md: FOUND
- Commit d1021c8: FOUND
- Commit aecc30d: FOUND
