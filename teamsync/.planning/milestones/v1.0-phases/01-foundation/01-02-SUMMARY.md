---
phase: 01-foundation
plan: "02"
subsystem: database
tags: [mongoose, mongodb, typescript, models, indexes, tdd]

# Dependency graph
requires:
  - phase: 01-foundation-01-01
    provides: Next.js project scaffold, TypeScript config, vitest setup, path aliases
provides:
  - MongoDB connection singleton (connectDB) with global cache
  - Account model with email/token unique indexes and notification_preferences
  - Project model with embedded tags, tracking_mode enum, and 3 indexes
  - Update (thread) model with authorship.origin (immutable), replies subdoc, 4 indexes
  - ActivityLog model with composite intensity field, 2 indexes
  - Notification model with 5 indexes including 90-day TTL
  - Barrel export src/models/index.ts for all 5 models and Document types
affects:
  - 02-projects-tags
  - 03-threads-replies
  - 04-activity-heartbeat
  - 05-notifications-inbox
  - 06-cron-jobs

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Mongoose model guard: mongoose.models.ModelName ?? mongoose.model<TDoc>('ModelName', schema)"
    - "Global cache pattern for connectDB: global.mongoose.conn/promise"
    - "Inline index declarations on schema object (not createIndexes scripts)"
    - "TypeScript Document interface per model: export interface XDocument extends Document"
    - "Barrel export pattern: src/models/index.ts re-exports all models and Document types"

key-files:
  created:
    - src/lib/db.ts
    - src/lib/db.test.ts
    - src/models/Account.ts
    - src/models/Project.ts
    - src/models/Update.ts
    - src/models/ActivityLog.ts
    - src/models/Notification.ts
    - src/models/index.ts
    - src/models/index.test.ts
  modified: []

key-decisions:
  - "connectDB checks MONGODB_URI at call time (not module load) to allow dynamic import in tests with MongoMemoryServer"
  - "authorship.origin declared immutable in Mongoose schema — enforces at ODM layer not just app logic"
  - "Notification TTL set to 7776000 seconds (90 days) via MongoDB index expireAfterSeconds"
  - "ActivityLog has no timestamps (no created_at/updated_at) — only date string field as spec requires"

patterns-established:
  - "Model guard: mongoose.models.X ?? mongoose.model<XDoc>('X', schema) prevents OverwriteModelError"
  - "All 5 models follow same structure: interface extends Document, Schema, index declarations, model guard, default export"
  - "Test files use explicit type casts on schema.indexes() to satisfy strict TypeScript"

requirements-completed: [FOUND-02, FOUND-03, FOUND-04]

# Metrics
duration: 5min
completed: 2026-03-14
---

# Phase 1 Plan 02: MongoDB Models Summary

**MongoDB connection singleton and all 5 Mongoose models (Account, Project, Update, ActivityLog, Notification) with complete production schemas, TypeScript Document types, and all 12 inline index declarations including 90-day TTL on Notification**

## Performance

- **Duration:** 5 min
- **Started:** 2026-03-14T19:07:46Z
- **Completed:** 2026-03-14T19:12:00Z
- **Tasks:** 2
- **Files modified:** 9

## Accomplishments

- `connectDB()` singleton with global cache survives Next.js hot-reloads and returns same connection on repeat calls
- All 5 Mongoose models created with complete production schemas matching TEAM-SYNC.md §3 — zero fields omitted (strict mode means missing fields = silent data loss)
- All 12 indexes from TEAM-SYNC.md §4 declared inline, including 5-index Notification setup with TTL auto-expiry at 90 days
- Full TDD cycle: RED tests written first, then GREEN implementation for both db.ts and models/index.ts
- TypeScript clean (no errors), all 8 tests pass

## Task Commits

Each task was committed atomically:

1. **Task 1: Create MongoDB connection singleton** - `68a02f0` (feat)
2. **Task 2: Create all 5 Mongoose models and barrel export** - `c8b6331` (feat)

**Plan metadata:** _(docs commit follows)_

_Note: TDD tasks committed after GREEN phase. Type fix for test callbacks included in task 2 commit._

## Files Created/Modified

- `code/src/lib/db.ts` - MongoDB connection singleton with global cache and MONGODB_URI guard
- `code/src/lib/db.test.ts` - Tests: returns connection, reuses cache (uses MongoMemoryServer)
- `code/src/models/Account.ts` - Account model: name, email, token, notification_preferences, unread_count; unique indexes on email and token
- `code/src/models/Project.ts` - Project model: title, tags[{slug,label}], tracking_mode enum, paths, active_workers; 3 indexes
- `code/src/models/Update.ts` - Update (thread) model: authorship (origin immutable), synopsis_history, file_changes, replies subdoc with attachments; 4 indexes
- `code/src/models/ActivityLog.ts` - ActivityLog model: total_changes, intensity (0-4), manual/auto/reply counts; 2 indexes; no timestamps
- `code/src/models/Notification.ts` - Notification model: recipient_id, type enum, read/dismissed, TTL index (7776000s); 5 indexes total
- `code/src/models/index.ts` - Barrel export: all 5 models + 5 Document types
- `code/src/models/index.test.ts` - Tests: import checks, index presence checks for all 5 models

## Decisions Made

- **connectDB checks MONGODB_URI at call time** (not module load-time): The plan's original code throws at module eval, but that approach is incompatible with the dynamic import pattern used in tests (where `MONGODB_URI` is set in `beforeAll` before the import). Moving the check inside `connectDB()` preserves the guard semantics while making the module importable before the env var is set.
- **`authorship.origin` declared `immutable: true` in Mongoose schema**: Enforces the spec's requirement at the ODM layer, not just documentation.
- **ActivityLog has `timestamps: false`**: The spec for `activity_logs` has no `created_at`/`updated_at` fields — only a `date` string. No automatic timestamps added.
- **Notification `timestamps: { createdAt: 'created_at', updatedAt: false }`**: Notification docs have `created_at` but no `updated_at` per spec.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Fixed implicit `any` TypeScript errors in test callbacks**
- **Found during:** Task 2 (TypeScript check after model tests passed)
- **Issue:** `schema.indexes()` return type is untyped in the Mongoose typings, causing all arrow function parameters in `.find()` and `.some()` callbacks to be implicitly `any`, which fails strict TypeScript
- **Fix:** Added explicit type cast `as [Record<string, unknown>, Record<string, unknown>][]` to each `schema.indexes()` call in `index.test.ts`
- **Files modified:** `code/src/models/index.test.ts`
- **Verification:** `npx tsc --noEmit` exits clean, all 8 tests still pass
- **Committed in:** `c8b6331` (Task 2 commit)

---

**Total deviations:** 1 auto-fixed (Rule 1 - type correctness)
**Impact on plan:** Fix was necessary for TypeScript compliance. No scope change. Tests remain 100% passing.

## Issues Encountered

None — plan executed cleanly. Both TDD cycles (RED → GREEN) proceeded as expected.

## User Setup Required

**External services require manual configuration before running the app.**

MongoDB Atlas is required for the production database connection:

1. Create a free M0 cluster at cloud.mongodb.com
2. Create a database user (Database Access > Add New Database User)
3. Allow network access from your IP (Network Access > Add IP Address)
4. Copy the connection string from Connect > Drivers
5. Add `MONGODB_URI=<your-connection-string>` to `code/.env.local`

Tests run against MongoMemoryServer and do NOT require Atlas — only the running app does.

## Next Phase Readiness

- All models are importable from `@/models` — ready for use in API routes
- `connectDB()` ready to call at the top of each API route handler
- Model guard pattern prevents OverwriteModelError during Next.js hot-reloads
- No blockers for Phase 2 (Projects & Tags API routes)

---
*Phase: 01-foundation*
*Completed: 2026-03-14*

## Self-Check: PASSED

All declared files exist on disk. Both task commits (`68a02f0`, `c8b6331`) verified in git log.
