# Phase 6: Auth Overhaul — Context

**Gathered:** 2026-03-18
**Status:** Ready for planning

<domain>
## Phase Boundary

Every user has their own identity. The app supports self-registration with host-approval gating, JWT-based sessions via httpOnly cookies, account status gating on every request, and immediate token revocation via a denylist. This phase replaces the existing shared `Bearer <env-token>` auth entirely and migrates all `currentUserId` references to resolve from the JWT payload.

Out of scope: refresh tokens, sessions collection, per-user MongoDB URIs, all-device signout, email/Slack delivery, CRON credentials, usage analytics dashboard UI.

</domain>

<decisions>
## Implementation Decisions

### A. Auth Flow & Routes

- `/login` — email + password form (standalone page, no nav)
- `/register` — name + email + password form (standalone page, no nav)
- `/pending` — read-only holding page, no nav, shown to `status: 'pending'` users after registration or login attempt; copy: "Your account is awaiting approval."
- Denied accounts: redirected to `/login?error=denied` — error message rendered from the query param on the login page
- Suspended accounts: redirected to `/login?error=suspended`
- After successful login: redirect to `/projects`
- After successful registration: redirect to `/pending` (account is `pending` until host approves)
- A denied user **cannot re-register** with the same email — the email uniqueness constraint rejects it; the login page error message should indicate this

### B. Host Admin Panel & Role

- Team Management is a **host-only section** added to the existing `/settings` page
- Tabs within the section: **Pending | Active | Suspended** (counts shown on Pending tab)
- Actions per account: Approve, Deny (pending) — Suspend (active) — Reactivate (suspended)
- Host role is stored as `role: 'host' | 'member'` on the Account document (default: `'member'`)
- Set to `'host'` during the migration script for the account matching `HOST_EMAIL` env var
- The JWT payload includes `role`; host-only API routes check `req.user.role === 'host'` and return 403 otherwise
- The Team Management section in `/settings` is hidden entirely for non-host accounts (both UI and API-enforced)
- Only one account may hold `role: 'host'`; the host cannot change their own role

### C. Account Migration

- Migration script: `npm run migrate:auth`
- Steps:
  1. Find the account matching `HOST_EMAIL` env var → set `status: 'active'`, `role: 'host'`, `password_hash: bcrypt(SEED_PASSWORD)`
  2. All other existing accounts → set `status: 'pending'`, `role: 'member'`, `password_hash: null` (must re-register to set a password)
  3. Remove the `token` field from all Account documents
  4. Create `revoked_tokens` collection with TTL index on `expires_at` matching JWT expiry
- New env vars required: `HOST_EMAIL`, `SEED_PASSWORD`, `JWT_SECRET`, `JWT_EXPIRY` (e.g. `'24h'`)
- After migration, the host logs in immediately with `SEED_PASSWORD` and should change it
- The `token` index on Account (`{ token: 1 }`) should be dropped as part of migration; the `email` unique index remains

### D. Client-Side Auth Guard

- `middleware.ts` at the project root intercepts all routes except public ones
- Public routes (no middleware): `/login`, `/register`, `/pending`, and Next.js internals (`/_next/`, `/favicon.ico`)
- Redirect logic:
  - No cookie or invalid JWT → `/login`
  - `status: 'pending'` → `/pending`
  - `status: 'denied'` → `/login?error=denied`
  - `status: 'suspended'` → `/login?error=suspended`
  - `status: 'active'` → pass through
- Middleware reads the JWT from the httpOnly cookie and decodes the payload (does **not** hit the DB — status is read from JWT payload for middleware speed)
- The `withAuth` server-side middleware still performs the full three-step check (JWT verify → denylist → live DB status check) on every API route

### withAuth Check Order (unchanged from prior decision)

Every authenticated API request passes all three:
1. Verify JWT signature against `JWT_SECRET`
2. Check `revoked_tokens` collection for `jti` (denylist)
3. Fetch account from DB, verify `status === 'active'`

Step 3 ensures suspended/denied accounts are blocked even with a valid, unrevoked token.

### Account Schema Changes

New fields added to `AccountDocument` and `AccountSchema`:
- `status: 'pending' | 'active' | 'suspended' | 'denied'` (required, no default — set explicitly)
- `role: 'host' | 'member'` (default: `'member'`)
- `password_hash: string | null` (null until the user registers/sets a password)
- Remove: `token` field

### JWT Payload Shape

```ts
{
  sub: string;          // account._id (MongoDB ObjectId as string)
  email: string;
  name: string;
  role: 'host' | 'member';
  status: 'active';     // only active accounts receive tokens
  jti: string;          // unique token ID (UUID v4) for denylist
  iat: number;
  exp: number;
}
```

### New API Routes

| Method | Route | Purpose | Guard |
|--------|-------|---------|-------|
| POST | `/api/auth/register` | Create account with `status:'pending'` | Public |
| POST | `/api/auth/login` | Verify credentials, set JWT cookie | Public |
| POST | `/api/auth/logout` | Add `jti` to denylist, clear cookie | `withAuth` |
| GET | `/api/auth/me` | Return current user from JWT | `withAuth` |
| PATCH | `/api/auth/accounts/:id/status` | Approve / deny / suspend / reactivate | `withAuth` + host-only |

### New Mongoose Model: RevokedToken

```ts
{
  jti: string;       // unique; indexed
  expires_at: Date;  // TTL index — auto-deletes after JWT expiry
}
```

### E. Usage Analytics — Request Logging

- Every authenticated request logs a document to a `request_logs` collection inside `withAuth`, after the three-step auth check passes
- Document shape: `{ account_id, route, method, timestamp, duration_ms }`
  - `route` — the pathname only (e.g. `/api/projects`), no query string
  - `duration_ms` — time from request received to handler return (instrumented in `withAuth`)
- TTL index on `timestamp` set to **90 days** (matches activity log retention)
- New Mongoose model: `RequestLog`
- Fire-and-forget — logging failure must never block or error the request; wrap in `try/catch` and silently discard
- No analytics UI in this phase — the collection is queryable raw; a dashboard is future scope

### Identity Resolution Migration

All places that currently read `currentUserId` from `process.env` must be updated to read from the `user` object injected by `withAuth`. Downstream agents must audit all API route handlers for env-based identity references.

</decisions>

<specifics>
## Specific Ideas

- `SEED_PASSWORD` should be a one-time bootstrap credential — the host should change it immediately after first login; a banner on the settings page can remind them
- The `/pending` page should show the host's email (from a public `/api/auth/host-info` route or a server-side env read) so pending users know who to contact
- Login page error messages for `?error=denied` and `?error=suspended` should be distinct: denied → "Your registration was not approved. Contact [host email]."; suspended → "Your account has been suspended. Contact [host email]."
- The Team Management section in `/settings` uses tabbed counts: "Pending (3)" badge on the tab when there are pending accounts
- Re-registration after denial: the unique email constraint blocks it silently; the register form should show "An account with this email already exists" — same message for both existing active accounts and denied ones (do not reveal account status to unauthenticated users)

</specifics>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Existing auth implementation to replace
- `code/src/lib/auth.ts` — current `withAuth` HOF using Bearer token; replace with JWT + httpOnly cookie + denylist + status check
- `code/src/models/Account.ts` — add `status`, `role`, `password_hash`; remove `token`

### All routes using withAuth (identity migration required)
- `code/src/app/api/projects/` — all handlers; audit for `currentUserId` from env
- `code/src/app/api/updates/` — all handlers; audit for `currentUserId` from env
- `code/src/app/api/accounts/` — all handlers
- `code/src/app/api/notifications/` — all handlers

### Phase decisions captured in todo
- `.planning/todos/pending/2026-03-17-multi-user-authentication-overhaul.md` — full decision log with rationale

### Spec
- `TEAM-SYNC.md` — AUTH-01 through AUTH-06 requirements

### Existing patterns to follow
- `code/src/lib/recordManualActivity.ts` — `connectDB()` internally pattern; new auth lib functions follow same shape
- `code/src/components/AppShell.tsx` — nav bar; `/login`, `/register`, `/pending` must suppress the nav entirely (full-page layouts)
- `code/src/app/settings/page.tsx` — extend with Team Management section (host-only)

</canonical_refs>

<code_context>
## Existing Code Insights

### What withAuth currently does (to replace)
- `code/src/lib/auth.ts:22-37` — reads `Authorization: Bearer <token>` header, looks up account by `token` field in DB; no JWT, no status check, no denylist
- After replacement: reads JWT from `cookies().get('token')`, verifies signature, checks denylist, checks `status === 'active'`, injects `user` into handler

### Account model current state
- `code/src/models/Account.ts:6` — `AccountDocument` interface; needs `status`, `role`, `password_hash` added; `token` removed
- `code/src/models/Account.ts:94` — `{ token: 1 }` unique index; must be dropped in migration
- `code/src/models/Account.ts:93` — `{ email: 1 }` unique index; retained

### Pages that need full-page (no nav) layout
- `/login`, `/register`, `/pending` must not render `AppShell`; use a separate layout or conditionally suppress nav

### No existing /api/auth routes
- `code/src/app/api/` — no `auth/` subdirectory exists; all routes are new

### Middleware
- No `middleware.ts` exists at project root — create new

</code_context>

<deferred>
## Deferred Ideas

- **Refresh tokens + sessions** — Short-lived access token (15min) + long-lived refresh token (7–30 days) stored in a `sessions` collection; enables all-device signout; noted as Option C+D upgrade in the auth todo
- **Usage analytics dashboard UI** — `request_logs` collection is created and populated in Phase 6; a visual dashboard (charts, per-user breakdowns) is future scope.
- **Re-registration after denial** — Currently blocked by email uniqueness. Future: host could "reset" a denied account to allow re-registration with the same email.
- **Rate limiting on /register and /login** — Prevent brute force; deferred for v1 (internal tool, trusted network)
- **Password reset flow** — No forgot-password in v1; host can reset via DB script

</deferred>

---

*Phase: 06-auth-overhaul*
*Context gathered: 2026-03-18*
