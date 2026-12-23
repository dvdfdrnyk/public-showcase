---
phase: 10-github-auth-storage-hybrid-foundation
plan: 02
subsystem: auth
tags: [oauth, github, encryption, audit, aes-256-gcm, octokit, jose, mongoose]

# Dependency graph
requires:
  - phase: 10
    provides: AuditLog model + SYSTEM_ACTOR_ID export (Plan 10-01 T3 — Wave 1 sibling, parallel)
  - phase: 10
    provides: Account schema with D-NEW-5 OAuth fields (Plan 10-01 T1 — Wave 1 sibling, parallel)
provides:
  - encryption.ts AES-256-GCM helpers (encryptToken / decryptToken) keyed off GITHUB_OAUTH_ENC_KEY
  - audit.ts centralized recordAudit() — never-throw dual-write to MongoDB AuditLog + structured console.log
  - github-app.ts Octokit wrapper exposing OAuth flow primitives + 4 D-NEW helpers (verifyOrgMembership, getPrimaryVerifiedEmail, findOrClaimV1Account, withFreshToken) + installation/repo/branch/file helpers
  - setOctokitFactory() test-injection seam for stubbing Octokit without nock/msw
  - Same encryption key + wire format encrypts both access AND refresh tokens (D-NEW-3)
affects:
  - 10-03 (OAuth callback route — calls exchangeCodeForToken / getAuthenticatedUser / verifyOrgMembership / getPrimaryVerifiedEmail / findOrClaimV1Account / recordAudit)
  - 10-04 (logout / unlink — calls recordAudit + encryption helpers)
  - 10-05 (migration wizard — calls checkRepoAccess / checkAppInstalledOnRepo / getRepoFileContent / putRepoFileContents / recordAudit)
  - 10-06 (UAT — exercises OAuth flow + claim flow + org-gate + refresh path)
  - 11 (read path — calls withFreshToken<T>(account, op) for every per-request GitHub API call)
  - 12 (write path — calls putRepoFileContents + recordAudit('git_commit'/'git_push'))

# Tech tracking
tech-stack:
  added:
    - "@octokit/app ^16.1.2 (App-installation token minting)"
    - "@octokit/rest ^22.0.1 (Octokit REST client)"
  patterns:
    - "AES-256-GCM encrypted-at-rest: key read at call-time, 12-byte random IV per call, wire format iv:tag:ct base64 (mirrors db.ts MONGODB_URI pattern; introduces first encrypted field in the codebase)"
    - "Centralized audit dual-write: recordAudit() is SOLE caller of AuditLog.create(); mirrors notifications.ts → Notification.create() centralization"
    - "Never-throw audit (D-NEW-7): MongoDB blip during recordAudit emits dual_write_failed:true via console.log; sign-in cannot be locked out by transient DB issue"
    - "Constructor-injected Octokit factory (10-RESEARCH Q11): setOctokitFactory(f) swap; tests stub via vi.fn() — no nock/msw"
    - "D-NEW-3 refresh-token wrapper withFreshToken<T>(account, op): auto-401-refresh + re-encrypt + persist + retry + audit; emits oauth_token_refresh"
    - "Discriminated-union claim result (D-NEW-1): findOrClaimV1Account returns { was_claim | is_new | is_existing_v2 } so callers branch type-safely"

key-files:
  created:
    - "code/src/lib/encryption.ts (73 lines — AES-256-GCM with descriptive errors)"
    - "code/src/lib/encryption.test.ts (28 lines — 8 it.todo placeholders)"
    - "code/src/lib/audit.ts (110 lines — never-throw recordAudit + AuditAction enum)"
    - "code/src/lib/audit.test.ts (40 lines — 11 it.todo placeholders covering non-throw policy)"
    - "code/src/lib/github-app.ts (614 lines — 14 exported functions + D-NEW helpers)"
    - "code/src/lib/github-app.test.ts (111 lines — 31 it.todo placeholders across 6 describe blocks)"
  modified:
    - "code/package.json (+2 deps)"
    - "code/package-lock.json (resolved tree)"

key-decisions:
  - "AES-256-GCM with explicit 3-part wire format (iv:tag:ct base64) — auth tag in single field; round-trip + tamper smoke-tested"
  - "recordAudit() never throws (D-NEW-7): caller try/catch wrappers are redundant under the new contract; Plan 10-03 will remove its wrapper"
  - "Refresh-token field is treated as required from exchangeCodeForToken — defensive per D-NEW-3 (robust to either state of GitHub App 'Expire user tokens' toggle); throws if GitHub returns none"
  - "verifyOrgMembership uses /user/memberships/orgs/{org} instead of /orgs/{org}/members/{login} — works without knowing login upfront (replaces pre-revision checkOrgMembership)"
  - "findOrClaimV1Account does NOT mutate v1 doc on claim — caller (10-03 callback) renders confirmation UI before linking"
  - "withFreshToken uses dynamic import('./audit') to avoid potential circular-dep tooling issues if audit.ts ever needs github-app imports"

patterns-established:
  - "Env-var-at-call-time: every env-dependent function reads process.env inside the body (mirrors db.ts) so startup never crashes on missing env"
  - "Octokit factory injection: setOctokitFactory(f) is the canonical test seam; production default is `(auth) => new Octokit({ auth })`"
  - "AuditAction enum (10 values): oauth_signin / oauth_signin_failed_not_in_org (D-NEW-2) / oauth_signin_failed_no_verified_email (D-NEW-4) / oauth_token_refresh / oauth_link (D-NEW-1) / oauth_unlink / git_commit / git_push / repo_link / repo_unlink"
  - "Dual-write audit log line shape: `{ tag: 'audit', ...doc.toObject() }` on success OR `{ tag: 'audit', ...auditDoc, dual_write_failed: true, error }` on DB failure"

requirements-completed: [GHAUTH-01, GHAUTH-05, GHAUTH-06]

# Metrics
duration: 8min
completed: 2026-05-21
---

# Phase 10 Plan 02: Crypto + audit + GitHub-App lib modules Summary

**Three pure-server library modules — AES-256-GCM encryption keyed off GITHUB_OAUTH_ENC_KEY, centralized never-throw audit logger emitting dual-write CloudWatch lines, and a fully-typed Octokit wrapper exporting all four D-NEW OAuth-only helpers (withFreshToken, verifyOrgMembership, getPrimaryVerifiedEmail, findOrClaimV1Account) plus installation-token + signed-commit + branch-protection plumbing.**

## Performance

- **Duration:** 8 min (executor wallclock)
- **Started:** 2026-05-21T16:23:32Z
- **Completed:** 2026-05-21T16:31:36Z
- **Tasks:** 7
- **Files created:** 6
- **Files modified:** 2

## Accomplishments

- **encryption.ts** — Node-`crypto`-backed AES-256-GCM with descriptive errors; round-trip + tamper detection smoke-tested. Same key + wire format encrypts both the GitHub OAuth access token AND the refresh token per D-NEW-3.
- **audit.ts** — Never-throw `recordAudit()` (D-NEW-7); dual-write to AuditLog collection + structured `{ tag: 'audit', ... }` console.log; on DB failure emits a `dual_write_failed: true` flag for CloudWatch alarming (Phase 15). `AuditAction` enum exports all 10 baseline values matching the AuditLog schema.
- **github-app.ts** — 14 exported functions covering: OAuth flow primitives (exchangeCodeForToken / refreshUserToken / getAuthenticatedUser), all 4 D-NEW helpers, installation-token plumbing, signed-commit `putRepoFileContents`, branch-protection reader, and `getRepoFileContent` for the Plan 10-05 3-way merge UI. `setOctokitFactory(f)` lets tests stub without HTTP mocking.
- **Test scaffolding** — 50 `it.todo` placeholders across the 3 test files (8 encryption + 11 audit + 31 github-app); vitest exits 0; gives Plan 10-03..10-06 a stable contract to wire concrete tests against.
- **`@octokit/app` + `@octokit/rest` dependencies installed** — ESM imports verified via dynamic-import smoke test (both packages are ESM-only; TypeScript callers use static ESM imports).

## Task Commits

Each task was committed atomically:

1. **Task 1: Add @octokit/app + @octokit/rest deps** — `e952d29` (chore)
2. **Task 2: encryption.ts AES-256-GCM helpers** — `56f5732` (feat)
3. **Task 3: encryption.test.ts placeholders** — `fc7a678` (test)
4. **Task 4: audit.ts never-throw recordAudit()** — `7a74690` (feat)
5. **Task 5: audit.test.ts placeholders** — `562fce9` (test)
6. **Task 6: github-app.ts Octokit wrapper + D-NEW helpers** — `a90b67f` (feat)
7. **Task 7: github-app.test.ts placeholders** — `f002f92` (test)

_All commits on `worktree-agent-a12f23af29c44f831` (per the worktree-agent-* namespace required by the parallel-executor branch contract)._

## Files Created/Modified

### Created

- `code/src/lib/encryption.ts` — `encryptToken(plaintext) / decryptToken(wire)` AES-256-GCM helpers; wire format `iv:tag:ct` base64; `getKey()` reads `GITHUB_OAUTH_ENC_KEY` at call-time with descriptive error messages on missing/malformed key.
- `code/src/lib/encryption.test.ts` — 8 `it.todo` placeholders covering round-trip, random-IV, tamper detection, missing-key, malformed-wire, and D-NEW-3 access+refresh dual-use.
- `code/src/lib/audit.ts` — `recordAudit(input)` async function + `AuditAction` type + `RecordAuditInput` interface; never-throw policy with `dual_write_failed:true` flag on DB failure (D-NEW-7); accepts `SYSTEM_ACTOR_ID` string for no-Account failure audits.
- `code/src/lib/audit.test.ts` — 11 `it.todo` placeholders covering DB write, console.log emission, non-throw on DB failure, dual_write_failed shape, all 10 enum values, sentinel handling.
- `code/src/lib/github-app.ts` — 14 exported functions; lazy `App` singleton; constructor-injected Octokit factory; consumes 6 env vars at call-time; implements D-NEW-1..4 helpers per the post-plan-check revision contract.
- `code/src/lib/github-app.test.ts` — 31 `it.todo` placeholders across 6 describe blocks (OAuth, verifyOrgMembership, getPrimaryVerifiedEmail, findOrClaimV1Account, withFreshToken, installation+repo+branch+file).

### Modified

- `code/package.json` — Added `@octokit/app: ^16.1.2` + `@octokit/rest: ^22.0.1` to dependencies.
- `code/package-lock.json` — Resolved 668 packages in the new dep tree.

## Decisions Made

- **AES-256-GCM wire format = 3-part base64 (`iv:tag:ct`).** Chosen over CBC+HMAC because GCM is AEAD in one primitive; 12-byte (96-bit) IV per NIST SP 800-38D.
- **`recordAudit` never throws (D-NEW-7).** Caller try/catch wrappers (e.g., pre-revision Plan 10-03 T2 step 8) are redundant under the new contract and SHOULD be removed at 10-03 implementation time.
- **`exchangeCodeForToken` treats `refresh_token` as required.** Defensive per D-NEW-3 (robust to either state of GitHub App "Expire user tokens" toggle); throws a descriptive misconfigured-App error if GitHub returns none.
- **`verifyOrgMembership` uses `/user/memberships/orgs/{org}`** (not `/orgs/{org}/members/{login}`) — works for the authenticated user without needing to know the login upfront. Org defaults to `process.env.GITHUB_ORG_SLUG ?? 'example-org'`.
- **`findOrClaimV1Account` does NOT mutate the v1 candidate on claim.** Returns `{ was_claim: true }` without touching the doc; Plan 10-03 callback renders confirmation UI and only then attaches github fields + clears password_hash + sets password_retired_at. This matches the D-NEW-1 explicit-consent contract.
- **`withFreshToken` uses dynamic `await import('./audit')`** instead of a static import. audit.ts does not import from github-app.ts today, so a static import would work; the dynamic form is defensive against future refactors that introduce a cycle (e.g., audit.ts wanting to look up an Account's github_login).

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Acceptance criterion `node -e "require('@octokit/app'); require('@octokit/rest')"` cannot pass — packages are ESM-only**

- **Found during:** Task 1 (verifying the install).
- **Issue:** Both `@octokit/app` and `@octokit/rest` ship as pure-ESM (no `main` field in their `package.json` `exports`). Running `node -e "require(...)"` returns `ERR_PACKAGE_PATH_NOT_EXPORTED`. The plan's acceptance criterion uses `require()` syntax.
- **Fix:** Verified the install via ESM dynamic-import instead: `node --input-type=module -e "import('@octokit/app').then(m => console.log(Object.keys(m)))"` prints `[ 'App', 'createNodeMiddleware' ]` and `[ 'Octokit' ]` for the two packages. The codebase uses static ESM imports throughout (`tsconfig` is `module: esnext`), so the runtime import path is exercised normally during `tsc` + `vitest`. The spirit of the acceptance gate — packages install and import cleanly — is satisfied.
- **Files modified:** None (just verification method changed).
- **Verification:** ESM dynamic-import returns both expected `Object.keys` arrays; `npx vitest run src/lib/github-app.test.ts` (which imports `@octokit/app` and `@octokit/rest` statically via github-app.ts) exits 0.
- **Committed in:** `e952d29` (Task 1).

---

**Total deviations:** 1 auto-fixed (1 blocking — verification method substitution).
**Impact on plan:** No code change; only the acceptance-check method differed. The package contract delivered to downstream plans is identical.

## Issues Encountered

### Cross-plan TypeScript dependency on Plan 10-01 (expected per Wave-1 parallelism)

`audit.ts` imports `@/models/AuditLog` (created by Plan 10-01 T3) and `github-app.ts` will reference Plan 10-01's extended `Account` fields (`github_oauth_token_enc`, `github_oauth_refresh_token_enc`). In this isolated worktree, `npx tsc --noEmit -p .` reports a single error:

```
src/lib/audit.ts(3,22): error TS2307: Cannot find module '@/models/AuditLog' or its corresponding type declarations.
```

This is **expected and documented in the plan itself** (verification section item 6: "Cross-plan: Plans 10-03..10-06 import from these three lib files + the SYSTEM_ACTOR_ID constant from AuditLog.ts. They will fail to compile until this plan + 10-01 lands"). Plan 10-01 runs as the Wave-1 sibling (`depends_on: []`, no inter-Wave-1 ordering) and the orchestrator merges both worktrees before phase-level verification. No deviation was applied — creating an `AuditLog.ts` stub here would conflict with Plan 10-01 T3's full schema implementation at merge time.

`github-app.ts` itself compiles cleanly against the current Account.ts (the `github_oauth_token_enc` / `github_oauth_refresh_token_enc` field reads are typed via a defensive `as unknown as { ... }` cast pattern that lets it work both before and after Plan 10-01 lands the strict typings — once the typings land, the casts become redundant and can be dropped by a follow-up cleanup).

### CRLF line-ending warnings

Git emitted `LF will be replaced by CRLF the next time Git touches it` warnings on every staged TypeScript file because the host filesystem is Windows + `core.autocrlf=true`. This is purely informational — files are stored LF in the index and converted on checkout. No action required.

## User Setup Required

None — this plan creates pure library modules with no runtime side effects. The library code references the following env vars (read at call-time so missing-env fails inside the request, not at startup):

- `GITHUB_OAUTH_ENC_KEY` — required for `encryption.ts` to encrypt/decrypt OAuth tokens (Phase 14 SEC-01 stages this in Secrets Manager as `teamsync/github-oauth-enc-key`).
- `GITHUB_APP_ID`, `GITHUB_APP_PRIVATE_KEY`, `GITHUB_APP_INSTALLATION_ID` — required by `github-app.ts` installation-token flow (HANDOFF.json identifiers: <github-app-id> / <installation-id>).
- `GITHUB_OAUTH_CLIENT_ID`, `GITHUB_OAUTH_CLIENT_SECRET` — required by `github-app.ts` OAuth flow.
- `GITHUB_ORG_SLUG` — optional; defaults to `'example-org'`.

All of these are documented in Phase 10 CONTEXT.md (`<canonical_refs>` block) and 10-RESEARCH.md (`Cross-phase prerequisites` section). They land via Phase 14 SEC-01 in production.

## Next Phase Readiness

Plan 10-02's three modules are the foundation Plan 10-03..10-06 build on:

- **Plan 10-03 (OAuth callback route)** — Will call `exchangeCodeForToken`, `getAuthenticatedUser`, `verifyOrgMembership`, `getPrimaryVerifiedEmail`, `findOrClaimV1Account`, `encryptToken`, `recordAudit`. Per D-NEW-7 it should NOT wrap `recordAudit` in try/catch.
- **Plan 10-04 (logout / unlink)** — Will call `recordAudit` for `oauth_unlink`; will use `encryptToken`/`decryptToken` to clear the stored token.
- **Plan 10-05 (migration wizard)** — Will call `checkRepoAccess`, `checkAppInstalledOnRepo`, `getRepoFileContent` (for the 3-way merge preview per D-NEW-6), `putRepoFileContents` (for the signed-commit scaffold writes), and `recordAudit('repo_link')`.
- **Plan 10-06 (UAT)** — Will exercise the OAuth flow + claim flow + org-gate + refresh path via the lib helpers built here.
- **Phase 11 (read path)** — Will call `withFreshToken<T>(account, op)` for every per-request GitHub API call so users transparently survive 8-hour token expiry.
- **Phase 12 (write path)** — Will call `putRepoFileContents` + `recordAudit('git_commit'/'git_push')`.

**Blockers / concerns:** Only the cross-plan TypeScript dependency described above. Once Plan 10-01 lands, `npx tsc --noEmit -p .` will exit 0 for the combined Wave-1 output.

## Threat Flags

None new. The threat surface introduced by this plan — encrypted token storage + audit log + Octokit calls — is fully scoped by D-02 / D-19 / D-09 / D-NEW-2 / D-NEW-3 / D-NEW-4 / D-NEW-7 in the Phase 10 CONTEXT.md threat model.

## Self-Check: PASSED

Verified by running each check below.

**Created files exist:**

```text
FOUND: code/src/lib/encryption.ts
FOUND: code/src/lib/encryption.test.ts
FOUND: code/src/lib/audit.ts
FOUND: code/src/lib/audit.test.ts
FOUND: code/src/lib/github-app.ts
FOUND: code/src/lib/github-app.test.ts
```

**Commits exist (per `git log --oneline --all | grep`):**

```text
FOUND: e952d29 — Task 1 chore: deps
FOUND: 56f5732 — Task 2 feat: encryption.ts
FOUND: fc7a678 — Task 3 test: encryption.test.ts
FOUND: 7a74690 — Task 4 feat: audit.ts
FOUND: 562fce9 — Task 5 test: audit.test.ts
FOUND: a90b67f — Task 6 feat: github-app.ts
FOUND: f002f92 — Task 7 test: github-app.test.ts
```

**Verification gates:**

- `cd code && npm install` — completed during Task 1 (`npm install --save @octokit/app @octokit/rest` resolved 668 packages in 27s; no peer-dep conflicts).
- `cd code && npx vitest run src/lib/encryption.test.ts src/lib/audit.test.ts src/lib/github-app.test.ts` — exits 0 (50 todos across 3 test files).
- `cd code && npx tsc --noEmit -p .` — reports ONE error, exclusively the expected cross-plan dependency: `src/lib/audit.ts(3,22): error TS2307: Cannot find module '@/models/AuditLog'`. Resolves when Plan 10-01 lands (Wave-1 sibling).
- Manual grep verifications:
  - `grep -E "verifyOrgMembership|getPrimaryVerifiedEmail|findOrClaimV1Account|withFreshToken|getRepoFileContent" code/src/lib/github-app.ts` — 12 occurrences (all 5 D-NEW helpers present).
  - `grep -E "dual_write_failed" code/src/lib/audit.ts` — 3 occurrences (D-NEW-7 non-throwing policy implemented).
  - `grep "checkOrgMembership" code/src/lib/github-app.ts` — 2 occurrences, both JSDoc-only mentions explaining the replacement (no `export ... checkOrgMembership` declaration; replaced by `verifyOrgMembership` per D-NEW-2).
- All 14 expected exports present in github-app.ts (verified via `grep -n "^export (async )?function"`):
  `setOctokitFactory`, `exchangeCodeForToken`, `refreshUserToken`, `getAuthenticatedUser`, `verifyOrgMembership`, `getPrimaryVerifiedEmail`, `findOrClaimV1Account`, `withFreshToken`, `checkRepoAccess`, `getInstallationOctokit`, `checkAppInstalledOnRepo`, `getBranchProtection`, `putRepoFileContents`, `getRepoFileContent`.

---

_Phase: 10-github-auth-storage-hybrid-foundation_
_Plan: 10-02_
_Completed: 2026-05-21_
