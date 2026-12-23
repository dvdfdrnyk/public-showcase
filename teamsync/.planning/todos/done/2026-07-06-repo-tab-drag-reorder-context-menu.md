---
created: 2026-07-06T16:00:00.000Z
title: Repo workbench open-file tabs — drag-reorder + right-click context menu (MCA-parser parity)
area: ux
files:
  - code/src/components/repo/RepoWorkbench.tsx
---

## Problem

The repo workbench's open-file tab strip supports open / close / activate /
overflow-scroll / README-default, but **not** drag-to-reorder or a right-click
context menu — you can't rearrange or act on tabs like in the 23-street mca-parser
`EntityTabs`. Surfaced during the 2026-07-06 in-app-nav eyeball.

This is a **deliberate omission** from the 2026-07-03 workbench reorg, not a
regression — see the `RepoWorkbench.tsx` header comment ("Omitted … drag-reorder,
pin/unpin, right-click context menu, '+' open picker, and the overflow chevron
dropdown") and HANDOFF.json item #2 ("DECIDE: add any omitted MCA tab features").

## Solution

Add MCA-parser tab parity to the open-files strip:
1. **Drag-reorder** the open tabs (reorder `openDocs` on drop).
2. **Right-click context menu** on a tab — e.g. Close, Close others, Close all,
   Close to the right (and optionally Copy path / Reveal in explorer).
3. (Optional / decide) pin/unpin, a "+" open picker, and the overflow chevron
   dropdown — the other documented omissions.

Reference: 23-street `4. Code/mca-parser/frontend/src/EntityTabs.tsx` (open-items
strip) + `EntityFrame.tsx` (shell) — the original pattern RepoWorkbench adapted.

## Notes

- v2.0.4+ enhancement; the in-app tab UX works today without it.
- Keep the current hardcoded-hex palette + inline-style approach RepoWorkbench uses.

## Origin

2026-07-06 resume-work sweep — in-app wikilink-nav eyeball.
