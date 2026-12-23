---
title: "Perf leftovers — five small items deliberately skipped during the 2026-07-02 perf pass"
created: 2026-07-02
target_milestone: "v2.x perf"
priority: low
source: "2026-07-02 perf triage session — flagged in the live-metrics report but judged too small to block the main batches. None moves the needle much individually; do them as one cleanup pass."
trigger: |
  Next perf/cleanup pass, or whenever one of these graduates from annoyance to problem
  (e.g. team growth makes the poll endpoint cost real, or /projects first-load JS matters
  on mobile).
related:
  - .planning/todos/pending/2026-07-02-project-preload-cache-warming.md (the big remaining perf item)
  - .planning/todos/pending/2026-07-02-tier2-cloudfront-migration.md (transport-level fix)
---

# Perf leftovers (small)

Context: the 2026-07-02 perf branch (`perf/page-load-diet`) fixed the big items (router
cache reuse, code-splitting, SSR GitHub diet, poller gating, SW api-caching). These five
were measured/observed but deliberately left:

1. **`manifest.webmanifest` re-fetched on every soft navigation** (18–182 ms each, measured
   live). Likely framework/browser behavior around the `<link rel="manifest">` in the app
   shell. Investigate whether Next re-evaluates the link per client-side nav; if it's ours,
   fix; if it's browser behavior, close as wontfix. Low value — it's off the critical path.

2. **Double unread-count fetch on page load.** AppShell fires its own
   `/api/accounts/{id}/notifications/count` on mount AND the always-mounted
   NotificationDrawer's `useNotifications` hook fetches the same count (plus a full
   notifications list) on mount, even while the drawer is closed. Two count sources feed
   the same `unreadCount` state via different paths (AppShell's poll + drawer's
   `onCountChange`). Cleanup: single source of truth — either drop AppShell's initial
   fetch and let the drawer own it, or gate `useNotifications`' list fetch on first drawer
   open (add an `enabled` option to the hook). Saves 2 requests per hard load.

3. **`/api/notifications/poll` is the one heavy endpoint** — 138 ms server-side (envoy),
   451 ms client-observed; everything else serves in 6–15 ms. Fires on inbox surfaces
   (poll_interval_seconds: 60). Profile the handler (GitHub notifications fetch +
   InboxCache 'notifications' kind?) and see if a conditional-request (If-Modified-Since,
   already modeled in InboxCache) or a longer interval is warranted.

4. **`/projects` first-load JS still carries ~430 KB it mostly doesn't need**: the 315 KB
   markdown pipeline chunk (pulled by ProjectCard → DescriptionRenderer for one-line card
   descriptions) and 117 KB framer-motion (card/row entrance animation only). Options:
   a lightweight DescriptionRenderer that handles the tiny markdown subset descriptions
   actually use (or plain text) so the full remark/rehype chain lazy-loads only where full
   markdown renders (threads/overview); swap framer-motion entrances for CSS transitions
   (per the relative-positioning/CSS-first preference). Do this only with before/after
   bundle numbers — the win is real but modest on desktop.

5. **`/api/accounts` still over-fetches for the client**: the 2026-07-02 security fix
   stripped `password_hash` + the encrypted OAuth token blobs, but every signed-in client
   still receives each member's full notification-prefs object (and other non-display
   fields). Not a secret leak — just payload + privacy hygiene. Define an explicit
   projection of what list consumers actually render (name, avatar, tag_color,
   working_on_today, pinned_projects, followed_projects…) and trim the rest. Check
   TeamPage/settings team-management consumers before cutting.

Verification bar for the pass: tsc clean + full suite green + a quick live sweep of
/projects, /team, the drawer, and an inbox surface (items 2–3 change fetch behavior).
