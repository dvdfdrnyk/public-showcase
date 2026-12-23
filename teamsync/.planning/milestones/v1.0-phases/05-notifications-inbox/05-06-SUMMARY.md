---
phase: 05-notifications-inbox
plan: "06"
subsystem: notifications-ui
tags: [notifications, drawer, appshell, hooks, components]
dependency_graph:
  requires: [05-04, 05-05]
  provides: [notification-drawer-ui, bell-badge, profile-dropdown]
  affects: [AppShell, inbox-page]
tech_stack:
  added: []
  patterns: [optimistic-ui, polling, slide-out-drawer, tab-filtering]
key_files:
  created:
    - code/src/hooks/useNotifications.ts
    - code/src/components/NotificationCard.tsx
    - code/src/components/NotificationList.tsx
    - code/src/components/NotificationDrawer.tsx
  modified:
    - code/src/components/AppShell.tsx
decisions:
  - AppShell fetches accountId from /api/accounts/me on mount — no user context prop available in existing shell
  - AppShell polls unread count every 30s via setInterval — no WebSocket in v1
  - Profile avatar renders initials inline in AppShell (not Avatar component) — Avatar requires name prop but no account data at nav render time; avoids a separate fetch
  - NotificationDrawer only mounted when accountId resolved and not on /inbox — avoids rendering drawer with empty accountId
  - ConfirmDialog uses isOpen+message props (not open+description) — matched to actual component interface
metrics:
  duration: 4min
  completed: "2026-03-17"
  tasks: 2
  files: 5
---

# Phase 5 Plan 06: Notification Drawer UI Summary

Notification drawer UI layer: bell icon with badge in AppShell nav, slide-out NotificationDrawer, tabbed NotificationList with mark-all-read, and NotificationCard with hover actions — the complete quick-view notification surface accessible from every page except /inbox.

## Tasks Completed

| Task | Name | Commit | Files |
|------|------|--------|-------|
| 1 | useNotifications hook + NotificationCard | a63c2c7 | useNotifications.ts, NotificationCard.tsx |
| 2 | NotificationList + NotificationDrawer + AppShell update | 035afea | NotificationList.tsx, NotificationDrawer.tsx, AppShell.tsx |

## What Was Built

**useNotifications hook** (`code/src/hooks/useNotifications.ts`):
- Fetches notifications filtered by active tab (all/unread/mentions/dismissed)
- Fetches unread count from `/api/accounts/:id/notifications/count`
- Optimistic updates for markRead, dismiss, markAllRead
- `refetch()` trigger via fetchTick increment pattern

**NotificationCard** (`code/src/components/NotificationCard.tsx`):
- 3px ivory left border on unread cards
- Hover reveals stacked eye (toggle read) + trash (dismiss) icon buttons
- Click navigates to action_url + marks read
- `relativeTime()` helper: "Xm ago" / "Xh ago" / "Xd ago" / "just now"

**NotificationList** (`code/src/components/NotificationList.tsx`):
- All / Unread / Mentions / Dismissed tab bar with underline active indicator
- Mark all read button (hidden on Dismissed tab) triggers ConfirmDialog before executing
- Empty state and loading state messages

**NotificationDrawer** (`code/src/components/NotificationDrawer.tsx`):
- Fixed right panel, 400px desktop / 100vw mobile via `min(400px, 100vw)`
- Slide-in/out via `translateX` CSS transition (200ms ease-in-out)
- Semi-transparent backdrop; click backdrop or press Escape to close
- "View all" link navigates to /inbox and closes drawer

**AppShell** (`code/src/components/AppShell.tsx`):
- `NOTIFICATION_BADGE_MAX = 99` named constant; badge renders "99+" when exceeded
- Bell icon hidden on `/inbox`; profile dropdown hidden on `/settings`
- Fetches accountId + name from `/api/accounts/me` on mount
- Polls unread count every 30s via setInterval
- Profile avatar shows initials; dropdown has Inbox + Settings links
- NotificationDrawer mounted conditionally (accountId resolved + not on /inbox)

## Deviations from Plan

**1. [Rule 2 - Missing feature] Profile avatar renders initials directly in AppShell**
- **Found during:** Task 2
- **Issue:** Avatar component requires a `name` string prop, but AppShell fetches account data asynchronously. Rather than add a loading state branch or show a broken Avatar before data loads, initials are computed inline using the same logic as Avatar's `getInitials()`.
- **Fix:** Inline initials computation using `accountName.split(/\s+/).map(w => w[0]).join('')` with `?` fallback before data loads.
- **Files modified:** AppShell.tsx only

**2. [Rule 1 - Bug] ConfirmDialog prop names corrected**
- **Found during:** Task 2
- **Issue:** Plan spec used `open` and `description` props, but actual ConfirmDialog uses `isOpen` and `message`.
- **Fix:** Used correct prop names to match existing component interface.
- **Files modified:** NotificationList.tsx

None — plan executed with minor prop-name adaptations to match existing component interfaces.

## Self-Check

- [x] useNotifications.ts exists at `code/src/hooks/useNotifications.ts`
- [x] NotificationCard.tsx exists at `code/src/components/NotificationCard.tsx`
- [x] NotificationList.tsx exists at `code/src/components/NotificationList.tsx`
- [x] NotificationDrawer.tsx exists at `code/src/components/NotificationDrawer.tsx`
- [x] AppShell.tsx updated with NOTIFICATION_BADGE_MAX, NotificationDrawer, usePathname
- [x] ConfirmDialog used in NotificationList
- [x] TypeScript: zero errors in new/modified files (pre-existing errors in gridfs/ThreadCard/MarkdownRenderer are out of scope)
- [x] Commits: a63c2c7 (Task 1), 035afea (Task 2)

## Self-Check: PASSED
