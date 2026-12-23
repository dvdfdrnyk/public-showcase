---
phase: 19-pc06-wikilinks-backlinks
plan: 02
subsystem: wikilinks
tags: [wikilink, backlinks, index-builder, incremental, read-through-cache, oversized-guard, dependency-injection, server-safe]
dependency_graph:
  requires:
    - "parseWikilinks tokenizer (19-01 code/src/lib/wikilink/parse.ts)"
    - "buildBasenameIndex + resolveWikilink (19-01 code/src/lib/wikilink/resolve.ts)"
    - "WikilinkIndex mongoose model (19-01 code/src/models/WikilinkIndex.ts)"
    - "connectDB (code/src/lib/db.ts)"
  provides:
    - "buildIndex({fetchTree,fetchFile,prevIndex?,oversizedThresholdBytes?}) → {forward,reverse,entry_sha,source_sha,oversized} (code/src/lib/wikilink/index-builder.ts)"
    - "ensureIndexFresh({owner,name,ref,currentSha,fetchTree,fetchFile}) → {source_sha,oversized}|null — best-effort read-through (code/src/lib/wikilink/index-cache.ts)"
    - "getBacklinks({owner,name,ref,path}) → string[] reverse-map read"
  affects:
    - "19-03 route layer (injects withFreshToken(getOrFetchTree/getOrFetchBlob) into ensureIndexFresh; emits wikilink_index_oversized when oversized:true)"
tech-stack:
  added: []
  patterns:
    - "Dependency-injected builder (fetchTree/fetchFile closures — no Octokit/Mongo in the builder; LM8/LM-LIBGATE)"
    - "sha-validated read-through freshness (source_sha compare; no TTL)"
    - "Best-effort never-throws read-path hook (try/catch; Pitfall 6)"
    - "Incremental per-entry sha diff (re-scan only changed entries; carry-forward; deleted-drop)"
key-files:
  created:
    - code/src/lib/wikilink/index-builder.ts
    - code/src/lib/wikilink/index-builder.test.ts
    - code/src/lib/wikilink/index-cache.ts
    - code/src/lib/wikilink/index-cache.test.ts
  modified: []
decisions:
  - "Deleted-target re-keying: when an incremental build carries forward an edge that TARGETS a now-deleted .md path, the target is re-keyed to its bare basename (treated as unresolved) so the missing concrete path never surfaces as a backlink target — keeps reverse consistent with the live tree (extends PLAN Test 7)"
  - "Oversized guard truncates greedily in forward-insertion order, estimating each kept edge's serialized bytes ×2 (to account for the mirrored reverse map), and rebuilds reverse from the kept subset so both maps stay consistent; never throws"
  - "Unresolved + ambiguous edge keying per PLAN: unresolved → raw normalized basename (future-file backlinks + unresolved-note panel); ambiguous → ALL candidate paths"
metrics:
  duration: ~15m
  completed: 2026-05-26
  tasks: 2
  files: 4
---

# Phase 19 Plan 02: PC-06 Wikilinks Backlink Index + Read-Through Cache Summary

The reverse-link index engine (WIKI-04) and incremental-refresh read-through cache (WIKI-05) built on the 19-01 primitives. `buildIndex` scans a repo tree's `.md` blobs into forward + reverse link maps with per-entry sha tracking for incremental diffs and a ~12MB oversized guard; `ensureIndexFresh` is the sha-validated, best-effort freshness hook the 19-03 read path calls without risk of breaking `/structure`.

## What Was Built

- **`code/src/lib/wikilink/index-builder.ts`** — `buildIndex(args)`. Calls the injected `fetchTree()` for `{sha, entries}`, filters to scannable `.md` blobs (skips `tree` entries, non-`.md`, and any path under a `.obsidian/` segment — WIKI-08), builds the basename index over the live `.md` paths, then per entry: if `prevIndex` exists and the entry's sha is unchanged it carries the prior forward edges forward; otherwise it `fetchFile(path)`s, tokenizes via `parseWikilinks`, skips embeds (`isEmbed` — Pitfall 4), and resolves each token via `resolveWikilink` — resolved → the concrete path, ambiguous → all candidate paths, unresolved → the raw normalized basename. Deleted entries fall out automatically (only live entries are iterated); a carried-forward edge that targets a now-deleted `.md` path is re-keyed to its bare basename so the missing path never becomes a backlink target. Reverse is the dedup-inverted forward. The oversized guard estimates `JSON.stringify(forward)+stringify(reverse)` length and, when over threshold (default `12*1024*1024`), greedily keeps forward edges until the running estimate crosses the threshold, rebuilds reverse from the kept subset, and sets `oversized:true` — never throwing. **DI-only**: imports limited to `./parse` + `./resolve`; no Octokit / Mongoose / remark / react-markdown.
- **`code/src/lib/wikilink/index-cache.ts`** — `ensureIndexFresh` (`connectDB` → `findOne` by `{repo_owner, repo_name, ref}`; if `doc.source_sha === currentSha` return `{source_sha, oversized}` with NO build; else `buildIndex({fetchTree, fetchFile, prevIndex: doc ?? undefined})` + `findOneAndUpdate(..., {upsert:true})`; the entire build+upsert is wrapped in try/catch and on failure returns the stale doc summary or `null` — NEVER throws, Pitfall 6 / T-19-06). `getBacklinks` (`connectDB` → `findOne` → `doc?.reverse?.[path] ?? []`, read-only). Imports `buildIndex` + `WikilinkIndex` + `connectDB` only — no Octokit (the injected closures carry the fetch capability; the route wraps them in `withFreshToken`, LM8).

## Test Results

- `index-builder.test.ts` — **9/9 pass** (full build; concrete-path resolve; unresolved-by-raw-name; `.obsidian/` skip; embed skip; incremental sha-diff with `fetchFile` call-count == 1; deleted-entry drop; oversized guard truncate+flag; ambiguous-target both paths).
- `index-cache.test.ts` — **6/6 pass** (sha-match no-op asserts `buildIndex` NOT called; sha-mismatch rebuild asserts `buildIndex` called with `prevIndex.source_sha==='X'` + doc upserted to new maps/sha; first build asserts `prevIndex` undefined + doc created; best-effort asserts no throw + doc uncorrupted on build error; `getBacklinks` reverse read; oversized stores + returns `oversized:true`).
- Combined run: **15/15 pass**.
- `node node_modules/typescript/bin/tsc --noEmit` → **exit 0**.
- Both libs followed TDD (RED commit → GREEN commit per task).

## Verification Against Success Criteria

- [x] `index-builder.ts` (incremental diff via `source_sha`/`entry_sha` + oversized guard) + `index-cache.ts` (read-through) + tests
- [x] Builds forward + reverse link maps from a tree-wide `.md` scan (WIKI-04)
- [x] Incremental update re-scans only sha-changed entries; full rebuild on first build / no prevIndex (WIKI-05) — Test 6 asserts a single `fetchFile` call
- [x] `.obsidian/` excluded + embeds excluded; oversized guard truncates + flags without throwing
- [x] `ensureIndexFresh` is sha-validated + best-effort (never throws — Test 4)
- [x] Builder DI-only: no `@octokit` / `getOrFetchTree` / `getOrFetchBlob` / `react-markdown` / `remark` / `mongoose` IMPORTS (only doc-comment prose mentions those names — same prose-vs-import stance as 19-01); cache has no `@octokit` import
- [x] LM1/LM4 clean — `git diff` against base shows no `code/package.json` change; zero new packages
- [x] tsc exit 0; 15/15 tests pass
- [x] No STATE.md / ROADMAP.md / REQUIREMENTS.md edits

## DI-Only / Best-Effort Confirmation

- **Builder DI-only:** `grep "@octokit|getOrFetchTree|getOrFetchBlob|react-markdown|remark|mongoose"` over `index-builder.ts` returns only 5 doc-comment lines (explaining what it must NOT import) — zero `import` statements for those. `parseWikilinks` + `resolveWikilink` each referenced (the only two imports, from `./parse` / `./resolve`).
- **Cache:** `grep "@octokit"` → no matches; `findOne`/`findOneAndUpdate`/`try` collectively present (9 occurrences); the build+upsert sits inside try/catch with a nested stale-read fallback so even a failed stale read returns `null` rather than throwing.

## Chosen Oversized Threshold

`12 * 1024 * 1024` bytes (≈12MB serialized `forward`+`reverse`), per CONTEXT OPEN-4, parameterized as `oversizedThresholdBytes` so the route can tune it and tests inject a low value (1000 bytes in Test 8). Keeps the single `WikilinkIndex` doc comfortably under MongoDB's 16MB per-doc ceiling.

## Deviations from Plan

- **[Rule 3 — Blocking] No `npm run typecheck` / `npm run test:run` scripts usable directly in the worktree.** `code/package.json` defines `test`/`test:run` (vitest) but no `typecheck` script, and the worktree had no `node_modules`. Per the parallel-execution guidance, junctioned `code/node_modules` to the main checkout (filesystem-only, no npm install — node_modules is gitignored) and ran the toolchain directly: `node node_modules/typescript/bin/tsc --noEmit` (exit 0) and `node node_modules/vitest/vitest.mjs run <files>` (15/15). Verification-command substitution only; no source impact.
- **[Rule 1 — Bug, builder] Deleted-target edge re-keying.** PLAN Test 7 only asserts deleted SOURCE entries drop from `forward`/`reverse`/`entry_sha`. A carried-forward edge from an unchanged source can still TARGET a now-deleted `.md` path (the prior resolved path), which would otherwise keep the deleted file as a live `reverse` key. The builder re-keys any forward-edge target that ends in `.md` but is no longer in the live tree back to its bare basename (unresolved), so the deleted path never surfaces as a backlink target. This is the correct semantics behind Test 7's `reverse['b.md'] === undefined` assertion.
- **[Rule 1 — Bug, test harness] Explicit `connectDB()` in `index-cache.test.ts` `beforeAll`.** With `bufferCommands=false` (db.ts), the test helpers `seedDoc`/`afterEach deleteMany` run model ops OUTSIDE `ensureIndexFresh` and failed with "before initial connection is complete" on tests that seed before the first cache call. Added an explicit `connectDB()` after setting `MONGODB_URI` in `beforeAll` (standard mongodb-memory-server harness pattern). Test-only fix; no source change.

No missing critical functionality, no architectural changes, no new packages.

## Self-Check: PASSED

All 4 created source files exist on disk; all 4 task commits present in git log:
- e48cc93 test(19-02): RED index-builder
- 3acf2a3 feat(19-02): GREEN index-builder
- 7646488 test(19-02): RED index-cache
- 2afbafe feat(19-02): GREEN index-cache
