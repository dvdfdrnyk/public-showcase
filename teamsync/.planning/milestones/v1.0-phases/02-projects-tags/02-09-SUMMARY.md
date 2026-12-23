---
phase: 02-projects-tags
plan: 09
subsystem: api
tags: [nextjs, mongodb, api-route, filtering]

# Dependency graph
requires:
  - phase: 02-projects-tags
    provides: ProjectsPageClient component and GET /api/projects route
provides:
  - GET /api/projects returns all projects when called with no status param
  - Client isEmpty check uses total project count, not active-only count
  - Polling useEffect fetches all projects, letting client-side filterStatus handle display
affects:
  - ProjectsPageClient archived filter UX
  - Any future code calling GET /api/projects without a status param

# Tech tracking
tech-stack:
  added: []
  patterns: []

key-files:
  created: []
  modified:
    - code/src/app/api/projects/route.ts
    - code/src/components/ProjectsPageClient.tsx

key-decisions:
  - "API default-status removal: GET /api/projects with no params returns all projects; client filterStatus state handles display filtering"
  - "isEmpty represents zero total projects in DB, not zero active — archived-only DBs should not show empty state"

patterns-established: []

requirements-completed:
  - PROJ-04

# Metrics
duration: 2min
completed: 2026-03-14
---

# Phase 2 Plan 09: Archived Projects Filter Fix Summary

**Three-part bug fix making archived project filter work end-to-end: API no longer defaults to active-only, isEmpty uses total project count, and polling fetch carries no hardcoded status param.**

## Performance

- **Duration:** 2 min
- **Started:** 2026-03-15T02:20:29Z
- **Completed:** 2026-03-15T02:22:43Z
- **Tasks:** 2
- **Files modified:** 2

## Accomplishments

- Removed `?? 'active'` default from GET /api/projects so calls with no status param return all projects (active + archived)
- Fixed `isEmpty` to use `projects.length === 0` so the "no projects" empty state is not triggered when active projects are archived
- Confirmed polling fetch at line 96 already uses `/api/projects` with no status param — no change needed there

## Task Commits

Each task was committed atomically:

1. **Task 1: Fix API to not default-filter by status** - `f0f70f8` (fix)
2. **Task 2: Fix isEmpty check and polling fetch** - `25a9106` (fix)

**Plan metadata:** (see final commit below)

## Files Created/Modified

- `code/src/app/api/projects/route.ts` - Removed `?? 'active'` default; filter object now only gets `status` added when the query param is explicitly provided
- `code/src/components/ProjectsPageClient.tsx` - `isEmpty` changed from active-filtered count to total project count; polling fetch already correct

## Decisions Made

- API serves all projects by default; client `filterStatus` state (defaulting to `'active'`) handles what the user sees — aligns data layer with the filter layer
- `isEmpty` correctly represents "no projects in DB at all" rather than "no active projects"

## Deviations from Plan

None - plan executed exactly as written. The polling fetch was already correct (`/api/projects` with no status param), so Fix B in Task 2 was a confirm-only, as the plan anticipated.

## Issues Encountered

None.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- Archived filter is now fully functional end-to-end
- No blockers for subsequent plans

---
*Phase: 02-projects-tags*
*Completed: 2026-03-14*
