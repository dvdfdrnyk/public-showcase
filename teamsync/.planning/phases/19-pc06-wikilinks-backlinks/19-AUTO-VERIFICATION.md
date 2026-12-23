---
phase: 19-pc06-wikilinks-backlinks
verified: 2026-05-26T21:05:00Z
status: human_needed
score: 8/8 must-haves verified
overrides_applied: 0
re_verification:
  previous_status: null
  previous_score: null
human_verification:
  - test: "Live wikilink render in a real repo .md surface"
    expected: "A note containing [[Other Note]] renders as an in-app link (resolved→navigable, unresolved→dashed/muted, ambiguous→disambiguation picker); fenced/inline `[[x]]` stays literal code"
    why_human: "The remarkWikilink transformer + MarkdownRenderer branch are built and unit-tested, but no live caller passes the resolveWikilink prop in this phase. The Issue body surface is CodeMirror (not markdown-preview) by design; the renderer path needs a live markdown-preview host to exercise end-to-end."
  - test: "Backlink freshness on git fetch against a real repo"
    expected: "After pushing a new .md that links to an existing note and refreshing the project, the BacklinksPanel 'Linked from N' count increments without a manual rebuild (incremental ensureIndexFresh hook fires on /repo/structure + /repo/refresh)"
    why_human: "Requires a live GitHub repo + OAuth token + Mongo; the best-effort hook is verified in code + the index-cache no-op/rebuild logic is unit-tested, but the end-to-end fetch→index→panel loop needs a real deploy."
  - test: ".obsidian/ lazy gitignore commit"
    expected: "Clicking 'Write .obsidian/ to .gitignore' in the ObsidianModeToggle commits a .gitignore change to the linked repo exactly once; a second click reports '.obsidian/ already ignored' with no new commit"
    why_human: "Requires a live repo + write OAuth. NOTE: ObsidianModeToggle is not mounted in any settings surface yet (component self-documents host-wiring as a follow-up); a temporary mount or a direct POST to /obsidian-mode is needed to exercise the commit path."
  - test: "ContextFilesPanel dual-syntax resolution against a real tree"
    expected: "A context_files list mixing a plain path and a [[wikilink]] entry renders both as links; the wikilink resolves to a concrete path when unique, shows the disambiguation picker when the basename collides, and renders muted when unresolved"
    why_human: "Resolution flows through the live /wikilinks/resolve route against the real repo tree; pure-function resolver is unit-tested but the fetch-backed render needs real data."
  - test: "Disambiguation picker click-through navigation"
    expected: "Clicking an ambiguous wikilink opens the picker listing candidate paths; selecting one navigates directly to that file (no re-resolve loop)"
    why_human: "Visual/interactive modal behavior + navigation side effect; cannot be verified programmatically."
  - test: "LM5 InboxItemDetail chrome non-regression (visual)"
    expected: "Estimate, Sub-issues, Save/Close/Reopen controls render in their original positions; the two new panels (Context files, Backlinks) appear BELOW them without displacing existing elements"
    why_human: "Visual layout/regression; code confirms additive placement but rendered appearance needs an eyeball."
---

# Phase 19: PC-06 Wikilinks + Backlinks Verification Report

**Phase Goal:** `[[note-name]]` parser + renderer across all `.md` files; reverse-link (backlink) index with incremental update on git fetch; filename-match resolution + disambiguation picker on collision. `context_files` accepts both path-list and wikilink syntaxes; `.obsidian/` default-gitignored with per-repo opt-in commit toggle.
**Verified:** 2026-05-26T21:05:00Z
**Status:** human_needed
**Re-verification:** No — initial verification

## Goal Achievement

### Observable Truths

| #  | Truth (WIKI-XX) | Status | Evidence |
| -- | --------------- | ------ | -------- |
| 1  | **WIKI-01** Tokenizer: `[[target]]`/`\|alias`/`#heading`/`![[embed]]`, code-fence-safe | ✓ VERIFIED | `parse.ts` regex captures embed/target/heading/alias groups; `WikilinkToken` carries `isEmbed`, `start`, `end`. Code-fence safety delegated to consumer (documented), enforced+tested in `remark-wikilink.test.ts` Tests 5/6. 9/9 parse tests pass. |
| 2  | **WIKI-02** Resolver: case-insensitive basename, extension-optional → resolved/unresolved/ambiguous | ✓ VERIFIED | `resolve.ts` `buildBasenameIndex` lowercases + strips `.md`, registers basename + exact-path keys; `resolveWikilink` returns the 3-way union. 7/7 resolve tests pass. |
| 3  | **WIKI-03** Renderer in MarkdownRenderer: resolved→navigate, unresolved→broken, ambiguous→picker | ✓ VERIFIED (artifact + unit) / ⚠ render-path not live-wired | `remark-wikilink.ts` manual mdast walk (no unist-util-visit), interleaves anchors w/ `data-wikilink`/`data-resolved`/`data-path`/`data-paths`; `MarkdownRenderer.tsx` `components.a` branch renders all 3 kinds + mounts `DisambiguationPicker`; `resolveWikilink` prop = default-off. Sanitize schema allows the data-* attrs. 9/9 remark tests pass. **No live caller passes `resolveWikilink`** (design: Issue body is CodeMirror; resolution drives panels via `useWikilinkResolver` instead) → routed to human_verification. |
| 4  | **WIKI-04** Backlink index per {repo,ref}: forward+reverse maps, WikilinkIndex model, sha-diffable | ✓ VERIFIED | `WikilinkIndex.ts` single-doc compound unique `{repo_owner,repo_name,ref}` + forward/reverse/entry_sha/source_sha; `index-builder.ts` builds forward+reverse, resolves via resolve.ts, `entry_sha` map for diff. 9/9 builder tests pass. |
| 5  | **WIKI-05** Incremental on git fetch (changed `.md` only) + full rebuild on demand | ✓ VERIFIED | `buildIndex` re-scans only sha-changed/new entries, carries unchanged, drops deleted; oversized guard (~12MB). `ensureIndexFresh` no-op on sha match else incremental upsert, best-effort try/catch. `/repo/structure` + `/repo/refresh` call it after main computation, wrapped best-effort (response shape unchanged). `rebuild` route deletes doc → forces full rebuild, returns `{rebuilt,source_sha,file_count}`. 9 builder + 6 cache + backlinks-route tests pass. |
| 6  | **WIKI-06** Backlinks panel ("Linked from N") in InboxItemDetail sidebar (AUGMENT, LM5) | ✓ VERIFIED | `BacklinksPanel.tsx` fetches `/wikilinks/backlinks?path=`, renders "Linked from N" + empty/loading/error states. `InboxItemDetail.tsx` mounts `BacklinksPanel` (one per resolvable `.md` context file) + `ContextFilesPanel` BELOW EstimatePicker + SubIssueRollup; no existing element removed/moved (LM5 comment + code confirm). File-detail-view host not in phase surfaces. |
| 7  | **WIKI-07** context_files dual-syntax (path OR `[[wikilink]]`), Phase 17 semantics preserved | ✓ VERIFIED | `ContextFilesPanel.tsx` renders the same `context_files: string[]` (read/render only — Phase 17 write/attach untouched): plain path passthrough; `[[wikilink]]` parsed + resolved via `useWikilinkResolver` → resolved link / muted unresolved / picker ambiguous. |
| 8  | **WIKI-08** `.obsidian/` mode field (default gitignored) + toggle + lazy opt-in gitignore write | ✓ VERIFIED (artifact) / ⚠ toggle not mounted | `Project.ts` `obsidian_commit_mode` enum default `'gitignored'`; `obsidian-mode/route.ts` PATCH sets mode, POST `{action:'write_gitignore'}` reads `.gitignore`, idempotent-appends `.obsidian/`, commits via `commitAndPush` ONLY on explicit action (no auto-commit), emits `obsidian_gitignore_written`. `ObsidianModeToggle.tsx` exposes both controls but is **not mounted** in any settings surface (self-documented follow-up) → live commit routed to human_verification. Index builder/resolve/rebuild all exclude `.obsidian/`. |

**Score:** 8/8 truths verified (2 carry live-wiring caveats surfaced as human_verification, not gaps)

### Required Artifacts

| Artifact | Expected | Status | Details |
| -------- | -------- | ------ | ------- |
| `code/src/lib/wikilink/parse.ts` | tokenizer + WikilinkToken | ✓ VERIFIED | 67 lines, server-safe, exports `parseWikilinks` + type. WIRED into index-builder + remark. |
| `code/src/lib/wikilink/resolve.ts` | buildBasenameIndex + resolveWikilink + union | ✓ VERIFIED | WIRED into index-builder + resolve route. |
| `code/src/models/WikilinkIndex.ts` | model w/ compound unique index | ✓ VERIFIED | `.index({repo_owner,repo_name,ref},{unique:true})`. WIRED into index-cache. |
| `code/src/models/Project.ts` | obsidian_commit_mode default gitignored | ✓ VERIFIED | enum + default present (line 165). |
| `code/src/models/AuditLog.ts` | 3 new actions | ✓ VERIFIED | union + AUDIT_LOG_ACTIONS array both gain `wikilink_index_built`/`_oversized`/`obsidian_gitignore_written` (additive). |
| `code/src/lib/wikilink/index-builder.ts` | buildIndex full+incremental+oversized | ✓ VERIFIED | WIRED into index-cache. |
| `code/src/lib/wikilink/index-cache.ts` | ensureIndexFresh + getBacklinks | ✓ VERIFIED | WIRED into 3 wikilinks routes + structure + refresh. (Plan listed `getForward` export — not present; not required by any consumer, no functional impact.) |
| `code/src/app/api/projects/[id]/wikilinks/_shared.ts` | guard + closures | ✓ VERIFIED | WIRED into all 3 wikilinks routes + obsidian-mode POST. |
| `.../wikilinks/backlinks/route.ts` | GET backlinks | ✓ VERIFIED | WIRED to BacklinksPanel fetch. |
| `.../wikilinks/resolve/route.ts` | GET resolve | ✓ VERIFIED | WIRED to useWikilinkResolver fetch. |
| `.../wikilinks/rebuild/route.ts` | POST full rebuild | ✓ VERIFIED | No live UI caller for the rebuild button (operator/manual trigger). |
| `.../repo/structure/route.ts` | best-effort ensureIndexFresh hook | ✓ VERIFIED | line 371-394, try/catch after deviation report. |
| `.../repo/refresh/route.ts` | best-effort ensureIndexFresh hook | ✓ VERIFIED | line 124-147, try/catch before response. |
| `code/src/lib/wikilink/remark-wikilink.ts` | manual-walk transformer | ✓ VERIFIED | WIRED into MarkdownRenderer (conditional). |
| `code/src/components/wikilink/DisambiguationPicker.tsx` | candidate picker | ✓ VERIFIED | WIRED into MarkdownRenderer + ContextFilesPanel. |
| `code/src/components/MarkdownRenderer.tsx` | + resolveWikilink prop + branch | ✓ VERIFIED (artifact) | ⚠ No live caller passes the prop (see Truth 3). |
| `code/src/hooks/useWikilinkResolver.ts` | sync resolve + prewarm | ✓ VERIFIED | WIRED into ContextFilesPanel. |
| `code/src/components/wikilink/BacklinksPanel.tsx` | "Linked from N" | ✓ VERIFIED | WIRED into InboxItemDetail. |
| `code/src/components/wikilink/ContextFilesPanel.tsx` | dual-syntax list | ✓ VERIFIED | WIRED into InboxItemDetail. |
| `code/src/app/api/projects/[id]/obsidian-mode/route.ts` | PATCH + POST | ✓ VERIFIED | PATCH wired to toggle; POST wired to toggle (toggle itself unmounted). |
| `code/src/components/wikilink/ObsidianModeToggle.tsx` | mode + write action | ⚠ ORPHANED | Substantive, but not imported/mounted in any surface (self-documented follow-up). |

### Key Link Verification

| From | To | Via | Status | Details |
| ---- | -- | --- | ------ | ------- |
| index-builder | parse.ts | parseWikilinks | ✓ WIRED | imported + called per blob |
| index-builder | resolve.ts | resolveWikilink | ✓ WIRED | imported + called per token |
| index-cache | WikilinkIndex | findOne/upsert | ✓ WIRED | findOneAndUpdate by compound key |
| backlinks route | index-cache | ensureIndexFresh + getBacklinks | ✓ WIRED | both called |
| structure route | index-cache | best-effort ensureIndexFresh | ✓ WIRED | try/catch, response unchanged |
| refresh route | index-cache | best-effort ensureIndexFresh | ✓ WIRED | try/catch, response unchanged |
| _shared | github/cache | getOrFetch* wrapped in withFreshToken | ✓ WIRED | makeWikilinkClosures |
| MarkdownRenderer | remark-wikilink | remarkWikilink in remarkPlugins when prop present | ✓ WIRED (conditional) | default-off branch confirmed; **no live caller supplies prop** |
| ContextFilesPanel | useWikilinkResolver | resolve each entry | ✓ WIRED | |
| BacklinksPanel | backlinks route | fetch /wikilinks/backlinks | ✓ WIRED | |
| obsidian-mode POST | github/write | commitAndPush on explicit action | ✓ WIRED | |
| ObsidianModeToggle | obsidian-mode route | PATCH/POST fetch | ✓ WIRED (component) | component not mounted anywhere |

### Behavioral Spot-Checks

| Behavior | Command | Result | Status |
| -------- | ------- | ------ | ------ |
| Phase 19 unit+route tests | `vitest run src/lib/wikilink/ backlinks/route.test.ts` | 6 files, 44/44 passed | ✓ PASS |
| Type safety | `tsc --noEmit` | exit 0 | ✓ PASS |
| Code-fence non-linkify | remark Test 5 (code) + Test 6 (inlineCode) | pass | ✓ PASS |
| Embed literal (not rendered) | remark Test 7 | pass | ✓ PASS |
| Incremental diff (changed-only) | builder Test 6 + deleted-drop Test 7 | pass | ✓ PASS |
| Oversized guard never-throws | builder Test 8 | pass | ✓ PASS |
| ensureIndexFresh no-op on sha match | cache Test 1 | pass | ✓ PASS |
| best-effort never-propagates | cache Test 4 | pass | ✓ PASS |

### Requirements Coverage

| Requirement | Source Plan | Status | Evidence |
| ----------- | ----------- | ------ | -------- |
| WIKI-01 | 19-01, 19-06 | ✓ SATISFIED | parse.ts + 9 tests |
| WIKI-02 | 19-01, 19-03, 19-06 | ✓ SATISFIED | resolve.ts + resolve route + 7 tests |
| WIKI-03 | 19-04, 19-06 | ✓ SATISFIED (build+unit) / NEEDS HUMAN (live render) | remark + MarkdownRenderer branch + picker; render path not live-mounted |
| WIKI-04 | 19-01, 19-02, 19-03, 19-06 | ✓ SATISFIED | WikilinkIndex + index-builder forward/reverse + 9 tests |
| WIKI-05 | 19-02, 19-03, 19-06 | ✓ SATISFIED | incremental builder + structure/refresh hooks + rebuild route |
| WIKI-06 | 19-05, 19-06 | ✓ SATISFIED | BacklinksPanel mounted in InboxItemDetail (file-detail-view host not in scope) |
| WIKI-07 | 19-05, 19-06 | ✓ SATISFIED | ContextFilesPanel dual-syntax; Phase 17 write path untouched |
| WIKI-08 | 19-05, 19-06 | ✓ SATISFIED (build) / NEEDS HUMAN (live commit; toggle unmounted) | mode field + route + toggle component |

No orphaned requirements — all WIKI-01..08 are claimed across plans 19-01..19-06.

### Anti-Patterns Found

| File | Line | Pattern | Severity | Impact |
| ---- | ---- | ------- | -------- | ------ |
| remark-wikilink.ts | 42 | "placeholder" (doc comment) | ℹ️ Info | Benign — describes anchor href; not a stub. |
| ObsidianModeToggle.tsx | 15 | "host-wiring is a follow-up" | ⚠️ Warning | Component built+correct but not mounted in a settings surface; live `.obsidian/` toggle/commit not reachable via UI yet. |
| MarkdownRenderer resolveWikilink prop | — | no live caller | ⚠️ Warning | Render path (WIKI-03) exercised only by unit tests; intentional per design (CodeMirror Issue body) but a markdown-preview host would be needed to use it live. |

No 🛑 blocker debt markers (no TBD/FIXME/XXX). No stub returns; all components render real fetched/resolved data.

### Human Verification Required

See frontmatter `human_verification` — 6 items covering: (1) live wikilink render on a markdown-preview surface, (2) backlink freshness on real git fetch, (3) `.obsidian/` lazy gitignore commit (requires mounting/POST to the unmounted toggle), (4) ContextFilesPanel dual-syntax against a real tree, (5) disambiguation picker click-through, (6) LM5 visual non-regression of InboxItemDetail chrome.

### Gaps Summary

No blocking gaps. All 8 WIKI requirements are implemented with substantive, wired, and unit-tested code (44/44 Phase 19 tests pass; tsc exit 0). The phase goal — `[[...]]` parser, filename-match resolver, backlink index with incremental-on-fetch updates, disambiguation picker, dual-syntax `context_files`, and `.obsidian/` mode + lazy opt-in commit — is achieved at the code level.

Two artifacts are built and correct but not yet connected to a live UI surface, surfaced as WARNINGs (not blockers) because they match the phase's documented design intent:

1. **MarkdownRenderer `resolveWikilink` prop has no live caller.** The inline-markdown render path (WIKI-03) is unit-tested but not exercised end-to-end. This aligns with the known design choice: the inbox Issue body is a CodeMirror editor (not a markdown preview), and wikilink resolution instead drives `ContextFilesPanel` + `BacklinksPanel` via `useWikilinkResolver`. A future markdown-preview host (e.g. `CodeFileEditor` preview) would consume the prop.

2. **`ObsidianModeToggle` is not mounted in any settings surface.** The component + the `/obsidian-mode` PATCH/POST routes are complete and correct, but the toggle self-documents host-wiring as a follow-up, so the `.obsidian/` mode flip + lazy gitignore commit is not reachable via the UI yet.

These two items, plus the inherently live/visual behaviors (real-repo render, fetch freshness, real commit, picker interaction, layout regression), are routed to human verification. Status is **human_needed** per the decision tree (all truths verified, but a non-empty human-verification set takes priority over `passed`).

---

_Verified: 2026-05-26T21:05:00Z_
_Verifier: Claude (gsd-verifier) — goal-backward, against `main` HEAD 7e5ec4a_
