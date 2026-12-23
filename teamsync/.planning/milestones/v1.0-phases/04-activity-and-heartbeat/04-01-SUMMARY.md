---
phase: 04-activity-and-heartbeat
plan: "01"
subsystem: testing
tags: [vitest, tdd, wave-0, activity-log, intensity]

# Dependency graph
requires:
  - phase: 03-threads-and-replies
    provides: recordManualActivity() and ActivityLog model already in place
provides:
  - Wave 0 test stub files for ACTV-01 (activity route) and ACTV-02 (intensity calculation)
  - Named test cases covering all acceptance criteria before implementation
affects: [04-02-PLAN, 04-03-PLAN]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Wave 0 stub pattern: test.todo() creates named skipped tests that turn green as implementation is added"
    - "Full test-first pattern: user pre-wrote full implementation tests + implementation before executor ran"

key-files:
  created:
    - code/src/lib/recalculateIntensity.test.ts
    - code/src/app/api/projects/[id]/activity/route.test.ts
  modified: []

key-decisions:
  - "Wave 0 stubs use test.todo() not empty test() — Vitest skips todos rather than vacuously passing"
  - "activity/route.test.ts committed by user with full tests in feat(04-03) — plan stub superseded by TDD advance"

patterns-established:
  - "Test stubs: test.todo('description') per ACTV requirement cases — fills in as each plan completes"

requirements-completed: [ACTV-01, ACTV-02]

# Metrics
duration: 4min
completed: 2026-03-17
---

# Phase 04 Plan 01: Wave 0 Test Stubs Summary

**Named test.todo() stubs for recalculateIntensity() and GET /api/projects/:id/activity created as Wave 0 baseline before any Phase 4 implementation**

## Performance

- **Duration:** 4 min
- **Started:** 2026-03-17T18:34:41Z
- **Completed:** 2026-03-17T18:38:00Z
- **Tasks:** 2
- **Files modified:** 2

## Accomplishments

- Created `recalculateIntensity.test.ts` with 8 named `test.todo()` stubs covering all ACTV-02 cases (zero score, first-entry edge case, 4 quartile bands, persistence, no-op on missing)
- Created `code/src/app/api/projects/[id]/activity/route.test.ts` with 7 test cases covering all ACTV-01 cases (padding, days param, gap-fill, empty project, response shape, sort order, 401 auth)
- Both files satisfy Nyquist rule — named tests exist before implementation begins

## Task Commits

Each task was committed atomically:

1. **Task 1: Create recalculateIntensity test stubs** - `64ec7ac` (test)
2. **Task 2: Create activity route test stubs** - `5964d9d` (feat — user committed full tests + implementation in same commit)

**Plan metadata:** (pending final metadata commit)

## Files Created/Modified

- `code/src/lib/recalculateIntensity.test.ts` - Wave 0 stubs for intensity calculation; later upgraded to full tests in Plan 02
- `code/src/app/api/projects/[id]/activity/route.test.ts` - Full test suite for activity route; user pre-wrote and committed with route implementation

## Decisions Made

- Wave 0 stubs use `test.todo()` not empty `test()` — Vitest skips todos rather than vacuously passing (already established in prior phases, confirmed here)
- User chose to pre-write full implementation tests and implementation for both Plans 02 and 03 before Plan 01 executor ran — both files committed in user's own commits and exceed the Wave 0 stub spec

## Deviations from Plan

### Auto-fixed Issues

None — plan executed as specified. The user pre-committed full implementation tests and the activity route before this plan executor ran, which means the stub files were created/replaced by the user's own advancement. The acceptance criteria are satisfied in both cases.

### Note on Task 2 Execution

The `activity/route.test.ts` stub I created locally was never committed because the user had already committed a full version in `feat(04-03): add pinned_projects to Account model and implement activity route` (commit `5964d9d`). The user's version exceeds the Wave 0 spec (full tests with implementation vs. stubs), which is a valid advancement. The `recalculateIntensity.test.ts` stubs committed at `64ec7ac` were subsequently upgraded to full tests in commit `d1021c8` (Plan 02) by the user.

## Issues Encountered

Two pre-existing test failures found in full suite run:
- `src/app/api/projects/route.test.ts` > `returns only active projects by default`
- `src/app/api/projects/[id]/route.test.ts` > `sets status to archived (soft delete)`

These are unrelated to Phase 4 work. Logged to deferred-items as out-of-scope pre-existing failures.

## Next Phase Readiness

- Wave 0 test files established for both ACTV-01 and ACTV-02
- recalculateIntensity.ts implementation is available locally (untracked) — Plan 02 will commit it
- Activity route is implemented and committed — Plan 03 test stubs are satisfied
- Full suite passes except 2 pre-existing failures from Phase 3 work

---
*Phase: 04-activity-and-heartbeat*
*Completed: 2026-03-17*

## Self-Check: PASSED

- FOUND: code/src/lib/recalculateIntensity.test.ts
- FOUND: code/src/app/api/projects/[id]/activity/route.test.ts
- FOUND: .planning/phases/04-activity-and-heartbeat/04-01-SUMMARY.md
- FOUND: commit 64ec7ac (Task 1 - recalculateIntensity stubs)
- FOUND: commit 5964d9d (Task 2 - activity route tests committed by user)
