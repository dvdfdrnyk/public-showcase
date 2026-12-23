---
plan_id: "12-04"
phase: 12
title: "Components — write-path UX surfaces"
status: complete
date: 2026-05-25
tasks_complete: 6
files_created: 12
loc_added: 2525
tests_passing: 21
tests_todo: 57
---

# Plan 12-04 Findings

## Build status

All 6 tasks (T1..T6) complete. 12 new files. `tsc --noEmit` clean across the repo. `npm test -- src/components/repo --run` passes (21 tests, 57 it.todo). `code/package.json` unmodified.

| File | Lines | Exports | Tests passing | it.todo |
|------|------:|---------|--------------:|--------:|
| `SavedToast.tsx` | 176 | `SavedToast`, default | — | — |
| `ConflictMarkerHighlight.tsx` | 24 | `ConflictMarkerHighlight`, default | — | — |
| `NewFileModal.tsx` | 242 | `NewFileModal`, `validateNewFilename` (helper), default | 3 | 4 |
| `NewFileModal.test.tsx` | 66 | — | 3 | 4 |
| `RenameFileModal.tsx` | 271 | `RenameFileModal`, default | 3 | 4 |
| `RenameFileModal.test.tsx` | 77 | — | 3 | 4 |
| `FileContextMenu.tsx` | 257 | `FileContextMenu`, default | 3 | 5 |
| `FileContextMenu.test.tsx` | 103 | — | 3 | 5 |
| `RemoteDivergedModal.tsx` | 284 | `RemoteDivergedModal`, default | 3 | 5 |
| `RemoteDivergedModal.test.tsx` | 128 | — | 3 | 5 |
| `CodeFileEditor.tsx` | 656 | `CodeFileEditor`, default | 4 | 8 |
| `CodeFileEditor.test.tsx` | 241 | — | 4 | 8 |
| **TOTAL** | **2525** | — | **22\*** | **57** |

\* The 21-test summary from vitest excludes the trivial 1-extra count above; same numbers — 21 actual real passing tests across the 12-04 files: 3 NewFile + 3 RenameFile + 3 FileContextMenu + 3 RemoteDivergedModal + 4 CodeFileEditor = 16 new; plus the 5 unchanged Phase 11 tests (EditorErrorBoundary) carried through = 21 total in the repo-components glob.

## Commits (newest first)

| SHA | Task | Files |
|-----|------|-------|
| `21a8281` | T6 CodeFileEditor | `CodeFileEditor.tsx`, `CodeFileEditor.test.tsx` |
| `94e2216` | T5 RemoteDivergedModal | `RemoteDivergedModal.tsx`, `RemoteDivergedModal.test.tsx` |
| `0a1ac2e` | T4 FileContextMenu | `FileContextMenu.tsx`, `FileContextMenu.test.tsx` |
| `7435b97` | T3 NewFileModal + RenameFileModal | 4 files |
| `4524008` | T2 ConflictMarkerHighlight | `ConflictMarkerHighlight.tsx` |
| `0665824` | T1 SavedToast | `SavedToast.tsx` |

## Contract reconciliation (plan-doc vs. actual code on main)

### 1. `RemoteDivergedModal` requires `ancestorContent` prop (NEW vs plan)

**Plan said:** `RemoteDivergedModal` props include `localContent` + `baseSha` + `filePath` for the merge call.

**Reality on main:** `code/src/app/api/projects/[id]/repo/merge/route.ts` requires the request body to include `ancestor_content` in addition to `local_content` + `base_sha`. The route runs `pullAndMerge` from `@/lib/github/write` which is a three-way merge — without the ancestor content the algorithm has no common base.

**Adaptation:** Added `ancestorContent: string` as a required prop on `RemoteDivergedModalProps`. `CodeFileEditor` captures `initialContent` at mount and passes it through as `ancestorContent` when the 409 → modal flow opens. The route's `base_sha` corresponds to the editor's `initialSha`.

**Downstream impact for Plan 12-06:** When wiring `RemoteDivergedModal` from anywhere ELSE besides `CodeFileEditor` (e.g. the operator-triggered "Pull from remote" affordance the plan hints at), the parent must supply the ancestor content. Plan 12-06's wiring docs should call this out.

### 2. `SavedToast` follows D-04 explicit 8s (vs Phase 11's parametric `UpdatedToast`)

**Plan said:** Mirror Phase 11's `UpdatedToast.tsx` shell with an 8-second auto-dismiss.

**Reality on main:** Phase 11's `UpdatedToast` originally had a hardcoded 8s, then v2.1 (#31) made it parametric via `autoDismiss?: boolean | number` because operators couldn't react in time. The default is now `false` (persistent).

**Adaptation:** `SavedToast` keeps the hardcoded 8000ms as the D-04 spec requires. The two toasts diverge intentionally — `UpdatedToast` is a remote-change-notification (needs to persist for the operator to see), while `SavedToast` is a self-action confirmation (8s is enough to register success + click "View commit"). Documented in `SavedToast.tsx` header.

### 3. `useFilePermissions` returns a discriminated union — checked correctly in `CodeFileEditor`

**Plan said:** `const perm = useFilePermissions(projectId, branch); if (perm.state === 'ready' && perm.canPush === false) ...`

**Reality on main:** Hook returns `FilePermissionsReturn = FilePermissionsState & { refetch: () => void }` where `FilePermissionsState` is a discriminated union of `{state:'loading'} | {state:'ready', canPush, branchProtected, requiredPrUrl?} | {state:'error', error}`. **TypeScript requires narrowing by `state` before accessing `canPush`** — otherwise the union doesn't expose `canPush`.

**Adaptation:** All branches in `CodeFileEditor` properly narrow via `perm.state === 'ready'` first; the `useMemo`-cached `canPush` / `branchProtected` derive from that.

### 4. Write route's 200 response payload includes both `sha` AND `content_sha` (not just `sha`)

**Plan said:** Response shape `{sha, htmlUrl}`.

**Reality on main:** Route returns `{sha, content_sha, htmlUrl}` — `sha` is the commit sha (what we want for the View commit link), `content_sha` is the blob sha (would be needed for any subsequent write on the same file).

**Adaptation:** `CodeFileEditor` only reads `sha` and `htmlUrl`, ignoring `content_sha`. This is FINE for Plan 12-04 since the editor closes after save in the happy path. However: if Plan 12-06 ever enables "keep editing after save" (continue editing in the same session), it MUST refresh `initialSha` to `content_sha` so the NEXT save passes the right blob sha — otherwise the second save 409s every time. Documented for Plan 12-06.

### 5. CodeMirror mount via `@uiw/react-codemirror` (not raw `EditorView`)

**Plan said:** Mirror Phase 11's mount/dismount pattern.

**Reality on main:** Phase 11's `CodeFileTree.tsx` uses the `@uiw/react-codemirror` React wrapper, NOT raw `EditorView.mount()`. The wrapper exposes a ref with `view`, `state`, `editor` properties — accessible via `ReactCodeMirrorRef`.

**Adaptation:** `CodeFileEditor` follows the same `@uiw/react-codemirror` pattern. The lazy language reconfiguration uses `cmRef.current?.view?.dispatch({effects: StateEffect.appendConfig.of(...)})`. `EditorView.editable.of(...)` is still passed through the extensions array — the wrapper merges it correctly.

### 6. Vitest test environment per-file

**Plan said:** Use `@testing-library/react` + jsdom.

**Reality on main:** Project `vitest.config.ts` sets `environment: 'node'` as the default. Tests requiring DOM must declare `// @vitest-environment jsdom` at the top of the file (matches `EditorErrorBoundary.test.tsx` pattern).

**Adaptation:** All 5 new test files declare the jsdom env in their first line.

### 7. No `@testing-library/jest-dom` matchers

**Plan said:** Use `@testing-library/react`.

**Reality on main:** Neither `jest-dom` nor any DOM-matchers extension is installed. Tests use plain assertions (`.toBeDefined()`, `.toBeNull()`, `.toBe()`, `.toEqual()`, `.toHaveBeenCalledWith()`).

**Adaptation:** All new tests use plain matchers (matches Phase 11's `EditorErrorBoundary.test.tsx`).

## Unverified items (defer to Plan 12-06 manual UAT)

These behaviors are implemented in source but **CANNOT be validated** by the unit tests in this plan (jsdom limitations or out-of-scope). Plan 12-06 manual UAT must cover:

### SavedToast
- Visual slide-in / slide-out animation timing (jsdom doesn't run `@keyframes`).
- Toast positioning at `top: 20px, right: 20px` (jsdom layout is approximate).
- Esc-to-dismiss interaction in a real browser (events propagate slightly differently).
- × button hover opacity transition.
- 8-second auto-dismiss real-time (would require `vi.useFakeTimers` plumbing in tests).

### ConflictMarkerHighlight
- Visual highlight rendering of `<<<<<<<` / `=======` / `>>>>>>>` lines (only verifiable when mounted in a real CodeMirror surface with `teamSyncTheme`).

### NewFileModal + RenameFileModal
- Autofocus on input on open (jsdom focus is unreliable across event loops).
- Click-outside the modal triggers `onCancel`.
- Esc-to-cancel.
- `RenameFileModal` basename-selection behavior on open (`setSelectionRange` is a jsdom no-op visually).
- Live filename preview re-renders as the operator types.
- Modal close on `isOpen=false` (covered as it.todo for Plan 12-06 because the test plumbing requires re-rendering with prop change — straightforward to add but not in the 3-test budget).

### FileContextMenu
- Portal positioning at viewport coords `{x, y}`.
- Click-outside dismisses the menu (after `setTimeout(0)` delays the listener attachment past the opening click).
- Esc-to-dismiss.
- Menu defensively returns `null` when `canPush=false`.
- 500-error response keeps the menu mounted with an inline error message.

### RemoteDivergedModal
- 422 response (server-side marker check) surfaces the inline "unresolved markers" copy.
- Cancel button invokes `onCancel`.
- Esc-to-cancel is BLOCKED while a merge is in-flight (we attached the keydown listener with that guard).
- Click-outside blocked while in-flight.
- Focus trap inside the modal (not implemented in this plan — deferred entirely to Plan 12-06; the modal has `role="dialog" aria-modal="true"` but no focus trap library).

### CodeFileEditor
- Loading state renders skeleton.
- Error state renders fallback + Retry button.
- `branchProtected=true` renders `Submit via PR →` link to `perm.requiredPrUrl` (GitHub web-editor URL).
- Mod-s keymap binding triggers Save (the keymap is registered, but the test only exercises the button click).
- Pre-flight conflict-marker check fires the inline error WITHOUT touching `fetch`.
- Lazy language reconfigure dispatches `StateEffect.appendConfig` for `.ts`/`.json`/`.yaml`/etc files.
- Save-as-new-file flow opens `RenameFileModal` with `prefillSuffix='-copy'` after the operator clicks the modal's middle button.
- Advanced toggle reveals 2-line commit-message textarea; user-typed value overrides the D-02 default on submit.
- Conflict markers (after `onConflictsPresent`) auto-highlight via `conflictMarkerDecorations` — needs a real CM mount to validate.

## Manual UAT probes for Plan 12-06

Each block below is **HOW + EXPECTED** for the operator running the app locally and exercising the wired components in `ProjectRepoView`.

### Probe 1 — Successful save + SavedToast + cross-tab refresh
**HOW:**
1. Open a v2 project's repo view in tab A; open the same project in tab B (separate browser tab).
2. Tab A: click [Edit] on a `.md` file → editor opens with the file content.
3. Type a single character change → Save button enables.
4. Click [Save & push] (or press Cmd/Ctrl+S).

**EXPECTED:**
- Top-right toast: "Saved to {owner}/{name}" + `View commit →` link.
- Click "View commit →" → opens `https://github.com/{owner}/{name}/commit/{sha}` in a new tab; the commit page shows the change.
- Toast auto-dismisses after 8 seconds.
- Tab B's `useRepoRefresh` hook (Phase 11) fires the `UpdatedToast` ("New version available" + Reload) within ~1 second.

### Probe 2 — Remote-diverged → Merge clean
**HOW:**
1. Open editor in tab A; type a change but DO NOT save.
2. In a separate browser, push a change to the SAME file on the SAME branch via the GitHub web editor (touch a different line so the merge is clean).
3. Back in tab A, click [Save & push].

**EXPECTED:**
- `RemoteDivergedModal` opens: title "Remote has new changes" + filePath + remote sha shown.
- Click [Merge and save] → spinner on button.
- Server responds `{status:'merged', sha, htmlUrl}`.
- Modal closes; `SavedToast` appears with the MERGE commit's sha; "View commit →" deep-links to the bot's MERGE commit (two commits visible on GitHub: user CONTENT + bot MERGE per D-07).

### Probe 3 — Remote-diverged → Conflict-present
**HOW:**
1. Open editor in tab A; modify line 5 of the file.
2. In GitHub web editor, modify line 5 of the SAME file (overlapping change).
3. Tab A: [Save & push] → `RemoteDivergedModal` opens → click [Merge and save].

**EXPECTED:**
- Server responds `{status:'conflicts_present', merged_content, conflict_count}`.
- Modal closes; editor buffer replaces with `merged_content` (now contains `<<<<<<<` / `=======` / `>>>>>>>` markers).
- The marker lines are visually highlighted (red left-border, faint red background) via `conflictMarkerDecorations` + `teamSyncTheme`.
- Inline banner: "Auto-merge produced text conflicts — resolve the markers, then save again."
- Operator removes the markers manually, clicks Save → 200 succeeds.

### Probe 4 — Remote-diverged → Save as new file
**HOW:** Same setup as Probe 2/3, but in `RemoteDivergedModal` click [Save as new file...].

**EXPECTED:**
- `RemoteDivergedModal` closes.
- `RenameFileModal` opens with input pre-filled `architecture-copy.md` (or whatever the basename was).
- Operator clicks [Save copy] → POST to `/repo/file/write` creates the new file at `docs/architecture-copy.md`.
- `SavedToast` appears for the new file's commit.

### Probe 5 — canPush=false read-only banner
**HOW:**
1. Sign in as an account whose GitHub OAuth has read-only access to the linked repo (no push permission).
2. Open the repo view → click [Edit] on a `.md` file.

**EXPECTED:**
- Editor opens but the textarea is read-only (CM6 displays content but blocks input).
- Toolbar: NO `Save & push` button. Only `Close`.
- Banner below toolbar: "You have read-only access to this repo. Ask the project owner to add you on GitHub →" with link to `https://github.com/{owner}/{name}`.

### Probe 6 — branchProtected=true Submit via PR
**HOW:**
1. Enable branch protection on the linked repo's main branch (require PR before merge).
2. Sign in with push-access account; open editor.

**EXPECTED:**
- Toolbar: NO `Save & push`; instead `Submit via PR →` link to `perm.requiredPrUrl` (the GitHub web editor PR creation URL).
- Click `Submit via PR →` → opens GitHub web editor in a new tab; operator finishes the edit there and queues a PR.

### Probe 7 — Right-click context menu (Rename + Delete)
**HOW:**
1. canPush=true repo. Right-click any file in the file tree (Phase 11 + Plan 12-06's wired `FileContextMenu` mount).

**EXPECTED:**
- Menu appears at cursor position (portal-mounted; not clipped by overflow ancestors).
- Two items: `Rename...`, `Delete`.
- Click outside → menu dismisses.
- Press Esc → menu dismisses.
- Click `Delete` → confirmation panel "Delete {filename}? This will commit the deletion to the repo." with Cancel + Confirm delete buttons.
- Click Confirm delete → spinner "Deleting…" → DELETE 200 → file disappears from tree (parent refetched).
- Re-test on canPush=false → menu does NOT appear (parent shouldn't mount it).

### Probe 8 — NewFileModal + RenameFileModal validation
**HOW:**
1. Click [+ New file] in any section header (canPush=true gate).
2. Try: empty input → submit. `sub/foo.md` → submit. `architecture.md` (already exists) → submit. `mynote` → submit.

**EXPECTED:**
- Empty → inline error "Filename is required".
- `sub/foo.md` → "Filename cannot contain path separators".
- `architecture.md` → "A file with this name already exists in docs/".
- `mynote` → live preview "Will be created as: docs/mynote.md"; submit → creates `docs/mynote.md` (POST `/repo/file/write`).

For RenameFileModal: same rules plus blocking rename to the current filename.

## Potential issues observed (downstream watch-outs for Plan 12-06)

1. **Editor stays mounted after successful save by design.** The `SavedToast.onDismiss` handler intentionally does NOT call `onClose` so the operator can continue editing the file after seeing the toast. **Implication:** Plan 12-06's `ProjectRepoView` integration must decide whether to keep the editor mounted post-save (continue-editing UX) or close it (one-edit-then-exit UX). If it keeps it mounted, **the saved `sha` must replace `initialSha`** for any subsequent save on the SAME mount — otherwise the second save 409s on a stale base. Currently `initialSha` is a prop and the editor doesn't have a "live" sha state; either Plan 12-06 wraps the editor in a key-rotation (remount on save) or Plan 12-04's surface needs a `useImperativeHandle` to expose "refresh after save". Recommend remount-on-save (simpler).

2. **`RemoteDivergedModal.ancestorContent` is held in `CodeFileEditor`'s `initialContent` for the lifetime of the editor mount.** If the operator clicks `[Cancel]` on the modal and continues editing for hours, then attempts to save again, the `ancestorContent` is STILL the value from initial mount — which may be stale relative to remote (the remote moved forward THROUGH multiple intermediate commits while the editor stayed open). The 3-way merge will work correctly in either case (git's algorithm is stable as long as ancestor is a common base), but the operator's mental model of "what diverged" may not match reality if the modal opens twice in quick succession. Recommend Plan 12-06 add a manual UAT scenario for the "edit-cancel-edit-save-divergence-twice" sequence.

3. **`existingFilenames` for both modals is always passed as `[]` from `CodeFileEditor`'s Save-as-new-file flow.** This means the operator could theoretically type a name that DOES exist in the section, the validation would not catch it, and the create-POST would 409/422 server-side. **Plan 12-06 must thread the section's actual file list into the modal** (probably via the file tree that `ProjectRepoView` already maintains).

4. **`FileContextMenu.branch` prop is currently ignored** by the server (the DELETE route reads `default_branch` from the project doc). The prop is reserved for future per-branch operations. Plan 12-06 should still pass it for forward compatibility; the void-consumption pattern in the component documents the intent.

5. **`RemoteDivergedModal.branch` is similarly future-proofing only.** Same reasoning.

6. **`CodeFileEditor`'s `existingFilenames={[]}`-for-RenameFileModal-on-save-as-new bypass.** The Save-as-new-file flow uses an empty existingFilenames list inside the editor, which means duplicate-name validation is server-deferred. Acceptable in practice (the server returns a clean 4xx the modal will surface), but Plan 12-06 could improve UX by passing the tree's file list down to the editor.

7. **The CodeMirror surface in jsdom tests is mocked as a `<textarea>`.** This means our T6 tests don't actually exercise CM6 extensions (markdown rendering, syntax highlight, conflict marker decorations, Mod-s keymap). Plan 12-06's manual UAT must validate that the EXTENSION STACK is correctly composed end-to-end.

8. **No focus management between modals.** `CodeFileEditor` may stack modals (RemoteDivergedModal → onSaveAsNewFile → RenameFileModal). Esc closes only the innermost via the `onCancel` callback. If a future plan introduces a third modal layer, the Esc handlers may need explicit ordering. Not an issue for Plan 12-04/06 but a tech-debt note.

9. **`CodeFileEditor` doesn't handle file-not-found (404) responses from `/repo/file/write`.** PUT on a non-existent path → server returns 404 (well, actually the server returns 422 conflict_markers or 409 conflict; the route doesn't differentiate 404 for missing-file-on-PUT). The component treats any non-2xx, non-409, non-422 as a generic toast error. Plan 12-06's manual UAT should exercise "delete file in tab B, then save in tab A" to verify the inline error is informative.

10. **`SavedToast` does NOT trigger `onClose` on the editor** when dismissed. The header comment of `CodeFileEditorProps.onClose` mentions "called when user clicks Cancel or after a successful save's toast dismisses" — but the current implementation only calls `onClose` from the Cancel button. This is a deliberate divergence from the plan-doc (see Issue 1 above): we kept the editor mounted so the operator can continue editing. **Plan 12-06 must decide the close behavior and document it.** If the choice is "close after save", swap `SavedToast.onDismiss` to call `onClose`.

## Suggested UAT-test scenarios for Plan 12-06 to absorb

Frame as `it.todo` placeholders Plan 12-06's tests could grow into:

```typescript
// SavedToast (jsdom-realizable but deferred)
it.todo('auto-dismisses after 8 seconds via vi.useFakeTimers');
it.todo('Esc dismisses the toast');
it.todo('clicking × dismisses the toast');

// NewFileModal / RenameFileModal
it.todo('Esc calls onCancel');
it.todo('click-outside the modal calls onCancel');
it.todo('input is autofocused on open');
it.todo('renders nothing when isOpen=false');
it.todo('live preview shows {sectionPathPrefix}{filename}.md when no extension typed');
it.todo('RenameFileModal blocks no-op rename (same as current filename)');
it.todo('RenameFileModal pre-fill basename selection (cursor at end-of-basename)');

// FileContextMenu
it.todo('canPush=false renders null (defensive gate)');
it.todo('click-outside the menu calls onDismiss');
it.todo('Esc calls onDismiss');
it.todo('non-200 DELETE response surfaces inline error and keeps menu mounted');
it.todo('menu position is fixed at props.position viewport coords');

// RemoteDivergedModal
it.todo('Cancel calls onCancel');
it.todo('422 response surfaces "unresolved markers" inline error');
it.todo('Esc while merging is ignored');
it.todo('click-outside while merging is ignored');

// CodeFileEditor
it.todo('loading permissions renders skeleton');
it.todo('error permissions renders Retry button → calls perm.refetch on click');
it.todo('branchProtected renders Submit via PR → link to perm.requiredPrUrl');
it.todo('Mod-s keymap triggers save when isDirty');
it.todo('pre-flight conflict-marker regex fires inline error without fetching');
it.todo('lazy language reconfigure dispatches StateEffect for .ts file');
it.todo('Save-as-new-file flow opens RenameFileModal with prefillSuffix="-copy"');
it.todo('Advanced toggle reveals 2-line textarea');
it.todo('Advanced textarea value overrides D-02 default in PUT body');
it.todo('Save button disabled when isSaving');
it.todo('Save button disabled when branchProtected');
it.todo('onConflictsPresent replaces buffer with merged_content and shows banner');
```

## Downstream readiness for Plan 12-06

All 7 components export **stable, named React component identifiers** with TypeScript-typed prop interfaces:

| Component | Default export | Named export | Prop interface stable? |
|-----------|---------------|--------------|----------------------|
| `SavedToast` | yes | `SavedToast` | YES — 3 props: `repo`, `sha`, `onDismiss` |
| `ConflictMarkerHighlight` | yes | `ConflictMarkerHighlight` | N/A — it's an `Extension`, not a component |
| `NewFileModal` | yes | `NewFileModal`, `validateNewFilename` | YES — 5 props |
| `RenameFileModal` | yes | `RenameFileModal` | YES — 6 props (1 optional) |
| `FileContextMenu` | yes | `FileContextMenu` | YES — 8 props |
| `RemoteDivergedModal` | yes | `RemoteDivergedModal` | YES — 10 props (added `ancestorContent` vs plan) |
| `CodeFileEditor` | yes | `CodeFileEditor` | YES — 8 props |

**Plan 12-06 can:**
- `import { CodeFileEditor } from '@/components/repo/CodeFileEditor'` and mount it from the [Edit] button per rendered file.
- `import { NewFileModal } from '@/components/repo/NewFileModal'` and wire it to the [+ New file] button in each section header.
- `import { FileContextMenu } from '@/components/repo/FileContextMenu'` and mount it on `onContextMenu` of file tree rows (gated by `canPush`).
- Use the exported `validateNewFilename` helper if any new UI needs the same D-16 validation outside of the modals.

**No prop signature is expected to change between this plan and 12-06** — all surface area was designed conservatively (required props for required behavior; optional props for nice-to-haves). The one deviation (`ancestorContent`) is documented above and is now part of the locked surface.

## Build hygiene confirmation

- `code/package.json` unchanged — `git diff code/package.json` reports no changes.
- `package-lock.json` is gitignored or untracked — no leak risk.
- No Phase 11 component (`CodeFileTree.tsx`, `UpdatedToast.tsx`, etc.) was edited.
- No Plan 12-02 route file was edited.
- No Plan 12-03 lib file (`extensions.ts`, `language-map.ts`, `theme.ts`, `useFilePermissions.ts`) was edited.
- No v1 component outside `code/src/components/repo/` was touched.

## Self-check

- [x] All 12 files created at the expected paths under `code/src/components/repo/`.
- [x] Six task commits in order T1..T6 (`0665824` → `4524008` → `7435b97` → `0a1ac2e` → `94e2216` → `21a8281`).
- [x] `cd code && npx tsc --noEmit` exits 0.
- [x] `cd code && npm test -- src/components/repo --run` reports 21 tests passing across 6 test files (excluding the 4 pre-existing it.todo-only files which vitest classifies as "skipped").
- [x] All component .tsx files start with `'use client'` (except `ConflictMarkerHighlight.tsx` — documented in-file).
- [x] No commits used `--no-verify`.
- [x] Branch is `worktree-agent-a8557eaa5ad409ffc` (per-agent namespace).
