---
phase: 19-pc06-wikilinks-backlinks
plan: 01
subsystem: wikilinks
tags: [wikilink, tokenizer, resolver, mongoose, audit-log, schema, server-safe]
dependency_graph:
  requires: []
  provides:
    - "parseWikilinks tokenizer + WikilinkToken type (code/src/lib/wikilink/parse.ts)"
    - "buildBasenameIndex + resolveWikilink + WikilinkResolution (code/src/lib/wikilink/resolve.ts)"
    - "WikilinkIndex mongoose model (per-{repo,ref} forward/reverse/entry_sha graph)"
    - "Project.obsidian_commit_mode field (default 'gitignored')"
    - "3 additive AuditLog actions: wikilink_index_built, wikilink_index_oversized, obsidian_gitignore_written"
  affects:
    - "19-02 index builder (consumes parseWikilinks + buildBasenameIndex + WikilinkIndex + audit actions)"
    - "19-04 remark transformer (consumes parseWikilinks + resolveWikilink)"
tech-stack:
  added: []
  patterns:
    - "Shared pure tokenizer (one parser, two consumers — render + scan)"
    - "Single-doc-per-compound-key mongoose model (mirrors RepoCache)"
    - "Additive enum widening (AuditLog) + additive schema field with mongoose default (Project)"
key-files:
  created:
    - code/src/lib/wikilink/parse.ts
    - code/src/lib/wikilink/parse.test.ts
    - code/src/lib/wikilink/resolve.ts
    - code/src/lib/wikilink/resolve.test.ts
    - code/src/models/WikilinkIndex.ts
  modified:
    - code/src/models/Project.ts
    - code/src/models/AuditLog.ts
decisions:
  - "Resolver heading-strip + .md-strip + lowercase → single map lookup; exact-path key disambiguates ambiguous basenames (per PLAN behavior Tests 6/7, extending RESEARCH Operation 2 skeleton)"
  - "WikilinkIndex has NO TTL index — sha-validated self-refresh (source_sha compare in 19-02), diverging from RepoCache's time-based TTL"
  - "Tokenizer is intentionally code-fence-agnostic — fence safety is the 19-04 remark consumer's job (applies tokenizer only to text AST nodes)"
metrics:
  duration: ~12m
  completed: 2026-05-26
  tasks: 3
  files: 7
---

# Phase 19 Plan 01: PC-06 Wikilinks Foundation Summary

Pure, server-safe `[[...]]` tokenizer + filename-match resolver, plus the `WikilinkIndex` mongoose model and additive `Project.obsidian_commit_mode` / AuditLog schema extensions — the shared primitives every downstream Phase 19 plan (index builder 19-02, remark render 19-04, routes/UI) builds on.

## What Was Built

- **`code/src/lib/wikilink/parse.ts`** — `parseWikilinks(text): WikilinkToken[]`, a single global-regex tokenizer over raw markdown. Captures optional `!` embed marker, target, optional `#heading`, optional `|alias`, with trimmed values and `start`/`end` source offsets. Pure function, zero IO, no `react-markdown`/`remark`/`unist` import (server-safe — keeps the esbuild server bundle ESM-free, LM1 / RESEARCH Pitfall 7).
- **`code/src/lib/wikilink/resolve.ts`** — `buildBasenameIndex(mdPaths)` builds a lookup `Map` carrying both a basename key (may be ambiguous) and an exact-path key (always single) per path; `resolveWikilink(target, idx)` strips `#heading` + `.md`, lowercases, and returns the `WikilinkResolution` discriminated union (`resolved` / `unresolved` / `ambiguous`). Obsidian semantics: case-insensitive, extension-optional, basename match with exact-path disambiguation. `.obsidian/` filtering is the caller's contract (documented).
- **`code/src/models/WikilinkIndex.ts`** — mongoose model, one doc per `{repo_owner, repo_name, ref}`. Mixed-payload `forward` / `reverse` / `entry_sha` maps + `source_sha` + `built_at` + `oversized`. Unique compound index on `{repo_owner, repo_name, ref}`. No TTL (sha-validated self-refresh). Model guard mirrors RepoCache.
- **`code/src/models/Project.ts`** — additive `obsidian_commit_mode: 'gitignored' | 'committed'` on `ProjectDocument` + schema (enum, default `'gitignored'`), placed after `inbox_permission_mode`. Existing docs read back as `'gitignored'` with no backfill.
- **`code/src/models/AuditLog.ts`** — 3 actions appended to both the `AuditLogAction` union and `AUDIT_LOG_ACTIONS` array (after the Phase 18 block): `wikilink_index_built`, `wikilink_index_oversized`, `obsidian_gitignore_written`. Existing actions untouched.

## Test Results

- `parse.test.ts` — **9/9 pass** (bare, alias, heading, alias+heading, embed, multi-per-line, none, path-style, whitespace-trim).
- `resolve.test.ts` — **7/7 pass** (resolved-unique, case-insensitive, extension-optional, unresolved, ambiguous, exact-path-wins, heading-strip).
- Combined run: **16/16 pass**.
- `node node_modules/typescript/bin/tsc --noEmit` → **exit 0**.
- Both libs followed TDD (RED commit → GREEN commit). Task 3 (models, no behavior) committed once after typecheck.

## Verification Against Success Criteria

- [x] `parse.ts`/`resolve.ts` + tests created; 16/16 green
- [x] `WikilinkIndex` model with unique compound index on `{repo_owner, repo_name, ref}`
- [x] `Project.obsidian_commit_mode` default `'gitignored'`
- [x] AuditLog +3 actions, additive (union + array each, existing untouched — git diff shows only the line-terminator move, no action removed)
- [x] Parser server-safe; resolver returns resolved/unresolved/ambiguous (filename-match, case-insensitive, ext-optional)
- [x] LM1 holds (`grep "'type':" package.json` empty; no `"type"` key); LM4 holds (zero new packages — hand-rolled)
- [x] No `react-markdown`/`remark`/`unist` imports in either lib (only doc-comment prose mentions them)
- [x] No STATE.md / ROADMAP.md / REQUIREMENTS.md edits

## Action Count Note

The plan's frontmatter framed AuditLog as "41 → 44". The on-disk array already carried more (Phase 18-01 had landed +8 onto the base this worktree resets to), so the actual count is **56 → 59** actions. The contract that matters — exactly 3 NEW actions appended, additive-only, existing actions unchanged — is satisfied. The numeric framing in the plan was stale, not the implementation.

## Deviations from Plan

- **[Rule 3 — Blocking] No `npm run typecheck` / `npm run test:run` scripts exist.** The plan's `<verify>` blocks reference `npm run typecheck` and `npm run test:run`, but `code/package.json` defines neither a `typecheck` script (it has `lint`/`test`/`test:run`... actually only `test` + `test:run` for vitest, no `typecheck`). Per the parallel-execution guidance, ran the toolchain directly: `node node_modules/typescript/bin/tsc --noEmit` (exit 0) and `node node_modules/vitest/vitest.mjs run <files>` (16/16). No source change; verification-command substitution only.
- **Resolver behavior extends the RESEARCH skeleton.** RESEARCH Operation 2's `resolveWikilink` did not strip `#heading` and did not special-case exact-path. The PLAN's behavior Tests 6 (exact-path wins) and 7 (heading-strip) are the authoritative spec, so the implementation splits target on the first `#` before lookup and relies on `buildBasenameIndex` populating both key kinds. Not a deviation from the PLAN — a faithful implementation of its tests over the looser research draft.

No bugs, no missing critical functionality, no architectural changes.

## Zero-Package / Server-Safe Confirmation

- `code/package.json` unmodified (no `git diff` against it).
- No `"type": "module"` introduced (LM1).
- Tokenizer + resolver hand-rolled — no markdown/remark/unist dependency added (LM4).

## Self-Check: PASSED

All 5 created source files + this SUMMARY exist on disk; all 4 task commits (271be8e, 620e46d, f50bf7c, fe6d902) present in git log.
