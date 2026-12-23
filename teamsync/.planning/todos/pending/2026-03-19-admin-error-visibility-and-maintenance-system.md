---
created: 2026-03-19T00:00:00.000Z
title: Admin error visibility and maintenance system
area: admin
files:
  - code/src/hooks/useNotifications.ts
  - code/src/app/api/updates/[threadId]/replies/route.ts
  - code/src/app/api/projects/[id]/updates/route.ts
  - code/src/app/api/projects/[id]/route.ts
---

## Context

Console warnings were added on 2026-03-19 as a first-pass delivery mechanism for
notification errors (see `checkNotifErrors` in `useNotifications.ts` and the per-route
`_notif: { errors }` responses). These are a good foundation — the error data is structured
and contextual — but `console.warn` is only visible to developers with DevTools open, which
makes them useless for production debugging by non-technical admins.

## Goal

Make system errors (starting with notification failures) visible to admins inside the app,
without requiring access to server logs or browser DevTools.

## Proposed system

### 1. Server-side error log collection
Replace `console.error` in notification routes with writes to a lightweight `system_errors`
collection (or append to an existing admin log). Each entry should capture:
- `timestamp`
- `type` (e.g. `notification_write_failed`)
- `context` (route, event type, recipient ID)
- `message` (the error string)
- `severity` (`warn` | `error`)

This makes errors queryable and persistent rather than ephemeral console output.

### 2. Admin errors API
Add `GET /api/admin/errors` — returns recent system_errors entries, scoped to admin-role
accounts only. Supports basic filtering (by type, severity, date range).

### 3. Admin errors UI
Add an "Errors" or "System Health" section to `/settings` (admin tab) that:
- Shows a count badge when unacknowledged errors exist
- Lists recent errors with timestamp, type, context, and message
- Allows admins to acknowledge/dismiss entries once investigated

### 4. Migrate client-side `checkNotifErrors` warnings
Once the server-side log exists, `checkNotifErrors` should stop using `console.warn` and
instead either:
- Trust the server log (remove client warning entirely — server already logged it), or
- POST to a `/api/admin/errors` client-error endpoint for client-only errors that the
  server wouldn't know about

### 5. Generalise beyond notifications
The same system_errors collection and admin UI should accept errors from other subsystems
(CRON jobs, file uploads, synopsis generation) so there is one place for admins to monitor
system health rather than per-feature logging scattered across the codebase.

## Relationship to other todos

- Overlaps with `2026-03-19-notification-error-catching-full-system.md` item 2
  (structured server-side error log) and item 6 (admin-visible surfacing) — implement
  those items as part of this work rather than separately.
- Retry logic (item 1 in that todo) should be done first — fewer errors to surface if
  transient failures are recovered automatically.

## Suggested implementation order

1. `system_errors` collection + write helper
2. `/api/admin/errors` GET endpoint
3. Migrate notification route `console.error` calls to use the write helper
4. Admin errors UI in `/settings`
5. Migrate `checkNotifErrors` client warning
6. Extend to CRON jobs and other subsystems
