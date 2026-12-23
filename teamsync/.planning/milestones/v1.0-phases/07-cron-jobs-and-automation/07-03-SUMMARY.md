---
phase: 07-cron-jobs-and-automation
plan: 03
subsystem: api
tags: [git, filesystem, anthropic, vitest, tdd, snapshot, cron]

# Dependency graph
requires:
  - phase: 07-01
    provides: Job infrastructure and package setup
  - phase: 07-02
    provides: Snapshot model (created inline as blocking dep)
provides:
  - detectGitChanges() function parsing git log output into FileChange[]
  - detectLocalChanges() function comparing filesystem snapshots
  - generateSynopsis() function calling Anthropic API with graceful null fallback
  - progress-report-guide.md system prompt for Anthropic synopsis generation
  - FileChange interface shared across all detection utilities
affects:
  - 07-04-auto-detect-job (consumes all three utilities)

# Tech tracking
tech-stack:
  added: []
  patterns:
    - TDD red-green cycle with vi.mock for child_process, fs, and @anthropic-ai/sdk
    - Deduplication via Map last-write-wins for git path collisions
    - Snapshot upsert before comparison ensures fresh baseline on every run

key-files:
  created:
    - code/src/jobs/utils/git-detection.ts
    - code/src/jobs/utils/local-detection.ts
    - code/src/jobs/utils/synopsis.ts
    - code/src/jobs/utils/git-detection.test.ts
    - code/src/jobs/utils/local-detection.test.ts
    - code/src/jobs/utils/synopsis.test.ts
    - code/progress-report-guide.md
    - code/src/models/Snapshot.ts
  modified: []

key-decisions:
  - "Use class-based vi.mock for @anthropic-ai/sdk so `new Anthropic()` works after mockClear() — factory function mock breaks when clearAllMocks/reset is called between tests"
  - "mockClear() instead of mockReset() for shared mockCreate fn — preserves mock identity without resetting queued return values"
  - "Snapshot model created inline as Rule 3 deviation — plan 07-02 artifact was missing and blocks local-detection"

patterns-established:
  - "Anthropic SDK mocked as class with stable mockCreate fn reference — reusable pattern for other AI utility tests"
  - "detectGitChanges() silently returns [] on execSync failure — no error propagation from subprocess"
  - "generateSynopsis() always returns null on error — AI utilities must degrade gracefully"

requirements-completed: [CRON-01, CRON-02]

# Metrics
duration: 5min
completed: 2026-03-18
---

# Phase 07 Plan 03: Core Detection Utilities Summary

**Three auto-detect job utilities: git log parser with Account email mapping, local filesystem snapshot diff, and Anthropic synopsis generation with graceful null fallback**

## Performance

- **Duration:** 5 min
- **Started:** 2026-03-18T10:05:51Z
- **Completed:** 2026-03-18T10:11:11Z
- **Tasks:** 3
- **Files modified:** 8 (including Snapshot model created as deviation)

## Accomplishments
- `detectGitChanges()` parses `git log --name-status` output, maps author emails to Account `_id`s via `Account.find()`, and deduplicates changes by path
- `detectLocalChanges()` walks a directory tree, compares mtime against yesterday's Snapshot document, upserts today's snapshot, and returns typed `FileChange[]`
- `generateSynopsis()` calls Anthropic `claude-sonnet-4-20250514` with `progress-report-guide.md` as system prompt, returns `null` on any error without re-throwing
- `progress-report-guide.md` written with per-contributor section format, 200-word limit guidance, and output rules

## Task Commits

Each task was committed atomically:

1. **Task 1: Git change detection utility** - `09249dc` (feat)
2. **Task 2: Local snapshot detection utility** - `1669843` (feat)
3. **Task 3: Synopsis generation utility + progress-report-guide.md** - `2cefe0f` (feat)

## Files Created/Modified
- `code/src/jobs/utils/git-detection.ts` - `detectGitChanges()` + `FileChange` interface
- `code/src/jobs/utils/git-detection.test.ts` - 5 tests covering parse and email mapping
- `code/src/jobs/utils/local-detection.ts` - `detectLocalChanges()` with walkDir and snapshot upsert
- `code/src/jobs/utils/local-detection.test.ts` - 4 tests covering added/modified/deleted/no-snapshot cases
- `code/src/jobs/utils/synopsis.ts` - `generateSynopsis()` with null-safe Anthropic call
- `code/src/jobs/utils/synopsis.test.ts` - 3 tests covering error, success, and prompt content
- `code/progress-report-guide.md` - Anthropic system prompt for synopsis generation
- `code/src/models/Snapshot.ts` - Snapshot Mongoose model with compound unique index (deviation)

## Decisions Made
- Used a class-based `vi.mock` for `@anthropic-ai/sdk` rather than a factory function mock. A factory returns a new object on each instantiation, but after `clearAllMocks()` the constructor loses its implementation. A class mock keeps `mockCreate` stable across test runs.
- `mockClear()` instead of `mockReset()` in `beforeEach` for the shared `mockCreate` function — `mockReset` removes queued return values but also the mock function's connection to the class instance, causing tests to fail.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Created missing Snapshot model from plan 07-02**
- **Found during:** Pre-execution check (before Task 1)
- **Issue:** `code/src/models/Snapshot.ts` was listed as a dependency (created in plan 07-02) but did not exist. `local-detection.ts` imports from it — plan would fail without it.
- **Fix:** Created `code/src/models/Snapshot.ts` with `SnapshotFile`, `SnapshotDocument` interfaces and compound unique index `{ project_id, project_path, snapshot_date }`
- **Files modified:** `code/src/models/Snapshot.ts` (new)
- **Verification:** TypeScript compiles cleanly; local-detection tests import it successfully
- **Committed in:** `09249dc` (Task 1 commit)

**2. [Rule 1 - Bug] Fixed implicit `any` TypeScript error in local-detection.ts**
- **Found during:** Post-Task-3 TypeScript check
- **Issue:** `prevSnapshot.files.map((f) => ...)` — `.lean()` returns `any[]`, causing TS7006 implicit any error
- **Fix:** Added explicit type annotation `(f: SnapshotFile)` to the map parameter
- **Files modified:** `code/src/jobs/utils/local-detection.ts`
- **Verification:** `npx tsc --noEmit | grep jobs/utils` produces no output
- **Committed in:** `2cefe0f` (Task 3 commit)

---

**Total deviations:** 2 auto-fixed (1 blocking, 1 bug)
**Impact on plan:** Both fixes necessary for build correctness. No scope creep.

## Issues Encountered
- Vitest mock for `@anthropic-ai/sdk` required class syntax instead of factory function — factory-based mocks break when `vi.clearAllMocks()` or `vi.mockReset()` is called between tests because the constructor loses its implementation. Switched to stable class mock with shared `mockCreate` fn reference.

## Next Phase Readiness
- All three utilities ready for consumption by `07-04-auto-detect-job`
- `FileChange` interface exported from `git-detection.ts` is the canonical shared type
- `generateSynopsis()` degrades gracefully when `ANTHROPIC_API_KEY` is unset — no blocking dependency on API availability

---
*Phase: 07-cron-jobs-and-automation*
*Completed: 2026-03-18*
