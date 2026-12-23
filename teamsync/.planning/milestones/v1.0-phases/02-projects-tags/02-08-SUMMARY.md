---
phase: 02-projects-tags
plan: 08
subsystem: ui
tags: [react, next.js, localstorage, useRouter, useState]

# Dependency graph
requires:
  - phase: 02-projects-tags
    provides: ProjectsPageClient, ProjectCard, ProjectRow, AccountListItem with working_on_today
provides:
  - No-flash view mode persistence via lazy useState initializer in ProjectsPageClient and ProjectListClient
  - URL cleanup on modal close via router.replace('/projects')
  - Correct active worker avatars using account.working_on_today instead of project.active_workers
affects: [03-threads-replies, 04-activity-heartbeat]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Lazy useState initializer for localStorage reads — synchronous on first render, no two-render flash"
    - "useRouter().replace() for query param cleanup on modal close"
    - "Account-side working_on_today for project membership — never project.active_workers"

key-files:
  created: []
  modified:
    - code/src/components/ProjectsPageClient.tsx
    - code/src/components/ProjectListClient.tsx
    - code/src/components/ProjectCard.tsx
    - code/src/components/ProjectRow.tsx

key-decisions:
  - "Lazy useState initializer reads localStorage synchronously — eliminates grid flash without needing SSR guard useEffect"
  - "router.replace('/projects') on modal close — strips ?edit= param so back navigation is clean"
  - "Active workers filtered from account.working_on_today (live state) not project.active_workers (stale DB field never updated by today toggle)"

patterns-established:
  - "View mode persistence: always use lazy initializer, never post-mount useEffect"
  - "working_on_today is the authoritative source for who is working on a project today"

requirements-completed: [PROJ-02, ACCT-02]

# Metrics
duration: 1min
completed: 2026-03-15
---

# Phase 2 Plan 08: Bug Fix Batch — View Mode Flash, Modal URL, Active Workers Summary

**Three isolated one-file bug fixes: localStorage flash eliminated via lazy useState initializer, ?edit= URL cleaned up on modal close via router.replace, and active worker avatars fixed by reading account.working_on_today instead of project.active_workers**

## Performance

- **Duration:** 1 min
- **Started:** 2026-03-15T01:52:53Z
- **Completed:** 2026-03-15T01:54:19Z
- **Tasks:** 3
- **Files modified:** 4

## Accomplishments
- View mode no longer flashes grid on page load — lazy initializer reads localStorage synchronously on first render
- Edit modal close now strips `?edit=` from URL — `router.replace('/projects')` called in `onClose` handler
- Active worker avatar chips now appear on ProjectCard and ProjectRow — switched filter predicate from `project.active_workers.includes(a._id)` to `a.working_on_today.includes(project._id)`

## Task Commits

Each task was committed atomically:

1. **Task 1: Fix view mode flash in ProjectsPageClient and ProjectListClient** - `5b9c295` (fix)
2. **Task 2: Fix edit modal URL cleanup on close in ProjectsPageClient** - `9c1f7d5` (fix)
3. **Task 3: Fix active worker filter in ProjectCard and ProjectRow** - `2103a4f` (fix)

## Files Created/Modified
- `code/src/components/ProjectsPageClient.tsx` - Lazy initializer for viewMode, useRouter import, router.replace in onClose
- `code/src/components/ProjectListClient.tsx` - Lazy initializer for viewMode, removed redundant post-mount useEffect
- `code/src/components/ProjectCard.tsx` - activeWorkers filter now uses a.working_on_today.includes(project._id)
- `code/src/components/ProjectRow.tsx` - Same activeWorkers filter fix as ProjectCard

## Decisions Made
- Used lazy useState initializer (`useState(() => {...})`) rather than a post-mount useEffect — this is the canonical React pattern for synchronous first-render reads; no SSR issue because the `typeof window === 'undefined'` guard returns 'grid' on server
- `router.replace` rather than `router.push` — replaces history entry so back-button doesn't return to the modal URL
- Filter reads from `account.working_on_today` array (written by the today toggle PUT endpoint) rather than `project.active_workers` (a stale DB field that the today toggle never updates per spec)

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered

None.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness
- All three UAT-identified bugs in the projects list view are resolved
- Phase 2 gap closure complete — ready to proceed to Phase 3 (Threads & Replies)

## Self-Check: PASSED

- FOUND: .planning/phases/02-projects-tags/02-08-SUMMARY.md
- FOUND: code/src/components/ProjectsPageClient.tsx
- FOUND: code/src/components/ProjectListClient.tsx
- FOUND: code/src/components/ProjectCard.tsx
- FOUND: code/src/components/ProjectRow.tsx
- FOUND commit 5b9c295 (Task 1 — view mode lazy initializer)
- FOUND commit 9c1f7d5 (Task 2 — modal URL cleanup)
- FOUND commit 2103a4f (Task 3 — active worker filter)

---
*Phase: 02-projects-tags*
*Completed: 2026-03-15*
