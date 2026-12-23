---
phase: 02-projects-tags
plan: "02"
subsystem: api
tags: [next.js, mongoose, mongodb, vitest, mongodb-memory-server, rest-api, projects, tags]

# Dependency graph
requires:
  - phase: 02-projects-tags
    provides: getActivitySortedProjects(), addTagToProject(), getAllTags(), contributors field, Wave 0 stub test files
  - phase: 01-foundation
    provides: withAuth(), connectDB(), Project model, Account model

provides:
  - GET /api/projects — filter by status/search/tags/tracking_mode/contributed_by, sorted by 7-day activity score
  - POST /api/projects — create project, tracking_mode auto-derived from paths presence
  - GET /api/projects/:id — single project lookup
  - PATCH /api/projects/:id — update project metadata
  - DELETE /api/projects/:id — soft archive (status:'archived', document preserved)
  - POST /api/projects/:id/tags — add tag via addTagToProject() (label lock-in enforced)
  - DELETE /api/projects/:id/tags/:slug — remove tag via $pull operator
  - GET /api/tags — aggregate all distinct {slug, label} pairs across all projects

affects:
  - 02-03 (accounts API routes — may follow similar auth patterns)
  - 02-04 onwards (frontend consumes these endpoints)

# Tech tracking
tech-stack:
  added: []
  patterns:
    - withAuth HOF wraps all route handlers — params is a Promise (Next.js 15 async params)
    - returnDocument:'after' in findByIdAndUpdate — avoids deprecated {new:true} option
    - Soft delete pattern — DELETE sets status:'archived', never removes document from DB
    - tracking_mode auto-derivation — body.tracking_mode ?? (body.paths?.length ? 'auto' : 'manual')
    - Tag add delegates to addTagToProject() — label lock-in and slug normalization handled by lib layer
    - $pull operator for tag removal by slug

key-files:
  created:
    - code/src/app/api/projects/route.ts
    - code/src/app/api/projects/route.test.ts
    - code/src/app/api/projects/[id]/route.ts
    - code/src/app/api/projects/[id]/route.test.ts
    - code/src/app/api/projects/[id]/tags/route.ts
    - code/src/app/api/projects/[id]/tags/route.test.ts
    - code/src/app/api/projects/[id]/tags/[slug]/route.ts
    - code/src/app/api/projects/[id]/tags/[slug]/route.test.ts
    - code/src/app/api/tags/route.ts
    - code/src/app/api/tags/route.test.ts
  modified: []

key-decisions:
  - "returnDocument:'after' used instead of deprecated {new:true} in all findByIdAndUpdate calls"
  - "Test fixtures pass proper path objects {path, type, branch} not plain strings — schema requires embedded objects"
  - "All tag operations go through addTagToProject() — no direct array pushes in route handlers"

patterns-established:
  - "Route handlers: always await context.params before destructuring id/slug (Next.js 15 async params)"
  - "Soft delete: PATCH status to 'archived' — never findByIdAndDelete in project routes"
  - "Tag add: always delegate to addTagToProject(id, label) — never construct tag objects manually"
  - "Auth test setup: Account.create with unique email+token per test file to avoid index conflicts"

requirements-completed: [PROJ-01, PROJ-02, PROJ-03, PROJ-04, PROJ-05, PROJ-06, PROJ-07, PROJ-08, TAGS-01, TAGS-02, TAGS-03, TAGS-04, TAGS-05]

# Metrics
duration: 6min
completed: 2026-03-14
---

# Phase 2 Plan 02: Projects and Tags REST API Summary

**5 Next.js route.ts files implementing full project CRUD + tag management, with 20 integration tests using MongoMemoryServer**

## Performance

- **Duration:** 6 min
- **Started:** 2026-03-14T20:40:28Z
- **Completed:** 2026-03-14T20:43:20Z
- **Tasks:** 2
- **Files modified:** 10 (10 created, 0 modified)

## Accomplishments

- Implemented all 5 route.ts files: GET+POST /api/projects, GET+PATCH+DELETE /api/projects/:id, POST /api/projects/:id/tags, DELETE /api/projects/:id/tags/:slug, GET /api/tags
- TDD approach: wrote failing tests (RED), then minimal route implementations (GREEN) — all 20 integration tests pass
- DELETE uses soft archive pattern (status:'archived'), tag operations delegate to addTagToProject() for label lock-in, all routes protected by withAuth

## Task Commits

Each task was committed atomically:

1. **Task 1: Implement GET and POST /api/projects route** - `2ea77e1` (feat)
2. **Task 2: Implement project by-id routes, tag add/remove, and tags list** - `7f877a1` (feat)

_Note: TDD tasks — tests written first (RED confirmed), then implementation (GREEN)_

## Files Created/Modified

- `code/src/app/api/projects/route.ts` — GET (filter/search/sort) + POST (create with tracking_mode derivation)
- `code/src/app/api/projects/route.test.ts` — 7 integration tests (filter, search, sort, POST, auth)
- `code/src/app/api/projects/[id]/route.ts` — GET (single), PATCH (update), DELETE (archive)
- `code/src/app/api/projects/[id]/route.test.ts` — 6 integration tests (GET, PATCH, DELETE, 404s)
- `code/src/app/api/projects/[id]/tags/route.ts` — POST (add tag via addTagToProject)
- `code/src/app/api/projects/[id]/tags/route.test.ts` — 3 integration tests (add, label reuse, missing label 400)
- `code/src/app/api/projects/[id]/tags/[slug]/route.ts` — DELETE (remove tag via $pull)
- `code/src/app/api/projects/[id]/tags/[slug]/route.test.ts` — 2 integration tests (remove tag, 404)
- `code/src/app/api/tags/route.ts` — GET (aggregate all distinct tags via getAllTags)
- `code/src/app/api/tags/route.test.ts` — 2 integration tests (deduplication, empty array)

## Decisions Made

- Used `returnDocument: 'after'` instead of deprecated `{ new: true }` in all `findByIdAndUpdate` calls — eliminates Mongoose deprecation warnings
- Test path fixtures use `{ path: 'src/', type: 'local', branch: null }` objects (not plain strings) since the Project schema requires embedded path objects with required `type` field
- All tag route handlers delegate to `addTagToProject()` — never construct `{ slug, label }` objects manually, ensuring label lock-in is always enforced

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Missing Critical] Fixed deprecated Mongoose option in route implementations**
- **Found during:** Task 2 (after GREEN phase run showed deprecation warnings)
- **Issue:** `{ new: true }` is deprecated in Mongoose — should use `{ returnDocument: 'after' }`
- **Fix:** Replaced all `{ new: true }` with `{ returnDocument: 'after' }` in `[id]/route.ts` and `[id]/tags/[slug]/route.ts`
- **Files modified:** `code/src/app/api/projects/[id]/route.ts`, `code/src/app/api/projects/[id]/tags/[slug]/route.ts`
- **Verification:** Tests still pass, no deprecation warnings in output
- **Committed in:** `7f877a1` (Task 2 commit)

**2. [Rule 1 - Bug] Fixed test path fixture sending string instead of path object**
- **Found during:** Task 1 (GREEN phase test failure)
- **Issue:** Test sent `paths: ['src/']` (string array) but Project schema requires `{ path, type, branch }` objects — caused `ValidationError: Cast to embedded failed`
- **Fix:** Changed test fixture to `paths: [{ path: 'src/', type: 'local', branch: null }]`
- **Files modified:** `code/src/app/api/projects/route.test.ts`
- **Verification:** All 7 Task 1 tests pass
- **Committed in:** `2ea77e1` (Task 1 commit)

---

**Total deviations:** 2 auto-fixed (1 missing critical, 1 bug)
**Impact on plan:** Both auto-fixes necessary for correctness. No scope creep.

## Issues Encountered

None beyond the auto-fixed deviations above.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- All 5 project/tags route files implemented and tested — frontend can consume these endpoints
- Full test suite: 40 passing, 5 todos (remaining Phase 2 account route stubs), 0 failures
- TypeScript clean (tsc --noEmit passes)
- Plans 02-03 onwards (accounts, UI) can now reference these route patterns

## Self-Check: PASSED

All files confirmed on disk:
- `code/src/app/api/projects/route.ts` — FOUND
- `code/src/app/api/projects/[id]/route.ts` — FOUND
- `code/src/app/api/projects/[id]/tags/route.ts` — FOUND
- `code/src/app/api/projects/[id]/tags/[slug]/route.ts` — FOUND
- `code/src/app/api/tags/route.ts` — FOUND

Task commits confirmed: 2ea77e1, 7f877a1

---
*Phase: 02-projects-tags*
*Completed: 2026-03-14*
