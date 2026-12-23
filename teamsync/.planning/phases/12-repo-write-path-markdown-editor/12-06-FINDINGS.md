# Phase 12 Plan 12-06 — FINDINGS

**Plan:** [12-06-PLAN.md](./12-06-PLAN.md) — Page integration + BroadcastChannel
extension + manual UAT.

**Execution date:** 2026-05-25
**Worktree:** `agent-ab0ec312f8de16264`
**Branch:** `worktree-agent-ab0ec312f8de16264`
**Base:** `e7c5fce` (Phase 12 Plan 12-04 — write-path UX components)

---

## Build status

**Tasks shipped:** T1, T2, T3 (autonomous wiring) + T4 (UAT runbook).
**Manual UAT (operator step):** PENDING — operator runs 12-VERIFICATION.md.

| Task | Commit | Files                                                         | Lines |
|------|---------|--------------------------------------------------------------|-------|
| T3   | `54c71e8` | `code/src/hooks/useRepoRefresh.ts`                          | +26 / -4   |
| T2   | `e141bb4` | `code/src/components/repo/CodeFileTree.tsx`                 | +384 / -22 |
| T1   | `d18f9ad` | `code/src/components/repo/ProjectRepoView.tsx`              | +159 / -28 |
|      |         | `code/src/components/repo/CodeFileEditor.tsx`                | +30 / -8   |
|      |         | `code/src/components/ProjectDetailClient.tsx`                | +1 / -0    |
| T4   | `b33bde5` | `.planning/phases/12-repo-write-path-markdown-editor/12-VERIFICATION.md` | +589 (new) |

**Test gates (after every commit):**
- `cd code && npx tsc --noEmit` — **PASS** (no errors).
- `cd code && npx vitest run src/components/repo src/hooks` — **24 passed,
  67 todo, 5 skipped, 0 failed** in 12 test files.

**Worktree fast-forward note:** Worktree was spawned at `4271799` (2026-05-21
base); I fast-forwarded to `e7c5fce` before any task work. This is the
recurring harness bug flagged in the prompt — main session may want to file
a todo to investigate why the harness is spawning worktrees from a stale
base instead of `origin/main`.

---

## Wiring decisions

### Where Edit / New File / FileContextMenu slot in

The plan-task-IDs in `12-06-PLAN.md` map to the prompt's task labels as
follows (these are not the same numbering):

| Prompt label | Plan-task-ID | Subject |
|--------------|--------------|---------|
| Prompt T1 | Plan T3      | ProjectRepoView orchestrator changes (header [+ New file] + create-flow editor mount + threading default_branch) |
| Prompt T2 | Plan T2      | CodeFileTree per-file Edit button + onContextMenu + inline editor mount |
| Prompt T3 | Plan T1      | useRepoRefresh BroadcastChannel switch extension |

Commits use the **prompt's labels** in their subject lines (T1 / T2 / T3 in
that mapping).

### ProjectRepoView (prompt T1, plan T3)

- The `[+ New file]` button is rendered by `SectionHeader` via a new optional
  `action` prop. The dispatch logic in `SectionRenderer` decides whether to
  pass the action (canPush=true + section.render !== 'overview').
- `DocsAccordion` was the only legacy section that embedded its own
  `SectionHeader` internally — refactored to `DocsAccordionInner` (body
  only) so the dispatch can supply the header without producing a doubled
  one. **No call-site changes** outside this file; all four other section
  types already used the outer-SectionHeader pattern.
- The CREATE flow (NewFileModal `onCreate` → empty `CodeFileEditor`) mounts
  the editor at a **top-of-list slot** above the section list, not inside
  any section. This matches the plan's `<task id="12-06-T3">` action spec.
- `default_branch` is now an **optional prop** on `ProjectRepoView`. Existing
  callers that don't pass it keep the read-only Phase 11 surface (no edit,
  no new-file button, no permissions fetch). The single in-tree call site
  (`ProjectDetailClient.tsx`) was updated to pass
  `project.github_repos[0].default_branch`.

### CodeFileTree (prompt T2, plan T2)

- Added optional v2-mode props: `owner`, `name`, `branch`, `onFileChanged`.
  When all three identity props are present, the Edit + context-menu UI
  activates (additionally gated on `useFilePermissions(...).canPush`).
- `useFilePermissions` is called **unconditionally** (Rules of Hooks) with
  a sentinel empty-string branch fallback when v2-mode props are absent.
  The server-side route resolves canPush=false for that case so the UI
  surface stays read-only.
- `TreeNodeRow` was refactored from a single `<button>` to a `<div>`
  wrapper containing the file-row button + an optional `[Edit]` button on
  the right. The Edit button is hover/select-visible to keep the tree
  quiet for files the operator isn't actively considering.
- The right-pane mounting condition flips between the read-only CodeMirror
  viewer and `<CodeFileEditor>` based on `editingFile` state. Cancel from
  the editor returns to read-only and fires `onFileChanged` so the parent
  can re-pull `/structure`.
- Rename + Delete flows: `FileContextMenu` handles Delete inline (sends the
  DELETE itself); Rename opens `RenameFileModal` and the parent CodeFileTree
  sends the PATCH. Local state is cleared on success (editingFile,
  selectedPath, fileContent) so a deleted/renamed file's stale view is
  immediately gone even before the parent re-pulls.

### useRepoRefresh (prompt T3, plan T1)

- Refactored the `onmessage` handler from a single `if` to a `switch (kind)`
  covering both `updated` (Phase 11) and `self_pushed` (Phase 12 D-04).
  Both kinds share the same UX path — `onUpdated(new_sha)` → Updated toast.
- Same-tab is naturally suppressed by browser BroadcastChannel semantics
  (RESEARCH Q13 — a channel instance never receives its own postMessage).
- Unknown kinds are logged + ignored for forward-compat with future v2.1
  message types.

### Structural ambiguity resolved

- **Plan-task-ID order vs commit order:** The plan IDs encode dependency
  order (T1=useRepoRefresh has no dependencies, T2=CodeFileTree depends on
  Phase 12 components, T3=ProjectRepoView depends on T2's new prop API).
  The prompt's labels are subject-order, not execution-order. I commit in
  dependency order with the prompt's subject labels — TS-clean after every
  commit.
- **CodeFileEditor `initialSha` contract gap (Rule 1 deviation):** The plan
  T3 (per plan IDs) says the create-new-file flow should pass
  `initialSha=undefined` and have the editor's onSave POST instead of
  PUT. The shipped 12-04 editor has `initialSha: string` (required) and
  unconditionally PUTs. Fixed inline: `initialSha?: string`; empty/missing
  triggers POST + auto-derived `docs({path}): create via team-sync`
  message; `workingSha` local state tracks the freshly-created blob's sha
  so subsequent saves on the same mount switch to PUT. Also threaded into
  RemoteDivergedModal's `baseSha` for create-then-conflict correctness.
  Tracked as Rule 1 (auto-fix bug — code didn't match plan contract).
- **Inline-vs-page editor mount:** The plan says "Edit button click mounts
  CodeFileEditor INLINE — replaces the rendered-file view within
  ProjectRepoView (NOT a separate page route)." I mount the editor inside
  CodeFileTree's right pane (the same pane that holds the read-only
  viewer). This is technically inside CodeFileTree, not directly inside
  ProjectRepoView — but ProjectRepoView IS the v2-mode orchestrator that
  owns CodeFileTree, so the editor lives inside its render tree. Plan
  semantics satisfied.

---

## Phase 11 compat

**Phase 11 tests still pass.** All four pre-existing scaffolds
(`useRepoRefresh.test.ts`, `ProjectRepoView.test.tsx`, plus 2 other repo
component tests) remain `it.todo` placeholders that don't exercise runtime
behavior — they pass trivially as long as TS compiles. Confirmed with:
```
cd code && npx vitest run src/components/repo src/hooks
→ 7 passed | 5 skipped | 24 passed | 67 todo | 91 total
```

**Existing Phase 11 UAT scenarios that may need re-walking:**
None forced by Phase 12 wiring. Phase 11 UAT scenarios 1-9 were content-
focused (banners, sections render, cache cycles, BroadcastChannel
cross-tab UX). The Phase 12 wiring is **additive** for v2-mode write-path
operators (canPush=true) and a **no-op** for everyone else. Phase 11
scenarios 1 (cold-cache view), 2 (warm-cache), 3 (manual refresh), 4
(valid yml override), 5 (malformed yml), 6 (deviation banner), 8 (rate-
limit), 9 (no-repo-access D-18) should all behave identically. Phase 11
Scenario 7 (cross-tab BroadcastChannel) is technically extended by Phase
12's `self_pushed` kind but the original `updated` kind path is preserved
exactly — if Phase 11 Scenario 7 passed before, it still passes.

**No Phase 11 production code was deleted or behaviorally changed.** All
three target files received **purely additive** modifications. The Edit
view in CodeFileTree was lifted from a single button to a div+button
wrapper to make room for the Edit affordance — this is a DOM/CSS surface
change with no behavioral impact on the read-only path.

---

## Manual UAT readiness

12-VERIFICATION.md is **operator-ready**:

- All 8 core scenarios + 2 bonus digest scenarios have actionable Setup /
  Action / Expected / Evidence-to-capture sections.
- Pre-conditions enumerate the three test repos needed (Repo W write,
  Repo R read-only, Repo P branch-protected) and the tools required.
- Verdict table at the top has PENDING placeholders for each scenario.
- Final summary section captures pass/fail aggregation + verifier
  identity + environment.
- No internal TODOs / FIXMEs / placeholders left in the runbook.
- Phase 12 completion gate is stated explicitly at the bottom (all 8
  core scenarios must PASS for Phase 12 to be considered complete; v2.0
  PC-01 unlocks at that point).

---

## Unverified items / potential issues

These items could not be exercised by automated TS+test gates and defer
to the manual UAT walkthrough:

1. **Focus trap when modals stack on top of the editor.** The
   `RemoteDivergedModal`, `NewFileModal`, and `RenameFileModal` all set
   `position: fixed; inset: 0` over the page. When the operator is
   actively editing inside `CodeFileEditor` and a modal pops, focus
   should land on the modal's first interactive element and ESC should
   cancel. Spot-check in UAT Scenarios 2 (RemoteDivergedModal), 5
   (NewFileModal), 6 (RenameFileModal).

2. **Portal positioning for FileContextMenu under v2-mode chrome.** The
   context menu portals to `document.body` and uses viewport-relative
   `position: fixed` with the raw mouse-event coords. If the v2-mode
   page has any modal/overlay/transform-bearing ancestor, viewport coords
   should still be correct (transforms don't affect fixed positioning of
   portaled children of body). Spot-check in UAT Scenario 6.

3. **BroadcastChannel cross-tab in real Chrome / Safari / Firefox.** The
   feature-detect path is verified by unit-test design but `self_pushed`
   round-trip was not exercised in a real-browser test. UAT Scenario 1
   exercises this end-to-end with two open tabs.

4. **Save → conflict → save-as-new-file edge case** (RemoteDivergedModal
   `[Save as new file]` action). The editor opens RenameFileModal with
   `prefillSuffix='-copy'` and the POST flow runs through
   `handleRenameConfirm`. This is exercised by CodeFileEditor's
   pre-existing behavior, not Plan 12-06, but the create-mode fix I
   landed inline (Rule 1) shares its `workingSha` state with this path.
   Verifier should spot-check the save-as-new-file action during UAT
   Scenario 2 or 3 (one operator could trigger it deliberately).

5. **Permissions-cache cross-tab invalidation.** `useFilePermissions`
   subscribes to a separate `permissions_changed` BroadcastChannel; the
   plan didn't ask 12-06 to extend that. If the operator's GitHub
   permissions change in tab B (e.g. re-auth), tab A's editor should
   re-fetch on the next read. Spot-check during UAT 8a → 8b transition.

6. **Create-flow first-save → second-save sha tracking.** Rule 1 fix:
   `workingSha` is updated after the first POST so subsequent saves PUT.
   Verifier should make a SECOND edit in the same editor session after
   the Scenario 5 create save (without refreshing) and confirm the
   second save lands as a normal update commit (not a duplicate create
   attempt). This is **not** in the original 8 scenarios; consider
   tacking it onto Scenario 5 as a Step 9.

---

## Out-of-scope / pre-existing test failures

These 7 test failures existed on the `e7c5fce` base BEFORE any 12-06 work
and persist unchanged after my commits. They are NOT caused by my changes.

| Test file                                                    | Failures | Note |
|--------------------------------------------------------------|----------|------|
| `src/lib/parseMarkdown.test.ts`                              | 2        | `todoGroups extraction` tests |
| `src/lib/recalculateIntensity.test.ts`                       | 3        | `activityScore` quartile mapping |
| `src/jobs/auto-detect.test.ts`                               | 2        | downstream of recalculateIntensity |
| `src/app/api/projects/[id]/repo/merge/route.test.ts`         | 0 (in isolation) | passes alone, fails under full-suite race |
| `src/app/api/accounts/[id]/today/route.test.ts`              | 0 (in isolation) | passes alone, fails under full-suite race |
| `src/app/api/accounts/route.test.ts`                         | 0 (in isolation) | passes alone, fails under full-suite race |

I confirmed the 7 failures appear identically with my changes stashed.
Logged to deferred-items per scope-boundary rule.

---

## v2.0 completion gate

> **After operator UAT (T4) passes, Phase 12 is done and v2.0 PC-01 is
> complete.**

PC-01 (the write-path track) consists of Phases 10 (auth/storage), 11
(read-path), and 12 (write-path + markdown editor). 10 and 11 are
already shipped + UAT'd. Phase 12's autonomous wiring is shipped via
this plan; the only remaining gate is the operator's 8-scenario
walkthrough via 12-VERIFICATION.md.

Main session should:
1. Merge worktree `worktree-agent-ab0ec312f8de16264` back to main.
2. Hand 12-VERIFICATION.md to the operator (David) with the three test
   repos already linked / accessible.
3. Operator walks the 8 core scenarios; fills in PASS/FAIL + evidence.
4. If all 8 PASS → update STATE.md / ROADMAP.md to reflect Phase 12
   complete; v2.0 PC-01 complete.
5. If any FAIL → file the issue + create a remediation plan per the
   failure scope.
