---
phase: 07-cron-jobs-and-automation
plan: 04
subsystem: api
tags: [cron, auto-detect, anthropic, vitest, mongoose, synopsis, notifications]

# Dependency graph
requires:
  - phase: 07-cron-jobs-and-automation
    provides: git-detection, local-detection, synopsis utilities (07-03); Update model synopsis_fallback + last_synopsis_attempt_at fields (07-02)
  - phase: 05-notifications-inbox
    provides: triggerAutoThreadCreatedNotifications
  - phase: 04-activity-and-heartbeat
    provides: recalculateIntensity, ActivityLog model
provides:
  - runAutoDetect() nightly job — scans auto/hybrid projects, creates threads with fallback synopsis support
  - POST /api/updates/[threadId]/regenerate-synopsis — user-triggered retry with 30s rate limit
affects: [07-05, future-digest-job, frontend-thread-card-fallback-button]

# Tech tracking
tech-stack:
  added: []
  patterns: [SYSTEM_ACTOR_ID sentinel (000000000000000000000000) for system-initiated notifications, stamp-before-call pattern for rate limit idempotency, vi.mock chainable Mongoose lean() pattern in unit tests]

key-files:
  created:
    - code/src/jobs/auto-detect.ts
    - code/src/app/api/updates/[threadId]/regenerate-synopsis/route.ts
  modified:
    - code/src/jobs/auto-detect.test.ts
    - code/src/app/api/updates/[threadId]/regenerate-synopsis/route.test.ts

key-decisions:
  - "SYSTEM_ACTOR_ID sentinel uses all-zeros ObjectId (000000000000000000000000) — no real account has this ID, unambiguous system attribution"
  - "last_synopsis_attempt_at stamped BEFORE Anthropic API call — prevents double-click races even if response never arrives"
  - "Project.find DB query uses tracking_mode { $in: ['auto','hybrid'] } — manual exclusion enforced at query level, not code level"
  - "FileChangeEntry type alias derived from UpdateDocument['file_changes'][number] — avoids implicit any on .map() callbacks"

patterns-established:
  - "Stamp-before-call pattern: write timestamp to DB before calling slow/unreliable external API to prevent concurrent retries"
  - "vi.mock with chainable lean(): mock find() to return { lean: vi.fn().mockResolvedValue([...]) } for Mongoose query chain"
  - "Auto-detect error isolation: per-project try/catch continues to next project on failure — one bad project does not abort the run"

requirements-completed: [CRON-01, CRON-02, CRON-03, NOTF-09]

# Metrics
duration: 4min
completed: 2026-03-18
---

# Phase 7 Plan 04: Auto-Detect Job and Regenerate-Synopsis Route Summary

**Nightly runAutoDetect() job with synopsis fallback + 30-second rate-limited POST /api/updates/[threadId]/regenerate-synopsis retry endpoint**

## Performance

- **Duration:** 4 min
- **Started:** 2026-03-18T10:13:56Z
- **Completed:** 2026-03-18T10:17:52Z
- **Tasks:** 2
- **Files modified:** 4

## Accomplishments

- Implemented `runAutoDetect()` — scans all active auto/hybrid projects, merges file changes across all paths, creates one Update per project with correct synopsis_fallback flag, upserts ActivityLog with auto_updates_count, calls recalculateIntensity, and fires triggerAutoThreadCreatedNotifications with SYSTEM_ACTOR_ID sentinel
- Implemented POST `/api/updates/[threadId]/regenerate-synopsis` — 30-second rate limit enforced via Retry-After header, pre-stamps last_synopsis_attempt_at before Anthropic call, returns 400 for non-fallback threads, 503 on API failure, 200 with updated thread on success
- All 14 tests pass (8 unit tests for auto-detect with vi.mock isolation, 6 integration tests for route with MongoMemoryServer)

## Task Commits

Each task was committed atomically:

1. **Task 1: runAutoDetect() job function** - `e7b186d` (feat + test TDD)
2. **Task 2: regenerate-synopsis API route** - `9a005eb` (feat + test TDD)
3. **Deviation fix: TS7006 implicit any** - `5e27321` (fix)

## Files Created/Modified

- `code/src/jobs/auto-detect.ts` - Main nightly auto-detect job; exports runAutoDetect()
- `code/src/jobs/auto-detect.test.ts` - 8 unit tests with vi.mock for all external deps
- `code/src/app/api/updates/[threadId]/regenerate-synopsis/route.ts` - POST route with rate limiting and synopsis retry
- `code/src/app/api/updates/[threadId]/regenerate-synopsis/route.test.ts` - 6 integration tests using MongoMemoryServer

## Decisions Made

- SYSTEM_ACTOR_ID sentinel uses all-zeros ObjectId — unambiguous system attribution with no real account
- `last_synopsis_attempt_at` stamped BEFORE Anthropic API call — prevents double-click races
- Project.find uses tracking_mode `$in: ['auto', 'hybrid']` — manual exclusion at query level
- `FileChangeEntry` type alias derived from `UpdateDocument['file_changes'][number]` to resolve TS7006

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Fixed implicit `any` TypeScript errors in regenerate-synopsis route**
- **Found during:** Task 2, post-implementation TypeScript check
- **Issue:** `fc` parameters in `.map()` callbacks on `thread.file_changes` had implicit `any` type (TS7006)
- **Fix:** Added `FileChangeEntry` type alias derived from `UpdateDocument['file_changes'][number]`; annotated both `.map()` callbacks
- **Files modified:** `code/src/app/api/updates/[threadId]/regenerate-synopsis/route.ts`
- **Verification:** `npx tsc --noEmit | grep regenerate` returns no output; all 6 tests still pass
- **Committed in:** `5e27321` (separate fix commit)

---

**Total deviations:** 1 auto-fixed (Rule 1 - type error)
**Impact on plan:** Fix was necessary for TypeScript correctness. No scope creep.

## Issues Encountered

- vi.mock for `Project.find` initially didn't chain `.lean()` — fixed by mocking `find` to return `{ lean: vi.fn().mockResolvedValue([...]) }` per Mongoose chainable query pattern
- "Skips manual projects" test was revised: since `Project.find` mock ignores the filter argument, the test now validates the filter object passed to `find()` rather than relying on mock filtering

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- `runAutoDetect()` is ready to be wired into the node-cron scheduler (plan 07-05)
- regenerate-synopsis endpoint is ready for frontend integration (retry button on thread cards with `synopsis_fallback: true`)
- All CRON-01, CRON-02, CRON-03, NOTF-09 requirements satisfied

---
*Phase: 07-cron-jobs-and-automation*
*Completed: 2026-03-18*

## Self-Check: PASSED

- code/src/jobs/auto-detect.ts: FOUND
- code/src/app/api/updates/[threadId]/regenerate-synopsis/route.ts: FOUND
- Commit e7b186d (runAutoDetect job): FOUND
- Commit 9a005eb (regenerate-synopsis route): FOUND
- Commit 5e27321 (TS7006 fix): FOUND
