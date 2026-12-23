# Phase 19: PC-06 Wikilinks + Backlinks — Research

**Researched:** 2026-05-26
**Domain:** `[[wikilink]]` parsing/rendering on the existing `react-markdown` v10 pipeline + reverse-link index built from the Phase 11 RepoCache tree/blob substrate + incremental refresh hook + filename-match resolution + dual-syntax `context_files`.
**Confidence:** HIGH for shipped substrates (Phase 11 cache/tree/blob + Phase 17 frontmatter, both read in full this session); HIGH for the render pipeline (`MarkdownRenderer.tsx` read in full — `react-markdown` v10 + remark/rehype); MEDIUM for a few UX shapes deliberately left to plan-phase per CONTEXT OPEN-1..6.

---

## RESEARCH COMPLETE (RESOLVED 2026-05-26 in plans 19-01 / 19-02 / 19-03 / 19-04 / 19-05)

## Summary

Phase 19 sits entirely on top of shipped substrates. **Zero new npm packages are required** (LM4 satisfied): the markdown render stack (`react-markdown@10`, `remark-gfm@4`, `remark-breaks@4`, `rehype-raw@7`, `rehype-sanitize@6`) is already installed, and the wikilink tokenizer + remark transformer are small hand-rolled in-repo modules. The reverse-link index reuses the Phase 11 `getOrFetchTree` / `getOrFetchBlob` lib-gate (which already handles TTL, gzip, 304s, rate-limit fallback) for its scan source, and a new `WikilinkIndex` Mongoose model that mirrors the `RepoCache` single-doc-per-key shape. The incremental-refresh signal already exists: `/repo/structure` GET returns `source_sha` + `source`, and `/repo/refresh` POST returns an `updated` flag computed from a prior-sha peek — Phase 19 hooks both.

The phase decomposes into **6 plans across 5 waves** (the 6th plan is the manual UAT runbook):
- **19-01 (Wave 1):** wikilink tokenizer lib (`code/src/lib/wikilink/parse.ts`) + resolver (`resolve.ts`) + `WikilinkIndex` model + `Project.obsidian_commit_mode` schema field. Pure-function + schema foundation; no consumers yet. (WIKI-01, WIKI-02, WIKI-04 schema, WIKI-08 schema)
- **19-02 (Wave 2):** index builder lib (`code/src/lib/wikilink/index-builder.ts`) consuming `getOrFetchTree`+`getOrFetchBlob`, with incremental-diff + full-rebuild; index read/cache lib. (WIKI-04, WIKI-05)
- **19-03 (Wave 3):** API routes — `GET /api/projects/[id]/wikilinks/backlinks?path=`, `GET .../wikilinks/resolve?target=`, `POST .../wikilinks/rebuild`; + incremental-update hook wired into the structure/refresh read path. (WIKI-04, WIKI-05)
- **19-04 (Wave 3, parallel):** render integration — hand-rolled `remark-wikilink` transformer + `MarkdownRenderer` wiring + disambiguation picker + broken-link style. (WIKI-03)
- **19-05 (Wave 4):** UI — Backlinks panel + dual-syntax `context_files` resolution in `InboxItemDetail` sidebar (AUGMENT per LM5) + read-substrate file view + `.obsidian/` project-settings toggle. (WIKI-06, WIKI-07, WIKI-08)
- **19-06 (Wave 5):** manual UAT runbook `19-VERIFICATION.md` (`autonomous: false`). (all WIKI-*)

**Primary risk:** mis-parsing `[[...]]` inside code fences / inline code if Option B (string pre-process) were chosen — mitigated by choosing Option A (AST-correct remark transformer, CONTEXT OPEN-1). Secondary risk: index staleness if the incremental hook misses a fetch path — mitigated by hooking BOTH the page-view (`/structure`) and refresh (`/refresh`) paths and stamping `source_sha` so a mismatch forces a rebuild on next read.

---

<user_constraints>

## User Constraints (from 19-CONTEXT.md)

### Locked Decisions

- **C-38 (parser + index):** parse `[[note-name]]` across all `.md`; reverse-link index; incremental on git fetch + full rebuild on demand; Backlinks panel in InboxItemDetail + file detail.
- **OQ-15 (resolution):** filename-match (Obsidian first-match-by-filename) + disambiguation picker on collision. Aliases DEFERRED.
- **OQ-14 / C-39 (.obsidian/):** default-gitignore + per-repo opt-in commit toggle.
- **C-43 (dual syntax):** `context_files` accepts path OR `[[wikilink]]`, resolved at render; EXTEND Phase 17 frontmatter, do NOT replace.
- **C-41 (graph view):** DEFERRED to v2.2.X — out of scope.
- **C-40 (other extensions):** block refs / highlights / embeds / callouts DEFERRED to v2.2.X.

### Claude's Discretion (plan-phase, pre-resolved in CONTEXT OPEN-1..6)

- OPEN-1: render integration = hand-rolled remark transformer (Option A). **Resolved A.**
- OPEN-2: `![[file]]` classified as embed token, rendered literal. **Resolved.**
- OPEN-3: `[[note#heading]]` resolves filename-level; anchor best-effort. **Resolved.**
- OPEN-4: `WikilinkIndex` single-doc-per-`{repo,ref}` + 12 MB guard. **Resolved A.**
- OPEN-5: `.obsidian/` `.gitignore` write is lazy/opt-in (no auto-commit on import). **Resolved.**
- OPEN-6: Backlinks + context_files panels placed below EstimatePicker/SubIssueRollup. **Resolved.**

### Deferred (OUT OF SCOPE)

Frontmatter aliases, persistent disambiguation memory, create-note affordance, wikilink autocomplete, cross-repo links, graph view, embeds/block-refs/highlights/callouts render, per-file index rows.

</user_constraints>

---

<phase_requirements>

## Phase Requirements

WIKI-01..08 are defined in 19-CONTEXT.md `<requirements>`. Mapping each to research support:

| ID | Description | Research Support |
|----|-------------|------------------|
| **WIKI-01** | Wikilink tokenizer (pure lib) | Q1 (token grammar + code-fence safety via remark AST), Q5 (shared tokenizer for render + scan) |
| **WIKI-02** | Filename-match resolver | Q2 (basename index from tree entries; case-insensitive; ext-optional; collision → ambiguous) |
| **WIKI-03** | Renderer integration | Q1 (remark transformer on react-markdown v10), Q6 (MarkdownRenderer extension point) |
| **WIKI-04** | Reverse-link index + model | Q3 (WikilinkIndex model mirrors RepoCache), Q4 (scan source = getOrFetchTree+getOrFetchBlob) |
| **WIKI-05** | Incremental update on fetch | Q4 (source_sha + per-entry sha diff), Q7 (`/structure` source_sha + `/refresh` updated flag hooks) |
| **WIKI-06** | Backlinks panel UI | Q6 (InboxItemDetail sidebar AUGMENT point), Q8 (file-detail view) |
| **WIKI-07** | Dual-syntax context_files | Q9 (InboxFrontmatter.context_files string[]; resolve at render; attach route unchanged) |
| **WIKI-08** | `.obsidian/` handling | Q10 (Project.obsidian_commit_mode field; lazy .gitignore write via Phase 12 commitAndPush; scan skip) |

</phase_requirements>

---

## Project Constraints (from STATE.md + verified code state 2026-05-26)

1. **No `"type": "module"` in `code/package.json`** (LM1) — verified absent. Phase 19 adds no package.json edits. esbuild `build:server` bundles CJS.
2. **Markdown stack already installed** — `react-markdown@^10.1.0`, `remark-gfm@^4.0.1`, `remark-breaks@^4.0.0`, `rehype-raw@^7.0.0`, `rehype-sanitize@^6.0.0`, `yaml@^2.9.0` (package.json lines 50-56). NO wikilink-specific package present → hand-roll (LM4).
3. **Phase 11 read substrate is live + verified** — `getOrFetchTree` / `getOrFetchBlob` lib-gate (`cache.ts`), `RepoCache` model, `/repo/structure` + `/repo/refresh` + `/repo/file` routes. TTL=300s, gzip>10KB, blob cap 1MB, serve-stale-on-rate-limit.
4. **Phase 17 frontmatter is live** — `code/src/lib/inbox/frontmatter.ts` exports `parseFrontmatter` (re-export), `serializeFrontmatter`, `updateFrontmatter`, `InboxFrontmatter`. `context_files?: string[]` already typed. The attach/detach route writes path strings verbatim.
5. **InboxItemDetail context_files sidebar is STUBBED** — `void owner; void name; void default_branch;` with comment "context-file open uses them in v2.2." Phase 19 lands the real render here (WIKI-06/07) — this is additive, not a rewrite.
6. **AWS Tier-0 deploy** — manual `docker push` ECR `:latest`; App Runner min=max=1 (single instance). In-process caches (like the Phase 17 search Map) are safe; the WikilinkIndex is Mongo-backed so it survives restart + would be multi-instance-safe if scaling later.
7. **AuditLog enum at 41 values** (post-Phase 17). Phase 19 may add a small number of new actions (e.g., `wikilink_index_built`, `wikilink_index_oversized`, `obsidian_gitignore_written`) — additive append-only, mirror the Phase 17 pattern. Count finalized in Plan 19-01 (estimate +3).

---

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| Wikilink tokenize (`parse.ts`) | Lib utility (pure) | — | Pure function over a markdown string; no IO. Reused by remark transformer + index builder. |
| Wikilink resolve (`resolve.ts`) | Lib utility (pure) | — | Pure function: `(target, basenameIndex) → resolved/unresolved/ambiguous`. No IO; the basename index is passed in. |
| Index build/scan (`index-builder.ts`) | Lib utility | Database (WikilinkIndex) + GitHub via cache | Reads `.md` blobs through `getOrFetchBlob` (lib-gate); writes the index doc. Pure-ish: IO confined to the cache lib + the model. |
| Index read/cache (`index-cache.ts`) | Lib utility | Database (WikilinkIndex) | Read-through: findOne by `{repo,ref}`; trigger build on miss/stale. |
| Backlinks / resolve / rebuild routes | API / Backend (route handlers) | — | `withAuth` + `validateProjectAndRepo`-style guard + lib-gate calls. No bare Octokit (LM-LIBGATE). |
| Incremental hook | API / Backend (in `/structure` + `/refresh`) | — | After the tree fetch, fire-and-await a non-fatal `ensureIndexFresh(...)` that diffs `source_sha`. Must not break the read path if it fails (best-effort, like the Phase 11 deviation audits). |
| Wikilink render (remark transformer) | Browser (React, react-markdown) | — | `MarkdownRenderer` is `'use client'`; the transformer runs client-side in the unified pipeline. Resolution data (basename index/backlinks) fetched via the resolve route or passed as props. |
| Disambiguation picker | Browser (React) | — | Modal/popover; opens on ambiguous-link click. |
| Backlinks panel | Browser (React) | Frontend Server | Mounts in InboxItemDetail sidebar + file view; fetches `/wikilinks/backlinks?path=`. |
| `.obsidian/` toggle + lazy .gitignore write | Browser (settings UI) → API → Phase 12 write substrate | Database (Project field) | Toggle flips `Project.obsidian_commit_mode`; "write to .gitignore" action uses `commitAndPush` (LM8 — user-OAuth). |

---

## Standard Stack

### Core (all already installed — ZERO new packages)

| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| `react-markdown` | `^10.1.0` | Markdown → React via unified/remark/rehype | Already in `code/package.json`; `MarkdownRenderer.tsx` is the single consumer. Phase 19 adds a remark plugin to its `remarkPlugins` array. [VERIFIED package.json:50] |
| `remark-gfm` | `^4.0.1` | GFM tables/strikethrough/autolinks | Already wired in MarkdownRenderer. [VERIFIED package.json:54] |
| `remark-breaks` | `^4.0.0` | Soft line breaks | Already wired. [VERIFIED package.json:53] |
| `rehype-raw` | `^7.0.0` | Raw HTML pass-through | Already wired (used for mention spans). [VERIFIED package.json:51] |
| `rehype-sanitize` | `^6.0.0` | XSS sanitization (with custom schema) | Already wired with `sanitizeSchema` (allows `span[style]`, `u`). Wikilink `<a data-*>` rendered via react-markdown `components`, NOT raw HTML — so no sanitize-schema change needed when using the remark-transformer approach. [VERIFIED package.json:52 + MarkdownRenderer.tsx:11-21] |
| `yaml` | `^2.9.0` | YAML frontmatter | Phase 17 frontmatter lib already uses it. context_files dual-syntax is a render-time concern; no parse change. [VERIFIED package.json:56] |
| `mongoose` | `^9.3.0` | ODM | `WikilinkIndex` model + `Project` field. [VERIFIED package.json:43] |
| `zod` | `^3.23.8` | Route payload validation | New routes validate `?path=` / `?target=` params. [VERIFIED package.json:57] |

### Supporting (already installed)

| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| `unist-util-visit` | (transitive via remark) | AST node visiting in the remark transformer | Available transitively through the remark ecosystem already installed. If a direct import is needed and it is NOT a direct dependency, that is an LM4 operator-approval gate — but the transformer can be written using the `Transformer` signature + a manual tree walk without importing `unist-util-visit`, avoiding any new direct dep. **Recommend manual walk to stay zero-new-package.** [VERIFIED: not a direct dep; transitive only] |

### Alternatives Considered

| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| Hand-rolled in-repo remark transformer | `remark-wiki-link` (npm) | Published package handles `[[...]]` + aliases out of the box BUT: (a) new dependency = LM4 operator-approval gate; (b) it pulls its own resolution config we'd have to adapt to filename-match; (c) some versions emit raw HTML requiring sanitize-schema changes. Hand-rolled = ~60 lines, zero deps, exact-fit resolution. **Recommend hand-rolled.** [VERIFIED npm exists; NOT installing per LM4] |
| Single `WikilinkIndex` doc per `{repo,ref}` | Per-source-file rows | Per-file scales to any vault but adds write churn on incremental update + a more complex reverse query. 23 Street vaults are small. **Recommend single doc + 12 MB guard** (CONTEXT OPEN-4). [ASSUMED — flagged for v2.2.X migration if a repo exceeds the guard] |
| AST-correct remark transformer (Option A) | String pre-process regex (Option B) | Option B risks mangling `[[x]]` inside code fences + needs sanitize-schema additions for injected `<a>`. Option A respects fence boundaries via the markdown AST. **Recommend A** (CONTEXT OPEN-1). [CITED: react-markdown remarkPlugins API] |
| Mongo-backed index | In-process Map index | The Phase 17 search cache uses an in-process Map (per-user, small). The wikilink index is per-repo + benefits from surviving restart + multi-instance-safety. Mongo (RepoCache-shaped) is the better fit. **Recommend Mongo.** [VERIFIED RepoCache pattern] |

**Installation:**
```bash
# NO new packages required. All deps already in code/package.json.
# Verify: grep -E '"react-markdown"|"remark-gfm"|"rehype-raw"|"rehype-sanitize"|"yaml"' code/package.json
```

**Version verification (2026-05-26):** all confirmed present in `code/package.json` lines 50-57. No `remark-wiki-link` / `wikilink` / `obsidian` packages present (intentional — hand-roll per LM4).

---

## Package Legitimacy Audit

> Phase 19 installs **zero new external packages**. All dependencies are already in `code/package.json` and shipped in production through Phases 11/12/17. The wikilink parser, resolver, remark transformer, and index builder are HAND-ROLLED in-repo. slopcheck unnecessary; this audit is a no-op.

| Package | Registry | Age | Downloads | Source Repo | Disposition |
|---------|----------|-----|-----------|-------------|-------------|
| (none) | — | — | — | — | Phase 19 adds no new packages |

**Packages flagged as suspicious:** none
**Packages removed:** none
**Operator-approval gate:** ONLY triggers if, at execute time, a plan finds the hand-rolled remark transformer infeasible and proposes `remark-wiki-link`. That would be a blocking `checkpoint:human-verify` per LM4. No plan currently requires it.

---

## Architecture Patterns

### System Architecture Diagram

```
                 ┌─────────────────────────────────────────────────────────┐
                 │ Browser (React client components)                        │
                 │                                                          │
                 │  MarkdownRenderer  ── remarkWikilink (NEW transformer) ──┐│
                 │     renders [[x]] → <a data-wikilink> (resolved/broken)  ││
                 │  DisambiguationPicker (NEW)  ← ambiguous click           ││
                 │  BacklinksPanel (NEW)  → GET /wikilinks/backlinks?path=  ││
                 │  ContextFilesPanel (NEW, dual-syntax resolve)            ││
                 │     mounted in InboxItemDetail sidebar (AUGMENT, LM5)    ││
                 │  ObsidianToggle (NEW)  → PATCH project / write .gitignore││
                 └──────────────┬───────────────────────────────────────────┘
                                │ fetch
                                ▼
       ┌──────────────────────────────────────────────────────────────┐
       │ Next.js App Router — API routes (withAuth-protected)          │
       │                                                                │
       │  /api/projects/[id]/wikilinks/backlinks  GET (?path=)         │
       │  /api/projects/[id]/wikilinks/resolve    GET (?target=)       │
       │  /api/projects/[id]/wikilinks/rebuild    POST (full rebuild)  │
       │                                                                │
       │  /repo/structure  GET ── (NEW) ensureIndexFresh() hook ───┐   │
       │  /repo/refresh    POST ── (NEW) ensureIndexFresh() hook ──┤   │
       │  All routes → code/src/lib/wikilink/* lib-gate            │   │
       └──────────────┬──────────────────────────────────────────┬┘   │
                      │                                           │    │
                      ▼                                           ▼    │
       ┌──────────────────────────────────────┐  ┌──────────────────┐ │
       │ code/src/lib/wikilink/ (NEW lib)     │  │ @/lib/github/    │ │
       │  - parse.ts   (tokenizer, pure)      │  │   cache (Phase11)│ │
       │  - resolve.ts (filename-match, pure) │  │  getOrFetchTree  │◄┘
       │  - index-builder.ts (scan + diff)    │──▶│  getOrFetchBlob  │
       │  - index-cache.ts   (read-through)   │  └──────────────────┘
       │  - remark-wikilink.ts (transformer)  │
       └──────────────┬───────────────────────┘
                      ▼
       ┌──────────────────────────────────────┐
       │ MongoDB                               │
       │  - WikilinkIndex (NEW, per {repo,ref})│
       │  - Project (+obsidian_commit_mode)    │
       │  - AuditLog (+~3 actions)             │
       └──────────────────────────────────────┘
```

### Recommended Project Structure

```
code/src/
├── lib/
│   ├── wikilink/                        # NEW lib family
│   │   ├── parse.ts                     # tokenizer (pure) — WIKI-01
│   │   ├── parse.test.ts
│   │   ├── resolve.ts                   # filename-match resolver (pure) — WIKI-02
│   │   ├── resolve.test.ts
│   │   ├── index-builder.ts             # tree scan + incremental diff — WIKI-04/05
│   │   ├── index-builder.test.ts
│   │   ├── index-cache.ts               # read-through index access — WIKI-04/05
│   │   ├── index-cache.test.ts
│   │   ├── remark-wikilink.ts           # react-markdown remark transformer — WIKI-03
│   │   └── remark-wikilink.test.ts
│   ├── github/                          # (Phase 11 — unchanged; consumed read-only)
│   │   └── cache.ts                     # getOrFetchTree / getOrFetchBlob (reused)
│   └── inbox/
│       └── frontmatter.ts               # (Phase 17 — context_files typing note only)
├── models/
│   ├── WikilinkIndex.ts                 # NEW model (per {repo,ref})
│   ├── Project.ts                       # MODIFY: + obsidian_commit_mode
│   └── AuditLog.ts                      # MODIFY: + ~3 actions
├── app/
│   └── api/projects/[id]/
│       ├── wikilinks/
│       │   ├── backlinks/route.ts       # GET ?path=  — WIKI-06
│       │   ├── resolve/route.ts         # GET ?target= — WIKI-02/03
│       │   └── rebuild/route.ts         # POST full rebuild — WIKI-05
│       ├── repo/structure/route.ts      # MODIFY: ensureIndexFresh hook — WIKI-05
│       ├── repo/refresh/route.ts        # MODIFY: ensureIndexFresh hook — WIKI-05
│       └── obsidian-mode/route.ts       # PATCH mode + POST write-gitignore — WIKI-08
├── components/
│   ├── MarkdownRenderer.tsx             # MODIFY: add remarkWikilink + components.a wikilink branch — WIKI-03
│   ├── wikilink/                        # NEW component family
│   │   ├── DisambiguationPicker.tsx     # ambiguous-link picker — WIKI-03
│   │   ├── BacklinksPanel.tsx           # "Linked from N" — WIKI-06
│   │   └── ContextFilesPanel.tsx        # dual-syntax resolved list — WIKI-07
│   ├── inbox/InboxItemDetail.tsx        # MODIFY: mount BacklinksPanel + ContextFilesPanel (AUGMENT, LM5) — WIKI-06/07
│   └── repo/<file-detail view>          # MODIFY: mount BacklinksPanel — WIKI-06
└── hooks/
    └── useWikilinkResolver.ts           # NEW: fetch + memoize basename index / resolve — WIKI-03
```

### Pattern 1: Shared tokenizer (one parser, two consumers) — WIKI-01

**What:** A single pure tokenizer `parseWikilinks(text): WikilinkToken[]` is the ONLY place `[[...]]` grammar lives. Both the remark transformer (render) and the index builder (scan) call it. Prevents render/scan drift (a link that renders but isn't indexed, or vice versa).

**Token shape:**
```typescript
// code/src/lib/wikilink/parse.ts
export interface WikilinkToken {
  raw: string;            // full matched text e.g. "[[Foo|Bar]]"
  target: string;         // "Foo"   (basename or path, pre-resolution)
  alias: string | null;   // "Bar"   (display text after |), or null
  heading: string | null; // "#H" part stripped of #, or null (OPEN-3)
  isEmbed: boolean;       // true when preceded by "!" → ![[...]] (OPEN-2)
  start: number;          // char offset in source (for context snippets)
  end: number;
}
export function parseWikilinks(text: string): WikilinkToken[];
```

**Code-fence safety:** the tokenizer itself is a regex over raw text; the REMARK consumer applies it only to `text` AST nodes (never `code`/`inlineCode` nodes), so fenced `[[x]]` is never linkified. The INDEX consumer scans raw text (indexing a `[[x]]` that lives in a code fence is harmless — it's a forward edge that simply won't render as a link; acceptable per the "index is a superset" stance, and we document it). **When to use:** every render + every scan.

### Pattern 2: react-markdown remark transformer (Option A) — WIKI-03

**What:** A hand-rolled unified/remark transformer added to `MarkdownRenderer`'s `remarkPlugins`. It walks the mdast, and for each `text` node containing `[[...]]`, splits the node into `text` + `link`-style nodes carrying `data: { hName: 'a', hProperties: { 'data-wikilink': target, 'data-resolved': ... } }`. The existing `components.a` in MarkdownRenderer is extended to detect `data-wikilink` and render the in-app link / broken style / ambiguous handler.

**When to use:** Plan 19-04. No new package (manual tree walk; do not import `unist-util-visit` to keep zero-new-dep — see Standard Stack note).

**Example skeleton (NO fenced code in PLAN action blocks — this is the research reference):**
```typescript
// code/src/lib/wikilink/remark-wikilink.ts
import type { Root, Text } from 'mdast';
import { parseWikilinks } from './parse';

// resolveFn maps a target → { kind: 'resolved'|'unresolved'|'ambiguous'; path?; paths? }
export function remarkWikilink(opts: { resolve: (target: string) => WikilinkResolution }) {
  return (tree: Root) => {
    // manual recursive walk; skip nodes of type 'code' | 'inlineCode'
    // for each Text node, parseWikilinks(node.value); if tokens, replace node
    // with interleaved text + custom link nodes (data.hName='a', hProperties).
  };
}
```

The transformer is configured per-render with a `resolve` closure built from the fetched basename index (via `useWikilinkResolver`). For `isEmbed` tokens, leave literal text (OPEN-2).

### Pattern 3: Index builder consuming the Phase 11 cache lib-gate — WIKI-04/05

**What:** `buildIndex({owner, name, ref, account, prevIndex?})` reads the tree via `getOrFetchTree` (already cached), filters `.md` blob entries (skipping `.obsidian/` per WIKI-08), and for each entry whose sha differs from `prevIndex.entrySha[path]` (or all entries if no prevIndex), reads the blob via `getOrFetchBlob`, tokenizes via `parseWikilinks`, and records forward edges `source → [targets]`. Reverse map is derived by inversion. Resolution (target → path) uses the same basename index built from the tree.

**Incremental diff:** `prevIndex.entrySha` is the `{path: sha}` map stored on the prior index doc. Only changed/added `.md` entries are re-scanned; deleted entries are dropped. The forward edges for unchanged files are carried over from `prevIndex`. **Full rebuild** = ignore prevIndex (force path / first build / `source_sha` mismatch with a corrupt index).

**Size guard (OPEN-4):** before persisting, estimate serialized size; if > ~12 MB, emit `wikilink_index_oversized` audit + store a best-effort truncated index. Mirrors RepoCache's blob-cap discipline.

### Pattern 4: Incremental hook in read path — WIKI-05

**What:** After the existing tree fetch in `/repo/structure` GET (and the refresh fetch in `/repo/refresh` POST), call `ensureIndexFresh({owner, name, ref, account, currentSha: tree.sha})` — a non-fatal, awaited call that: loads the index doc; if `index.source_sha === currentSha`, no-op; else builds incrementally (diff vs index.entrySha) and upserts. **Best-effort:** wrap in try/catch and never break the read path on index failure (mirrors the Phase 11 `emitDeviationAudits` + yml-audit best-effort discipline). The `source` enum (`cache_hit` vs `cache_miss_fetched`) is an optimization signal: a `cache_hit` with matching sha can skip the freshness check entirely.

**Hook placement:** `structure/route.ts` after line ~322 (`detectDeviations`) and `refresh/route.ts` after the `updated` computation (line ~116). Both already have `tree.sha` + `withFreshToken` + `account_id` in scope.

### Pattern 5: Filename-match resolver — WIKI-02

**What:** `buildBasenameIndex(treeEntries): Map<string, string[]>` maps lowercased basename (and lowercased full path) → candidate paths, for `.md` blobs only (skip `.obsidian/`). `resolveWikilink(target, basenameIndex): WikilinkResolution`:
- normalize target: strip `.md`, lowercase, strip `#heading` (keep separately).
- exact-path match first (`docs/foo` → `docs/foo.md`); else basename match.
- 0 candidates → `{ kind: 'unresolved' }`; 1 → `{ kind: 'resolved', path }`; >1 → `{ kind: 'ambiguous', paths }`.

### Pattern 6: Dual-syntax context_files resolution — WIKI-07

**What:** A render-time normalizer `resolveContextFile(entry, basenameIndex): { display, path|null, ambiguous? }`. If `entry` matches `^\[\[.*\]\]$`, parse via `parseWikilinks` + resolve; else treat as a literal path. `ContextFilesPanel` renders each entry: resolved → link to file view; unresolved → muted/broken; ambiguous → picker. **The Phase 17 `context_files` write path (attach/detach route) is UNCHANGED** — it still stores strings verbatim (a `[[wikilink]]` typed into the attach input round-trips as-is). EXTEND, not replace (C-43, LM5).

### Pattern 7: `.obsidian/` mode + lazy gitignore write — WIKI-08

**What:** `Project.obsidian_commit_mode: 'gitignored' | 'committed'` (default `'gitignored'`, additive mongoose field — mirrors Phase 17 `inbox_permission_mode`). A project-settings toggle (`PATCH /obsidian-mode`) flips the flag. A separate explicit action (`POST /obsidian-mode` with `action: 'write_gitignore'`) reads the repo `.gitignore` via `getOrFetchBlob`, appends `.obsidian/` if absent, and writes via Phase 12 `commitAndPush` (LM8 — user-OAuth). NO auto-commit on import (OPEN-5 — respects Phase 16 no-mutation). The wikilink scan + section builders skip any path under `.obsidian/` regardless of mode.

### Anti-Patterns to Avoid

- **String pre-process for `[[...]]`** (Option B) — mangles code-fence content + forces sanitize-schema changes. Use the remark transformer (Pattern 2).
- **Importing `unist-util-visit` as a new direct dependency** — it is only transitive. Hand-walk the tree to keep zero-new-package (LM4). If a direct import proves unavoidable, it is an operator-approval gate.
- **Re-implementing tree/blob fetch** — always go through `getOrFetchTree`/`getOrFetchBlob` (LM-LIBGATE). The index builder is a CONSUMER of the cache lib.
- **Breaking the read path on index failure** — `ensureIndexFresh` MUST be best-effort (try/catch, never throw into `/structure` or `/refresh`).
- **Replacing the Phase 17 context_files write semantics** — EXTEND only (C-43, LM5). The attach route stays byte-identical.
- **Removing or relocating existing InboxItemDetail sidebar chrome** — AUGMENT below existing elements (LM5).
- **Auto-committing `.obsidian/` to `.gitignore` on import** — lazy/opt-in only (OPEN-5).
- **Scanning `.obsidian/` for wikilinks** — skip it in the builder + resolver.
- **Per-render full tree blob re-scan in the browser** — resolution data comes from the server-built index / resolve route, not a client-side scan of every file.

---

## Don't Hand-Roll (use existing substrate)

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| GitHub tree listing | New Octokit tree call | `getOrFetchTree` (Phase 11) | TTL + 304 + rate-limit fallback already handled. |
| `.md` content read | New Octokit contents call | `getOrFetchBlob` (Phase 11) | gzip + 1MB cap + cache already handled. |
| Markdown → React | New parser | `react-markdown` v10 (`MarkdownRenderer`) + a remark plugin | Already the single render surface; AST-correct. |
| YAML frontmatter | New parser | `code/src/lib/inbox/frontmatter.ts` (Phase 17) | `parseFrontmatter` reused; context_files typing extended only. |
| `.gitignore` write | New commit path | Phase 12 `commitAndPush` (user-OAuth, LM8) | Conflict handling + audit already wired. |
| Cache TTL/index doc | New cache infra | `WikilinkIndex` model mirroring `RepoCache` | Established single-doc-per-key + TTL pattern. |
| Incremental "did content change" | New polling | `/structure` `source_sha` + `/refresh` `updated` flag | Both already computed; hook them. |

**Key insight (DO hand-roll, narrowly):** the `[[...]]` tokenizer + the remark transformer ARE hand-rolled — that is the LM4-correct choice (no fitting zero-config package; published `remark-wiki-link` is a new dep + a resolution-config mismatch). Everything else is composition over shipped substrate.

---

## Common Pitfalls

### Pitfall 1: `[[x]]` inside code fences gets linkified
**What goes wrong:** A README documenting wikilink syntax shows `[[example]]` in a code block; a naive string-replace turns it into a link.
**Why:** String pre-process (Option B) has no AST awareness.
**How to avoid:** Use the remark transformer (Pattern 2); skip `code`/`inlineCode` mdast nodes.
**Warning signs:** UAT scenario "render a doc containing fenced `[[x]]`" shows an unexpected link.

### Pitfall 2: Index staleness — a fetch path that doesn't trigger refresh
**What goes wrong:** User edits a note on github.com; team-sync's backlinks panel shows stale edges.
**Why:** The incremental hook is only on `/structure` + `/refresh`; if a code path reads blobs without passing through them, the index isn't refreshed.
**How to avoid:** Stamp `source_sha` on the index; `ensureIndexFresh` compares against `tree.sha` on every `/structure` GET (page-view) + `/refresh`. The backlinks route ALSO calls `ensureIndexFresh` before serving, so a direct backlinks fetch self-heals. Document that webhook-free freshness is bounded by the 5-min cache TTL (same contract as Phase 11 read substrate).
**Warning signs:** Backlinks count differs from the actual `[[...]]` references after a github.com edit + a refresh.

### Pitfall 3: Ambiguous link picker loops / double-resolves
**What goes wrong:** Two `Foo.md` files; clicking `[[Foo]]` opens the picker but selection doesn't navigate, or re-opens.
**Why:** The resolution state (resolved/unresolved/ambiguous) must be computed once and carried on the rendered node; the click handler must consume the `paths[]` list deterministically.
**How to avoid:** The remark transformer stamps `data-resolved="ambiguous"` + a serialized `data-paths`; `components.a` reads them and opens `DisambiguationPicker` with the exact candidate list; selection navigates directly (no re-resolve).
**Warning signs:** Picker reopens after selection.

### Pitfall 4: `![[embed]]` renders a stray `!` + a link
**What goes wrong:** `![[image]]` (embed, out of scope) parses as `!` + `[[image]]` link.
**Why:** Tokenizer ignores the leading `!`.
**How to avoid:** Tokenizer sets `isEmbed=true` when `!` immediately precedes `[[`; the renderer leaves the full `![[...]]` literal (OPEN-2). Index builder MAY still record the embed target as a forward edge (harmless) or skip it — recommend SKIP embeds in the index to keep "backlinks = link references" semantics clean.
**Warning signs:** A document with `![[x]]` shows a broken link + stray `!`.

### Pitfall 5: `WikilinkIndex` doc exceeds 16 MB
**What goes wrong:** A huge vault produces an index doc Mongo rejects.
**Why:** Single-doc-per-repo shape (OPEN-4).
**How to avoid:** ~12 MB pre-write guard → `wikilink_index_oversized` audit + truncated store + a filed v2.2.X migration trigger (per-file rows). 23 Street vaults are nowhere near this.
**Warning signs:** A `DocumentTooLarge` Mongo error on index upsert.

### Pitfall 6: Incremental hook breaks the read path
**What goes wrong:** A bug in `ensureIndexFresh` throws → `/repo/structure` 500s → the whole project page crashes.
**Why:** The hook is in the hot read path.
**How to avoid:** Wrap `ensureIndexFresh` in try/catch; log + continue. The index is a non-critical enhancement; the read path must survive its failure (mirrors Phase 11 `emitDeviationAudits` discipline).
**Warning signs:** Project page 500 correlated with index-build errors in logs.

### Pitfall 7: Re-introducing `"type": "module"` / new ESM-only dep breaks `build:server`
**What goes wrong:** esbuild CJS bundle fails (`ERR_REQUIRE_ESM`).
**Why:** react-markdown + remark are ESM; they already work in the client bundle (Next webpack), but a backend (server.ts/esbuild) import of an ESM-only module would break.
**How to avoid:** The wikilink tokenizer/resolver/index-builder are framework-agnostic TS usable on the server; the remark transformer + react-markdown wiring stay CLIENT-side (`MarkdownRenderer` is `'use client'`). The server-side index builder uses `parseWikilinks` (plain TS, no remark import) — so no ESM-only import reaches the esbuild bundle. Keep `parse.ts`/`resolve.ts`/`index-builder.ts` import-clean (no `react-markdown`/remark imports). LM1 holds. [VERIFIED: build:server externals in package.json:8]
**Warning signs:** `npm run build:server` fails after adding a remark import to a server-reachable module.

---

## Code Examples

### Operation 1: tokenize (shared) — WIKI-01

```typescript
// code/src/lib/wikilink/parse.ts (server-safe; no react-markdown import)
const WIKILINK_RE = /(!?)\[\[([^\]|#]+)(#[^\]|]+)?(\|[^\]]+)?\]\]/g;

export function parseWikilinks(text: string): WikilinkToken[] {
  const out: WikilinkToken[] = [];
  for (const m of text.matchAll(WIKILINK_RE)) {
    out.push({
      raw: m[0],
      target: m[2].trim(),
      heading: m[3] ? m[3].slice(1).trim() : null,
      alias: m[4] ? m[4].slice(1).trim() : null,
      isEmbed: m[1] === '!',
      start: m.index!,
      end: m.index! + m[0].length,
    });
  }
  return out;
}
```

### Operation 2: resolve (filename-match) — WIKI-02

```typescript
// code/src/lib/wikilink/resolve.ts (pure, server-safe)
export function buildBasenameIndex(mdPaths: string[]): Map<string, string[]> {
  const idx = new Map<string, string[]>();
  for (const p of mdPaths) {
    const base = p.split('/').pop()!.replace(/\.md$/i, '').toLowerCase();
    (idx.get(base) ?? idx.set(base, []).get(base)!).push(p);
    idx.set(p.toLowerCase().replace(/\.md$/i, ''), [p]); // exact-path key
  }
  return idx;
}
export function resolveWikilink(target: string, idx: Map<string, string[]>): WikilinkResolution {
  const key = target.replace(/\.md$/i, '').toLowerCase();
  const cands = idx.get(key) ?? [];
  if (cands.length === 0) return { kind: 'unresolved' };
  if (cands.length === 1) return { kind: 'resolved', path: cands[0] };
  return { kind: 'ambiguous', paths: cands };
}
```

### Operation 3: incremental build hook (best-effort) — WIKI-05

```typescript
// in code/src/app/api/projects/[id]/repo/structure/route.ts, after detectDeviations:
try {
  await ensureIndexFresh({
    owner, name, ref: default_branch, account: user, currentSha: tree.sha,
  });
} catch (e) {
  console.error('[19] wikilink index refresh failed (non-fatal)', e);
}
```

---

## Open Questions for Planner (RESOLVED 2026-05-26 in plans 19-01 / 19-02 / 19-03 / 19-04 / 19-05)

| ID | Question | Resolution | Owning plan |
|----|----------|------------|-------------|
| OPEN-1 | Render integration mechanism | Hand-rolled remark transformer (Option A); shared tokenizer | 19-04 |
| OPEN-2 | `![[embed]]` handling | Tokenizer flags `isEmbed`; renderer leaves literal; index skips embeds | 19-01 (parse), 19-04 (render) |
| OPEN-3 | `[[note#heading]]` | Filename-level resolve; anchor best-effort on navigation | 19-01 (parse), 19-04 (render) |
| OPEN-4 | Index storage shape | Single `WikilinkIndex` doc per `{repo,ref}` + 12 MB guard | 19-01 (model), 19-02 (guard) |
| OPEN-5 | `.obsidian/` gitignore timing | Lazy/opt-in via settings action (no auto-commit on import) | 19-05 |
| OPEN-6 | Backlinks + context_files UI placement | Below EstimatePicker/SubIssueRollup in InboxItemDetail sidebar (AUGMENT) | 19-05 |

---

## Metadata

**Files read in full this session (verification basis):**
- `code/package.json` (dependency check — markdown stack present; no wikilink lib)
- `code/src/components/MarkdownRenderer.tsx` (react-markdown v10 + remark/rehype wiring; `components.a` extension point; sanitizeSchema)
- `code/src/lib/parseMarkdown.ts` (separate heading-section parser — NOT the wikilink target; confirms `parseMarkdown` is unrelated to `[[...]]`)
- `code/src/lib/inbox/frontmatter.ts` (Phase 17 — `InboxFrontmatter.context_files: string[]`; serialize/update)
- `code/src/models/RepoCache.ts` (cache model shape to mirror for WikilinkIndex)
- `code/src/lib/github/cache.ts` lines 1-120 (getOrFetchTree/getOrFetchBlob contract + TTL/304/rate-limit + source enum)
- `code/src/app/api/projects/[id]/repo/structure/route.ts` (read substrate; tree.sha + source; hook point after detectDeviations)
- `code/src/app/api/projects/[id]/repo/refresh/route.ts` (prior-sha peek + `updated` flag; hook point)
- `code/src/app/api/projects/[id]/repo/file/route.ts` (single-blob read contract; allowlist guard)
- `code/src/components/inbox/InboxItemDetail.tsx` lines 1-208 (stubbed context_files sidebar; AUGMENT point per LM5)
- `code/src/app/api/projects/[id]/inbox/[issueNumber]/context-files/route.ts` (Phase 17 attach/detach write semantics — preserved)
- `code/src/models/Project.ts` lines 32-151 (interface + schema; `inbox_permission_mode` precedent for the additive `obsidian_commit_mode` field)

**Key confirmations:**
- ✅ `react-markdown` v10 + remark/rehype already installed — wikilink render is a remark plugin, zero new package.
- ✅ NO wikilink/obsidian/remark-wiki-link package present — hand-roll per LM4.
- ✅ `getOrFetchTree`/`getOrFetchBlob` give a fully cached scan source.
- ✅ `/structure` (`source_sha`) + `/refresh` (`updated`) provide the incremental-refresh signal.
- ✅ Phase 17 `context_files: string[]` extends to dual-syntax with zero schema migration.
- ✅ `inbox_permission_mode` additive-field precedent → `obsidian_commit_mode` follows identically.

**Research date:** 2026-05-26
