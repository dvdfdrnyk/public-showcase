---
created: 2026-03-21T03:13:10.342Z
title: Fix TodoSection inconsistencies — ownership checks and import format
area: ui
files:
  - code/src/components/TodoSection.tsx
  - code/src/lib/parseTodoMarkdown.ts
---

## Problem

Two distinct bugs in `TodoSection.tsx` identified during the task section build-out:

**1. Missing ownership check on structural modifications**

When a task is modified structurally (basic → heading format via "Add step", or heading → structured format via subtask promotion, or reverse via deletion that triggers demotion), there is no check that the modifying user has claimed the task. Claimed tasks should gate structural changes to the claimer only — adding or removing steps should be blocked (or at minimum warn) if the task is claimed by a different user.

The claim data is available via `claimContext.claims` and `claimContext.currentUserId`, but the mutation handlers (`handleAddSub`, `handlePromoteSubToChild`, `handleCommitPromotion`, `handleDelete` with demotion) do not consult it before writing.

**2. Bulk .md import creates Structured format instead of Heading format**

In `handleImportFile`, imported groups are mapped with `children` populated from `group.children`. This means any group with nested items (e.g. `## Heading` → `### Sub` → `- item`) arrives as a `ChildTodoItem` structured format rather than Heading format.

The correct behavior: import groups should produce a `TodoItem` with flat `subtodos[]` (Heading format) unless the source markdown explicitly has a three-level nesting (Task Header → Task → Subtask). Two-level markdown (`# Heading` + `- items`) should always land as Heading format.

Hierarchy reference:
- Level 1: Task Header (`TodoItem`, top-level, collapsible group label)
- Level 2: Task (`SubTodoItem` flat / `ChildTodoItem`) — added via "Add new Task…"
- Level 3: Subtask (`SubTodoItem` inside a `ChildTodoItem`) — added via "Add new Subtask…"

## Solution

**Issue 1:** Before executing any mutation that changes structure, check `claimContext?.claims` for the affected `_id`. If claimed by a different user, block the action and call `onShowToast` with a message like `"[Task] is claimed by [Name] — ask them to make this change"`. No UI change needed beyond the toast guard.

**Issue 2:** In `handleImportFile`, flatten `group.children` into `subtodos` instead of passing them as `children`. Only preserve the three-level structure if `parseTodoMarkdown` returns explicit grandchild items (which would require a source with `### Sub-heading` + `- items` under a `## Heading` under a `# Top`). For the common two-level case (`# Heading` + `- items`), map `group.children` items as additional `SubTodoItem` entries in `subtodos[]`.
