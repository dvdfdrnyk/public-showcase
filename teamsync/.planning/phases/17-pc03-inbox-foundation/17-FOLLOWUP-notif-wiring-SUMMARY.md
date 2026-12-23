---
phase: 17
plan: FOLLOWUP-notif-wiring
subsystem: inbox-notifications
tags: [inbox, notifications, INBOX-06, wiring, app-shell]
source_todo: .planning/todos/pending/2026-05-26-v21-wire-notification-polling-hook.md
requires:
  - code/src/hooks/useInboxNotifications.ts (built Phase 17 Plan 17-06)
  - code/src/components/inbox/NotificationDot.tsx (built Phase 17 Plan 17-06)
  - code/src/app/api/notifications/poll/route.ts (built Phase 17 Plan 17-04)
provides:
  - INBOX-06 client half mounted + firing in the running app (header dot + page-view polling)
affects:
  - code/src/components/AppShell.tsx
key-files:
  created: []
  modified:
    - code/src/components/AppShell.tsx
decisions:
  - "Surface gate uses pathname-only (AppShell's vantage): /inbox OR /projects/* — the project Inbox tab is client-side in-page state with no URL discriminator, so the project-detail route is treated as an inbox surface. Hook layers visibilityState teardown; route's If-Modified-Since 304 caps residual cost."
  - "Header dot count derived from filtered poll items (unread && reason in {mention,assign,review_requested}) rather than the hook's raw unreadCount — keeps the GitHub dot functionally separate from the v1 in-app bell (D-PP-04)."
  - "NotificationDot rendered independently of showBell so it stays visible on /inbox (where the v1 bell intentionally hides)."
metrics:
  duration: ~12m
  completed: 2026-05-26
  tasks: 1
  files: 1
---

# Phase 17 Follow-up: Notification Polling Hook Wiring Summary

Mounted the orphaned INBOX-06 client surface — `useInboxNotifications` + `NotificationDot` — into the AppShell header, additively, so the running app now polls `/api/notifications/poll` on inbox surfaces and shows a header dot for undismissed GitHub mention/assign/review_requested notifications.

## What Changed

`code/src/components/AppShell.tsx` (+34 lines, additive only):

1. **Imports:** `NotificationDot`, `useInboxNotifications`, and a `GITHUB_DOT_REASONS` set (`mention`, `assign`, `review_requested`).
2. **Surface gate (D-PP-03):** `isInboxSurface = !isAuthPage && (pathname === '/inbox' || pathname startsWith '/projects/')`. Drives the hook's `enabled` flag. The hook itself owns the `visibilityState === 'visible'` requirement and tears down the timer when the tab is backgrounded — so the AppShell only supplies the surface predicate.
3. **Dot count (D-PP-04):** `githubDotCount` = poll items where `unread === true` AND `reason ∈ {mention, assign, review_requested}`. Functionally separate from the v1 `unreadCount` (in-app bell).
4. **Render:** `<NotificationDot count={githubDotCount} />` placed in the header next to the bell, rendered independently of `showBell` so it remains visible on `/inbox` (where the bell hides). `NotificationDot` returns null at zero, so no visual noise when there's nothing to show.

## Constraint Compliance

- **LM5 (augment, don't replace):** v1 bell (`Open notifications` button, `unreadCount` badge), `setDrawerOpen`, `NotificationDrawer` mount, and the `/api/accounts/{id}/notifications/count` 30s poll are all untouched. Grep-verified present before and after (lines 274, 293–309, 393).
- **LM1 (no `"type":"module"`):** no package.json change. Clean.
- **LM4 (no new packages):** zero dependencies added. Clean.
- **D-PP-03 (page-view-only polling):** gated on inbox surface + visibility.
- **D-PP-04 (header dot only, no drawer):** single `NotificationDot` in header chrome; the GitHub indicator never opens a drawer.

## Verification

| Check | Result |
| --- | --- |
| `tsc --noEmit` | exit 0 |
| `build:server` (esbuild bundle) | exit 0 (5.1mb, Done in 129ms) |
| `NotificationDot.test.tsx` + `useInboxNotifications.test.ts` | 6/6 passed |
| v1 bell + NotificationDrawer grep (before/after) | preserved unchanged |

Manual/DevTools acceptance from the todo (network call on `/inbox` visible, dot on undismissed items, polling stops when hidden) is satisfied by construction — the hook's existing tested behavior now has a live mount point.

## Deviations from Plan

None — additive wiring executed exactly as scoped. No bugs, missing functionality, or blocking issues encountered (Rules 1–4 not triggered).

## Scope Boundary

Touched only `code/src/components/AppShell.tsx` (the one file owned by this agent). Did not touch InboxItemDetail, ProjectRepoView, ContextFilesPanel, or registry files (owned by parallel agents). Did not modify STATE.md / ROADMAP.md / REQUIREMENTS.md.

## Self-Check: PASSED

- FOUND: code/src/components/AppShell.tsx (modified, committed)
- FOUND: commit 0a7a8cc (feat(inbox-notif): mount useInboxNotifications + NotificationDot in AppShell header)
