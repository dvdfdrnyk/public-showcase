---
phase: 03-threads-and-replies
plan: "04"
subsystem: api
tags: [mongodb, gridfs, replies, mongoose, streams, nextjs]

requires:
  - phase: 03-01
    provides: Wave 0 stub files, recordManualActivity lib, Update model with replies sub-document

provides:
  - POST /api/updates/:threadId/replies — adds reply sub-doc, bumps updated_at, records activity
  - PATCH /api/updates/:threadId/replies/:replyId — author-only edit with positional $ operator
  - DELETE /api/updates/:threadId/replies/:replyId — author-only soft-delete (body='[deleted]', clears attachments)
  - POST /api/files — upload image to GridFS bucket 'attachments', returns file_id + url
  - GET /api/files/:fileId — streams image bytes from GridFS with correct Content-Type
  - GridFS bucket singleton + uploadToGridFS helper in gridfs.ts
  - MAX_IMAGE_SIZE_BYTES = 5_000_000 and MAX_IMAGES_PER_REPLY = 3 constants

affects:
  - 03-05
  - 03-06
  - 03-07
  - 03-08

tech-stack:
  added: []
  patterns:
    - GridFS upload uses stream/promises pipeline for safety (aborts on error)
    - Reply mutations use positional operator with both filter conditions (_id + replies._id)
    - updateOne always includes $set updated_at explicitly (Mongoose timestamps not applied to updateOne)
    - Author-only guard: fetch thread with lean(), find reply in array, compare author_id.toString()

key-files:
  created:
    - code/src/lib/gridfs.ts
    - code/src/app/api/files/route.ts
    - code/src/app/api/files/[fileId]/route.ts
    - code/src/app/api/updates/[threadId]/replies/route.ts
    - code/src/app/api/updates/[threadId]/replies/[replyId]/route.ts
  modified: []

key-decisions:
  - "GridFS bucket named 'attachments' to match spec — separate from default 'fs' bucket"
  - "Reply soft-delete preserves slot in array (body='[deleted]') — removal would break replyId references"
  - "Fetch thread with lean() for auth check then use findOneAndUpdate with positional operator — avoids two round-trips while maintaining positional filter correctness"

patterns-established:
  - "Positional operator requires BOTH _id conditions: { _id: threadId, 'replies._id': replyId }"
  - "Always include $set updated_at: new Date() in reply mutations — Mongoose auto-timestamps only apply on save()"
  - "GridFS upload: pipeline(Readable.from(buffer), uploadStream) with uploadStream.abort() in catch"

requirements-completed:
  - THRD-03
  - THRD-04
  - THRD-05
  - THRD-08

duration: 4min
completed: 2026-03-16
---

# Phase 3 Plan 04: Reply CRUD and GridFS File Routes Summary

**Reply add/edit/soft-delete routes and GridFS image upload/serve using stream pipeline safety, author-only guards, and positional operator with dual filter conditions**

## Performance

- **Duration:** 4 min
- **Started:** 2026-03-16T13:24:39Z
- **Completed:** 2026-03-16T13:28:40Z
- **Tasks:** 2
- **Files modified:** 5

## Accomplishments

- GridFS lib (gridfs.ts) with `getGridFSBucket`, `uploadToGridFS` using `stream/promises` pipeline for safe uploads
- POST /api/files and GET /api/files/:fileId routes — image upload with MIME/size validation, streaming serve
- Reply create route (POST) with `$push`, `$set updated_at`, and `recordManualActivity` call
- Reply edit (PATCH) and soft-delete (DELETE) routes with author-only 403 guard and positional operator

## Task Commits

1. **Task 1: GridFS lib + file upload/serve routes** - `e0f7d1e` (feat)
2. **Task 2: Reply create, edit, and soft-delete routes** - `6523667` (feat)

## Files Created/Modified

- `code/src/lib/gridfs.ts` — GridFS bucket singleton, uploadToGridFS helper, MAX_IMAGE_SIZE_BYTES, MAX_IMAGES_PER_REPLY
- `code/src/app/api/files/route.ts` — POST handler: validates image MIME/size, uploads to GridFS, returns 201
- `code/src/app/api/files/[fileId]/route.ts` — GET handler: streams file bytes from GridFS with correct Content-Type
- `code/src/app/api/updates/[threadId]/replies/route.ts` — POST handler: adds reply, bumps thread updated_at, records manual activity
- `code/src/app/api/updates/[threadId]/replies/[replyId]/route.ts` — PATCH and DELETE handlers with author-only guard and positional operator

## Decisions Made

- GridFS bucket named `attachments` per spec — separate from the MongoDB default `fs` bucket
- Reply soft-delete preserves the reply slot (sets `body='[deleted]'`, clears `attachments`) so replyId references remain valid
- Used `Readable.from(buffer)` + `pipeline()` for GridFS upload — ensures stream cleanup on error via `uploadStream.abort()`
- Author check: `lean()` fetch of thread to locate reply + compare `author_id.toString()` before `findOneAndUpdate`

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered

Pre-existing test failures in `src/app/api/projects/[id]/route.test.ts` (soft-delete) and `src/app/api/projects/route.test.ts` (active filter) were present before this plan ran. These are unchanged Phase 2 regressions documented in `deferred-items.md`. No action taken per scope boundary rule.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- Full reply CRUD API surface complete — Phase 3 Plans 05-08 (UI) can reference these endpoints
- GridFS file upload/serve ready for attachment rendering in thread/reply components
- `MAX_IMAGE_SIZE_BYTES` and `MAX_IMAGES_PER_REPLY` exported from gridfs.ts for UI validation reuse

---
*Phase: 03-threads-and-replies*
*Completed: 2026-03-16*
