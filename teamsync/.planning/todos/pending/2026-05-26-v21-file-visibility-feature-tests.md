---
date_filed: 2026-05-26
filed_from_session: 2026-05-26 (Phase 16 file-visibility follow-up executor — Option 4 scope)
target_milestone: v2.1
severity: TEST-BACKLOG
related_commits:
  - 17bb029  # Task A — 3-tier classifier in profile-schemas.ts
  - 7be27da  # Task A unit tests (33 assertions, pinned this session)
  - ed3db4f  # Task B — conventions.ts swap
  - 7bf17c1  # Task C — ProjectRepoView toolbar toggle
  - 839fe1f  # Task D — CodeFileTree grayed render
related_bugs: []
surfaced_by: Phase 16 file-visibility feature shipped under Option 4 context-budget scope (operator-approved). The 3-tier classifier code + UI are live; this todo captures the deferred test backlog so the feature gets full regression coverage in v2.1.
---

# v2.1: file-visibility feature — regression + behavioral tests + default ignore[]

## Why this is filed

The 2026-05-26 file-visibility feature (`.planning/PHASE-16-FILE-VISIBILITY-FEATURE-2026-05-26.md`) shipped under a context-budget Option 4 split:

- **Shipped this session:** Task A (3-tier classifier — already on main as `17bb029`), Task A unit tests (33 assertions, this session `7be27da`), Task B (conventions.ts swap), Task C (toolbar toggle), Task D (grayed render). All TS + the existing conventions test suite passes.
- **Deferred to v2.1 (this todo):** behavioral test files for Tasks B/C/D + the optional Task E (default `ignore:` block in `generateYml.ts`).

The user's staged-migrations memory ("staged migrations") backs this split — ship the user-visible feature now, file the heavier test backlog as the follow-up.

## v2.1 scope

### B-tests — conventions.ts regression

**File:** `code/src/lib/github/conventions.test.ts` (extend existing suite)

Add `describe` block alongside the Phase 16 empty-folders regression block:

- `buildSectionsFromProfile` includes grayed blobs (e.g., `src/icon.png`, `src/logo.svg`) in the returned `RenderedSection.files` list. Pre-feature behavior excluded them; v2.0 contract is they pass through (visibility decided on render).
- `applyTeamSyncYmlOverrides` excludes blobs matching `config.ignore[]` entries (e.g., `node_modules/foo.ts` is absent when `ignore: ['node_modules/']`).
- `applyTeamSyncYmlOverrides` continues to include grayed blobs that DON'T match ignore[] (e.g., `docs/screenshot.png` passes through).
- Profile-default `buildSectionsFromProfile` (empty config.ignore) treats grayed and renderable identically — both pass through.

Acceptance: ~4-6 new assertions, all green.

### C-tests — ProjectRepoView toolbar toggle behavior

**File:** `code/src/components/repo/ProjectRepoView.test.tsx` (create or extend)

Render the component with mocked `initial` payload (sections containing a mix of renderable + grayed paths) and assert:

- Toggle defaults to unchecked when `localStorage` has no entry for `teamsync.repo.show-non-renderable.{project_id}`.
- Toggle reads `'true'` from localStorage on mount (different project_id keys are independent).
- Clicking the toggle writes `'true'` / `'false'` to localStorage under the per-project key.
- `showNonRenderable` prop propagates to `CodeFileTree` via `SectionRenderer` (assert via `data-testid` or a spy on the child component).
- SSR-safe: no localStorage access during the first synchronous render (`typeof window === 'undefined'` guard).

Acceptance: ~5-7 assertions. Will need a `localStorage` mock + the existing `vi.mock('./CodeFileTree')` pattern from other ProjectRepoView tests.

### D-tests — CodeFileTree grayed-render behavior

**File:** `code/src/components/repo/CodeFileTree.test.tsx` (create or extend)

- Given a `files` array with mixed renderable + grayed blobs, when `showNonRenderable={false}`, only renderable blobs are in the rendered tree (grayed rows absent).
- When `showNonRenderable={true}`, grayed blobs are rendered with the disabled style (`opacity: 0.5`, `cursor: not-allowed`, `aria-disabled="true"`).
- Clicking a grayed row does NOT call `onSelect` / does NOT mount the file viewer.
- Right-clicking a grayed row does NOT open the context menu (`onContextMenu` short-circuits).
- The hover [Edit] button does NOT appear over grayed rows even when `canPush=true`.
- Tooltip on grayed rows: `title="File type not yet supported for inline view"`.
- Folders are NEVER grayed regardless of their children's classifications.
- `visibleFiles.length === 0` empty-state message renders when a section contains only grayed files and `showNonRenderable={false}`.

Acceptance: ~8-10 assertions. Uses `@testing-library/react` (already a dep — see existing CodeFileTree tests if any, otherwise model after `RenameFileModal.test.tsx`).

### Task E — default ignore[] block in generateYml.ts

**File:** `code/src/lib/github/generateYml.ts`

Per the spec's optional Task E (file 5 in the "Files touched" summary):

```yaml
ignore:
  - node_modules/
  - dist/
  - build/
  - .next/
  - .turbo/
  - .cache/
  - coverage/
  - "**/*.map"        # currently no-op (literal-prefix only); harmless future-proofing
  - "**/*.min.js"     # same
  - "**/*.min.css"    # same
```

Acceptance:
- Newly-generated `.team-sync.yml` files include the `ignore:` block above by default.
- Existing `.team-sync.yml` files are NOT touched (no backfill — operator's per-project edits are sovereign).
- Add 1-2 unit tests in `generateYml.test.ts` confirming the block appears in the emitted YAML.

NOTE: The current `matchesAnyIgnorePattern` is literal-prefix only; the three `**/*.foo` entries above are intentionally inert in v2.0 and will activate when globstar support lands. Don't promote `micromatch` to a dep just for this — the inert entries are forward-compat documentation.

## Dependencies

None. All four deferred sub-items are independent. Suggested wave bundling:

- **Single v2.1 wave** if test infrastructure work clusters cleanly (vitest config touches, React Testing Library setup).
- **Otherwise**: B-tests + Task E ship together (pure ts/lib changes); C-tests + D-tests as a second mini-wave (React Testing Library + DOM assertions).

## Related references

- Feature spec: `.planning/PHASE-16-FILE-VISIBILITY-FEATURE-2026-05-26.md`
- Shipped commits: see frontmatter `related_commits`
- Operator memory: "staged migrations" (the rationale for splitting feature + heavier-test follow-up)
- Operator memory: "track planning discrepancies to v21" (this todo's format)
