---
phase: 08-markdown-project-import
plan: "03"
subsystem: ui
tags: [markdown, documentation, project-import]

# Dependency graph
requires:
  - phase: 08-markdown-project-import
    provides: CONTEXT.md with canonical section names, positional fallback rules, and parser behaviour
provides:
  - Static team documentation for the .md project-import format at code/project-import-guide.md
affects: []

# Tech tracking
tech-stack:
  added: []
  patterns: []

key-files:
  created:
    - code/project-import-guide.md
  modified: []

key-decisions: []

patterns-established: []

requirements-completed: [MIMP-01]

# Metrics
duration: 1min
completed: 2026-03-18
---

# Phase 8 Plan 03: project-import-guide.md Summary

**Static team documentation for the .md project-import format: canonical section aliases, tag/path formats, positional fallback, and full worked example**

## Performance

- **Duration:** 1 min
- **Started:** 2026-03-18T21:31:41Z
- **Completed:** 2026-03-18T21:32:30Z
- **Tasks:** 1
- **Files modified:** 1

## Accomplishments

- Created `code/project-import-guide.md` alongside `progress-report-guide.md`
- Documented all canonical section heading aliases (Tags/Labels/Categories, Paths/Files/Directories/Locations, Description/Overview/About/Summary, Body/Details/Notes/Context/Background) with examples
- Explained comma-separated and bullet tag formats, plain-line and bullet path formats
- Documented positional fallback behaviour (1st unnamed section → description, 2nd → body, 3rd+ appended)
- Clearly stated that Tags and Paths are never populated by positional fallback — name required
- Included complete worked example using all five fields (title, description, body, tags, paths)

## Task Commits

Each task was committed atomically:

1. **Task 1: Create `code/project-import-guide.md`** - `9f568f8` (docs)

## Files Created/Modified

- `code/project-import-guide.md` — Team-facing documentation for the `.md` import format used in the New Project modal

## Decisions Made

None - followed plan as specified. File content was provided verbatim in the plan.

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered

None.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- Guide is a static file; no runtime dependency
- Parallel to plan 08-02 (no shared files) — both can be complete before 08-04 integrates the UI
- 08-04 (UI integration) can now reference this guide for correct import behaviour

---
*Phase: 08-markdown-project-import*
*Completed: 2026-03-18*

## Self-Check: PASSED

- FOUND: code/project-import-guide.md
- FOUND: .planning/phases/08-markdown-project-import/08-03-SUMMARY.md
- FOUND: commit 9f568f8
