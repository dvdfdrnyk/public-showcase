# Architecture

**Analysis Date:** 2026-03-18

---

## Overview

team-sync is a Next.js 16 application with a custom Node.js server (`code/server.ts`) that runs both Next.js and node-cron CRON jobs in the same process. All application source lives under `code/src/` because `create-next-app` was blocked at the repo root by `.claude/` and `.planning/` directories.

The app is a multi-user internal team dashboard. Users register → await host approval → log in → track project activity, file changes, threads, replies, and receive notifications.

---

## Directory Layout

```
code/
├── server.ts               # Custom Next.js server — starts Next + registers CRON scheduler
├── src/
│   ├── proxy.ts            # Next.js edge middleware (JWT cookie gate for every request)
│   ├── app/
│   │   ├── layout.tsx      # Root layout — mounts AppShell
│   │   ├── page.tsx        # Root redirect → /projects
│   │   ├── globals.css     # Tailwind v4 base styles
│   │   ├── (auth)/         # Route group — no AppShell wrapper; login/register/pending pages
│   │   ├── projects/       # /projects (list) and /projects/[id] (detail) pages
│   │   ├── team/           # /team page
│   │   ├── inbox/          # /inbox page
│   │   ├── digest/         # /digest page
│   │   ├── settings/       # /settings page
│   │   └── api/            # All API routes
│   ├── components/         # React client components
│   ├── hooks/              # React hooks (useNotifications, useToast)
│   ├── lib/                # Pure server/shared utilities (no React)
│   ├── models/             # Mongoose models
│   ├── jobs/               # CRON job implementations
│   ├── types/              # TypeScript type definitions
│   ├── scripts/            # One-time scripts (seed, migrate)
│   └── test-utils/         # Test helpers
```

---

## Custom Server (`code/server.ts`)

The app does **not** use `next start`. It uses a custom server:
- Runs `tsx server.ts` for both `dev` and `start` scripts.
- Creates a Next.js app instance, then calls `startScheduler()` before `server.listen()`.
- This means CRON jobs run in the same Node.js process as Next.js.
- `npm run dev` and `npm run start` must be run from `code/`, not the repo root.

---

## Middleware (`code/src/proxy.ts`)

**NOT** `middleware.ts` — the middleware file is named `proxy.ts` and exports a `proxy` function plus a `config.matcher`.

Runs on every request except `_next/static`, `_next/image`, `favicon.ico`.

Logic:
1. Checks if path is in `PUBLIC_PATHS`: `/login`, `/register`, `/pending`, `/api/auth/register`, `/api/auth/login`, `/api/auth/host-info`.
2. If not public and no `token` cookie → redirect to `/login`.
3. Verifies JWT signature with `JWT_SECRET`. Reads `payload.status`.
4. `pending` → redirect `/pending`. `denied` → `/login?error=denied`. `suspended` → `/login?error=suspended`.
5. Active → `NextResponse.next()`.

Note: Middleware only checks JWT claims (fast, no DB). The `withAuth` HOF in API routes does the full DB status re-check + denylist check.

---

## Auth Flow

### Registration → Approval → Login

1. **Register** (`POST /api/auth/register`): Creates `Account` with `status: 'pending'`, `role: 'member'`. First-ever user gets `status: 'active'`, `role: 'host'`. Notifies host via `createNotification()`.
2. **Pending page** (`/pending`): Holding page shown to pending users.
3. **Host approves** (`PATCH /api/auth/accounts/:id/status`): Host sets `status: 'active'`. If suspending/denying, calls `pushInvalidation(id)` to immediately disconnect the user via SSE.
4. **Login** (`POST /api/auth/login`): Verifies password via bcrypt. Status gating: returns `{ redirect: '/pending' }` for pending, `{ redirect: '/login?error=...' }` for denied/suspended. Signs a JWT (HS256, 24h expiry, jti = uuidv4) and sets `token` httpOnly cookie.
5. **Logout** (`POST /api/auth/logout`): Clears cookie. Adds jti to `RevokedToken` collection (TTL-indexed, expires with the token).

### `withAuth` HOF (`code/src/lib/auth.ts`)

Wraps every authenticated API route handler. Steps:
1. Reads `token` cookie.
2. Verifies JWT signature.
3. Checks `RevokedToken` collection for jti (denylist).
4. Fetches `Account.findById(payload.sub).lean()` — checks `status === 'active'`.
5. Calls the handler with `(req, context, user: AccountDocument)`.
6. Fire-and-forget: logs request to `RequestLog` collection.

Type signature:
```typescript
export type AuthedHandler = (
  req: NextRequest,
  context: { params: Promise<Record<string, string>> },
  user: AccountDocument,
) => Promise<NextResponse>;
```

### SSE Invalidation (`code/src/lib/sse.ts` + `GET /api/auth/events`)

- `AppShell` opens `EventSource('/api/auth/events')` on mount.
- The SSE route (`withAuth`-wrapped) calls `registerSSE(accountId, controller)` and keeps the stream open.
- When host suspends or denies an account, `pushInvalidation(accountId)` is called from the status route.
- `AppShell` listens for `invalidate` events, calls `/api/auth/logout`, and redirects to `/login?error=suspended`.
- Fallback: `AppShell` re-verifies auth on `visibilitychange` and `focus` events (covers SSE reconnect gaps).

---

## Database Connection (`code/src/lib/db.ts`)

- `connectDB()` is a singleton using a `global.mongoose` cache.
- URI is read **at call time** (`const MONGODB_URI = process.env.MONGODB_URI` inside the function body), not at module load — this allows tests to set `MONGODB_URI` in `beforeAll`.
- Called at the top of every API route handler and lib function that touches MongoDB.

---

## MongoDB Collections

| Collection | Model File | Purpose |
|---|---|---|
| `accounts` | `src/models/Account.ts` | Users, auth state, preferences, followed projects, pins |
| `projects` | `src/models/Project.ts` | Project definitions, tags, tracking paths |
| `updates` | `src/models/Update.ts` | Threads (auto/manual), replies embedded as subdocuments |
| `activity_logs` | `src/models/ActivityLog.ts` | Per-project per-day activity metrics + intensity score |
| `notifications` | `src/models/Notification.ts` | In-app notifications (TTL 90d; dismissed TTL 24h) |
| `revoked_tokens` | `src/models/RevokedToken.ts` | JWT denylist (TTL-indexed by expires_at) |
| `snapshots` | `src/models/Snapshot.ts` | Filesystem state for local change detection |
| `request_logs` | `src/models/RequestLog.ts` | API request audit log (TTL 90d) |

**GridFS bucket name:** `attachments` — used for reply image uploads.

---

## API Route Conventions

All API routes under `src/app/api/` use Next.js App Router route handlers.

- **Protected routes**: Wrap the handler export in `withAuth(async (req, context, user) => {...})`.
- **Public routes**: `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/host-info` — these are plain `async function POST/GET`.
- **Params**: `const { id } = await context.params` — Next.js 15 style (params is a Promise).
- **DB access**: Always `await connectDB()` at the top of each handler.
- **Response**: `NextResponse.json({ ... })` or `NextResponse.json({ error: '...' }, { status: NNN })`.

### API Route Tree

```
/api/
├── health/               GET — DB health check (no auth)
├── auth/
│   ├── register/         POST — create account (public)
│   ├── login/            POST — issue JWT cookie (public)
│   ├── logout/           POST — revoke JWT, clear cookie
│   ├── me/               GET — return current user from JWT
│   ├── host-info/        GET — returns { hasHost: boolean } (public)
│   ├── events/           GET — SSE stream (withAuth, per-user)
│   └── accounts/[id]/
│       └── status/       PATCH — host changes account status (role: host)
├── accounts/
│   ├── route             GET (list all), POST (create — unused, register route used instead)
│   └── [id]/
│       ├── route         GET, PATCH (name/tag_color/avatar_url), DELETE (host only, suspended only)
│       ├── today/        PUT — replace working_on_today array
│       ├── pins/[projectId]/ POST (pin), DELETE (unpin)
│       └── notifications/
│           ├── route     GET — list notifications (tab/type/read filters)
│           ├── count/    GET — unread count
│           ├── read-all/ POST — mark all unread as read
│           └── preferences/ PATCH — update global + per-project notification prefs, unfollow
├── projects/
│   ├── route             GET (activity-sorted list), POST (create)
│   └── [id]/
│       ├── route         GET, PATCH (edit/archive), DELETE (hard delete)
│       ├── activity/     GET ?days=N — padded date array with intensity values
│       ├── tags/
│       │   ├── route     POST — add tag (via addTagToProject)
│       │   └── [slug]/   DELETE — remove tag from project
│       └── updates/      GET (thread list), POST (create manual thread)
├── updates/
│   └── [threadId]/
│       ├── route         PATCH (pin toggle or body edit), DELETE (thread delete)
│       ├── synopsis/     PATCH — edit synopsis (preserves history)
│       ├── regenerate-synopsis/ POST — retry AI synopsis for fallback threads
│       └── replies/
│           ├── route     POST — add reply (with GridFS image upload)
│           └── [replyId]/ PATCH (edit reply body), DELETE (soft-delete reply)
├── tags/                 GET — all global tags (aggregated across projects)
├── notifications/
│   └── [notificationId]/
│       ├── read/         PATCH — mark as read
│       └── dismiss/      PATCH — dismiss notification
├── files/
│   ├── route             POST — upload image to GridFS
│   └── [fileId]/         GET — serve file from GridFS
└── digest/               GET — daily digest data for current user
```

---

## Activity & Intensity Scoring

### Recording

Two code paths:
1. **Manual thread created** → `recordManualActivity(projectId, accountId, date, 'thread')` — increments `manual_updates_count`.
2. **Reply added** → `recordManualActivity(projectId, accountId, date, 'reply')` — increments `reply_count`.
3. **Auto-detect job** → direct `ActivityLog.updateOne()` with `$inc: { auto_updates_count, total_changes }`.

All three call `recalculateIntensity(projectId, date)` after the upsert.

### Intensity Calculation (`code/src/lib/recalculateIntensity.ts`)

```
activityScore = total_changes×1.0 + manual_updates_count×3.0 + reply_count×1.5
```

Then maps to 0–4 using the project's own 90-day percentile history:
- 0: activityScore === 0
- 1: ≤ 25th percentile
- 2: ≤ 50th percentile
- 3: ≤ 75th percentile
- 4: > 75th percentile

Edge case: single-entry history defaults to intensity 2 (if score > 0).

### Sort Tiers (server-computed in `getActivitySortedProjects`)

`sort_tier` added to every project in the aggregation:
- `0` = new (created < 7 days ago AND zero all-time activity logs)
- `1` = active (activity_score > 0 in last 7 days)
- `2` = dormant (has history but no recent score)

Sort order: `sort_tier ASC, activity_score DESC, title ASC`.

---

## Notification System

**Rule**: Never call `Notification.create()` directly. Always use `createNotification()` from `src/lib/notifications.ts`.

`createNotification()` guards:
1. Skip if `actorId === recipientId` (no self-notifications).
2. Check `account.notification_preferences.in_app_enabled`.
3. If project-scoped, verify recipient follows the project and has the specific event type enabled in per-project `notify_on`.

`unread_count` on `Account` is incremented on create, decremented on read/markAllRead.

TTL:
- All notifications: 90 days (`expireAfterSeconds: 7776000`)
- Dismissed notifications: 24 hours (partial TTL index on `dismissed: true` documents)

Notification types: `thread_reply`, `thread_mention`, `auto_thread_created`, `manual_thread_created`, `project_added`, `project_removed`, `digest_ready`, `account_pending`.

---

## CRON Jobs (`code/src/jobs/`)

Registered in `startScheduler()` at server startup. All use node-cron v4 (6-field: `second minute hour day month weekday`).

| Job | Schedule env var | Default | Function |
|---|---|---|---|
| Auto-detect | `CRON_AUTO_DETECT_TIME` | `23:00` | `runAutoDetect()` |
| Morning digest | `CRON_DIGEST_TIME` | `09:00` | `runMorningDigest()` |
| Today reset | (hardcoded) | `00:00:00` | `runResetToday()` |

Auto-detect job (`src/jobs/auto-detect.ts`):
1. Finds all `active` projects with `tracking_mode: 'auto' | 'hybrid'`.
2. Per path: calls `detectGitChanges()` (git) or `detectLocalChanges()` (local snapshot diff).
3. Creates an `Update` with `source: 'auto'`, calls `generateSynopsis()` (Anthropic API, `claude-sonnet-4-20250514`, max 500 tokens). If API unavailable, uses `FALLBACK_SYNOPSIS`, sets `synopsis_fallback: true`.
4. Upserts `ActivityLog` with `auto_updates_count` and `total_changes`.
5. Calls `recalculateIntensity()`.
6. Calls `triggerAutoThreadCreatedNotifications()` for project followers.

---

## Markdown Rendering

Uses `react-markdown` + `remark-gfm` + `remark-breaks` + `rehype-sanitize` + `rehype-raw`.

Custom `attachment:<file_id>` image protocol: resolved to `/api/files/:id` before `rehype-sanitize` runs (sanitizer would strip unknown protocols otherwise).

Component: `src/components/MarkdownRenderer.tsx`. Props: `body`, `mentionAccounts` (for @mention colorization), `onImageClick` (optional — enables lightbox).

---

## Markdown Import (`code/src/lib/parseMarkdown.ts`)

Pure function `parseMarkdown(text: string): ParsedFields` with no dependencies except `slugify.ts`.

Parsing rules:
- First `# ` heading → `title`
- `## ` headings mapped by alias sets: `tags/labels/categories` → tags, `paths/files/directories/locations` → paths, `description/overview/about/summary` → description, `body/details/notes/context/background` → body
- Unrecognized `## ` headings: first → description (if not yet filled), subsequent → body
- Tags: bullet/comma/bare-line format; each label passed through `normalizeSlug` for validation
- Paths: one per line, leading `- ` stripped

Used by `ProjectForm` when a `.md` file is dropped onto `ProjectModal` or imported via the import button.

---

## State Management

No global state library. Pattern: SSR fetches initial data → passes as props to `*Client` components → components own their local React state → poll API for freshness.

Key patterns:
- `ProjectsPageClient` polls `/api/projects` and `/api/accounts` every 30s.
- `useNotifications` polls count every 10s, list on tab change.
- `AppShell` polls `/api/accounts/:id/notifications/count` every 30s independently.
- Today toggle uses optimistic update with revert on failure.
- View mode persisted in `project-view-mode` cookie (set by `document.cookie`).

---

## Error Handling

- API routes: return `{ error: '...' }` with appropriate HTTP status.
- Client components: silent fail (catch blocks that update local state to revert), or `onToastError` callback to show toast message.
- CRON jobs: per-project try/catch; failures log and continue to next project.
- `createNotification()` calls in routes are wrapped in try/catch and non-fatal.
- `generateSynopsis()` returns `null` on API failure; caller sets `synopsis_fallback: true`.

---

*Architecture analysis: 2026-03-18*
