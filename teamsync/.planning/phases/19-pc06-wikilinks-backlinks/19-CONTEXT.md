# Phase 19: PC-06 Wikilinks + Backlinks — Context

**Drafted:** 2026-05-26
**Status:** PRE-FILL from V2-SCOPING-REGISTRY.md (C-38, C-39, C-40, C-41, C-42, C-43, OQ-14, OQ-15, OQ-16). All registry decisions are LOCKED. The planner surfaces a small set of plan-phase gray areas to the operator in the **OPEN DECISIONS FOR OPERATOR** section below — these are pre-resolved with a recommended default so planning can proceed; operator may override.
**Depends on:** Phase 11 (RepoCache + `getOrFetchTree` / `getOrFetchBlob` lib-gate + `If-Modified-Since` 304s + `/repo/structure` + `/repo/refresh` + `.team-sync.yml` conventions), Phase 17 (`code/src/lib/inbox/frontmatter.ts` + `context_files` field + InboxItemDetail). Both CODE-COMPLETE on main.

---

<domain>

## Phase Boundary

Phase 19 adds **Obsidian-style wikilink interop** to team-sync's existing v2 markdown read substrate. Three capabilities ship:

1. **`[[note-name]]` parser + renderer** — every `.md` file rendered through `MarkdownRenderer` (the existing `react-markdown` v10 pipeline) recognizes `[[note-name]]` and `[[note-name|alias]]` tokens and renders them as in-app links that navigate to the target file. Unresolved links render in a distinct "broken-link" style.
2. **Reverse-link (backlink) index** — a per-repo index answering "which `.md` files link TO this file." Built by scanning all `.md` blobs in the repo tree for `[[...]]` tokens; kept fresh **incrementally on git fetch** (hooking the existing `getOrFetchTree` page-view + `/repo/refresh` paths) with a **full rebuild on demand**. Paired with a **Backlinks panel** rendered in the Phase 17 InboxItemDetail (context_files sidebar) and in the file detail / read-substrate file view.
3. **`context_files` dual-syntax** — Phase 17's `context_files` frontmatter field (currently a repo-relative path list) now ALSO accepts `[[wikilink]]` entries. Both forms resolve to a concrete repo path at render time. This EXTENDS `code/src/lib/inbox/frontmatter.ts` + the context-files render path; it does NOT replace the Phase 17 path-list handling.

Resolution semantics follow Obsidian: **filename-match (first match by filename)**; on collision (two files share a basename), a **disambiguation UI picker** surfaces so the user chooses the target. The `.obsidian/` directory is **default-gitignored** with a **per-repo opt-in commit toggle** in project settings.

**In scope (v2.1.3):**

- Wikilink token parser: a pure function/lib that extracts `[[target]]` / `[[target|alias]]` / `[[target#heading]]` tokens from markdown text and returns their positions + parsed parts. Heading anchors (`#heading`) are parsed but resolution is filename-level in v2.1.3 (anchor scroll is a render nicety, see OPEN-3).
- Wikilink resolver: maps a bare `[[note-name]]` to a concrete repo `.md` path using the repo tree's filename index (Obsidian filename-match: case-insensitive basename match, with-or-without `.md` extension). Returns `{ resolved: path }`, `{ unresolved: true }`, or `{ ambiguous: [paths] }`.
- Wikilink renderer integration: extend `MarkdownRenderer` (and `DescriptionRenderer` where appropriate) so `[[...]]` renders as a clickable in-app link (resolved → navigates to file view; unresolved → broken-link style + optional "create" affordance deferred; ambiguous → opens disambiguation picker).
- Reverse-link index: a per-repo data structure `{ target_path: [source_path...] }` built from a tree-wide scan of `.md` blobs. Stored cache-side (RepoCache-shaped new model `WikilinkIndex`, keyed by `{repo_owner, repo_name, ref}`), with `source_sha` stamping so a tree-sha change triggers a rebuild.
- Incremental update on git fetch: when `getOrFetchTree` returns a fresh tree (`cache_miss_fetched` / `cache_refreshed_304` where sha changed) OR `/repo/refresh` reports `updated: true`, the index is refreshed. Incremental = re-scan only the `.md` blobs whose tree-entry sha changed since the last index build; full rebuild on demand (force-refresh) or when no prior index exists.
- Disambiguation UI picker: a modal/popover listing candidate paths when a `[[note-name]]` matches >1 file by basename. User selection navigates to the chosen file (selection is per-click; persistent alias-pinning is DEFERRED, see Deferred Ideas).
- Backlinks panel: a UI surface listing "Linked from N files" with each source file path + a snippet of the linking context. Rendered in (a) Phase 17 `InboxItemDetail` sidebar (LM5: AUGMENT the existing context_files sidebar, do not replace), and (b) the read-substrate file detail view.
- `context_files` dual syntax: extend `InboxFrontmatter.context_files` typing + the context-files render path so an entry may be either `docs/foo.md` (path) or `[[foo]]` (wikilink). Resolution at render time via the wikilink resolver. The Phase 17 attach/detach route + path-list write semantics stay intact; wikilink entries are stored verbatim and resolved on read.
- `.obsidian/` handling: (a) team-sync must tolerate `.obsidian/` in a repo tree without rendering it as a section (it already won't render as a section, but Phase 19 ensures wikilink scan + section builders skip it); (b) a per-repo `Project.obsidian_commit_mode: 'gitignored' | 'committed'` schema field (default `'gitignored'`) + a project-settings toggle; (c) when a project is initialized/linked AND mode is `'gitignored'`, ensure `.obsidian/` is in `.gitignore` (additive write; see OPEN-5 for the init-vs-existing-repo nuance).
- Manual UAT runbook (`19-VERIFICATION.md`, `autonomous: false`): scenarios cover wikilink render (resolved/unresolved/ambiguous), backlink index correctness, incremental update on fetch, full rebuild, disambiguation picker, context_files dual-syntax, `.obsidian/` toggle, and non-regression of Phase 11 read substrate + Phase 17 inbox.

**Out of scope (Phase 19 specifically) — DO NOT PLAN:**

- **Graph view** (C-41) — DEFERRED to v2.2.X. No D3 / sigma / cytoscape work.
- **Block references `^block-id`** (C-40) — v2.2.X.
- **Highlights `==text==`** (C-40) — v2.2.X.
- **Embeds `![[file]]`** (C-40) — v2.2.X (note: `![[...]]` must be DETECTED-AND-IGNORED by the parser so an embed is not mis-parsed as a plain wikilink, but it is NOT rendered as an embed — see OPEN-2).
- **Callouts `> [!note]`** (C-40) — v2.2.X.
- **Frontmatter aliases support** for wikilink resolution (OQ-15 explicit v2.1+ trigger) — a `[[alias]]` resolving via a target file's frontmatter `aliases:` list is DEFERRED. v2.1.3 resolves by filename only.
- **Persistent disambiguation memory** — remembering "last time `[[Foo]]` you picked `a/Foo.md`" is deferred; v2.1.3 prompts on each ambiguous click.
- **"Create note" affordance** on an unresolved wikilink (Obsidian's click-to-create) — deferred; unresolved links render as broken-style, non-creating.
- **Cross-repo wikilinks** — resolution is scoped to the single repo backing the project (v2.0 is 1:1 repo↔project per C-20). No cross-vault linking.
- **Wikilink autocomplete** in the CodeMirror editor (`[[` triggers a file picker) — UX polish, deferred to v2.2.X.
- **Graph-view performance benchmark** (OQ-16) — tied to graph view, deferred.

</domain>

<decisions>

## Implementation Decisions

### Wikilink parser + backlink index (Area #1)

**🔒 LOCKED — C-38:** Parse `[[note-name]]` across all `.md` files in a project's repo; build a reverse-link index (which files link TO this file); keep fresh via **incremental update on git fetch** (full rebuild on demand). Pair the index with a **Backlinks panel** rendered in the Phase 17 InboxItemDetail + file detail views.

**Implication for planning:**
- The scan source is the repo tree already fetched by `getOrFetchTree` (Phase 11). The tree lists every `.md` blob path + its sha. The index builder reads each `.md` blob via `getOrFetchBlob` (already cached, gzip-handled, rate-limit-aware) and extracts `[[...]]` tokens.
- Incremental hook: `getOrFetchTree` cache result carries `source` + `sha`. When the tree sha changes (fresh fetch), compare per-entry shas against the last-built index's recorded per-entry shas; re-scan only changed `.md` entries. The `/repo/refresh` route already computes an `updated` flag — reuse that signal.
- Storage: a new Mongoose model `WikilinkIndex` mirroring the RepoCache pattern (compound key `{repo_owner, repo_name, ref}`, `source_sha`, `built_at`, the forward+reverse maps, and a per-entry `{path: sha}` map for incremental diffing). NOT a per-file row — one index doc per `{repo, ref}` (kept under the 16 MB doc cap; a repo of thousands of small notes is well within bounds — flag at OPEN-4 if a repo is pathological).

### Wikilink resolution (Area #2)

**🔒 LOCKED — OQ-15:** Filename-match (Obsidian behavior — first match by filename, case-insensitive, extension-optional) + **disambiguation UI picker on collision**. Frontmatter aliases support is a v2.1+ trigger (DEFER).

**Implication for planning:**
- Resolver builds a basename → [paths] map from the tree's `.md` entries. `[[Foo]]` → look up `foo` (lowercased, `.md` stripped) → 0 matches = unresolved; 1 match = resolved; >1 = ambiguous (picker).
- Path-style wikilinks (`[[docs/foo]]` or `[[docs/foo.md]]`) resolve by exact path first, falling back to basename match.

### `.obsidian/` directory (Area #3)

**🔒 LOCKED — OQ-14 / C-39:** Default-gitignore + per-repo opt-in commit toggle in project settings.

**Implication for planning:**
- New `Project.obsidian_commit_mode: 'gitignored' | 'committed'` field, default `'gitignored'` (additive, mongoose default — no migration, mirrors the Phase 17 `inbox_permission_mode` precedent).
- Project-settings toggle UI flips the mode. When `'gitignored'`, team-sync ensures `.obsidian/` is in the repo's `.gitignore` (additive append via the Phase 12 write substrate). When `'committed'`, team-sync does not enforce the ignore (and may render `.obsidian/` config tolerance per below).
- Tolerance: the wikilink scan + section builders skip `.obsidian/` regardless of mode (it is never a content section). See OPEN-5 for the write-side init nuance.

### Dual-syntax `context_files` (Area #4)

**🔒 LOCKED — C-43:** Phase 17's `context_files` (path list, handled in `code/src/lib/inbox/frontmatter.ts`) must support BOTH path AND `[[wikilink]]` syntaxes, resolved at render time. **EXTEND Phase 17's frontmatter handling — do NOT replace it.**

**Implication for planning:**
- `InboxFrontmatter.context_files?: string[]` typing stays a string array; entries are now "path-or-wikilink" strings. A render-time resolver normalizes each entry: a `[[...]]` entry resolves via the wikilink resolver; a plain path passes through unchanged.
- The Phase 17 attach/detach route (`.../context-files/route.ts`) keeps writing path strings as-is; a wikilink entry written by hand on github.com round-trips verbatim. No schema migration. The attach UI MAY offer a wikilink-entry option (OPEN-6) but the path-entry flow is untouched (LM5).

### Graph view (Area #5)

**🔒 LOCKED — C-41:** DEFERRED to v2.2.X — out of scope here. No graph-view code, no graph-viz dependency.

</decisions>

<open_decisions_for_operator>

## OPEN DECISIONS FOR OPERATOR

These are plan-phase gray areas not pinned by the registry. Each is pre-resolved with a recommended default so planning proceeds without blocking; the operator may override before or during execution. **None of these reduce locked scope** — they are implementation-shape choices.

### OPEN-1 — Wikilink render integration mechanism (parser as remark plugin vs pre-process pass) 🟡 NEEDS CONFIRM

**Context:** `MarkdownRenderer.tsx` uses `react-markdown` v10 with `remarkPlugins=[remarkGfm, remarkBreaks]` + `rehypePlugins=[rehypeRaw, [rehypeSanitize, sanitizeSchema]]`. Two ways to inject wikilink rendering:
- **(A) Custom remark plugin** — a small in-repo `remark-wikilink` unist transformer that turns `[[target]]` text nodes into `link`/custom nodes. Cleanest AST-correct integration; respects code-fence boundaries automatically (won't mangle `[[x]]` inside a code block).
- **(B) Pre-process string pass** — regex-replace `[[target]]` → `<a data-wikilink=...>` HTML before handing to react-markdown (relies on `rehypeRaw` + sanitize allowlist). Simpler but risks mangling `[[...]]` inside code fences / inline code and needs sanitize-schema additions.

**LM4 implication:** Option A is a small hand-rolled in-repo remark plugin (NO new npm package — we author it under `code/src/lib/wikilink/`). Option B is also no-new-package. Neither requires a dependency. (A published `remark-wiki-link` package exists but pulling it = LM4 operator-approval gate; we avoid it.)

**RECOMMENDED:** **(A) hand-rolled in-repo remark plugin.** AST-correct, code-fence-safe, no sanitize-schema risk, no new package. The parser lib (`code/src/lib/wikilink/parse.ts`) is reused by BOTH the remark plugin (render) AND the index builder (scan) — single tokenizer, two consumers.

→ **Operator: confirm A, or pick B.** (Planner proceeds with A.)

### OPEN-2 — Embed `![[file]]` disambiguation 🟢 LOW

**Context:** Embeds `![[file]]` are out of scope (C-40, v2.2.X). But the parser must not mis-parse `![[file]]` as a plain wikilink `[[file]]` (the `!` prefix would otherwise leave a stray `!` + a rendered link).

**RECOMMENDED:** Parser detects a leading `!` immediately before `[[` and classifies the token as `embed` → parser returns it as a recognized-but-unrendered token; the renderer leaves the literal `![[file]]` text as-is (no link, no embed). A v2.2.X embed feature then upgrades the render path only.

→ **Operator: confirm.** (Low-impact; planner proceeds.)

### OPEN-3 — Heading-anchor wikilinks `[[note#heading]]` 🟢 LOW

**Context:** Obsidian supports `[[note#heading]]` to deep-link to a heading. Resolution in v2.1.3 is filename-level.

**RECOMMENDED:** Parser parses the `#heading` part and stores it; resolver resolves to the file (ignoring the anchor for navigation in v2.1.3). Renderer MAY append `#<slug>` to the in-app navigation target if the file view supports anchor scroll (best-effort, non-blocking). If file view has no anchor support, the anchor is dropped silently. No collision with out-of-scope block refs (`^block-id` is a different sigil and is left literal).

→ **Operator: confirm filename-level resolution (anchor best-effort).** (Planner proceeds.)

### OPEN-4 — WikilinkIndex storage shape (single doc per repo vs per-file rows) 🟡 NEEDS CONFIRM

**Context:** The reverse-link index per `{repo, ref}`. Options:
- **(A) Single index doc** per `{repo_owner, repo_name, ref}` holding the full forward map, reverse map, and per-entry sha map. Simplest reads (one findOne); incremental update mutates one doc. Risk: a pathologically large vault (tens of thousands of notes with dense linking) could approach the 16 MB doc cap.
- **(B) Per-source-file rows** (`{repo, ref, source_path, targets[]}`) — scales to any size; reverse lookup is an indexed query. More rows, more write churn on incremental update.

**RECOMMENDED:** **(A) single index doc.** 23 Street repos are far below the pathological threshold; a single doc keeps the incremental-update + read logic trivial and mirrors the existing RepoCache single-row-per-key pattern. Add a guard: if the serialized index exceeds ~12 MB, the builder logs a `wikilink_index_oversized` audit and stores a truncated index (flag for v2.2.X migration to per-file rows).

→ **Operator: confirm A with the 12 MB guard, or pick B.** (Planner proceeds with A.)

### OPEN-5 — `.obsidian/` `.gitignore` enforcement timing 🟡 NEEDS CONFIRM

**Context:** "Ensure `.obsidian/` is gitignored by default" — but team-sync does NOT own a repo-init flow for existing imported repos (Phase 16 imports without mutating content beyond a minimal `.team-sync.yml`). When does the ignore get written?

**RECOMMENDED:** Schema field + settings toggle ship in v2.1.3. Enforcement is **lazy + opt-in via the toggle**, NOT an automatic mutation on import:
- Default `obsidian_commit_mode = 'gitignored'` is a *render/scan* contract (team-sync skips `.obsidian/` in scan + sections) — no automatic git write.
- A "Write `.obsidian/` to .gitignore" action in project settings performs the additive `.gitignore` append (via Phase 12 `commitAndPush`) only when the user clicks it. This avoids surprise commits to imported repos (respects Phase 16's no-mutation principle).
- Flipping the toggle to `'committed'` is purely a team-sync-side mode flag (does not delete an existing `.gitignore` entry; surfaces guidance instead).

→ **Operator: confirm lazy/opt-in enforcement (no auto-commit on import).** (Planner proceeds; this honors the Phase 16 no-mutation principle + memory "perf work manual verify"-style "no surprise writes.")

### OPEN-6 — Backlinks panel + dual-syntax UI placement in InboxItemDetail 🟢 LOW

**Context:** `InboxItemDetail.tsx` currently stubs the context_files sidebar (`void owner/name/default_branch` — wiring reserved for v2.2). Phase 19 lands the real context_files render (dual-syntax resolved) AND the Backlinks panel. LM5 says AUGMENT, don't replace.

**RECOMMENDED:** Add two sidebar sub-panels BELOW the existing EstimatePicker + SubIssueRollup, in this order: (1) **Context Files** (resolved path-or-wikilink list, each opening the file view), (2) **Backlinks** ("Linked from N" list). The attach/detach flow (Phase 17) stays as-is; a wikilink entry can be typed in the existing attach input (resolution happens on render). No removal of any existing sidebar element.

→ **Operator: confirm placement/order.** (Planner proceeds.)

</open_decisions_for_operator>

<plan_blockers>

## Plan-Phase Blockers — RESOLVED 2026-05-26

All registry decisions (C-38/39/40/41/42/43, OQ-14/15/16) are LOCKED. The 6 OPEN-* gray areas above are pre-resolved with recommended defaults; planning proceeds on those defaults. None block plan creation.

**Status:** Ready for `/gsd:plan-phase 19` (this planning pass).

</plan_blockers>

<landmines>

## Carry-forward Landmines (from prompt + Phase 17 register)

- **LM1:** NEVER add `"type": "module"` to `code/package.json`. No package.json edits unless a new dependency is operator-approved (see LM4).
- **LM4:** Prefer NO new npm packages. The wikilink parser + remark plugin are HAND-ROLLED in-repo (`code/src/lib/wikilink/`). `react-markdown` v10 + `remark-gfm` + `rehype-raw` + `rehype-sanitize` are ALREADY installed and sufficient. If a published wikilink parser lib is ever deemed necessary, it is an OPERATOR-APPROVAL gate (blocking checkpoint) — do NOT silently install. (Verified: no wikilink lib currently in `code/package.json`.)
- **LM5:** Backlinks panel + context_files dual-syntax UI AUGMENT the existing Phase 17 `InboxItemDetail` sidebar + read-substrate file view — do NOT replace existing chrome (EstimatePicker, SubIssueRollup, SAVE/CLOSE/REOPEN, attach/detach).
- **LM8:** Any Octokit / git read or write wraps `withFreshToken`. The index builder reads blobs via `getOrFetchBlob` (already `withFreshToken`-wrapped at the route layer); any new route follows the same pattern.
- **Build gate:** `npm run build:server` + `npx tsc --noEmit` (`npm run typecheck`) stay green. All new code is CommonJS-compatible (no top-level ESM-only imports that break the esbuild bundle).
- **LM-LIBGATE (Phase 11/17 §3):** every API route reads GitHub via `@/lib/github/cache` (`getOrFetchTree`/`getOrFetchBlob`) — never bare Octokit. The index builder is a lib that consumes the cache layer.

</landmines>

<requirements>

## Phase Requirements — WIKI-01..WIKI-08

These IDs are defined HERE (not yet in REQUIREMENTS.md — the orchestrator merges at checkpoint). Each PLAN's `requirements:` frontmatter references the IDs its tasks address.

| ID | Description |
|----|-------------|
| **WIKI-01** | Wikilink token parser: pure lib extracts `[[target]]`, `[[target\|alias]]`, `[[target#heading]]` tokens from markdown text (code-fence-safe); classifies `![[...]]` as embed (recognized-not-rendered). Shared by renderer + index builder. |
| **WIKI-02** | Wikilink resolver: filename-match (case-insensitive basename, extension-optional) against the repo tree's `.md` entries; returns resolved / unresolved / ambiguous (Obsidian semantics, OQ-15). |
| **WIKI-03** | Wikilink renderer: `MarkdownRenderer` renders `[[...]]` as in-app links — resolved → navigate to file view; unresolved → broken-link style; ambiguous → disambiguation picker. Code-fence content unaffected. |
| **WIKI-04** | Reverse-link (backlink) index per `{repo, ref}`: forward + reverse maps built from a tree-wide `.md` scan; `WikilinkIndex` model; `source_sha` + per-entry sha map for diffing. |
| **WIKI-05** | Incremental index update on git fetch: re-scan only changed `.md` entries when tree sha changes (`getOrFetchTree` fresh / `/repo/refresh` `updated:true`); full rebuild on demand (force) or first build. |
| **WIKI-06** | Backlinks panel UI: "Linked from N" list (source path + context snippet) in Phase 17 `InboxItemDetail` sidebar (AUGMENT, LM5) + read-substrate file detail view. |
| **WIKI-07** | `context_files` dual-syntax: an entry may be a repo path OR a `[[wikilink]]`; resolved at render time; Phase 17 path-list write/attach semantics preserved (EXTEND, not replace, C-43). |
| **WIKI-08** | `.obsidian/` handling: `Project.obsidian_commit_mode` field (default `'gitignored'`) + project-settings toggle + lazy opt-in `.gitignore` write; scan + section builders skip `.obsidian/` regardless of mode (OQ-14/C-39). |

</requirements>

<deferred_for_followup>

## Deferred for v2.1+ / v2.2.X follow-up todos

To be filed as triggered todos:

- Frontmatter `aliases:` support in wikilink resolution (OQ-15 explicit v2.1+ trigger).
- Persistent disambiguation memory (remember last-picked target per ambiguous link).
- "Create note" affordance on unresolved wikilink click.
- Wikilink autocomplete (`[[` file picker) in CodeMirror editor.
- Cross-repo wikilink resolution (requires multi-repo-per-project, C-20 v2.1 trigger).
- Graph view (C-41, v2.2.X) + graph-viz tech choice + performance benchmark (OQ-16).
- Embeds `![[file]]` render (C-40, v2.2.X) — parser already classifies the token.
- Block references `^block-id`, highlights `==text==`, callouts `> [!note]` (C-40, v2.2.X).
- WikilinkIndex migration to per-file rows if a repo exceeds the single-doc size guard (OPEN-4).

</deferred_for_followup>

---

## References

- V2-SCOPING-REGISTRY.md: C-38 (parser + index), C-39 (.obsidian/), C-40 (deferred extensions), C-41 (graph view deferred), C-42 (positioning), C-43 (dual-syntax context_files); OQ-14 (.obsidian/), OQ-15 (resolution), OQ-16 (graph perf).
- ROADMAP.md: Phase 19 entry (v2.1.3; depends on Phase 11 + Phase 17).
- Phase 11 substrate: `code/src/lib/github/cache.ts` (`getOrFetchTree`/`getOrFetchBlob`), `code/src/models/RepoCache.ts`, `code/src/app/api/projects/[id]/repo/structure/route.ts`, `.../repo/refresh/route.ts`, `.../repo/file/route.ts`.
- Phase 17 substrate: `code/src/lib/inbox/frontmatter.ts` (`InboxFrontmatter`, `parseFrontmatter`/`serializeFrontmatter`/`updateFrontmatter`), `code/src/components/inbox/InboxItemDetail.tsx`, `.../inbox/[issueNumber]/context-files/route.ts`.
- Render pipeline: `code/src/components/MarkdownRenderer.tsx` (react-markdown v10 + remarkGfm + remarkBreaks + rehypeRaw + rehypeSanitize).
