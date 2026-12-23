---
phase: 17-pc03-inbox-foundation
plan: FOLLOWUP-persist
subsystem: ui
tags: [inbox, github-issues, frontmatter, rollup, wikilink, context-files, persistence]

# Dependency graph
requires:
  - phase: 17-pc03-inbox-foundation
    provides: "PATCH /inbox/[issueNumber] + POST /context-files routes (17-03), updateIssue lib-gate + updateFrontmatter merge (17-02), SubIssueRollup/RollupBadge + EstimatePicker UI (17-05)"
  - phase: 19-pc06-wikilink
    provides: "ContextFilesPanel dual-syntax (path / [[wikilink]]) read surface (19-05)"
provides:
  - "Sub-issue pin/reset rollup write-back persists to parent Issue frontmatter (rollup + estimated_time.manual)"
  - "Context-file +ATTACH UI affordance persists via POST context-files route"
  - "updateIssue lib-gate now merges rollup/estimated_time keys (symmetric with actual_time)"
affects: [inbox, timeline, sub-issue-rollup]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Frontmatter-key write-back rides the existing GET->updateFrontmatter->PATCH merge path (no new mutation route)"
    - "Reload-after-write (void load()) so persisted frontmatter is the rendered source of truth, not optimistic-only local state"

key-files:
  created:
    - code/src/components/wikilink/ContextFilesPanel.test.tsx
  modified:
    - code/src/lib/inbox/issues.ts
    - code/src/app/api/projects/[id]/inbox/_shared.ts
    - code/src/app/api/projects/[id]/inbox/[issueNumber]/route.ts
    - code/src/components/inbox/InboxItemDetail.tsx
    - code/src/components/wikilink/ContextFilesPanel.tsx

key-decisions:
  - "Persist rollup/estimated_time via the existing PATCH route + lib-gate frontmatter merge rather than a new route — symmetric with actual_time, keeps YAML serialization server-side, client stays free of the yaml dependency"
  - "estimatedTime=null clears the pinned manual value (reset-to-auto path); rollup/estimate are NOT state transitions so search-cache invalidation stays gated on `state` (D-PP-02)"
  - "Attach affordance persists plain repo-relative paths only (route AttachBodySchema charset); existing [[wikilink]] dual-syntax rendering left untouched (C-43)"

patterns-established:
  - "Optional UI-enabling props (issue_number/onAttached) keep ContextFilesPanel usable as a read-only mount elsewhere while enabling write on the inbox detail mount"

requirements-completed: []

# Metrics
duration: ~35min
completed: 2026-05-27
---

# Phase 17 Plan FOLLOWUP-persist: Inbox Persist Write-back Summary

**Wired the two display-functional Phase 17 stubs — sub-issue pin/reset rollup and context-file +ATTACH — to their existing 17-03 routes so frontmatter (rollup, estimated_time.manual, context_files) persists across reload.**

## Performance

- **Duration:** ~35 min
- **Completed:** 2026-05-27T01:20:57Z
- **Tasks:** 2
- **Files modified:** 5 (+1 created)

## Accomplishments
- **Pin/reset persist (INBOX-05):** `SubIssueRollup` "Pin" now PATCHes `rollup='manual'` + the pinned `estimated_time.manual`; "Reset to auto-sum" PATCHes `rollup='auto'` and clears the pin. On reload the badge (AUTO-SUMMED / MANUALLY PINNED) reflects persisted state. The EstimatePicker's own `onChange` (`patchEstimate`) now persists `estimated_time` instead of setting local state only.
- **Context-file +ATTACH persist (INBOX-03):** `ContextFilesPanel` gained an additive path-input + +ATTACH button (gated on `issue_number`) that POSTs to the 17-03 context-files route and reloads; the Phase 19 dual-syntax read rendering is preserved.
- **Lib-gate extension:** `updateIssue` merges `rollup` + `estimated_time.manual` into Issue frontmatter via the same GET→`updateFrontmatter`→PATCH path as `actual_time`, preserving `context_files` and other keys.

## Task Commits

1. **Task 1: rollup pin/reset write-back (lib + schema + route + tests)** - `dc2d76b` (fix)
2. **Task 2: context-file +ATTACH + estimate/rollup UI persist (components + test)** - `ac2f787` (fix)

## Files Created/Modified
- `code/src/lib/inbox/issues.ts` - `updateIssue` accepts `rollup`/`estimatedTime`, merges into frontmatter (null clears pin); `inbox_item_updated` audit for non-state mutations
- `code/src/app/api/projects/[id]/inbox/_shared.ts` - `UpdateIssueBodySchema` accepts `rollup` + nullable `estimated_time` (EstimateValueSchema); `.strict()` preserved
- `code/src/app/api/projects/[id]/inbox/[issueNumber]/route.ts` - PATCH forwards `rollup`/`estimated_time`; cache invalidation stays state-gated
- `code/src/components/inbox/InboxItemDetail.tsx` - `patchEstimate` now persists; new `pinRollup`/`resetRollup` handlers wired to SubIssueRollup; ContextFilesPanel mount passes `issue_number`/`onAttached`
- `code/src/components/wikilink/ContextFilesPanel.tsx` - additive +ATTACH affordance (path validation mirroring route charset); dual-syntax read surface unchanged
- `code/src/components/wikilink/ContextFilesPanel.test.tsx` - new: attach POST shape, onAttached, read-only mount, invalid-path disabled, dual-syntax link preserved

## Decisions Made
- Reused the existing PATCH route + lib-gate frontmatter merge rather than adding a dedicated rollup mutation route — symmetric with the `actual_time` path, keeps YAML stringify on the server, and avoids bundling `yaml` into the `'use client'` component.
- `estimated_time: null` is the canonical "clear the pin" signal on reset-to-auto.
- Attach UI persists plain paths only (the route's `AttachBodySchema` rejects brackets), so `[[wikilink]]` entries remain a render-only concept — matching the C-43 EXTEND-not-replace contract.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] PATCH route contract did not accept rollup/estimated_time**
- **Found during:** Task 1
- **Issue:** The todo says "wire it to PATCH `/inbox/[issueNumber]` so `rollup` persists", but `UpdateIssueBodySchema` (`.strict()`) and `updateIssue` only handled `actual_time` — a PATCH carrying `rollup`/`estimated_time` would 400. The wiring target could not accept the needed fields.
- **Fix:** Extended `UpdateIssueBodySchema` (+ `rollup`, nullable `estimated_time`), `updateIssue` (merge both keys), and the PATCH route (forward both, no cache invalidation). All within the inbox route/lib (not in the forbidden-files set).
- **Files modified:** `_shared.ts`, `issues.ts`, `route.ts`
- **Verification:** New route tests (forwarding + no-invalidate + strict-reject) and lib tests (merge + clear-pin + preserve context_files) pass; tsc exit 0.
- **Committed in:** `dc2d76b`

---

**Total deviations:** 1 auto-fixed (1 blocking).
**Impact on plan:** Necessary to make the requested PATCH wiring functional. No scope creep — confined to the inbox route/lib contract and the three owned components.

## Issues Encountered
- **Pre-existing lint error (out of scope):** `react/no-children-prop` on the `<SubIssueRollup ... children={children} />` mount in `InboxItemDetail.tsx` — present on `main` HEAD since 17-05 (SubIssueRollup deliberately names its prop `children`). Not fixed (Rule 4 architectural / pre-existing, not caused by this work); no active pre-commit lint hook gates it. Logged to `deferred-items.md` as DEF-17-A.
- Worktree spawn-base mismatch: HEAD started at `4271799` (planning-only commits not descended from the expected base `73ef248`); `git reset --hard 73ef248` per the branch-check protocol. No code lost (the divergent commits were `.planning/` docs).

## LM Compliance
- **LM1** (no `"type":"module"`): clean — `package.json` untouched.
- **LM4** (no new packages): clean — `package.json`/lockfile untouched.
- **LM5** (preserve existing InboxItemDetail content): clean — CodeMirror, close-issue flow, EstimatePicker, BacklinksPanel, ContextFilesPanel dual-syntax all preserved; changes are additive (new handlers + props).

## Next Phase Readiness
- Both stubs from the v2.1.x todo are now persisting; ready for UAT (pin → reload → MANUALLY PINNED; reset → reload → AUTO-SUMMED recomputed; attach → reload → appears in `context_files`).
- The v2.1.x todo `2026-05-26-v21-inbox-persist-stubs.md` can be marked resolved after UAT.

## Self-Check: PASSED

- All 6 modified/created code files verified present in the worktree.
- Both task commits verified in git log: `dc2d76b`, `ac2f787`.
- SUMMARY + `deferred-items.md` written to the main-checkout `.planning/` (per the
  objective's absolute path; the worktree branch does not track `.planning/`).
- tsc exit 0; affected + broader inbox/wikilink/project-api suites green
  (127 passed, pre-existing skips/todos only).
- STATE.md / ROADMAP.md / REQUIREMENTS.md NOT modified (per objective).

---
*Phase: 17-pc03-inbox-foundation*
*Plan: FOLLOWUP-persist*
*Completed: 2026-05-27*
