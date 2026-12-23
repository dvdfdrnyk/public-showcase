---
target_milestone: v2.1
resolves_phase: 17
severity: low
created: 2026-05-26
source: Phase 17 Plan 17-05 SUMMARY (known stubs) + gsd-verifier (criterion 5 PARTIAL)
---

# Persist write-back for sub-issue pin/reset + context-files attach (Phase 17 stubs)

Phase 17 Plan 17-05 shipped these two surfaces as **display-functional but non-persisting** —
the UI renders and behaves correctly in-session, but the round-trip mutation to GitHub/Mongo
is a thin follow-up.

## Stub 1 — SubIssueRollup pin/reset write-back (INBOX-05)

- `InboxItemDetail.patchEstimate` (~lines 208-210) sets local React state only.
- The "manual override" pin and "Reset to auto-sum" actions do not PATCH the parent Issue's
  frontmatter `rollup` field. On reload the pinned/reset state is lost.
- The route exists (PATCH `/api/projects/[id]/inbox/[issueNumber]`); wire the UI action to it.
- INBOX-05's auto-sum math + AUTO-SUMMED/MANUALLY-PINNED badge + stale-warning toast all
  ship and work — only the persist of the pinned value is missing.

## Stub 2 — context-files +ATTACH persist (INBOX-03)

- The +ATTACH affordance in the context-files sidebar is display-functional; the persist call
  to `POST /api/projects/[id]/inbox/[issueNumber]/context-files` (route exists from 17-03) is
  not wired from the UI button.
- Detach + initial render of `context_files` frontmatter work.

## Acceptance

- Pinning a parent estimate, reloading the Issue → pinned value + MANUALLY PINNED badge persist.
- Reset-to-auto-sum, reloading → reverts to AUTO-SUMMED with recomputed value.
- Attaching a context file via the UI, reloading → file appears in `context_files` frontmatter
  and is committed to the linked repo via the Phase 12 substrate.
