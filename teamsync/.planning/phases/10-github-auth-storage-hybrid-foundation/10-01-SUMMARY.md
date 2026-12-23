---
phase: 10-github-auth-storage-hybrid-foundation
plan: 01
subsystem: database
tags: [mongoose, mongodb, schema, indexes, ttl, github-oauth, audit-log]

# Dependency graph
requires: []
provides:
  - Account schema with 6 new v2 OAuth-only fields (github_id, github_login, github_oauth_token_enc, github_oauth_refresh_token_enc, github_avatar_url, password_retired_at)
  - Sparse-unique index on Account.github_id (D-NEW-5 immutable identity)
  - Sparse non-unique index on Account.github_login
  - Project schema with github_repos array, repo_profile enum ('coding'|'outreach'|null)
  - Project.pre('save') validator rejecting github_repos.length > 1
  - Compound index on Project.github_repos.{owner,name}
  - AuditLog model (NEW collection) with 10-action enum, two query indexes, 365-day TTL
  - SYSTEM_ACTOR_ID = '000000000000000000000000' sentinel constant exported from AuditLog.ts
  - it.todo test scaffolds for the 3 models (20 todos)
affects: [10-02-encryption-lib, 10-03-oauth-callback, 10-04-logout, 10-05-migration-wizard, 10-06-uat, 11-github-read-path, 14-email-deliverability]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Sparse-unique index on a forward-compatible-nullable field (Account.github_id) for v1 doc backward-compat without backfill migration"
    - "Mongoose 9 PreSaveMiddlewareFunction signature: throw to reject save (no next callback)"
    - "Sentinel ObjectId constant exported alongside model for cross-plan visibility (D-NEW-8)"
    - "Schema-default-null but interface-non-null for fields whose runtime invariant is enforced at the route layer, not the schema"

key-files:
  created:
    - "code/src/models/AuditLog.ts"
    - "code/src/models/Account.test.ts"
    - "code/src/models/Project.test.ts"
    - "code/src/models/AuditLog.test.ts"
  modified:
    - "code/src/models/Account.ts"
    - "code/src/models/Project.ts"
    - "code/src/types/project.ts"

key-decisions:
  - "Adopted Mongoose 9 throw-to-reject signature for pre('save') hook (mongoose-typed callback-with-next overload is incompatible with the 'save' overload — confirmed by reading node_modules/mongoose/types/middlewares.d.ts:59 PreSaveMiddlewareFunction definition)"
  - "Did NOT update code/src/models/index.ts to export AuditLog / SYSTEM_ACTOR_ID — plan's files_modified list omits it, codebase pattern uses direct '@/models/X' imports widely (28 callsites)"
  - "Interface types v2 OAuth fields as non-nullable but schema defaults to null — runtime invariant enforced by Plan 10-03 callback (per plan instruction; JSDoc on AccountDocument documents the gap)"

patterns-established:
  - "Phase 10 sentinel ObjectId pattern: export a typed string constant from the model file with a JSDoc block referencing the decisions that consume it"
  - "Defensive belt-and-suspenders validators: pre('save') for direct Model.save() callers + route-level validation for Model.updateOne() callers (acknowledged in the inline comment so future maintainers don't add a redundant query-middleware hook)"

requirements-completed: [STOR-01, STOR-02, STOR-04, GHAUTH-06]

# Metrics
duration: 8m
completed: 2026-05-21
---

# Phase 10 Plan 01: Schema extensions for v2 OAuth-only + repo-link Summary

**Account and Project schema extensions for OAuth-only v2.0 (D-NEW-5 fields + sparse-unique github_id) plus new AuditLog collection with 365-day TTL and SYSTEM_ACTOR_ID sentinel export.**

## Performance

- **Duration:** ~8 min
- **Started:** 2026-05-21T16:22:44Z
- **Completed:** 2026-05-21T16:30:50Z
- **Tasks:** 4
- **Files modified:** 3
- **Files created:** 4

## Accomplishments

- **Account schema extended** with the full D-NEW-5 field set (`github_id`, `github_login`, `github_oauth_token_enc`, `github_oauth_refresh_token_enc`, `github_avatar_url`, `password_retired_at`) and two new indexes (sparse-unique on `github_id`, sparse non-unique on `github_login`). The pre-revision sparse-unique-email + `email-or-github-id` pre-validate hook was deliberately NOT added — under OAuth-only every Account is populated with both fields and the constraint is enforced at the callback route in Plan 10-03.
- **Project schema extended** with the `github_repos` array (length-1 enforced v2.0; v2.1 lifts without schema migration per D-05), `repo_profile` enum (`'coding' | 'outreach' | null`; D-NEW-9), a `pre('save')` validator rejecting `length > 1`, and a compound index on `github_repos.{owner,name}` for Plan 10-05's branch-protect-audit lookups.
- **AuditLog model created** mirroring `RequestLog.ts`: 10-action enum (8 from D-09 + 2 new failure-mode actions from D-NEW-2/D-NEW-4), two compound query indexes, 365-day TTL diverging from RequestLog's 90-day retention, idempotent model registration. **`SYSTEM_ACTOR_ID` sentinel** (`'000000000000000000000000'`) exported with a JSDoc block referencing D-NEW-2 / D-NEW-4 / D-NEW-8 and the v2.1+ reserved-Account deferral.
- **`ProjectListItem`** in `code/src/types/project.ts` extended with optional `github_repos?` and `repo_profile?` (optional because list endpoints may project them out for v1-mode docs).
- **20 `it.todo` scaffolds** added across three new test files (`Account.test.ts` 7, `Project.test.ts` 6, `AuditLog.test.ts` 7) mirroring the `lib/auth.test.ts` MongoMemoryServer pattern. Plans 10-02 / 10-03 / 10-05 will replace these with real assertions as they build the consuming logic.

## Task Commits

Each task was committed atomically on `worktree-agent-a830b8b7066bea794`:

1. **Task 10-01-T1: Extend Account model with full D-NEW-5 OAuth field set + unique github_id index** — `2939427` (feat)
2. **Task 10-01-T2: Extend Project model with github_repos array, length=1 validator, repo_profile enum, and compound index** — `2cff10c` (feat)
3. **Task 10-01-T3: Create AuditLog model with action enum, indexes, 365-day TTL, and SYSTEM_ACTOR_ID export** — `1a082f6` (feat)
4. **Task 10-01-T4: Add it.todo test scaffolds for the three modified/created models** — `729d874` (test)

_Note: Plan-metadata commit (this SUMMARY.md) will be a separate `docs(10-01): ...` commit before agent return._

## Files Created/Modified

**Created:**
- `code/src/models/AuditLog.ts` — Mongoose model + 10-action `AuditLogAction` type + `SYSTEM_ACTOR_ID` named export. Three indexes (two compound + one TTL at 31_536_000s).
- `code/src/models/Account.test.ts` — 7 it.todo cases covering D-NEW-5 unique/sparse semantics, dual-token persistence, password_retired_at default, github_avatar_url nullability.
- `code/src/models/Project.test.ts` — 6 it.todo cases covering default v1 mode, coding/outreach v2 mode, length>1 rejection, enum rejection, mixed-mode query coexistence.
- `code/src/models/AuditLog.test.ts` — 7 it.todo cases covering idempotent registration, enum rejection, full 10-action acceptance, SYSTEM_ACTOR_ID acceptance for D-NEW-2/D-NEW-4 paths, compound index, sentinel literal export.

**Modified:**
- `code/src/models/Account.ts` — Added 6 fields to `AccountDocument` + schema body; added two indexes (`{ github_id }` sparse-unique, `{ github_login }` sparse non-unique). JSDoc above the interface documents the schema-default-null vs interface-non-null transitional design and route-level enforcement contract.
- `code/src/models/Project.ts` — Added `github_repos` array + `repo_profile` enum to interface and schema; added compound `{ 'github_repos.owner', 'github_repos.name' }` index; added pre('save') length>1 validator.
- `code/src/types/project.ts` — Extended `ProjectListItem` with optional `github_repos?` and `repo_profile?`.

## Decisions Made

1. **Pre('save') hook signature for Mongoose 9.3.0** — The pre-revision plan example used the `function(next) { ... next(err) }` callback signature. Mongoose 9's `PreSaveMiddlewareFunction` is typed as `(this, opts: SaveOptions) => void | Promise<void>` (see `node_modules/mongoose/types/middlewares.d.ts:59`). Adapted to throw-to-reject without next; runtime semantics are identical (throwing rejects the save and surfaces the error to the caller). The acceptance criterion "block whose body contains the literal `length must be 0 or 1`" still passes — the throw includes that string.

2. **No update to `code/src/models/index.ts`** — The plan's `files_modified` list does not include `index.ts`. The codebase's 28 model-import callsites already use direct `'@/models/X'` imports (e.g., `code/src/lib/auth.ts:4`). Plan 10-02/10-03 can either import directly (consistent with established pattern) or extend index.ts in their own scope.

3. **Interface non-nullable + schema default-null** — Followed the plan instruction verbatim. The runtime contract (every new Account has populated github_* fields) is enforced by the Plan 10-03 callback, not the schema. JSDoc above `AccountDocument` documents this gap so downstream callers reading v1 docs are warned. Type-narrowing is the consumer's responsibility at the callsite.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Mongoose 9 pre('save') type signature**
- **Found during:** Task 2 (Project model edits)
- **Issue:** Initial implementation followed the plan's verbatim example `pre('save', function(next) { ... next(new Error(...)) })`. `npx tsc --noEmit` failed with `TS2349: This expression is not callable. Type 'SaveOptions' has no call signatures.` because Mongoose 9's `PreSaveMiddlewareFunction` takes `(this, opts: SaveOptions)` — no `next` callback. Initial attempt to type the callback with `CallbackWithoutResultAndOptionalError` shifted the overload resolution to the query-only `'createCollection' | RegExp` branch (TS2769).
- **Fix:** Switched to the Mongoose 9 throw-to-reject signature: `function(this: ProjectDocument) { if (...) throw new Error('github_repos length must be 0 or 1 in v2.0'); }`. Runtime semantics are identical; the acceptance-criterion literal `length must be 0 or 1` is still present in the file.
- **Files modified:** `code/src/models/Project.ts`
- **Verification:** `npx tsc --noEmit` exits 0; `npx vitest run src/models/` 8 pass / 20 todo / 0 fail.
- **Committed in:** `2cff10c` (Task 10-01-T2 commit)

**2. [Rule 3 - Blocking] node_modules missing in worktree**
- **Found during:** Task 1 verification
- **Issue:** Worktree's `code/node_modules/` did not exist (worktree was a fresh checkout); parent repo's `code/node_modules/` was partial (only `.bin`, `.cache`, `.vite` at top level — packages themselves missing despite `.package-lock.json` listing them). `npx tsc --noEmit` couldn't run.
- **Fix:** Ran `npm ci --no-audit --no-fund --prefer-offline` in the worktree (25s install, 636 packages from existing `package-lock.json`).
- **Files modified:** Created `node_modules/` (gitignored, not committed).
- **Verification:** `npx tsc --noEmit` exits 0 with `node_modules/typescript/` resolvable; `npx vitest run` discovers all four test files.
- **Committed in:** N/A — install side-effect, no source change.

---

**Total deviations:** 2 auto-fixed (both Rule 3 blocking)
**Impact on plan:** Both deviations were tooling/typing adjustments; neither changed schema semantics, field names, indexes, or acceptance criteria. No scope creep.

## Issues Encountered

None — all four tasks executed in order, type-checked clean, and committed atomically.

## Threat Flags

None — Plan 10-01 is pure schema work introducing no new trust boundaries. Encryption of token fields is handled in Plan 10-02; route-level auth enforcement is Plan 10-03; new attack surface (the OAuth callback) lands in 10-03.

## User Setup Required

None — pure-schema plan. No environment variables, secrets, or external dashboard changes introduced by Plan 10-01. (`GITHUB_OAUTH_ENC_KEY` is consumed by Plan 10-02 encryption helper; staging is a Phase 14 SEC-01 prereq documented in Phase 10 CONTEXT § Deferred Ideas → Cross-phase items.)

## Next Phase Readiness

**Ready for Wave 2 of Phase 10:**
- Plan 10-02 (encryption lib + helpers) can now compile against `Account.github_oauth_token_enc` and `Account.github_oauth_refresh_token_enc`.
- Plan 10-03 (OAuth callback route) can now import `SYSTEM_ACTOR_ID` from `code/src/models/AuditLog.ts` for the D-NEW-2 not-in-org and D-NEW-4 no-verified-email audit rows.
- Plan 10-05 (per-project migration wizard) can now write `Project.github_repos[]` + `Project.repo_profile` and rely on the length-1 belt-and-suspenders validator.
- Plan 10-06 (UAT) can construct fixtures with the full field set.

**Cross-phase ready:**
- Phase 11 Plan 11-03 T1 + Plan 11-05 T3 can now drop the `(project as any).repo_profile ?? 'coding'` cast — `ProjectDocument.repo_profile` is typed `'coding' | 'outreach' | null`.

**Blockers:** None — Wave 2 (Plans 10-02 + 10-04 + 10-05) can proceed in parallel.

## Self-Check: PASSED

**Files created (verified via `git diff --name-status 1cbd332..HEAD`):**
- FOUND: `code/src/models/AuditLog.ts`
- FOUND: `code/src/models/Account.test.ts`
- FOUND: `code/src/models/Project.test.ts`
- FOUND: `code/src/models/AuditLog.test.ts`

**Files modified:**
- FOUND: `code/src/models/Account.ts`
- FOUND: `code/src/models/Project.ts`
- FOUND: `code/src/types/project.ts`

**Commits (verified via `git log --oneline`):**
- FOUND: `2939427` — feat(10-01): T1 — extend Account schema
- FOUND: `2cff10c` — feat(10-01): T2 — extend Project schema
- FOUND: `1a082f6` — feat(10-01): T3 — create AuditLog model
- FOUND: `729d874` — test(10-01): T4 — test scaffolds

**Verification commands (per plan `<verification>` block):**
- PASS: `npx tsc --noEmit` → exit 0
- PASS: `npx vitest run src/models/` → 8 passed / 20 todo / 0 failed
- PASS: `grep -E "github_id|github_login|github_oauth_refresh_token_enc|repo_profile" code/src/models/Account.ts code/src/models/Project.ts` → all four fields present
- PASS: `grep -E "expireAfterSeconds: 31536000|SYSTEM_ACTOR_ID" code/src/models/AuditLog.ts` → both literals present

---
*Phase: 10-github-auth-storage-hybrid-foundation*
*Completed: 2026-05-21*
