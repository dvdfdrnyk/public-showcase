---
phase: 07-cron-jobs-and-automation
plan: 08
subsystem: ui
tags: [react, tailwind, threadcard, synopsis, retry]

# Dependency graph
requires:
  - phase: 07-cron-jobs-and-automation
    provides: regenerate-synopsis POST route (07-04) with 429/503 error shape

provides:
  - ThreadCard UI retry button for synopsis_fallback threads
  - synopsis_fallback and last_synopsis_attempt_at fields in ThreadData interface

affects:
  - any future plan touching ThreadCard or synopsis display

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "stopPropagation wrapper div around header-area buttons to prevent card expand/collapse"
    - "isRetrying guard + finally block for single-flight async UI actions"

key-files:
  created: []
  modified:
    - code/src/components/ThreadCard.tsx

key-decisions:
  - "Omitted Authorization header from fetch — cookie-based httpOnly auth is automatic; no Bearer token needed (matches all other ThreadCard fetch calls)"

patterns-established:
  - "Retry button placed below synopsis row as sibling div, not in the hover-actions cluster — visible without hover, distinct from edit actions"

requirements-completed: [CRON-02]

# Metrics
duration: 2min
completed: 2026-03-18
---

# Phase 7 Plan 08: Synopsis Retry Button Summary

**ThreadCard gains a visible "Retry synopsis generation" button for synopsis_fallback threads, with spinner, disabled state, and toast-based 429/503 error handling.**

## Performance

- **Duration:** 2 min
- **Started:** 2026-03-18T10:25:30Z
- **Completed:** 2026-03-18T10:27:10Z
- **Tasks:** 1
- **Files modified:** 1

## Accomplishments
- Extended `ThreadData` interface with `synopsis_fallback?: boolean` and `last_synopsis_attempt_at?: string | null`
- Added `isRetrying` state and `handleRetrySynopsis` async handler that calls POST `/api/updates/:threadId/regenerate-synopsis`
- Retry button renders below synopsis row only when `synopsis_fallback === true`; disappears after successful regeneration
- 429 shows `Retry available in Xs` toast; 503/network errors show descriptive error toasts
- 49 existing tests pass, 0 regressions

## Task Commits

Each task was committed atomically:

1. **Task 1: Add synopsis_fallback fields to ThreadData and retry button to ThreadCard** - `6e125bc` (feat)

**Plan metadata:** `(pending)`

## Files Created/Modified
- `code/src/components/ThreadCard.tsx` - Added synopsis_fallback interface fields, isRetrying state, handleRetrySynopsis function, and retry button JSX

## Decisions Made
- Omitted `Authorization: Bearer` header from `handleRetrySynopsis` fetch call — the existing auth system uses httpOnly cookies, and all other `fetch` calls in ThreadCard (handleSaveSynopsis, handlePinToggle, handleSaveBody, handleDeleteThread) do not include any auth header. Cookie auth is sent automatically by the browser.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Removed incorrect Authorization header from fetch call**
- **Found during:** Task 1 (Add retry button)
- **Issue:** Plan specified `headers: { Authorization: \`Bearer ${authToken}\` }` but the component has no `authToken` prop or variable. The app uses httpOnly cookie auth — all other fetch calls in the same file use no auth header.
- **Fix:** Omitted the Authorization header entirely. Cookie is sent automatically.
- **Files modified:** code/src/components/ThreadCard.tsx
- **Verification:** All 49 existing tests pass; no new TypeScript errors introduced
- **Committed in:** 6e125bc (Task 1 commit)

---

**Total deviations:** 1 auto-fixed (1 bug)
**Impact on plan:** Necessary correctness fix — plan had stale auth pattern from a previous auth approach. No scope creep.

## Issues Encountered
- Two pre-existing TypeScript errors in ThreadCard.tsx at `handleSaveSynopsis` and `handlePinToggle` (`ThreadData` not assignable to `Record<string, unknown>`) confirmed pre-existing via `git stash` check. Not introduced by this plan.

## User Setup Required
None - no external service configuration required.

## Next Phase Readiness
- CRON-02 requirement fully satisfied: retry mechanism built in 07-04 (route) and 07-08 (UI trigger)
- Phase 7 (cron-jobs-and-automation) all 8 plans complete

---
*Phase: 07-cron-jobs-and-automation*
*Completed: 2026-03-18*
