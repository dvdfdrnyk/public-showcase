---
phase: 05-notifications-inbox
plan: "02"
subsystem: notifications
tags: [notifications, mentions, lib, typescript]
dependency_graph:
  requires: [05-01]
  provides: [createNotification, markAsRead, markAllAsRead, triggerAutoThreadCreatedNotifications, parseMentions]
  affects: [06-cron-jobs]
tech_stack:
  added: []
  patterns: [connectDB-internally, followed-projects-guard, tdd-stub-then-implement]
key_files:
  created:
    - code/src/lib/notifications.ts
    - code/src/lib/mentions.ts
  modified: []
key_decisions:
  - "followed_projects guard uses .find(f => f.project_id.equals(projectId)) — lean() return loses type so explicit callback typing required"
  - "digest_ready type maps to notify_on key 'digest' (not 'digest_ready') per plan spec"
  - "triggerAutoThreadCreatedNotifications exported with Phase 6 doc comment — no circular dependency since Phase 6 imports from lib"
metrics:
  duration: 2min
  completed_date: "2026-03-17"
  tasks: 2
  files: 2
requirements: [NOTF-06, NOTF-07, NOTF-08, NOTF-12]
---

# Phase 5 Plan 02: Core Notification Lib Functions Summary

Implemented `createNotification`, `markAsRead`, `markAllAsRead`, `triggerAutoThreadCreatedNotifications` in `notifications.ts` and `parseMentions` in `mentions.ts` — all guards, truncation, and deduplication logic working, exported for API route and Phase 6 CRON consumption.

## Tasks Completed

| Task | Name | Commit | Files |
| ---- | ---- | ------ | ----- |
| 1 | Implement notifications.ts | 5ba60b4 | code/src/lib/notifications.ts |
| 2 | Implement mentions.ts | 5b4bb51 | code/src/lib/mentions.ts |

## What Was Built

### notifications.ts

`createNotification()` enforces a 4-guard chain before inserting:
1. Self-notification rule: `actorId.equals(recipientId)` returns null
2. Global `in_app_enabled` check: false returns null
3. `followed_projects` membership check (skipped when `projectId` is null for global notifications): not-found returns null
4. Per-project `notify_on[key]` toggle check: false returns null

On success: inserts `Notification` doc with `body.substring(0, 140)` and calls `Account.updateOne($inc unread_count: 1)`.

`markAsRead()` updates only documents where `read: false`, then decrements `unread_count` only if `modifiedCount > 0`.

`markAllAsRead()` counts unread first, bulk-updates all, then decrements by the exact pre-counted value.

`triggerAutoThreadCreatedNotifications()` finds all accounts with `followed_projects.project_id === projectId` and calls `createNotification` for each — guards inside `createNotification` handle per-account filtering. Exported for Phase 6 CRON import.

### mentions.ts

`parseMentions()` uses regex `/@([a-zA-Z][^\s@]*)/g` to extract tokens — requires at least one letter immediately after `@`, so `@ ` and `@ 2pm` yield no tokens. Tokens are lowercased and looked up with case-insensitive regex `$in` array. Author excluded by `_id` string comparison. Results deduplicated via `Set`.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Implicit `any` on `.find()` callback parameter**
- **Found during:** Task 1 TypeScript compile check
- **Issue:** `Account.findById().lean()` loses full type information for nested `followed_projects` array entries, causing `f` parameter in `.find(f => ...)` to be implicitly `any` — TypeScript error
- **Fix:** Added explicit type annotation on the callback parameter: `(f: { project_id: mongoose.Types.ObjectId; notify_on: Record<string, boolean> }) =>`
- **Files modified:** code/src/lib/notifications.ts
- **Commit:** 5ba60b4

### Out-of-scope Pre-existing TypeScript Errors (Deferred)

The following pre-existing TypeScript errors were found during `npx tsc --noEmit` but are NOT caused by this plan's changes. Logged to deferred-items per scope boundary rules:
- `src/app/api/files/[fileId]/route.ts` — `contentType` not on `GridFSFile`
- `src/app/api/updates/[threadId]/route.ts` — implicit `any` on sort callback
- `src/components/MarkdownRenderer.tsx` — `string | Blob` type mismatch
- `src/components/ThreadCard.tsx` — `ThreadData` missing index signature
- `src/lib/gridfs.ts` — `contentType` not on `GridFSBucketWriteStreamOptions`

## Verification Results

- `npm run test -- --run`: 19 passed, 11 skipped, 60 todo — no regressions
- `npx tsc --noEmit`: No errors in `notifications.ts` or `mentions.ts`
- All 4 exports confirmed: `createNotification`, `markAsRead`, `markAllAsRead`, `triggerAutoThreadCreatedNotifications`
- `followed_projects` guard confirmed at lines 49-57 of notifications.ts
- `parseMentions` export confirmed in mentions.ts

## Self-Check: PASSED

- code/src/lib/notifications.ts: FOUND
- code/src/lib/mentions.ts: FOUND
- 05-02-SUMMARY.md: FOUND
- Commit 5ba60b4: FOUND
- Commit 5b4bb51: FOUND
