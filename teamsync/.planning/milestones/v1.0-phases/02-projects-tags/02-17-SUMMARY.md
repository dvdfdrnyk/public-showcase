---
phase: 02-projects-tags
plan: 17
subsystem: ui
tags: [nextjs, react, mongodb, mongoose, typescript]

# Dependency graph
requires:
  - phase: 02-projects-tags
    provides: ProjectDetailClient (plan 16), ProjectsPageClient with modal architecture, ProjectCard, ProjectRow

provides:
  - Hard-delete endpoint for projects via DELETE /api/projects/[id] using findByIdAndDelete
  - DeleteProjectModal component with contributor list, warning text, and red destructive button
  - Delete button wired into ProjectCard, ProjectRow, ProjectDetailClient, and ProjectsPageClient
  - handleDeleteSuccess removes deleted project from local state without page refresh

affects:
  - Phase 3 (Threads) - projects can now be permanently removed; thread queries should handle missing projects
  - Phase 4 (Activity) - activity logs may reference deleted project IDs

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Delete confirmation modal with contributor list before irreversible action"
    - "onDelete optional callback prop pattern matching onEdit in card/row components"
    - "window.location.href redirect after deletion on detail page (project no longer exists)"
    - "Optimistic list removal via setProjects filter after confirmed API delete"

key-files:
  created:
    - code/src/components/DeleteProjectModal.tsx
  modified:
    - code/src/app/api/projects/[id]/route.ts
    - code/src/components/ProjectCard.tsx
    - code/src/components/ProjectRow.tsx
    - code/src/components/ProjectDetailClient.tsx
    - code/src/components/ProjectsPageClient.tsx

key-decisions:
  - "Detail page passes empty accounts array to DeleteProjectModal — shows 'No contributors' fallback; accounts list not available in SSR detail page props"
  - "window.location.href used for post-delete redirect on detail page rather than router.push — ensures clean page exit after resource deletion"
  - "Delete button uses onDelete? optional prop pattern matching existing onEdit? — callers opt-in, backward-compatible"

patterns-established:
  - "Destructive modal: red-tinted button (bg-red-900 border-red-700), warning text in red-400, Cancel/Escape to close"
  - "handleOpenDeleteModal + handleDeleteSuccess handler pair in page client for delete lifecycle"

requirements-completed:
  - PROJ-05

# Metrics
duration: 3min
completed: 2026-03-14
---

# Phase 2 Plan 17: Project Deletion Summary

**Hard-delete API endpoint, DeleteProjectModal with contributor list, and delete buttons wired into all three project views (grid card, table row, detail page)**

## Performance

- **Duration:** 3 min
- **Started:** 2026-03-14T22:17:50Z
- **Completed:** 2026-03-14T22:20:25Z
- **Tasks:** 2
- **Files modified:** 6

## Accomplishments

- DELETE /api/projects/[id] now hard-deletes via `findByIdAndDelete` instead of archiving
- DeleteProjectModal shows project title, contributor names, irreversibility warning, and red Delete Project button
- Delete button added to ProjectCard (grid/list view) and ProjectRow (table view) via optional `onDelete` prop
- ProjectDetailClient has Delete button in header alongside Edit; redirects to /projects on success
- ProjectsPageClient manages delete modal state and immediately removes deleted project from list

## Task Commits

Each task was committed atomically:

1. **Task 1: Update DELETE endpoint and create DeleteProjectModal** - `fb4811b` (feat)
2. **Task 2: Wire delete button into all project card variants and page client** - `828b93d` (feat)

**Plan metadata:** (docs commit follows)

## Files Created/Modified

- `code/src/app/api/projects/[id]/route.ts` - DELETE handler replaced with findByIdAndDelete, returns `{ deleted: true, id }`
- `code/src/components/DeleteProjectModal.tsx` - New confirmation modal with contributor list, warning, red destructive button, Escape key handler
- `code/src/components/ProjectCard.tsx` - Added `onDelete?` prop and Delete button in Actions section
- `code/src/components/ProjectRow.tsx` - Added `onDelete?` prop and Delete button in hover Actions section
- `code/src/components/ProjectDetailClient.tsx` - Added Delete button in header, deleteModalOpen state, DeleteProjectModal wired with redirect
- `code/src/components/ProjectsPageClient.tsx` - Added deleteModalProject/deleteModalOpen state, handleOpenDeleteModal, handleDeleteSuccess, DeleteProjectModal, onDelete prop on all card/row instances

## Decisions Made

- Detail page passes empty `accounts=[]` to DeleteProjectModal — the SSR detail page does not receive an accounts list, so the "No contributors" fallback is displayed. Acceptable trade-off per plan spec.
- `window.location.href = '/projects'` used for post-delete redirect on detail page rather than `router.push` — the project no longer exists so a full navigation ensures no stale state.
- `onDelete?` optional prop pattern matches existing `onEdit?` — callers opt-in cleanly without breaking existing usage.

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered

None - TypeScript compiled cleanly, build passed with 0 errors on first attempt.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- All project CRUD operations now complete: create, read, edit (PATCH), archive (via modal status), and hard-delete
- Phase 3 (Threads & Replies) can proceed; thread queries referencing deleted projects will return empty results from MongoDB — no orphan cleanup needed at this stage
- PROJ-05 requirement fulfilled

## Self-Check: PASSED

- FOUND: `code/src/components/DeleteProjectModal.tsx`
- FOUND: `code/src/app/api/projects/[id]/route.ts` (uses findByIdAndDelete)
- FOUND: `.planning/phases/02-projects-tags/02-17-SUMMARY.md`
- FOUND: Commit fb4811b (Task 1)
- FOUND: Commit 828b93d (Task 2)

---
*Phase: 02-projects-tags*
*Completed: 2026-03-14*
