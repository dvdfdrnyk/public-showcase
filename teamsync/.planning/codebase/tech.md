# File Inventory

**Analysis Date:** 2026-03-18

This is the exhaustive file-by-file reference. Every file under `code/src/` is listed with its purpose, key exports, and what feature it implements.

---

## App Pages (`code/src/app/`)

### Root Files

| File | Purpose |
|---|---|
| `app/layout.tsx` | Root layout. Wraps all pages in `AppShell`. Loads display font. |
| `app/page.tsx` | Root route (`/`). Redirects to `/projects`. |
| `app/globals.css` | Tailwind v4 base styles and CSS custom properties. |

### Auth Route Group (`app/(auth)/`)

These pages render **without** `AppShell` (they have their own layout).

| File | Route | Purpose |
|---|---|---|
| `app/(auth)/layout.tsx` | — | Layout for auth pages. Renders children only (no nav). |
| `app/(auth)/login/page.tsx` | `/login` | Login form. Fetches `POST /api/auth/login`. Handles `?error=denied` and `?error=suspended` query params. Uses `Suspense` wrapper for `useSearchParams`. |
| `app/(auth)/register/page.tsx` | `/register` | Registration form. Fetches `POST /api/auth/register`. On success, shows "pending approval" message. |
| `app/(auth)/pending/page.tsx` | `/pending` | Holding page for pending accounts. Polls `/api/auth/me` every 10s to detect when approved. |

### Main Pages

| File | Route | Purpose |
|---|---|---|
| `app/projects/page.tsx` | `/projects` | Server component. Fetches projects, accounts, tags, current user. Reads `project-view-mode` cookie. Passes to `ProjectsPageClient`. |
| `app/projects/[id]/page.tsx` | `/projects/[id]` | Server component. Fetches project + threads + activity + accounts. Renders `ProjectDetailClient`. |
| `app/team/page.tsx` | `/team` | Server component. Fetches accounts. Renders `TeamPage`. |
| `app/inbox/page.tsx` | `/inbox` | Client page. Fetches current user from `/api/auth/me`. Renders `NotificationList`. |
| `app/digest/page.tsx` | `/digest` | Client page. Fetches `/api/digest`. Displays yesterday's threads grouped by project, plus a "Followed Projects" management section (per-project notification toggles + unfollow). |
| `app/settings/page.tsx` | `/settings` | Client page. Profile editor (name, tag_color, avatar_url). Global notification preference toggles. Host-only Team Management section (pending/active/suspended tabs, approve/deny/suspend/delete actions). |

---

## API Routes (`code/src/app/api/`)

All routes use `withAuth()` unless noted as public.

### Auth

| File | Method | Route | Purpose |
|---|---|---|---|
| `api/auth/register/route.ts` | POST | `/api/auth/register` | **Public.** Creates account. First user → host+active. Others → member+pending. Notifies host via `createNotification`. |
| `api/auth/login/route.ts` | POST | `/api/auth/login` | **Public.** bcrypt verify. Status gate (pending/denied/suspended return redirect field). Signs JWT (HS256, 24h), sets `token` httpOnly cookie. |
| `api/auth/logout/route.ts` | POST | `/api/auth/logout` | **No auth required.** Clears cookie. Adds jti to `RevokedToken`. |
| `api/auth/me/route.ts` | GET | `/api/auth/me` | Returns `{ user }` for current JWT holder. Used by AppShell and pages to get current user identity. |
| `api/auth/host-info/route.ts` | GET | `/api/auth/host-info` | **Public.** Returns `{ hasHost: boolean }`. Used by register page to show first-user messaging. |
| `api/auth/events/route.ts` | GET | `/api/auth/events` | SSE stream per authenticated user. Registers controller in `lib/sse.ts` map. Sends `invalidate` event when host suspends/denies account. |
| `api/auth/accounts/[id]/status/route.ts` | PATCH | `/api/auth/accounts/:id/status` | Host-only. Sets `status` (active/pending/denied/suspended). Calls `pushInvalidation` if suspending/denying. |

### Accounts

| File | Method | Route | Purpose |
|---|---|---|---|
| `api/accounts/route.ts` | GET | `/api/accounts` | Returns all accounts with safe fields (no tokens). Used by ProjectsPageClient for working_on_today state. |
| `api/accounts/[id]/route.ts` | GET, PATCH, DELETE | `/api/accounts/:id` | GET: single account. PATCH: update `name`, `tag_color`, `avatar_url`. DELETE: host-only, only suspended accounts. |
| `api/accounts/[id]/today/route.ts` | PUT | `/api/accounts/:id/today` | Replaces `working_on_today` array with provided `project_ids`. |
| `api/accounts/[id]/pins/[projectId]/route.ts` | POST, DELETE | `/api/accounts/:id/pins/:projectId` | POST: `$addToSet` pinned_projects. DELETE: `$pull` pinned_projects. Only own account. |
| `api/accounts/[id]/notifications/route.ts` | GET | `/api/accounts/:id/notifications` | Lists notifications. Query params: `read=false` (unread tab), `type=thread_mention` (mentions tab), `tab=dismissed` (dismissed tab). |
| `api/accounts/[id]/notifications/count/route.ts` | GET | `/api/accounts/:id/notifications/count` | Returns `{ count: N }` — unread notification count. |
| `api/accounts/[id]/notifications/read-all/route.ts` | POST | `/api/accounts/:id/notifications/read-all` | Calls `markAllAsRead()`. |
| `api/accounts/[id]/notifications/preferences/route.ts` | PATCH | `/api/accounts/:id/notifications/preferences` | Updates global notify_on toggles, per-project followed_projects notify_on, channels, digest_time, in_app_enabled, daily_digest. Also handles `unfollow_project` (removes follow + auto-dismisses unread notifications). |

### Projects

| File | Method | Route | Purpose |
|---|---|---|---|
| `api/projects/route.ts` | GET, POST | `/api/projects` | GET: runs `getActivitySortedProjects()` aggregation (supports ?search, ?tags, ?tracking_mode, ?status, ?contributed_by). POST: creates project. |
| `api/projects/[id]/route.ts` | GET, PATCH, DELETE | `/api/projects/:id` | GET: single project. PATCH: edit fields or archive (status: 'archived'). DELETE: hard delete. |
| `api/projects/[id]/activity/route.ts` | GET | `/api/projects/:id/activity` | Returns `{ activity: [{date, intensity}] }` padded to N days (default 90, max 365). Used by HeartbeatGraph. |
| `api/projects/[id]/tags/route.ts` | POST | `/api/projects/:id/tags` | Adds tag via `addTagToProject()`. |
| `api/projects/[id]/tags/[slug]/route.ts` | DELETE | `/api/projects/:id/tags/:slug` | Removes tag by slug. |
| `api/projects/[id]/updates/route.ts` | GET, POST | `/api/projects/:id/updates` | GET: thread list sorted `is_pinned: -1, updated_at: -1`. POST: creates manual thread, calls `recordManualActivity`, fires `manual_thread_created` notifications to followers. |

### Updates (Threads)

| File | Method | Route | Purpose |
|---|---|---|---|
| `api/updates/[threadId]/route.ts` | PATCH, DELETE | `/api/updates/:threadId` | PATCH with no body: toggles `is_pinned`. PATCH with `{ body }`: updates thread body. DELETE: hard-deletes thread. |
| `api/updates/[threadId]/synopsis/route.ts` | PATCH | `/api/updates/:threadId/synopsis` | Updates `synopsis`, archives old synopsis to `synopsis_history`, updates `authorship`. |
| `api/updates/[threadId]/regenerate-synopsis/route.ts` | POST | `/api/updates/:threadId/regenerate-synopsis` | Only for `synopsis_fallback: true` threads. 30s rate limit. Stamps `last_synopsis_attempt_at` before API call. Calls `generateSynopsis()`. If success: clears `synopsis_fallback`. |
| `api/updates/[threadId]/replies/route.ts` | POST | `/api/updates/:threadId/replies` | Creates reply (with optional image upload via `FormData`). Calls `recordManualActivity(..., 'reply')`. Fires `thread_reply` and `thread_mention` notifications. Parses @mentions via `parseMentions()`. |
| `api/updates/[threadId]/replies/[replyId]/route.ts` | PATCH, DELETE | `/api/updates/:threadId/replies/:replyId` | PATCH: edit reply body (own reply only, updates `edited_at`, increments `edit_count`). DELETE: soft-delete (sets body to `[deleted]`, clears attachments, calls `deleteFromGridFS`). |

### Notifications

| File | Method | Route | Purpose |
|---|---|---|---|
| `api/notifications/[notificationId]/read/route.ts` | PATCH | `/api/notifications/:id/read` | Calls `markAsRead()`. |
| `api/notifications/[notificationId]/dismiss/route.ts` | PATCH | `/api/notifications/:id/dismiss` | Sets `dismissed: true`, `dismissed_at: now`. |

### Files (GridFS)

| File | Method | Route | Purpose |
|---|---|---|---|
| `api/files/route.ts` | POST | `/api/files` | Uploads image to GridFS bucket `attachments`. Validates size (5MB max) and count (3 per reply). Returns `{ file_id, url, filename, mime_type, size_bytes }`. |
| `api/files/[fileId]/route.ts` | GET | `/api/files/:fileId` | Streams file from GridFS. Sets `Content-Type` from GridFS metadata. |

### Other

| File | Method | Route | Purpose |
|---|---|---|---|
| `api/health/route.ts` | GET | `/api/health` | DB connection status. Returns `{ status: 'ok', db: 'connected' }` or error. |
| `api/tags/route.ts` | GET | `/api/tags` | Returns all tags across all projects (aggregated). |
| `api/digest/route.ts` | GET | `/api/digest` | Returns digest data for current user: yesterday's threads grouped by project, all followed projects list, `nextRunTime`, `lastRanAt`. Optional `?date=YYYY-MM-DD` param. |

---

## Components (`code/src/components/`)

### Layout & Shell

| File | Purpose | Key Props / State |
|---|---|---|
| `AppShell.tsx` | Top nav bar. Logo + nav links (Projects, Team, Inbox, Digest) + bell icon with badge + profile dropdown (Inbox, Digest, Settings, Log out). Hides on auth pages. Opens `NotificationDrawer`. SSE listener for `invalidate` events. Polls unread count every 30s. Re-verifies auth on `focus` and `visibilitychange`. | `children`, `drawerOpen`, `unreadCount`, `accountId` |

### Projects — Page-Level Orchestrators

| File | Purpose | Key Props / State |
|---|---|---|
| `ProjectsPageClient.tsx` | Main `/projects` page logic. Owns all state: projects list, accounts list, filter/search state, modal state, view mode, sort mode, pinned projects, followed ids. Renders FilterPanel, ActiveFilters, sort/window controls, ProjectCard/ProjectRow/ProjectList grid, ProjectModal, DeleteProjectModal, Toast. Polls API every 30s. | `initialProjects`, `availableTags`, `accounts`, `currentUserId`, `editProjectId`, `initialViewMode`, `followedProjectIds` |
| `ProjectDetailClient.tsx` | `/projects/[id]` detail page client component. Renders project metadata, HeartbeatGraph, follow/unfollow button, ThreadList, thread modal trigger. | `project`, `initialThreads`, `activity`, `currentUserId`, `accounts` |
| `ProjectListClient.tsx` | Minimal client wrapper (if any). Primarily handled by `ProjectsPageClient`. | — |

### Projects — Cards & Row

| File | Purpose | Key Props |
|---|---|---|
| `ProjectCard.tsx` | Grid/list card view. Shows title, description, tags, tracking mode badge, sparkline, avatar chips for active workers, today toggle button, pin toggle, follow toggle, edit/delete hover actions. | `project`, `accounts`, `currentUserId`, `activityData`, `activityWindow`, `isPinned`, `isWorkingOnToday`, `isFollowing`, `onPinToggle`, `onFollowChange`, `onEdit`, `onTodayToggle`, `onDelete` |
| `ProjectRow.tsx` | Table row view. Same feature set as card in compact table row format. | `project`, `accounts`, `currentUserId`, `onEdit`, `onTodayToggle`, `onDelete` |
| `ProjectActionButtons.tsx` | Shared action button group (Edit, Today, Delete). Used by both card and row. | — |

### Projects — Modals & Forms

| File | Purpose | Key Props |
|---|---|---|
| `ProjectModal.tsx` | Modal wrapper for create/edit project. Handles: drag-drop file onto modal (passes `droppedFile` to `ProjectForm`), archive confirm dialog, dirty form guard (`DiscardConfirmDialog` on Escape/backdrop/Cancel when `isFormDirty`). | `isOpen`, `mode`, `project`, `availableTags`, `onSuccess`, `onClose`, `onTagCreated` |
| `ProjectForm.tsx` | Form inside `ProjectModal`. Fields: title, description, project_body, paths (multi-line), tracking mode (auto-derived from paths, can be overridden), tags via `TagCombobox`. Import from Markdown button triggers `parseMarkdown()`. `droppedFile` prop triggers auto-import on mount. Reports dirty state via `onDirtyChange`. | `mode`, `project`, `availableTags`, `onSuccess`, `onCancel`, `onArchive`, `onTagCreated`, `onDirtyChange`, `droppedFile`, `onDropHandled` |
| `DeleteProjectModal.tsx` | Confirm delete dialog. Shows project title + contributor list. Calls `DELETE /api/projects/:id`. | `isOpen`, `project`, `accounts`, `onSuccess`, `onClose` |
| `FollowModal.tsx` | Follow/unfollow a project. Shows per-project notification toggle options. Calls preferences PATCH on change. | `isOpen`, `projectId`, `projectTitle`, `currentUserId`, `isFollowing`, `onClose`, `onFollowChange` |

### Projects — Tags

| File | Purpose | Key Props |
|---|---|---|
| `TagCombobox.tsx` | Autocomplete for tag selection/creation. Shows dropdown of existing tags filtered by input. Allows creating new tags. Uses `onMouseDown+preventDefault` to prevent blur-before-click. Fires `onTagCreated` only for newly coined tags. | `availableTags`, `selectedTags`, `onTagsChange`, `onTagCreated` |
| `TagChip.tsx` | Small inline tag display badge. `slug` and `label` props. Dynamic color via inline style. | `tag: { slug, label }`, `onRemove?` |

### Projects — Filters

| File | Purpose |
|---|---|
| `FilterPanel.tsx` | Dropdown filter panel (appears below search input). Tag multi-select, OR/AND match mode toggle (hidden until 2+ tags selected), tracking mode selector, status selector, contributor filter. |
| `ActiveFilters.tsx` | Inline chips showing active filters with remove buttons. |

### Activity

| File | Purpose | Key Props |
|---|---|---|
| `HeartbeatGraph.tsx` | 90-day heatmap (GitHub-style). SVG grid of 12×12 cells, week columns aligned to day-of-week. Window selector (7d/90d/1y pills, hidden on mobile → forced 30d). Hover tooltip with date. Intensity colors hardcoded as hex (`#1e1e2e` → `#818cf8`). Handles "young project" edge case (< 7 days → single row). `projectState` drives New badge and dormant message. | `activity: [{date, intensity}]`, `projectState`, `lastActiveLabel`, `initialWindow` |
| `Sparkline.tsx` | Mini line chart for project card activity indicator. Shows last 7 days intensity as an SVG polyline. | `data: number[]`, `width`, `height` |

### Threads

| File | Purpose | Key Props |
|---|---|---|
| `ThreadList.tsx` | Renders list of `ThreadCard` components for a project. Search/filter/sort panel with animated `grid-template-rows` slide. Sort by recent/oldest/most-replies. Collapse-all button. "New Thread" button that opens `ThreadModal`. Filter panel toggle with active-filter dot indicator. | `threads`, `accountsMap`, `currentUserId`, `onShowToast?` |
| `ThreadCard.tsx` | Individual thread card. Expandable (click header). Shows: authorship label (auto/manual + author name + edit history), synopsis, pin indicator, reply count, relative timestamp. Actions: edit synopsis (inline), edit body (expand + textarea), pin/unpin (toast), delete (confirm dialog). Retry synopsis button (shown when `synopsis_fallback: true`, calls `POST /api/updates/:id/regenerate-synopsis`). Synopsis history popover. Paginated replies (10 per page). | `thread`, `accountsMap`, `currentUserId`, `onThreadUpdated`, `onToastError`, `onDelete`, `collapseAllToken` |
| `ThreadModal.tsx` | Create new thread form. Fields: synopsis (required), body (optional markdown). Calls `POST /api/projects/:id/updates`. Fires `onSuccess` with new thread. | `projectId`, `onSuccess`, `onClose`, `onShowToast?` |
| `ReplyComposer.tsx` | Reply input area at bottom of expanded `ThreadCard`. Paste-to-upload images (up to 3, 5MB each). Calls `POST /api/updates/:id/replies` with FormData. Markdown keyboard shortcuts (Ctrl+B/I/U). @mention autocomplete. | `threadId`, `onSuccess`, `onToastError` |
| `ReplyItem.tsx` | Single reply display. Shows author avatar + name, body (markdown rendered), attachments (inline images). Edit mode (own replies only). Soft-delete (own replies, shows `[deleted]`). Image lightbox on click. `lightboxImages` derived from `attachment:` tokens via `useMemo`. | `reply`, `author`, `currentUserId`, `threadId`, `onUpdated`, `mentionAccounts` |

### Markdown & Media

| File | Purpose |
|---|---|
| `MarkdownRenderer.tsx` | Renders markdown with `react-markdown` + `remark-gfm` + `remark-breaks` + `rehype-sanitize` + `rehype-raw`. Pre-processes `attachment:<file_id>` → `/api/files/:id` before sanitizer runs. `mentionAccounts` prop: @mentions rendered with user's `tag_color`. `onImageClick` prop: if provided, images are wrapped in clickable elements. |
| `ImageLightbox.tsx` | Full-screen image viewer. Zoom via scroll wheel (1×–5×). Pan via drag when zoomed. Keyboard navigation (←→ arrows, Escape). Scroll-locks `document.body` on mount. |

### Notifications

| File | Purpose | Key Props |
|---|---|---|
| `NotificationDrawer.tsx` | Right-side slide-out drawer. Opens from bell icon click in AppShell. Wraps `NotificationList`. "View all" navigates to `/inbox`. Closes on Escape. | `accountId`, `open`, `onClose`, `onCountChange?` |
| `NotificationList.tsx` | Notification inbox content (used in both drawer and `/inbox` page). Tabs: All, Unread, Mentions, Dismissed. Mark-all-read button. List of `NotificationCard` items. Uses `useNotifications` hook. | `accountId`, `onNavigate?`, `onCountChange?` |
| `NotificationCard.tsx` | Single notification item. Shows type icon, title, body preview, relative time, read/unread state. Mark-read and dismiss buttons. Navigates to `action_url` on click. | `notification`, `onMarkRead`, `onDismiss` |

### Team

| File | Purpose |
|---|---|
| `TeamPage.tsx` | `/team` page client component. Two sections: Working Today (chips of who is working on what) and Available (users with no today projects). Current user has outline ring. Color picker for tag_color. Avatar display. |

### Shared UI

| File | Purpose |
|---|---|
| `Avatar.tsx` | User avatar. URL → `<img>` with `rounded-full`. No URL → initials in colored div (inline `style.backgroundColor` for Tailwind v4 purge safety). |
| `ConfirmDialog.tsx` | Generic confirm modal. Exports: default `ConfirmDialog`, named `DeleteConfirmDialog` (red confirm button, "Cancel" focused by default), `DiscardConfirmDialog` (for unsaved-changes guard). |
| `Toast.tsx` | Toast notification stack. Bottom-right, slide-in animation, auto-dismiss after 2.5s. Max 3 visible. Duplicate messages show count badge. Uses `useToast` hook. |

---

## Hooks (`code/src/hooks/`)

| File | Export | Purpose |
|---|---|---|
| `useNotifications.ts` | `useNotifications(accountId, onCountChange?)` | Manages notification state for a given account. Polls count every 10s, list on tab change. Tabs: `all/unread/mentions/dismissed`. Returns: `notifications`, `unreadCount`, `tab`, `setTab`, `markRead`, `dismiss`, `markAllRead`, `isLoading`, `refetch`. Also exports `expectNotification(delayMs)` — dispatches custom event to trigger a delayed refetch. |
| `useToast.ts` | `useToast()` | Toast queue. `showToast(message)` — creates or increments duplicate toast, max 3 visible. `dismiss(id)` — starts exit animation. Returns `{ toasts, showToast, dismiss }`. |

---

## Lib Utilities (`code/src/lib/`)

| File | Exports | Purpose |
|---|---|---|
| `auth.ts` | `withAuth(handler)`, `AuthedHandler` type | HOF that wraps route handlers with JWT verification, denylist check, live DB status check, request logging. |
| `db.ts` | `connectDB()` | MongoDB connection singleton via `global.mongoose` cache. URI read at call time. |
| `gridfs.ts` | `getGridFSBucket()`, `uploadToGridFS()`, `deleteFromGridFS()`, `UploadResult`, re-exports `MAX_IMAGE_SIZE_BYTES`, `MAX_IMAGES_PER_REPLY` | GridFS operations using `mongodb` driver directly (not Mongoose). Bucket name: `attachments`. |
| `upload-constants.ts` | `MAX_IMAGE_SIZE_BYTES = 5_000_000`, `MAX_IMAGES_PER_REPLY = 3` | Shared constants safe to import in both client and server code (avoids bundling `gridfs.ts` into browser). |
| `notifications.ts` | `createNotification()`, `markAsRead()`, `markAllAsRead()`, `triggerAutoThreadCreatedNotifications()` | Notification creation with guards (self-notification, in_app_enabled, follow + per-project toggle checks). Centralized — never call `Notification.create()` directly. |
| `projects.ts` | `getActivitySortedProjects(filter)` | MongoDB aggregation: joins activity_logs, computes `activity_score`, `sparkline_data`, `sort_tier`, sorts by tier + score + title. |
| `recalculateIntensity.ts` | `recalculateIntensity(projectId, date)` | Recomputes intensity (0–4) for a project on a given date using 90-day percentile history. |
| `recordManualActivity.ts` | `recordManualActivity(projectId, accountId, date, type)` | Upserts `ActivityLog` for manual thread (`type='thread'`) or reply (`type='reply'`). Calls `recalculateIntensity()`. |
| `tags.ts` | `addTagToProject(projectId, userInput)`, `getAllTags()`, re-exports `normalizeTagSlug` | Tag management. `addTagToProject` normalizes slug, locks label from first project owning the slug. Never push tags directly. |
| `slugify.ts` | `normalizeSlug(input)`, default export | Single source of truth: lowercase + trim + spaces→hyphens + strip non-alphanumeric-non-hyphen. Imported by `tags.ts`, `TagCombobox`, `parseMarkdown.ts`. |
| `parseMarkdown.ts` | `parseMarkdown(text): ParsedFields`, `ParsedFields` interface | Pure function. Maps markdown heading hierarchy to project fields. Alias sets for section names. Used by `ProjectForm` for markdown import. |
| `mentions.ts` | `parseMentions(body, authorId): Promise<ObjectId[]>` | Parses `@name` tokens from reply body. Looks up matching accounts (case-insensitive). Excludes author. Returns deduplicated account IDs. |
| `markdownKeyboard.ts` | `makeMarkdownKeyHandler(getValue, setValue)` | Returns `onKeyDown` handler for textarea. Ctrl+B → `**bold**`, Ctrl+I → `_italic_`, Ctrl+U → `<u>underline</u>`. Applied in `ThreadCard`, `ReplyComposer`, `ThreadModal`, `ReplyItem`. |
| `sse.ts` | `registerSSE()`, `unregisterSSE()`, `pushInvalidation()` | In-process SSE connection registry (`Map<accountId, controller>`). `pushInvalidation` sends `event: invalidate\ndata: {}\n\n`. Note: single-process only — multi-instance requires Redis pub/sub. |

---

## Models (`code/src/models/`)

### `Account.ts`

Key fields:
- `name`, `email` (unique index), `password_hash`, `status` (pending/active/suspended/denied), `role` (host/member)
- `tag_color` (default `#3B82F6`), `avatar_url`
- `active_projects`, `working_on_today`, `pinned_projects` (arrays of ObjectId refs to Project)
- `notification_preferences`: `daily_digest`, `digest_time`, `channels`, `in_app_enabled`, `muted_projects`, `notify_on` (per-event boolean toggles)
- `unread_count` (denormalized counter)
- `followed_projects`: array of `{ project_id, notify_on: { thread_reply, thread_mention, auto_thread_created, manual_thread_created, project_added, project_removed, digest } }`
- `timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' }`

### `Project.ts`

Key fields:
- `title`, `description`, `project_body`
- `tags`: array of `{ slug, label }`
- `tracking_mode`: `'auto' | 'manual' | 'hybrid'` (default: `'manual'`)
- `paths`: array of `{ path, type: 'local'|'git', branch }`
- `repo_url`
- `active_workers`, `contributors` (ObjectId refs to Account)
- `status`: `'active' | 'paused' | 'archived'`
- `created_by` (ObjectId ref to Account)

Indexes: `tags.slug`, `active_workers`, `{ status, tracking_mode }`, `contributors`.

### `Update.ts` (Threads)

Key fields:
- `project_id`, `date` (YYYY-MM-DD string)
- `source`: `'auto' | 'manual'`
- `author_id` (null for auto-threads)
- `authorship`: `{ origin: 'auto'|'manual' (immutable), modified_by, modified_at, edit_count }`
- `synopsis`, `synopsis_format` (plaintext/markdown), `body`
- `synopsis_history`: array of `{ body, edited_by, edited_at, reason }`
- `file_changes`: array of `{ path, action: added|modified|deleted, lines_changed, contributor_id }`
- `contributors`: array of ObjectId refs to Account
- `replies`: embedded array of `{ _id, author_id, body, attachments: [{file_id, filename, mime_type, size_bytes, url}], created_at, edited_at, edit_count }`
- `is_pinned` (default false)
- `synopsis_fallback` (default false)
- `last_synopsis_attempt_at` (for retry rate limiting)

Indexes: `{ project_id, date: -1 }`, `{ date: -1 }`, `{ project_id, updated_at: -1 }`, `contributors`.

### `ActivityLog.ts`

Key fields: `project_id`, `date`, `total_changes`, `lines_added`, `lines_removed`, `contributors`, `manual_updates_count`, `auto_updates_count`, `reply_count`, `intensity` (0–4).

Note: `timestamps: false` — no `created_at`/`updated_at`.

Indexes: `{ project_id, date: -1 }`, `{ date: -1, total_changes: -1 }`.

### `Notification.ts`

Key fields: `recipient_id`, `type` (8 possible values), `read`, `dismissed`, `dismissed_at`, `project_id`, `thread_id`, `reply_id`, `actor_id`, `title`, `body` (max 140 chars), `action_url`.

TTL indexes:
- `{ created_at: 1 }` with `expireAfterSeconds: 7776000` (90 days)
- `{ dismissed_at: 1 }` with `expireAfterSeconds: 86400` (24h) + `partialFilterExpression: { dismissed: true, dismissed_at: { $exists: true } }`

### `RevokedToken.ts`

Fields: `jti` (unique), `expires_at`. TTL index on `expires_at` with `expireAfterSeconds: 0` (MongoDB deletes at the exact `expires_at` date). JWT denylist.

### `Snapshot.ts`

Fields: `project_id`, `project_path`, `snapshot_date`, `files: [{ path, mtime, size }]`.

Compound unique index: `{ project_id, project_path, snapshot_date }`.

Used by `detectLocalChanges()` to compare filesystem state between days.

### `RequestLog.ts`

Fields: `account_id`, `route`, `method`, `timestamp`, `duration_ms`. TTL: 90 days. Audit log of all authenticated API requests.

### `models/index.ts`

Barrel file that exports all models. Some routes import from here (`import { Account } from '@/models'`).

---

## Jobs (`code/src/jobs/`)

### Main Jobs

| File | Export | Purpose |
|---|---|---|
| `auto-detect.ts` | `runAutoDetect()` | Scans all `active` auto/hybrid projects. Per path: runs git or local detection. Creates auto-thread with AI synopsis. Upserts activity log. Fires notifications. Falls back to `FALLBACK_SYNOPSIS` if Anthropic API unavailable. |
| `digest.ts` | `runMorningDigest()` | Finds all accounts with followed projects + `daily_digest: true`. For each, creates `digest_ready` notification. Optionally sends email via nodemailer if `SMTP_HOST` configured and account has `channels: ['email']`. |
| `reset-today-status.ts` | `runResetToday()` | Calls `Account.updateMany({}, { $set: { working_on_today: [] } })`. Runs at midnight. |
| `scheduler.ts` | `startScheduler()`, `timeToCron()` | Registers three node-cron v4 jobs. Reads `CRON_AUTO_DETECT_TIME` and `CRON_DIGEST_TIME` env vars. Dynamically imports `auto-detect.ts` to avoid loading it at startup. |

### Job Utilities

| File | Export | Purpose |
|---|---|---|
| `jobs/utils/git-detection.ts` | `detectGitChanges(repoPath, branch?)`, `FileChange` interface | Runs `git log --since="1 day ago" --name-status` via `execSync`. Parses output. Looks up contributor accounts by email. Deduplicates: last write per path wins. Returns `FileChange[]`. |
| `jobs/utils/local-detection.ts` | `detectLocalChanges(projectId, dirPath)` | Walks directory recursively (skips `.git`, `node_modules`, hidden). Loads yesterday's `Snapshot` for comparison. Creates today's snapshot (upsert). Returns diff as `FileChange[]`. No contributor attribution (no git). |
| `jobs/utils/synopsis.ts` | `generateSynopsis(projectTitle, fileChanges, contributorNames)` | Calls Anthropic API (`claude-sonnet-4-20250514`, max 500 tokens). Reads `progress-report-guide.md` from cwd for system prompt. Returns `string | null` (null on API error or missing key). |

---

## Types (`code/src/types/`)

| File | Exports | Purpose |
|---|---|---|
| `types/project.ts` | `ProjectTag`, `ProjectListItem`, `AccountListItem` | Client-side type definitions for project list and account list items returned from API. Includes `sparkline_data`, `sort_tier`, `activity_score` fields added by the aggregation. |

---

## Scripts (`code/src/scripts/`)

| File | Purpose |
|---|---|
| `scripts/seed.ts` | Creates sample accounts and projects for development. Run via `npm run seed`. |
| `scripts/migrate-auth.ts` | Phase 6 migration script. Sets `status: 'active'` and `role: 'member'` on existing accounts without status. First account becomes host. Run via `npm run migrate:auth`. |

---

## Test Infrastructure

### Test Config

- **Framework**: Vitest
- **DB**: `mongodb-memory-server` for in-memory MongoDB
- **Config**: `vitest.config.ts` in `code/`
- **Test pattern**: `*.test.ts` co-located with source files

### Test Utils

| File | Exports | Purpose |
|---|---|---|
| `test-utils/auth.ts` | Helper functions for creating test JWT tokens, mock `AccountDocument` objects | Used by route tests to inject authenticated user context |

### Test Files (co-located)

Every lib function and most API routes have a corresponding `.test.ts` file. Key test files:
- `lib/auth.test.ts` — withAuth unit tests
- `lib/db.test.ts` — connectDB singleton tests
- `lib/tags.test.ts` — addTagToProject, getAllTags
- `lib/mentions.test.ts` — parseMentions
- `lib/notifications.test.ts` — createNotification, markAsRead, etc.
- `lib/projects.test.ts` — getActivitySortedProjects aggregation
- `lib/recalculateIntensity.test.ts` — intensity calculation
- `lib/recordManualActivity.test.ts` — upsert + recalculate
- `lib/parseMarkdown.test.ts` — markdown import parsing
- `models/index.test.ts` — model registration
- `jobs/auto-detect.test.ts`, `jobs/digest.test.ts`, `jobs/reset-today-status.test.ts`
- `jobs/utils/git-detection.test.ts`, `jobs/utils/local-detection.test.ts`, `jobs/utils/synopsis.test.ts`
- Route test files for all major API routes

---

## Environment Variables

Required at runtime:
- `MONGODB_URI` — MongoDB Atlas connection string
- `JWT_SECRET` — Secret for signing/verifying JWTs
- `ANTHROPIC_API_KEY` — (optional) Anthropic API key for synopsis generation

Optional:
- `JWT_EXPIRY` — JWT expiry (default `24h`)
- `CRON_AUTO_DETECT_TIME` — HH:MM (default `23:00`)
- `CRON_DIGEST_TIME` — HH:MM (default `09:00`)
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM` — nodemailer config for digest emails

---

*File inventory: 2026-03-18*
