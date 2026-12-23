---
phase: 02-projects-tags
plan: 15
subsystem: ui
tags: [react, typescript, nextjs, tags, project-form]

# Dependency graph
requires:
  - phase: 02-projects-tags
    provides: ProjectForm with tag combobox; tag add/remove API calls in edit branch
provides:
  - onSuccess called with merged tag data (selectedTags) after tag API calls complete in edit mode
affects: [ProjectsPageClient, project card rendering]

# Tech tracking
tech-stack:
  added: []
  patterns: ["Merge client state into API response before passing to parent callback — avoids stale data when API response omits changes applied via secondary calls"]

key-files:
  created: []
  modified:
    - code/src/components/ProjectForm.tsx

key-decisions:
  - "ProjectForm edit branch calls onSuccess with { ...updated, tags: selectedTags } so parent receives current tag state without page refresh — PATCH response omits tag changes applied via separate tag endpoints"

patterns-established:
  - "When secondary API calls apply changes not reflected in the primary response, merge client state into the response before firing callbacks"

requirements-completed:
  - TAGS-01
  - TAGS-02
  - PROJ-05

# Metrics
duration: 4min
completed: 2026-03-14
---

# Phase 2 Plan 15: Fix Edit-Mode Tag Staleness in ProjectForm Summary

**ProjectForm edit branch now calls onSuccess with merged selectedTags so project cards reflect tag changes immediately without page refresh**

## Performance

- **Duration:** 4 min
- **Started:** 2026-03-15T03:34:07Z
- **Completed:** 2026-03-15T03:38:00Z
- **Tasks:** 1
- **Files modified:** 1

## Accomplishments

- Fixed stale tag display after editing a project: parent component now receives current selectedTags state immediately after save
- Added `return` after `onSuccess(updatedWithTags)` to prevent double-call of the callback (edit path returns early, create path unchanged)
- TypeScript build passes with 0 errors; no behavioral change to create mode

## Task Commits

Each task was committed atomically:

1. **Task 1: Merge selectedTags into the updated project before calling onSuccess** - `2b8aac8` (fix)

**Plan metadata:** (docs commit follows)

## Files Created/Modified

- `code/src/components/ProjectForm.tsx` - Added `updatedWithTags` construction merging selectedTags into PATCH response; call onSuccess with merged object in edit branch; early return prevents double-call

## Decisions Made

- Merge `selectedTags` (client state) into the PATCH response rather than re-fetching the project — simpler, immediate, and the client already has the authoritative desired state after the tag API calls resolve

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered

None.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- Tag staleness gap (from phase 2 UAT) is now closed
- Project cards reflect tag changes immediately on save — no page refresh needed
- All phase 02 gap-closure plans complete

---
*Phase: 02-projects-tags*
*Completed: 2026-03-14*
