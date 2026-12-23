---
title: "Redesign the REPO file viewer to showcase files (not a long text column)"
created: 2026-07-01
target_milestone: "v2.x polish"
priority: medium
source: "2026-07-01 pre-deploy run-through — user note: the file viewer returns content correctly but presents it as one long undifferentiated column of text; it needs to showcase files better."
related:
  - code/src/components/repo/ProjectRepoView.tsx (REPO tab file browser + viewer host)
  - code/src/components/repo/CodeFileEditor.tsx (CodeMirror mount)
  - code/src/app/api/projects/[id]/repo/file/route.ts (GET file content — verified working: returns { content, sha, size, ... })
---

# Redesign the REPO file viewer to showcase files

## Context

During the 2026-07-01 pre-deploy run-through, the `/repo/file` endpoint was confirmed to return
file content correctly (`{ content, sha, size, fetched_at, truncated, source, rate_limit }`). The
data path is sound. The **presentation** is the gap: the viewer currently renders the file as a
single long column of text, which doesn't showcase the content well — especially for the markdown
vaults and code files team-sync is built around.

This is a **presentation/UX** task, not a data-fetching one. The endpoint and the de-loopback #2
`getRepoStructure` path are already verified.

## Work (to be scoped)

Improve how a selected repo file is displayed. Candidate directions (decide during design):

- **Markdown files:** render as formatted markdown (the app already has `MarkdownRenderer` +
  rehype-sanitize + wikilink support) with a raw/rendered toggle, rather than raw source in a
  column. Wire in the existing wikilink backlinks/resolve surfaces where relevant.
- **Code files:** proper CodeMirror read view with syntax highlighting by language (the
  `@codemirror/lang-*` packages are already installed), line numbers, and horizontal scroll for long
  lines instead of wrapping into a tall column.
- **Chrome:** file path breadcrumb, size/last-fetched metadata, "open on GitHub" link, copy button,
  and sensible max-width / reading measure so prose files aren't full-bleed.
- **Large/truncated files:** honor the `truncated` flag with a clear notice.

## Out of scope

- Editing/commit flow (already exists via `CodeFileEditor` / `repo/file/write`).
- The file *tree* / structure browser (works; de-loopback #2 verified).

## Acceptance for closure

- Selecting a markdown file shows rendered markdown (with a raw toggle); selecting a code file shows
  syntax-highlighted, line-numbered content that scrolls horizontally rather than forming one tall
  column.
- File chrome (path, size, open-on-GitHub) present; truncated files flagged.
- This todo file is moved to `.planning/todos/done/`.

## Tags

`ui` `repo` `file-viewer` `codemirror` `phase-11` `v2.x`
