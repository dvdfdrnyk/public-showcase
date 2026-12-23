---
phase: 03-threads-and-replies
plan: 08
subsystem: threads-ui
tags: [threads, ui, verification, human-review, gaps]
dependency_graph:
  requires:
    - 03-07  # Complete threads UI built in Plans 01-07
  provides:
    - Human verification results for all 10 THRD requirements
    - Gap list for closure (THRD-02, THRD-06, THRD-07, THRD-08, THRD-10-body)
  affects:
    - Phase 3 gap-closure work

tech_stack:
  added: []
  patterns: []

key_files:
  created: []
  modified: []

key_decisions:
  - "6/10 THRD requirements approved; 5 gaps require follow-up fixes before phase can be marked complete"
  - "THRD-07 sort-order gap: pin/unpin should restore original sort position (by updated_at), not treat the pin action itself as an edit"
  - "THRD-06 markdown gap: MarkdownRenderer not rendering in synopsis or reply bodies as visually expected"
  - "THRD-08 image gap: pasted/attached images do not render inline in submitted replies"
  - "THRD-02 toast gap: no success toast fires on new thread creation"

patterns-established: []

requirements-completed: []

metrics:
  duration: N/A (human verification checkpoint)
  completed_date: "2026-03-16"
  tasks_completed: 1
  files_changed: 0
---

# Phase 3 Plan 8: Human Verification Checkpoint Summary

**Human verification of 10 THRD requirements returned 6 approved and 5 gaps — markdown rendering, toast feedback on thread creation, paste-image rendering, pin sort-order/icon/feedback, and missing thread body display/edit all need gap-closure fixes.**

## Performance

- **Duration:** N/A (human verification; no code execution)
- **Completed:** 2026-03-16
- **Tasks:** 1 (checkpoint verified by human)
- **Files modified:** 0

## Verification Results

| Req     | Status   | Description                                      |
| ------- | -------- | ------------------------------------------------ |
| THRD-01 | APPROVED | Thread list visible, pinned threads at top       |
| THRD-02 | GAP      | No toast on new thread creation                  |
| THRD-03 | APPROVED | Replies work correctly                           |
| THRD-04 | APPROVED | Editing replies works (dirty-state cancel, save) |
| THRD-05 | APPROVED | Deleting own replies works (soft-delete)         |
| THRD-06 | GAP      | Markdown not rendering in synopsis or replies    |
| THRD-07 | GAP      | Three issues — see detail below                  |
| THRD-08 | GAP      | Pasted/attached images do not render in replies  |
| THRD-09 | APPROVED | Synopsis history archived correctly              |
| THRD-10 | GAP      | Thread body not displayed or editable anywhere   |

**Result: 6/10 approved. 4 gaps + 1 additional gap (THRD-10 body) require fixes.**

## Gap Detail

### THRD-02 — Missing toast on thread creation

New threads are created and appear in the list, but no success toast fires to confirm the action to the user. The `ThreadModal` submit handler does not call the toast system after a successful POST.

### THRD-06 — Markdown not rendering in synopsis or replies

`MarkdownRenderer` component exists but markdown is rendering as raw text in both the thread synopsis area and reply bodies. Likely cause: `MarkdownRenderer` is not being used where raw synopsis/body text is displayed — plain text nodes or `<p>` tags are rendering the string directly instead of passing through `react-markdown`.

### THRD-07 — Three pin/unpin issues

1. **No toast when pinning/unpinning** — pin action fires no user feedback.
2. **Pin icon style wrong** — icon should be outline when unpinned and filled/solid when pinned. Currently showing the same style in both states.
3. **Unpinning restores wrong sort position** — after unpinning, the thread should return to its natural position by `updated_at` descending. Currently the unpin appears to keep the thread in a post-pin position rather than restoring true `updated_at` order. Only real content edits and new additions should affect sort — pinning itself must not mutate `updated_at`.

### THRD-10 — Thread body not displayed or editable

The `body` field (description) of a created thread is not rendered anywhere in the thread UI — neither in the collapsed card view nor when expanded. Additionally, there is no affordance to edit the body after creation; only the title and synopsis have inline edit controls. The `body` must be displayed (likely below the title in the card header or as a non-collapsible section above replies) and an inline edit path must be provided matching the existing title/synopsis edit pattern.

### THRD-08 — Pasted/attached images do not render in replies

Images are pasted into the reply composer and an `attachment:<placeholder>` token is inserted in the textarea. However, after the reply is submitted, the rendered reply body shows the raw `attachment:` token as text rather than expanding it to an `<img>` tag. The `MarkdownRenderer` custom image protocol handler is likely missing or not wired to the GridFS serve route.

## Accomplishments

- Verified 6 of 10 THRD requirements are fully working end-to-end in the browser
- Thread list, reply CRUD (create/edit/soft-delete), synopsis history, and inline title editing all approved
- Pinned-first sorting fundamentally works; pin icon appearance and sort-restoration behavior need polish

## Deviations from Plan

None — this plan is a human verification checkpoint with no code execution. Gaps found during review are expected outputs, not deviations.

## Issues Encountered

None during the checkpoint itself. 4 gaps discovered during human verification will be addressed in a follow-up gap-closure plan.

## User Setup Required

None.

## Next Phase Readiness

Phase 3 is NOT complete. 5 gaps must be closed before phase can be marked complete.

**Blockers for phase completion:**
- THRD-02: Add success toast to ThreadModal after POST /api/projects/:id/updates
- THRD-06: Wire MarkdownRenderer into synopsis display and reply body rendering
- THRD-07: Fix pin icon style (outline/filled), add pin/unpin toast, fix unpin sort-order restoration
- THRD-08: Wire MarkdownRenderer custom image protocol to render attachment: tokens as GridFS img tags
- THRD-10 (body): Display thread body in ThreadCard and add inline edit affordance matching title/synopsis pattern

---
*Phase: 03-threads-and-replies*
*Completed: 2026-03-16*

## Self-Check: PASSED

- 03-08-SUMMARY.md: written to disk
- No code files modified (verification-only plan — correct)
- 5 gaps documented with actionable fix descriptions
