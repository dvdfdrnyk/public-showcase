---
phase: 03-threads-and-replies
plan: 07
subsystem: threads-ui
tags: [threads, ui, integration, ssr, react]
dependency_graph:
  requires:
    - 03-05  # MarkdownRenderer, ThreadModal
    - 03-06  # ReplyComposer, ReplyItem
  provides:
    - ThreadCard component (collapsed/expand inline, synopsis edit, pin toggle, reply list with pagination)
    - ThreadList component (thread array state, New Thread button, empty state)
    - Threads section on /projects/[id] via SSR-fetched initialThreads
  affects:
    - code/src/components/ProjectDetailClient.tsx
    - code/src/app/projects/[id]/page.tsx
tech_stack:
  added: []
  patterns:
    - SSR parallel fetch with Promise.all
    - Client-side accordion expansion (isExpanded state)
    - Inline edit pattern (editingSynopsis with input/span swap)
    - Hover actions via group/group-hover Tailwind pattern
    - Paginated list (most-recent-first, 10/page, prev/next controls)
    - Optimistic pin toggle (PATCH /api/updates/:id)
    - Synopsis history popover (clock icon on hover)
key_files:
  created:
    - code/src/components/ThreadCard.tsx
    - code/src/components/ThreadList.tsx
    - code/src/lib/upload-constants.ts
  modified:
    - code/src/components/ProjectDetailClient.tsx
    - code/src/app/projects/[id]/page.tsx
    - code/src/lib/gridfs.ts
    - code/src/components/ReplyComposer.tsx
decisions:
  - Extract MAX_IMAGES_PER_REPLY/MAX_IMAGE_SIZE_BYTES to upload-constants.ts to avoid Node.js mongodb module bundling into browser client via ReplyComposer import chain
metrics:
  duration: 8min
  completed_date: "2026-03-16"
  tasks_completed: 2
  files_changed: 7
---

# Phase 3 Plan 7: Threads UI Integration Summary

ThreadCard and ThreadList components assembled from leaf components (Plans 05/06), wired into ProjectDetailClient with SSR thread fetch — threads section now live on /projects/[id].

## Tasks Completed

| Task | Name | Commit | Files |
|------|------|--------|-------|
| 1 | Create ThreadCard and ThreadList components | 24cf030 | ThreadCard.tsx, ThreadList.tsx |
| 2 | Wire ThreadList into ProjectDetailClient and SSR fetch in page.tsx | 4d1daeb | ProjectDetailClient.tsx, page.tsx, upload-constants.ts, gridfs.ts, ReplyComposer.tsx |

## What Was Built

**ThreadCard** (`code/src/components/ThreadCard.tsx`):
- Collapsed by default; click header to expand/collapse inline
- Synopsis display with hover actions (pin icon, edit-synopsis icon)
- Inline synopsis editing: span swaps to input on edit click; saves on Enter/blur/Escape
- Synopsis history popover (clock icon, only shown when history exists)
- Pin toggle via PATCH `/api/updates/:id` — calls `onThreadUpdated` to bubble sort change up
- Reply list sorted most-recent-first, paginated at 10 per page with Prev/Next controls
- ReplyComposer always visible at bottom of expanded section
- Authorship label computed from `authorship.origin`, `modified_by`, `author_id`

**ThreadList** (`code/src/components/ThreadList.tsx`):
- Owns thread array state; pinned-first sort on every create/update
- New Thread button opens ThreadModal
- Empty state: "No threads yet. Create the first one." with New Thread button
- Renders ThreadCard for each thread in sorted order

**ProjectDetailClient** (`code/src/components/ProjectDetailClient.tsx`):
- Added `initialThreads` and `accounts` props
- Builds `accountsMap: Map<string, AccountInfo>` from accounts array
- Renders `<ThreadList>` below metadata block, before modal JSX

**page.tsx** (`code/src/app/projects/[id]/page.tsx`):
- Added `getThreads(id)` — fetches `GET /api/projects/:id/updates`, returns `data.threads`
- Added `getAccounts()` — fetches `GET /api/accounts`, maps `avatar_url`→`avatarUrl`, `tag_color`→`tagColor`
- Both fetches added to `Promise.all` — parallel SSR

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] MongoDB browser bundle error from gridfs import chain**
- **Found during:** Task 2 verification (npm run build)
- **Issue:** `ReplyComposer.tsx` imported `MAX_IMAGES_PER_REPLY` from `@/lib/gridfs`, which imports `mongodb` (a Node.js-only module). This caused no issue before because `ReplyComposer` was not used in any committed client component. Once `ThreadCard` (client) → `ThreadList` (client) → `ProjectDetailClient` (client) imported `ReplyComposer`, Next.js tried to bundle `mongodb` for the browser and failed with 18 module-not-found errors (`tls`, `net`, etc.).
- **Fix:** Created `code/src/lib/upload-constants.ts` exporting `MAX_IMAGE_SIZE_BYTES` and `MAX_IMAGES_PER_REPLY`. Updated `ReplyComposer.tsx` to import from `upload-constants` instead of `gridfs`. Updated `gridfs.ts` to re-export these constants from `upload-constants` (preserving existing consumers).
- **Files modified:** `code/src/lib/upload-constants.ts` (new), `code/src/lib/gridfs.ts`, `code/src/components/ReplyComposer.tsx`
- **Commit:** 4d1daeb

### Pre-existing Issues (Out of Scope)

2 test failures in `projects/route.test.ts` and `projects/[id]/route.test.ts` were present before this plan and are unrelated to threads UI. Documented, not fixed (scope boundary).

## Verification

- `npm run test:run`: 2 pre-existing failures, 56 tests passing, no regressions introduced
- `npm run build`: Compiled successfully in 3.0s after gridfs fix

## Self-Check: PASSED

- ThreadCard.tsx: FOUND
- ThreadList.tsx: FOUND
- upload-constants.ts: FOUND
- Commit 24cf030: FOUND
- Commit 4d1daeb: FOUND
