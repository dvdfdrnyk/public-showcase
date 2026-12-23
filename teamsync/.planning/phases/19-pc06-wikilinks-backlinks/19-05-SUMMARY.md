---
phase: 19-pc06-wikilinks-backlinks
plan: 05
subsystem: wikilinks
tags: [wikilink, backlinks, context-files, dual-syntax, resolver-hook, inbox-augment, obsidian-mode, gitignore, lib-gate, withFreshToken, client-hook]
dependency_graph:
  requires:
    - "GET /wikilinks/backlinks + GET /wikilinks/resolve routes (19-03)"
    - "validateProjectAndRepo + mapWikilinkError (19-03 wikilinks/_shared.ts)"
    - "MarkdownRenderer resolveWikilink/onWikilinkNavigate props + DisambiguationPicker (19-04)"
    - "parseWikilinks tokenizer + WikilinkResolution type (19-01)"
    - "commitAndPush + makeGitHubClient + RemoteDivergedError (Phase 12 github/write.ts)"
    - "getOrFetchBlob (Phase 11 github/cache.ts) + NotFoundError (github/client.ts)"
    - "Project.obsidian_commit_mode field + obsidian_gitignore_written audit action (19-01)"
  provides:
    - "useWikilinkResolver(project_id) → { resolve, prewarm, ready } client hook"
    - "BacklinksPanel (WIKI-06 'Linked from N') + ContextFilesPanel (WIKI-07 dual-syntax)"
    - "ObsidianModeToggle (WIKI-08 project-settings control)"
    - "PATCH /obsidian-mode (set mode) + POST {action:'write_gitignore'} (lazy opt-in write, OPEN-5)"
    - "InboxItemDetail AUGMENTED with both panels + handleOpenFile"
  affects:
    - "Project-settings host UI (future) mounts ObsidianModeToggle"
    - "Any MarkdownRenderer caller can feed useWikilinkResolver().resolve for live [[...]] rendering"
tech-stack:
  added: []
  patterns:
    - "Synchronous resolve() over a lazy per-target memo Map + version-bump re-render (bridges async /resolve to MarkdownRenderer's sync contract)"
    - "prewarm(targets) batch-resolve deduped against the lazy path (shared inFlight set)"
    - "InboxItemDetail AUGMENT — inline context-files <ul> swapped for ContextFilesPanel (same string[], dual-syntax); BacklinksPanel additive below existing chrome (LM5)"
    - "Lazy opt-in .gitignore write — explicit POST action ONLY, idempotent, commitAndPush user-OAuth via withFreshToken (OPEN-5 / LM8)"
key-files:
  created:
    - code/src/hooks/useWikilinkResolver.ts
    - code/src/components/wikilink/BacklinksPanel.tsx
    - code/src/components/wikilink/ContextFilesPanel.tsx
    - code/src/components/wikilink/ObsidianModeToggle.tsx
    - code/src/app/api/projects/[id]/obsidian-mode/route.ts
  modified:
    - code/src/components/inbox/InboxItemDetail.tsx
decisions:
  - "useWikilinkResolver strategy: per-target lazy resolve + memo Map; resolve(target) is synchronous (Map lookup), returns provisional {kind:'unresolved'} on a cold miss while a deduped background fetch to GET /wikilinks/resolve populates the memo + bumps a version counter to re-render. prewarm(targets) batch-resolves up-front. Chosen over a bulk-basename pre-fetch because the locked 19-03 surface only exposes a per-target /resolve route."
  - "Backlinks-key mapping in InboxItemDetail: an Issue is not a .md tree file, so backlinks are keyed per attached context file. Render one BacklinksPanel per context_files entry that maps to a concrete .md path — literal .md paths verbatim; [[wikilink]] entries contribute their target (suffixed .md if bare). Non-.md literal attachments are excluded (backlinks only exist between .md notes). Deduped via a Set."
  - "File-open behavior (handleOpenFile): opens the canonical github.com blob URL (https://github.com/{owner}/{name}/blob/{default_branch}/{path}) in a new tab. The in-app file-view deep-link is a v2.2 nicety; this consumes the previously-stubbed owner/name/default_branch props (void lines removed)."
  - "MarkdownRenderer resolver wiring SKIPPED in InboxItemDetail: the issue body renders via CodeMirror (edit mode) only — there is no rendered-markdown preview in this component, so resolveWikilink has no MarkdownRenderer to feed here. The resolver hook is consumed by ContextFilesPanel instead. Documented per plan Task 2."
  - "obsidian-mode POST reuses the wikilinks _shared validateProjectAndRepo guard (v2-mode + token + repo-access) so the write inherits the same trust boundary (T-19-15); PATCH requires only project existence (settings preference, no write)."
metrics:
  duration: ~25m
  completed: 2026-05-26
  tasks: 3
  files: 6
---

# Phase 19 Plan 05: PC-06 Wikilink User Surfaces Summary

The user-facing layer (WIKI-06/07/08) that consumes the 19-03 routes + 19-04 renderer: a `useWikilinkResolver` client hook bridging the async `/resolve` route to the synchronous resolver contract, a "Linked from N" `BacklinksPanel`, a dual-syntax `ContextFilesPanel` (path OR `[[wikilink]]`), an `InboxItemDetail` augmentation that mounts both panels below the existing Estimate/Sub-issue chrome (no removals — LM5), and an `obsidian-mode` route + `ObsidianModeToggle` with a lazy opt-in `.gitignore` write (OPEN-5). Final code plan of Phase 19. Zero new packages; tsc + build:server green.

## What Was Built

- **`useWikilinkResolver.ts`** — `useWikilinkResolver(project_id)` → `{ resolve, prewarm, ready }`. `resolve(target)` is the SYNCHRONOUS closure `MarkdownRenderer` + the panels require: it does a Map lookup, returning a provisional `{kind:'unresolved'}` on a cold miss while kicking off a deduped background `GET /wikilinks/resolve?target=` that populates the memo and bumps a version counter (forcing a re-render so the next `resolve` returns the real `WikilinkResolution`). `prewarm(targets)` batch-resolves up-front (shared `inFlight` dedup set). Cache resets on `project_id` change. Strategy documented in the file header.
- **`BacklinksPanel.tsx`** (`'use client'`, default export) — props `{ project_id, path, onOpenFile? }`. Fetches `/wikilinks/backlinks?path=`, renders `Linked from {N}` header + a clickable list of `source_path` rows; loading skeleton, empty state `No backlinks`, error state. Dark palette S10.
- **`ContextFilesPanel.tsx`** (`'use client'`, default export) — props `{ project_id, contextFiles, onOpenFile? }`. Dual-syntax (C-43 EXTEND): a plain-path entry → in-app link; a `^\[\[...\]\]$` entry → `parseWikilinks` + `useWikilinkResolver().resolve` → resolved (link) / unresolved (muted dashed, non-navigating, T-19-13) / ambiguous (opens the shared `DisambiguationPicker`; selection navigates directly). Prewarms the document's targets so the first resolved paint is correct.
- **`InboxItemDetail.tsx`** (AUGMENT) — the previously-stubbed `void owner/name/default_branch` lines are replaced by a real `handleOpenFile` (github.com blob URL). The inline context-files `<ul>` is swapped for `<ContextFilesPanel>` (same `context_files` string[], now dual-syntax). One `<BacklinksPanel>` per resolved `.md` context file is rendered BELOW EstimatePicker + SubIssueRollup (OPEN-6 order). No existing sidebar element, button, or the attach/detach surface was removed or moved (LM5).
- **`obsidian-mode/route.ts`** — `PATCH` (zod `{mode}`) sets `Project.obsidian_commit_mode` via `updateOne` (404 on no match). `POST` (zod `{action:'write_gitignore'}`) guards via the wikilinks `_shared` `validateProjectAndRepo`, reads `.gitignore` (missing → empty), idempotently appends `.obsidian/` (returns `{written:false, reason:'already_present'}` if already ignored — T-19-14), commits via `commitAndPush` (user-OAuth, `withFreshToken` — LM8), emits `obsidian_gitignore_written`. `RemoteDivergedError → 409`, else `mapWikilinkError`. NO auto-commit anywhere (OPEN-5). No bare Octokit (`makeGitHubClient`).
- **`ObsidianModeToggle.tsx`** (`'use client'`, default export) — props `{ project_id, mode, onChange? }`. A `gitignored ⇄ committed` toggle (PATCH) + a separate explicit "Write .obsidian/ to .gitignore" button (POST) surfacing the `{written | reason}` result as a status line. Self-contained for a project-settings host.

## Decisions Documented (per plan `<output>`)

- **useWikilinkResolver strategy:** per-target lazy resolve + memo Map with provisional `unresolved` + re-render on landing; `prewarm` for batch. (Bulk-basename pre-fetch rejected — 19-03 only exposes per-target `/resolve`.)
- **Backlinks-key mapping:** one `BacklinksPanel` per attached context file that maps to a concrete `.md` path (literal `.md` verbatim; `[[wikilink]]` target → `.md`-suffixed if bare; non-`.md` literals excluded; deduped). An Issue is not a tree `.md` file, so backlinks are keyed by its attached notes.
- **File-open behavior:** `handleOpenFile` opens the canonical github.com blob URL in a new tab (in-app deep-link deferred to v2.2). Consumes the previously-stubbed props.
- **MarkdownRenderer resolver wiring:** SKIPPED in InboxItemDetail — the issue body is CodeMirror-only (no rendered-markdown preview), so there is no MarkdownRenderer to feed; the resolver hook drives ContextFilesPanel instead.

## Verification Against Success Criteria

- [x] `useWikilinkResolver` hook + `BacklinksPanel` + dual-syntax `ContextFilesPanel` + `ObsidianModeToggle` + `obsidian-mode/route.ts` shipped
- [x] InboxItemDetail mounts both panels (existing content preserved — LM5 greps below)
- [x] Resolver hook feeds the resolve closure into ContextFilesPanel (live `[[...]]` resolution); MarkdownRenderer wiring N/A in this component (CodeMirror-only body, documented)
- [x] LM1/LM4 clean — no `code/package.json` or `package-lock.json` change (`git diff --name-only HEAD~3 HEAD` shows only the 6 plan files); zero new packages
- [x] LM8 — `withFreshToken` wraps both the `getOrFetchBlob` read and the `commitAndPush` write in the obsidian route (`grep -c withFreshToken` == 4)
- [x] LM5 — `EstimatePicker` (4), `SubIssueRollup` (4), `ContextFilesPanel` (3), `BacklinksPanel` (5) present in InboxItemDetail; `void owner` == 0 (stub consumed)
- [x] No bare Octokit in obsidian-mode route (`grep -rcE 'new Octokit|octokit.request'` == 0)
- [x] tsc exit 0; build:server exit 0; existing inbox component tests 25/25 pass (non-regression)
- [x] No STATE.md / ROADMAP.md / REQUIREMENTS.md edits

## LM5 Chrome-Preservation Grep Confirmations (InboxItemDetail.tsx)

```
ContextFilesPanel: 3
BacklinksPanel:    5
EstimatePicker:    4   (still present — not removed/moved)
SubIssueRollup:    4   (still present — not removed/moved)
void owner:        0   (stub consumed via handleOpenFile)
```

Save / Close Issue / Reopen buttons + the close-issue modal (actual_time pre-fill) + the body CodeMirror editor are all untouched (the edit replaced ONLY the inline context-files `<ul>` and added two additive panels at the sidebar bottom).

## Threat Model Compliance

- **T-19-14 (Tampering, obsidian write):** idempotent (`alreadyIgnoresObsidian` checks both `.obsidian/` and `.obsidian`); user-OAuth authorship; `RemoteDivergedError → 409`; explicit-action-only (no surprise commit, OPEN-5).
- **T-19-15 (EoP, cross-project write):** POST runs `validateProjectAndRepo` (withAuth + project existence + v2-mode + repo-access) before any read/write.
- **T-19-13 (Spoofing, unresolved link):** ContextFilesPanel renders unresolved entries as muted, non-navigating `<span>` (dashed underline).
- **T-19-16 (Info disclosure, backlink paths):** accepted — paths are repo-relative and the route's 19-03 guard already enforces repo access.
- **T-19-SC (npm installs):** zero new packages.

## Deviations from Plan

- **[Rule 3 — Blocking] No `npm run typecheck` script.** `code/package.json` defines `test`/`test:run`/`build:server` but no `typecheck` (consistent with 19-03/19-04 SUMMARYs). Ran `node node_modules/typescript/bin/tsc --noEmit` (exit 0) directly. Verification-command substitution only; no source impact.
- **[Rule 3 — Blocking] Worktree had no `code/node_modules`.** Created a filesystem junction `code/node_modules → <main>/code/node_modules` (gitignored, not committed) so tsc/vitest/esbuild resolve. No npm install, no package.json change.
- **[Plan-directed] MarkdownRenderer resolver not wired in InboxItemDetail.** The plan Task 2 says "If the body uses CodeMirror only (edit mode) and has no rendered-markdown preview, skip — note it." InboxItemDetail's body IS CodeMirror-only, so the `resolveWikilink` prop has no MarkdownRenderer to feed here. Noted, not a deviation in the bug/missing-functionality sense — the resolver hook still drives ContextFilesPanel's live resolution.

No bugs found, no missing critical functionality, no architectural changes, no new packages.

## Commits

- `1cc9aa2` feat(19-05): useWikilinkResolver hook + BacklinksPanel + dual-syntax ContextFilesPanel
- `f3bf1df` feat(19-05): mount ContextFilesPanel + BacklinksPanel in InboxItemDetail (AUGMENT)
- `22664a1` feat(19-05): obsidian-mode route (PATCH mode + POST write-gitignore) + ObsidianModeToggle

## Self-Check: PASSED
