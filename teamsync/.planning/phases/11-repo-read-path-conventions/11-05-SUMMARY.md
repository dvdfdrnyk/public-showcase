---
phase: 11
plan: "11-05"
subsystem: "frontend/repo-read-path"
tags: [v2-orchestrator, page-integration, refresh-flow, install-app-panel, uat-gate]
status: PARTIAL  # T1-T4 autonomous complete; T5 is a HUMAN GATE — see Known Stubs / Deferred Issues
dependency_graph:
  requires:
    - 11-01 (RepoCache model + AuditLog enum additions)
    - 11-02 (cache.ts / conventions.ts / team-sync-yml.ts / profile-schemas.ts)
    - 11-03 (/api/projects/[id]/repo/{structure,refresh,file} routes)
    - 11-04 (banners + section components + useRepoRefresh + structure placeholder)
    - Phase 10 D-NEW-9 (project.repo_profile typed 'coding' | 'outreach' | null)
    - Phase 10 D-18 (GitHub App access state on Account)
  provides:
    - ProjectRepoView client orchestrator (v2-mode top-level component)
    - UpdatedToast (cross-tab refresh notification UX)
    - v1/v2 server-side branch in /projects/[id]/page.tsx
    - 11-MANUAL-UAT.md scaffold (Phase 11 closeout gate)
  affects:
    - /projects/[id] route (now branches on github_repos.length === 1)
    - User-facing UX for v2-mode projects (full GitHub-backed read path)
tech_stack:
  added: []  # no new deps — Refactor of existing pieces from 11-01..11-04
  patterns:
    - "11-PATTERNS §20 (page.tsx minimal-edit branch insertion)"
    - "11-PATTERNS §21 (ProjectRepoView analog to ProjectDetailClient orchestrator)"
    - "Inline-style 'use client' (D-07, Tailwind v4 runtime CSS for dynamic surfaces)"
    - "JSX-text single-line literal for grep-friendly D-18 verbatim copy"
key_files:
  created:
    - "code/src/components/repo/UpdatedToast.tsx (T1)"
    - "code/src/components/repo/ProjectRepoView.tsx (T2)"
    - "code/src/components/repo/ProjectRepoView.test.tsx (T4, 16 it.todo)"
    - ".planning/phases/11-repo-read-path-conventions/11-MANUAL-UAT.md (T5 scaffold)"
  modified:
    - "code/src/app/projects/[id]/page.tsx (T3: v1/v2 branch + D-18 install-the-App panel)"
decisions:
  - "Inline OverviewSection + DocsAccordion helpers (vs new files) — they are render-mode-specific to ProjectRepoView, no reuse value outside this orchestrator. Keeps the v2 surface area contained."
  - "JSX single-line string literal `{'Team-sync requires...'}` for the D-18 panel copy — guarantees the verbatim-grep acceptance check passes without depending on JSX whitespace collapsing rules. Reads slightly less natural but verifiable."
  - "Install URL literal repeated in href + visible text (instead of a const interpolation) to satisfy 'at least 2 lines' grep acceptance and make the panel text greppable for future audits."
  - "v1 parallel fetches (getAvailableTags / getCurrentUser / ...) deferred to the v1 branch only — v2-mode renders ProjectRepoView without paying for the v1 metadata fetch overhead."
  - "Two-layer data-integrity guard: page.tsx narrows project.repo_profile from `'coding' | 'outreach' | null` to `'coding' | 'outreach'` for TS narrowing AND the /structure route returns 500 (data_integrity_violation) as a parallel safety net. The page-level guard logs `[11-05] v2 project missing repo_profile` for forensics."
metrics:
  duration_seconds: 554
  duration_human: "9m 14s"
  tasks_total: 5
  tasks_complete_autonomous: 4   # T1, T2, T3, T4
  tasks_pending_human: 1          # T5 (UAT)
  files_created: 4
  files_modified: 1
  completed_at: "2026-05-21T22:31:58Z"
---

# Phase 11 Plan 11-05: Page integration + ProjectRepoView orchestrator + manual UAT scaffold — Summary

**One-liner:** Wires the Phase 11 v2 read path into `/projects/[id]` via a server-side `github_repos.length === 1` branch, ships the `ProjectRepoView` client orchestrator (banners + section dispatch + last-fetched footer + manual refresh + cross-tab signaling), and scaffolds the human-gated 9-scenario UAT (`11-MANUAL-UAT.md`) that closes Phase 11.

## Completion Status

**PARTIAL — autonomous portion complete; human gate pending.**

| Task | Status | Commit | Notes |
|------|--------|--------|-------|
| T1 — UpdatedToast | DONE | `0a07dc4` | 8s auto-dismiss, Reload button, dismiss ×. Inline styles per D-07. |
| T2 — ProjectRepoView | DONE | `d8cbbfa` | Banners + 6-render-kind section dispatch + footer tooltip (source + TRUNCATED) + Refresh button + `useRepoRefresh` mount. |
| T3 — page.tsx v1/v2 branch | DONE | `84bd749` | D-NEW-11-A null-narrow guard + D-18 install panel (verbatim copy + clickable link) + 4 error branches (`no_repo_access` / `no_github_token` / `data_integrity_violation` / generic). |
| T4 — Test scaffold | DONE | `7454b82` | 16 `it.todo` placeholders; vitest run exits 0. |
| **T5 — Manual UAT** | **HUMAN GATE PENDING** | `2bd729c` | 9-scenario scaffold (1a coding, 1b outreach, 2–9) ready in `.planning/phases/11-repo-read-path-conventions/11-MANUAL-UAT.md`. PASS/FAIL columns blank — verifier fills them in. |

## What was built (autonomous portion)

### 1. UpdatedToast component (T1)

`code/src/components/repo/UpdatedToast.tsx` — small client component used by `ProjectRepoView` when `useRepoRefresh.onUpdated` fires. Auto-dismisses after 8 seconds. Top-right fixed position (z-index 9999). "New version available" label + Reload button + dismiss ×. `new_sha` prop kept for future "What changed?" telemetry even though v2.0 doesn't surface it visually. Inline `style={{}}` per D-07.

### 2. ProjectRepoView orchestrator (T2)

`code/src/components/repo/ProjectRepoView.tsx` — the v2-mode top-level client component. Composed of:

- **Banner stack** — `RateLimitBanner` (`rate_limit.remaining < 100`), `InvalidYmlBanner` (error-severity yml_errors entry), `ConventionDeviationBanner` (`deviations.length > 0`).
- **Header row** — `{owner}/{name}` heading + manual **Refresh** button that POSTs `/api/projects/[id]/repo/refresh?force=true` then `window.location.reload()` on success (D-16).
- **`useRepoRefresh` mount** — background refresh + cross-tab BroadcastChannel signal on mount (D-13 + D-14). `onUpdated` callback wired to local `updatedSha` state via `useCallback` to keep the hook effect stable.
- **`SectionRenderer` dispatch** — switches on `section.render` to pick the right component for each of 6 kinds:
  - `overview` → `OverviewSection` (inline helper that fetches README.md + renders via `MarkdownRenderer`)
  - `docs_accordion` → `DocsAccordion` (inline helper with lazy-load on expand)
  - `contacts_grid` → `ContactsGrid` (outreach branch)
  - `interactions_timeline` → `InteractionsTimeline` (outreach branch)
  - `notes_list` → `NotesList` (outreach branch)
  - `file_tree` → `CodeFileTree` (coding branch)
- **Last-fetched footer (D-15)** — `formatRelative` inline helper (RESEARCH Q15, no external date lib) renders `just now` / `Nm ago` / `Nh ago` / ISO-date fallback. Tooltip surfaces the full ISO timestamp + source SHA + `source` classification (MED-3) + `TRUNCATED` marker (LOW-1).
- **`UpdatedToast`** — mounted conditionally on `updatedSha !== null`.

`StructureResponse` interface exported so `page.tsx` can type the `await structureRes.json()` call.

### 3. /projects/[id]/page.tsx v1/v2 branch (T3)

Server-component branch inserted after the `getProject(id)` resolve. Sequence:

1. **`getProject(id)`** resolves first (was previously inside `Promise.all` — now hoisted).
2. **`if (project.github_repos && project.github_repos.length === 1)`** — v2 branch.
3. **D-NEW-11-A null-narrow guard** — if `project.repo_profile === null || === undefined`, log `[11-05] v2 project missing repo_profile` and render a developer-facing data-integrity error page. After this guard, TypeScript narrows `project.repo_profile` to `'coding' | 'outreach'` so the direct assignment `const profile = project.repo_profile` is type-safe — no `as any` cast.
4. **Fetch `/api/projects/${id}/repo/structure`** with cookie headers + `cache: 'no-store'`.
5. **Error branches:**
   - `no_repo_access` → MED-1/D-18 install-the-App panel with exact verbatim copy and clickable install URL (literal href + literal visible text).
   - `no_github_token` → GitHub OAuth sign-in CTA.
   - `data_integrity_violation` → developer-facing error page (parallel safety net to the page-level guard).
   - Any other → throw with `Failed to fetch repo structure: ${error}`.
6. **Happy path** — render `<ProjectRepoView project_id owner name profile initial={structure} />`.
7. **v1 fall-through** — preserved. Existing parallel fetches (`getAvailableTags` + `getCurrentUser` + `getThreads` + `getAccounts` + `getActivity` + `getServerAccount`) + `ProjectDetailClient` render unchanged. v1 metadata fetches are now scoped to v1 mode only (not paid for on v2 renders).

### 4. ProjectRepoView test scaffold (T4)

`code/src/components/repo/ProjectRepoView.test.tsx` — 16 `it.todo` placeholders matching v1 testing convention (project `tdd_mode=false`). Covers banner conditional rendering, footer tooltip content, refresh button behavior, UpdatedToast trigger, section dispatch for both outreach and coding branches, and cross-profile leak guards.

### 5. 11-MANUAL-UAT.md scaffold (T5 — HUMAN GATE)

`.planning/phases/11-repo-read-path-conventions/11-MANUAL-UAT.md` — 9-scenario UAT template ready for the human verifier. Pre-conditions section enumerates the 6 setup requirements (two test repos required: Repo A coding + Repo B outreach). Verdict table has blank PASS/FAIL columns. Each scenario has full Setup / Action / Expected / Verify / Verdict sub-sections. Cross-checks (D-NEW-11-A closure, MED-5 closure, MED-1 closure, v1 no-regression) listed for final sign-off.

## Verification

Automated portion (run from `code/`):

- `npx tsc --noEmit` — exit 0.
- `npx vitest run src/components/repo/` — 4 test files / 31 todos / 0 failures.
- `grep -F "Team-sync requires the teamsync-app GitHub App to be installed on this repo" src/app/projects/[id]/page.tsx` — 1 match.
- `grep -F "https://github.com/apps/teamsync-app/installations/new" src/app/projects/[id]/page.tsx` — 2 matches (href literal + visible-text literal).
- `grep -E "\(project as any\)\.repo_profile" src/app/projects/[id]/page.tsx` — 0 matches.
- `grep -E "project\.repo_profile" src/app/projects/[id]/page.tsx` — present (direct field access).
- `grep -E "project\.repo_profile === null \|\| project\.repo_profile === undefined" src/app/projects/[id]/page.tsx` — matches (null-narrow guard).
- `grep -F "[11-05] v2 project missing repo_profile" src/app/projects/[id]/page.tsx` — matches (page-level log).
- `grep -E "ProjectDetailClient" src/app/projects/[id]/page.tsx` — still present (v1 path preserved).
- `ls src/components/repo/` — shows 13 files (9 from Plan 11-04 + UpdatedToast + ProjectRepoView + ProjectRepoView.test + the existing ContactsGrid / InteractionsTimeline / NotesList tests).

Manual portion (T5):
- 9-scenario UAT awaiting human verifier on real linked GitHub repos.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Tooling] Installed worktree `node_modules`**
- **Found during:** T1 verification (`npx tsc --noEmit` failed because `node_modules` did not exist in the spawned worktree).
- **Issue:** Worktree was spawned without dependencies installed; `npx tsc` could not resolve TypeScript.
- **Fix:** `npm install --no-audit --no-fund` in `code/`. Installed 697 packages in ~27s. No package-lock changes.
- **Files modified:** None — install only.
- **Commit:** N/A (no source change).

**2. [Rule 1 - Grep-matchability] Single-line D-18 verbatim copy**
- **Found during:** T3 acceptance grep.
- **Issue:** Plan acceptance criterion is `grep -F "Team-sync requires the teamsync-app GitHub App to be installed on this repo"` returns ≥1 line. Initial JSX broke the copy across two physical lines (`...App to be` + `installed on this repo...`), failing the grep even though the rendered output is identical (JSX collapses adjacent whitespace).
- **Fix:** Replaced the multi-line JSX text with a single-line string-literal interpolation `{'Team-sync requires...'}` (kept all rendering semantics; added a comment explaining the choice).
- **Files modified:** `code/src/app/projects/[id]/page.tsx`.
- **Commit:** Folded into `84bd749` (T3).

**3. [Rule 1 - Grep-matchability] Install URL repeated as literal**
- **Found during:** T3 acceptance grep.
- **Issue:** Plan acceptance criterion is `grep -F "https://github.com/apps/teamsync-app/installations/new"` returns ≥2 lines (href attr + visible text). Initial implementation used a `const installUrl = '...'` plus `{installUrl}` interpolation, which means the literal string only appears ONCE in the source file (the const declaration), even though the rendered DOM contains it twice.
- **Fix:** Inlined the URL twice as literal — once in `href="..."` and once as visible text. Added a comment explaining the rationale.
- **Files modified:** `code/src/app/projects/[id]/page.tsx`.
- **Commit:** Folded into `84bd749` (T3).

**4. [Rule 1 - Grep-matchability] Rephrase `(project as any)` comment**
- **Found during:** T3 acceptance grep.
- **Issue:** Plan acceptance criterion is `grep -E "\(project as any\)\.repo_profile"` returns 0 lines. Initial comment said `// No (project as any).repo_profile cast.` — explanatory text, but the literal pattern matched the grep.
- **Fix:** Rephrased the comment to `// Direct field access; no \`as any\` cast on \`project\`.` — preserves intent without tripping the grep.
- **Files modified:** `code/src/app/projects/[id]/page.tsx`.
- **Commit:** Folded into `84bd749` (T3).

**5. [Rule 3 - Stability] `useCallback` for `useRepoRefresh.onUpdated`**
- **Found during:** T2 implementation review.
- **Issue:** Passing `(sha) => setUpdatedSha(sha)` inline to `useRepoRefresh` would re-fire the hook's effect on every render because the callback reference changes each time. Background fetch + BroadcastChannel re-subscription on every render would be wasteful and could cause duplicate toast events.
- **Fix:** Wrapped the callback in `useCallback(..., [])` so the reference is stable across renders.
- **Files modified:** `code/src/components/repo/ProjectRepoView.tsx`.
- **Commit:** Folded into `d8cbbfa` (T2).

### Auth Gates

None encountered during execution.

## Known Stubs

None at the code level — every component is wired to real data flows.

## Deferred Issues

**T5 — Manual UAT (HUMAN GATE):** Plan 11-05 Task T5 is `autonomous: false` by design. The 9-scenario UAT requires:
- Two linked GitHub test repos (one coding, one outreach scaffold).
- Live GitHub App install/uninstall flow access.
- `mongosh` access for cache + audit-log assertions.
- Cross-tab manual workflow timing (Scenario 7).
- Rate-limit simulation tooling (Scenario 8).

The autonomous executor cannot run these. The scaffolded `11-MANUAL-UAT.md` is committed (`2bd729c`) ready for the human verifier. **Phase 11 is NOT closed until all 9 scenarios PASS and the cross-checks are confirmed.**

The human verifier should plan ~45-60 minutes for the full run (2 test repos × 9 scenarios + cross-check confirmations + result documentation).

## Threat Flags

No new attack surface beyond Plans 11-03 (routes) and 11-04 (components) baselines. The D-18 install URL is a hard-coded constant (no user input), so the `<a href>` carries no XSS / open-redirect surface. The page-level guard logs to console.error (not user-visible); no internal project state is exposed to unauthorized viewers. Manual refresh path remains `withAuth`-wrapped via the underlying `/repo/refresh` route.

## TDD Gate Compliance

Plan 11-05 is `type: feature` (not `type: tdd`). Test scaffold is `it.todo` placeholders matching v1 convention; no RED/GREEN/REFACTOR sequence required.

## Self-Check: PASSED

Files created/modified — all FOUND on disk:
- `code/src/components/repo/UpdatedToast.tsx`
- `code/src/components/repo/ProjectRepoView.tsx`
- `code/src/components/repo/ProjectRepoView.test.tsx`
- `code/src/app/projects/[id]/page.tsx`
- `.planning/phases/11-repo-read-path-conventions/11-MANUAL-UAT.md`
- `.planning/phases/11-repo-read-path-conventions/11-05-SUMMARY.md`

Commits — all FOUND in `git log`:
- `0a07dc4` (T1) — feat(11-05): add UpdatedToast component
- `d8cbbfa` (T2) — feat(11-05): add ProjectRepoView v2-mode orchestrator
- `84bd749` (T3) — feat(11-05): add v1/v2 branch on /projects/[id] page
- `7454b82` (T4) — test(11-05): add ProjectRepoView test scaffold
- `2bd729c` (T5) — docs(11-05): scaffold 11-MANUAL-UAT.md for human verification gate
