---
phase: 03-threads-and-replies
plan: 11
subsystem: api
tags: [mongoose, mongodb, timestamps, pin, sort-order]

requires:
  - phase: 03-threads-and-replies
    provides: "Update model with timestamps schema config and pin PATCH route"

provides:
  - "Pin/unpin PATCH route that does not mutate updated_at when toggling is_pinned"

affects:
  - thread-list sort order
  - THRD-07 gap closure

tech-stack:
  added: []
  patterns:
    - "Mongoose query-level timestamps:false to suppress auto-timestamp for specific write operations"

key-files:
  created: []
  modified:
    - "code/src/app/api/updates/[threadId]/route.ts"

key-decisions:
  - "Use query-level timestamps:false in findByIdAndUpdate rather than schema-level change — isolates suppression to pin toggle only, all other writes still auto-timestamp"

patterns-established:
  - "timestamps: false in findByIdAndUpdate options: suppress Mongoose auto-timestamp on a per-query basis without disabling it schema-wide"

requirements-completed: [THRD-07]

duration: 3min
completed: 2026-03-16
---

# Phase 3 Plan 11: Pin/Unpin Sort-Order Restoration Summary

**Mongoose query-level `timestamps: false` on the pin PATCH route prevents `updated_at` mutation when toggling `is_pinned`, restoring correct sort-order after unpin (THRD-07 sub-issue 3)**

## Performance

- **Duration:** 3 min
- **Started:** 2026-03-16T17:30:00Z
- **Completed:** 2026-03-16T17:33:00Z
- **Tasks:** 1
- **Files modified:** 1

## Accomplishments

- Added `timestamps: false` to the `findByIdAndUpdate` options in the pin PATCH route so Mongoose does not auto-set `updated_at` when toggling `is_pinned`
- Pinning a thread no longer gives it a current timestamp, so unpinning it returns it to its correct position in the `updated_at DESC` sort among non-pinned threads
- No other code changed — import list, withAuth wrapper, 404 check, and response shape are all unchanged

## Task Commits

Each task was committed atomically:

1. **Task 1: Add timestamps:false to pin PATCH route's findByIdAndUpdate call** - `40bf40d` (fix)

**Plan metadata:** (docs commit follows)

## Files Created/Modified

- `code/src/app/api/updates/[threadId]/route.ts` - Added `timestamps: false` to `findByIdAndUpdate` options object

## Decisions Made

- Used query-level `timestamps: false` rather than disabling timestamps at the schema level — the schema-level change would suppress auto-timestamping for ALL writes (synopsis edits, reply additions, etc.), which would be wrong. Query-level suppression is scoped to this one operation only.

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered

Pre-existing TypeScript errors exist in unrelated files (`files/[fileId]/route.ts`, `MarkdownRenderer.tsx`, `ThreadCard.tsx`, `ThreadList.tsx`, `gridfs.ts`) — these are out of scope for this plan (scope boundary: only changes caused by this plan's edits). Zero new errors introduced.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- THRD-07 sub-issue 3 (sort-order restoration) is resolved
- THRD-07 sub-issues 1 (pin toast) and 2 (pin icon style) are addressed in Plan 03-12 (ThreadCard UI changes)
- Remaining gap-closure plans (03-09, 03-10, 03-12) can proceed independently

---
*Phase: 03-threads-and-replies*
*Completed: 2026-03-16*
