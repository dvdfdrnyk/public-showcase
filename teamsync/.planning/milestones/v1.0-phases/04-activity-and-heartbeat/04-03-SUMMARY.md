---
phase: 04-activity-and-heartbeat
plan: "03"
subsystem: api
tags: [mongoose, nextjs, activity, heartbeat, mongodb]

# Dependency graph
requires:
  - phase: 04-01
    provides: ActivityLog model with date/intensity fields and recordManualActivity lib
provides:
  - GET /api/projects/:id/activity returning padded ActivityDay array (date + intensity)
  - Account.pinned_projects field for user-controlled sort tier
  - POST /api/accounts/:id/pins/:projectId ($addToSet toggle with 403 guard)
  - DELETE /api/accounts/:id/pins/:projectId ($pull toggle with 403 guard)
affects:
  - 04-06 (UI layer consumes activity route and pins endpoints)
  - 04-04 (heartbeat graph consumes padded activity data)
  - 04-05 (sparklines consume padded activity data)

# Tech tracking
tech-stack:
  added: []
  patterns:
    - Activity route builds padded date range in-memory; gaps filled via logMap.get(date) ?? 0
    - Pins use $addToSet/$pull for idempotent individual-item toggle (vs working_on_today $set full-replace)

key-files:
  created:
    - code/src/app/api/projects/[id]/activity/route.ts
    - code/src/app/api/projects/[id]/activity/route.test.ts
    - code/src/app/api/accounts/[id]/pins/[projectId]/route.ts
  modified:
    - code/src/models/Account.ts
    - code/src/types/project.ts

key-decisions:
  - "Activity route builds padded date array in-memory rather than SQL date_series — simpler with Mongoose/MongoDB"
  - "Pins use $addToSet/$pull for idempotent individual toggle; working_on_today uses $set full replacement — different semantics, different operators"
  - "Account.pinned_projects has no inline default in schema — Mongoose array fields default to [] automatically"

patterns-established:
  - "Gap-fill pattern: build logMap from DB results, iterate date range, push logMap.get(date) ?? 0 for each slot"
  - "Auth guard pattern in array-mutation endpoints: user._id.toString() !== accountId -> 403 Forbidden"

requirements-completed:
  - ACTV-01

# Metrics
duration: 3min
completed: 2026-03-17
---

# Phase 4 Plan 03: Activity Route and Pins Endpoints Summary

**Account pinned_projects field, GET /api/projects/:id/activity with padded date array, and POST/DELETE pins toggle endpoints providing the data surface for heartbeat and sparkline UI**

## Performance

- **Duration:** 3 min
- **Started:** 2026-03-17T14:34:57Z
- **Completed:** 2026-03-17T14:38:01Z
- **Tasks:** 2
- **Files modified:** 5

## Accomplishments

- Added `pinned_projects: ObjectId[]` to Account model (interface + schema) and `AccountListItem` type
- Implemented `GET /api/projects/:id/activity` with date-padded response — `?days=N` returns exactly N entries with all gaps filled at intensity 0
- Implemented `POST/DELETE /api/accounts/:id/pins/:projectId` with `$addToSet`/`$pull` and 403 ownership guard
- Added 7 passing tests for the activity route covering shape, padding, auth, clamping, and ordering

## Task Commits

Each task was committed atomically:

1. **Task 1: Add pinned_projects to Account model and implement activity route** - `5964d9d` (feat)
2. **Task 2: Implement pins toggle endpoints** - `3253dc0` (feat)

**Plan metadata:** (final docs commit — see below)

## Files Created/Modified

- `code/src/models/Account.ts` - Added `pinned_projects: mongoose.Types.ObjectId[]` to interface and schema
- `code/src/types/project.ts` - Added `pinned_projects?: string[]` to `AccountListItem`
- `code/src/app/api/projects/[id]/activity/route.ts` - GET handler: queries ActivityLog, builds padded date array
- `code/src/app/api/projects/[id]/activity/route.test.ts` - 7 tests (replaced Wave 0 todos with real integration tests)
- `code/src/app/api/accounts/[id]/pins/[projectId]/route.ts` - POST + DELETE handlers with auth guard

## Decisions Made

- Activity route builds padded date array in-memory using a `logMap` from DB results; gaps filled with `logMap.get(date) ?? 0`. This is simpler than DB-level date generation with MongoDB.
- Pins use `$addToSet`/`$pull` for idempotent individual-item toggle, consistent with the plan's stated intent. `working_on_today` uses `$set` full replacement — different operators serve different semantics.
- `pinned_projects` schema field omits `default: []` — Mongoose array fields already default to `[]` automatically; per plan instruction.

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered

- Wave 0 stub for `route.test.ts` existed (test.todo entries); replaced with real integration tests as specified by Task 1 Step 4.
- Pre-existing test failures in `projects/route.test.ts` and `projects/[id]/route.test.ts` (2 tests failing before this plan) were not caused by these changes and are out of scope. Noted as deferred items.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- Activity route is ready for UI consumption (Plans 04-04 through 04-06)
- Pins endpoint ready for pin toggle UI in project list
- All data surfaces for heartbeat graph and sparklines are now available

---
*Phase: 04-activity-and-heartbeat*
*Completed: 2026-03-17*

## Self-Check: PASSED

- FOUND: code/src/app/api/projects/[id]/activity/route.ts
- FOUND: code/src/app/api/projects/[id]/activity/route.test.ts
- FOUND: code/src/app/api/accounts/[id]/pins/[projectId]/route.ts
- FOUND: commit 5964d9d (Task 1)
- FOUND: commit 3253dc0 (Task 2)
