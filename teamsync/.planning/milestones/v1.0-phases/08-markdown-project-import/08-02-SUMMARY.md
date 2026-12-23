---
phase: 08-markdown-project-import
plan: "02"
subsystem: ui-components
tags: [markdown-import, drag-drop, project-form, modal]
dependency_graph:
  requires: [08-01]
  provides: [markdown-import-ui, drag-drop-modal, import-button-form]
  affects: [ProjectModal, ProjectForm]
tech_stack:
  added: []
  patterns: [prop-threading, useEffect-on-prop-change, hidden-file-input, FileReader-async]
key_files:
  created: []
  modified:
    - code/src/components/ProjectModal.tsx
    - code/src/components/ProjectForm.tsx
decisions:
  - droppedFile-prop-threading: Pass dropped file as prop from ProjectModal to ProjectForm, reset via onDropHandled callback — avoids ref-forwarding or imperative handle, keeps state co-located
  - initiateImport-isDirty-check: isDirty check at initiateImport call site allows conflict warning to trigger correctly for both button and drag-drop paths
metrics:
  duration: "2min"
  completed_date: "2026-03-18"
  tasks_completed: 2
  files_modified: 2
---

# Phase 8 Plan 02: ProjectModal drag-drop + ProjectForm import UI Summary

Wired markdown import end-to-end in the UI: drag-and-drop ring on the modal panel (ProjectModal) plus the import button, conflict warning, error message, and filename badge inside ProjectForm — using FileReader + parseMarkdown from 08-01.

## What Was Built

**ProjectModal.tsx** — drag-and-drop shell:
- `dragActive` state drives `ring-2 ring-[#EFECE7]/20 border-[#EFECE7]/50` visual on the modal panel div when dragging a file over it in create mode
- `droppedFile` state passed as prop to `ProjectForm`; reset by `onDropHandled` callback
- `onDragOver` / `onDragLeave` / `onDrop` handlers on the modal panel div; guarded by `mode === 'create'`
- `onDragLeave` uses `e.currentTarget.contains(e.relatedTarget)` to avoid false triggers from child elements
- `onSuccess` clears `droppedFile` in addition to existing cleanup

**ProjectForm.tsx** — full import state machine:
- New props: `droppedFile?: File | null`, `onDropHandled?: () => void`
- New imports: `useRef` added to existing React import; `parseMarkdown` + `ParsedFields` from `@/lib/parseMarkdown`; `normalizeSlug` from `@/lib/slugify`
- New state: `importedFileName`, `importError`, `pendingFile`, `showConflictWarning`, `fileInputRef`
- `applyParsedFields`: sets all form state from `ParsedFields`; sets `trackingMode` to `'auto'` + `trackingOverridden: false` if paths present, else `'manual'`
- `handleFile`: reads file text with `FileReader`; calls `parseMarkdown`; shows error if no title, else calls `applyParsedFields` and sets filename badge
- `initiateImport`: checks `isDirty` — shows conflict warning if dirty, imports directly if clean
- `handleFileInputChange`: triggers `initiateImport` then resets `e.target.value = ''` to allow same-file re-select
- `clearImport`: resets all fields and all import state
- `useEffect` on `droppedFile`: calls `initiateImport` and then `onDropHandled?.()` when prop changes
- JSX import section (create mode only): import button → filename badge (post-import), hidden file input, inline error, conflict warning with [Import anyway] / [Cancel], divider

## Deviations from Plan

None — plan executed exactly as written.

## Verification

- `npx tsc --noEmit`: zero errors in ProjectModal.tsx and ProjectForm.tsx (6 pre-existing errors in other files, unrelated to this plan)
- `npm run test:run`: 26 test files passed, 164 tests passed, 0 failures
- Manual verification required (per plan's verification section):
  - New Project modal shows import button above Title field with divider below — create mode only
  - Edit Project modal shows no import button
  - Import button opens OS file picker filtered to .md
  - Valid .md import pre-fills all fields and shows filename badge
  - x in badge clears all fields and restores import button
  - Drag .md onto modal triggers same import flow
  - Conflict warning appears when form has content; Cancel leaves fields unchanged; Import anyway replaces fields
  - .md with no # heading shows error below button; fields unchanged
  - Same file selectable twice in a row (e.target.value = '' reset)

## Self-Check: PASSED

| Item | Status |
|------|--------|
| code/src/components/ProjectModal.tsx | FOUND |
| code/src/components/ProjectForm.tsx | FOUND |
| Commit bc8e694 (Task 1) | FOUND |
| Commit b8e97f5 (Task 2) | FOUND |
