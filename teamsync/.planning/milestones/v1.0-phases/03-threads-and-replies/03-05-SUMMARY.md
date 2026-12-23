---
phase: 03-threads-and-replies
plan: "05"
subsystem: ui-components
tags: [react-markdown, gfm, xss-sanitize, modal, thread-creation]
dependency_graph:
  requires: [03-02, 03-03, 03-04]
  provides: [MarkdownRenderer, ThreadModal]
  affects: [03-07]
tech_stack:
  added: [react-markdown, remark-gfm, rehype-sanitize]
  patterns: [ProjectModal-structural-pattern, attachment-protocol-resolver]
key_files:
  created:
    - code/src/components/MarkdownRenderer.tsx
    - code/src/components/ThreadModal.tsx
  modified:
    - code/package.json
    - code/package-lock.json
decisions:
  - "Plain div wrapper used in MarkdownRenderer instead of prose classes — @tailwindcss/typography not installed"
metrics:
  duration: 2min
  completed_date: "2026-03-16"
  tasks: 2
  files: 4
---

# Phase 3 Plan 05: Markdown Renderer and Thread Modal Summary

**One-liner:** GFM rendering with rehype-sanitize XSS protection and attachment: protocol resolver, plus thread creation modal following exact ProjectModal structural pattern.

---

## Tasks Completed

| # | Task | Commit | Files |
|---|------|--------|-------|
| 1 | Install markdown libs and create MarkdownRenderer | 3774980 | code/package.json, code/package-lock.json, code/src/components/MarkdownRenderer.tsx |
| 2 | Create ThreadModal component | bf45c80 | code/src/components/ThreadModal.tsx |

---

## What Was Built

### MarkdownRenderer (`code/src/components/MarkdownRenderer.tsx`)

Named export `MarkdownRenderer` that renders GitHub-Flavored Markdown with:
- `react-markdown` as the renderer
- `remark-gfm` for GFM extensions (tables, strikethrough, task lists)
- `rehype-sanitize` for XSS protection
- Custom `img` component: resolves `attachment:<file_id>` src to `/api/files/<file_id>` with `max-w-lg w-full` class
- Custom components for `p`, `code`, `a`, `ul`, `ol`, `blockquote` — all themed to dark palette (#EFECE7 text, #121212 backgrounds, #2E2E2E borders)
- Plain div wrapper (not prose classes — `@tailwindcss/typography` is absent from the project)

### ThreadModal (`code/src/components/ThreadModal.tsx`)

Default export `ThreadModal` for new thread creation with:
- Exact ProjectModal structural pattern: `fixed inset-0 z-40`, `bg-black/70` backdrop, `bg-[#232323] border border-[#383838]` panel
- Synopsis input (required, maxLength 500, autoFocus) + body textarea (optional, GFM-aware, resize-y, 6 rows)
- `Escape` key handler via `useEffect` with `keydown` listener
- `POST /api/projects/${projectId}/updates` with `{ synopsis, body }`
- Form reset on open via `useEffect([isOpen])`
- Loading spinner with `animate-spin` during submission
- Inline error display, `disabled:opacity-40` on buttons during submit
- Ivory CTA (`bg-[#EFECE7] text-[#121212]`) + ghost cancel button

---

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Missing critical detail] Used plain div wrapper instead of prose classes**
- **Found during:** Task 1
- **Issue:** Plan said "if absent, use plain div class" — `@tailwindcss/typography` confirmed absent in package.json
- **Fix:** Used `className="text-sm text-[#EFECE7] leading-relaxed"` instead of `prose prose-sm max-w-none`
- **Files modified:** code/src/components/MarkdownRenderer.tsx
- **Commit:** 3774980

### Pre-existing Test Failures (Out of Scope)

Two test failures in `src/app/api/projects/[id]/route.test.ts` (DELETE archive behavior) were confirmed pre-existing via `git stash` verification — identical failures before and after this plan's changes. Not introduced by this plan and out of scope per scope boundary rules.

---

## Self-Check

- [x] `code/src/components/MarkdownRenderer.tsx` — exists
- [x] `code/src/components/ThreadModal.tsx` — exists
- [x] Commit 3774980 — Task 1 (markdown libs + MarkdownRenderer)
- [x] Commit bf45c80 — Task 2 (ThreadModal)
- [x] `node -e "require('react-markdown'); require('remark-gfm'); require('rehype-sanitize'); console.log('ok')"` — prints "ok"

## Self-Check: PASSED
