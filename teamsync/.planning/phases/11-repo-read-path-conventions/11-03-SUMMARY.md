---
phase: 11
plan: "11-03"
subsystem: "repo-read-path-conventions"
tags: [api-routes, github, read-path, withauth, audit-log]
wave: 3
depends_on: ["11-01", "11-02"]
requires:
  - "Plan 11-01: RepoCache model + AuditLog enum widening (shipped Wave 1)"
  - "Plan 11-02: GitHub lib layer — client.ts, cache.ts, conventions.ts, profile-schemas.ts, team-sync-yml.ts (shipped Wave 2)"
  - "Phase 10 Project schema with github_repos + repo_profile typed 'coding' | 'outreach' | null"
  - "Phase 10 Account schema with github_oauth_token_enc"
  - "Phase 10 withAuth HOF at code/src/lib/auth.ts"
provides:
  - "GET /api/projects/[id]/repo/structure — section listing + yml parse + deviations + rate-limit"
  - "GET /api/projects/[id]/repo/file — single-file fetch + extension allowlist + 1MB cap"
  - "POST /api/projects/[id]/repo/refresh — background (conditional 304) + force (purge + bypass) refresh"
affects:
  - "Plan 11-04 (Wave 4 components) — consumes /structure response shape (sections, yml_errors, deviations, rate_limit) for banner rendering"
  - "Plan 11-05 (Wave 5 page integration) — server-fetches /structure to drive ProjectRepoView, threads MED-3 source field"
tech-stack:
  added: []
  patterns:
    - "withAuth wrapper on every route handler"
    - "lib-gate pattern: routes never call Octokit/fetch directly — all GitHub access through @/lib/github/cache"
    - "Error-class to HTTP-status translation: ForbiddenError→403, NotFoundError→404"
    - "Path-traversal guard on /file: explicit `..` + leading `/` rejection (defense-in-depth)"
    - "Dependency-injection of fetchFile into detectFrontmatterDeviations — keeps conventions.ts I/O-agnostic"
key-files:
  created:
    - "code/src/app/api/projects/[id]/repo/structure/route.ts"
    - "code/src/app/api/projects/[id]/repo/structure/route.test.ts"
    - "code/src/app/api/projects/[id]/repo/file/route.ts"
    - "code/src/app/api/projects/[id]/repo/file/route.test.ts"
    - "code/src/app/api/projects/[id]/repo/refresh/route.ts"
    - "code/src/app/api/projects/[id]/repo/refresh/route.test.ts"
  modified: []
decisions:
  - "D-NEW-11-A: dropped (project as any).repo_profile cast; reads project.repo_profile directly (typed 'coding' | 'outreach' | null per Phase 10 D-NEW-9); v2 projects with null repo_profile return 500 data_integrity_violation with structured log"
  - "MED-3: kept `source` field in /structure response (Plan 11-05 T2 will thread it through ProjectRepoView)"
  - "MED-5: /structure walks YAML frontmatter for outreach contacts/interactions after tree fetch via detectFrontmatterDeviations; emits frontmatter_missing/frontmatter_invalid AuditLog deviations through emitDeviationAudits (same per-hour-bucket throttle as structural deviations). Coding profile skips frontmatter walk entirely to avoid burning rate limit"
  - "LOW-1: /structure reads tree.truncated directly from TreeCacheResult and forwards both to detectDeviations and to the response body"
  - "Path-traversal guard: explicit `..` + leading `/` check on /file precedes any DB lookup (fail-fast)"
  - "Refresh prior-sha peek: read RepoCache row before getOrFetchTree so updated:true detection works even on cache_hit responses"
metrics:
  duration: "6m 38s (execution wall-clock)"
  completed: "2026-05-21T22:07:08Z"
  tasks_completed: "4/4"
  files_created: 6
  files_modified: 0
  commits: 4
---

# Phase 11 Plan 11-03: Read-path API routes Summary

**Three authed Next.js API routes for the v2 GitHub-backed read path: section listing with `.team-sync.yml` parsing + structural & frontmatter deviation telemetry, single-file fetch with extension allowlist + 1MB cap, and refresh trigger supporting both background conditional (304) and force-purge paths — all thin orchestrators over Plan 11-02's lib-gate cache layer with comprehensive error-class to HTTP-status translation.**

## What Shipped

### 1. `code/src/app/api/projects/[id]/repo/structure/route.ts` (GET)

withAuth-wrapped handler returning the rendered section list plus parse/deviation telemetry. Flow:

1. Validate project exists (404), `github_repos.length === 1` (412 `not_v2_mode`), user has `github_oauth_token_enc` (401).
2. **D-NEW-11-A:** Read `project.repo_profile` directly (no `as any` cast). If null → 500 `data_integrity_violation` with structured `console.error('[11-03] v2 project missing repo_profile', ...)` log line.
3. `cache.getOrFetchTree` for the tree listing. Catches `ForbiddenError` → 403 `no_repo_access` (D-18) and `NotFoundError` → 404 `repo_not_found`.
4. If `.team-sync.yml` is present in the tree, fetch via `cache.getOrFetchBlob` and parse via `team-sync-yml.parseAndValidate`. Emit `team_sync_yml_invalid` audit (error severity) or `team_sync_yml_unknown_key` audit (warn severity).
5. Build sections via `conventions.buildSectionsFromProfile`, then layer `.team-sync.yml` overrides via `applyTeamSyncYmlOverrides`.
6. Run `conventions.detectDeviations` with `truncated` (LOW-1) propagated.
7. **MED-5:** For `profile === 'outreach'` only, call `conventions.detectFrontmatterDeviations` with `getOrFetchBlob` injected as the `fetchFile` dependency. Merge frontmatter deviations into `deviationReport.deviations`. Coding profile skips this step entirely.
8. `emitDeviationAudits` (throttled per-hour-bucket in conventions.ts).
9. Response includes `sections`, `fetched_at`, `source_sha`, `source` (MED-3 kept), `truncated` (LOW-1), `rate_limit`, `yml_errors`, `deviations`.

### 2. `code/src/app/api/projects/[id]/repo/file/route.ts` (GET)

withAuth handler for fetching a single file's body. Fail-fast path validation **before** the Mongoose round trip:

1. `?path=` required (400 `missing_path`).
2. Path-traversal guard: `..` or leading `/` → 400 `invalid_path` (D-04 defense-in-depth).
3. Extension allowlist via `profile-schemas.isAllowedFile` → 415 `unsupported_file_type` (D-04 + RESEARCH Q14).
4. Standard project/mode/token validations (404/412/401).
5. `cache.getOrFetchBlob` — gzip inflation, TTL, 1MB cap (truncated flag) all handled by the lib layer.
6. `NotFoundError` → 404 `file_not_found`, `ForbiddenError` → 403 `no_repo_access`.
7. Response: `content`, `sha`, `size`, `fetched_at`, `truncated`, `source`, `rate_limit`.

### 3. `code/src/app/api/projects/[id]/repo/refresh/route.ts` (POST)

withAuth handler with two refresh modes (D-13 + D-16):

- **Background (`?force=false`):** uses `cache.getOrFetchTree` without bypass; the lib layer uses the stored ETag for an `If-None-Match` conditional fetch (free of rate-limit budget on 304 per READ-05).
- **Manual (`?force=true`):** calls `cache.purgeCache(owner, name, default_branch)` THEN `getOrFetchTree({ force_bypass: true })` so the next call always hits GitHub.

**Updated-flag semantics:** prior-sha is peeked from RepoCache **before** the fetch (read-only, no network) — if we instead called `getOrFetchTree` first, a `cache_hit` response would mask the prior state needed for diff detection. `updated = priorSha !== null && priorSha !== tree.sha` — first-time fetches return `updated: false`.

Response: `updated`, `new_sha`, `fetched_at`, `source`, `rate_limit`. Same error mapping as /structure.

### 4. Three `it.todo` test scaffolds

- **structure/route.test.ts:** 16 todos covering auth, D-NEW-11-A 500 guard + no-cast read, MED-3 + LOW-1 response shape, .team-sync.yml audits, MED-5 outreach frontmatter telemetry (and the coding-profile skip), rate-limit pass-through.
- **file/route.test.ts:** 8 todos covering path validation, traversal guard, 415 allowlist, 412 mode check, happy path, D-04 size cap, 404 + 403 paths.
- **refresh/route.test.ts:** 7 todos covering updated-flag semantics (first-time / same-sha / diff-sha), force vs background paths, rate-limit, 412 mode check.

All three files use the standard MongoMemoryServer setup pattern (same shape as `code/src/app/api/auth/login/route.test.ts`).

## Acceptance Criteria — Verification

### T1 (structure route)

- [x] File `code/src/app/api/projects/[id]/repo/structure/route.ts` exists
- [x] Contains `export const GET = withAuth(async`
- [x] Contains imports/calls for `getOrFetchTree`, `getOrFetchBlob`, `parseAndValidate` (as `parseYml`), `buildSectionsFromProfile`, `applyTeamSyncYmlOverrides`, `detectDeviations`, `detectFrontmatterDeviations`, `emitDeviationAudits`
- [x] Contains literal `github_repos.length !== 1` validation
- [x] Contains literal `'data_integrity_violation'` AND literal `[11-03] v2 project missing repo_profile`
- [x] Contains 412, 403, 404, 401, 500 status codes in response paths
- [x] Contains literal `'not_v2_mode'`, `'no_repo_access'`, `'no_github_token'` error strings
- [x] Does NOT contain `(project as any).repo_profile` (grep returned 0)
- [x] Contains `project.repo_profile` direct field access
- [x] Contains `recordAudit` calls with actions `'team_sync_yml_invalid'` AND `'team_sync_yml_unknown_key'`
- [x] Contains `profile === 'outreach'` branch around `detectFrontmatterDeviations`
- [x] Response body includes both `source` (MED-3) AND `truncated` (LOW-1)
- [x] `npx tsc --noEmit` exits 0

### T2 (file route)

- [x] File exists; contains `export const GET = withAuth(async`
- [x] `isAllowedFile(path)` + `getOrFetchBlob({` + 415 `unsupported_file_type` + 412 `not_v2_mode` + `path.includes('..')` + `truncated:` in response
- [x] `npx tsc --noEmit` exits 0

### T3 (refresh route)

- [x] File exists; contains `export const POST = withAuth(async`
- [x] `force === 'true'` check, `purgeCache(owner, name, default_branch)` call, `getOrFetchTree({` call
- [x] `updated: priorSha !== null && priorSha !== tree.sha` (sha-diff detection)
- [x] `npx tsc --noEmit` exits 0

### T4 (test scaffolds)

- [x] All 3 test files exist
- [x] structure/route.test.ts: 16 it.todo (≥ 15 required)
- [x] file/route.test.ts: 8 it.todo (≥ 8 required)
- [x] refresh/route.test.ts: 7 it.todo (≥ 7 required)
- [x] `cd code && npx vitest run src/app/api/projects/` exits 0 (33 passed, 69 todo, no failures)

## Plan-Level Verification

| Check                                                                            | Result                                                          |
| -------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| `cd code && npx tsc --noEmit` exits 0                                            | PASS (TSC_OK)                                                   |
| `cd code && npx vitest run src/app/api/projects/`                                | PASS (6 test files, 33 passed, 69 todo, 7 skipped, 0 failed)    |
| `ls code/src/app/api/projects/[id]/repo/` shows 3 subdirectories                 | PASS (file/, refresh/, structure/)                              |
| `grep -l "withAuth" code/src/app/api/projects/[id]/repo/*/route.ts` returns 3    | PASS                                                            |
| `grep "(project as any).repo_profile" structure/route.ts` returns 0              | PASS (cast removed per D-NEW-11-A)                              |
| /structure response includes both `source` AND `truncated`                       | PASS (lines 226 + 229)                                          |
| /structure has data_integrity_violation 500 path + structured log                | PASS (lines 75-87)                                              |
| /structure has outreach-only detectFrontmatterDeviations call                    | PASS (line 189 gate around 190-202)                             |

## Deviations from Plan

None — plan executed exactly as written, including all post-plan-check revision items (D-NEW-11-A cast drop + 500 guard, MED-3 `source` retention, MED-5 outreach frontmatter telemetry, LOW-1 truncated propagation).

## Commits

| Task | Commit  | Type | Description                                                                                |
| ---- | ------- | ---- | ------------------------------------------------------------------------------------------ |
| T1   | a04c2c2 | feat | /repo/structure GET route — section list + yml + deviations + frontmatter telemetry        |
| T2   | d193373 | feat | /repo/file GET route — single-file fetch + allowlist + 1MB cap                             |
| T3   | e36b319 | feat | /repo/refresh POST route — background + force refresh paths                                |
| T4   | 3239118 | test | it.todo test scaffolds for the three /repo routes                                          |

## Auth Gates Encountered

None — all execution proceeded without authentication prompts.

## Known Stubs

None — all three routes are fully wired:

- `/structure` calls `getOrFetchTree`, optionally `getOrFetchBlob` for `.team-sync.yml`, `buildSectionsFromProfile`, `applyTeamSyncYmlOverrides`, `detectDeviations`, conditionally `detectFrontmatterDeviations`, `emitDeviationAudits`, and `recordAudit` (with both `team_sync_yml_invalid` and `team_sync_yml_unknown_key`).
- `/file` calls `isAllowedFile` and `getOrFetchBlob`.
- `/refresh` calls `purgeCache` (when `force=true`) and `getOrFetchTree`, with prior-row peek for `updated` flag.

No placeholder content, no hardcoded mock data, no "coming soon" panels.

## Threat Flags

No new security-relevant surface beyond what is already covered in the plan's `<threat_model>`:

- withAuth gates every route (JWT-protected).
- `github_repos.length === 1` enforcement prevents v1/v2 mode mismatches.
- `repo_profile` data-integrity guard catches partial migrations.
- Path-traversal protection on /file (`..` + leading `/` rejection).
- Extension allowlist via `isAllowedFile`.
- OAuth token decryption stays inside cache lib (never plaintext in route handlers).
- Force-refresh DoS risk: per-user rate limit means abusers burn their own budget; `github_rate_limit_reached` audit surfaces abuse (mitigated; per-route rate-limiting deferred to v2.1).
- Information disclosure mitigated by 403 on `ForbiddenError` before any deviation report is built.
- Frontmatter telemetry stays in AuditLog (not response body); per-user account_id, no cross-user disclosure.

## Self-Check: PASSED

- [x] FOUND: `code/src/app/api/projects/[id]/repo/structure/route.ts`
- [x] FOUND: `code/src/app/api/projects/[id]/repo/structure/route.test.ts`
- [x] FOUND: `code/src/app/api/projects/[id]/repo/file/route.ts`
- [x] FOUND: `code/src/app/api/projects/[id]/repo/file/route.test.ts`
- [x] FOUND: `code/src/app/api/projects/[id]/repo/refresh/route.ts`
- [x] FOUND: `code/src/app/api/projects/[id]/repo/refresh/route.test.ts`
- [x] FOUND: commit a04c2c2 (T1)
- [x] FOUND: commit d193373 (T2)
- [x] FOUND: commit e36b319 (T3)
- [x] FOUND: commit 3239118 (T4)
- [x] `npx tsc --noEmit` exits 0
- [x] `npx vitest run src/app/api/projects/` exits 0
