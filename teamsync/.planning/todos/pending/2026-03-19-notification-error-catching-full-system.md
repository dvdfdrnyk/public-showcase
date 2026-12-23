---
created: 2026-03-19T00:00:00.000Z
title: Notification error catching — full system
area: notifications
files:
  - code/src/hooks/useNotifications.ts
  - code/src/app/api/updates/[threadId]/replies/route.ts
  - code/src/app/api/projects/[id]/updates/route.ts
  - code/src/app/api/projects/[id]/route.ts
---

## Context

Phase 1 of notification error detection was implemented on 2026-03-19. It covers:

- Per-notification try/catch in the three main notification-generating routes (replies, thread create, worker add/remove)
- `_notif: { errors: number }` returned in each route's response
- `checkNotifErrors(data, context)` client-side utility that warns to console when errors > 0
- `expectNotification()` burst-polling triggered from `ReplyComposer` and `ThreadModal` after successful posts

## What's NOT yet built

### 1. Admin-visible error surfacing
Console warnings are only visible to developers with DevTools open. A persistent error log or
admin notification (e.g. a banner in /settings or a dedicated /admin/notifications page) would
surface these failures to team leads who may not be watching the console.

### 2. Structured server-side error log
Currently errors go to `console.error`. Adding a structured log (e.g. writing to a
`notification_errors` collection or emitting to an observability system) would make failures
queryable and auditable after the fact.

### 3. Retry logic
Transient DB errors (connection blip, Atlas M0 throttle) cause permanent notification loss
today. A simple retry (1–2 attempts with exponential backoff) inside `createNotification`
would recover most transient failures without overcomplicating the flow.

### 4. `_notif` coverage for remaining routes
The `project_added`/`project_removed` notification errors are returned in `_notif` but no
client-side caller currently reads that field (the project PATCH is called from ProjectForm,
not a component that has `checkNotifErrors` wired). Wire it up.

### 5. CRON job error tracking
`auto-detect.ts` calls `triggerAutoThreadCreatedNotifications` which loops over followers.
`digest.ts` calls `createNotification` per account. Neither currently counts per-notification
errors or surfaces them anywhere. Extend the same pattern to CRON jobs with error counts
written to the job's run log.

### 6. Preference-skip vs error distinction in response
`_notif` currently only counts hard errors. A `{ errors, skipped }` shape would let callers
distinguish "notification suppressed by preferences" from "notification failed to write" —
useful for debugging "why didn't X receive a notification?" questions without reading server
logs.

## Suggested implementation order

1. Retry logic in `createNotification` (biggest bang for buck — recovers transient failures)
2. `{ errors, skipped }` shape (enables the distinction needed for debugging)
3. CRON job error tracking
4. `_notif` wired in project PATCH client caller
5. Structured server-side error log
6. Admin-visible error surfacing (UI work — save for a dedicated phase)
