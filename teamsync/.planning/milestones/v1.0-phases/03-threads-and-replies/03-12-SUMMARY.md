---
phase: 03-threads-and-replies
plan: 12
subsystem: ui
tags: [react, nextjs, mongoose, tailwind, inline-edit, toast]

# Dependency graph
requires:
  - phase: 03-threads-and-replies
    plan: 09
    provides: onShowToast wired into ThreadModal/ThreadList
  - phase: 03-threads-and-replies
    plan: 11
    provides: Pin sort-order fix with timestamps:false in PATCH route
provides:
  - Pin toast feedback via onToastError in handlePinToggle
  - Outline/fill pin icon in ThreadCard hover actions based on is_pinned state
  - Thread body visible in collapsed card header with 2-line truncation
  - Inline body edit mode with textarea, dirty-state cancel guard, and ConfirmDialog
  - PATCH /api/updates/:threadId handles both body updates and pin toggle
  - body field added to UpdateDocument interface and UpdateSchema
affects: [03-threads-and-replies]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "PATCH route branching on reqBody field presence for multi-purpose endpoint"
    - "Inline edit with dirty-state guard (draftBody !== thread.body check before cancel)"
    - "outline/fill SVG icon conditional based on boolean state"

key-files:
  created: []
  modified:
    - code/src/app/api/updates/[threadId]/route.ts
    - code/src/models/Update.ts
    - code/src/components/ThreadCard.tsx

key-decisions:
  - "PATCH route branches on typeof reqBody.body === 'string' to distinguish body update from pin toggle — cleanest single-endpoint approach"
  - "body field added to Update model schema (String, default '') — previously missing despite being used in POST route and ThreadData interface"
  - "Body edit cancel uses draftBody !== thread.body comparison (not originalBody) since thread state always reflects saved value"
  - "outline SVG when unpinned uses fill=none + stroke=currentColor — same path, different render mode"

patterns-established:
  - "Inline edit in card header: editingBody state swaps body preview paragraph for textarea with Save/Cancel"
  - "Dirty-state guard: setShowBodyDiscardConfirm(true) only if draft differs from saved state"

requirements-completed: [THRD-07, THRD-10]

# Metrics
duration: 12min
completed: 2026-03-16
---

# Phase 3 Plan 12: ThreadCard Pin Toast, Outline/Fill Icon, Body Display and Inline Edit Summary

**Pin toast feedback, outline/fill pin icon, thread body preview in collapsed card header, and inline body editing with dirty-state guard — all in ThreadCard and PATCH route**

## Performance

- **Duration:** 12 min
- **Started:** 2026-03-16T19:00:00Z
- **Completed:** 2026-03-16T19:12:00Z
- **Tasks:** 2
- **Files modified:** 3

## Accomplishments
- Extended PATCH /api/updates/:threadId to handle both body updates and pin toggles in a single route, with body updates allowing updated_at refresh and pin toggles preserving timestamps:false
- Added body field to Update model schema (was missing — POST route was silently discarding body on create)
- ThreadCard: pin toast fires "Thread pinned" / "Thread unpinned" via onToastError after successful toggle
- ThreadCard: pin hover button renders outline SVG when unpinned, filled SVG when pinned (synopsis-row indicator stays filled)
- ThreadCard: thread body appears as text-xs line-clamp-2 paragraph in collapsed card header below synopsis
- ThreadCard: document icon in hover actions enters inline textarea edit mode with Save/Cancel and dirty-state discard confirm

## Task Commits

Each task was committed atomically:

1. **Task 1: Extend PATCH route to handle body updates** - `7b0c665` (feat)
2. **Task 2: ThreadCard — pin toast, outline/fill icon, body display, body inline edit** - `b962ac0` (feat)

## Files Created/Modified
- `code/src/app/api/updates/[threadId]/route.ts` - Extended PATCH handler with body update branch
- `code/src/models/Update.ts` - Added body field to UpdateDocument interface and UpdateSchema
- `code/src/components/ThreadCard.tsx` - Pin toast, outline/fill icon, body preview, inline body edit, ConfirmDialog import

## Decisions Made
- PATCH route branches on `typeof reqBody.body === 'string'` — single endpoint handles both operations without a new route
- body field was absent from Update model schema despite being written in POST route — added as `{ type: String, default: '' }` to fix silent discard
- Dirty-state cancel compares `draftBody !== thread.body` (thread state always reflects last saved value, so no separate `originalBody` needed)
- outline SVG uses same path as filled pin, just with `fill="none"` + `stroke="currentColor"` + `strokeWidth="1.5"`

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Missing Critical] Added body field to Update model schema**
- **Found during:** Task 1 (Extend PATCH route to handle body updates)
- **Issue:** UpdateDocument interface and UpdateSchema were missing a top-level `body` field. The POST route at `/api/projects/[id]/updates` already set `body: body.body ?? ''` on create, but Mongoose strict mode silently discarded it since it wasn't in the schema. The ThreadData interface in ThreadCard had `body: string` but the DB never persisted it.
- **Fix:** Added `body: string` to UpdateDocument interface and `body: { type: String, default: '' }` to UpdateSchema in Update.ts
- **Files modified:** code/src/models/Update.ts
- **Verification:** `grep "body.*String.*default" code/src/models/Update.ts` returns the new field
- **Committed in:** 7b0c665 (Task 1 commit)

---

**Total deviations:** 1 auto-fixed (1 missing critical)
**Impact on plan:** Essential for body persistence — without the model field, body edits via PATCH would also be silently discarded. No scope creep.

## Issues Encountered
- Pre-existing TypeScript errors in gridfs.ts (contentType) and ThreadCard/ThreadList (Record<string,unknown> mismatch on onThreadUpdated) were present before this plan and remain. New handleSaveBody was cast with `as unknown as Record<string, unknown>` to match the existing pattern without introducing new errors.

## Next Phase Readiness
- THRD-07 fully closed: pin toggle fires toast, pin icon visually distinguishes pinned/unpinned state
- THRD-10 fully closed: thread body visible in collapsed card; inline edit available in hover actions
- Phase 3 gap closure plans (03-09 through 03-12) complete

---
*Phase: 03-threads-and-replies*
*Completed: 2026-03-16*
