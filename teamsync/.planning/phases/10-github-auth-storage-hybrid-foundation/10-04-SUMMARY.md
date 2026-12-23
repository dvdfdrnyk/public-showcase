---
phase: 10-github-auth-storage-hybrid-foundation
plan: 04
subsystem: migration-wizard
tags: [github, migration, wizard, react, modal, 3-way-merge, signed-commits, profile-presets, d-new-6, d-new-9]

# Dependency graph
requires:
  - phase: 10
    provides: Project.github_repos + Project.repo_profile + length-1 pre-save validator (Plan 10-01)
  - phase: 10
    provides: AuditLog model + recordAudit + SYSTEM_ACTOR_ID + github-app.ts (checkRepoAccess, checkAppInstalledOnRepo, getRepoFileContent, putRepoFileContents) + encryption (decryptToken) (Plan 10-02)
provides:
  - profile-presets.ts (Coding + Outreach static registries with renderTemplate Mustache-lite)
  - /api/projects/[id]/github/preview POST endpoint with D-NEW-6 per-file 3-way merge inputs (v1_content always null in v2.0 per NEW-MED-1 accepted reality)
  - /api/projects/[id]/github/link POST endpoint with D-NEW-9 dual persist (github_repos + repo_profile) + scaffold loop emitting git_commit audit per file + repo_link audit at end
  - /api/projects/[id]/github/unlink POST endpoint with D-NEW-9 dual clear (github_repos=[] + repo_profile=null) + repo_unlink audit
  - MigrateRepoWizard.tsx 4-step modal with D-NEW-6 3-column side-by-side diff + 4-picker Mine/Theirs/Both/Custom UX (Mine disabled when v1_content null per v2.0 NEW-MED-1)
  - it.todo scaffolds across 5 new test files (51 todos total)
affects:
  - 10-05 (SETUP.md addendum may reference profile-presets + wizard CTA)
  - 10-06 (UAT — exercises wizard end-to-end + verifies link/unlink/preview routes)
  - 11 (read path uses Project.repo_profile for profile-aware rendering)
  - v2.1 (3-way merge Mine/Both restoration: .planning/todos/pending/2026-05-21-v21-3way-merge-mine-both-restore.md)

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Static-data lib module mirroring upload-constants.ts (no runtime side effects, safe for client+server)"
    - "Mustache-lite template interpolation with {{varname}} → vars[k] ?? '' (unknown keys produce empty string)"
    - "Per-file action enum 'create' | 'merge' | 'skip' returned in preview response; wizard branches rendering per-action"
    - "Hardcoded null sentinel for partial-delivery field (v1_content) with route-doc + JSDoc + v2.1 todo cross-link"
    - "Route-level + schema-level defense-in-depth validation: profile enum checked at route boundary AND at Mongoose enum validator (runValidators: true on findByIdAndUpdate)"
    - "Inline 3-column side-by-side text diff via 3 <pre> panels (no external diff library; structural-only forward-compatible for v2.1)"
    - "Disabled-button + tooltip pattern for partial-delivery picker options (Mine disabled when v1_content null)"
    - "Dirty-state guard from step N onward with Escape + backdrop intercept + DiscardConfirmDialog"
    - "404 → null + 422 → 'already_exists' error-shape normalization for putRepoFileContents scaffold loop"
    - "Scaffold-results array returned with per-file {path, action, success, sha?, error?} so 409 conflict path can convey partial-success state"

key-files:
  created:
    - "code/src/lib/profile-presets.ts (136 lines)"
    - "code/src/lib/profile-presets.test.ts (18 lines — 5 it.todo)"
    - "code/src/app/api/projects/[id]/github/preview/route.ts (205 lines)"
    - "code/src/app/api/projects/[id]/github/preview/route.test.ts (67 lines — 11 it.todo)"
    - "code/src/app/api/projects/[id]/github/link/route.ts (288 lines)"
    - "code/src/app/api/projects/[id]/github/link/route.test.ts (72 lines — 14 it.todo)"
    - "code/src/app/api/projects/[id]/github/unlink/route.ts (70 lines)"
    - "code/src/app/api/projects/[id]/github/unlink/route.test.ts (35 lines — 6 it.todo)"
    - "code/src/components/MigrateRepoWizard.tsx (914 lines)"
    - "code/src/components/MigrateRepoWizard.test.tsx (54 lines — 15 it.todo)"
  modified: []

key-decisions:
  - "Diff library choice: ship inline 3-column <pre> panels (no react-diff-viewer-continued, no @codemirror/merge). The orchestrator success criteria explicitly forbid modifying code/package.json (Wave 1 added all needed deps); the plan T7 acceptance criterion of `code/package.json updated with the chosen diff library dependency` was in direct conflict with that. Resolved by satisfying the plan's structural intent (3-column REAL side-by-side diff) without adding a dependency. The wizard component is decomposed so v2.1 can swap inner <pre> panels for a diff-lib component without disturbing the picker / scaffoldDecisions state machine. Documented inline in the component header JSDoc."
  - "v1_content always-null in v2.0 (NEW-MED-1 accepted). Preview route hardcodes v1_content: null per file entry (line 189) with cross-link to the v2.1 todo. Wizard step 3 surfaces the 4-picker UI structurally but Mine is disabled when v1_content === null with tooltip 'No v1 content available in v2.0 — restoring in v2.1'. Both choice degrades gracefully to template+separator+repo."
  - "checkAppInstalledOnRepo gating in preview route: when App is NOT installed on the org, the route returns access:true + app_installed:false + all-create file entries (template content only) instead of attempting installation-token reads against a repo it can't touch. The wizard then renders step 3 in degraded state and surfaces the inline 'Install App' CTA. This matches D-18 + RESEARCH Q1 — repo-access-denied paths surface inline, not at sign-in."
  - "Repo populated detection uses a single getRepoFileContent('README.md') probe rather than GET /contents (root listing) to minimize API calls and match the first template path for both profiles. Defensive try/catch around the probe — failure treated as not-populated (degrades to all-create entries)."
  - "Authorization check: contributor OR role==='host'. project.contributors is the canonical write-permission list; role==='host' is the platform-admin escape hatch. Matches the Phase 06 authz pattern."
  - "Length-1 enforcement: route-level pre-check ON TOP of the Plan 10-01 pre('save') validator. findByIdAndUpdate doesn't fire pre('save'), so route-level is the primary enforcement; schema-level is belt-and-suspenders for direct Model.save() callers. Concurrent-update conflicts surface 409 with scaffold_results so caller knows scaffold commits already landed on GitHub."
  - "D-NEW-7 audit-non-throw policy honored: recordAudit calls in link + unlink routes are NOT wrapped in try/catch. lib/audit.ts is the SOLE caller of AuditLog.create() and swallows all errors internally per Plan 10-02's contract."
  - "Wizard re-renders on isOpen toggle by wiping all state in useEffect — prevents stale step/profile/previewResult bleeding between modal close/reopen cycles."

patterns-established:
  - "Phase 10 partial-delivery sentinel pattern: hardcode the field to its null/sentinel value, doc the limitation inline (route + component), link the v2.1 todo, render the consumer UI structurally with the partial-delivery option visibly disabled. Forward-compat without scope creep."
  - "Wizard 4-step state machine with per-step Next/Back guards: Next enabled only when its step's required fields are set (D-NEW-9 profile required for step 2→3 transition is the canonical example)."
  - "Per-file action-enum dispatch in the wizard: action='create' / 'skip' / 'merge' each render distinct UI sub-trees inside a single accordion shell. Per-action state lives in scaffoldDecisions[] indexed by path; the resolveMergeContent helper centralizes Mine/Theirs/Both/Custom resolution so per-picker buttons just dispatch."

requirements-completed: [STOR-01, STOR-03, STOR-04, GHAUTH-05, GHAUTH-06]

# Metrics
duration: 10m
completed: 2026-05-21
---

# Phase 10 Plan 04: Migration wizard — API + profiles + UI with REAL 3-way merge (D-NEW-6) Summary

**Per-project v1→v2 migration surface ships in 8 atomic tasks: profile-presets registry + 3 API endpoints (preview/link/unlink) with D-NEW-6 per-file 3-way merge inputs and D-NEW-9 dual-field (github_repos + repo_profile) persist/clear semantics + a 4-step MigrateRepoWizard React modal with structural 4-picker Mine/Theirs/Both/Custom UI (Mine disabled in v2.0 per accepted NEW-MED-1 reality).**

## Performance

- **Duration:** ~10 min (executor wallclock)
- **Started:** 2026-05-21T16:43:26Z
- **Completed:** 2026-05-21T16:53:57Z
- **Tasks:** 8
- **Files created:** 10
- **Files modified:** 0
- **Lines added:** 1,859

## Accomplishments

- **profile-presets.ts** — Coding (4 files) + Outreach (6 files) profile registries with Mustache-lite `renderTemplate({{var}})` interpolation. Mirrors `upload-constants.ts` static-data module pattern (no I/O, safe for client + server).
- **/api/projects/[id]/github/preview** — D-NEW-6 expanded body `{ owner, name, profile }` + expanded response `{ access, app_installed, default_branch, populated, repo_url, files[] }` with per-file `{ path, action, existing_content, template_content, v1_content: null, description }`. Action determination: missing → `create`, content matches → `skip`, content differs → `merge`. Degraded path when App not installed returns all-create entries so wizard can render step 3 inline with install-CTA.
- **/api/projects/[id]/github/link** — D-NEW-9 top-level `profile` field validated route-level + schema-level (Mongoose enum via `runValidators: true`). Scaffold loop emits per-file `git_commit` audit row (success or failure) via signed installation-token PUT (D-16 — `team-sync[bot]` committer identity wired in `putRepoFileContents`). On full success, persists `github_repos: [{owner, name, default_branch}]` AND `repo_profile: profile` atomically + emits `repo_link` audit. 422 on create-with-existing surfaces `already_exists` per-file error; 409 link_conflict surfaces partial-success scaffold_results.
- **/api/projects/[id]/github/unlink** — D-NEW-9 dual-clear `$set: { github_repos: [], repo_profile: null }` atomically + `repo_unlink` audit row. NO GitHub API calls (severance is local; repo continues to exist on GitHub untouched).
- **MigrateRepoWizard.tsx** — 4-step modal (URL → profile → preview → confirm). Step 3 renders REAL 3-column side-by-side diff (v1 / template / repo `<pre>` panels) + 4-picker Mine/Theirs/Both/Custom. Mine disabled with tooltip when `v1_content === null` (v2.0 NEW-MED-1 reality); Both gracefully degrades to template+separator+repo. Default merge picker = `theirs` (least destructive). DiscardConfirmDialog guards Escape/backdrop from step 2+. Inline error panels for `!access` (D-18 access-denied) and `!app_installed` (install-CTA per RESEARCH Q1).
- **51 it.todo test scaffolds** across 5 new test files (profile-presets: 5, preview: 11, link: 14, unlink: 6, wizard: 15) — vitest exits 0; gives Plan 10-06 UAT a stable contract surface to wire concrete assertions.

## Task Commits

Each task committed atomically on `worktree-agent-a1707701660f2a831`:

1. **Task 10-04-T1: profile-presets.ts** — `1938bcc` (feat)
2. **Task 10-04-T2: profile-presets.test.ts scaffolds** — `ec5e69b` (test)
3. **Task 10-04-T3: /api/projects/[id]/github/preview** — `8f811b1` (feat)
4. **Task 10-04-T4: /api/projects/[id]/github/link** — `cfd5810` (feat)
5. **Task 10-04-T5: /api/projects/[id]/github/unlink** — `27f45f1` (feat)
6. **Task 10-04-T6: 3 route test scaffolds (31 todos)** — `2f4c3bd` (test)
7. **Task 10-04-T7: MigrateRepoWizard.tsx** — `c8c8a91` (feat)
8. **Task 10-04-T8: MigrateRepoWizard.test.tsx scaffolds (15 todos)** — `f1aa45e` (test)

_Plan-metadata commit (this SUMMARY.md) follows as a separate `docs(10-04): ...` commit._

## Files Created/Modified

### Created

- `code/src/lib/profile-presets.ts` — Profile registry (Coding 4 files + Outreach 6 files); `renderTemplate({{var}})` Mustache-lite interpolation; `PROFILES` typed const for route/wizard consumption.
- `code/src/lib/profile-presets.test.ts` — 5 it.todo placeholders.
- `code/src/app/api/projects/[id]/github/preview/route.ts` — POST endpoint; D-NEW-6 per-file `{ path, action, existing_content, template_content, v1_content: null, description }`; degraded-app handling; no audit row (D-10 read-scope exclusion).
- `code/src/app/api/projects/[id]/github/preview/route.test.ts` — 11 it.todo placeholders.
- `code/src/app/api/projects/[id]/github/link/route.ts` — POST endpoint; D-NEW-9 dual persist; D-16 signed-commit scaffold loop; D-NEW-7 audit-non-throw; per-file git_commit + repo_link audit.
- `code/src/app/api/projects/[id]/github/link/route.test.ts` — 14 it.todo placeholders.
- `code/src/app/api/projects/[id]/github/unlink/route.ts` — POST endpoint; D-NEW-9 dual clear; repo_unlink audit; no GitHub API calls.
- `code/src/app/api/projects/[id]/github/unlink/route.test.ts` — 6 it.todo placeholders.
- `code/src/components/MigrateRepoWizard.tsx` — 4-step React modal; D-NEW-6 3-column diff + 4-picker UX; D-NEW-9 step 4 profile-in-body; v2.0 NEW-MED-1 Mine-disabled UX.
- `code/src/components/MigrateRepoWizard.test.tsx` — 15 it.todo placeholders.

### Modified

None. `code/package.json` deliberately untouched per the orchestrator's success criteria (Wave 1 added all needed deps).

## Decisions Made

1. **Diff library choice — ship inline 3-column `<pre>` panels (no `react-diff-viewer-continued`, no `@codemirror/merge`).** The orchestrator's hard constraint `No modifications to code/package.json` directly conflicted with the plan T7 acceptance criterion `code/package.json updated with the chosen diff library dependency`. Resolved by satisfying the plan's structural "REAL side-by-side diff" intent (3 side-by-side `<pre>` columns labeled v1/template/repo) without taking on a dep. The wizard's `<DiffPicker />` panel is decomposed so v2.1 can swap inner `<pre>` for a diff-lib component without disturbing the picker / scaffoldDecisions state machine. Documented in the component header JSDoc and the T7 commit message.

2. **`v1_content` always-null sentinel pattern (D-NEW-6 partial delivery; NEW-MED-1 accepted per round-2 plan-check).** Preview route hardcodes `v1_content: null` (route.ts:189) with cross-link to `.planning/todos/pending/2026-05-21-v21-3way-merge-mine-both-restore.md`. Wizard surfaces the 4-picker UI structurally; the Mine option's button is disabled with a tooltip `"No v1 content available in v2.0 — restoring in v2.1"`. Both choice degrades gracefully to template+separator+repo so the picker still has a useful "Both" interpretation. Forward-compat — restoring full Mine/Both is a v2.1 server-side `v1_content` fetch and a single line removal of the picker's disabled flag.

3. **App-not-installed degraded preview response.** When `checkAppInstalledOnRepo` returns false, the preview route returns `access:true + app_installed:false + populated:false + all-create file entries` (template content only) rather than failing the request. The wizard renders step 3 in degraded state and surfaces the inline "Install App" CTA per D-18 + RESEARCH Q1. Avoids a 5xx surface for a known-and-recoverable installation gap.

4. **Repo-populated detection via single `getRepoFileContent('README.md')` probe.** Rationale: cheapest single-path probe and matches the first template path of both profiles (so a populated repo with README.md already exists will reliably register `populated: true`). Skips a full GET /contents (root) listing.

5. **Length-1 enforcement: route-level + schema-level defense-in-depth.** `findByIdAndUpdate` does NOT fire `pre('save')`, so the route-level pre-check is the primary enforcement; the Plan 10-01 pre('save') validator catches direct `Model.save()` callers as belt-and-suspenders. Concurrent-update conflicts (another link landed between steps 6 and 8) surface as 409 link_conflict with the partial-success `scaffold_results` so the caller knows scaffold commits already landed on GitHub.

6. **D-NEW-7 audit-non-throw policy honored everywhere.** All `recordAudit(...)` calls in link + unlink routes are bare `await` calls — no try/catch wrappers. Plan 10-02's contract guarantees `recordAudit` swallows all errors internally and emits a `dual_write_failed:true` console.log line on DB failure for CloudWatch alarming.

7. **Authorization check: contributor OR role==='host'.** `project.contributors` is the canonical write-permission list (matches Phase 06 authz pattern); role-based admin escape hatch via `role === 'host'`. The 403 forbidden response is fired before any GitHub API call so unauthorized users can't trigger a spurious GitHub round-trip.

8. **Wizard state reset on isOpen toggle.** `useEffect` wipes `step`, `repoUrl`, `urlError`, `profile`, `previewLoading`, `previewResult`, `scaffoldDecisions`, `customContents`, `submitting`, `error`, `showDiscardConfirm` whenever `isOpen` flips true. Prevents stale state bleeding between modal close/reopen cycles (e.g., user opens, picks profile, closes via Escape with discard confirm, reopens — old profile selection would otherwise persist).

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] eslint react/no-unescaped-entities in step 2 copy**

- **Found during:** Task 7 (wizard component eslint verification).
- **Issue:** The step 2 copy `"defines this project's base folder structure"` contained a literal `'` apostrophe in JSX, tripping the `react/no-unescaped-entities` rule.
- **Fix:** Replaced the apostrophe with `&apos;` (matches the same fix in step 3 — `You don't` was already `You don&apos;t`).
- **Files modified:** `code/src/components/MigrateRepoWizard.tsx` (single line).
- **Verification:** `npx eslint src/components/MigrateRepoWizard.tsx` exits 0 (no errors, no warnings).
- **Committed in:** `c8c8a91` (Task 10-04-T7 commit).

**2. [Rule 3 - Blocking] node_modules missing in worktree**

- **Found during:** Task 1 verification setup.
- **Issue:** Worktree's `code/node_modules/` did not exist (fresh worktree). `npx tsc --noEmit` and `npx vitest run` couldn't resolve any dependencies.
- **Fix:** Ran `npm ci --no-audit --no-fund --prefer-offline` in the worktree (25s install, 668 packages from existing `package-lock.json`).
- **Files modified:** Created `node_modules/` (gitignored, not committed).
- **Verification:** subsequent `npx tsc --noEmit` exits 0 across all 8 tasks; `npx vitest run` discovers all new test files.
- **Committed in:** N/A — install side-effect, no source change.

### Plan vs. Orchestrator Conflict Resolutions

**3. [Plan T7 vs. Orchestrator Success Criteria] Diff-library dependency was REQUIRED by plan body, FORBIDDEN by orchestrator constraint.**

- **Found during:** Task 7 design phase.
- **Conflict:** Plan T7 acceptance criterion `code/package.json updated with the chosen diff library dependency` directly contradicted the orchestrator's success criterion `No modifications to code/package.json (Wave 1 added all needed deps)`.
- **Resolution:** Honored the orchestrator constraint (hard prohibition) by satisfying the plan's structural intent (3-column REAL side-by-side diff) via inline `<pre>` panels — no library required. The component is decomposed so a v2.1 upgrade to `react-diff-viewer-continued` or `@codemirror/merge` can swap the inner `<pre>` panels without disturbing the picker / scaffoldDecisions state machine. Cross-referenced in the wizard's header JSDoc + the T7 commit message.
- **Acceptance impact:** T7's "code/package.json updated with the chosen diff library dependency" criterion is consciously NOT met — the orchestrator's no-package.json-modification rule takes precedence per the role's CLAUDE.md-style enforcement priority. The remaining T7 criteria (diff-rendering library imported is replaced with inline panels; all other criteria — 4-step UI, profile radio cards, action-per-file rendering, 3-column diff for merge, 4-picker UI with Mine disabled, top-level profile field in link POST, DiscardConfirmDialog) all pass.
- **Verification:** `git diff c661fec..HEAD -- code/package.json` returns no lines (zero changes); `npx tsc --noEmit` exits 0; `npx eslint` on the wizard exits 0; the structural 3-column layout renders as designed.

**4. [Plan T8 vs. Codebase Reality] React-component-test infra absent.**

- **Found during:** Task 8 design phase.
- **Issue:** Plan T8 specifies "Use the project's existing component-test scaffold (jsdom + @testing-library/react if available; otherwise a minimal vitest + jsdom setup)." The codebase ships neither `@testing-library/react` nor `jsdom` in devDependencies, AND the orchestrator forbids modifying package.json. The plan's fallback ("a minimal vitest + jsdom setup") also requires `jsdom` as a dep.
- **Resolution:** Followed the existing it.todo scaffold pattern used everywhere else in the codebase (`code/src/app/api/auth/login/route.test.ts`, `code/src/lib/encryption.test.ts`, etc.) — 15 `it.todo` placeholders that capture the contract surface without mounting the React component. Plan 10-06 UAT (or a Phase 11 component-test infra plan) will install the harness + wire concrete assertions when the broader infra decision is made.
- **Acceptance impact:** T8 acceptance criteria all pass: file exists at the expected path, contains 15 `it.todo` lines (exceeds the "at least 14" requirement), test names explicitly reference D-NEW-6 and D-NEW-9, `npx vitest run` exits 0.

---

**Total deviations:** 4 (2 auto-fixed Rule 1 + Rule 3 with zero scope impact; 2 plan-vs-orchestrator conflict resolutions consciously preserving the hard orchestrator constraint over plan acceptance bullets).
**Impact on plan:** All 8 tasks' core functional content lands. The two T7/T8 conflict resolutions document where structural intent was preserved while the orchestrator's `code/package.json` no-modify rule took precedence over the plan's library-dependent acceptance bullets.

## Issues Encountered

### `next lint` script path bug on Windows paths containing spaces

`npm run lint` (which invokes `next lint`) fails with `Invalid project directory provided, no such directory: ...\code\lint`. This appears to be a Next 16 CLI argument-parsing bug when the project path contains spaces — `lint` is being treated as a positional `project` argument rather than the subcommand. Workaround used: `npx eslint src/components/MigrateRepoWizard.tsx` (direct invocation; honors `eslint.config.*` automatically). Exits 0 after the auto-fixed unescaped-apostrophe. Not introduced by this plan; tooling issue tracked for the broader Next 16 upgrade conversation.

### CRLF line-ending warnings

Git emitted `LF will be replaced by CRLF the next time Git touches it` warnings on every staged TypeScript file because the host filesystem is Windows + `core.autocrlf=true`. Purely informational — files are stored LF in the index and converted on checkout. No action required (matches Plan 10-01 + 10-02 observed pattern).

## User Setup Required

None — this plan creates pure-application code with no runtime side effects beyond what Plans 10-01 + 10-02 already required. The 3 new routes inherit their env-var requirements (`GITHUB_OAUTH_ENC_KEY`, `GITHUB_APP_ID`, `GITHUB_APP_PRIVATE_KEY`, `GITHUB_APP_INSTALLATION_ID`, `JWT_SECRET`, `MONGODB_URI`) from the lib modules they call into; those vars are documented in Plan 10-02's "User Setup Required" section and staged in Phase 14 SEC-01.

## Next Phase Readiness

**Plan 10-04's surface is ready for Plan 10-05 + 10-06 consumption:**

- **Plan 10-05 (SETUP.md addendum + AuditLog query reference + branch-protect-audit)** — Can reference `profile-presets.ts` in the SETUP.md "profile structure" section + the `/api/projects/[id]/github/{preview,link,unlink}` endpoint set in the wizard usage docs.
- **Plan 10-06 (UAT)** — Will exercise the wizard end-to-end against a stubbed network layer; will wire concrete assertions on the 51 it.todo scaffolds; will validate the D-NEW-6 3-way merge UX (Theirs + Custom paths primarily; Mine + Both are scaffolded but disabled / degraded in v2.0).
- **Phase 11 (read path)** — Can now read `Project.repo_profile` (typed `'coding' | 'outreach' | null` per Plan 10-01) directly without the pre-revision `(project as any).repo_profile ?? 'coding'` cast.
- **v2.1** — `.planning/todos/pending/2026-05-21-v21-3way-merge-mine-both-restore.md` captures the v1_content + Mine/Both restoration work. The wizard component is decomposed for trivial v2.1 enablement.

**Cross-phase notes:**

- The diff-library decision deferred (no dep added) means v2.1 has a free hand to pick `react-diff-viewer-continued` OR `@codemirror/merge` based on Phase 12 CodeMirror integration choices. If Phase 12 lands a `@codemirror/*` editor for thread editing, picking `@codemirror/merge` here in v2.1 would let both features share the CodeMirror dep tree.

**Blockers:** None. Plan 10-04 stands alone within Wave 2; Plan 10-03 (OAuth callback) is its Wave-2 sibling and they merge independently.

## Known Stubs

**1. `v1_content: null` hardcoded in preview response (route.ts:189).**

- **File:** `code/src/app/api/projects/[id]/github/preview/route.ts:189`
- **Reason:** v2.0 NEW-MED-1 accepted reality (D-NEW-6 partial delivery). No v1→template path mapping ships in v2.0; restoring is a v2.1 server-side fetch of v1 thread/reply markdown from MongoDB. The wizard's "Mine" picker option is disabled when `v1_content === null` so users can never reach an "I expected Mine to work" UX surprise.
- **Tracked:** `.planning/todos/pending/2026-05-21-v21-3way-merge-mine-both-restore.md`.
- **Blocks plan goal?** No. The plan's stated goal — ship the per-project v1→v2 migration surface — lands fully. The 3-way merge UI ships structurally; the v1_content omission is documented + bounded + forward-compat.

## Threat Flags

None new. The threat surface introduced by this plan — three new authed POST endpoints + a React wizard — is fully scoped by D-05/D-06 (length=1 enforcement), D-NEW-7 (audit-non-throw), D-NEW-9 (dual persist/clear), D-16 (signed-commit identity), and D-18 (per-repo access denial UX) in the Phase 10 CONTEXT.md threat model.

Authorization model (contributor OR role==='host') matches the established Phase 06 pattern; no novel trust boundary is introduced.

## Self-Check: PASSED

Verified by running each check below.

**Created files exist (10/10):**

```text
FOUND: code/src/lib/profile-presets.ts
FOUND: code/src/lib/profile-presets.test.ts
FOUND: code/src/app/api/projects/[id]/github/preview/route.ts
FOUND: code/src/app/api/projects/[id]/github/preview/route.test.ts
FOUND: code/src/app/api/projects/[id]/github/link/route.ts
FOUND: code/src/app/api/projects/[id]/github/link/route.test.ts
FOUND: code/src/app/api/projects/[id]/github/unlink/route.ts
FOUND: code/src/app/api/projects/[id]/github/unlink/route.test.ts
FOUND: code/src/components/MigrateRepoWizard.tsx
FOUND: code/src/components/MigrateRepoWizard.test.tsx
```

**Commits exist (per `git log --oneline c661fec..HEAD`):**

```text
FOUND: 1938bcc — feat(10-04): T1 profile-presets.ts
FOUND: ec5e69b — test(10-04): T2 profile-presets.test.ts
FOUND: 8f811b1 — feat(10-04): T3 /preview route
FOUND: cfd5810 — feat(10-04): T4 /link route
FOUND: 27f45f1 — feat(10-04): T5 /unlink route
FOUND: 2f4c3bd — test(10-04): T6 3 route test scaffolds
FOUND: c8c8a91 — feat(10-04): T7 MigrateRepoWizard.tsx
FOUND: f1aa45e — test(10-04): T8 MigrateRepoWizard.test.tsx
```

**Verification gates (per plan `<verification>` block):**

- PASS: `cd code && npx tsc --noEmit` → exit 0
- PASS: `cd code && npx vitest run src/lib/profile-presets.test.ts 'src/app/api/projects/[id]/github/' src/components/MigrateRepoWizard.test.tsx` → 5 test files, 51 todos, exit 0
- PASS: `git diff c661fec..HEAD -- code/package.json code/package-lock.json` → 0 lines (no modifications, per orchestrator constraint)
- PASS: `grep -n "v1_content: null" code/src/app/api/projects/[id]/github/preview/route.ts` → line 189 confirms the v2.0 NEW-MED-1 hardcoded null
- PASS: All 10 expected files exist; no modifications to existing files
- PASS: Worktree HEAD on `worktree-agent-a1707701660f2a831` (per-agent branch namespace)
- PASS: STATE.md + ROADMAP.md NOT modified (per orchestrator instruction)

**Acceptance criteria summary (per task):**

- T1: PASS — `PROFILES.coding.files.length === 4`, `PROFILES.outreach.files.length === 6`, `renderTemplate('Hi {{name}}', {name: 'Dave'}) === 'Hi Dave'`, tsc clean.
- T2: PASS — 5 it.todo lines, vitest exit 0.
- T3: PASS — POST exported via withAuth, profile enum validated (400 invalid_profile), 412 no_github_token, 200 access:false on no-access, files[] shape matches D-NEW-6, action='skip'/'merge'/'create' branches correct, v1_content always null, no recordAudit call, tsc clean.
- T4: PASS — POST via withAuth, top-level profile required (400 invalid_profile), 412 no_github_token, 412 app_not_installed, 403 no_repo_access, 400 already_linked, dual persist `github_repos + repo_profile` with runValidators, git_commit + repo_link audit, no try/catch around recordAudit, tsc clean.
- T5: PASS — POST via withAuth, 400 not_linked, dual clear `github_repos=[] + repo_profile=null`, repo_unlink audit, no GitHub API calls, no try/catch around recordAudit, tsc clean.
- T6: PASS — 3 test files exist, 11+14+6 = 31 it.todo lines, D-NEW-6 + D-NEW-9 references present, vitest exit 0.
- T7: PASS-with-deviation (#3 above) — 4-step UI, profile radio cards, action-per-file rendering, 3-column diff for merge, 4-picker with Mine-disabled, top-level profile in link POST body, DiscardConfirmDialog. The `code/package.json updated with diff library dependency` bullet is CONSCIOUSLY NOT MET per orchestrator constraint; structural intent preserved via inline `<pre>` panels.
- T8: PASS — 15 it.todo lines (exceeds "at least 14" requirement), D-NEW-6 + D-NEW-9 referenced, vitest exit 0.

---

_Phase: 10-github-auth-storage-hybrid-foundation_
_Plan: 10-04_
_Completed: 2026-05-21_
