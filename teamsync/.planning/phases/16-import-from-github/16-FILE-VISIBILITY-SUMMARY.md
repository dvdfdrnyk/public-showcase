---
phase: 16
plan: file-visibility-followup
subsystem: github-conventions + repo-view
tags: [file-classifier, ux, localstorage, codefiletree, file-visibility]
dependency-graph:
  requires:
    - 17bb029  # Task A — 3-tier classifier on profile-schemas.ts (already on main)
    - 38cd7fa  # config.ignore[] honoring in applyTeamSyncYmlOverrides (empty-folders fix)
  provides:
    - project-level "Show non-renderable" toggle in the repo view
    - renderable+grayed pass-through in section file lists (frontend decides visibility)
    - per-project localStorage persistence under `teamsync.repo.show-non-renderable.{project_id}`
  affects:
    - code/src/lib/github/conventions.ts (buildSectionsFromProfile, applyTeamSyncYmlOverrides)
    - code/src/components/repo/ProjectRepoView.tsx (toolbar toggle + prop drilling)
    - code/src/components/repo/CodeFileTree.tsx (visibleFiles + grayedPaths + disabled rows)
tech-stack:
  added: []
  patterns:
    - SSR-safe localStorage init (useEffect-guarded, no first-render flicker)
    - inline-styled checkbox matching existing toolbar visual rhythm
    - precomputed Set<path> for O(1) per-row visibility lookup in TreeNodeRow
key-files:
  created:
    - code/src/lib/github/profile-schemas.test.ts (33 unit tests, pure-function module)
    - .planning/todos/pending/2026-05-26-v21-file-visibility-feature-tests.md
    - .planning/phases/16-import-from-github/16-FILE-VISIBILITY-SUMMARY.md
  modified:
    - code/src/lib/github/conventions.ts
    - code/src/components/repo/ProjectRepoView.tsx
    - code/src/components/repo/CodeFileTree.tsx
decisions:
  - Scope: Option 4 split — ship user-visible feature now (Tasks B/C/D + Task A unit tests), defer behavioral test files + Task E to v2.1 per operator's staged-migrations memory.
  - Toggle visual: inline-styled label-wrapped checkbox before the Refresh button (matched the existing #A39C8F/#2E2E2E token cluster) rather than a Tailwind switch — keeps the existing toolbar's all-inline-style rhythm intact.
  - Grayed-row interaction: belt-and-suspenders disable (button `disabled` attribute + `cursor: not-allowed` + `pointer-events: none` + parent skips `onContextMenu` for grayed paths). Suppresses ALL three interaction modes (left-click, right-click, hover-Edit).
  - Empty-state check: changed from `files.length === 0` to `visibleFiles.length === 0` so a section containing only grayed files shows "No files yet" when toggle is OFF, prompting the operator to flip the toggle to discover the hidden surface area.
metrics:
  duration: ~35 minutes (executor session)
  completed: 2026-05-26
---

# Phase 16 Follow-up: File-Visibility Feature Summary

3-tier file classifier (renderable / grayed / hidden) lands a project-level "Show non-renderable" toolbar toggle that makes images, fonts, archives, etc. visible in the repo view as disabled, non-clickable rows — letting the operator see they exist without rendering their binary contents.

## What shipped

### Task A unit tests (commit `7be27da`)

Pure-function test suite at `code/src/lib/github/profile-schemas.test.ts` — 33 assertions across:

- Tier 1 renderable, extension-based (8): `.md`, `.ts`, `.mdx`, `.sh`, `.toml`, `.lock`, plus case-insensitivity.
- Tier 1 renderable, extensionless basename (5): `Dockerfile`, `.gitignore`, `Makefile`, `.env.example` (renderable), `.env` (NOT renderable — secrets).
- Tier 2 grayed fallthrough (5): images, SVG, PDF, executables, unknown LICENSE.
- Tier 3 hidden via `ignore[]` patterns (5): including the boundary-safety case `node_modules2/foo.js` is NOT hidden by `node_modules/` (prefix-substring guard).
- `matchesAnyIgnorePattern` direct (4) + `isAllowedFile` back-compat shim (4) + module-export integrity (2).

All 33 pass. The shipped Task A code (commit `17bb029`) is now behavior-pinned.

### Task B — conventions.ts swap (commit `ed3db4f`)

Replaced `isAllowedFile(e.path)` with `classifyFile(e.path, ...) !== 'hidden'` at the two call sites:

- `buildSectionsFromProfile` (line ~199): empty ignore[] — passes through renderable+grayed.
- `applyTeamSyncYmlOverrides` (line ~245): threads `config.ignore ?? []` from the yml so user-declared hide patterns (e.g. `node_modules/`) strip from section file lists.

JSDoc updated: "allowlist" → "renderable+grayed (excluding ignored)". `RenderedSection.files` type unchanged (still `TreeEntry[]` — visibility computed on render). Existing 19 conventions tests still pass.

### Task C — toolbar toggle (commit `7bf17c1`)

`ProjectRepoView` now has a `<label><input type="checkbox" />Show non-renderable</label>` placed before the Refresh button. Inline-styled to match the existing toolbar's color/border tokens. State:

- `useState(false)` default (SSR-safe — initial render always shows renderable-only).
- `useEffect` reads `localStorage.getItem('teamsync.repo.show-non-renderable.' + project_id)` only on the client.
- `useCallback` handler writes back on change. Both reads + writes try/catched to fall back gracefully in sandboxed contexts (private browsing, etc.).
- `showNonRenderable` threaded through `SectionRenderer` into `CodeFileTree` (only the `file_tree` render kind consumes it).

### Task D — CodeFileTree grayed render (commit `839fe1f`)

`CodeFileTree` accepts new optional prop `showNonRenderable?: boolean` (default `false`):

- `visibleFiles` `useMemo`: when toggle is OFF, filters blobs to `classifyFile === 'renderable'`. Folder entries (`type: 'tree'`) always pass through so empty intermediate folders don't disappear.
- `grayedPaths` `useMemo`: precomputed `Set<string>` of paths classified `'grayed'`; lookup is O(1) per render row.
- `TreeNodeRow` blob branch: when `grayedPaths.has(node.path)`:
  - `opacity: 0.5` on the parent div.
  - Row button `disabled` + `cursor: not-allowed` + `pointerEvents: none`; click skipped.
  - Parent's `onContextMenu` short-circuits.
  - Phase 12 hover-`Edit` button is conditionally hidden (`!isGrayed && canPush && ...`).
  - `title="File type not yet supported for inline view"` tooltip.
- Folders never grayed regardless of children's classifications (per spec).
- Empty-state uses `visibleFiles.length` so "all files grayed + toggle OFF" sections still show "No files yet" rather than a bare folder header.

## Deviations from Plan

### `[Rule 3 - Setup] Created node_modules junction in worktree`

- **Found during:** Task A test run setup.
- **Issue:** The worktree directory `code/` had no `node_modules/`; `npx vitest` fell through to a global cache that couldn't resolve `vitest/config`.
- **Fix:** Created an NTFS junction (`mklink /J`) from `code/node_modules` → `..main checkout's code/node_modules`. The junction is gitignored (worktree-root `.gitignore` already excludes `/node_modules`).
- **Files modified:** filesystem only — no commit needed.
- **Rationale:** package.json is untouched (per success criteria). `npm install` would have created a duplicate `node_modules` and `package-lock.json` churn; the junction keeps everything in one place.

### `[Decision] Toggle CSS approach — inline styles, not Tailwind`

- **Found during:** Task C.
- **Issue:** Anchor doc said "use inline styles matching the codebase pattern"; ProjectRepoView's toolbar mixes inline styles (the Refresh button) and Tailwind (the docs accordion + grid). The toolbar cluster is uniformly inline-styled.
- **Choice:** Used inline styles to keep the cluster visually consistent. Used `accentColor: '#A39C8F'` on the checkbox to tint the native control to match the toolbar color palette.
- **Why this matters:** A Tailwind switch component would have visually disrupted the cluster; native `<input type="checkbox">` + inline styles ships fastest and is consistent.

### `[Decision] Belt-and-suspenders disable on grayed rows`

- **Found during:** Task D.
- **Issue:** Spec says "no onClick" but doesn't specify what to do about keyboard focus / right-click / hover-Edit interaction.
- **Choice:** Used `disabled` attribute + `pointer-events: none` + `aria-disabled` + skipping `onContextMenu` for grayed paths + suppressing the hover-`Edit` button. Every interaction mode is shut off.
- **Why this matters:** Half-disabled UI controls erode user trust; a grayed file that you can right-click to delete but not click to view would be confusing.

## What was deferred (v2.1)

Filed at `.planning/todos/pending/2026-05-26-v21-file-visibility-feature-tests.md` with `target_milestone: v2.1`:

- **B-tests:** `conventions.test.ts` regression for grayed pass-through + ignore[]-based exclusion (~4-6 new assertions).
- **C-tests:** `ProjectRepoView.test.tsx` for toggle behavior + localStorage persistence + SSR safety (~5-7 assertions; needs RTL).
- **D-tests:** `CodeFileTree.test.tsx` for grayed rendering, disabled interaction, tooltip, empty-state (~8-10 assertions; needs RTL).
- **Task E:** Default `ignore:` block in `generateYml.ts` (`node_modules/`, `dist/`, `build/`, `.next/`, `.turbo/`, `.cache/`, `coverage/`, plus three globstar entries that are forward-compat inert under v2.0's literal-prefix matcher).

## Verification

| Check                                                              | Result            |
| ------------------------------------------------------------------ | ----------------- |
| `npx tsc --noEmit`                                                 | EXIT 0            |
| `vitest run src/lib/github/profile-schemas src/lib/github/conventions` | 36 passed, 16 todo |
| `git diff main -- code/package.json` (wc -l)                       | 0                 |
| Worktree HEAD on `worktree-agent-*` per-agent branch               | OK                |
| All commits trailer `Co-Authored-By: Claude Opus 4.7 (1M context)` | OK                |
| No edits to `.planning/STATE.md` or `.planning/ROADMAP.md`         | OK                |
| All 5 commits atomic (one task per commit)                         | OK                |

## Commits this session

| #   | Hash      | Type    | Summary                                            |
| --- | --------- | ------- | -------------------------------------------------- |
| 1   | `7be27da` | test    | Task A — 33 unit tests for 3-tier file classifier  |
| 2   | `ed3db4f` | feat    | Task B — pass renderable+grayed through section builder |
| 3   | `7bf17c1` | feat    | Task C — project-level "Show non-renderable" toggle |
| 4   | `839fe1f` | feat    | Task D — render grayed files non-clickably         |
| 5   | _(this)_  | docs    | follow-up SUMMARY + v2.1 deferred-tests todo       |

## Self-Check: PASSED

- FOUND: `code/src/lib/github/profile-schemas.test.ts`
- FOUND: commit `7be27da` (Task A tests)
- FOUND: commit `ed3db4f` (Task B)
- FOUND: commit `7bf17c1` (Task C)
- FOUND: commit `839fe1f` (Task D)
- FOUND: `.planning/todos/pending/2026-05-26-v21-file-visibility-feature-tests.md`
- VERIFIED: tsc --noEmit exits 0
- VERIFIED: profile-schemas + conventions vitest run = 36 passed, 16 todo
- VERIFIED: `code/package.json` unchanged from main
