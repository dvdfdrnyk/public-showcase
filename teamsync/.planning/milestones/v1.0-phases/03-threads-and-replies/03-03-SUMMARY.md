---
phase: 03-threads-and-replies
plan: "03"
subsystem: threads-api
tags: [threads, synopsis, history, immutability, tdd]
dependency_graph:
  requires: [03-01]
  provides: [THRD-06, THRD-07]
  affects: [code/src/app/api/updates/[threadId]/synopsis/route.ts]
tech_stack:
  added: []
  patterns: [read-then-update, dot-notation-authorship, synopsis-history-archive]
key_files:
  created:
    - code/src/app/api/updates/[threadId]/synopsis/route.ts
  modified:
    - code/src/app/api/updates/[threadId]/synopsis/route.test.ts
decisions:
  - "dot-notation only for authorship subfields — authorship.origin never included in any $set block, protecting immutability beyond Mongoose's save()-level enforcement"
  - "read-then-update pattern: findById().lean() before updateOne() captures current synopsis for archive before overwrite"
metrics:
  duration: 2min
  completed_date: "2026-03-16"
  tasks: 1
  files: 2
---

# Phase 03 Plan 03: Synopsis Edit Route Summary

**One-liner:** PATCH synopsis route with read-then-archive pattern, dot-notation authorship updates, and manual immutability enforcement for `authorship.origin`.

## What Was Built

The `PATCH /api/updates/:threadId/synopsis` route handler for synopsis edit with history preservation.

### Route: `PATCH /api/updates/:threadId/synopsis`

- Reads the current thread document via `findById().lean()` to capture the current synopsis value before overwriting it
- Pushes `{ body: current.synopsis, edited_by, edited_at, reason: null }` to `synopsis_history[]`
- Sets new synopsis (trimmed), `authorship.modified_by`, `authorship.modified_at`, and `updated_at` via dot-notation `$set`
- Increments `authorship.edit_count` via `$inc`
- Returns `200 { thread: updatedThread }` on success
- Returns `400` on missing/empty/non-string synopsis
- Returns `404` on non-existent thread
- Returns `401` on missing auth token

### Key Invariant Enforced

`authorship.origin` is never written in any `$set` block. Mongoose's `immutable: true` only protects `save()` calls — raw `updateOne()` bypasses that protection. The route manually excludes `origin` from all update operations, fulfilling THRD-07.

## Tasks Completed

| Task | Name | Commit | Files |
| ---- | ---- | ------ | ----- |
| 1 (RED) | Write failing tests for PATCH synopsis | 31ca068 | route.test.ts |
| 1 (GREEN) | Implement PATCH /api/updates/:threadId/synopsis | 2483ef9 | route.ts |

## Decisions Made

1. **Dot-notation authorship writes only** — `'authorship.modified_by'` and `'authorship.modified_at'` use dot-notation exclusively. Never `$set: { authorship: { ... } }` which would replace the entire subdocument including the immutable `origin` field.

2. **read-then-update pattern** — `findById().lean()` before `updateOne()` captures the current synopsis value for archival. No atomic single-query approach was used to keep the logic explicit and auditable.

## Deviations from Plan

None - plan executed exactly as written.

## Test Results

- Targeted suite: 8/8 passing (`route.test.ts`)
- Full suite: 56 passing, 2 failing (pre-existing regressions in Phase 2 test files, documented in `deferred-items.md`)

## Self-Check: PASSED

- `code/src/app/api/updates/[threadId]/synopsis/route.ts` — FOUND
- `code/src/app/api/updates/[threadId]/synopsis/route.test.ts` — FOUND (modified)
- Commit 31ca068 (RED tests) — FOUND
- Commit 2483ef9 (GREEN route) — FOUND
