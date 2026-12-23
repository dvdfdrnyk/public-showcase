---
phase: 02-projects-tags
plan: "05"
subsystem: ui-components
tags: [next.js, react, tailwind, client-components, forms, modals, tags, combobox]

# Dependency graph
requires:
  - phase: 02-projects-tags
    plan: "02"
    provides: POST /api/projects, PATCH /api/projects/:id, POST /api/projects/:id/tags, DELETE /api/projects/:id/tags/:slug, GET /api/tags
  - phase: 02-projects-tags
    plan: "03"
    provides: ProjectListItem type

provides:
  - TagChip component — reusable tag pill with optional remove; inline bg color (Tailwind v4 purge-safe)
  - TagCombobox component — filter existing tags, create-new slug option, chips with remove
  - ConfirmDialog component — modal overlay, backdrop/Escape dismiss, focus-trap on Cancel
  - ProjectForm component — create/edit form with tracking mode auto-derivation and manual override
  - ProjectModal component — full modal wrapper with archive confirmation wired to API

affects:
  - 02-06 (ProjectsPageClient — will open ProjectModal and pass availableTags)

# Tech tracking
tech-stack:
  added: []
  patterns:
    - Inline style={{ backgroundColor }} for dynamic colors — Tailwind v4 purges dynamic class strings at build time
    - onMouseDown + e.preventDefault() in combobox dropdown to avoid input blur before click fires
    - Escape key via useEffect keydown listener in modal and dialog components
    - Tracking mode auto-derived from paths textarea but can be manually overridden; reset button restores auto-derivation
    - Tag add/remove in edit mode calls API immediately (optimistic update on success); create mode buffers in state

key-files:
  created:
    - code/src/components/TagChip.tsx
    - code/src/components/TagCombobox.tsx
    - code/src/components/ConfirmDialog.tsx
    - code/src/components/ProjectForm.tsx
    - code/src/components/ProjectModal.tsx
  modified: []

key-decisions:
  - "TagCombobox uses onMouseDown+preventDefault in dropdown to prevent input blur before click — avoids dropdown closing before selection registers"
  - "Archive uses PATCH {status:archived} not DELETE — consistent with soft-delete pattern established in Plan 02"
  - "ConfirmDialog focused on Cancel by default — safer UX for destructive actions (archive)"
  - "Tracking mode override reset button restores auto-derivation without full form reset"

# Metrics
duration: 2min
completed: 2026-03-14
---

# Phase 2 Plan 05: Project CRUD Modals and Tag UI Summary

**5 client components: reusable TagChip pill, TagCombobox with create-new option, ConfirmDialog with focus trap, ProjectForm with tracking-mode auto-derivation, ProjectModal with archive confirmation**

## Performance

- **Duration:** 2 min
- **Started:** 2026-03-14T20:56:48Z
- **Completed:** 2026-03-14T20:58:55Z
- **Tasks:** 2
- **Files modified:** 5 (5 created, 0 modified)

## Accomplishments

- Created TagChip: reusable pill with optional × remove button; uses inline `style={{ backgroundColor }}` to avoid Tailwind v4 purge issues
- Created TagCombobox: filters existing tags by label/slug, shows "Create 'slug' tag" option when no exact match, chips with remove; outside-click via containerRef
- Created ConfirmDialog: modal overlay with backdrop click and Escape dismiss; focuses Cancel button on open for safer destructive UX
- Created ProjectForm: full create/edit form with title (required), description, paths (textarea), tracking mode (auto-derived from paths with manual override toggle), TagCombobox integration, archive button in edit mode
- Created ProjectModal: fixed overlay with backdrop/Escape close, renders ProjectForm inside, wires archive action to ConfirmDialog + PATCH status:archived API call

## Task Commits

Each task was committed atomically:

1. **Task 1: TagChip, TagCombobox, and ConfirmDialog** - `40d40af` (feat)
2. **Task 2: ProjectForm and ProjectModal** - `526c5d7` (feat)

## Files Created/Modified

- `code/src/components/TagChip.tsx` — reusable tag pill with optional remove; inline bg color
- `code/src/components/TagCombobox.tsx` — combobox: filter existing, create-new, chips
- `code/src/components/ConfirmDialog.tsx` — reusable confirm overlay with Escape+backdrop dismiss
- `code/src/components/ProjectForm.tsx` — create/edit form: title, description, paths, tracking mode, tags, archive
- `code/src/components/ProjectModal.tsx` — modal wrapper: form, archive confirm dialog, Escape+backdrop close

## Decisions Made

- Used `onMouseDown` + `e.preventDefault()` in TagCombobox dropdown items rather than `onClick` — prevents the input blur event from closing the dropdown before the selection click fires
- Archive operation uses `PATCH { status: 'archived' }` (not DELETE) — consistent with the soft-delete pattern established in Plan 02
- ConfirmDialog focuses Cancel by default on open — safer UX pattern for destructive confirmation dialogs
- Tracking mode "reset" button restores auto-derivation from paths without resetting the entire form

## Deviations from Plan

None — plan executed exactly as written.

## Issues Encountered

None.

## User Setup Required

None — no external service configuration required.

## Next Phase Readiness

- All 5 components compile without TypeScript errors; full Next.js build passes
- ProjectModal ready to be consumed by ProjectsPageClient (Plan 06) — just needs `isOpen`, `mode`, `project`, `availableTags`, `onSuccess`, `onClose` props
- TagChip exported for reuse in project cards/list rows where display-only tags are needed
- Plan 06 should read the `edit` query param on mount to auto-open edit modal (per decision in STATE.md)

## Self-Check: PASSED

All files confirmed on disk:
- `code/src/components/TagChip.tsx` — FOUND
- `code/src/components/TagCombobox.tsx` — FOUND
- `code/src/components/ConfirmDialog.tsx` — FOUND
- `code/src/components/ProjectForm.tsx` — FOUND
- `code/src/components/ProjectModal.tsx` — FOUND

Task commits confirmed: 40d40af, 526c5d7

---
*Phase: 02-projects-tags*
*Completed: 2026-03-14*
