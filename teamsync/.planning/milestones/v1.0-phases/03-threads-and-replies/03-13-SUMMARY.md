---
phase: 03-threads-and-replies
plan: 13
subsystem: frontend-markdown
tags: [markdown, react-markdown, headings, image-upload, keyboard-shortcuts, gap-closure]
dependency_graph:
  requires: []
  provides: [heading-rendering, markdown-image-syntax, keyboard-shortcuts-bold-underline]
  affects: [MarkdownRenderer, ReplyComposer]
tech_stack:
  added: []
  patterns: [react-markdown-component-overrides, textarea-keyboard-shortcut-handler, requestAnimationFrame-cursor-restore]
key_files:
  created: []
  modified:
    - code/src/components/MarkdownRenderer.tsx
    - code/src/components/ReplyComposer.tsx
decisions:
  - h1-h6 overrides added inside existing components prop of ReactMarkdown — no wrapper changes needed
  - requestAnimationFrame defers setSelectionRange until after React re-render to avoid stale DOM
  - e.metaKey added alongside e.ctrlKey to support macOS Cmd+B / Cmd+U
  - removePendingImage cleanup regex /n{3,}/g prevents stacked blank lines after image removal
metrics:
  duration: 4min
  completed_date: "2026-03-16"
  tasks_completed: 3
  files_modified: 2
---

# Phase 03 Plan 13: Markdown Heading Overrides, Image Syntax Fix, and Keyboard Shortcuts Summary

**One-liner:** Fixed three markdown pipeline gaps — h1-h6 Tailwind override rendering, `![](attachment:id)` syntax for pasted images, and Ctrl+B/Ctrl+U textarea keyboard shortcuts.

---

## Tasks Completed

| Task | Name | Commit | Files |
|------|------|--------|-------|
| 1 | Add h1-h6 component overrides to MarkdownRenderer | 0a726f4 | code/src/components/MarkdownRenderer.tsx |
| 2 | Fix ReplyComposer to insert markdown image syntax on paste/file-select | f9c7861 | code/src/components/ReplyComposer.tsx |
| 3 | Add Ctrl+B and Ctrl+U keyboard shortcuts to ReplyComposer textarea | fc148ac | code/src/components/ReplyComposer.tsx |

---

## What Was Built

### Task 1 — MarkdownRenderer heading overrides

Added six heading component overrides (`h1` through `h6`) inside the existing `components` prop of the ReactMarkdown element. Each override applies explicit Tailwind classes for font size, weight, color, margin, and line-height, bypassing Tailwind's CSS base reset which strips all default heading styles.

- h1: `text-2xl font-bold` — largest heading
- h2: `text-xl font-semibold`
- h3: `text-lg font-semibold`
- h4: `text-base font-medium`
- h5: `text-sm font-medium uppercase tracking-widest` — label style
- h6: `text-xs font-medium uppercase tracking-widest` — label style

### Task 2 — Markdown image syntax fix

Changed `handleImageFile` in ReplyComposer from inserting bare `attachment:${id}` tokens to valid markdown image syntax `![](attachment:${id})`. react-markdown only converts markdown image syntax to `<img>` elements — bare `attachment:` tokens were never parsed and displayed as plain text.

Four locations updated consistently:
1. `const tag` declaration (cursor-position insertion)
2. Fallback `setBody` when `textareaRef` is null
3. `removePendingImage` body cleanup
4. `handleSubmit` `finalBody.replace` for pending-to-real-id substitution

### Task 3 — Ctrl+B / Ctrl+U keyboard shortcuts

Added `handleKeyDown` function inside ReplyComposer that intercepts `Ctrl+B` (Windows/Linux) and `Cmd+B` (macOS) to wrap selected text in `**...**`, and `Ctrl+U` / `Cmd+U` to wrap in `<u>...</u>`. The handler:
- Reads `selectionStart` / `selectionEnd` from `e.currentTarget`
- Calls `e.preventDefault()` only when syntax matched (other Ctrl shortcuts unaffected)
- Updates body state with wrapped text
- Uses `requestAnimationFrame` to defer `setSelectionRange` until after React re-render
- Places cursor inside markers when no text is selected (ready to type)

---

## Deviations from Plan

None — plan executed exactly as written.

---

## Verification Results

- `grep -c "h[123456](" src/components/MarkdownRenderer.tsx` → 6 (matches expected)
- `grep "!\[\](attachment:" src/components/ReplyComposer.tsx` → 4 matches (tag, fallback, removePendingImage, finalBody.replace)
- `grep "const tag = \`attachment:" src/components/ReplyComposer.tsx` → 0 (old bare syntax gone)
- `grep "handleKeyDown\|setSelectionRange" src/components/ReplyComposer.tsx` → both present
- TypeScript: no errors in modified files (pre-existing errors in gridfs.ts, route.ts, ThreadCard.tsx, ThreadList.tsx are out of scope)

---

## Self-Check: PASSED

- code/src/components/MarkdownRenderer.tsx: FOUND
- code/src/components/ReplyComposer.tsx: FOUND
- commit 0a726f4 (Task 1): FOUND
- commit f9c7861 (Task 2): FOUND
- commit fc148ac (Task 3): FOUND
