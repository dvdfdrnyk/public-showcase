---
phase: 17-pc03-inbox-foundation
plan: 03
subsystem: api-routes
tags: [next-route-handlers, zod-validation, withAuth, lib-gate, push-invalidate, sub-issues, context-files]

# Dependency graph
requires:
  - phase: 17-pc03-inbox-foundation (Plan 17-02)
    provides: lib/inbox/issues (createIssue/getIssue/listIssues/updateIssue/linkSubIssue/unlinkSubIssue/listSubIssues + InboxNotFoundError/DepthExceededError) + lib/inbox/search invalidateSearchCache
  - phase: 17-pc03-inbox-foundation (Plan 17-01)
    provides: lib/inbox/frontmatter serializeFrontmatter/updateFrontmatter + 6 Phase 17 AuditLog actions + RecordAuditInput Phase 17 fields
  - phase: 12-write-path
    provides: validateProjectAndRepo + mapWriteError patterns (write/route.ts) + access-cache repo-access guard
  - phase: 10-github-auth-storage-hybrid-foundation
    provides: withAuth + withFreshToken + recordAudit + AccountDocument
provides:
  - "GET/POST /api/projects/[id]/inbox — project-scoped Issue list + create"
  - "GET/PATCH /api/projects/[id]/inbox/[issueNumber] — read + update/close/reopen"
  - "GET/POST/DELETE /api/projects/[id]/inbox/[issueNumber]/sub-issues — link/unlink/list (422 depth_exceeded)"
  - "POST/DELETE /api/projects/[id]/inbox/[issueNumber]/context-files — attach/detach context paths"
  - "_shared.ts — validateProjectAndRepo + mapInboxError + zod body schemas (single-sourced)"
affects: [17-05 project-detail Inbox tab UI consumes these routes]

# Tech tracking
tech-stack:
  added: []  # LM1/LM4: zero new external packages
  patterns:
    - "Routes are thin orchestrators over lib/inbox/* — zero bare `new Octokit(` in the route tree (LM8)"
    - "Folder-private _shared.ts single-sources validateProjectAndRepo + mapInboxError + zod schemas across all 4 route files"
    - "Lib-gate wraps withFreshToken internally; routes call createIssue/updateIssue/etc with { owner, name, account } — no octokit factory passed from the route (adapts to actual 17-02 interface)"
    - "Push-invalidate gated on state change: POST create + PATCH close + PATCH reopen invalidate; body-only PATCH does not (D-PP-02)"
    - "One audit row per state-changing request — inbox_item_* emitted lib-level; context_file_* emitted route-level (distinct logical events, intentional)"
    - "vi.hoisted() carries shared mock fns into hoisted vi.mock factories (canonical vitest pattern, inherited from 17-02)"

key-files:
  created:
    - code/src/app/api/projects/[id]/inbox/route.ts
    - code/src/app/api/projects/[id]/inbox/route.test.ts
    - code/src/app/api/projects/[id]/inbox/_shared.ts
    - code/src/app/api/projects/[id]/inbox/[issueNumber]/route.ts
    - code/src/app/api/projects/[id]/inbox/[issueNumber]/route.test.ts
    - code/src/app/api/projects/[id]/inbox/[issueNumber]/sub-issues/route.ts
    - code/src/app/api/projects/[id]/inbox/[issueNumber]/context-files/route.ts
  modified: []

key-decisions:
  - "Lib-gate functions wrap withFreshToken internally and take no `octokit` factory param — so routes call them directly with { owner, name, account } rather than the plan's literal `octokit: <factory>` text. Followed the actual 17-02 interface (deviation Rule 3 — adapt to real signature)."
  - "Built _shared.ts directly rather than inlining-then-extracting (the plan allowed either): route.ts imports validateProjectAndRepo/mapInboxError/CreateIssueBodySchema from ./_shared from the first commit. Cleaner end-state, identical surface."
  - "context-files reconstructs the source content via serializeFrontmatter(issue.frontmatter, issue.body) before updateFrontmatter, because getIssue returns parsed (split) frontmatter+body, but updateFrontmatter needs a single source string. Dedupe-on-add via Set; filter-on-remove."
  - "DepthExceededError mapped to 422 inside the shared mapInboxError (one place), so the sub-issues POST handler just delegates to mapInboxError in its catch."
  - "RateLimitError field is `resets_at` (snake_case) not `resetsAt` — corrected during typecheck."

requirements-completed: [INBOX-01, INBOX-03, INBOX-04, INBOX-05, INBOX-08]

# Metrics
duration: ~15min
completed: 2026-05-26
---

# Phase 17 Plan 03: Inbox API Routes Summary

**Four Next.js route-handler files (7 HTTP methods) plus one folder-private `_shared.ts` land the project-scoped inbox HTTP layer: list/create/read/update/close/reopen + sub-issue link/unlink/list + context-file attach/detach — every handler wraps `withAuth`, guards project-v2-mode + repo-access via the ported `validateProjectAndRepo`, validates bodies with `.strict()` zod schemas, delegates all GitHub access to the Plan 17-02 lib-gate (zero bare `new Octokit(` — LM8), and push-invalidates the cross-project search cache only on Issue state changes (D-PP-02).**

## Performance

- **Duration:** ~15 min (2 tasks, 2 commits)
- **Tasks:** 2 (both `tdd="true"`)
- **Files created:** 7 (4 route files + 1 shared module + 2 test files)
- **Files modified:** 0

## Accomplishments

- **route.ts (GET/POST)** — list + create. GET clamps `per_page` to 1..100 (default 30, T-17-13 DoS mitigation), defaults `state=open`. POST validates `CreateIssueBodySchema` (title 1-256, body ≤65536, optional frontmatter/labels/assignees, `.strict()`), calls `createIssue` (lib-gate emits `inbox_item_created`), then `invalidateSearchCache(user._id)` and returns 201 `{ issue_number, html_url }`.
- **_shared.ts** — single-sources `validateProjectAndRepo` (verbatim port of write/route.ts lines 86-133, adapted), `mapInboxError` (mirror of `mapWriteError` with Inbox/GitHub error classes), `readJsonBody`, and the `CreateIssueBodySchema` / `UpdateIssueBodySchema` / `InboxFrontmatterSchema` / `EstimateValueSchema` zod schemas. All four route files import from here.
- **[issueNumber]/route.ts (GET/PATCH)** — GET reads one Issue (+ parsed frontmatter). PATCH validates `UpdateIssueBodySchema` (`.refine` requires ≥1 field), forwards `actual_time` as `actualTime` so the lib-gate merges it into frontmatter without dropping keys, and gates `invalidateSearchCache` on `state !== undefined` (body-only edits do not invalidate — D-PP-02 verified by Test 5).
- **sub-issues/route.ts (GET/POST/DELETE)** — link/unlink/list. POST validates `LinkSubIssueBodySchema` (`child_issue_id` = numeric GitHub id, LM10); `DepthExceededError` → 422 `{ error: 'depth_exceeded' }` via `mapInboxError`. DELETE reads `child_issue_id` query param → 204.
- **context-files/route.ts (POST/DELETE)** — attach/detach. zod regex `^[a-zA-Z0-9_\-./]+$` + explicit `..`-segment rejection (T-17-11). Reads Issue → reconstructs source via `serializeFrontmatter` → `updateFrontmatter` (Set-dedupe on add / filter on remove) → `updateIssue({ body })` (lib emits `inbox_item_updated`) → route emits `context_file_attached`/`context_file_detached`. The double-emit is intentional and plan-sanctioned (two distinct logical events, not a duplicate of the same action).

## Task Commits

1. **Task 1** — `613d0bd` (feat) projects/[id]/inbox list + create routes + _shared.ts + 7 tests
2. **Task 2** — `cefb336` (feat) issue read/update + sub-issues + context-files routes + 6 tests

TDD note: this codebase's route tests import `./route`, so each route file and its test were authored together within the same task (RED expectations written first in the test, GREEN implementation immediately after). No separate test/feat commit split — consistent with the Phase 12 write-route test pattern this plan ports from.

## Files Created

- `code/src/app/api/projects/[id]/inbox/route.ts` — GET (list) + POST (create)
- `code/src/app/api/projects/[id]/inbox/route.test.ts` — 7 tests
- `code/src/app/api/projects/[id]/inbox/_shared.ts` — validateProjectAndRepo + mapInboxError + zod schemas
- `code/src/app/api/projects/[id]/inbox/[issueNumber]/route.ts` — GET (read) + PATCH (update/close/reopen)
- `code/src/app/api/projects/[id]/inbox/[issueNumber]/route.test.ts` — 6 tests
- `code/src/app/api/projects/[id]/inbox/[issueNumber]/sub-issues/route.ts` — GET/POST/DELETE
- `code/src/app/api/projects/[id]/inbox/[issueNumber]/context-files/route.ts` — POST/DELETE

## Deviations from Plan

**1. [Rule 3 - Blocking] Lib-gate takes no `octokit` factory param.**
- **Found during:** Task 1 (reading `lib/inbox/issues.ts`).
- **Issue:** The plan's `<action>` text instructs calling lib-gate functions with `octokit: <factory(token)>` inside `withFreshToken(user, ...)`. The actual Plan 17-02 lib-gate signatures wrap `withFreshToken` + `makeGitHubClient` INTERNALLY and accept only `{ owner, name, account, ... }` — there is no `octokit` parameter and no route-level `withFreshToken` wrap.
- **Fix:** Routes call `listIssues/createIssue/getIssue/updateIssue/linkSubIssue/etc({ owner, name, account: user, ... })` directly. `session_expired` still surfaces correctly because the lib's internal `withFreshToken` throws `GitHub OAuth refresh failed`, which `mapInboxError` maps to 401 (verified by Test 7 + Test 6).
- **Files:** all 4 route files.
- **Commits:** 613d0bd, cefb336.

**2. [Rule 3 - Blocking] `RateLimitError.resets_at` not `resetsAt`.**
- **Found during:** Task 1 typecheck.
- **Issue:** `_shared.mapInboxError` referenced `err.resetsAt`; the Phase 11 client class field is `resets_at`.
- **Fix:** Use `err.resets_at`. Caught by `tsc --noEmit` before commit.
- **Commit:** 613d0bd.

No architectural (Rule 4) changes. No auth gates encountered (unit tests mock the OAuth path).

## Verification Results

| Check | Result |
|-------|--------|
| `npx vitest run "src/app/api/projects/[id]/inbox"` | **13/13 tests pass** (2 files: route 7 + [issueNumber] 6) |
| `npx tsc --noEmit` exit code | **0** |
| `npx eslint "src/app/api/projects/[id]/inbox"` | **0 errors** |
| **LM8** `grep -rnE 'new Octokit\(' src/app/api/projects/[id]/inbox/` | **0 matches** |
| `route.ts` exports GET + POST | 2 |
| `[issueNumber]/route.ts` exports GET + PATCH | 2 |
| `sub-issues/route.ts` exports GET + POST + DELETE | 3 |
| `context-files/route.ts` exports POST + DELETE | 2 |
| `updateFrontmatter` references in context-files route | 4 (1 import + 1 doc + 2 call sites; ≥2 required) |
| `DepthExceededError` → 422 `depth_exceeded` in `_shared.ts` | present |
| **LM1/LM4** `git diff <base> HEAD -- code/package.json` | 0 lines changed |
| STATE.md / ROADMAP.md / REQUIREMENTS.md touched | none (PASS) |

### LM8 grep audit output
```
$ grep -rnE 'new Octokit\(' code/src/app/api/projects/[id]/inbox/
(no output — 0 matches)
```

### Success-criteria cross-check (from plan)
- Routes created (route.ts GET/POST, [issueNumber]/route.ts GET/PATCH, context-files POST/DELETE, sub-issues POST/DELETE) — **yes** (+ GET on sub-issues/context-files-adjacent listing).
- POST sub-issues depth-3 → 422 `{ error: 'depth_exceeded' }` — **yes** (mapInboxError, verified mapping present).
- PATCH close with actual_time merges into frontmatter without dropping keys — **yes** (forwarded as `actualTime`; lib-gate 17-02 reconstructs via serializeFrontmatter; Test 3 asserts the forwarded arg).
- non-v2 project → 412 `{ error: 'not_v2_mode' }` — **yes** (Test 2).
- invalidateSearchCache on POST create + PATCH close + PATCH reopen — **yes** (Tests 4 route + 3/4 [issueNumber]); body-only PATCH does NOT (Test 5).
- LM8 grep empty — **yes**.
- All route tests pass; tsc exits 0 — **yes** (13/13, exit 0).
- 17-03-SUMMARY.md committed; no STATE/ROADMAP/REQUIREMENTS edits — **this commit**.

## Threat Surface

No new threat surface beyond the plan's `<threat_model>`. Mitigations applied:
- **T-17-09** (POST/PATCH body tampering): `.strict()` zod schemas on every body; unknown fields rejected; title 1-256, body ≤65536, labels/assignees ≤20.
- **T-17-10** (cross-project Issue access): `validateProjectAndRepo` resolves the repo from `Project.github_repos[0]` for the URL-supplied project id + access-cache check.
- **T-17-11** (context-files path traversal): zod regex `^[a-zA-Z0-9_\-./]+$` + explicit `..`-segment rejection in `hasTraversal`.
- **T-17-12** (sub-issue depth bypass): server-side guard in lib-gate (17-02); route maps `DepthExceededError` → 422.
- **T-17-13** (Issue list flooding): `per_page` clamped to ≤100.
- **T-17-SC** (package installs): zero new packages.

## Known Stubs

None. All four route files are fully wired to the Plan 17-02 lib-gate. No placeholder/empty-value returns. UI consumption lands in Plan 17-05 (project-detail Inbox tab) — this plan ships only the API layer, by design (LM5/LM6: no tabs, no v1 `/inbox` touched).

## Self-Check: PASSED

All 7 created files exist on disk. Both task commits (613d0bd, cefb336) exist in git history. No deletions in either commit. Zero `code/package.json` changes since base e685a91. No edits to STATE.md / ROADMAP.md / REQUIREMENTS.md. All acceptance criteria verified literally via vitest (13/13), tsc (exit 0), eslint (0 errors), and grep guards.

---
*Phase: 17-pc03-inbox-foundation*
*Plan: 03*
*Completed: 2026-05-26*
