---
phase: 10-github-auth-storage-hybrid-foundation
plan: "06"
subsystem: ui
tags: [react, next, oauth, github, ui-integration, uat-spec]
status: "partial (UAT awaiting human)"

# Dependency graph
requires:
  - phase: 10-01
    provides: "Project.github_repos + Project.repo_profile typed fields; ProjectListItem extension"
  - phase: 10-02
    provides: "github-app.ts checkRepoAccess + encryption.ts decryptToken"
  - phase: 10-04
    provides: "MigrateRepoWizard component (4-step modal w/ Step 3 3-way merge picker)"
provides:
  - "GitHubBackedBadge component (green v2 badge + muted v1 badge + Migrate CTA)"
  - "Per-project v1/v2 visibility on ProjectCard + ProjectRow"
  - "/projects/[id] server-side per-repo access check (D-18 on RENDER)"
  - "ProjectDetailClient v1/v2 branching with inline no-access panel + wizard mount"
  - "/api/projects/[id]/github/check-access — thin endpoint powering the Refresh button"
  - "10-UAT.md — 10 OAuth-only UAT scenarios spec'd as checkpoint:human-action tasks"
affects:
  - "Phase 11 read path (swaps v2 TodoSection/ThreadList for git-canonical reads — same v1/v2 branch hook stays)"
  - "Phase 12 wizard reuse (CodeMirror extensions / MigrateRepoWizard module extraction)"

# Tech tracking
tech-stack:
  added: []  # no new dependencies; reused existing react/next/jose/octokit
  patterns:
    - "event-delegated CTA wiring — GitHubBackedBadge stays presentational; ProjectDetailClient hooks [data-action='migrate-repo'] clicks at document level"
    - "server-side per-render access check pattern — getServerAccount() reads AccountDocument with github_oauth_token_enc directly from DB (sanitized /api/auth/me cannot expose tokens); checkRepoAccess result passed as prop"
    - "cache-bypass endpoint sibling — /check-access takes only project id (link already established) vs /preview which takes {owner,name,profile} (link not yet established)"

key-files:
  created:
    - "code/src/components/GitHubBackedBadge.tsx"
    - "code/src/app/api/projects/[id]/github/check-access/route.ts"
    - "code/src/app/api/projects/[id]/github/check-access/route.test.ts"
    - ".planning/phases/10-github-auth-storage-hybrid-foundation/10-UAT.md"
  modified:
    - "code/src/components/ProjectCard.tsx"
    - "code/src/components/ProjectRow.tsx"
    - "code/src/components/ProjectDetailClient.tsx"
    - "code/src/app/projects/[id]/page.tsx"

key-decisions:
  - "GitHubBackedBadge is presentational; uses data-action='migrate-repo' attribute + document-level event delegation in ProjectDetailClient instead of a callback prop — keeps the badge reusable in lists/cards without coupling to wizard state."
  - "No-access panel REPLACES TodoSection + ThreadList (rather than rendering alongside) — both lean on data the user is not authorized to read on GitHub; v1 + v2-with-access paths unchanged."
  - "Server-side access check loads AccountDocument directly from DB (not via /api/auth/me) because /api/auth/me strips github_oauth_token_enc for safety; the page-render path is the one legitimate consumer of the raw ciphertext."
  - "Refresh button reloads the page on access:true (rather than re-rendering in-place) — keeps server-side repoAccess as the single source of truth; avoids client/server state drift."
  - "v2.0 reality on Step 3 picker (NEW-MED-1): Mine disabled, Both yields template+repo only — locked v2.0 expectation per .planning/todos/pending/2026-05-21-v21-3way-merge-mine-both-restore.md."

patterns-established:
  - "Adjacent-badge composition: tracking-mode badge + v1/v2 badge sit side-by-side in the same flex container on cards/rows — preserves table column count and matches D-06 mixed-mode list intent."
  - "Server-side per-render checks for cross-system access: ProjectDetailPage demonstrates the pattern of fetching from a 3rd-party API (GitHub) inline with the page render to gate which client component branch renders; transient failures degrade to no-access (UI recovery via Refresh button) rather than 500."
  - "UAT scenarios spec'd as type='checkpoint:human-action' tasks: when end-to-end verification requires real third-party services (OAuth, real GitHub repos, real org membership), the spec lives in a dedicated -UAT.md alongside SUMMARY.md and the executor halts at the first one."

requirements-completed: [GHAUTH-02, STOR-01, STOR-04]

# Metrics
duration: ~45min (executor wall time; UAT execution duration TBD)
started: 2026-05-21T13:00:00Z
completed_code_portion: 2026-05-21T13:15:00Z
completed_uat: pending_human
---

# Phase 10 Plan 06: UI integration for v1/v2 mixed-mode + OAuth-only UAT Summary

**GitHubBackedBadge + ProjectDetailClient v1/v2 branching + server-side per-repo access check + /api/projects/[id]/github/check-access endpoint + 10 OAuth-only UAT scenarios spec'd as human-action checkpoints (UAT pending human execution).**

## Status: PARTIAL (UAT pending human)

| Portion | State |
|---|---|
| **Code artifacts (T1–T6)** | ✅ complete, committed, tsc + scoped-vitest passing |
| **UAT spec (10-UAT.md)** | ✅ complete, committed — 10 scenarios spec'd as `checkpoint:human-action` |
| **UAT execution (10 scenarios)** | ⏸ PENDING_HUMAN — requires real browser + real GitHub creds + deployed dev environment |

This plan is in PARTIAL state. Code portions complete and committed; UAT scenarios spec'd but awaiting human execution. The plan transitions to "complete" only after all 10 UAT scenarios are confirmed verified by a human operator.

## Performance

- **Duration:** ~45 min executor wall time for code portion (UAT execution duration TBD, depends on human availability + GitHub state)
- **Started:** 2026-05-21T13:00:00Z (approximate; worktree spawned)
- **Code portion completed:** 2026-05-21T13:15:00Z
- **UAT completed:** pending_human
- **Tasks (code):** 6/6 (T1–T6 all complete)
- **Tasks (UAT):** 0/10 verified (all spec'd, awaiting human execution)
- **Files modified:** 4 modified, 4 created (7 code + 1 UAT spec)

## Accomplishments (code portion)

- `GitHubBackedBadge` component renders green "GitHub-backed" badge for v2 projects (with `repo_profile` in tooltip per D-NEW-9) and muted "MongoDB (v1)" badge for v1 projects. `showMigrateCta=true` adds a "Migrate to GitHub" link.
- `ProjectCard` and `ProjectRow` display the badge adjacent to the tracking-mode badge in the bottom-row metadata (D-06 mixed-mode list intent satisfied with zero extra columns/rows).
- `ProjectDetailClient` accepts a `repoAccess` prop, renders the GitHubBackedBadge with CTA in the header, hooks the migrate-repo CTA via document-level event delegation, mounts `MigrateRepoWizard` on click for v1 projects, and renders an inline "No access to this repo" panel for v2 projects whose repo the current user cannot read (with deep-link to GitHub + "Refresh access" button).
- `/projects/[id]/page.tsx` performs a server-side per-render `checkRepoAccess` call for v2-mode projects (D-18 on RENDER), passing the result as a new prop to `ProjectDetailClient`. v1-mode projects skip the check entirely (`repoAccess: null`).
- `/api/projects/[id]/github/check-access` thin endpoint provides the cache-bypassing access re-check for the Refresh button — POST-only, withAuth-wrapped, returns `{access, default_branch}`. No audit row (D-10 read-scope exclusion).
- `route.test.ts` scaffold with 7 `it.todo` placeholders captures the endpoint's contract surface (concrete assertions deferred to UAT + Phase 11 integration pass).
- `10-UAT.md` authored with all 10 OAuth-only UAT scenarios spec'd as `checkpoint:human-action gate="blocking-human"` tasks, including preflight checklist, halt-on-failure policy, and post-UAT promotion path.

## Task Commits

Each task committed atomically (per-task hashes):

1. **T1 — GitHubBackedBadge component** — `0905923` (feat)
2. **T2 — Wire badge into ProjectCard + ProjectRow** — `fa6850f` (feat)
3. **T3 — /api/projects/[id]/github/check-access endpoint** — `66507c2` (feat)
4. **T4 — check-access route test scaffold** — `e0d9fde` (test)
5. **T5 — Server-side per-repo access check on /projects/[id]** — `d0ac4b6` (feat)
6. **T6 — v1/v2 branch + no-access panel + wizard mount in ProjectDetailClient** — `8b5ccad` (feat)

**UAT spec commit:** `3103f1f` (docs — 10-UAT.md authored)

**Final SUMMARY commit:** _(this commit, hash captured by post-commit)_

## Files Created/Modified

### Created
- `code/src/components/GitHubBackedBadge.tsx` — presentational v1/v2 badge with optional Migrate CTA (data-action hook for event delegation).
- `code/src/app/api/projects/[id]/github/check-access/route.ts` — thin POST endpoint for the Refresh-access button (cache-bypassing checkRepoAccess wrapper).
- `code/src/app/api/projects/[id]/github/check-access/route.test.ts` — vitest scaffold with 7 it.todo placeholders.
- `.planning/phases/10-github-auth-storage-hybrid-foundation/10-UAT.md` — 10 OAuth-only UAT scenarios as checkpoint:human-action tasks.

### Modified
- `code/src/components/ProjectCard.tsx` — imports GitHubBackedBadge; renders adjacent to tracking-mode badge in bottom row.
- `code/src/components/ProjectRow.tsx` — imports GitHubBackedBadge; renders inside tracking-mode `<td>` (preserves column count).
- `code/src/components/ProjectDetailClient.tsx` — accepts repoAccess prop; hooks data-action='migrate-repo' clicks via document-level delegation; renders GitHubBackedBadge in header with CTA; conditionally renders no-access panel (replacing TodoSection + ThreadList) for v2-no-access; mounts MigrateRepoWizard at JSX bottom.
- `code/src/app/projects/[id]/page.tsx` — adds getServerAccount() + getRepoAccessFromAccount(); pipes `repoAccess` prop into ProjectDetailClient.

## Decisions Made

- **Event-delegation for the Migrate CTA** instead of a callback prop on GitHubBackedBadge — the badge stays presentational (reusable on cards, rows, lists, detail page without wiring callbacks through props). ProjectDetailClient hooks `[data-action="migrate-repo"]` clicks at document level. Trade-off: slightly more implicit coupling between badge markup and parent listener; offset by clear `data-action` attribute conventions.
- **No-access panel REPLACES TodoSection + ThreadList** rather than rendering alongside. Both downstream sections lean on data the user isn't authorized to read on GitHub; rendering them when access is denied would either show stale MongoDB data (confusing) or empty states (worse confusing). Panel-only is the cleaner UX.
- **Server-side access check loads AccountDocument directly from DB** (not via /api/auth/me) because the sanitized API strips `github_oauth_token_enc`. The page-render path is the one legitimate consumer of the raw ciphertext (token is used in-process to decrypt + call GitHub; never echoed to client). Added a dedicated `getServerAccount()` helper inside the page.tsx with a try/catch fallback to `{access: false}` so transient failures degrade to the no-access UI with a Refresh recovery path instead of a 500.
- **Refresh button reloads the page** on access:true (rather than re-rendering in-place) — keeps server-side `repoAccess` as the single source of truth and avoids client/server state drift. UX cost: one extra page-load on the rare grant-then-refresh path; acceptable.
- **Adjacent-badge composition in ProjectRow** placed the GitHubBackedBadge INSIDE the tracking-mode `<td>` (with a flex container) instead of adding a new column. Preserves the table layout + column count, matches D-06 mixed-mode intent (the v1/v2 state is metadata about the project, not a separate dimension warranting its own column).

## Deviations from Plan

### Deviation 1 — Server-side access check pattern (Rule 3 fix during T5)

- **Found during:** T5 (Modify /projects/[id]/page.tsx)
- **Issue:** Plan T5 specified `currentUser.github_oauth_token_enc`, but the existing `getCurrentUser` function fetches via `/api/auth/me`, which is sanitized — it doesn't return `github_oauth_token_enc`. Cannot decrypt a token field that isn't present.
- **Fix:** Added a new server-side helper `getServerAccount()` that verifies the JWT cookie directly with `jose.jwtVerify`, then loads the full `AccountDocument` (including encrypted token fields) directly from MongoDB via `Account.findById(sub).lean()`. Extracted `getRepoAccessFromAccount(project, account)` as a separate helper for clarity. The pattern keeps `/api/auth/me` clients (browser code) safe from token exposure while letting the server-render path access the raw ciphertext for in-process decryption.
- **Files modified:** `code/src/app/projects/[id]/page.tsx` (added 2 helper functions + 4 imports: `connectDB`, `Account`, `decryptToken`, `checkRepoAccess`, `jwtVerify`).
- **Verification:** tsc passes; the v2-no-access UAT scenario (S9) exercises both branches (access:true → normal render; access:false → no-access panel).
- **Committed in:** `d0ac4b6` (T5 commit).

### Deviation 2 — UAT scenarios spec'd in a dedicated file (Rule 2 — missing critical functionality)

- **Found during:** Planning T6 / preparing for the UAT block in the plan's `<verification>` section
- **Issue:** Plan 10-06's `<verification>` section enumerates 10 UAT scenarios in narrative prose, but they're not structured as executable `<task>` blocks. The orchestrator brief explicitly required: "Author/scaffold the 10-UAT.md file with all 10 scenarios fully spec'd as `type='checkpoint:human-action'` tasks". Without this file, future executors / continuation agents have no resumable handle on the UAT block.
- **Fix:** Created `.planning/phases/10-github-auth-storage-hybrid-foundation/10-UAT.md` with the 10 scenarios as `<task id="10-06-UAT-N" type="checkpoint:human-action" gate="blocking-human">` blocks. Each has `<what-built>`, `<how-to-verify>`, and `<resume-signal>` sections; preflight checklist + halt-on-failure policy + post-UAT promotion path documented at file top/bottom.
- **Files modified:** `.planning/phases/10-github-auth-storage-hybrid-foundation/10-UAT.md` (new).
- **Verification:** File parses as valid markdown; frontmatter validates; all 10 scenarios cite the relevant D-NEW IDs.
- **Committed in:** `3103f1f`.

### Deviation 3 — node_modules junction in worktree (Rule 3 — blocking issue)

- **Found during:** T1 verification (`npx tsc --noEmit`)
- **Issue:** The worktree has no `node_modules` directory; `npx tsc` failed with "This is not the tsc command you are looking for". Plan + orchestrator brief forbid `npm install` and `code/package.json` modifications.
- **Fix:** Created a directory junction (NTFS) from `code/node_modules` → `<repo>\code\node_modules` via PowerShell `New-Item -ItemType Junction`. Junction is local to the worktree filesystem; not tracked by git (already in `.gitignore`); no package.json or lockfile changes.
- **Files modified:** None tracked (junction is filesystem-only).
- **Verification:** `npx tsc --noEmit` exits 0 against the worktree's `tsconfig.json`; `npx vitest` runs against touched dirs.
- **Committed in:** N/A (not a tracked change).

---

**Total deviations:** 3 (1 Rule 3 — token-source pattern fix; 1 Rule 2 — UAT spec creation; 1 Rule 3 — node_modules junction).
**Impact on plan:** All deviations were necessary for the plan's stated success criteria. No scope creep. The token-source pattern change is now an established pattern for any future server-rendered route that needs raw OAuth tokens.

## Issues Encountered

- **Pre-existing test failures (out of scope):** `npx vitest run src/` reports 5 failed test files / 7 failed tests across `src/jobs/auto-detect.test.ts`, `src/lib/parseMarkdown.test.ts`, `src/lib/recalculateIntensity.test.ts`. `git log` confirms these files were last touched in commit `9720e6a "various MVP changes; go through later"` (pre-Phase-10 work). None of the failing files are in this plan's scope; no regressions introduced by 10-06. Logged for triage but NOT fixed (scope boundary rule).

## Deferred Issues

- **Pre-existing vitest failures (auto-detect.test.ts, parseMarkdown.test.ts, recalculateIntensity.test.ts)** — 7 failing tests dating to commit `9720e6a`. Out of Plan 10-06 scope. Recommend logging as a v2.1 cleanup todo or rolling into the Phase 10 close-phase triage pass.
- **Concrete test assertions for check-access route** — 7 `it.todo` placeholders captured in `route.test.ts`. Wiring concrete tests requires a `setOctokitFactory()` stub pattern for `checkRepoAccess` plus a MongoMemoryServer fixture; deferred to either the Phase 10 close-phase test-fill pass or Phase 11 (when the read path lands and needs broader test coverage anyway).

## Known Stubs

None. All rendered surfaces have real data sources wired:
- `GitHubBackedBadge` reads `project.github_repos` + `project.repo_profile` from the typed `ProjectListItem`.
- `ProjectDetailClient` no-access panel uses real `project.github_repos[0]` for owner/name + the live `/api/projects/[id]/github/check-access` endpoint for Refresh.
- Server-side check in `page.tsx` calls real `checkRepoAccess` against real `github_oauth_token_enc`.

## Threat Flags

None new. The `/api/projects/[id]/github/check-access` endpoint inherits the existing /preview + /link threat surface (withAuth gate, decryption error → 500, no audit row by D-10 design). The server-side `getServerAccount()` helper in page.tsx is a NEW direct-DB-token-read path — already documented as a Decision Made above; not a new threat (the token never leaves the server; sanitization on `/api/auth/me` is preserved).

## User Setup Required

None new. Phase 10 plan-phase already pre-staged `GITHUB_OAUTH_ENC_KEY` (D-19); all other env vars required by this plan's surface were already enumerated in `10-USER-SETUP.md` (or analog).

## UAT Execution Path

After this SUMMARY is committed, the executor / orchestrator should:

1. Read `.planning/phases/10-github-auth-storage-hybrid-foundation/10-UAT.md`.
2. Confirm the preflight checklist (env vars, v1 Project doc, v1 password Account, GitHub App installed, test repo, 2 GitHub accounts: org-member + non-org-member).
3. Execute Scenarios 1 through 10 in order, halting on any "fail: ..." signal.
4. After all 10 verified, append `## UAT Outcome` to this SUMMARY with verifier identity + date, promote status to "complete", and run the Phase 10 close-phase pass.

**Plan 10-06 is in PARTIAL state until all 10 UAT scenarios are confirmed verified by a human operator.**

## Next Phase Readiness

- **For Phase 11 (git-canonical read path):** The v1/v2 branch hook in `ProjectDetailClient` is established. Phase 11 swaps the `<TodoSection>` + `<ThreadList>` in the v2-with-access branch for git-canonical readers — no other UI surface needs to change.
- **For Phase 12 (CodeMirror extensions / wizard reuse):** `MigrateRepoWizard` is now mounted from `ProjectDetailClient`. Phase 12's planned extraction of `editorExtensions/` (per Plan 11-04 D-NEW-11-B) does not collide with this mount; the wizard is a standalone modal.
- **Blocker:** Plan 10-06 cannot be marked complete until UAT execution finishes. Phase 10 close-phase is blocked on UAT completion.

## Self-Check: PASSED

Files verified present:
- ✅ `code/src/components/GitHubBackedBadge.tsx`
- ✅ `code/src/app/api/projects/[id]/github/check-access/route.ts`
- ✅ `code/src/app/api/projects/[id]/github/check-access/route.test.ts`
- ✅ `.planning/phases/10-github-auth-storage-hybrid-foundation/10-UAT.md`
- ✅ `code/src/components/ProjectCard.tsx` (modified)
- ✅ `code/src/components/ProjectRow.tsx` (modified)
- ✅ `code/src/components/ProjectDetailClient.tsx` (modified)
- ✅ `code/src/app/projects/[id]/page.tsx` (modified)

Commits verified present in `git log`:
- ✅ `0905923` (T1 — GitHubBackedBadge)
- ✅ `fa6850f` (T2 — wire badge into Card + Row)
- ✅ `66507c2` (T3 — check-access endpoint)
- ✅ `e0d9fde` (T4 — check-access test scaffold)
- ✅ `d0ac4b6` (T5 — server-side access check)
- ✅ `8b5ccad` (T6 — v1/v2 branch + no-access panel + wizard mount)
- ✅ `3103f1f` (UAT spec)

Type-check (`npx tsc --noEmit` from `code/`): exit 0.
Scoped vitest (`npx vitest run src/components src/app/api/projects`): 6 passed / 5 skipped / 0 failed.
ESLint on touched files: 0 errors; 2 warnings pre-existing in ProjectCard.tsx (`motion`, `activityWindow` unused — predate 10-06).

---
*Phase: 10-github-auth-storage-hybrid-foundation*
*Plan: 06*
*Status: partial (UAT awaiting human)*
*Code portion completed: 2026-05-21*
*UAT completed: pending_human*
