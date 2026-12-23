---
phase: 19-pc06-wikilinks-backlinks
plan: 03
subsystem: wikilinks
tags: [wikilink, backlinks, resolve, rebuild, api-route, lib-gate, withFreshToken, best-effort-hook, incremental-refresh]
dependency_graph:
  requires:
    - "ensureIndexFresh + getBacklinks (19-02 code/src/lib/wikilink/index-cache.ts)"
    - "buildBasenameIndex + resolveWikilink (19-01 code/src/lib/wikilink/resolve.ts)"
    - "getOrFetchTree/getOrFetchBlob (Phase 11 code/src/lib/github/cache.ts)"
    - "withFreshToken + checkRepoAccess (code/src/lib/github-app.ts)"
    - "validateProjectAndRepo pattern (Phase 17 inbox/_shared.ts)"
    - "wikilink_index_built + wikilink_index_oversized audit actions (19-01 AuditLog enum)"
  provides:
    - "GET /api/projects/[id]/wikilinks/backlinks?path= → {backlinks:[{source_path}], source_sha}"
    - "GET /api/projects/[id]/wikilinks/resolve?target= → WikilinkResolution {kind, path?|paths?}"
    - "POST /api/projects/[id]/wikilinks/rebuild → {rebuilt, source_sha, file_count}"
    - "wikilinks/_shared.ts: validateProjectAndRepo + makeWikilinkClosures + validatePathParam + mapWikilinkError"
  affects:
    - "19-04+ Backlinks panel UI (WIKI-06) consumes the backlinks route"
    - "/repo/structure + /repo/refresh now self-refresh the index (best-effort)"
tech-stack:
  added: []
  patterns:
    - "Folder-private _shared.ts route helper (clone of Phase 17 inbox/_shared.ts)"
    - "withFreshToken-wrapped getOrFetch closures injected into the wikilink lib (LM8 / LM-LIBGATE)"
    - "Best-effort never-breaks-the-read-path hook (try/catch; Pitfall 6 / T-19-06)"
    - "Reuse the already-fetched tree as fetchTree to avoid a redundant getOrFetchTree round-trip"
    - "Force-full-rebuild via prior-doc deletion (ensureIndexFresh has no force param)"
key-files:
  created:
    - code/src/app/api/projects/[id]/wikilinks/_shared.ts
    - code/src/app/api/projects/[id]/wikilinks/backlinks/route.ts
    - code/src/app/api/projects/[id]/wikilinks/backlinks/route.test.ts
    - code/src/app/api/projects/[id]/wikilinks/resolve/route.ts
    - code/src/app/api/projects/[id]/wikilinks/rebuild/route.ts
  modified:
    - code/src/app/api/projects/[id]/repo/structure/route.ts
    - code/src/app/api/projects/[id]/repo/refresh/route.ts
decisions:
  - "Rebuild forces a clean FULL build by deleting the prior WikilinkIndex doc first (ensureIndexFresh has no force param; no prior doc → full build per 19-02 contract) rather than threading a new force flag through the cache lib"
  - "backlinks/rebuild reuse the just-fetched tree as the ensureIndexFresh fetchTree closure (Promise.resolve) so the returned source_sha matches the validated tree and no redundant getOrFetchTree fires"
  - "resolve is a LIVE tree lookup (not the stored reverse index) so a freshly-added file resolves immediately; .obsidian/ paths filtered before buildBasenameIndex (WIKI-08)"
  - "_shared keeps default_branch on the returned repo (wikilink lib keys on {owner,name,ref=default_branch}), unlike the inbox _shared which dropped it"
metrics:
  duration: ~20m
  completed: 2026-05-26
  tasks: 2
  files: 7
---

# Phase 19 Plan 03: PC-06 Wikilinks API Routes + Read-Path Hook Summary

The wikilink HTTP surface (WIKI-02/04) plus the incremental-refresh hook into the existing Phase 11 read path (WIKI-05). Three new routes (backlinks / resolve / rebuild) ride a shared `validateProjectAndRepo` guard and `withFreshToken`-wrapped `getOrFetch` closures (never bare Octokit), and the existing `/repo/structure` + `/repo/refresh` routes gained a failure-isolated `ensureIndexFresh` call so the index self-heals on page-view + manual refresh without any risk to the read path.

## What Was Built

- **`wikilinks/_shared.ts`** — folder-private helpers:
  - `validateProjectAndRepo(ctx, user)` — port of the Phase 17 inbox `_shared.ts` guard (connectDB → project exists → v2-mode `github_repos.length===1` else 412 → token present else 401 → repo-access via the short-TTL access-cache + `checkRepoAccess` inside `withFreshToken`, else 403; `session_expired` 401 on OAuth-refresh failure). Returns `{ok, project, repo}` where `repo` carries `{owner, name, default_branch}`. (T-19-09 EoP mitigation.)
  - `makeWikilinkClosures(user, repo)` — returns `{fetchTree, fetchFile}`: `fetchTree` wraps `getOrFetchTree` in `withFreshToken` and maps entries to `{path, sha, type}`; `fetchFile(path)` wraps `getOrFetchBlob` and returns `blob.content`. These are the ONLY GitHub-fetch path the wikilink libs touch (LM8 / LM-LIBGATE).
  - `validatePathParam(path)` — rejects `..` + leading `/` (clone of repo/file/route.ts; T-19-08).
  - `mapWikilinkError(err)` — RateLimitError→429, ForbiddenError→403, NotFoundError→404, session_expired→401, else 500 (mirror of inbox `mapInboxError`).
- **`backlinks/route.ts`** — `GET ?path=`: guard → missing/invalid path 400 → fetch tree once → `ensureIndexFresh` (best-effort; reuses the fetched tree as its `fetchTree`) → emit `wikilink_index_oversized` if `fresh.oversized` → `getBacklinks` → `{backlinks:[{source_path}], source_sha}`. GitHub-touching logic wrapped in try/catch → `mapWikilinkError`.
- **`resolve/route.ts`** — `GET ?target=`: guard → missing/invalid target 400 → fetch tree → `buildBasenameIndex(.md, non-.obsidian paths)` → `resolveWikilink(target, idx)` → return the `WikilinkResolution` (`{kind, path?|paths?}`).
- **`rebuild/route.ts`** — `POST`: guard → fetch tree → count `.md` (non-`.obsidian`) entries → `WikilinkIndex.deleteOne(...)` (force full build) → `ensureIndexFresh` → emit `wikilink_index_built` (+ `wikilink_index_oversized` on guard trip) → `{rebuilt:true, source_sha, file_count}`.
- **`backlinks/route.test.ts`** — 4 cases (mongodb-memory-server + mocked `index-cache`/`cache`/`github-app`/`access-cache`/`audit`, same harness style as inbox/route.test.ts): missing path → 400; `..` path → 400; valid path + seeded reverse map → shaped backlinks array + `source_sha` + asserts `ensureIndexFresh` ran with the fetched tree sha; oversized index → `recordAudit('wikilink_index_oversized')` spy fired.
- **`repo/structure/route.ts`** (modified) — added `import { ensureIndexFresh }` (line 42) and a best-effort `try { await ensureIndexFresh({...}) } catch { console.error('[19] ... (non-fatal)') }` block inserted immediately AFTER the `emitDeviationAudits` block and BEFORE the final `return NextResponse.json({sections, ...})`. `fetchTree` resolves the already-fetched `tree`; `fetchFile` mirrors the existing `detectFrontmatterDeviations` closure (withFreshToken + getOrFetchBlob). Response object untouched.
- **`repo/refresh/route.ts`** (modified) — added `getOrFetchBlob` to the `@/lib/github/cache` import + `import { ensureIndexFresh }`, and the same best-effort hook inserted AFTER `const updated = ...` and BEFORE `return NextResponse.json({updated, ...})`. Returned `{updated, new_sha, ...}` shape untouched.

## Hook Insertion Points

- **structure/route.ts:** import at line 42; best-effort `ensureIndexFresh` block between `emitDeviationAudits` (ends ~line 362) and the final `return` (~line 397 post-edit). `grep -c ensureIndexFresh` == 2; `grep -c non-fatal` == 1.
- **refresh/route.ts:** `getOrFetchBlob` added to the cache import + `ensureIndexFresh` import; hook block between `const updated = ...` and `return NextResponse.json({updated})`. `grep -c ensureIndexFresh` == 2; `grep -c non-fatal` == 2 (comment + console.error string).

## Test Results

- `backlinks/route.test.ts` — **4/4 pass** (missing_path 400; invalid_path `..` 400; happy path returns `[{source_path}]` + `source_sha` and asserts `ensureIndexFresh.currentSha === 'tree-sha-1'`; oversized → `recordAudit('wikilink_index_oversized')` once).
- `node node_modules/typescript/bin/tsc --noEmit` → **exit 0** (whole project) after both tasks.
- Existing read-path tests (`structure/route.test.ts`, `refresh/route.test.ts`) — both files are `it.todo` placeholders (23 todo, **0 executable assertions**); they neither exercised nor asserted the response shape before this plan, so there is no live regression surface. The hook is additive-only and the response object literals are byte-unchanged (verified by reading the diff + tsc). See Deviations.

## Verification Against Success Criteria

- [x] `wikilinks/{backlinks,resolve,rebuild}/route.ts` + `_shared.ts` + backlinks test shipped
- [x] best-effort `ensureIndexFresh` hook added to `/repo/structure` + `/repo/refresh` (try/catch, console.error non-fatal, response shape unchanged)
- [x] LM1/LM4 clean — no `code/package.json` change (`git diff --name-only package.json` empty); zero new packages
- [x] LM-LIBGATE — `grep "new Octokit|octokit.request"` over `wikilinks/` returns nothing
- [x] LM8 — `withFreshToken` present 10× in `_shared.ts`; both route hooks wrap `getOrFetchBlob` in `withFreshToken`
- [x] tsc exit 0; backlinks route test 4/4 green
- [x] `wikilink_index_oversized` emitted on `oversized:true`; `wikilink_index_built` emitted by rebuild
- [x] No STATE.md / ROADMAP.md / REQUIREMENTS.md edits

## Lib-Gate / withFreshToken / Read-Path Confirmation

- **No bare Octokit:** `grep -rE "new Octokit|octokit.request" code/src/app/api/projects/[id]/wikilinks/` → zero matches. All GitHub reads flow through `getOrFetchTree`/`getOrFetchBlob` via the `_shared` closures.
- **withFreshToken coverage:** `makeWikilinkClosures` wraps BOTH `getOrFetchTree` and `getOrFetchBlob` in `withFreshToken`; the two read-path hooks (structure/refresh) wrap their `fetchFile` `getOrFetchBlob` in `withFreshToken` and reuse the already-`withFreshToken`-fetched `tree` for `fetchTree`.
- **Unchanged read-path response shapes:** the `return NextResponse.json({...})` object literals in both structure and refresh are untouched — the hook is inserted strictly between the prior logic and the return, inside its own try/catch, with no field added or removed.

## Deviations from Plan

### Auto-fixed / Verification-substitution Issues

**1. [Rule 3 - Blocking] No usable `npm run typecheck`/`test:run` in the worktree.**
- **Found during:** Task 1 setup.
- **Issue:** The worktree had no `code/node_modules`, and `package.json` defines `test`/`test:run` (vitest) but no `typecheck` script.
- **Fix:** Per parallel-execution guidance, junctioned `code/node_modules` to the main checkout (filesystem-only, no npm install — node_modules is gitignored) and ran the toolchain directly: `node node_modules/typescript/bin/tsc --noEmit` (exit 0) + `node node_modules/vitest/vitest.mjs run <files>`. Verification-command substitution only; no source impact. (Same approach as 19-02.)

**2. [Observation - not a code change] Existing structure/refresh route tests are `it.todo` stubs.**
- **Found during:** Task 2 verification.
- **Issue:** The plan's verify step asks to run the existing read-path tests to confirm no regression; both files are `it.todo` placeholders (23 todo, 0 executable assertions) so they assert nothing about the response shape.
- **Resolution:** Confirmed shape-invariance by reading the edit diff (additive-only block between prior logic and the unchanged `return`) + a clean whole-project tsc. No code change made; documented here for the verifier. The hook's failure-isolation (try/catch + best-effort `ensureIndexFresh` which itself never throws) means even a runtime index error cannot alter the response.

No bugs found, no missing critical functionality, no architectural changes, no new packages.

## Self-Check: PASSED

All 5 created source files + 2 modified files present on disk; both task commits present in git log:
- ecac98c feat(19-03): wikilink API surface — backlinks/resolve/rebuild + _shared
- b208868 feat(19-03): best-effort ensureIndexFresh hook into structure + refresh
