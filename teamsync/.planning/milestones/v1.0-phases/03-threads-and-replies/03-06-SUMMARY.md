---
phase: 03-threads-and-replies
plan: 06
subsystem: ui
tags: [react, markdown, paste-upload, gridfs, textarea, tailwind]

# Dependency graph
requires:
  - phase: 03-04
    provides: MAX_IMAGES_PER_REPLY and MAX_IMAGE_SIZE_BYTES constants from gridfs.ts
  - phase: 03-05
    provides: MarkdownRenderer component for reply body rendering

provides:
  - ReplyComposer component with paste-to-upload image handling and deferred GridFS upload
  - ReplyItem component with author-only hover edit/delete and inline edit mode

affects:
  - 03-07 (ThreadCard consumes both ReplyComposer and ReplyItem)

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Deferred upload pattern: paste creates local File preview, GridFS upload happens only on form submit"
    - "Placeholder swap pattern: attachment:${pendingId} inserted at cursor on paste, replaced with attachment:${real_file_id} on upload"
    - "Dirty-state cancel guard: snapshot originalBody on edit enter, show ConfirmDialog only when draftBody !== originalBody"
    - "Hover action visibility: opacity-0 group-hover:opacity-100 on action container, parent has group class"

key-files:
  created:
    - code/src/components/ReplyComposer.tsx
    - code/src/components/ReplyItem.tsx
  modified: []

key-decisions:
  - "ReplyComposer receives onToastError prop instead of calling useToast directly — toast system owned by parent to avoid duplicate providers"
  - "Upload happens on submit not on paste — avoids orphaned GridFS files when user abandons draft"
  - "URL.revokeObjectURL called after successful submit — prevents memory leak from object URLs"
  - "Avatar avatarUrl typed as string | null | undefined — nullable prop required for replies where author may have no avatar"

patterns-established:
  - "Paste-to-preview with deferred upload: local File object + URL.createObjectURL for thumbnail, FormData POST on submit"
  - "Inline edit mode with dirty-state tracking using originalBody snapshot"

requirements-completed:
  - THRD-03
  - THRD-04
  - THRD-05
  - THRD-08

# Metrics
duration: 3min
completed: 2026-03-16
---

# Phase 3 Plan 06: Reply Leaf Components Summary

**ReplyComposer with paste-to-preview image handling and ReplyItem with author-only hover edit/delete using inline edit mode and ConfirmDialog dirty-state guard**

## Performance

- **Duration:** 3 min
- **Started:** 2026-03-16T16:11:58Z
- **Completed:** 2026-03-16T16:14:59Z
- **Tasks:** 2
- **Files modified:** 2

## Accomplishments
- ReplyComposer: paste event inserts attachment:${id} placeholder at cursor AND shows thumbnail row; upload deferred to submit
- ReplyComposer: MAX_IMAGES_PER_REPLY imported from gridfs.ts (not redefined); 4th paste triggers onToastError
- ReplyItem: deleted replies show grey italic [deleted] with no edit/delete affordance; isAuthor && !isDeleted && !isEditing guard enforced
- ReplyItem: inline edit mode with originalBody snapshot; Cancel shows ConfirmDialog only when draftBody !== originalBody
- ReplyItem: "edited [timestamp]" label shown when edit_count > 0 and edited_at is set

## Task Commits

Each task was committed atomically:

1. **Task 1: Create ReplyComposer component** - `39cbff9` (feat)
2. **Task 2: Create ReplyItem component** - `fbb6a02` (feat)

**Plan metadata:** (docs commit follows)

## Files Created/Modified
- `code/src/components/ReplyComposer.tsx` - Markdown textarea with paste-to-upload image handling, thumbnail preview row, file picker button
- `code/src/components/ReplyItem.tsx` - Single reply display with MarkdownRenderer, hover edit/delete (author-only), inline edit mode with dirty-state tracking

## Decisions Made
- ReplyComposer receives `onToastError` prop instead of calling `useToast` directly — toast system is owned by the parent to avoid duplicate toast providers
- Upload happens on submit, not on paste — avoids orphaned GridFS files when user abandons a draft
- `URL.revokeObjectURL` called after successful submit — prevents memory leak from object URLs

## Deviations from Plan

None - plan executed exactly as written. MarkdownRenderer was already present in the codebase (created by a prior session for Plan 05 dependency), so no blocking issue needed resolution.

## Issues Encountered
- Pre-existing test failures in `src/app/api/projects/route.test.ts` and `src/app/api/projects/[id]/route.test.ts` (2 tests) — unrelated to this plan's changes, existed before execution. Logged to deferred-items.md.

## User Setup Required
None - no external service configuration required.

## Next Phase Readiness
- ReplyComposer and ReplyItem are complete leaf components ready for consumption by ThreadCard (Plan 07)
- No blockers — both components compile clean against existing MarkdownRenderer, ConfirmDialog, and Avatar interfaces

---
*Phase: 03-threads-and-replies*
*Completed: 2026-03-16*

## Self-Check: PASSED

- FOUND: code/src/components/ReplyComposer.tsx
- FOUND: code/src/components/ReplyItem.tsx
- FOUND: .planning/phases/03-threads-and-replies/03-06-SUMMARY.md
- Commit 39cbff9: feat(03-06): create ReplyComposer component
- Commit fbb6a02: feat(03-06): create ReplyItem component
