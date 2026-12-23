---
phase: 03-threads-and-replies
plan: 15
subsystem: ui, api
tags: [next-js, react, mongodb, mongoose, delete, confirm-dialog]

# Dependency graph
requires:
  - phase: 03-threads-and-replies
    provides: ThreadCard with hover actions, ConfirmDialog component, withAuth HOF pattern
provides:
  - DELETE /api/updates/[threadId] route restricted to thread author (403 for non-authors)
  - Trash icon in ThreadCard hover bar, visible to thread author only
  - ConfirmDialog guard before deletion ("Delete this thread? This cannot be undone.")
  - onDelete prop chain: ThreadCard -> ThreadList (removes thread from state via filter)
affects: [phase-04-activity, phase-06-cron]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Author-only DELETE: user._id.toString() vs thread.author_id?.toString() ?? '' — null author_id (auto-generated threads) returns '' which never matches a real user"
    - "withAuth third-arg pattern: export const DELETE = withAuth(async (_req, context, user) => {...})"
    - "onDelete callback chain: leaf component calls onDelete(id), parent filters state"

key-files:
  created: []
  modified:
    - code/src/app/api/updates/[threadId]/route.ts
    - code/src/components/ThreadCard.tsx
    - code/src/components/ThreadList.tsx

key-decisions:
  - "Hard delete (findByIdAndDelete) with no GridFS attachment cleanup in v1 — acceptable trade-off documented in code comment"
  - "author_id null guard: ?? '' returns empty string ensuring auto-generated threads (null author_id) cannot be deleted by any user"

patterns-established:
  - "withAuth DELETE handlers receive user as third argument (not req.user)"
  - "Destructive actions guarded by ConfirmDialog before API call; onConfirm closes dialog then calls async handler"

requirements-completed: [THRD-01, THRD-07]

# Metrics
duration: 3min
completed: 2026-03-16
---

# Phase 03 Plan 15: Thread Deletion Summary

**DELETE route restricted to thread author + trash icon with ConfirmDialog guard that removes thread from ThreadList state via onDelete callback**

## Performance

- **Duration:** 3 min
- **Started:** 2026-03-16T19:11:23Z
- **Completed:** 2026-03-16T19:14:23Z
- **Tasks:** 2
- **Files modified:** 3

## Accomplishments
- Added `DELETE /api/updates/[threadId]` route using withAuth pattern; returns 403 for non-authors, 404 for missing thread, 200 `{ok:true}` on success
- Trash icon appears in ThreadCard hover bar only when `currentUserId === thread.author_id`; clicking opens ConfirmDialog before deletion
- `handleThreadDeleted` in ThreadList filters the deleted thread from state via `prev.filter((t) => t._id !== threadId)`

## Task Commits

Each task was committed atomically:

1. **Task 1: Add DELETE route handler restricted to thread author** - `4265c7d` (feat)
2. **Task 2: Add trash icon, ConfirmDialog, handleDeleteThread, and onDelete prop** - `e4d688f` (feat)

## Files Created/Modified
- `code/src/app/api/updates/[threadId]/route.ts` - Added DELETE export after existing PATCH handler; author check via user._id (third withAuth arg)
- `code/src/components/ThreadCard.tsx` - Added onDelete prop, showDeleteConfirm state, handleDeleteThread function, trash icon button (author-guarded), delete ConfirmDialog
- `code/src/components/ThreadList.tsx` - Added handleThreadDeleted function (filter by _id), passed onDelete={handleThreadDeleted} to ThreadCard

## Decisions Made
- Hard delete (findByIdAndDelete) with no GridFS attachment cleanup in v1 — comment in code documents the trade-off for future implementors
- author_id null guard: `?? ''` ensures auto-generated threads with null author_id cannot be deleted by any user (empty string never matches a real user ID)
- withAuth DELETE uses `_req` (unused) and `user` as third arg — consistent with all other authenticated handlers in the codebase

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Fixed withAuth handler signature — used user third arg, not req.user**
- **Found during:** Task 1 (DELETE route implementation)
- **Issue:** Plan snippet used `req.user._id` but withAuth injects user as the third argument (not attached to req); TypeScript error TS2339 confirmed
- **Fix:** Changed `async (req, context) =>` to `async (_req, context, user) =>` and used `user._id.toString()`
- **Files modified:** code/src/app/api/updates/[threadId]/route.ts
- **Verification:** `npx tsc --noEmit` — no errors in route.ts after fix
- **Committed in:** 4265c7d (Task 1 commit)

---

**Total deviations:** 1 auto-fixed (Rule 1 bug)
**Impact on plan:** Required fix for correctness — without it the DELETE handler would have thrown a runtime error. No scope creep.

## Issues Encountered
- Pre-existing TypeScript errors in ThreadCard.tsx (ThreadData not assignable to Record<string, unknown>) and gridfs.ts (contentType property) are out of scope for this plan — not caused by plan-15 changes.

## User Setup Required
None - no external service configuration required.

## Next Phase Readiness
- Thread deletion fully wired: route, UI guard, state cleanup
- Phase 03 gap closure plans 03-13 through 03-16 cover remaining items from human verification
- Phase 04 Activity & Heartbeat can proceed once all phase 03 gaps are closed

---
*Phase: 03-threads-and-replies*
*Completed: 2026-03-16*
