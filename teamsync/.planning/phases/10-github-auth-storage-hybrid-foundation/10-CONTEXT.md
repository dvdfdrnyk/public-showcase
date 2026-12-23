# Phase 10: GitHub Auth + Storage Hybrid Foundation - Context

**Gathered:** 2026-05-21
**Status:** Plans drafted; **revised post-plan-check on 2026-05-21** — see revision block below.

---

<post_plan_check_revision>

## POST-PLAN-CHECK REVISION (2026-05-21)

After independent plan-check (6 parallel `gsd-plan-checker` agents; verdicts in `PLAN-CHECK-2026-05-21.md` per phase) surfaced 5 HIGH defects in Phase 10, user pivoted on the auth architecture. **New direction locked below; original D-01..D-19 block preserved for traceability — items marked SUPERSEDED are no longer authoritative.**

### NEW DIRECTION: GitHub OAuth is the SOLE sign-in path for v2.0

- No email/password sign-in in v2.0.
- No external auth provider (Clerk / Supabase Auth / Auth0). Custom OAuth callback + existing JWT cookie + `withAuth` middleware.
- v1 email/password accounts get a one-time claim path on first GitHub OAuth callback matching their existing email.
- Single `teamsync-app` GitHub App (App ID <github-app-id>, Install <installation-id>) handles both user-auth (OAuth) and server-to-server (installation token) — unchanged from prior locked direction; C-15 mitigations stand.

### What's SUPERSEDED in the original D-block

- **D-01 (Bridge OAuth → JWT):** SIMPLIFIED. "Bridge" concept removed; OAuth callback mints JWT directly. No two-sign-in-path coexistence.
- **D-03 (v1 password migration with grace period):** REPLACED by **D-NEW-1** below.
- **D-04 (Sign-in UX, grace-period password flow, `?legacy=1` fallback):** REPLACED. `/login` is a single "Sign in with GitHub" CTA. No email/password fields anywhere in v2.0 UI. No `?legacy=1`.
- **Integration Points → `/api/auth/login` POST handler** (in `<code_context>` block below): REPLACED — `/api/auth/login` POST returns 410 Gone in v2.0. Same for `/api/auth/register` POST.

### What's UNCHANGED from the original D-block

- **D-02:** OAuth access token encrypted-at-rest on Account, refreshed transparently — unchanged (with addition: refresh-token field added per **D-NEW-3**).
- **D-05..D-08:** `github_repos[]` array + presence-based v1/v2 mode + `.team-sync.yml` render-time fetch + MongoDB-canonical thread history — unchanged.
- **D-09..D-11:** AuditLog collection + audit scope + CloudWatch dual-write — unchanged.
- **D-12..D-15:** Per-project migration wizard — unchanged (REPO migration, orthogonal to AUTH choice). **NOTE: D-13 wizard scope reduction (3-way merge → Create/textarea/Skip) flagged HIGH-3 in PLAN-CHECK; pending separate decision in walkthrough.**
- **D-16..D-18:** Bot signing + branch protection doc-only + per-repo access UX — unchanged.
- **D-19:** Dedicated `GITHUB_OAUTH_ENC_KEY` (same key for access AND refresh token) — unchanged.

### NEW decisions locked

- **D-NEW-1: v1 account migration via first-OAuth claim (replaces D-03).** On first OAuth callback, server checks `Account.findOne({ email: oauth_email })`. If a v1 account exists with no `github_id`, callback presents a confirmation UI: *"An existing team-sync account uses this email. Link it?"* → on confirm, attach `github_id` / `github_login` / encrypted tokens / `github_avatar_url` to the existing Account, clear `password_hash`, set `password_retired_at` to now. On decline, create new Account (host approval flow). On no v1 email match, create new Account directly.

- **D-NEW-2: Org-membership gate at OAuth callback.** Callback rejects any user not in `example-org` GitHub org. Rejection audited as `oauth_signin_failed_not_in_org` (no Account created on rejection — use sentinel ObjectId per the unresolved HIGH-5 walkthrough decision). User sees "Access denied: contact your team admin" page; no session created.

- **D-NEW-3: Refresh-token persistence (resolves HIGH-1 + HIGH-2).** Schema adds `Account.github_oauth_refresh_token_enc` alongside `github_oauth_token_enc` (same AES-256-GCM key via `GITHUB_OAUTH_ENC_KEY`). Required regardless of GitHub App "Expire user tokens" config (defensive — robust to both states). `withFreshToken<T>(account, op)` helper (added to Plan 10-02 exports) detects 401 on GitHub call, calls token-refresh endpoint with refresh token, persists new tokens, retries `op` with fresh access token. Refresh failure → propagate 401 to caller; Phase 11/12 surface as "Please reconnect GitHub" UX.

- **D-NEW-4: Email + email-verification handling.** OAuth scope includes `user:email`. Callback calls `/user/emails` to fetch primary verified email. If GitHub returns no verified email, sign-in rejected with `oauth_signin_failed_no_verified_email`. `Account.email` populated from GitHub's primary verified email (overrides any v1 stored email on claim).

- **D-NEW-5: Account schema deltas (full enumeration).**
  - ADD: `github_id: number` (immutable identity, **unique index** — primary GitHub identity link, NOT `github_login` which can change)
  - ADD: `github_login: string` (current username, indexed but not unique)
  - ADD: `github_oauth_token_enc: string`
  - ADD: `github_oauth_refresh_token_enc: string` *(D-NEW-3)*
  - ADD: `github_avatar_url: string | null`
  - ADD: `password_retired_at: Date | null` *(set when v1 claim flow completes)*
  - KEEP NULLABLE: `password_hash: string | null` *(already nullable in v1 schema)*
  - Existing fields (`name`, `email`, `status`, `role`, `tag_color`, `active_projects`, etc.) — unchanged.

### Plans affected (revision required in task #11 / gsd-planner pass)

| Plan | Required changes |
|---|---|
| **10-01** (schema) | Apply D-NEW-5 deltas; add `github_oauth_refresh_token_enc`; add `password_retired_at`; add unique index on `github_id`. |
| **10-02** (lib) | Add `withFreshToken<T>` export (HIGH-2 fix); add org-membership-check helper (D-NEW-2); add v1-claim helper (D-NEW-1); add `/user/emails` fetcher (D-NEW-4); remove all bridge / legacy / dual-path code. |
| **10-03** (callback route) | Implement D-NEW-1 claim flow + D-NEW-2 org gate + D-NEW-4 email handling; remove dual-sign-in-path logic; resolve HIGH-4 audit-failure policy + HIGH-5 sentinel-ObjectId per walkthrough decisions. |
| **10-04** (logout) | Unchanged (already correct). |
| **10-05** (per-project migration wizard) | Unchanged in scope; HIGH-3 (D-13 3-way merge scope) pending walkthrough decision. |
| **10-06** (UAT) | Swap scenarios: remove email/password sign-in cases; add OAuth-only happy path + org-gate rejection + v1-claim accept/decline + claim-mismatch + email-not-verified + refresh-token-expired-mid-session. |
| **NEW: route-410** (small plan or fold into 10-03) | `/api/auth/login` POST + `/api/auth/register` POST return 410 Gone in v2.0 cutover. v1 sessions still in-flight gracefully expire within 24h (existing JWT cookie expiry). |

### HIGH findings — status under new direction

| # | Finding | Status |
|---|---|---|
| 10-H1 | Refresh-token persistence missing from schema | **RESOLVED by D-NEW-3** |
| 10-H2 | `withFreshToken<T>` helper missing from Plan 10-02 T6 | **RESOLVED by D-NEW-3** |
| 10-H3 | D-13 wizard step 3 scope reduction (3-way merge → Create/textarea/Skip) | **Open — walkthrough decision required** |
| 10-H4 | Audit-failure policy contradiction (10-02 vs 10-03) | **Open — walkthrough decision required (simplified scope under OAuth-only)** |
| 10-H5 | Sentinel-ObjectId visibility gap | **Open — walkthrough decision required (simpler under OAuth-only: only org-gate rejections use sentinel)** |

### Open questions (carry forward to gsd-planner revision)

- **GitHub App "Expire user tokens" setting:** Operator confirms current state before plan-phase fires. D-NEW-3 makes us robust either way (refresh-token stored unconditionally).
- **v1 users without GitHub accounts:** Cannot sign in until they make a GitHub account. Acceptable for v2.0 (internal team; all members are in `example-org` org per HANDOFF).

---

### Walkthrough additions — 2026-05-21 (continued)

#### D-NEW-6: Wizard step 3 ships REAL 3-way merge (resolves Phase 10 HIGH-3; restores D-13 contractual UX)

The plan-check found Plan 10-05 silently scope-reduced D-13's 3-way merge to Create / textarea / Skip. Walkthrough decision: **restore the full merge UX**.

**Plan 10-05 — wizard preview endpoint + step 3 component:**
- Expand the wizard preview endpoint to fetch existing repo file content per template path (currently only checks existence). New endpoint output schema: `{ path, action: 'create'|'merge'|'skip', existing_content: string|null, template_content: string, v1_content: string|null }[]` per project-template file.
- Step 3 UI renders **side-by-side diff** for `merge`-action files (three columns: v1 markdown / profile template / existing repo). Use `react-diff-viewer` OR CodeMirror 6 merge addon (decide during research; both are viable).
- Per-file picker offers: **Mine** (use v1 content), **Theirs** (use repo content), **Both** (concatenated with a visible separator), **Custom** (open editor pre-populated with a Theirs default; user edits the final content).
- **`create`-action files** still get a single "accept profile template" button (no merge needed).
- **`skip`-action** is renamed to "Keep existing (no scaffold)" with explicit consent — no data-loss risk because nothing is overwritten.
- +2-3 tasks in Plan 10-05 (preview endpoint extension, step 3 UI component, integration test).

#### D-NEW-7: Audit-failure policy = log-only, never throw (resolves Phase 10 HIGH-4)

**Plan 10-02 T4 must_haves.truths update:** Change `"console.log failure cannot block but DB failure throws (audit is critical evidence)"` to `"recordAudit catches all errors internally; emits structured log line with dual_write_failed: true flag on DB write failure; never throws to callers."`

**Plan 10-02 `recordAudit(input)` implementation:**
- Wrap MongoDB `AuditLog.create()` in try/catch.
- On success: emit `console.log(JSON.stringify({ tag: 'audit', ...auditDoc }))` for CloudWatch.
- On DB failure: emit `console.log(JSON.stringify({ tag: 'audit', ...auditDoc, dual_write_failed: true, error: err.message }))` — DOES NOT THROW. Caller proceeds.
- CloudWatch metric filter on `dual_write_failed: true` alarms when rate exceeds threshold (Phase 15 D-12 admin-error-visibility scope; flag in Phase 15 CONTEXT cross-phase notes).

**Plan 10-03 T2 step 8:** Remove the try/catch wrapper (no longer needed — `recordAudit` is itself non-throwing). Sign-in callback simply calls `await recordAudit({...})` inline; never awaits a rejection.

**Rationale (per walkthrough):** Under OAuth-only direction, sign-in is the SOLE auth path. A MongoDB blip during `recordAudit` cannot be allowed to lock the entire team out. CloudWatch logs ARE the audit record; MongoDB is the queryable index. SOC2/CISO evidence preserved via the dual-write design.

#### D-NEW-8: SYSTEM_ACTOR_ID sentinel handling for v2.0; reserved Account doc deferred to v2.1+

**Plan 10-01 T3 (or new sub-task in 10-01):**
- Export `SYSTEM_ACTOR_ID = '000000000000000000000000'` as a named constant from `code/src/models/AuditLog.ts` (or a new `code/src/lib/audit-constants.ts`).
- Used by Plan 10-03 callback for `oauth_signin_failed_not_in_org` (D-NEW-2) + `oauth_signin_failed_no_verified_email` (D-NEW-4) + any future no-Account audit rows.

**Plan 10-05 SETUP.md addendum (or new task in 10-05):**
- Add an "AuditLog query reference" section to SETUP.md.
- Document the `SYSTEM_ACTOR_ID` sentinel value explicitly: *"AuditLog rows where the actor is the system (e.g., sign-in failed before Account creation) use `account_id: ObjectId('000000000000000000000000')`. `.populate('account_id')` returns null on these rows. CISO query writers must explicitly filter on or include sentinel rows."*
- Include 3 example queries: (1) all sign-in events grouped by success/failure, (2) failures-by-rejection-reason, (3) sentinel-only rows (org-gate + no-verified-email events).

**Deferred to v2.1+:** Reserved system Account doc to eliminate sentinel ergonomics issue. Tracked at `.planning/todos/pending/2026-05-21-v21-auditlog-system-actor-account.md`.

#### D-NEW-9: Project.repo_profile field persisted by Phase 10 wizard (resolves Phase 11 HIGH-1 cross-phase defect)

**Plan 10-01 — Project schema delta:**
- ADD: `repo_profile: { type: String, enum: ['coding', 'outreach'], required: false, default: null }` to Project schema.
- `required: false` because v1 projects (no `github_repos`) have no profile — `null` is the "v1-mode" sentinel. v2-mode projects (length-1 `github_repos`) MUST have a non-null `repo_profile` enforced by route-level validation.

**Plan 10-05 wizard Step 4 (Confirm):**
- The migration wizard already collects profile choice in Step 2 (per existing D-12). Persist it: `Project.updateOne({ _id }, { $set: { github_repos: [{...}], repo_profile: chosenProfile } })`.
- Wizard frontmatter validation: reject submission if `repo_profile` is not in `['coding', 'outreach']`.

**Phase 11 follow-up (will be applied in Phase 11 revision pass):**
- Plan 11-03 T1 + Plan 11-05 T3 drop the `(project as any).repo_profile ?? 'coding'` cast in favor of `project.repo_profile` (type-safe; reads `'coding' | 'outreach'` directly per the updated AccountDocument typings).
- Plan 11-05 UAT Scenario 1 explicitly covers BOTH coding and outreach branches.

</post_plan_check_revision>

---

<domain>
## Phase Boundary

Phase 10 delivers two foundational v2.0 capabilities that everything else in PC-01 (Phases 11, 12) and PC-02 (Phases 13-15) builds on:

1. **GitHub OAuth authentication** — Team members sign in to team-sync via the `teamsync-app` GitHub App (App ID <github-app-id>, Install <installation-id>). The single app handles both user-auth (OAuth) and server-to-server write (installation token). Sign-in mints our own JWT in an httpOnly cookie; existing `withAuth` HOF + RevokedToken denylist + DB status check pattern is preserved.

2. **Storage hybrid data model** — Project documents gain a `github_repos: []` array field. Absence = v1 mode (MongoDB-canonical, render from DB). Presence = v2 mode (git-canonical, render from GitHub via PC-01 Phase 11 read path; MongoDB is cache/index). Non-project data (image uploads, user profiles, session state) remains canonically in MongoDB regardless.

**In scope:** GitHub OAuth flow + callback route, JWT bridge with `github_id`/`github_username` claims, encrypted OAuth-token storage on Account, one-time link prompt for v1 password accounts, `Project.github_repos` array field (length=1 enforced for v2.0), `AuditLog` MongoDB collection, structured `[audit]` console.log lines, per-project migration wizard, GitHub App GPG signing setup for bot commits.

**Out of scope (for Phase 10 specifically):** Repo read path (Phase 11), repo write path (Phase 12), `.team-sync.yml` parsing (Phase 11), markdown rendering (Phase 11), CodeMirror editor (Phase 12), App Runner hosting (Phases 13-15).

</domain>

<decisions>
## Implementation Decisions

### OAuth ↔ JWT Integration (Area #1)

- **D-01: Bridge model — GitHub OAuth → our JWT.** New route `/api/auth/github/callback` exchanges the OAuth code for a GitHub access token, validates the user against Account by `github_id` (or creates a new Account on first sign-in), mints our own JWT with claims `{ sub: accountId, jti, github_id, github_username, exp }`, sets it in the existing httpOnly `token` cookie. `withAuth` HOF is **unchanged** — it still verifies our JWT signature, checks RevokedToken denylist, reads Account from DB, returns 401 if `status !== 'active'`. The only change in `withAuth` is the JWT payload now carries `github_id` for downstream routes that need it.

- **D-02: OAuth access token stored encrypted at rest on Account.** New field `account.github_oauth_token_enc` (encrypted via app-key derived from JWT_SECRET or a dedicated GITHUB_OAUTH_ENC_KEY env var). Decrypted on-demand for per-request GitHub API calls in the read path (Phase 11). Refreshed transparently when GitHub returns 401. Our JWT session lifetime is independent of GitHub OAuth token lifetime.

- **D-03: v1 password account migration — one-time link prompt at next login.** v1 `/api/auth/login` password flow stays operational for ONE grace period after v2.0 deploy. After v1 user authenticates with their existing password, server checks if `account.github_id` is set. If not, redirect to a "Link your GitHub account to continue" page → OAuth dance → server attaches `github_id`, `github_username`, encrypted OAuth token to the existing Account doc → password is deactivated (clear `password_hash`, set `password_retired_at`) → future sign-ins are GitHub OAuth only. Account history (threads, replies, activity_logs) preserved via the same `_id`.

- **D-04: Sign-in UX after migration.** New `/login` page is single "Sign in with GitHub" CTA — no email/password fields visible to users who haven't authenticated yet. The grace-period password flow is reached only by users with active password sessions or via a fallback `/login?legacy=1` query param (used for the link-prompt redirect). Once the user base has fully migrated, `?legacy=1` can be retired.

### Project ↔ Repo Schema (Area #2)

- **D-05: `github_repos: []` array field on Project model — forward-compatible from day 1.** Schema: `github_repos: [{ owner: string, name: string, default_branch: string }]`. v2.0 route validation **enforces `length === 1`** (or `length === 0` for v1 mode). v2.1 multi-repo (C-20) lifts the constraint without a schema migration.

- **D-06: Presence-based v1/v2 detection.** Routes check `!project.github_repos || project.github_repos.length === 0` → v1 mode (DB-canonical); otherwise → v2 mode (git-canonical with DB cache/index). `Project.find()` returns BOTH v1 and v2 projects mixed; UI components branch on `github_repos[0]` presence per-card.

- **D-07: `.team-sync.yml` override fetched on render, NOT stored in DB.** Render-time fetch from the repo's default branch, cached for ~5 min (matches READ-04). Keeps DB clean of stale config; the repo is the source of truth for repo-level config.

- **D-08: v1 → v2 thread/reply/image data stays in MongoDB indefinitely through v2.0.** Migration only affects PROJECT CONTENT (markdown files + code). Thread history (Update collection), reply system, GridFS images all remain in MongoDB per the locked STOR-02 decision. PC-03 inbox migration (GitHub Issues) is v2.1.1; not in scope here.

### Audit Log (Area #3)

- **D-09: New `AuditLog` MongoDB collection.** Schema:
  ```typescript
  {
    _id: ObjectId,
    account_id: ObjectId,           // ref to Account
    action: 'oauth_signin' | 'oauth_token_refresh' | 'oauth_link' | 'oauth_unlink'
           | 'git_commit' | 'git_push' | 'repo_link' | 'repo_unlink',
    repo?: { owner: string, name: string },  // null for OAuth actions
    target_path?: string,           // for commits — what file path
    branch?: string,                // for commits/pushes
    sha?: string,                   // for commits — commit hash
    timestamp: Date,
    success: boolean,
    error_message?: string,
    http_status?: number,           // for write API failures
  }
  ```
  Indexes: `{ account_id: 1, timestamp: -1 }`, `{ "repo.owner": 1, "repo.name": 1, timestamp: -1 }`. TTL index on `timestamp` with `expireAfterSeconds: 31536000` (365 days — long retention for CISO review).

- **D-10: Audit scope = writes + OAuth lifecycle (Option 2 from discussion).** Captures: `oauth_signin`, `oauth_token_refresh`, `oauth_link`, `oauth_unlink`, `git_commit`, `git_push`, `repo_link`, `repo_unlink`. Does NOT capture reads, fetches, branch-protect-checks (those go to existing RequestLog as before; full read-trail coverage is a v2.X upgrade trigger — see Deferred Ideas).

- **D-11: Structured console.log JSON lines for CloudWatch.** Every AuditLog DB insert is accompanied by `console.log(JSON.stringify({ tag: 'audit', ...auditDoc }))` so PC-02 Phase 14/15 CloudWatch metric filters can fire alarms on suspicious patterns (e.g., burst of `git_push` failures, OAuth signin from a new IP). Dual-write pattern: DB is the queryable record; CloudWatch is the alerting + analytics surface.

### v1 → v2 Migration UX (Area #4)

- **D-12: Per-project "Migrate to GitHub repo" wizard on Project detail page.** Visible only when `!project.github_repos || project.github_repos.length === 0`. 4-step modal:
  1. Paste GitHub repo URL → server validates GitHub App has install access + user has repo read access via the OAuth token.
  2. Pick profile preset: `coding` or `outreach` (MS Suite deferred per OQ-05).
  3. Preview convention render — show which files become which sections; allow opting into `.team-sync.yml` override file generation.
  4. Confirm — server writes `github_repos: [{...}]` onto Project doc; fires `repo_link` audit event.

- **D-13: Always offer profile scaffolding, with merge-or-skip prompt per-file for populated repos.** Strategic direction (user-stated): the goal is a **standardized base repo structure**. The wizard's Step 2 scaffold step ALWAYS runs:
  - **Empty repo:** profile preset writes the full starter folder structure as the first commit (e.g. Coding profile creates `README.md`, `docs/`, `src/` placeholders).
  - **Populated repo:** wizard shows a per-file confirm panel — each profile template file is listed with one of three actions: "Create" (file doesn't exist; safe to add), "Merge" (file exists with different content; show 3-way merge diff; user picks final content), "Skip" (file exists; user keeps repo version unchanged).
  - All scaffolded files get a single commit attributed to the GitHub App's GPG bot identity, with message `chore(team-sync): scaffold {profile} profile structure`.

- **D-14: `.team-sync.yml` per-repo overrides are TRANSITIONAL.** Treat overrides as scaffolding for the migration period only. Long-term direction: phase out `.team-sync.yml` overrides OR fold their common patterns into canonical profile templates (`coding`, `outreach`) so the standardized structure spreads. PC-01 Phase 11 implementation should make `.team-sync.yml` parseable but log warnings when a repo deviates from the canonical profile structure (gives us telemetry for future absorption into profiles).

- **D-15: No bulk migrate, no auto-prompt.** User-driven decision per-project; the wizard is the only entry point. Migrated projects display a green "GitHub-backed" badge; un-migrated v1 projects show a subtle "MongoDB-backed (v1)" badge with a "Migrate to GitHub" CTA in the project header.

### Claude's Discretion (defaults locked without discussion)

- **D-16: GitHub App GPG bot signs ALL team-sync-originated commits.** Use the GitHub App's built-in signing capability (`signature` field on commits via the GitHub Apps API), not per-user GPG. Single signature simplifies CISO review (one identity = one mitigation) and matches the locked decision to use a single GitHub App for user-auth + server-to-server (GHAUTH-01).

- **D-17: Branch protection is documented in SETUP.md as a repo-admin checklist; no programmatic enforcement in v2.0.** Phase 10 ships:
  - SETUP.md addendum: "Required branch protection rules for team-sync-backed repos" (require-PR, dismiss-stale-approvals, require-signed-commits, require-status-checks).
  - A `/api/admin/branch-protect-audit` endpoint that ON DEMAND inspects all linked repos and reports which protections are missing (read-only check; logs to AuditLog).
  - Programmatic enforcement (rejecting writes to repos with missing protection) is **deferred to the v2.X CISO review pass** — listed as the formal CISO-review action item.

- **D-18: Per-repo access denial UX.** Sign-in succeeds globally as long as the user authenticates with GitHub OAuth (regardless of per-repo access). When a user tries to view a v2-mode project whose linked repo they can't access, the project page renders an inline "no-access" state: "You don't have access to this repo. Ask the project owner to add you on GitHub." + deep-link to the repo's GitHub URL + a "Refresh" button that re-checks access (useful right after the user is granted access). Sign-in failure mode (user is not in example-org GitHub org at all) is handled at OAuth callback — surfaces an "Access denied: contact your team admin" page with no session created.

- **D-19: Encryption key for `github_oauth_token_enc`.** Dedicated env var `GITHUB_OAUTH_ENC_KEY` (256-bit hex; stored in Secrets Manager as `teamsync/github-oauth-enc-key` — needs to be added to the pre-staged secrets list in PC-02 Phase 14 SEC-01 scope). NOT derived from JWT_SECRET so rotating the JWT secret doesn't invalidate stored OAuth tokens. Pre-stage during Phase 10 plan-phase as a triggered prereq.

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### v2 Scope + Locked Decisions
- `.planning/research/V2-SCOPING-REGISTRY.md` § "PC-01 — GitHub-backed project storage" (lines 846–891) — locked decisions 1–7 + open-question resolutions
- `.planning/research/V2-SCOPING-REGISTRY.md` § "v2 Milestone Synthesis" (lines 1515–1622) — wave manifest + v2.0 cuts
- `.planning/research/V2-SCOPING-REGISTRY.md` § "Constraints Summary" (lines 94–142) — C-13 storage vestige, C-14 cron-mutations, C-15 CISO review, C-16 GitHub access, C-19 page-view fetch
- `.planning/HANDOFF.json` `critical_identifiers_for_v2_buildout.github` — App ID <github-app-id>, Install <installation-id>, callback URLs (prod + dev)
- `.planning/HANDOFF.json` `risk_flags_carrying_forward` — C-15 CISO review evidence requirement

### v2.0 Requirements
- `.planning/REQUIREMENTS.md` § "PC-01" → GHAUTH-01..06 + STOR-01..04 (Phase 10's 10 requirements)
- `.planning/REQUIREMENTS.md` Traceability table (all REQ-IDs → phase mapping)

### v1 Auth + DB Implementation (build-on assets)
- `code/src/lib/auth.ts` — `withAuth` HOF (jose JWT + cookie + denylist + DB status check); reused as-is in Phase 10
- `code/src/lib/db.ts` — `connectDB()` Mongoose connection singleton
- `code/src/models/Account.ts` — Account schema (Phase 10 adds: `github_id`, `github_username`, `github_oauth_token_enc`, `password_retired_at` fields)
- `code/src/models/RevokedToken.ts` — JWT denylist (unchanged)
- `code/src/models/RequestLog.ts` — existing per-request API log (Phase 10 adds: parallel `AuditLog` collection for write + OAuth lifecycle events)
- `code/src/models/Project.ts` — Project schema (Phase 10 adds: `github_repos: []` array field)
- `code/src/scripts/migrate-auth.ts` — v1 auth migration script (pattern reference for v2 schema migration)
- `code/src/app/api/auth/*` — 7 existing auth routes (login/logout/register/me/host-info/events/accounts) — Phase 10 adds: `/api/auth/github/callback`, `/api/auth/github/start`, modifies `/api/auth/login` to short-circuit to GitHub OAuth for new users

### Codebase Maps (for downstream agents who haven't loaded code yet)
- `.planning/codebase/tech.md` — Tech stack overview
- `.planning/codebase/arch.md` — Architecture map
- `.planning/codebase/quality.md` — Conventions, testing patterns

### GitHub App Integration Reference (for researcher to look up)
- GitHub Apps OAuth flow: `https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-user-access-token-for-a-github-app`
- GitHub App commit signing: `https://docs.github.com/en/rest/git/commits#create-a-commit` (use `signature` parameter with the App's GPG key)
- Branch protection API (for `/api/admin/branch-protect-audit`): `https://docs.github.com/en/rest/branches/branch-protection`

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets

- **`withAuth` HOF (`code/src/lib/auth.ts`)** — Reused unchanged in Phase 10. JWT signature verify → RevokedToken denylist check → Account `status === 'active'` check → invokes handler with Account doc. The bridge model (D-01) just changes WHERE the JWT comes from (GitHub OAuth callback instead of password login) — withAuth itself is agnostic to the source.

- **`connectDB()` singleton (`code/src/lib/db.ts`)** — Mongoose connection cache. All Phase 10 new collections (AuditLog), Account schema extensions, and Project schema extensions use the same connection.

- **JWT minting pattern from `code/src/app/api/auth/login/route.ts`** — Phase 10's `/api/auth/github/callback` should mirror this: same SignJWT pattern with HS256 + JWT_SECRET, same cookie set with `httpOnly: true; secure: true; sameSite: 'lax'`, same `jti` UUID generation.

- **RevokedToken model** — Logout adds tokens here; Phase 10 leaves this unchanged. GitHub OAuth sign-in flow does NOT need to revoke anything on success.

- **RequestLog model** — Phase 10 keeps RequestLog for API-call history (every `withAuth`-protected request still logs here); AuditLog is a NEW parallel collection for the narrower set of git-write + OAuth-lifecycle events.

### Established Patterns

- **Mongoose schema extension via `.add()`** — Account + Project schema additions (D-05, D-19 etc.) should use Mongoose's schema-extension pattern to keep schema definitions in one file per model.

- **httpOnly cookie naming: `token`** — The existing cookie name is `token`. Keep it for backward compatibility with v1 sessions during the grace period; do NOT rename to `jwt` or `auth`.

- **Account `findOne().lean()` in withAuth** — Returns plain object. Phase 10 extensions to Account (adding `github_id`, `github_username`, `github_oauth_token_enc`) need TypeScript types in `AccountDocument`.

- **Encrypted-at-rest pattern** — No prior pattern in the codebase; Phase 10 introduces one for the OAuth token. Use Node's built-in `crypto` module (AES-256-GCM). Pattern lives in `code/src/lib/encryption.ts` (new file).

### Integration Points

- **`/api/auth/login` POST handler** — Modified: if request body has `email + password`, fall through to existing password flow (during grace period). If request body has no credentials, return 302 to `/api/auth/github/start`. After v1 user-base fully migrated, this entire route can be simplified.

- **`/api/auth/me` GET handler** — Unchanged response shape externally, but internally returns `account.github_username` in addition to existing fields. Frontend AppShell can display avatar from `github_username` if present.

- **`Project.find()` query usages across `code/src/app/api/projects/*`** — All call sites need to handle BOTH v1 (no `github_repos`) and v2 (`github_repos.length === 1`) mixed in the same query results. Per-route branching in v2-aware handlers.

- **Logout flow (`/api/auth/logout`)** — Phase 10 addition: also clear `account.github_oauth_token_enc` on logout (defense-in-depth; user will re-OAuth on next sign-in). Adds a `oauth_unlink`-ish audit event? Actually no — unlink is a distinct action (user explicitly disconnecting GitHub). Logout simply ends the session. Skip the audit event on logout.

</code_context>

<specifics>
## Specific Ideas

- **User-stated strategic direction (locked during D-14):** "the goal is to have a standardized base repo structure. any additional customizations on top of that are up to the user, but the potential 'own conventions' per repo should eventually be either phased out or merged into the default structure." This means: profile presets are the canonical structures; `.team-sync.yml` overrides are TRANSITIONAL; PC-01 Phase 11 should emit telemetry on deviations from canonical structure so we know what to absorb into profile templates over time.

- **Single GitHub App for everything** (locked in V2-SCOPING-REGISTRY, divergence from C-15/C-19 two-entity model) — repeats across multiple decisions; downstream agents should NOT spec a separate OAuth App.

- **The Account schema's `github_oauth_token_enc` is the ONLY new sensitive field requiring encryption.** RevokedToken JTIs, RequestLog rows, AuditLog rows are all NOT user-secret-bearing. The encryption key needs to land in Secrets Manager during PC-02 Phase 14 — flag this cross-phase prereq.

</specifics>

<deferred>
## Deferred Ideas

### v2.X upgrade triggers (noted for later milestones)
- **AuditLog Option 3 — full git-activity coverage** (every read/fetch/branch-protect-check, not just writes + OAuth lifecycle). Adds CISO-review depth + better forensics. Trade-off: high write volume (cardinality scales with READ-02 page-view fetches), needs TTL trim (90 days?) or sampling. Trigger: CISO review requests it, OR observed audit gaps in v2.X security incidents.

- **Programmatic branch-protection enforcement** — reject git_commit/git_push to repos that fail `/api/admin/branch-protect-audit`. Defer to v2.X CISO review pass (D-17 explicitly lists this as the formal CISO action item).

- **`.team-sync.yml` per-repo overrides phase-out / absorption.** Long-term direction per user-stated strategic intent. Will need: telemetry on which override patterns are common across repos; a "promote to canonical profile" mechanism in admin tooling. Trigger: enough projects active + clear deviation patterns observable in production data.

- **GitHub OAuth Apps (separate user-auth entity)** — the C-15/C-19 two-entity model that Standard's CISO review might prefer. Currently mitigated by audit log + signed commits + branch protection. If CISO review (v2.X) rejects single-App model, this is the migration target.

### Cross-phase items
- `GITHUB_OAUTH_ENC_KEY` env var must be staged in Secrets Manager during PC-02 Phase 14 (SEC-01 scope). Add to that phase's pre-flight as `teamsync/github-oauth-enc-key`.

### Reviewed Todos (not folded)
None — none of the 18 pending todos had `resolves_phase: 10`. The 3 todos linked to v2.0 phases all went to Phase 11 or Phase 15.

</deferred>

---

*Phase: 10-GitHub Auth + Storage Hybrid Foundation*
*Context gathered: 2026-05-21*
