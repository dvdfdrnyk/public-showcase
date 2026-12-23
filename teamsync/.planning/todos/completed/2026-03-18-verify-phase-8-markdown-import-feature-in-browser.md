---
created: 2026-03-18T21:55:46.784Z
title: Verify Phase 8 markdown import feature in browser
area: ui
files:
  - code/src/components/ProjectModal.tsx
  - code/src/components/ProjectForm.tsx
  - code/src/lib/parseMarkdown.ts
  - code/project-import-guide.md
  - .planning/phases/08-markdown-project-import/08-04-PLAN.md
---

## Problem

Phase 8 (markdown project import) execution is complete — plans 08-01, 08-02, 08-03 all shipped — but checkpoint plan 08-04 requires human browser verification before the phase can be marked complete. The phase is blocked at the checkpoint and cannot be closed without this step.

Run `/gsd:verify-work 8` in a fresh session to perform the UAT.

## Solution

Start dev server (`cd code && npm run dev`) and run the 8 checkpoint tests from 08-04-PLAN.md:

1. **Import button create-only** — button visible in New Project modal, hidden in Edit modal
2. **Button import fills all fields** — title, description, body, tags (3 chips), paths (2 inputs), tracking mode = Auto; filename badge appears
3. **Dismiss badge (×)** — all fields clear, import button returns
4. **Drag-and-drop import** — drag `.md` onto modal panel → same result as button import
5. **Conflict warning** — import when form has content → warning inline; Cancel leaves fields unchanged; Import anyway replaces all
6. **No-title error** — file with no `#` heading → error "No title found — file must contain a # heading."; fields unchanged
7. **Same-file re-select** — second import of same file triggers conflict warning; works correctly
8. **Full create flow** — import + edit title + click Create → project saved with correct data

Prepare two test files before starting (content in 08-04-PLAN.md):
- `test-import.md` — has all 5 sections
- `test-no-title.md` — no `#` heading

Type "approved" to the checkpoint prompt when all 8 tests pass.
