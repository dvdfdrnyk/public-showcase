---
phase: 02-projects-tags
plan: "01"
subsystem: database
tags: [mongoose, mongodb, vitest, mongodb-memory-server, aggregation, tags, projects]

# Dependency graph
requires:
  - phase: 01-foundation
    provides: connectDB(), withAuth(), Account model, Project model (base schema)
provides:
  - contributors field + index on Project schema
  - normalizeTagSlug(), addTagToProject(), getAllTags() in src/lib/tags.ts
  - getActivitySortedProjects() aggregation helper in src/lib/projects.ts
  - 8 Wave 0 stub test files for all Phase 2 API routes
affects:
  - 02-02 (projects API routes consume getActivitySortedProjects, addTagToProject)
  - 02-03 (tags API routes consume getAllTags, addTagToProject)
  - 02-04 (accounts API routes — stubs created)

# Tech tracking
tech-stack:
  added: []
  patterns:
    - TDD Red-Green with MongoMemoryServer for integration testing
    - Tag normalization via normalizeTagSlug (lowercase, trim, spaces→hyphens, strip non-alnum)
    - addTagToProject uses $addToSet for idempotent tag add with label lock-in via findOne query
    - Activity score = total_changes*1 + manual_updates_count*3 + reply_count*1.5 over last 7 days
    - Wave 0 stubs use test.todo() — no imports, no route handler references, compilation-safe

key-files:
  created:
    - code/src/lib/tags.ts
    - code/src/lib/tags.test.ts
    - code/src/lib/projects.ts
    - code/src/lib/projects.test.ts
    - code/src/app/api/projects/route.test.ts
    - code/src/app/api/projects/[id]/route.test.ts
    - code/src/app/api/projects/[id]/tags/route.test.ts
    - code/src/app/api/projects/[id]/tags/[slug]/route.test.ts
    - code/src/app/api/tags/route.test.ts
    - code/src/app/api/accounts/route.test.ts
    - code/src/app/api/accounts/[id]/route.test.ts
    - code/src/app/api/accounts/[id]/today/route.test.ts
  modified:
    - code/src/models/Project.ts

key-decisions:
  - "normalizeTagSlug strips all non-alphanumeric non-hyphen characters after lowercasing and space-to-hyphen conversion"
  - "addTagToProject locks in label from first project that owns the slug — subsequent projects inherit that casing"
  - "Wave 0 stub files use test.todo() not empty test() blocks to ensure they appear as skipped not passing"
  - "getActivitySortedProjects uses $lookup pipeline (not $unwind) to avoid fanout on projects with multiple logs"

patterns-established:
  - "Tag normalization: always call normalizeTagSlug() before any slug comparison or storage"
  - "Tag label lock-in: addTagToProject() is the only correct way to add tags — never push directly to project.tags"
  - "Activity aggregation: $lookup from activity_logs collection with date string >= sevenDaysAgoStr filter"
  - "Test stubs: import { describe, test } from 'vitest' only — no handler imports until route exists"

requirements-completed: [PROJ-07, PROJ-08, TAGS-02, TAGS-03, TAGS-05]

# Metrics
duration: 3min
completed: 2026-03-14
---

# Phase 2 Plan 01: Schema Migration and Business Logic Layer Summary

**MongoDB Project schema extended with contributors field, tags.ts and projects.ts lib layer implemented with full TDD, and 8 Wave 0 stub test files scaffolded for all Phase 2 API routes**

## Performance

- **Duration:** 3 min
- **Started:** 2026-03-14T20:34:33Z
- **Completed:** 2026-03-14T20:37:30Z
- **Tasks:** 2
- **Files modified:** 13 (1 modified, 12 created)

## Accomplishments

- Added `contributors: ObjectId[]` field and index to Project schema — downstream plans can now track who worked on each project
- Implemented tags.ts with normalizeTagSlug, addTagToProject (slug label lock-in pattern), and getAllTags (aggregate across all projects)
- Implemented projects.ts with getActivitySortedProjects using weighted 7-day activity score ($lookup aggregation pipeline)
- Created 8 Wave 0 stub test files covering all 16 Phase 2 requirements using test.todo() — full suite runs clean with 20 passing / 20 todos

## Task Commits

Each task was committed atomically:

1. **Task 1: Add contributors field to Project schema and implement tags.ts lib** - `f9eaec7` (feat)
2. **Task 2: Implement projects.ts lib and create all Wave 0 test stubs** - `3ea08e9` (feat)

_Note: TDD tasks — tests written first (RED confirmed), then implementation (GREEN)_

## Files Created/Modified

- `code/src/models/Project.ts` — Added contributors field + index({ contributors: 1 })
- `code/src/lib/tags.ts` — normalizeTagSlug(), addTagToProject(), getAllTags() exports
- `code/src/lib/tags.test.ts` — 6 integration tests (3 normalizeTagSlug, 2 addTagToProject, 1 getAllTags)
- `code/src/lib/projects.ts` — getActivitySortedProjects() with MongoDB aggregation
- `code/src/lib/projects.test.ts` — 3 integration tests (sort order, inclusion of zero-score, filter)
- `code/src/app/api/projects/route.test.ts` — Wave 0 stub (6 todos)
- `code/src/app/api/projects/[id]/route.test.ts` — Wave 0 stub (3 todos)
- `code/src/app/api/projects/[id]/tags/route.test.ts` — Wave 0 stub (2 todos)
- `code/src/app/api/projects/[id]/tags/[slug]/route.test.ts` — Wave 0 stub (2 todos)
- `code/src/app/api/tags/route.test.ts` — Wave 0 stub (2 todos)
- `code/src/app/api/accounts/route.test.ts` — Wave 0 stub (1 todo)
- `code/src/app/api/accounts/[id]/route.test.ts` — Wave 0 stub (2 todos)
- `code/src/app/api/accounts/[id]/today/route.test.ts` — Wave 0 stub (2 todos)

## Decisions Made

- normalizeTagSlug strips all non-alphanumeric, non-hyphen characters after lowercasing and space→hyphen conversion (e.g. 'Special@#Chars!' → 'specialchars')
- addTagToProject uses Project.findOne with positional $ operator to lock in label from first project that owns the slug
- Wave 0 stub files use test.todo() not empty test() — ensures they show as skipped in vitest, not vacuously passing
- getActivitySortedProjects uses $lookup pipeline rather than $unwind to avoid document fanout

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered

None.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- tags.ts and projects.ts lib layer is fully implemented and tested — Plans 02-02 through 02-05 can import these functions
- Wave 0 stub test files exist for all API routes — future plans will fill in the test bodies
- Project schema has contributors field and index — ready for use in activity tracking
- Full test suite is clean (20 passing, 20 todos, 0 failures)

## Self-Check: PASSED

All files confirmed on disk. All task commits confirmed in git log.

---
*Phase: 02-projects-tags*
*Completed: 2026-03-14*
