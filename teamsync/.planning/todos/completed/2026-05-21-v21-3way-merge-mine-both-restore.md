---
title: "Restore full 3-way merge in migrate-wizard step 3 — populate v1_content + enable Mine/Both pickers"
created: 2026-05-21
target_milestone: v2.1
priority: medium
source: "Round-2 plan-check Phase 10 NEW-MED-1 (.planning/phases/10-github-auth-storage-hybrid-foundation/PLAN-CHECK-2026-05-21-round2.md)"
related:
  - .planning/phases/10-github-auth-storage-hybrid-foundation/10-04-PLAN.md (T3 + T7)
  - .planning/phases/10-github-auth-storage-hybrid-foundation/10-06-PLAN.md (UAT scenarios)
  - .planning/phases/10-github-auth-storage-hybrid-foundation/10-CONTEXT.md (D-NEW-6 walkthrough decision)
---

# Restore full 3-way merge — populate v1_content + enable Mine/Both pickers

## Context

Phase 10 v2.0 D-NEW-6 (resolves round-1 HIGH-3) restored the **structural** 3-way merge UI in wizard step 3 — `<DiffPicker />` renders side-by-side `template_content` vs `existing_content` with 4 picker options (Mine / Theirs / Both / Custom).

However, the round-2 plan-check (`.planning/phases/10-github-auth-storage-hybrid-foundation/PLAN-CHECK-2026-05-21-round2.md` NEW-MED-1) surfaced that `v1_content` is **always null** in v2.0:

- `code/src/app/api/projects/[id]/github/preview/route.ts` (Plan 10-04 T3 line 241) hardcodes `v1_content: null` in every entry.
- No server-side fetch of v1 thread/reply content from MongoDB.
- No client-side mechanism to derive v1 content from existing Project paths.

**Effective v2.0 behavior:**

- **"Theirs"** (use template) → works.
- **"Custom"** (textarea edit) → works.
- **"Mine"** (use v1 content) → button disabled / no-op (no v1 content to pick).
- **"Both"** (interleave v1 + repo) → yields `separator + repo_content` only — degraded.

User accepted this trade-off on 2026-05-21 ("Accept as v2.0 reality; defer Mine/Both fix to v2.1") to keep v2.0 scope tight and avoid an additional API route + thread-fetch wiring task.

## v2.1 work

### Option A — Server-side v1_content fetch + real diff library (preferred)

**Two-part fix:**

**A1. Server-side v1_content fetch.** Extend `code/src/app/api/projects/[id]/github/preview/route.ts` to fetch v1 markdown content per "logical path" mapping:

1. Define a mapping table from migration template path → v1 source. Likely:
   - `digests/{YYYY-MM-DD}.md` → concat all thread synopses for that day from `Thread` + `Reply` collections.
   - `contacts/{name}.md` or `notes/{slug}.md` → outreach profile: per-project Notes/Contacts thread aggregation.
   - Profile-specific (coding template) → no v1 source; leave null.
2. For each `files[]` entry, populate `v1_content` from the mapping (or null if no source).
3. Wizard step 3 picker auto-enables Mine + recomputes Both content to interleave v1 + repo with markdown separators.

**A2. Real diff library.** `MigrateRepoWizard.tsx` Plan 10-04 T7 was spec'd to use `react-diff-viewer` OR `@codemirror/merge` (per Plan 10-04 line 77's "Diff library decision — pick during T7 implementation"). The v2.0 executor deferred this because the orchestrator constraint forbade `package.json` modifications during Wave 2 (Wave 1 had added @octokit deps, but no diff lib). The wizard currently renders the 3-column diff as inline `<pre>` panels — structurally correct, visually basic. v2.1 work should add either:
   - `react-diff-viewer-continued` (Phase 11 / Phase 12 may not share use, so isolated add)
   - `@codemirror/merge` (potential synergy with Phase 11's CodeMirror viewer + Phase 12's CodeMirror editor — single CodeMirror surface for everything)

Picking `@codemirror/merge` is recommended for v2.1 because it folds into the CodeMirror investment Phase 11/12 already make.

**Estimated effort:** 1 new task in revised Plan 10-04 (T3 extension for v1_content) + 1 task for diff library wiring in T7 + UAT scenario updates in Plan 10-06.

### Option B — Hide Mine/Both in v2.0; restore in v2.1 (cleanliness pass)

Alternatively: revise Plan 10-04 T7 to render only Theirs + Custom in v2.0 (cleaner UX — no disabled buttons), and add Mine + Both back in v2.1 alongside Option A. This was offered as a fix option but not selected; recording here for completeness.

## Acceptance for closure

- `code/src/app/api/projects/[id]/github/preview/route.ts` returns non-null `v1_content` for paths with a documented v1 source mapping.
- Wizard step 3 "Mine" picker option is enabled and selectable when `v1_content !== null`.
- Wizard step 3 "Both" picker correctly interleaves v1 + repo content.
- Plan 10-06 UAT scenario covers Mine + Both end-to-end (not just structural-but-disabled).
- This todo file is moved to `.planning/todos/done/`.

## Tags

`v2.1` `phase-10` `wizard` `3-way-merge` `accepted-debt`
