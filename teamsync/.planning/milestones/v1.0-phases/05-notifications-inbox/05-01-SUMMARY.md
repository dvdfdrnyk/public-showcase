---
phase: 05-notifications-inbox
plan: "01"
subsystem: notifications
tags: [wave-0, test-stubs, schema-migration, account-model]
dependency_graph:
  requires: []
  provides:
    - followed_projects field on AccountDocument (interface + schema)
    - Wave 0 test stub files for all 8 notification test paths
  affects:
    - code/src/models/Account.ts
    - code/src/lib/notifications.test.ts
    - code/src/lib/mentions.test.ts
    - code/src/app/api/accounts/[id]/notifications/route.test.ts
    - code/src/app/api/accounts/[id]/notifications/count/route.test.ts
    - code/src/app/api/accounts/[id]/notifications/read-all/route.test.ts
    - code/src/app/api/accounts/[id]/notifications/preferences/route.test.ts
    - code/src/app/api/notifications/[notificationId]/read/route.test.ts
    - code/src/app/api/notifications/[notificationId]/dismiss/route.test.ts
tech_stack:
  added: []
  patterns:
    - Wave 0 stubs use test.todo() — Vitest marks as skipped, not green
    - followed_projects array on Account replaces muted_projects gating pattern
key_files:
  created:
    - code/src/lib/notifications.test.ts
    - code/src/lib/mentions.test.ts
    - code/src/app/api/accounts/[id]/notifications/route.test.ts
    - code/src/app/api/accounts/[id]/notifications/count/route.test.ts
    - code/src/app/api/accounts/[id]/notifications/read-all/route.test.ts
    - code/src/app/api/accounts/[id]/notifications/preferences/route.test.ts
    - code/src/app/api/notifications/[notificationId]/read/route.test.ts
    - code/src/app/api/notifications/[notificationId]/dismiss/route.test.ts
  modified:
    - code/src/models/Account.ts
decisions:
  - "followed_projects defaults to [] — Mongoose arrays auto-default without explicit default: [] per prior project convention"
  - "All Wave 0 stubs use test.todo() not empty test() — skipped not vacuously green (established Phase 3 pattern)"
metrics:
  duration: "4min"
  completed_date: "2026-03-17"
  tasks_completed: 3
  files_changed: 9
---

# Phase 05 Plan 01: Wave 0 Test Stubs and Account Model Migration Summary

Wave 0 scaffolding for Phase 5 notifications: followed_projects schema migration on AccountDocument plus 8 test stub files using test.todo() so all subsequent plans have named targets to run against.

## Tasks Completed

| Task | Name | Commit | Files |
|------|------|--------|-------|
| 1 | Add followed_projects field to Account model | 6059162 | code/src/models/Account.ts |
| 2 | Create lib test stubs — notifications.test.ts and mentions.test.ts | 58da66e | code/src/lib/notifications.test.ts, code/src/lib/mentions.test.ts |
| 3 | Create API route test stubs — all 6 notification route test files | 7ff9866 | 6 route.test.ts files |

## What Was Built

### Account Model Migration

`AccountDocument` now carries a `followed_projects` array. Each entry is:

```typescript
{
  project_id: mongoose.Types.ObjectId;
  notify_on: {
    thread_reply: boolean;
    thread_mention: boolean;
    auto_thread_created: boolean;
    manual_thread_created: boolean;
    project_added: boolean;
    project_removed: boolean;
    digest: boolean;
  };
}
```

All `notify_on` toggles default to `true`. The array defaults to `[]`. The field is added to both the TypeScript interface and the Mongoose schema. No existing fields were removed or modified.

### Test Stub Files

**Lib stubs (2 files):**
- `notifications.test.ts` — 13 todos across createNotification, markAsRead, markAllAsRead
- `mentions.test.ts` — 6 todos for parseMentions

**API route stubs (6 files):**
- `GET /api/accounts/:id/notifications` — 5 todos
- `GET /api/accounts/:id/notifications/count` — 2 todos
- `POST /api/accounts/:id/notifications/read-all` — 3 todos
- `PATCH /api/accounts/:id/notifications/preferences` — 5 todos
- `PATCH /api/notifications/:id/read` — 4 todos
- `PATCH /api/notifications/:id/dismiss` — 4 todos

**Total: 60 new todos. Full suite: 19 passed, 11 skipped, zero failures.**

## Verification

- `cd code && npm run test -- --run`: exits 0. 19 passed, 11 skipped, 60 todos.
- `cd code && npx tsc --noEmit`: pre-existing errors in unrelated files only (gridfs.ts, ThreadCard.tsx, MarkdownRenderer.tsx); no errors in Account.ts or any new file.
- Existing 93 passing tests unaffected.

## Deviations from Plan

None — plan executed exactly as written.

## Self-Check: PASSED

Files exist:
- FOUND: code/src/models/Account.ts (modified)
- FOUND: code/src/lib/notifications.test.ts
- FOUND: code/src/lib/mentions.test.ts
- FOUND: code/src/app/api/accounts/[id]/notifications/route.test.ts
- FOUND: code/src/app/api/accounts/[id]/notifications/count/route.test.ts
- FOUND: code/src/app/api/accounts/[id]/notifications/read-all/route.test.ts
- FOUND: code/src/app/api/accounts/[id]/notifications/preferences/route.test.ts
- FOUND: code/src/app/api/notifications/[notificationId]/read/route.test.ts
- FOUND: code/src/app/api/notifications/[notificationId]/dismiss/route.test.ts

Commits exist:
- FOUND: 6059162 feat(05-01): add followed_projects field to Account model
- FOUND: 58da66e test(05-01): add Wave 0 stub files for notifications and mentions lib
- FOUND: 7ff9866 test(05-01): add Wave 0 stub files for all 6 notification API routes
