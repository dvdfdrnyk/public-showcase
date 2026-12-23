---
phase: 19-pc06-wikilinks-backlinks
plan: FOLLOWUP-render-wiring
subsystem: wikilinks
tags: [wikilink, render-wiring, markdown-renderer, obsidian-mode, project-settings, repo-view, follow-up, v2.1]
dependency_graph:
  requires:
    - "MarkdownRenderer resolveWikilink + onWikilinkNavigate props (19-04 code/src/components/MarkdownRenderer.tsx)"
    - "useWikilinkResolver(project_id) sync resolver hook (19-05 code/src/hooks/useWikilinkResolver.ts)"
    - "GET /wikilinks/resolve route (19-03)"
    - "ObsidianModeToggle component (19-05 code/src/components/wikilink/ObsidianModeToggle.tsx)"
    - "PATCH/POST /obsidian-mode route (19-05)"
    - "ProjectRepoView read-substrate file views — README overview + docs accordion (Phase 11)"
    - "useFilePermissions canPush gate (Phase 12)"
    - "Project.obsidian_commit_mode model field, default 'gitignored' (19-01)"
  provides:
    - "Live [[wikilink]] rendering in repo .md file views (README overview + docs accordion) — WIKI-03 user-reachable"
    - "Host/owner-gated ObsidianModeToggle mounted in the repo-view header — WIKI-08 user-reachable"
    - "ProjectListItem.obsidian_commit_mode optional field (wire-level)"
  affects:
    - "Any future in-app file-view deep-link replaces the github.com blob navigate target (v2.2)"
tech-stack:
  added: []
  patterns:
    - "Resolver wired at the ProjectRepoView orchestrator level + threaded through SectionRenderer -> OverviewSection / DocsAccordionInner -> DocsAccordionRow to each MarkdownRenderer (additive props, no component rewrite)"
    - "onWikilinkNavigate opens the canonical github.com blob URL in a new tab (window.open noopener,noreferrer) — matches the 19-05 ContextFilesPanel file-open precedent"
    - "ObsidianModeToggle gated on canPush (repo write access) — same trust boundary the /obsidian-mode POST enforces server-side; consistent with the [+ New file] button gating"
    - "obsidian_commit_mode plumbed server doc (lean, no projection) -> ProjectListItem -> ProjectDetailClient -> ProjectRepoView, defaulted to 'gitignored' at point of use (back-compat, LM5)"
key-files:
  created: []
  modified:
    - code/src/components/repo/ProjectRepoView.tsx
    - code/src/components/ProjectDetailClient.tsx
    - code/src/types/project.ts
decisions:
  - "Gap 1 wired ENTIRELY inside ProjectRepoView (not ProjectDetailClient): ProjectRepoView already owns project_id/owner/name/default_branch and renders the two .md MarkdownRenderers (README OverviewSection + docs DocsAccordionRow). Mounting useWikilinkResolver there + threading resolveWikilink/onWikilinkNavigate through SectionRenderer keeps the change scoped to the repo view and avoids touching the ProjectDetailClient render tree for the rendering concern."
  - "onWikilinkNavigate opens https://github.com/{owner}/{name}/blob/{default_branch||HEAD}/{path} in a new tab — reuses the 19-05 github.com-blob precedent (in-app file-view deep-link deferred to v2.2; ProjectRepoView has no single-file in-app deep-link API yet)."
  - "ObsidianModeToggle host/owner gate = canPush (GitHub repo write access). The /obsidian-mode POST already enforces repo-write via validateProjectAndRepo, so canPush is the matching client-side gate and mirrors how the [+ New file] write affordance is gated. Mounted in the repo-view header inside a bordered settings row."
  - "obsidian_commit_mode added as an OPTIONAL field on ProjectListItem + an OPTIONAL prop on ProjectRepoView, defaulted to 'gitignored' (the Project model default) at the destructure — docs/callers predating the field stay back-compatible (LM5). The GET /api/projects/[id] route returns the full lean doc with no projection, so the value reaches the client unchanged."
metrics:
  duration: ~20m
  completed: 2026-05-26
  tasks: 2
  files: 3
---

# Phase 19 Follow-up: Wikilink Render Wiring Summary

Wired the two built-but-unmounted Phase 19 surfaces into the live UI: `[[wikilinks]]` now render as resolved/unresolved/ambiguous links (not plain text) in repo `.md` file views (README overview + docs accordion) via `useWikilinkResolver` feeding `MarkdownRenderer.resolveWikilink`/`onWikilinkNavigate` (WIKI-03), and `ObsidianModeToggle` is now mounted host/owner-gated in the repo-view header (WIKI-08). Additive only — no component rewrites, zero new packages, tsc + build:server green.

## What Was Built

- **`code/src/components/repo/ProjectRepoView.tsx`** (modified, additive):
  - Imports `useWikilinkResolver` + `ObsidianModeToggle` + the `WikilinkResolution` type.
  - Mounts `useWikilinkResolver(project_id)` at the orchestrator level and defines `handleWikilinkNavigate(path)` — opens the canonical `github.com/{owner}/{name}/blob/{default_branch||HEAD}/{path}` URL in a new tab (`window.open(..., '_blank', 'noopener,noreferrer')`).
  - Threads `resolveWikilink` + `onWikilinkNavigate` through `SectionRenderer` → the `overview` branch (`OverviewSection`, README) and the `docs_accordion` branch (`DocsAccordionInner` → `DocsAccordionRow`), and into each of the three `MarkdownRenderer` call sites (README, docs accordion expanded body). `[[links]]` in those `.md` bodies now resolve (resolved → in-app `<a>` navigate; unresolved → muted; ambiguous → picker — all behavior owned by the consumed 19-04 MarkdownRenderer; this plan only supplies the resolver props).
  - Adds an optional `obsidian_commit_mode?: 'gitignored' | 'committed'` prop (defaulted to `'gitignored'`) and mounts `<ObsidianModeToggle project_id mode={obsidian_commit_mode} />` in a bordered settings row in the header, gated on `canPush` (repo write access — same boundary the `/obsidian-mode` POST enforces, consistent with the `[+ New file]` gating).
- **`code/src/components/ProjectDetailClient.tsx`** (modified, 1 line + comment): passes `obsidian_commit_mode={project.obsidian_commit_mode}` to its existing `<ProjectRepoView>` usage. No other change — the existing repo-tab render tree, chrome, tabs, and all other surfaces are byte-untouched (LM5).
- **`code/src/types/project.ts`** (modified): adds the optional `obsidian_commit_mode?: 'gitignored' | 'committed'` field to `ProjectListItem` (additive, defaulted at point of use; the Project model already defaults it server-side, and GET `/api/projects/[id]` returns the full lean doc with no projection so it reaches the client).

## Verification Against Success Criteria

- [x] ProjectRepoView passes `resolveWikilink` + `onWikilinkNavigate` to MarkdownRenderer; `[[links]]` in repo `.md` files (README + docs) render resolved/unresolved/ambiguous, not plain text (16 `resolveWikilink` occurrences in ProjectRepoView).
- [x] ObsidianModeToggle mounted in project settings (repo-view header), host/owner-gated on `canPush` (3 `ObsidianModeToggle` occurrences: import + JSX + comment).
- [x] LM1 clean (`grep '"type": *"module"' package.json` → 0); LM4 clean (`git status --short package.json package-lock.json` → empty, no dep change); LM5 clean (ProjectRepoView + ProjectDetailClient existing content preserved — additive props/rows only, no removals).
- [x] `node node_modules/typescript/bin/tsc --noEmit` → **exit 0**.
- [x] `npm run build:server` → **exit 0** (5.1 MB, ESM render pipeline stays client-side).
- [x] Existing tests pass — `src/components/repo` + `src/components/ProjectDetailClient`: **24 passed** (7 files passed, 4 skipped, 57 todo); `src/components/wikilink` + `src/hooks/useWikilinkResolver` + `src/lib/wikilink`: **40 passed**.
- [x] SUMMARY committed; no STATE.md / ROADMAP.md / REQUIREMENTS.md edits.

## Threat Model Compliance

- **T-19-11 (XSS):** No change to the MarkdownRenderer sanitize path — this plan only supplies the resolver/navigate props the 19-04 component already vets; anchors remain React-escaped with `data-*` attrs only.
- **T-19-13 (unresolved spoof):** Unchanged — unresolved links render muted/non-navigating per the consumed MarkdownRenderer branch.
- **T-19-15 (EoP, cross-project write):** `ObsidianModeToggle` is gated client-side on `canPush`, and its `/obsidian-mode` route still enforces `validateProjectAndRepo` server-side (the client gate is defense-in-depth, not the authority).
- **T-19-SC (npm installs):** Zero new packages.

## Deviations from Plan

- **[Rule 3 — Blocking] Worktree had no `code/node_modules`.** Created a filesystem junction `code/node_modules → <main>/code/node_modules` via PowerShell `New-Item -ItemType Junction` (gitignored, not committed) so tsc/vitest/esbuild resolve. No npm install, no package.json change (consistent with the 19-04/19-05 SUMMARYs).
- **[Rule 3 — Blocking] No `npm run typecheck` script.** `code/package.json` defines no `typecheck` script; ran `node node_modules/typescript/bin/tsc --noEmit` (exit 0) directly. Verification-command substitution only; no source impact.
- **[Scope note] Gap 1 required no ProjectDetailClient change.** ProjectRepoView already renders the README + docs MarkdownRenderers and owns all context the resolver needs, so the rendering wiring is fully contained there. ProjectDetailClient was touched ONLY to thread `obsidian_commit_mode` (one prop) for Gap 2.

No bugs found, no missing critical functionality, no architectural changes, no new packages.

## Commits

- `a4be21f` feat(wikilink-wiring): wire MarkdownRenderer wikilink resolver + mount ObsidianModeToggle in repo view

## Self-Check: PASSED

- `code/src/components/repo/ProjectRepoView.tsx` — FOUND (modified, committed in a4be21f)
- `code/src/components/ProjectDetailClient.tsx` — FOUND (modified, committed in a4be21f)
- `code/src/types/project.ts` — FOUND (modified, committed in a4be21f)
- `.planning/phases/19-pc06-wikilinks-backlinks/19-FOLLOWUP-render-wiring-SUMMARY.md` — FOUND (this file)
- Commit `a4be21f` — FOUND in git log
