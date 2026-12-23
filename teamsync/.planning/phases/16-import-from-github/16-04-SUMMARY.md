---
phase: 16-import-from-github
plan: 04
subsystem: ui
tags: [react, vitest, github-import, project-form, form-routing]

# Dependency graph
requires:
  - phase: 16-import-from-github
    provides: POST /api/projects/import route (Plan 16-02) + ImportFromGitHubModal component (Plan 16-03)
provides:
  - second import-entry button in the New Project modal
  - sub-modal mount + onImport callback wiring
  - importMeta routing state (null → standard create, non-null → /api/projects/import)
  - GitHub-import submit branch with 201 / 409 / error handling
  - 9-scenario Vitest coverage including markdown-import regression
affects:
  - 16-05 (UAT walkthrough — depends on this for the visible entry point)
  - v2.1 — any later UI work touching ProjectForm import paths

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Sub-modal mount inside ProjectForm — pattern reused from existing ConfirmDialog wiring at the bottom of the form's outer fragment."
    - "Routing-state hinge in submit handler — single importMeta state gates whether the form POSTs to /api/projects (standard) or /api/projects/import (Phase 16). Null/non-null check, no enum, no flag prop."
    - "Mocking a sub-component via vi.mock to expose a synthetic onImport trigger — avoids re-driving the modal's full 5-state machine inside the form's tests; modal flow is covered separately in ImportFromGitHubModal.test.tsx."
    - "next/navigation useRouter mock for client-side push() inspection in component tests — first instance of this pattern in code/src/components/*.test.tsx (others avoid router-touching components)."

key-files:
  created:
    - code/src/components/ProjectForm.test.tsx
  modified:
    - code/src/components/ProjectForm.tsx

key-decisions:
  - "GitHub-import button gated to mode==='create' — the /api/projects/import route only creates new projects, so showing the button in edit mode would mislead the user."
  - "Adapted parsed payload at the callback boundary instead of overloading applyParsedFields — ImportParsedFields (modal) and ParsedFields (markdown parser) carry different shapes for tags/paths, so the form does the mapping inline in onImport rather than mutating the existing markdown helper."
  - "Submit body reads classification from local state with fallback to importMeta.classification — keeps both the state and setter live in case D-05 ever stops hiding the field; today they're equivalent."
  - "Test mocking via global.fetch = vi.fn() and vi.mock('./ImportFromGitHubModal', …) — mirrors the convention established in ImportFromGitHubModal.test.tsx (msw not in devDependencies)."

patterns-established:
  - "Sub-modal mock pattern for parent-component tests: stub the child via vi.mock to expose a deterministic onImport trigger, leaving the child's own tests to verify its internal state machine."

requirements-completed:
  - IMPORT-01
  - IMPORT-04

# Metrics
duration: ~13 min
completed: 2026-05-26
---

# Phase 16 Plan 04: ProjectForm Integration — Sibling Import Button + Submit Routing

**Second 'Import from GitHub' button wired into the New Project modal; clicking it mounts ImportFromGitHubModal, and a non-null importMeta routes submit to POST /api/projects/import with `_import_meta` while leaving markdown-import + manual-create paths untouched.**

## Performance

- **Duration:** ~13 min
- **Started:** 2026-05-26T04:58Z (worktree spawn / first read)
- **Completed:** 2026-05-26T05:11Z
- **Tasks:** 2/2
- **Files modified:** 1 (ProjectForm.tsx)
- **Files created:** 1 (ProjectForm.test.tsx)
- **Net lines:** +650 / −13

## Accomplishments

- Added sibling `📥 Import from GitHub` button next to `↑ Import from Markdown` (D-21), gated to `mode === 'create'`.
- Mounted `ImportFromGitHubModal` as a sub-modal driven by `showImportFromGitHub` state.
- New state hinge: `importMeta: ImportMeta | null` — null keeps the standard create path; non-null routes submit to `POST /api/projects/import`.
- Submit handler branches into a `/api/projects/import` flow that handles 201 (redirect via `router.push(redirect_to)`), 409 already_linked (navigate to existing project), and 4xx/5xx errors (surface via `titleError`).
- Adapted the modal's `ImportParsedFields` payload onto the markdown-shaped form state at the callback boundary — paths/tags shape differences handled inline rather than by mutating `applyParsedFields`.
- Hidden `classification` state added; carried through the import submit body (local state with `importMeta.classification` fallback) per D-05.
- Created `ProjectForm.test.tsx` with 9 scenarios covering button rendering, modal mounting, field population, routing branch correctness, 201/409/error paths, modal-cancel preservation of standard flow, and a markdown-import regression.

## Task Commits

1. **Task 1: ProjectForm.tsx — second import button + /api/projects/import routing** — `c0916a1` (feat)
2. **Task 2: ProjectForm.test.tsx — 9 scenarios + markdown regression** — `0224d10` (test)

## Files Created/Modified

- `code/src/components/ProjectForm.tsx` — +143 / −13 (modified)
  - New imports: `ImportFromGitHubModal`, `ImportParsedFields`, `ImportMeta`
  - New state: `showImportFromGitHub`, `importMeta`, `classification`
  - New sibling button at the existing markdown-button site, in a `flex flex-wrap items-center gap-2` row, gated to `mode === 'create'`
  - New submit-handler branch (first inside `try { … }`): builds `importBody` with `_import_meta`, POSTs to `/api/projects/import`, handles 201 / 409 / error
  - New `<ImportFromGitHubModal />` mount at the bottom of the outer fragment with adapter `onImport` callback
- `code/src/components/ProjectForm.test.tsx` — +507 (created)
  - `vi.mock('./ImportFromGitHubModal', …)` exposes a synthetic onImport trigger
  - `vi.mock('next/navigation', …)` stubs `useRouter()` with capturable `push` spy
  - 9 scenarios across 7 `describe` blocks; all green

## Decisions Made

- **Button visibility gated to create mode.** The plan didn't explicitly require this, but `/api/projects/import` is a create-only endpoint and showing the button in edit mode would mislead the user. Documented inline with a comment referencing D-22. Markdown-import button still shows in both modes (existing behavior preserved).
- **Adapter at the callback boundary, not in applyParsedFields.** The plan's PATTERNS §18 suggested extending `applyParsedFields` to accept `ParsedFields & { classification?: string }`, but the actual shape mismatch is deeper (`paths: string[]` vs `Array<{path,type,branch}>`, `tags: string[]` vs `Array<{slug,label}>`). Cleaner to map at the boundary rather than overload the markdown helper — the markdown call path stays byte-identical, so no risk of regression in Scenario 9.
- **Submit body uses local `classification` state with `importMeta.classification` fallback.** Today both hold the same value; the local-state-first read leaves room for D-05 to surface the field as an editable input later without revisiting the routing branch.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Installed npm dependencies in worktree**
- **Found during:** Task 1 verification (`npx tsc --noEmit` initially failed with "This is not the tsc command you are looking for")
- **Issue:** Fresh worktree had no `code/node_modules/` — `tsc` and `vitest` binaries unavailable
- **Fix:** Ran `npm ci --no-audit --no-fund` inside `code/` to populate `node_modules` from the existing `package-lock.json` (800 packages, ~31s)
- **Files modified:** None tracked — `node_modules/` is gitignored, `package.json` and `package-lock.json` unchanged
- **Verification:** `npx tsc --noEmit` and `npx vitest run` both run cleanly post-install
- **Committed in:** Not a code change — environment setup only

**2. [Rule 2 - Missing Critical] GitHub-import button gated to create mode**
- **Found during:** Task 1 (button placement)
- **Issue:** Plan didn't specify edit-mode behavior, but `/api/projects/import` only creates projects — showing the button in edit mode would lead to a confusing UX where the user clicks Import, drives the probe modal to completion, then submits and gets an error or unexpected new-project creation
- **Fix:** Wrapped the new button in `{mode === 'create' && (…)}`. Markdown-import button still appears in both modes (existing behavior, unchanged)
- **Files modified:** `code/src/components/ProjectForm.tsx`
- **Verification:** Test scenario 1b ("hides Import from GitHub button in edit mode") asserts this; passes
- **Committed in:** `c0916a1`

**3. [Rule 1 - Bug] Adapter at the callback boundary instead of `applyParsedFields` overload**
- **Found during:** Task 1 (planning the onImport wiring)
- **Issue:** PATTERNS §18 suggested `applyParsedFields(parsed: ParsedFields & { classification?: string })`. But `ParsedFields` (markdown) and `ImportParsedFields` (GitHub modal) differ in more than `classification`: `paths: string[]` vs `Array<{path,type,branch}>`, `tags: string[]` vs `Array<{slug,label}>`. A direct overload would either break the existing markdown call site (type mismatch on `parsed.paths.map(…)`) or require a runtime shape-detection branch inside applyParsedFields
- **Fix:** Map the GitHub payload to the form's individual setters inline in the `onImport` callback (`setTitle`, `setDescription`, `setPathInputs(parsed.paths.map(p => p.path))`, `setSelectedTags(parsed.tags)`, `setTrackingMode(parsed.tracking_mode)`, `setClassification(parsed.classification)`, `setImportMeta(meta)`). `applyParsedFields` is left untouched, so the markdown path is byte-identical
- **Files modified:** `code/src/components/ProjectForm.tsx`
- **Verification:** Scenario 3 asserts field population from GitHub payload; Scenario 9 (markdown regression) asserts the markdown path still hits `/api/projects` and produces no `_import_meta` in the body. Both pass
- **Committed in:** `c0916a1`

---

**Total deviations:** 3 auto-fixed (1 blocking — env setup, 1 missing critical — mode gate, 1 bug — adapter choice)
**Impact on plan:** All three are scoped tightly to the plan's intent. Mode gate is a correctness/UX guard that the plan implicitly required (since the route is create-only). Adapter choice is a structural fix forced by the actual type shapes, not a scope change. Env setup is operational, not a code deviation. No scope creep.

## Issues Encountered

- `vitest --reporter=basic` is not supported in vitest 4.x — falls back to the default reporter when omitted. Resolved by using the default reporter for the regression sanity-check run.

## User Setup Required

None — no external services configured in this plan.

## Wire confirmation (end-to-end flow status)

- **Reachable from UI:** Yes — `Import from GitHub` button appears in the New Project modal (create mode).
- **Click → modal:** Yes — `showImportFromGitHub` toggles, `ImportFromGitHubModal` mounts (verified by Scenario 2).
- **Modal → onImport callback:** Wiring verified by Scenarios 3-7 against a deterministic mock; the real modal's state-machine drive-through is covered by `ImportFromGitHubModal.test.tsx` (30 tests, still green).
- **Submit routing to /api/projects/import:** Verified by Scenarios 4-7 (body shape, 201 redirect, 409 navigate, error surface). Route handler integration verified separately in `code/src/app/api/projects/import/route.test.ts` (Plan 16-02).
- **End-to-end live test:** Deferred to Plan 16-05 UAT per the plan's `<verification>` directive.

## Next Phase Readiness

- The end-to-end import flow is now reachable in the UI. Plan 16-05 (UAT walkthrough) is unblocked.
- No infrastructure tasks pending from this plan.

## Verification

- `cd code && npx tsc --noEmit` — exits 0
- `cd code && npx vitest run src/components/ProjectForm.test.tsx` — 9/9 pass
- `cd code && npx vitest run src/components/ImportFromGitHubModal.test.tsx src/components/ClassificationPicker.test.tsx` — 30/30 pass (Wave 2 regression check)
- `git diff main -- code/package.json` — empty (no dependency changes)

## Self-Check: PASSED

- `code/src/components/ProjectForm.tsx` modified — confirmed via `git log -1 --stat c0916a1`
- `code/src/components/ProjectForm.test.tsx` created — confirmed via `ls code/src/components/ProjectForm.test.tsx`
- Task 1 commit `c0916a1` — confirmed via `git log --oneline -3`
- Task 2 commit `0224d10` — confirmed via `git log --oneline -3`
- All acceptance-criteria grep counts met (≥2 ImportFromGitHubModal references = 4; ≥3 importMeta references = 16; ≥1 /api/projects/import = 5; ≥1 'Import from GitHub' = 1; ≥1 'Import from Markdown' preserved = 4)
- Worktree HEAD on `worktree-agent-a79e52879339a8eac` (correct namespace, no protected-branch contamination)

---
*Phase: 16-import-from-github*
*Completed: 2026-05-26*
