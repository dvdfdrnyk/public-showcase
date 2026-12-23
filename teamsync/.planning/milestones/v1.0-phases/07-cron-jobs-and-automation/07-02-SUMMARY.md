---
phase: 07-cron-jobs-and-automation
plan: 02
subsystem: database
tags: [mongoose, mongodb, schema, typescript]

# Dependency graph
requires:
  - phase: 07-01
    provides: Wave 0 job stubs and test infrastructure that reference Update and Snapshot models

provides:
  - Extended Update schema with synopsis_fallback and last_synopsis_attempt_at fields
  - New Snapshot Mongoose model with compound unique index for local-path filesystem state

affects:
  - 07-03 (auto-detect job reads synopsis_fallback to decide retry)
  - 07-04 (local-detection utils upsert Snapshot documents)

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Mongoose schema extension: add fields to both interface and schema object to prevent silent drops"
    - "timestamps: { createdAt: 'created_at', updatedAt: false } for insert-only collections"
    - "Compound unique index via schema.index() call after schema definition"

key-files:
  created:
    - code/src/models/Snapshot.ts
  modified:
    - code/src/models/Update.ts

key-decisions:
  - "synopsis_fallback defaults false — existing updates are not fallback by default"
  - "last_synopsis_attempt_at defaults null — null means never attempted, distinguishable from a real timestamp"
  - "Snapshot uses createdAt only (no updatedAt) — snapshots are immutable point-in-time records"
  - "Snapshot compound unique index on (project_id, project_path, snapshot_date) — findOneAndReplace semantics require unique constraint"

patterns-established:
  - "New Mongoose model pattern: interface + schema + index calls + models.X ?? model() registration"

requirements-completed: [CRON-02, CRON-03]

# Metrics
duration: 2min
completed: 2026-03-18
---

# Phase 7 Plan 02: Schema Extensions for Synopsis Retry and Filesystem Snapshot Summary

**Extended Update schema with synopsis_fallback/last_synopsis_attempt_at fields and created Snapshot model with compound unique index for per-path per-day filesystem state persistence**

## Performance

- **Duration:** 2 min
- **Started:** 2026-03-18T10:05:39Z
- **Completed:** 2026-03-18T10:06:57Z
- **Tasks:** 2
- **Files modified:** 2

## Accomplishments
- Added `synopsis_fallback: boolean` (default false) and `last_synopsis_attempt_at: Date | null` (default null) to Update schema interface and schema definition — prevents Mongoose from silently dropping these fields on save
- Created `Snapshot.ts` with `SnapshotFile` + `SnapshotDocument` interfaces, schema with file array, and compound unique index on `(project_id, project_path, snapshot_date)` for the `_snapshots` collection
- Both files pass `npx tsc --noEmit` with no errors

## Task Commits

Each task was committed atomically:

1. **Task 1: Add synopsis_fallback and last_synopsis_attempt_at to Update schema** - `c3c47df` (feat)
2. **Task 2: Create Snapshot Mongoose model** - `6091bac` (feat)

## Files Created/Modified
- `code/src/models/Update.ts` - Extended with synopsis_fallback (Boolean, default false) and last_synopsis_attempt_at (Date, default null) in both interface and schema
- `code/src/models/Snapshot.ts` - New model for _snapshots collection; SnapshotFile interface, SnapshotDocument interface, compound unique index on project_id+project_path+snapshot_date

## Decisions Made
- `synopsis_fallback` defaults `false` — existing Update documents are not marked as fallback by default, clean upgrade path
- `last_synopsis_attempt_at` defaults `null` — null unambiguously means "never attempted", distinguishable from an actual Date value
- Snapshot uses `timestamps: { createdAt: 'created_at', updatedAt: false }` — snapshots are immutable point-in-time records; an `updatedAt` would be misleading
- Compound unique index on `(project_id, project_path, snapshot_date)` — required for `findOneAndReplace` with `upsert:true` to work correctly in local-detection utils

## Deviations from Plan

None - plan executed exactly as written. Snapshot.ts had already been created during 07-01 plan execution (discovered as untracked file), so Task 2 was a verification-and-commit rather than a create-from-scratch, but the content matched the plan specification exactly.

## Issues Encountered
- Snapshot.ts was already present as an untracked file from earlier work (07-01 execution). Content matched plan exactly — committed as Task 2 with no changes needed.

## User Setup Required
None - no external service configuration required.

## Next Phase Readiness
- Update model ready for auto-detect job to set synopsis_fallback and last_synopsis_attempt_at on failed synopsis generation
- Snapshot model ready for local-detection utils to upsert daily filesystem snapshots
- TypeScript compiles cleanly — no type errors blocking 07-03 or 07-04 implementation

---
*Phase: 07-cron-jobs-and-automation*
*Completed: 2026-03-18*
