---
created: 2026-07-06T15:00:00.000Z
title: New-file in nested folders (repo workbench) — per-folder button + subpath typing
area: ux
files:
  - code/src/components/repo/NewFileModal.tsx
  - code/src/components/repo/CodeFileTree.tsx
  - code/src/components/repo/RepoWorkbench.tsx
---

## Problem

The repo workbench can only create a new file at a **section root** (`apps/`,
`hooks/`, …). `NewFileModal` enforces D-16 rule #1 — *"Filename cannot contain
path separators"* — and `RepoWorkbench.openNewFile` passes only the section's
root path as the prefix. So a file in `apps/api/tools/` is unreachable.

Surfaced during the 2026-07-03 layout-reorg visual sweep (2026-07-06).

## Solution — user chose BOTH

1. **Per-folder "New file" affordance**: add a hover new-file button on each
   folder row in `CodeFileTree` (VSCode-style), passing that folder's path as
   the prefix. Reaches any folder that already exists in the tree.
2. **Allow subpaths in the modal**: relax the D-16 no-`/` rule so the user can
   type `api/tools/foo.md` from a section's New-file button; nested folders are
   created implicitly on write (git creates the path). Keep duplicate-checking +
   the live "Will be created as:" preview working with subpaths, and validate
   against `..`/leading-slash/empty-segment path traversal.

Together: target existing folders via (1), create brand-new nested folders via (2).

## Notes

- Deferred out of v2.0.3 (the reorg tag) — it's a usability gap, not a reorg
  regression. v2.0.4+.
- Update `validateNewFilename` + its tests (the no-`/` rule is directly tested).
- The write API (`POST /api/projects/[id]/repo/file/write`) already takes a full
  path, so the server side likely needs no change — verify.

## Origin

2026-07-06 sweep; user explicitly chose the "Both" approach.
