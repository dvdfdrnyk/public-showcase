---
phase: 03-threads-and-replies
plan: 14
subsystem: ui
tags: [react, svg, tailwind, css, inline-style]

# Dependency graph
requires:
  - phase: 03-threads-and-replies
    provides: ThreadCard component with pin toggle and body display
provides:
  - ThreadCard thumbtack pin icon (circular head + diagonal shaft + point)
  - Thread body preview with guaranteed line-clamp via inline style
affects: [03-threads-and-replies]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - Inline style for webkit line-clamp guarantees rendering regardless of Tailwind v4 purge
    - SVG thumbtack shape: circle head (cx=8,cy=3), diagonal line/rect shaft, point path

key-files:
  created: []
  modified:
    - code/src/components/ThreadCard.tsx

key-decisions:
  - "Inline style WebkitLineClamp:2 used alongside line-clamp-2 className — inline guarantees rendering, class is progressive enhancement"
  - "Thumbtack SVG: circle cx=8 cy=3 for head, diagonal shaft (line for outline, rect+rotate for filled), point path d=M...L..."

patterns-established:
  - "When Tailwind v4 JIT may purge a utility class needed for visibility, use inline style as the primary guarantee and keep the class as fallback"

requirements-completed: [THRD-07, THRD-10]

# Metrics
duration: 4min
completed: 2026-03-16
---

# Phase 3 Plan 14: ThreadCard Visual Fixes Summary

**Thumbtack pin icon (circular head + diagonal shaft) and guaranteed body preview line-clamp via inline WebkitLineClamp style replacing purge-vulnerable Tailwind class**

## Performance

- **Duration:** 4 min
- **Started:** 2026-03-16T19:31:20Z
- **Completed:** 2026-03-16T19:35:00Z
- **Tasks:** 2
- **Files modified:** 1

## Accomplishments
- Replaced all 3 generic diamond-path pin SVGs with recognizable thumbtack shape (circular head at top-right, diagonal shaft to bottom-left, sharp point)
- Fixed thread body preview invisible in collapsed card by adding explicit inline style with WebkitLineClamp, WebkitBoxOrient, and overflow:hidden
- Verified: 3 occurrences of `circle cx="8" cy="3"`, zero occurrences of old `M7 1l1 3H9` path, 1 WebkitLineClamp match

## Task Commits

Each task was committed atomically:

1. **Task 1: Replace pin SVG with recognizable thumbtack icon** - `136e815` (feat)
2. **Task 2: Fix thread body preview visibility in collapsed card** - `671dba8` (fix)

**Plan metadata:** (docs commit follows)

## Files Created/Modified
- `code/src/components/ThreadCard.tsx` - Thumbtack SVG in 3 locations; body preview with inline line-clamp style

## Decisions Made
- Inline style `WebkitLineClamp: 2` added alongside `line-clamp-2` className — Tailwind v4 JIT may purge `line-clamp-2` at build time when class is not statically present in scanned source; inline style is the guaranteed path
- Thumbtack SVG uses `circle` element for the pin head (not a path arc) — cleaner, more recognizable at 12px
- Filled thumbtack uses `rect` + `rotate(-45)` transform for the shaft; outline uses `line` element — both readable at small size

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered
Pre-existing TypeScript errors in ThreadCard.tsx (lines 139, 158 — `ThreadData` not assignable to `Record<string, unknown>`) and other files (gridfs.ts, ThreadList.tsx) were present before this plan. These are out-of-scope pre-existing issues per deviation rule scope boundary; logged but not fixed.

## User Setup Required
None - no external service configuration required.

## Next Phase Readiness
- ThreadCard now has a recognizable thumbtack pin icon — pin state visually clear at a glance
- Thread body preview guaranteed visible for any non-empty body regardless of Tailwind purge
- Pre-existing TS type errors in `onThreadUpdated` callback signature (Record<string,unknown> vs ThreadData) remain — should be addressed in a dedicated cleanup plan

---
*Phase: 03-threads-and-replies*
*Completed: 2026-03-16*
