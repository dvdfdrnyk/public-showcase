---
phase: 18-pc04-module-framework
plan: 02
subsystem: api
tags: [modules, install, grants, registry, content-fetch, cache, 304, withFreshToken, audit-log]

# Dependency graph
requires:
  - phase: 18-pc04-module-framework
    plan: 01
    provides: "parseManifest + ModuleManifest type (manifest.ts); SCOPE_REGISTRY + ScopeString (scopes.ts); module-lifecycle AuditLog actions"
  - phase: 11-repo-structure
    provides: "RepoCache model (TTL index + conditional-request slot) + cache.ts read-through 304 pattern; makeGitHubClient + error classes (github/client.ts)"
  - phase: 17-pc03-inbox-foundation
    provides: "lib/inbox/notifications.ts — freshest withFreshToken + 304 short-circuit + model-mock test harness precedent; lib/inbox/cache.ts Mongoose-CRUD upsert pattern"
provides:
  - "ModuleInstall model (account-scoped, unique (account_id, module_id) index) — per-account install + grant store (OD-3)"
  - "lib/modules/install.ts — getInstalls/install/setEnabled/updateGrants (CRUD + grant persistence, account-isolated)"
  - "lib/modules/registry.ts — FIRST_PARTY_MODULES (Guides + Resources) + resolvePasteUrlManifest (paste-URL → parseManifest)"
  - "lib/modules/content.ts — fetchModuleContent (canonical sub-folder fetch + RepoCache TTL + If-Modified-Since 304 + withFreshToken)"
  - "audit.ts RecordAuditInput +module_id/module_scope (additive Phase 18 fields)"
affects: [18-03-api-routes, 18-04-ui-render-host, 18-05-canonical-seed-share]

# Tech tracking
tech-stack:
  added: []  # zero new packages (LM4) — reused yaml v2.9, mongoose, Octokit-via-makeGitHubClient, RepoCache
  patterns:
    - "Account-scoped Mongoose collection mirroring RepoCache (unique compound index = upsert key + cross-account isolation guard)"
    - "Content fetch reuses RepoCache as the content cache via a namespacing pseudo-ref (__module_content__) — no new cache model, no model edits"
    - "Conditional-request 304 short-circuit (If-Modified-Since) refreshes expires_at WITHOUT overwriting payload — 304 is free against rate-limit (T-18-08)"

key-files:
  created:
    - code/src/models/ModuleInstall.ts
    - code/src/lib/modules/install.ts
    - code/src/lib/modules/install.test.ts
    - code/src/lib/modules/registry.ts
    - code/src/lib/modules/content.ts
    - code/src/lib/modules/content.test.ts
  modified:
    - code/src/lib/audit.ts

key-decisions:
  - "OD-3 implemented: ModuleInstall is account-scoped — unique (account_id, module_id); modules workspace-global, enabled per account"
  - "Content cache reuses RepoCache (not a new model and not an InboxCache enum edit) — module-content rows are namespaced under the RepoCache compound key via a pseudo-ref `__module_content__`; the GitHub last-modified conditional token is stored in RepoCache's `etag` field and replayed as If-Modified-Since"
  - "First-party manifests are stored as typed ModuleManifest objects that round-trip through parseManifest (test-enforced) — the curated list cannot drift from the 18-01 schema undetected"

patterns-established:
  - "fetchModuleContent { source: 'fresh' | 'cache_hit' | 'cache_304' } result shape mirrors pollNotifications — callers branch on source without inspecting headers"
  - "resolvePasteUrlManifest routes every untrusted paste-URL manifest through the SAME parseManifest guards as first-party (T-18-06) — no second validation path"

requirements-completed: [MODULE-04, MODULE-06, MODULE-09]

# Metrics
duration: 26min
completed: 2026-05-26
---

# Phase 18 Plan 02: PC-04 Module Install + Registry + Content Fetch Summary

**An account-scoped ModuleInstall model + install/grant CRUD, the two first-party curated modules (Guides + Resources) with paste-URL manifest resolution, and a lazy content fetch+cache path that reuses RepoCache's TTL + If-Modified-Since 304 short-circuit under a withFreshToken wrap — the per-account grant store + trusted-content path that 18-03 routes and 18-04 UI build on.**

## Performance

- **Duration:** ~26 min (includes worktree-misroute recovery, see Deviations)
- **Started:** 2026-05-26T23:52:00Z (2026-05-26, 7:52 PM EDT)
- **Completed:** 2026-05-27T00:18:00Z (2026-05-26, 8:18 PM EDT)
- **Tasks:** 2
- **Files modified:** 7 (1 modified, 6 created)

## Accomplishments
- Shipped `ModuleInstall.ts` — account-scoped Mongoose collection mirroring `RepoCache.ts`, with `account_id` ObjectId-ref-to-Account, `granted_scopes [String]` (default `[]`), `enabled` (default true), `first_party` (default false), and the unique compound index `{ account_id: 1, module_id: 1 }` (OD-3 / T-18-05).
- Shipped `install.ts` — `getInstalls` (account-filtered), `install` (single-trip upsert on the compound key, idempotent), `setEnabled` (toggle without deleting grants), `updateGrants` (replace scope set).
- Shipped `registry.ts` — `FIRST_PARTY_MODULES` (exactly Guides `org.example.guides` + Resources `org.example.resources`, both `content_source.repo = 'example-org/teamsync-modules'`, paths `guides`/`resources`, `permissions: ['read.repos']`, `first_party: true`), plus `resolvePasteUrlManifest` (withFreshToken + makeGitHubClient → Contents API → base64 decode → parseManifest).
- Shipped `content.ts` — `fetchModuleContent` reuses RepoCache as the content cache (TTL read-through; `If-Modified-Since` 304 refreshes `expires_at` only, no payload overwrite; `withFreshToken`-wrapped Contents API — LM8).
- Extended `audit.ts` `RecordAuditInput` additively with `module_id?` + `module_scope?` (no existing field touched, no re-export change).
- **11 unit tests** (install 5 + content/registry 6) all pass; `tsc --noEmit` exits 0; zero new packages; no `"type": "module"`.

## Task Commits

1. **Task 1: ModuleInstall model + install CRUD + audit fields** — `d8478c9` (feat, TDD feature commit)
2. **Task 2: registry (first-party + paste-URL) + content fetch/cache** — `fb10779` (feat, TDD feature commit)
3. **Plan metadata:** committed with this SUMMARY (docs: 18-02 SUMMARY)

_TDD tasks land tests + implementation together in a single feature commit per the 18-01 precedent (the contract + its tests are one unit)._

## Files Created/Modified
- `code/src/models/ModuleInstall.ts` — Created: account-scoped schema + unique (account_id, module_id) index + hot-reload-safe default-export model.
- `code/src/lib/modules/install.ts` — Created: getInstalls/install/setEnabled/updateGrants (account-isolated CRUD + grant persistence).
- `code/src/lib/modules/install.test.ts` — Created: 5 tests (defaults, account-scoping, upsert idempotency, setEnabled, updateGrants).
- `code/src/lib/modules/registry.ts` — Created: FIRST_PARTY_MODULES (Guides + Resources) + resolvePasteUrlManifest + CANONICAL_MODULE_REPO.
- `code/src/lib/modules/content.ts` — Created: fetchModuleContent (RepoCache TTL + 304 + withFreshToken).
- `code/src/lib/modules/content.test.ts` — Created: 6 tests (first-party list, manifest round-trip, paste-URL resolve, fresh fetch, 304 no-overwrite, LM8 wrap).
- `code/src/lib/audit.ts` — Modified: +`module_id?` / +`module_scope?` optional fields (additive Phase 18 block).

## ModuleInstall index definition

```typescript
ModuleInstallSchema.index({ account_id: 1, module_id: 1 }, { unique: true });
```

One install row per (account, module): the upsert key for `install()` AND the cross-account isolation guard (T-18-05). `getInstalls` always filters by `account_id`.

## Decisions Made
- **OD-3 (install scope):** `ModuleInstall` is account-scoped. Modules are workspace-global but enabled per account; the unique compound index guarantees one row per (account, module), so two accounts installing the same module produce two isolated rows.
- **Content cache model (the one design call the plan left open):** the plan said "reuse RepoCache or the InboxCache-style row… if the repo lacks a generic module-content cache model, reuse RepoCache shape." `InboxCache.kind` is a closed enum (`issue_list|issue|notifications|search_result`) — adding `module_content` would require editing a Phase-17 model NOT in this plan's file set. `RepoCache` is the in-repo content cache with a TTL index + a conditional-request slot (`etag`) + base64 content (`content_b64`). I reuse RepoCache directly, namespacing module-content rows with the pseudo-ref `__module_content__` under its `(repo_owner, repo_name, path, ref)` unique key, and storing the GitHub `last-modified` token in the `etag` field (replayed as `If-Modified-Since`). Zero model edits; zero new packages.
- **Result-shape parity:** `fetchModuleContent` returns `{ source: 'fresh' | 'cache_hit' | 'cache_304', items, rate_limit? }`, mirroring `pollNotifications` so 18-03 routes branch on `source` (and surface `source` to the client per the PATTERNS content-route shape).

## Deviations from Plan

### Auto-fixed / process

**1. [Process recovery] First-pass files written to the MAIN checkout, not the worktree**
- **Found during:** Task 1 commit (the HEAD-safety assertion correctly fired `FATAL: protected ref`).
- **Issue:** The startup `<worktree_branch_check>` `cd`'d into the main repo path; subsequent absolute-path Write calls + the first `tsc`/`vitest` runs all landed in the MAIN checkout (`.git` is a directory there, branch `main`). The per-commit HEAD assertion caught it before any commit touched `main`.
- **Fix:** Reverted the main checkout cleanly — `git checkout -- code/src/lib/audit.ts` + `rm` of the three misplaced new files (specific files only; no `git clean`, no blanket reset, per the destructive-git prohibition). Created the worktree `code/node_modules` directory junction to the main checkout's identical-lockfile deps (filesystem-only, gitignored — same approach 18-01 used). Re-created all files inside the worktree and ran every tool/commit from the worktree path thereafter.
- **Files modified:** none in main (reverted); all final work is in the worktree on branch `worktree-agent-a26103396b104b744`.
- **Verification:** `git status --short code/` in the main checkout is clean; the worktree HEAD assertion passes (`git-dir` under `.git/worktrees/...`, branch `worktree-agent-*`).

**2. [Doc-comment vs grep verify] Reworded a content.ts comment to satisfy the bare-Octokit grep**
- **Found during:** Task 2 verify (`grep -cE "new Octokit\(" content.ts` returned 1).
- **Issue:** A doc comment contained the literal phrase `new Octokit(` while explaining that no such bare constructor exists — tripping the grep-asserted T-18-07 guard.
- **Fix:** Reworded to "no directly-constructed Octokit". The code never constructs Octokit directly (it uses `makeGitHubClient` inside `withFreshToken`); only the comment needed adjusting. Grep now returns 0.

**Total:** 0 code-logic deviations. 1 environment recovery (no main-checkout contamination — caught by the safety assertion). 1 cosmetic comment reword to honor a grep guard.

## Threat surface
All four Phase-18-02 threats in the plan register are mitigated as specified:
- **T-18-05** (cross-account install leakage) — account_id-scoped queries + unique (account_id, module_id) index (install Test 2).
- **T-18-06** (paste-URL malicious manifest) — resolvePasteUrlManifest routes through parseManifest (content Test 3 covers malformed-YAML rejection).
- **T-18-07** (Octokit outside fresh-token wrap) — content.ts + registry.ts wrap every GitHub call in withFreshToken (content Test 6); grep-asserted zero bare Octokit.
- **T-18-08** (unbounded content fetch) — RepoCache TTL + If-Modified-Since 304 (304 refreshes expires_at without overwriting payload — content Test 5).

No new security surface introduced beyond the plan's threat register.

## Known Stubs
None. `fetchModuleContent` returns live GitHub Contents listings; `resolvePasteUrlManifest` returns parsed manifests or real errors; install CRUD persists real rows. No hardcoded empty/placeholder data flows to a consumer.

## Issues Encountered
- **No `node_modules` in the worktree** (same as 18-01) — Claude Code linked worktrees do not copy gitignored `node_modules`. Resolved by a `code/node_modules` directory junction to the main checkout's identical-lockfile deps; tools run via `node node_modules/typescript/bin/tsc --noEmit` and `node node_modules/vitest/vitest.mjs run`. No packages installed; no package.json/lockfile change.
- **Worktree misroute** — see Deviation 1. Recovered with no main-checkout contamination.

## No package.json modification
`code/package.json` was not touched. `grep -v '^#' code/package.json | grep -c '"type": "module"'` returns `0` (LM1). Zero new packages (LM4) — reused `yaml` v2.9, `mongoose`, `makeGitHubClient` (Octokit wrapper), and the `RepoCache` model.

## Next Phase Readiness
- **18-03 (routes):** can wire `GET/POST /api/modules` to `getInstalls`/`install`, `PATCH /api/modules/[moduleId]` to `setEnabled`/`updateGrants`, and `GET /api/modules/[moduleId]/content` to `fetchModuleContent` (peek → lib → return `source`). Paste-URL install POSTs resolve via `resolvePasteUrlManifest` then `install`.
- **18-04 (UI):** `FIRST_PARTY_MODULES` drives the curated install list; `granted_scopes` + `SCOPE_REGISTRY` (18-01) drive the consent UX.
- **Audit:** route handlers can now pass `module_id` / `module_scope` to `recordAudit` for the 18-01 module-lifecycle actions.
- No blockers.

## Self-Check: PASSED

All 7 created/modified source files exist in the worktree; both task commits (`d8478c9`, `fb10779`) present in `git log`. 11/11 unit tests pass; `tsc --noEmit` exits 0. LM1 (`"type": "module"` count = 0), LM4 (zero new packages, package.json untouched), LM8 (withFreshToken wrap, zero bare Octokit) all clean. STATE.md / ROADMAP.md / REQUIREMENTS.md were NOT modified (per parallel-execution constraint).

---
*Phase: 18-pc04-module-framework*
*Completed: 2026-05-26*
