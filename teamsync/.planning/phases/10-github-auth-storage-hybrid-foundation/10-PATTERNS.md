# Phase 10 — Pattern Map

**Generated:** 2026-05-21
**Source:** CONTEXT.md (10-CONTEXT.md) + codebase scan of `code/src/`
**Purpose:** For every file Phase 10 must create or modify, identify the closest existing analog in the codebase so the executor can mirror the established pattern (file layout, exports, test shape, error handling) rather than re-invent.

> Phase 10 is auth + schema foundation. The codebase already has a complete password-auth surface with `withAuth` HOF, JWT minting, denylist, status gating, and TTL-indexed audit logs. The bridge model (D-01) means Phase 10 **adds** an OAuth entry point in front of the same JWT pipeline — it does not reinvent it.

---

## File classification

### Role categories

| Role | What it does | Phase-10 examples |
|------|-------------|-------------------|
| **Mongoose model** | Defines schema + indexes; exports document type | `Account.ts` (extend), `Project.ts` (extend), `AuditLog.ts` (new) |
| **Lib utility** | Pure server function, no React, no Next types | `encryption.ts` (new), `audit.ts` (new), `github-app.ts` (new) |
| **Public API route** | `POST/GET` handler, NO `withAuth` (auth pre-cookie) | `/api/auth/github/start`, `/api/auth/github/callback` |
| **Authed API route** | `withAuth(handler)` wrapper | `/api/auth/github/unlink`, `/api/admin/branch-protect-audit`, `/api/projects/[id]/github` (link/migrate) |
| **Modified public route** | Edit existing public auth route | `/api/auth/login/route.ts`, `/api/auth/logout/route.ts` |
| **Modified authed route** | Edit existing project route to be v1/v2-aware | `/api/projects/route.ts`, `/api/projects/[id]/route.ts` |
| **Edge middleware** | `proxy.ts` matcher additions | `code/src/proxy.ts` (add OAuth paths to PUBLIC_PATHS) |
| **React page** | Client/server page under `app/` | `/login/page.tsx` (modify), `/login/link/page.tsx` (new), `/projects/[id]` (extend) |
| **React component** | Reusable UI piece | `MigrateRepoWizard.tsx` (new — 4-step modal), `GitHubBackedBadge.tsx` (new) |
| **Test file** | `*.test.ts` co-located | one per new lib + route |
| **Script** | `tsx src/scripts/*.ts` for one-time data ops | `migrate-v1-projects.ts` (no-op verifier — D-08 says no bulk migrate) |
| **Docs** | `SETUP.md` addendum at repo root | branch-protection checklist (D-17) |

### Data flow buckets

- **OAuth handshake** — Browser → `/api/auth/github/start` (302 to GitHub) → GitHub callback → `/api/auth/github/callback` (token exchange + mint JWT + set cookie).
- **Authed write path** — Browser → withAuth route → mongoose write + dual audit (DB insert + `console.log({tag:'audit',...})`).
- **v1/v2 read branching** — Existing `getActivitySortedProjects` returns mixed docs; per-card UI branches on `github_repos[0]` presence.
- **Per-project migration** — Wizard modal POSTs to `/api/projects/[id]/github/link` → server validates repo access via decrypted OAuth token → writes `github_repos: [{...}]` → emits `repo_link` audit.

---

## Files to create

### 1. `code/src/models/AuditLog.ts` (NEW)

**Role:** Mongoose model + TTL index (D-09).

**Closest analog:** `code/src/models/RequestLog.ts` — same shape: typed interface, schema declaration, TTL index via `expireAfterSeconds`, model-cache idempotent re-registration.

**Code excerpt to mirror (`code/src/models/RequestLog.ts`):**
```typescript
import mongoose, { Schema } from 'mongoose';

export interface RequestLogDocument {
  account_id: mongoose.Types.ObjectId;
  route: string;
  method: string;
  timestamp: Date;
  duration_ms: number;
}

const RequestLogSchema = new Schema<RequestLogDocument>({
  account_id: { type: Schema.Types.ObjectId, ref: 'Account', required: true },
  route: { type: String, required: true },
  method: { type: String, required: true },
  timestamp: { type: Date, required: true },
  duration_ms: { type: Number, required: true },
});

RequestLogSchema.index({ timestamp: 1 }, { expireAfterSeconds: 7776000 }); // 90 days

const RequestLog =
  mongoose.models.RequestLog ??
  mongoose.model<RequestLogDocument>('RequestLog', RequestLogSchema);

export default RequestLog;
```

**Phase-10 deltas vs analog:**
- AuditLog TTL is **365 days** (`31536000`) per D-09 vs RequestLog's 90 days.
- Adds compound indexes: `{ account_id: 1, timestamp: -1 }` and `{ 'repo.owner': 1, 'repo.name': 1, timestamp: -1 }`.
- Adds `success`, `error_message`, `http_status`, `action` enum, optional `repo`, `target_path`, `branch`, `sha` fields.

---

### 2. `code/src/lib/encryption.ts` (NEW)

**Role:** AES-256-GCM encrypt/decrypt for `account.github_oauth_token_enc` (D-02, D-19).

**Closest analog:** None in repo — Phase 10 introduces the first encrypted-at-rest field. Closest functional analog is the JWT signing/verifying pattern in `code/src/lib/auth.ts` + `code/src/app/api/auth/login/route.ts` (uses Node's crypto-adjacent `jose`):

**Code excerpt (`code/src/app/api/auth/login/route.ts:34-47`):**
```typescript
const secret = new TextEncoder().encode(process.env.JWT_SECRET!);
const token = await new SignJWT({ /* ... */ })
  .setProtectedHeader({ alg: 'HS256' })
  .setIssuedAt()
  .setExpirationTime(expiry)
  .sign(secret);
```

**Phase-10 pattern (new — built on Node `crypto`):**
- AES-256-GCM with random 12-byte IV per encryption.
- Wire format: `${ivBase64}:${authTagBase64}:${ciphertextBase64}` (3 colon-separated b64 strings) — stored as a single string field, splittable on decrypt.
- Key source: `process.env.GITHUB_OAUTH_ENC_KEY` (256-bit hex, decoded to 32 bytes). **Not** derived from JWT_SECRET (D-19).
- Exports: `encryptToken(plaintext: string): string`, `decryptToken(ciphertext: string): string`. Throws on key missing / format mismatch / GCM tag mismatch.

**Why GCM:** Authenticated encryption — prevents silent tampering of the stored token. Node `crypto.createCipheriv('aes-256-gcm', key, iv)` is the canonical pattern.

---

### 3. `code/src/lib/audit.ts` (NEW)

**Role:** Single entry point for writing AuditLog rows AND emitting structured CloudWatch JSON (D-09, D-11).

**Closest analog:** `code/src/lib/notifications.ts` — centralized lib over a model, all callers go through this lib (never call `Notification.create()` directly).

**Code excerpt (`code/src/lib/notifications.ts` pattern note from arch.md):**
> `createNotification()` ... Notification creation with guards (self-notification, in_app_enabled, follow + per-project toggle checks). Centralized — never call `Notification.create()` directly.

**Phase-10 pattern:**
```typescript
export type AuditAction =
  | 'oauth_signin' | 'oauth_token_refresh' | 'oauth_link' | 'oauth_unlink'
  | 'git_commit' | 'git_push' | 'repo_link' | 'repo_unlink';

export async function recordAudit(input: {
  account_id: ObjectId;
  action: AuditAction;
  repo?: { owner: string; name: string };
  target_path?: string;
  branch?: string;
  sha?: string;
  success: boolean;
  error_message?: string;
  http_status?: number;
}): Promise<void> {
  await connectDB();
  const doc = await AuditLog.create({ ...input, timestamp: new Date() });
  // Dual-write: DB row already inserted; emit structured line for CloudWatch metric filters.
  console.log(JSON.stringify({ tag: 'audit', ...doc.toObject() }));
}
```

Callers: GitHub OAuth callback (`oauth_signin`), token refresh path (Phase 11 uses), link/unlink wizards, write surface (Phase 12 uses `git_commit`/`git_push`).

---

### 4. `code/src/lib/github-app.ts` (NEW)

**Role:** GitHub OAuth/App SDK wrapper — token exchange, user lookup, repo access check, signed-commit POST (Phase 11/12 callers).

**Closest analog:** No external-API client lives in `code/src/lib/` today. The closest pattern is `code/src/jobs/utils/synopsis.ts` which calls the Anthropic SDK and returns `string | null` on failure (graceful degradation).

**Code excerpt (`code/src/jobs/utils/synopsis.ts` — pattern callout from tech.md):**
> `generateSynopsis(projectTitle, fileChanges, contributorNames)` Calls Anthropic API (`claude-sonnet-4-20250514`, max 500 tokens). Reads `progress-report-guide.md` from cwd for system prompt. Returns `string | null` (null on API error or missing key).

**Phase-10 pattern (uses `@octokit/oauth-app` + `@octokit/rest` — new deps):**
- `exchangeCodeForToken(code: string): Promise<{ access_token: string; refresh_token?: string; expires_in?: number }>` — calls `POST https://github.com/login/oauth/access_token`.
- `getAuthenticatedUser(accessToken: string): Promise<{ id: number; login: string; email?: string }>` — `GET /user`.
- `checkRepoAccess(accessToken: string, owner: string, name: string): Promise<{ access: boolean; default_branch?: string }>` — `GET /repos/:owner/:name`, returns `{access:false}` on 404.
- `inviteAuditFromInstallation(): Promise<InstallationClient>` — returns Octokit client authed as the App installation (`<installation-id>`); used by Phase 12 + branch-protect-audit endpoint.
- All functions wrap errors with `console.error({tag:'github-app-error',...})` and re-throw or return null per call-site contract.

**Env:** `GITHUB_APP_ID=<github-app-id>`, `GITHUB_APP_INSTALLATION_ID=<installation-id>`, `GITHUB_APP_PRIVATE_KEY` (Secrets Manager → env), `GITHUB_OAUTH_CLIENT_ID`, `GITHUB_OAUTH_CLIENT_SECRET`.

---

### 5. `code/src/app/api/auth/github/start/route.ts` (NEW, public)

**Role:** Generate OAuth state token, set short-lived `oauth_state` cookie, 302 to GitHub authorize URL.

**Closest analog:** `code/src/app/api/auth/login/route.ts` — public route, sets a cookie, returns a response — but the redirect-flow analog is closer to a fresh pattern. The cookie-setting pattern from login is the right template:

**Code excerpt (`code/src/app/api/auth/login/route.ts:49-57`):**
```typescript
const response = NextResponse.json({ ok: true });
response.cookies.set('token', token, {
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'lax',
  maxAge: 60 * 60 * 24,
  path: '/',
});
return response;
```

**Phase-10 deltas:**
- Returns `NextResponse.redirect(...)` (not JSON) to `https://github.com/login/oauth/authorize?client_id=...&state=...&redirect_uri=...&scope=read:user user:email repo`.
- `oauth_state` cookie: `httpOnly`, `sameSite:'lax'`, `maxAge: 600` (10 min), holds a `crypto.randomUUID()` value.
- Accepts optional `?return_to=/projects/abc` query param; encoded into the state value (signed) so the callback can resume the destination. Mirror the `redirect` field pattern from login.

---

### 6. `code/src/app/api/auth/github/callback/route.ts` (NEW, public)

**Role:** OAuth code exchange → upsert Account → mint our JWT → set `token` cookie (D-01).

**Closest analog:** `code/src/app/api/auth/login/route.ts` — same JWT-mint + cookie pattern; this route REPLACES the password-bcrypt step with OAuth-code-exchange + Account upsert.

**Code excerpt (already shown above for `login/route.ts`):** mirror lines 32-58 for JWT signing + cookie set.

**Phase-10 flow:**
1. Verify `state` matches the `oauth_state` cookie; clear the cookie.
2. Call `exchangeCodeForToken(code)` from `github-app.ts`.
3. Call `getAuthenticatedUser(access_token)` → `{ id, login, email }`.
4. **Org membership check** (D-18): call `GET /orgs/example-org/members/:login` with the user's token; if 404 → render `/login?error=not_in_org` page (no session created). Audit: `recordAudit({action:'oauth_signin', success:false, error_message:'not_in_org'})`.
5. Upsert Account: `findOneAndUpdate({ github_id: id }, { $set: { github_id, github_username:login, email, github_oauth_token_enc: encryptToken(access_token), status:'active' (on create only) }, $setOnInsert: { name: login, role: 'member' } }, { upsert: true, new: true })`. **Status note:** On create, default to `'active'` (the GitHub-org membership check already gates entry — once in the org, you're approved). Diverges from password registration's `pending`-then-approve flow because the org is the approval surface.
6. Mint JWT with claims `{ sub: account._id, jti: uuidv4(), github_id, github_username, status:'active', exp }`.
7. Set `token` httpOnly cookie (mirror login route).
8. `recordAudit({ account_id, action:'oauth_signin', success:true })`.
9. 302 to the `return_to` path from state, or `/projects`.

**Linking branch:** if the state cookie carried `link_to_account_id` (D-03 grace-period flow), instead of upserting, `findById(link_to_account_id)` and `$set` the github_id + github_oauth_token_enc + `password_retired_at: new Date()`, `password_hash: null`. Audit: `oauth_link`.

---

### 7. `code/src/app/api/auth/github/unlink/route.ts` (NEW, authed)

**Role:** User-initiated GitHub disconnect (settings page button). Clears github_id + encrypted token. Logs out (denylist current jti).

**Closest analog:** `code/src/app/api/auth/logout/route.ts` — same jti-denylist + cookie-clear pattern; but this one is authed (logout is not) and adds an unset on Account.

**Phase-10 deltas:**
- `withAuth`-wrapped (already have a user object).
- `Account.updateOne({ _id: user._id }, { $unset: { github_id: '', github_username: '', github_oauth_token_enc: '' } })`.
- Adds current jti to `RevokedToken` (same as logout).
- `recordAudit({action:'oauth_unlink', success:true})`.
- Returns `{ ok: true }` — frontend redirects to /login.

---

### 8. `code/src/app/api/admin/branch-protect-audit/route.ts` (NEW, authed + host-only)

**Role:** Read-only audit endpoint (D-17). Iterates every Project with `github_repos.length === 1`, queries `GET /repos/:owner/:repo/branches/:branch/protection` via installation token, reports missing protections.

**Closest analog:** `code/src/app/api/auth/accounts/[id]/status/route.ts` — host-only authed endpoint with role check + audit-ish side effect. Pattern: inside the handler, check `user.role !== 'host'` and 403.

**Phase-10 flow:**
1. Authed via `withAuth`; require `user.role === 'host'`.
2. `Project.find({ 'github_repos.0': { $exists: true } }, { title:1, github_repos:1 }).lean()`.
3. For each, use the installation Octokit (`github-app.ts` `inviteAuditFromInstallation`) to GET branch protection; collect missing rules.
4. Return JSON `{ audited_at: Date, repos: [{ project_id, owner, name, branch, missing_protections: [...] | null }] }`.
5. `recordAudit({action:'repo_link', success:true, ...})` — wait, this is an audit *read*, not write — skip audit row OR add `oauth_token_refresh`-style record? **Per D-10 scope:** does NOT capture branch-protect-checks. So no AuditLog write here. Console.log only for ops trace.

---

### 9. `code/src/app/api/projects/[id]/github/link/route.ts` (NEW, authed — wizard step 4)

**Role:** Server endpoint for the migration wizard's "Confirm" step. Validates GitHub App install access + user repo access, writes `github_repos[0]` onto the Project doc, optionally scaffolds initial profile files via signed commits (D-13).

**Closest analog:** `code/src/app/api/projects/[id]/route.ts` PATCH handler — authed, scoped by project id, returns the updated project doc.

**Phase-10 flow:**
1. Authed; body: `{ owner, name, profile: 'coding'|'outreach', scaffold_files: [{path,content,action:'create'|'merge'|'skip'}] }`.
2. Decrypt `user.github_oauth_token_enc` → call `checkRepoAccess(token, owner, name)`. If `!access` → 403 with `{error:'no_repo_access'}`.
3. Also verify the GitHub App is installed on the owner: `GET /repos/:owner/:name/installation` via installation Octokit. If 404 → 412 with `{error:'app_not_installed', install_url:'...'}`.
4. For each `scaffold_files` entry with `action !== 'skip'`: `PUT /repos/:owner/:name/contents/:path` via installation Octokit with `committer` set to the App identity and a `signature` param (signed commit per D-16). For `'merge'` action, server already received the user-resolved content; just PUT it.
5. `Project.updateOne({ _id }, { $set: { github_repos: [{ owner, name, default_branch }] } })`.
6. `recordAudit({account_id, action:'repo_link', repo:{owner,name}, success:true})`.
7. Return updated project doc.

**`length === 1` enforcement (D-05):** Mongoose pre-save validator on `Project` schema: `if (this.github_repos && this.github_repos.length > 1) throw new Error('github_repos length must be 0 or 1 in v2.0');`. Validator lives in `Project.ts` schema definition; route also pre-checks for fast 400.

---

### 10. `code/src/app/api/projects/[id]/github/unlink/route.ts` (NEW, authed)

**Role:** Remove `github_repos` from a project (revert to v1 mode). User-initiated rollback.

**Closest analog:** `link/route.ts` above (mirror image). Uses `$unset: { github_repos: '' }` (or set to `[]`).

**Phase-10 detail:** `recordAudit({action:'repo_unlink', repo:{owner,name}})`. Does NOT delete repo content from GitHub — just severs the team-sync ↔ repo link.

---

### 11. `code/src/lib/profile-presets.ts` (NEW)

**Role:** Define the canonical Coding + Outreach profile scaffolds (D-13 — the standardized base repo structure direction).

**Closest analog:** `code/src/lib/upload-constants.ts` — pure static module exporting constants used across client + server.

**Phase-10 pattern:**
```typescript
export interface ProfileFile { path: string; content: string; description: string; }
export interface Profile { id: 'coding' | 'outreach'; name: string; files: ProfileFile[]; }
export const CODING_PROFILE: Profile = { id:'coding', name:'Coding Project', files: [ {path:'README.md', content:'# {{title}}\n\n{{description}}\n', description:'...'}, {path:'docs/.gitkeep', ...}, {path:'src/.gitkeep', ...} ] };
export const OUTREACH_PROFILE: Profile = { ... };
export const PROFILES = { coding: CODING_PROFILE, outreach: OUTREACH_PROFILE } as const;
```

Used by the wizard's "Pick profile" step and the `/api/projects/[id]/github/link` server endpoint when scaffolding.

---

### 12. `code/src/components/MigrateRepoWizard.tsx` (NEW client component)

**Role:** 4-step modal for the per-project migration wizard (D-12, D-13).

**Closest analog:** `code/src/components/ProjectModal.tsx` (modal wrapper with multi-step state) + `code/src/components/ProjectForm.tsx` (multi-step form with dirty-state guard).

**Code excerpt from arch (tech.md L143-146):**
> `ProjectModal.tsx` Modal wrapper for create/edit project. Handles: drag-drop file onto modal (passes `droppedFile` to `ProjectForm`), archive confirm dialog, dirty form guard (`DiscardConfirmDialog` on Escape/backdrop/Cancel when `isFormDirty`).

**Phase-10 wizard steps:**
1. **Step 1 — Paste repo URL:** `<input>` for `https://github.com/owner/repo`; client-side validate URL shape; POST to a lightweight `/api/projects/[id]/github/preview` endpoint that just runs `checkRepoAccess` + `app installation check` + returns `{ access, app_installed, default_branch, populated }`. Show inline errors (D-18 access-denied state).
2. **Step 2 — Pick profile:** Radio buttons for `coding` / `outreach`. (MS Suite gray-disabled with "Deferred to v2.x" tooltip per OQ-05.)
3. **Step 3 — Preview & merge:** For each profile file, fetch the repo's existing content (if exists) and show a 3-way diff component (`<MergeFileChooser>` — internal subcomponent). Three buttons per file: Create / Merge / Skip. For Merge, embed a side-by-side `<textarea>` showing repo content vs profile content with a single merged result textarea below.
4. **Step 4 — Confirm:** Summary table; "Migrate" button POSTs to `/api/projects/[id]/github/link` with the chosen scaffold_files + profile.

**Dirty-state guard:** mirror `ProjectModal`'s `DiscardConfirmDialog` pattern when user hits Esc / backdrop on Steps 2/3/4.

---

### 13. `code/src/components/GitHubBackedBadge.tsx` (NEW)

**Role:** Small inline badge for project cards: green "GitHub-backed" if `github_repos.length === 1`; subtle "MongoDB-backed (v1)" + "Migrate" CTA otherwise (D-15).

**Closest analog:** `code/src/components/TagChip.tsx` — small inline badge with `slug`+`label`. Mirror the styling pattern (inline `style.backgroundColor` for Tailwind v4 purge safety).

---

### 14. `code/src/app/(auth)/login/link/page.tsx` (NEW, public)

**Role:** v1 password user lands here after successful bcrypt login when `account.github_id` is unset (D-03). Shows "Link your GitHub to continue" CTA → button hits `/api/auth/github/start?link=1` with the link-flow state.

**Closest analog:** `code/src/app/(auth)/pending/page.tsx` — single-CTA holding page with no AppShell.

**Phase-10 detail:** Client component renders single button "Sign in with GitHub to link your account". Polls `/api/auth/me` every 5s; on detection of `github_id`, redirects to `/projects`.

---

### 15. `code/src/app/api/projects/[id]/github/preview/route.ts` (NEW, authed)

**Role:** Wizard step-1 server preview. Cheap read-only call. Used to short-circuit the wizard before user invests effort.

**Closest analog:** None directly — closest is `code/src/app/api/auth/host-info/route.ts` (simple GET returning a single boolean about server state).

**Phase-10 contract:** body `{ owner, name }` → returns `{ access: boolean, app_installed: boolean, default_branch: string | null, populated: boolean, repo_url: string }`. No audit (D-10 read scope exclusion).

---

### 16. `SETUP.md` addendum (NEW, repo-root file)

**Role:** Human-readable branch-protection checklist for repo admins (D-17). Listed by Phase 10 success criterion #3.

**Closest analog:** `README.md` at repo root (existing). No `SETUP.md` exists today — Phase 10 creates it.

**Phase-10 contents (skeleton):**
```
# SETUP.md — team-sync deployment + repo admin guide

## For team-sync-backed GitHub repos

Required branch protection on the canonical branch (typically `main`):
- [ ] Require pull request before merging
- [ ] Dismiss stale pull request approvals when new commits are pushed
- [ ] Require signed commits
- [ ] Require status checks to pass before merging (if CI is configured)

Audit endpoint: hit `GET /api/admin/branch-protect-audit` (host only) to see which linked repos are missing protections.
```

---

### 17. `code/src/scripts/migrate-v1-projects.ts` (NEW — verifier-only, not bulk migrator)

**Role:** Per D-08 + D-15: there is **no bulk migration**. This script is a **read-only verifier** that lists v1 projects (those with `!github_repos || length===0`) so the host can see migration status. Mirrors `migrate-auth.ts` skeleton but does no writes.

**Closest analog:** `code/src/scripts/migrate-auth.ts` — the only existing one-time data script.

**Phase-10 detail:** Outputs CSV `project_id,title,created_by_email,thread_count` for the host's own bookkeeping. Run via `npm run audit:v1-projects` (new script in package.json).

---

## Files to modify

### 18. `code/src/models/Account.ts` (MODIFY)

**Add fields** to AccountDocument + AccountSchema (D-01..D-04, D-19):
```typescript
github_id: number | null;            // GitHub numeric user id
github_username: string | null;      // GitHub login
github_oauth_token_enc: string | null; // AES-256-GCM ciphertext
password_retired_at: Date | null;    // set when user finishes link-prompt migration (D-03)
```
Add sparse unique index: `AccountSchema.index({ github_id: 1 }, { unique: true, sparse: true });`

Email no longer required at create time (GitHub user might lack a public email); change to `{ type: String, required: false, default: null }`.

`password_hash` already nullable — no schema change there.

---

### 19. `code/src/models/Project.ts` (MODIFY)

**Add field** (D-05, D-06):
```typescript
github_repos: Array<{ owner: string; name: string; default_branch: string }>;
```
Schema entry: `github_repos: { type: [{ owner:{type:String,required:true}, name:{type:String,required:true}, default_branch:{type:String,required:true} }], default: [] }`.

**Add pre-save validator** for v2.0 length-1 enforcement:
```typescript
ProjectSchema.pre('save', function(next) {
  if (this.github_repos && this.github_repos.length > 1) {
    return next(new Error('github_repos length must be 0 or 1 in v2.0'));
  }
  next();
});
```
(Note: `pre('save')` does not fire on `updateOne`; route handlers must also pre-validate. Belt + suspenders.)

Add index: `ProjectSchema.index({ 'github_repos.owner': 1, 'github_repos.name': 1 });` for the branch-protect-audit query.

---

### 20. `code/src/lib/auth.ts` (MODIFY — minimal)

Per D-01: `withAuth` itself is unchanged. **The only delta** is the JWT payload type. The current literal `{ sub: string; jti: string; exp: number }` widens to:
```typescript
payload = p as { sub: string; jti: string; exp: number; github_id?: number; github_username?: string };
```
And the `AccountDocument` extension means downstream handlers see `user.github_id`/`user.github_username`/`user.github_oauth_token_enc` via the live DB lookup.

---

### 21. `code/src/app/api/auth/login/route.ts` (MODIFY)

Per D-03/D-04: after successful bcrypt + status === 'active', check `if (!account.github_id) return NextResponse.json({ redirect: '/login/link' }, { status: 200 })` *before* minting the JWT. This forces the link-prompt redirect (the link page then runs the OAuth dance and the callback `link=1` branch attaches github_id to the existing Account).

**Why not mint a JWT first?** Because the user has not completed the v2 identity attachment. Mint after the link succeeds, in the callback. Until then they're held at `/login/link`.

---

### 22. `code/src/app/api/auth/logout/route.ts` (MODIFY)

Per the code-context note in CONTEXT.md `<integration_points>`:
> Phase 10 addition: also clear `account.github_oauth_token_enc` on logout (defense-in-depth; user will re-OAuth on next sign-in).

After successful jti-denylist insert, also `Account.updateOne({_id: payload.sub}, { $unset: { github_oauth_token_enc: '' } })`. **No audit row** on logout (CONTEXT.md spec explicitly says skip).

---

### 23. `code/src/app/api/auth/me/route.ts` (MODIFY)

Add `github_id` + `github_username` to the response (frontend uses for avatar). Currently strips `password_hash`; extend the strip-list to also drop `github_oauth_token_enc` (never expose ciphertext to client):
```typescript
const { password_hash: _ph, github_oauth_token_enc: _ot, ...safeUser } = user as any;
```

---

### 24. `code/src/proxy.ts` (MODIFY)

Add the new public paths to `PUBLIC_PATHS`:
```typescript
const PUBLIC_PATHS = [
  '/login', '/login/link', '/register', '/pending',
  '/api/auth/register', '/api/auth/login', '/api/auth/host-info',
  '/api/auth/github/start', '/api/auth/github/callback',
];
```

---

### 25. `code/src/app/(auth)/login/page.tsx` (MODIFY)

Per D-04: replace email/password form with a single **"Sign in with GitHub"** button that submits a GET to `/api/auth/github/start`. **But** keep a fallback `<details>` panel revealed only when `?legacy=1` is present (grace-period password access for users mid-migration). Same `?error=denied`/`suspended` handlers preserved. Add new error code `?error=not_in_org` for D-18 sign-in failure mode.

---

### 26. `code/src/app/api/projects/route.ts` + `[id]/route.ts` (LIGHT MODIFY — informational)

Per D-06 + D-08: routes already return mixed v1/v2 docs because `github_repos` is just another field on the Project doc. **No filter changes required** — `getActivitySortedProjects` keeps working. The aggregation result type widens to include `github_repos?: Array<{...}>`. UI components branch on its presence.

**Type addition:** Update `code/src/types/project.ts` `ProjectListItem` to include `github_repos?: Array<{owner:string;name:string;default_branch:string}>` so client components can branch cleanly.

---

### 27. `code/src/components/ProjectCard.tsx` + `ProjectRow.tsx` (MODIFY)

Add the `<GitHubBackedBadge project={project}/>` near existing tracking-mode badge. Branch logic lives in the badge component.

---

### 28. `code/src/components/ProjectDetailClient.tsx` (MODIFY)

For v2-mode projects (`github_repos.length === 1`) where the current user lacks repo access (per a `repo_access: false` field returned by the server-side fetch for that project), render an inline "no-access" panel per D-18 with the deep-link + Refresh button. The Refresh button re-calls `checkRepoAccess` via a thin authed endpoint. For v1-mode projects, render the existing v1 content. Also render the "Migrate to GitHub repo" CTA + mount the `<MigrateRepoWizard>` modal when clicked.

Server-side: in `app/projects/[id]/page.tsx` (server component), after fetching the project, if `github_repos.length === 1`, call `checkRepoAccess(decryptToken(user.github_oauth_token_enc), owner, name)` and pass `repo_access: boolean` to the client.

---

## Test files

Mirror the project's co-located test convention. Each new lib + route gets a `*.test.ts` adjacent. Test scaffolding always uses `MongoMemoryServer + vitest`.

**Closest analog test:** `code/src/lib/auth.test.ts` (shown above) — `beforeAll` spins up MongoMemoryServer + sets env; `afterAll` tears down; tests use `it.todo` placeholders for the v1 phase pattern.

**Phase-10 test files (one per new module):**
- `code/src/lib/encryption.test.ts` — round-trip, GCM tag validation, missing key error.
- `code/src/lib/audit.test.ts` — happy path (DB row + console.log), action-enum validation.
- `code/src/lib/github-app.test.ts` — mocked Octokit; covers exchange + getUser + checkRepoAccess + org-membership.
- `code/src/models/AuditLog.test.ts` — schema/index registration.
- `code/src/app/api/auth/github/start/route.test.ts` — state cookie set + redirect URL.
- `code/src/app/api/auth/github/callback/route.test.ts` — state mismatch 400, new-user upsert, link-flow branch, not-in-org branch.
- `code/src/app/api/auth/github/unlink/route.test.ts` — clears fields + revokes jti.
- `code/src/app/api/projects/[id]/github/link/route.test.ts` — happy path + length>1 rejection + 412 app_not_installed.
- `code/src/app/api/admin/branch-protect-audit/route.test.ts` — host-only 403 for member; happy path returns missing protections.

For TDD_MODE we are running with `tdd_mode: false`, so tests are `it.todo` placeholders, matching the codebase pattern.

---

## Conventions to preserve (already established)

1. **Cookie name = `'token'`** (not `'jwt'` / `'auth'`) — for backward compat with v1 sessions.
2. **`mongoose.models.X ?? mongoose.model('X', schema)`** — idempotent model registration; never `mongoose.model('X', schema)` bare (hot-reload corrupts).
3. **`.lean()` reads** in `withAuth` and route handlers — returns plain objects, not full Mongoose docs.
4. **Fire-and-forget logging** — `try { await RequestLog.create(...) } catch {}` pattern — logging failures never block the request. Apply to AuditLog too? **Decision per D-09 + D-11:** Audit writes are critical evidence — keep them in the request path; failure should 500. But the `console.log` half is fire-and-forget (failure to log to stdout cannot block).
5. **Path imports use `@/`** alias mapped to `code/src/`.
6. **Test scaffolding:** `MongoMemoryServer` + `vitest`; `beforeAll`/`afterAll` env setup; `it.todo` for placeholders.
7. **Inline style for color** — Tailwind v4 purge means dynamic colors live in `style={{ color: '...' }}`.
8. **Server components** can do data fetching directly; **client components** marked `'use client'` and fetch via `fetch('/api/...')`.

---

## PATTERN MAPPING COMPLETE
