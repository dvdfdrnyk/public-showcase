# Phase 5: Notifications & Inbox - Research

**Researched:** 2026-03-17
**Domain:** In-app notification system, inbox UI, @mention parsing, project follow system, /settings page
**Confidence:** HIGH

---

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions

**Inbox Surface**
- Bell icon in the top-right nav bar opens a slide-out drawer from the right (quick view)
- Drawer accessible from all pages except /inbox (bell icon hidden/suppressed on /inbox)
- Drawer contains link/button to navigate to full /inbox page; clicking closes drawer and navigates
- Full /inbox page is a dedicated route; both surfaces share the same tab structure
- Tabs: All / Unread / Mentions / Dismissed
- Dismissed tab: notifications moved here are auto-deleted after 24 hours (separate from 90-day global TTL)
- "Mark all as read" button exists on both drawer and full page; requires confirmation dialog before executing
- Unread badge on bell icon caps at 2 digits (e.g. `99+`); controlled by named constant `NOTIFICATION_BADGE_MAX`
- Profile picture icon in top-right nav opens a dropdown menu containing routes to /inbox and /settings; dropdown extensible
- Profile dropdown visible on all pages except /settings

**Notification Item Detail & Click Behavior**
- Each notification card shows: title (templated per type), actor name, project name, relative timestamp, body (stored in DB, truncated if too long), and a short event-type description
- Clicking a card navigates to relevant thread/project via action_url and auto-marks as read on arrival
- On hover, two stacked icon buttons appear on the right side of the card:
  - Eye icon (top) — toggles read/unread without navigating
  - Trash icon (bottom) — dismisses the notification (moves to Dismissed tab)
  - Sufficient padding between icons to prevent misclicks
- Read vs. unread: visually distinct via a colored left border on unread cards
- Dismiss != mark as read — these are separate actions
- Dismissed notifications disappear from All/Unread/Mentions immediately and appear in Dismissed tab; auto-deleted after 24 hours
- Navigation fallbacks: `digest_ready` → /digest, `project_removed` → /projects, all others have navigable action_url

**Project Following System**
- Users follow projects to receive notifications; `account.followed_projects` is a new field on Account document
- `followed_projects` is an array of `{ project_id, notify_on: { thread_reply, thread_mention, auto_thread_created, manual_thread_created, project_added, project_removed, digest } }` objects
- Users are auto-followed on project creation or when added as a contributor
- Muting = unfollowing — no separate mute action; unfollowing suppresses all notifications from that project
- When unfollowing, all unread notifications from that project are auto-dismissed; manually marking one as unread restores it
- Follow button appears on both /projects list view and project detail page; shows follow/unfollow state (filled vs. outline icon)
- On follow, modal appears allowing user to configure per-type notification toggles; defaults match user's global notify_on prefs
- Toast fires on successful follow/unfollow

**Notification Preferences & /settings Page**
- /settings is a new page scaffolded in this phase
- Accessible via profile picture dropdown in top-right nav
- Profile editing (name, color, avatar) migrated from /team to /settings
- /team remains but is now read-only — primary purpose is "who is working on what today"; no edit affordance
- /settings Notifications section: per-event on/off toggles, alphabetically grouped; thread-specific events live in "Followed Projects" sub-section
- `channels` (email/Slack) and `digest_time` fields rendered as configurable UI but NOT wired up to any sending logic
- Profile dropdown on all pages except /settings itself; extensible

**@Mention Autocomplete**
- Typing @ followed by at least one letter triggers suggestion dropdown in reply composer
- @ alone, @ (space), or @ 2pm-style usage does NOT trigger dropdown
- Dropdown shows matching accounts with: avatar + role (future field, placeholder for now) + name in user's selected color with ~25-40% opacity background highlight
- Tab behavior: one match remaining → Tab autocompletes immediately; multiple matches → Tab enters suggestion menu; arrow keys navigate; Enter selects
- Mentions render in final markdown as colored chips: user's selected color for bold text + ~25-40% opacity background of same color
- Unresolved @name (no matching account) → rendered as plain text; no notification created; no warning shown
- Mention chips are non-interactive for now
- Raw @name tokens stored in markdown; chips are render-time decoration; editing shows raw tokens — delete and re-select to change
- If a mention is removed on edit, the original thread_mention notification stays in recipient's inbox untouched

### Claude's Discretion
- Exact tab indicator styles (active tab underline, pill, etc.)
- Drawer animation easing and duration
- Notification card skeleton/loading states
- Empty state copy and illustration for empty inbox tabs
- Exact truncation length for notification body preview
- /digest page layout (beyond being a route that digest_ready links to)

### Deferred Ideas (OUT OF SCOPE)
- Group/team @mentions
- Mention chip click behavior
- Expanded inbox sorting on full /inbox page
- Additional profile dropdown items
- Email/Slack channel delivery
- Role field on accounts
- Mention chip interactivity
</user_constraints>

---

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|-----------------|
| NOTF-01 | User can view their notification inbox (chronological, newest first, unread badge) | Notification model + query patterns confirmed in TEAM-SYNC.md §3.6 and §5.7; badge reads from accounts.unread_count |
| NOTF-02 | User can filter inbox by read/unread and notification type | 4-tab UI (All/Unread/Mentions/Dismissed) + query patterns confirmed in §5.7 |
| NOTF-03 | User can mark individual notifications as read (decrements unread_count) | markAsRead() function spec in §3.6; PATCH /api/notifications/:id/read route in §4 |
| NOTF-04 | User can mark all notifications as read | markAllAsRead() function spec in §3.6; POST /api/accounts/:id/notifications/read-all route in §4 |
| NOTF-05 | User can dismiss a notification (hidden from inbox, not deleted) | dismissed field on Notification model; PATCH /api/notifications/:id/dismiss route; 24-hour auto-delete for Dismissed tab |
| NOTF-06 | createNotification() enforces preference checks, mute list, self-notification rule | Full implementation spec in §3.6; existing Account model has all preference fields |
| NOTF-07 | thread_reply notifications sent to thread creator + contributors + prior repliers (excluding author) | Recipient derivation pattern from §3.6 notification types table; wired into reply POST route |
| NOTF-08 | @username mentions in replies trigger thread_mention notifications | @mention parser spec in §3.6; parser runs after reply save; case-insensitive name lookup |
| NOTF-09 | auto_thread_created notifications sent to all project active_workers on CRON run | Type defined in §3.6; integration point is CRON job 8.1 (Phase 6 scope) |
| NOTF-10 | manual_thread_created notifications sent to project active_workers (excluding creator) | Integration point: POST /api/projects/:id/updates route already exists; needs createNotification() calls |
| NOTF-11 | project_added / project_removed notifications sent to affected user | Integration point: PATCH /api/projects/:id when active_workers changes; types defined in §3.6 |
| NOTF-12 | TTL index auto-deletes notifications older than 90 days | TTL index already created on Notification model (expireAfterSeconds: 7776000) — confirmed in Notification.ts |
| ACCT-04 | User can configure notification preferences (channels, digest time, per-event toggles, muted projects) | /settings page with preferences section; Account model already has notification_preferences field |
</phase_requirements>

---

## Summary

Phase 5 builds the complete in-app notification system for team-sync. The data layer is essentially done: the `Notification` Mongoose model is created with all correct fields, types, and indexes (including the 90-day TTL) — confirmed by reading `code/src/models/Notification.ts`. The `Account` model already has `notification_preferences`, `unread_count`, and all the fields needed for preferences and badge counting. The primary work is: (1) implementing the `createNotification()` lib function and wiring it into existing API routes, (2) building the inbox UI (drawer + full page), (3) building the @mention autocomplete in `ReplyComposer`, (4) implementing the project follow system with the new `followed_projects` account field, and (5) building the `/settings` page.

The notification spec in `TEAM-SYNC.md §3.6` is the authoritative source and is complete — it documents all 8 notification types, `createNotification()` logic, `markAsRead()` and `markAllAsRead()` logic, @mention parsing rules, and query patterns. The CONTEXT.md decisions add a significant new layer on top of the base spec: the `followed_projects` field (replacing `muted_projects` as the follow/mute mechanism), the drawer vs. full-page dual surface, the 24-hour Dismissed tab auto-delete (separate from 90-day TTL), and the @mention autocomplete trigger rules.

The phase is well-contained. It does not depend on Phase 4 (Activity & Heartbeat) being complete. The reply route and thread-create route already exist and just need `createNotification()` calls added. The project membership change route (`PATCH /api/projects/:id`) already exists and needs two new notification calls for `project_added` / `project_removed` events.

**Primary recommendation:** Build `createNotification()` as a lib function first (modeled on `recordManualActivity.ts`), then wire it into all three integration points, then build the inbox UI and settings page.

---

## Standard Stack

### Core (all already installed)

| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| mongoose | installed | Notification + Account model queries | Already in use project-wide |
| Next.js App Router | installed | `/inbox`, `/settings`, `/digest` routes + API routes | Project standard |
| Tailwind CSS v4 | installed | All UI styling | Project standard |
| react-markdown + remark-gfm + rehype-sanitize | installed | Render @mention chips in reply body | Already used in `MarkdownRenderer.tsx` |

### Supporting

| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| mongodb-memory-server | installed | In-memory MongoDB for Vitest tests | All Wave 0 test stubs for new routes |
| vitest | installed | Test runner | All new test files follow existing `.test.ts` pattern |

### No New Dependencies Needed

All libraries required for Phase 5 are already installed. Do NOT add any notification-specific libraries (e.g., react-hot-toast, socket.io). The existing `useToast` / `Toast.tsx` system handles toasts. No real-time push is in scope (polling is acceptable for v1 per REQUIREMENTS.md).

**Installation:**
```bash
# No new packages needed — all dependencies already in code/package.json
```

---

## Architecture Patterns

### Recommended Project Structure (new files only)

```
code/src/
├── lib/
│   └── createNotification.ts       # Centralized notification creation (like recordManualActivity.ts)
├── app/
│   ├── inbox/
│   │   └── page.tsx                # Full /inbox page (SSR shell + client component)
│   ├── settings/
│   │   └── page.tsx                # /settings page (SSR shell + client component)
│   ├── digest/
│   │   └── page.tsx                # /digest page (stub route for digest_ready links)
│   └── api/
│       ├── accounts/[id]/
│       │   ├── notifications/
│       │   │   ├── route.ts        # GET /api/accounts/:id/notifications
│       │   │   ├── count/route.ts  # GET /api/accounts/:id/notifications/count
│       │   │   └── read-all/route.ts  # POST /api/accounts/:id/notifications/read-all
│       │   └── notifications/preferences/route.ts  # PATCH /api/accounts/:id/notifications/preferences
│       └── notifications/[notificationId]/
│           ├── route.ts            # PATCH /api/notifications/:id/read
│           └── dismiss/route.ts    # PATCH /api/notifications/:id/dismiss
└── components/
    ├── NotificationDrawer.tsx      # Slide-out right drawer
    ├── NotificationList.tsx        # Shared tab+list component (used by drawer and /inbox)
    ├── NotificationCard.tsx        # Individual notification card with hover actions
    └── FollowModal.tsx             # Follow project with per-type toggle configuration
```

### Pattern 1: createNotification() as a Lib Function

**What:** A centralized async function that creates notification documents and increments `unread_count`. Modeled exactly on `recordManualActivity.ts` — calls `connectDB()` internally, callers never manage connection.

**When to use:** Every place a notifiable event fires. Never insert directly into the `notifications` collection.

**Example:**
```typescript
// Source: TEAM-SYNC.md §3.6 + code/src/lib/recordManualActivity.ts pattern
import { connectDB } from '@/lib/db';
import Notification from '@/models/Notification';
import Account from '@/models/Account';
import mongoose from 'mongoose';

type NotificationType =
  | 'thread_reply' | 'thread_mention' | 'auto_thread_created'
  | 'manual_thread_created' | 'project_added' | 'project_removed' | 'digest_ready';

const NOTIFY_ON_KEY_MAP: Record<NotificationType, string> = {
  thread_reply: 'thread_reply',
  thread_mention: 'thread_mention',
  auto_thread_created: 'auto_thread_created',
  manual_thread_created: 'thread_reply', // shares key per TEAM-SYNC.md §3.6 type table
  project_added: 'project_added',
  project_removed: 'project_removed',
  digest_ready: 'digest',
};

export async function createNotification(params: {
  recipientId: mongoose.Types.ObjectId;
  type: NotificationType;
  projectId?: mongoose.Types.ObjectId | null;
  threadId?: mongoose.Types.ObjectId | null;
  replyId?: mongoose.Types.ObjectId | null;
  actorId?: mongoose.Types.ObjectId | null;
  title: string;
  body?: string | null;
  actionUrl?: string | null;
}): Promise<void> {
  const { recipientId, type, actorId } = params;

  // 1. Self-notification guard
  if (actorId && actorId.equals(recipientId)) return;

  await connectDB();

  // 2. Load recipient preferences
  const account = await Account.findById(recipientId).lean();
  if (!account) return;

  // 3. in_app_enabled check
  if (!account.notification_preferences.in_app_enabled) return;

  // 4. Per-event preference check
  const notifyOnKey = NOTIFY_ON_KEY_MAP[type] as keyof typeof account.notification_preferences.notify_on;
  if (account.notification_preferences.notify_on[notifyOnKey] === false) return;

  // 5. followed_projects mute check (NEW — replaces muted_projects for Phase 5)
  // If user has followed_projects, check if the project is not in the list (unfollowed = muted)
  // Fall back to muted_projects for backward compat during transition
  if (params.projectId) {
    const muted = account.notification_preferences.muted_projects
      ?.some((id: mongoose.Types.ObjectId) => id.equals(params.projectId!));
    if (muted) return;
  }

  // 6. Insert notification
  await Notification.create({
    recipient_id: recipientId,
    type,
    read: false,
    dismissed: false,
    project_id: params.projectId ?? null,
    thread_id: params.threadId ?? null,
    reply_id: params.replyId ?? null,
    actor_id: actorId ?? null,
    title: params.title,
    body: params.body ? params.body.substring(0, 140) : '',
    action_url: params.actionUrl ?? null,
  });

  // 7. Increment unread_count
  await Account.updateOne({ _id: recipientId }, { $inc: { unread_count: 1 } });
}
```

### Pattern 2: @Mention Parser

**What:** A pure function that extracts `@name` tokens from a markdown body string. Runs server-side after a reply is saved (never before — spec mandates this to prevent phantom notifications on failed saves).

**When to use:** In `POST /api/updates/:threadId/replies` after the reply document is pushed.

**Example:**
```typescript
// Source: TEAM-SYNC.md §3.6 @Mentions section
// Regex: @ followed by at least 1 letter/digit/hyphen/underscore, NOT preceded by @ or alphanumeric
// Trigger rule from CONTEXT.md: @letter (at least 1 letter after @) — @ alone or @ followed by space/number does NOT trigger
export function parseMentions(body: string): string[] {
  // Match @word where word starts with a letter (not digit/space/symbol)
  const regex = /@([A-Za-z][A-Za-z0-9 _-]*)/g;
  const matches: string[] = [];
  let match;
  while ((match = regex.exec(body)) !== null) {
    // Trim trailing spaces from multi-word names matched by the greedy pattern
    matches.push(match[1].trim());
  }
  return [...new Set(matches)]; // deduplicate
}

// In the reply route, after save:
const mentionNames = parseMentions(newReply.body);
for (const name of mentionNames) {
  const mentioned = await Account.findOne({ name: { $regex: new RegExp(`^${name}$`, 'i') } }).lean();
  if (mentioned && !mentioned._id.equals(user._id)) {
    await createNotification({
      recipientId: mentioned._id,
      type: 'thread_mention',
      projectId: thread.project_id,
      threadId: thread._id,
      replyId: newReply._id,
      actorId: user._id,
      title: `${user.name} mentioned you`,
      body: newReply.body,
      actionUrl: `/projects/${thread.project_id}/threads/${thread._id}`,
    });
  }
}
```

### Pattern 3: Mention Chip Rendering

**What:** A custom `react-markdown` component that renders `@Name` tokens as colored chips at render time. The raw markdown stores plain `@Name` text; the chip is purely visual.

**When to use:** In `MarkdownRenderer.tsx` — add a text node transform that detects `@name` patterns in text content and wraps matches with a styled `<span>`.

**Example:**
```typescript
// Source: CONTEXT.md @Mention decisions + Phase 2/3 UI-SPEC Tailwind v4 dynamic color constraint
// Dynamic color MUST use inline style — NOT dynamic Tailwind class strings (purged at build time)
function renderTextWithMentions(text: string, accounts: AccountDocument[]) {
  const parts = text.split(/(@[A-Za-z][A-Za-z0-9 _-]*)/g);
  return parts.map((part, i) => {
    if (!part.startsWith('@')) return part;
    const name = part.slice(1);
    const account = accounts.find(a => a.name.toLowerCase() === name.toLowerCase());
    if (!account) return part; // Unresolved → plain text (per CONTEXT.md)
    const hex = account.tag_color; // e.g. "#3B82F6"
    // ~30% opacity background: append hex alpha or use rgba
    return (
      <span
        key={i}
        style={{
          color: hex,
          backgroundColor: hex + '4D', // 4D ≈ 30% opacity in hex
          fontWeight: 600,
          padding: '0 4px',
        }}
      >
        {part}
      </span>
    );
  });
}
```

### Pattern 4: Dismissed 24-Hour Auto-Delete

**What:** The Dismissed tab shows `dismissed: true` notifications. These need to be cleaned up 24 hours after being dismissed, separately from the 90-day TTL which governs all notifications.

**Implementation approach:** The Notification schema currently has a single TTL on `created_at` (90 days). The 24-hour delete for dismissed items requires a separate mechanism. Two options:

**Option A (recommended): Add a `dismissed_at` field + second TTL index on the Notification model.**
```typescript
// Add to NotificationSchema:
dismissed_at: { type: Date, default: null }
// Add index:
NotificationSchema.index({ dismissed_at: 1 }, { expireAfterSeconds: 86400, partialFilterExpression: { dismissed: true } });
// When dismissing, also set dismissed_at: new Date()
```

**Option B: Scheduled cleanup API route.** A periodic fetch from the client or a separate CRON that deletes `{ dismissed: true, dismissed_at: { $lt: 24h ago } }`. Less clean — prefer Option A.

**Recommended:** Use Option A. The `dismissed_at` field is set when `dismissed` is set to `true` in the PATCH dismiss route. The partial TTL index fires MongoDB's TTL mechanism for dismissed documents only.

### Pattern 5: followed_projects Field on Account

**What:** New array field on `Account` documenting which projects a user follows and their per-project notification overrides. Must be added to the Account Mongoose schema.

**When to use:** This replaces the simple `muted_projects` concept from the base spec. Users who are not in `followed_projects` for a project are effectively muted for that project.

**Schema addition:**
```typescript
// Add to AccountDocument interface and AccountSchema:
followed_projects: Array<{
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
}>;
```

**Auto-follow logic (in project creation and active_workers update routes):**
```typescript
// When a user is added to a project's active_workers (PATCH /api/projects/:id)
// OR when a user creates a project (POST /api/projects)
// → $push followed_projects with defaults matching their global notify_on prefs
```

**Unfollow auto-dismiss:**
```typescript
// When user unfollows (removes from followed_projects):
// Auto-dismiss all unread notifications from that project_id:
await Notification.updateMany(
  { recipient_id: userId, project_id: projectId, read: false, dismissed: false },
  { $set: { dismissed: true, dismissed_at: new Date() } }
);
```

### Pattern 6: @Mention Autocomplete in ReplyComposer

**What:** Client-side autocomplete that detects `@` + letter trigger in the textarea, shows a floating dropdown, and inserts the selected name as plain text.

**Key implementation details from CONTEXT.md:**
- Trigger: `@` followed by at least 1 letter character (not space, not digit)
- `@ ` (space) and `@2pm` style usage must NOT trigger
- Accounts list fetched once on ReplyComposer mount via `GET /api/accounts`
- Dropdown positioned relative to the `@` character's cursor position
- Tab behavior: 1 match → autocomplete immediately; multiple → enter menu; arrow keys + Enter navigate

```typescript
// Trigger detection in onChange handler:
function detectMentionTrigger(body: string, cursorPos: number): string | null {
  // Walk backwards from cursor to find an @ that is followed by at least 1 letter
  const textBefore = body.slice(0, cursorPos);
  const match = textBefore.match(/@([A-Za-z][A-Za-z0-9 ]*)$/);
  return match ? match[1] : null; // returns the partial name typed so far, or null
}
```

### Anti-Patterns to Avoid

- **Direct notification inserts:** Never do `Notification.create(...)` outside of `createNotification()`. The function handles preference checks, self-notification prevention, and unread_count — skipping it produces incorrect badge counts and breaks mute/preference settings.
- **Running @mention parser before reply save:** The spec explicitly mandates the parser runs AFTER the reply is saved to prevent phantom notifications on failed saves.
- **Dynamic Tailwind class strings for mention chip colors:** Tailwind v4 purges dynamic class strings at build time. Always use inline `style={{ color: hex, backgroundColor: hex + '4D' }}`.
- **Decrementing unread_count without checking modifiedCount:** `markAsRead()` must check `result.modifiedCount > 0` before decrementing — the notification may already be read.
- **Bulk unread_count decrement without accurate count:** `markAllAsRead()` must count unread documents first, then decrement by exactly that count (not by -1 in a loop). See TEAM-SYNC.md §3.6 for the correct pattern.
- **Querying notifications collection for badge count:** The badge reads from `accounts.unread_count` — no aggregation. Never query the full notifications collection for the badge number.

---

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Notification TTL cleanup (90 days) | Custom CRON or delete job | MongoDB TTL index on `created_at` | Already on Notification model; zero application code needed |
| Dismissed 24-hour cleanup | Polling/cleanup endpoint | `dismissed_at` field + partial TTL index | Single index handles it atomically at MongoDB level |
| Toast feedback | Custom toast system | `useToast` + `Toast.tsx` | Already built and wired into AppShell context |
| Confirmation dialogs | New dialog component | `ConfirmDialog.tsx` | Already built with correct focus-Cancel-by-default UX |
| Avatar in notification card / mention dropdown | Custom initials display | `Avatar.tsx` | Already handles URL + initials fallback + tag_color border |
| Badge count overflow display | Custom format function | `NOTIFICATION_BADGE_MAX` constant + ternary | Simple `count > NOTIFICATION_BADGE_MAX ? '99+' : count` |

**Key insight:** All UI primitives needed for this phase are already built. The work is wiring them together and adding the new notification-specific surfaces.

---

## Common Pitfalls

### Pitfall 1: unread_count Drift

**What goes wrong:** The `unread_count` field on Account becomes inconsistent with the actual count of `read: false, dismissed: false` notifications.

**Why it happens:** Any code path that creates/reads/dismisses notifications outside `createNotification()` / `markAsRead()` / `markAllAsRead()` bypasses the counter increment/decrement. Bugs include: marking dismissed notifications as read (double-decrement), not checking `modifiedCount` before decrementing, or bulk operations that skip the counter.

**How to avoid:** Only ever touch `unread_count` through the three centralized functions. In `markAsRead()`, always check `result.modifiedCount > 0` before decrementing. In `markAllAsRead()`, capture the pre-update unread count with `countDocuments` first.

**Warning signs:** Badge shows 5 but inbox shows 0 unread, or vice versa.

### Pitfall 2: @Mention Parser Runs Before Reply Save

**What goes wrong:** Notifications are created for a reply that subsequently fails to save (e.g., validation error), leaving phantom mention notifications.

**Why it happens:** Parser called before `Update.updateOne(...)` returns successfully.

**How to avoid:** Per TEAM-SYNC.md §3.6: "The mention parser must run AFTER the reply is saved, not before." In the reply route, only call `parseMentions()` after `Update.updateOne()` resolves successfully.

### Pitfall 3: @Mention Trigger with Digits or Space

**What goes wrong:** `@2pm` or `@ something` opens the autocomplete dropdown when it should not.

**Why it happens:** Regex matches `@` followed by any word character, including digits.

**How to avoid:** The trigger regex must require the character immediately after `@` to be a letter (A-Z, a-z). Pattern: `/@([A-Za-z][A-Za-z0-9 ]*)$/` — first character after @ must be `[A-Za-z]`.

### Pitfall 4: Dismissed 24h vs 90-Day TTL Conflict

**What goes wrong:** Dismissed notifications survive longer than 24 hours because the 90-day TTL is the only active index.

**Why it happens:** The existing TTL index is on `created_at` with `expireAfterSeconds: 7776000`. There is no mechanism to expire dismissed items sooner.

**How to avoid:** Add `dismissed_at` field to the Notification schema. Set it when `dismissed: true`. Add a partial TTL index: `{ dismissed_at: 1 }, { expireAfterSeconds: 86400, partialFilterExpression: { dismissed: true } }`.

### Pitfall 5: followed_projects Not Initialized on Existing Accounts

**What goes wrong:** Existing accounts have no `followed_projects` field. The follow/mute logic crashes or produces undefined behavior when reading the array.

**Why it happens:** The field is new — it only exists on accounts created after the migration.

**How to avoid:** Add `followed_projects: { type: [followedProjectSchema], default: [] }` in the Account schema with an explicit `default: []`. When reading, always treat missing field as empty array. On first follow/unfollow action, create the field via $push / $pull with `upsert` semantics.

### Pitfall 6: Bell Icon Shown on /inbox

**What goes wrong:** The drawer bell icon appears on /inbox, which is the full inbox page itself — making the drawer redundant and confusing.

**Why it happens:** AppShell renders unconditionally.

**How to avoid:** In AppShell, read `usePathname()` and conditionally suppress the bell icon when `pathname === '/inbox'`. Similarly suppress the profile dropdown on `/settings`.

### Pitfall 7: manual_thread_created notify_on Key

**What goes wrong:** The `manual_thread_created` notification type is incorrectly mapped to a non-existent preference key.

**Why it happens:** Per TEAM-SYNC.md §3.6 type table, `manual_thread_created` maps to the `thread_reply` key in `notify_on` (not a separate `manual_thread_created` key). If an implementor assumes a 1:1 mapping by type name, the preference check will always return undefined (and likely default to sending).

**How to avoid:** Use the `NOTIFY_ON_KEY_MAP` pattern (see Pattern 1 above). `manual_thread_created` → `'thread_reply'` per spec.

---

## Code Examples

### Wiring createNotification() into the Reply Route

```typescript
// Source: code/src/app/api/updates/[threadId]/replies/route.ts (existing file to modify)
// Add AFTER the Update.updateOne() call and recordManualActivity() call:

// Collect recipients for thread_reply notifications
const replyAuthorId = user._id;
const recipientIds = new Set<string>();

// Thread creator (if manual thread)
if (thread.author_id && !thread.author_id.equals(replyAuthorId)) {
  recipientIds.add(thread.author_id.toString());
}
// Contributors
for (const cId of (thread.contributors ?? [])) {
  if (!cId.equals(replyAuthorId)) recipientIds.add(cId.toString());
}
// Prior repliers
for (const r of (thread.replies ?? [])) {
  if (r.author_id && !r.author_id.equals(replyAuthorId)) {
    recipientIds.add(r.author_id.toString());
  }
}

const actionUrl = `/projects/${thread.project_id}/threads/${thread._id}`;
for (const rid of recipientIds) {
  await createNotification({
    recipientId: new mongoose.Types.ObjectId(rid),
    type: 'thread_reply',
    projectId: thread.project_id,
    threadId: thread._id,
    replyId: newReply._id,
    actorId: replyAuthorId,
    title: `${user.name} replied to a thread`,
    body: newReply.body,
    actionUrl,
  });
}

// @mention notifications
const mentionNames = parseMentions(newReply.body);
for (const name of mentionNames) {
  const mentioned = await Account.findOne({
    name: { $regex: new RegExp(`^${name}$`, 'i') }
  }).lean();
  if (mentioned && !new mongoose.Types.ObjectId(mentioned._id).equals(replyAuthorId)) {
    await createNotification({
      recipientId: mentioned._id,
      type: 'thread_mention',
      projectId: thread.project_id,
      threadId: thread._id,
      replyId: newReply._id,
      actorId: replyAuthorId,
      title: `${user.name} mentioned you`,
      body: newReply.body,
      actionUrl,
    });
  }
}
```

### Badge Component

```typescript
// Source: CONTEXT.md — NOTIFICATION_BADGE_MAX constant
export const NOTIFICATION_BADGE_MAX = 99;

// Usage in AppShell:
const displayCount = unreadCount > NOTIFICATION_BADGE_MAX
  ? `${NOTIFICATION_BADGE_MAX}+`
  : String(unreadCount);
```

### Notification Card Hover Actions (CSS approach)

```typescript
// Source: CONTEXT.md notification card decisions
// Tailwind group hover pattern (static class strings — purge safe)
<div className="group relative flex items-start gap-3 p-4 border-l-[3px]"
  style={{ borderLeftColor: notification.read ? 'transparent' : notification.actor?.tag_color ?? '#6366f1' }}
>
  {/* card content */}
  <div className="absolute right-3 top-1/2 -translate-y-1/2 hidden group-hover:flex flex-col gap-1">
    {/* Eye icon — toggle read */}
    <button aria-label="Toggle read" className="w-6 h-6 flex items-center justify-center ...">
      <EyeIcon />
    </button>
    {/* Trash icon — dismiss */}
    <button aria-label="Dismiss" className="w-6 h-6 flex items-center justify-center ...">
      <TrashIcon />
    </button>
  </div>
</div>
```

### Notification Queries

```typescript
// Source: TEAM-SYNC.md §5.7
// All tab (non-dismissed)
Notification.find({ recipient_id: userId, dismissed: false }).sort({ created_at: -1 })
// Unread tab
Notification.find({ recipient_id: userId, read: false, dismissed: false }).sort({ created_at: -1 })
// Mentions tab
Notification.find({ recipient_id: userId, type: 'thread_mention', dismissed: false }).sort({ created_at: -1 })
// Dismissed tab
Notification.find({ recipient_id: userId, dismissed: true }).sort({ created_at: -1 })
```

---

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| `muted_projects[]` as flat ID array | `followed_projects[]` with per-project notify_on overrides | Phase 5 CONTEXT.md decision | Follow/mute is now a richer per-project subscription rather than a simple block list |
| Profile editing on /team page | Profile editing on /settings page | Phase 5 CONTEXT.md decision | /team becomes read-only; edit affordances removed |
| No badge on nav | Bell icon + unread_count badge | Phase 5 | AppShell must be extended with badge UI and profile dropdown |

**Deprecated/outdated in this phase:**
- `muted_projects` in Account preferences: the new `followed_projects` system supersedes this. The field can remain on the schema for backward compat but the new logic uses `followed_projects` membership as the source of truth for muting.
- Profile edit controls on `/team` page: all edit affordances (name, color, avatar) move to `/settings`. The `/team` page itself stays but becomes read-only.

---

## Open Questions

1. **followed_projects vs muted_projects coexistence**
   - What we know: CONTEXT.md introduces `followed_projects` as a new Account field. The existing Account schema has `muted_projects` (a flat ID array) inside `notification_preferences`.
   - What's unclear: Whether `muted_projects` should be kept, deprecated silently, or removed. The CONTEXT.md does not explicitly say to remove it.
   - Recommendation: Keep `muted_projects` in the schema for now (no breaking change). Use `followed_projects` as the authoritative follow/mute mechanism. The planner can add a migration note.

2. **Polling interval for badge/inbox freshness**
   - What we know: No real-time WebSockets in v1. Polling is acceptable.
   - What's unclear: What polling interval to use for the badge count / inbox without hammering the DB.
   - Recommendation: Poll `/api/accounts/:id/notifications/count` every 30 seconds from the AppShell. This is lightweight (reads a single field from `accounts.unread_count` — no aggregation).

3. **Account list for @mention autocomplete**
   - What we know: ReplyComposer needs all accounts to do client-side name matching. `GET /api/accounts` already exists and returns all accounts.
   - What's unclear: Whether to fetch on mount or rely on a prop from the parent.
   - Recommendation: Fetch once on ReplyComposer mount via `GET /api/accounts`. Cache the result in state — no need for a separate endpoint.

4. **Notification title templates**
   - What we know: CONTEXT.md says titles are "templated per type" but does not specify the exact copy for each type.
   - What's unclear: Exact title strings for all 8 notification types.
   - Recommendation: Use these templates (Claude's discretion per CONTEXT.md):
     - `thread_reply`: `"[Actor] replied to a thread"`
     - `thread_mention`: `"[Actor] mentioned you"`
     - `manual_thread_created`: `"[Actor] posted a new thread"`
     - `auto_thread_created`: `"New activity detected in [Project]"`
     - `project_added`: `"You were added to [Project]"`
     - `project_removed`: `"You were removed from [Project]"`
     - `digest_ready`: `"Your daily digest is ready"`

---

## Validation Architecture

> workflow.nyquist_validation is true in .planning/config.json — this section is required.

### Test Framework

| Property | Value |
|----------|-------|
| Framework | Vitest (installed, `vitest.config.ts` present) |
| Config file | `code/vitest.config.ts` |
| Quick run command | `cd code && npx vitest run src/lib/createNotification.test.ts` |
| Full suite command | `cd code && npx vitest run` |

### Phase Requirements → Test Map

| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| NOTF-01 | Notification inbox GET returns notifications sorted by created_at desc | unit | `npx vitest run src/app/api/accounts/[id]/notifications/route.test.ts -x` | ❌ Wave 0 |
| NOTF-02 | Inbox filtered by read:false returns only unread; type filter returns correct subset | unit | `npx vitest run src/app/api/accounts/[id]/notifications/route.test.ts -x` | ❌ Wave 0 |
| NOTF-03 | PATCH /notifications/:id/read sets read:true, decrements unread_count; no double-decrement | unit | `npx vitest run src/app/api/notifications/[notificationId]/route.test.ts -x` | ❌ Wave 0 |
| NOTF-04 | POST read-all sets all read:true, resets unread_count to 0 | unit | `npx vitest run src/app/api/accounts/[id]/notifications/read-all/route.test.ts -x` | ❌ Wave 0 |
| NOTF-05 | PATCH dismiss sets dismissed:true and dismissed_at; notification leaves All/Unread, appears in Dismissed | unit | `npx vitest run src/app/api/notifications/[notificationId]/dismiss/route.test.ts -x` | ❌ Wave 0 |
| NOTF-06 | createNotification() skips if actorId === recipientId; skips if in_app_enabled false; skips if event type disabled; skips if project in muted_projects | unit | `npx vitest run src/lib/createNotification.test.ts -x` | ❌ Wave 0 |
| NOTF-07 | Reply POST creates thread_reply notifications for creator, contributors, prior repliers — excluding author | unit | `npx vitest run src/app/api/updates/[threadId]/replies/route.test.ts -x` | ✅ (stubs exist, add new it.todo) |
| NOTF-08 | parseMentions() extracts @Name tokens; @alone/@space/@digit don't match; case-insensitive lookup creates thread_mention notifications | unit | `npx vitest run src/lib/createNotification.test.ts -x` | ❌ Wave 0 |
| NOTF-09 | auto_thread_created wired to CRON (Phase 6 scope) | manual-only | N/A — CRON is Phase 6 | N/A |
| NOTF-10 | Thread POST creates manual_thread_created for all active_workers except creator | unit | `npx vitest run src/app/api/projects/[id]/updates/route.test.ts -x` | ✅ (stubs exist, add new it.todo) |
| NOTF-11 | PATCH /api/projects/:id creating/removing active_workers fires project_added/project_removed notifications | unit | `npx vitest run src/app/api/projects/[id]/route.test.ts -x` | ✅ (stubs exist, add new it.todo) |
| NOTF-12 | TTL index present on notifications.created_at with expireAfterSeconds: 7776000 | unit | `npx vitest run src/models/index.test.ts -x` | ✅ (stubs exist, add assertion) |
| ACCT-04 | PATCH preferences route updates notify_on toggles and returns updated account | unit | `npx vitest run src/app/api/accounts/[id]/notifications/preferences/route.test.ts -x` | ❌ Wave 0 |

### Key Integration Tests (beyond unit tests)

**createNotification() wiring in reply/thread routes:**
- After `POST /api/updates/:threadId/replies`: notifications exist in DB for all eligible recipients; none exists for the reply author; `unread_count` incremented correctly for each recipient
- After `POST /api/projects/:id/updates`: notifications exist for all `active_workers` except creator

**@mention parsing test cases:**
- `"Hello @Alice how are you"` → extracts `["Alice"]`
- `"Meeting @ 2pm tomorrow"` → extracts `[]` (@ followed by space+digit)
- `"cc @Alice @Bob"` → extracts `["Alice", "Bob"]`
- `"@alice and @Alice"` → deduplicates to `["alice"]` (or `["Alice"]` after trim)
- `"email me@example.com"` → extracts `[]` (not at start of word with @)
- `"@"` alone → extracts `[]`

**Follow/unfollow state transition tests:**
- Follow project: account.followed_projects contains entry with correct project_id and default notify_on
- Unfollow project: entry removed; all unread notifications for that project_id set to dismissed:true, dismissed_at set
- Auto-follow on project creation: account.followed_projects auto-populated with project_id on POST /api/projects
- Auto-follow on active_workers add: account.followed_projects auto-populated on PATCH /api/projects/:id

**Badge count accuracy tests:**
- Create 3 notifications → unread_count === 3
- Mark 1 as read → unread_count === 2
- Mark all as read → unread_count === 0
- Dismiss 1 notification (not read) → unread_count decrements (dismiss auto-marks as read? — check: per spec dismiss != mark as read; clarify whether dismiss changes badge count)
- Note: per CONTEXT.md, "Dismiss != mark as read — these are separate actions." Badge only tracks read/unread. Dismissing a notification does NOT decrement unread_count unless the spec says dismiss implicitly reads. Recommend: treat dismiss as a separate state; only PATCH read route decrements badge.

**Dismissed tab 24-hour cleanup strategy:**
- Notification model needs `dismissed_at: Date | null` field
- Partial TTL index: `{ dismissed_at: 1 }, { expireAfterSeconds: 86400, partialFilterExpression: { dismissed: true } }`
- Test: notification with `dismissed: true, dismissed_at: <26 hours ago>` should not appear in queries (TTL handled by MongoDB — verify index exists, not behavior)
- Manual verification: confirm `dismissed_at` is set on PATCH dismiss route

### Sampling Rate

- **Per task commit:** `cd code && npx vitest run src/lib/createNotification.test.ts`
- **Per wave merge:** `cd code && npx vitest run`
- **Phase gate:** Full suite green before `/gsd:verify-work`

### Wave 0 Gaps

- [ ] `code/src/lib/createNotification.test.ts` — covers NOTF-06 (preference checks, self-notification), NOTF-08 (@mention parsing)
- [ ] `code/src/app/api/accounts/[id]/notifications/route.test.ts` — covers NOTF-01, NOTF-02 (inbox GET + filtering)
- [ ] `code/src/app/api/accounts/[id]/notifications/read-all/route.test.ts` — covers NOTF-04
- [ ] `code/src/app/api/accounts/[id]/notifications/preferences/route.test.ts` — covers ACCT-04
- [ ] `code/src/app/api/notifications/[notificationId]/route.test.ts` — covers NOTF-03 (mark read)
- [ ] `code/src/app/api/notifications/[notificationId]/dismiss/route.test.ts` — covers NOTF-05
- New `it.todo` stubs in existing test files:
  - `code/src/app/api/updates/[threadId]/replies/route.test.ts` — add NOTF-07 stubs
  - `code/src/app/api/projects/[id]/updates/route.test.ts` — add NOTF-10 stubs
  - `code/src/app/api/projects/[id]/route.test.ts` — add NOTF-11 stubs

---

## Sources

### Primary (HIGH confidence)

- `TEAM-SYNC.md §3.6` — Notification schema, all 8 types, createNotification(), markAsRead(), markAllAsRead(), @mention parser spec (read directly)
- `TEAM-SYNC.md §4` — All notification API routes (read directly)
- `TEAM-SYNC.md §5.7` — Feature→schema mapping for inbox (read directly)
- `code/src/models/Notification.ts` — Confirmed model schema, all indexes, TTL value (read directly)
- `code/src/models/Account.ts` — Confirmed existing notification_preferences fields, unread_count (read directly)
- `.planning/phases/05-notifications-inbox/05-CONTEXT.md` — All locked decisions (read directly)
- `code/src/app/api/updates/[threadId]/replies/route.ts` — Integration point code (read directly)
- `code/src/app/api/projects/[id]/updates/route.ts` — Integration point code (read directly)
- `code/src/components/AppShell.tsx` — Nav bar to extend (read directly)
- `code/src/components/ReplyComposer.tsx` — Component to extend with @mention autocomplete (read directly)
- `code/src/lib/recordManualActivity.ts` — Pattern for createNotification() lib function (read directly)

### Secondary (MEDIUM confidence)

- Phase 2 UI-SPEC (via Phase 4 UI-SPEC reference) — Established design tokens, color system, component conventions all inherited
- `code/src/components/ConfirmDialog.tsx` — Existing reusable dialog for "Mark all as read" confirmation

---

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH — all dependencies already installed, no new libraries needed
- Architecture: HIGH — Notification model, API route contracts, and integration points all specified in TEAM-SYNC.md and confirmed by reading existing code
- Pitfalls: HIGH — derived from explicit spec warnings (§3.6) plus analysis of existing code patterns
- @mention regex: HIGH — trigger rules are precisely specified in CONTEXT.md
- 24-hour dismissed cleanup: MEDIUM — the mechanism (`dismissed_at` + partial TTL index) is the standard MongoDB pattern but is NOT in the base spec; it is the recommended implementation for the CONTEXT.md requirement

**Research date:** 2026-03-17
**Valid until:** 2026-04-17 (stable spec; only the `followed_projects` vs `muted_projects` open question could require revisiting)
