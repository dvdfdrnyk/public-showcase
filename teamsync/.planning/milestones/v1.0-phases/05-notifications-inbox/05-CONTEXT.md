# Phase 5: Notifications & Inbox - Context

**Gathered:** 2026-03-17
**Status:** Ready for planning

<domain>
## Phase Boundary

Every user has a notification inbox that captures all relevant activity across their followed projects, respects their per-event and per-project preferences, and surfaces unread items with a badge. Includes: inbox UI (drawer + full page), notification creation logic wired into existing reply/thread/project APIs, @mention parsing and autocomplete in the reply composer, a project follow system, and a `/settings` page with notification preferences and profile editing migrated from `/team`.

</domain>

<decisions>
## Implementation Decisions

### Inbox Surface
- Bell icon in the top-right nav bar opens a **slide-out drawer from the right** — this is the "quick view"
- Drawer is accessible from all pages **except `/inbox`** (where it is redundant); bell icon is hidden/suppressed on `/inbox`
- Drawer contains a link/button to navigate to the full `/inbox` page; clicking it closes the drawer and navigates
- Full `/inbox` page is a dedicated route; both surfaces share the same tab structure
- Tabs: **All / Unread / Mentions / Dismissed**
- Dismissed tab: notifications moved here are auto-deleted after 24 hours (separate from the 90-day global TTL)
- "Mark all as read" button exists on both drawer and full page; requires a confirmation dialog before executing
- Unread badge on bell icon caps at 2 digits (e.g. `99+`); controlled by a named constant `NOTIFICATION_BADGE_MAX` so developers can change it easily
- Profile picture icon in top-right nav (existing Avatar component) opens a dropdown menu containing routes to `/inbox` and `/settings`; dropdown is designed to be extensible (more items added in future)
- Profile dropdown is visible on all pages **except `/settings`**

### Notification Item Detail & Click Behavior
- Each notification card shows: **title** (templated per type), **actor name**, **project name**, **relative timestamp**, **body** (stored in DB, truncated if too long), and a short event-type description (e.g. "replied to your thread", "mentioned you")
- Clicking a card navigates to the relevant thread/project via `action_url` and **auto-marks as read on arrival**
- On hover, two stacked icon buttons appear on the right side of the card:
  - **Eye icon (top)** — toggles read/unread without navigating
  - **Trash icon (bottom)** — dismisses the notification (moves to Dismissed tab)
  - Sufficient padding between icons to prevent misclicks
- Read vs. unread: visually distinct via a **colored left border** on unread cards; other visual approaches noted for future consideration
- Dismiss ≠ mark as read — these are separate actions
- Dismissed notifications disappear from All/Unread/Mentions immediately and appear in the Dismissed tab; auto-deleted after 24 hours
- Navigation fallbacks for notifications without a primary target:
  - `digest_ready` → `/digest` (new page, part of this phase)
  - `project_removed` → `/projects`
  - All other types should have a navigable `action_url` pointing to the relevant thread or project

### Project Following System
- Users **follow projects** to receive notifications; `account.followed_projects` is a **new field** on the Account document — distinct from `account.active_projects` (active contribution) and `account.working_on_today`
- `followed_projects` is an array of `{ project_id, notify_on: { thread_reply, thread_mention, auto_thread_created, manual_thread_created, project_added, project_removed, digest } }` objects — per-project notification overrides
- Users are **auto-followed** on project creation or when added as a contributor
- **Muting = unfollowing** — there is no separate mute action; unfollowing a project suppresses all notifications from it
- When unfollowing, all unread notifications from that project are **auto-dismissed** (moved to Dismissed tab, deleted in 24 hours); manually marking one as unread restores it
- **"Follow" button** appears on both `/projects` list view (each project card) and the project detail page; shows follow/unfollow state (filled vs. outline icon)
- On follow, a **modal appears** allowing the user to configure per-type notification toggles for that project; defaults match the user's global `notify_on` preferences from settings
- A **toast** fires on successful follow/unfollow

### Notification Preferences & /settings Page
- `/settings` is a new page scaffolded in this phase
- Accessible via the profile picture dropdown in the top-right nav
- Profile editing (name, color, avatar) **migrated from `/team`** to `/settings`
- `/team` remains but is now read-only — its primary purpose is "who is working on what today"; no edit affordance remains there
- `/settings` Notifications section: per-event on/off toggles, alphabetically grouped; thread-specific events (thread_reply, thread_mention) live in a **"Followed Projects" sub-section** since they are only relevant for followed projects
- `channels` (email/Slack) and `digest_time` fields are rendered as configurable UI in settings but **not wired up** to any sending logic until email/Slack are implemented
- Profile dropdown on all pages except `/settings` itself; dropdown is extensible (other items noted as future scope)

### @Mention Autocomplete
- Typing `@` followed by **at least one letter** triggers a suggestion dropdown in the reply composer
- `@` alone, `@ ` (space), or `@ 2pm`-style usage does **not** trigger the dropdown — `@` is freely usable as a symbol
- Dropdown shows matching accounts with: **avatar + role (future field, placeholder for now) + name in the user's selected color** with ~25-40% opacity background highlight
- Tab behavior:
  - One match remaining → Tab autocompletes immediately
  - Multiple matches → Tab enters the suggestion menu; arrow keys navigate; Enter selects
- Future: groups/teams can be mentioned as a collective; group members will appear first in the suggestion list; noted as further expandable but out of scope for this phase
- Mentions render in final markdown as **colored chips**: user's selected color for bold text + ~25-40% opacity background of same color
- Unresolved `@name` (no matching account) → rendered as plain text; no notification created; no warning shown
- Mention chips are **non-interactive** for now; future click behavior (e.g. navigate to profile) noted as potential
- Raw `@name` tokens are stored in markdown; chips are a render-time decoration; editing a reply shows raw tokens — delete and re-select to change a mention
- If a mention is removed on edit, the original `thread_mention` notification stays in the recipient's inbox untouched

### Claude's Discretion
- Exact tab indicator styles (active tab underline, pill, etc.)
- Drawer animation easing and duration
- Notification card skeleton/loading states
- Empty state copy and illustration for empty inbox tabs
- Exact truncation length for notification body preview
- `/digest` page layout (beyond being a route that `digest_ready` links to)

</decisions>

<specifics>
## Specific Ideas

- Badge max constant named `NOTIFICATION_BADGE_MAX` — developer should be able to change it in one place
- Eye + trash icons stacked vertically on card hover, with clear padding between to prevent misclicks
- Follow modal defaults toggles to match global preferences — no extra configuration burden on follow
- Dismissed tab auto-clears in 24 hours (separate from the 90-day TTL that governs all notifications)
- `@ 2pm` style usage must not trigger mention autocomplete — `@` + at least one letter is the trigger threshold
- Groups/team mentions: when implemented, group members appear first in the suggestion dropdown
- Profile dropdown in nav is a shell for future expansion — `/settings` and `/inbox` routes added now, more to come

</specifics>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Notification schema, types, and creation logic
- `TEAM-SYNC.md` §3.6 — `notifications` collection schema, all notification types, `createNotification()` function, `markAsRead()` / `markAllAsRead()` logic, @mention parsing spec
- `code/src/models/Notification.ts` — Mongoose model with TTL index and all indexes already defined
- `code/src/models/Account.ts` — `notification_preferences`, `unread_count`, `active_projects` fields already on schema; `followed_projects` is a **new field** to add

### API routes
- `TEAM-SYNC.md` §4 (API table) — All notification routes: `GET /api/accounts/:id/notifications`, `GET /api/accounts/:id/notifications/count`, `PATCH /api/notifications/:notificationId/read`, `POST /api/accounts/:id/notifications/read-all`, `PATCH /api/notifications/:notificationId/dismiss`, `PATCH /api/accounts/:id/notifications/preferences`

### Notification integration points
- `TEAM-SYNC.md` §8.2 (integration points table) — Where `createNotification()` must be called: reply POST, thread POST, project membership changes, CRON runs
- `code/src/app/api/updates/[threadId]/replies/route.ts` — Existing reply POST route; needs `createNotification()` calls for `thread_reply` and `thread_mention` wired in here
- `code/src/app/api/projects/[id]/updates/route.ts` — Existing thread POST route; needs `manual_thread_created` notification calls

### Phase requirements
- `.planning/REQUIREMENTS.md` — NOTF-01 through NOTF-12, ACCT-04
- `.planning/ROADMAP.md` §Phase 5 — Success criteria

### Existing patterns to follow
- `code/src/lib/recordManualActivity.ts` — Pattern for shared lib functions (connectDB internally, callers don't manage connection)
- `code/src/components/Toast.tsx` + `code/src/hooks/useToast.ts` — Existing toast system used for follow/unfollow feedback
- `code/src/components/AppShell.tsx` — Nav bar to extend with bell icon, badge, and profile dropdown
- `code/src/components/ConfirmDialog.tsx` — Existing confirmation dialog pattern; reuse for "mark all as read" confirmation

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- `AppShell.tsx` — Nav bar; needs bell icon + badge + profile avatar dropdown added; currently only has Projects/Team links
- `Avatar.tsx` — Existing avatar component with initials fallback; use for profile icon in nav dropdown and mention autocomplete dropdown
- `ConfirmDialog.tsx` — Reuse for "mark all as read" confirmation dialog
- `Toast.tsx` + `useToast.ts` — Reuse for follow/unfollow toast feedback
- `DestructiveButton.tsx` + `DeleteConfirmDialog.tsx` — Reuse patterns for any destructive actions in inbox

### Established Patterns
- `withAuth` HOF — All new API routes must wrap with `withAuth`; injected `req.user` is the authenticated account
- `connectDB()` called internally in lib functions — `createNotification()` should follow same pattern as `recordManualActivity.ts`
- `returnDocument: 'after'` — Use instead of deprecated `{ new: true }` in findByIdAndUpdate calls
- Tailwind v4 dynamic colors — Use inline `style={{ backgroundColor }}` for dynamic colors (e.g. mention chip background); dynamic class strings are purged
- `useMemo` for derived display state — Follow ThreadList pattern for filtering/sorting notifications client-side

### Integration Points
- `POST /api/updates/:threadId/replies` — Wire `thread_reply` + `thread_mention` notifications here; @mention parsing happens at reply creation
- `POST /api/projects/:id/updates` — Wire `manual_thread_created` notifications here for project `followed_projects` members
- `PATCH /api/accounts/:id` — Already handles profile updates; extend to accept `followed_projects` changes
- `Account` model — Add `followed_projects` array field with `{ project_id, notify_on }` shape
- `ReplyComposer.tsx` — Add @mention autocomplete dropdown here; needs account list fetched for suggestions

</code_context>

<deferred>
## Deferred Ideas

- **Group/team @mentions** — When accounts belong to teams/groups, groups appear first in mention suggestions; groups can be mentioned as a collective; noted as further expandable beyond even that
- **Mention chip click behavior** — Clicking `@name` chip could navigate to profile or trigger some action; non-interactive for now
- **Expanded inbox sorting on full `/inbox` page** — Full page could have more sort/filter options beyond tabs; drawer stays simpler
- **Additional profile dropdown items** — Dropdown is a shell; more routes/actions to be added in future milestones
- **Email/Slack channel delivery** — `channels` and `digest_time` are configurable in settings UI but sending logic deferred until those integrations exist
- **Role field on accounts** — Shown in @mention autocomplete dropdown as a placeholder; fully customizable role is a future settings/profile feature
- **Mention chip interactivity** — e.g. clicking `@jake` navigates to their profile on `/team`; deferred

</deferred>

---

*Phase: 05-notifications-inbox*
*Context gathered: 2026-03-17*
