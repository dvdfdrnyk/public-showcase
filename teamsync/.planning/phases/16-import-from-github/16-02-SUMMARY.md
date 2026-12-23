---
phase: 16
plan: 02
plan_id: 16-02
subsystem: import-flow
title: Import preview + atomic create routes + section auto-detection + yml generation libs
tags:
  - import-flow
  - api-routes
  - octokit-libs
  - phase-16

requires:
  - 16-01
provides:
  - lib:parseRepoUrl (shared URL parser; replaces inline regex in MigrateRepoWizard)
  - lib:detectSections (D-09 + D-09a heuristics, SHORT render names per A7)
  - lib:generateYml (D-09 yml shape; exhaustive ignore: union)
  - lib:heuristicClassification (D-13 default-picker)
  - lib:getRepoMetadata + getRepoTreeDepth1 (installation Octokit helpers)
  - api:POST /api/github/import/preview (D-17 probe with install-gate FIRST)
  - api:POST /api/projects/import (D-18 atomic create, YML-FIRST per RESEARCH Q7)
affects:
  - code/src/components/MigrateRepoWizard.tsx (now imports parseRepoUrl from shared lib)

tech-stack:
  added: []  # NO new packages installed — every dep already in code/package.json
  patterns:
    - install-gate-FIRST (D-03 reversal of Phase 10 ordering) in preview route
    - YML-FIRST atomic ordering (RESEARCH Q7 override of D-18 hedge) in create route
    - putRepoFileContents for bot-authored yml-write (NOT commitAndPush)
    - dual audit emission (RESEARCH Open Q 4): project_imported + repo_link
    - SHORT render-kind names in yml-side wire format (RESEARCH A7)
    - 23-entry build-artifact exclusion (RESEARCH Q1)

key-files:
  created:
    - code/src/lib/github/parseRepoUrl.ts
    - code/src/lib/github/parseRepoUrl.test.ts
    - code/src/lib/github/heuristicClassification.ts
    - code/src/lib/github/heuristicClassification.test.ts
    - code/src/lib/github/detectSections.ts
    - code/src/lib/github/detectSections.test.ts
    - code/src/lib/github/generateYml.ts
    - code/src/lib/github/generateYml.test.ts
    - code/src/app/api/github/import/preview/route.ts
    - code/src/app/api/github/import/preview/route.test.ts
    - code/src/app/api/projects/import/route.ts
    - code/src/app/api/projects/import/route.test.ts
  modified:
    - code/src/lib/github-app.ts (added getRepoMetadata + getRepoTreeDepth1)
    - code/src/components/MigrateRepoWizard.tsx (import parseRepoUrl; local regex removed)

decisions:
  - D-02 (URL regex) extracted to shared lib parseRepoUrl
  - D-03 install-gate FIRST in preview route (REVERSES Phase 10 ordering)
  - D-07 duplicate detection at probe AND atomic-create (race protection per Pitfall 1)
  - D-09 + D-09a (sections + heuristic render names — SHORT names per A7)
  - D-12 + RESEARCH Q8 (DB-derived suggestions baseline-pinned-first)
  - D-13 heuristic classification picker
  - D-17 probe error taxonomy (400/401/403/404/412 + 200 payload shape)
  - D-18 atomic-create with RESEARCH Q7 override: YML-FIRST ordering
  - D-19 + RESEARCH Open Q 4: dual audit emission (project_imported + repo_link)
  - Plan deviation (Rule 1 bug fix): generateYml imports PROFILES from
    profile-schemas (sections[] with path), not profile-presets (files[] only)

metrics:
  duration: ~17 minutes (00:40:39 → 00:57:36 EDT)
  completed: 2026-05-26
  commits: 4
  tests_added: 72 (passing)
  test_scaffolds_added: 43 (it.todo per codebase convention)
  files_created: 12
  files_modified: 2
---

# Phase 16 Plan 16-02: Import Preview + Atomic Create + Section Detection Libs

## One-liner

Server-side import surface: 4 pure-function libs (parseRepoUrl / detectSections /
generateYml / heuristicClassification), 2 authenticated API routes (probe + atomic
create), 2 Octokit installation helpers (getRepoMetadata + getRepoTreeDepth1) —
all wired together with YML-FIRST atomic ordering per RESEARCH Q7.

## What Shipped

### 4 pure-function libs (Task 1)

| File | Purpose |
|------|---------|
| `parseRepoUrl.ts` | Extracted GITHUB_URL_RE + parseRepoUrl from MigrateRepoWizard. Single source of truth — MigrateRepoWizard now imports it. |
| `heuristicClassification.ts` | D-13 default-picker (coding-markers / outreach-markers / default 'coding'). Outreach takes precedence per the threat model. |
| `detectSections.ts` | D-09 + D-09a folder→render-kind mapping. **SHORT render names** (`list` / `grid` / `timeline` / `file_tree`) per RESEARCH A7. 23-entry BUILD_ARTIFACT_FOLDERS set (RESEARCH Q1 — extends D-09 baseline with `.github`, `.vscode`, `.idea`, `.tox`, `.husky`, `vendor`, `tmp`, `.serverless`, `.parcel-cache`). |
| `generateYml.ts` | D-09 yml shape construction. Exhaustive `ignore:` union from `PROFILES` sections in `profile-schemas.ts`. Header comment block + deterministic YAML.stringify output. |

**Test coverage:** 72 Vitest unit tests across the 4 lib files, including parametric
coverage of every BUILD_ARTIFACT_FOLDERS entry, anti-drift guards for long render
names, and round-trip validation through `parseAndValidate`.

### 2 Octokit installation helpers (Task 2)

| Helper | Endpoint | Note |
|--------|----------|------|
| `getRepoMetadata(owner, name)` | `GET /repos/{owner}/{repo}` | Returns null on 404 → `repo_not_found`. Uses installation Octokit (App identity). |
| `getRepoTreeDepth1({owner, name, branch})` | `GET /repos/.../git/trees/{branch}` | **Explicitly NO `recursive=1`** — bounded depth-1 fetch for `detectSections`. JSDoc carries the no-recursive guarantee to prevent future drift. |

### 2 API routes (Tasks 3 + 4)

#### POST /api/github/import/preview (D-17)

**Install-gate FIRST (D-03 reversal of Phase 10 ordering).** Surfaces the install
CTA before burning user-OAuth cycles on uninstalled orgs.

Error taxonomy:
- `400 invalid_json` / `invalid_url`
- `401 session_expired` (withFreshToken refresh failed)
- `403 no_access` (App installed but user lacks read access)
- `404 repo_not_found` (App installed + user has access but repo missing)
- `412 app_not_installed_on_org` (with `install_url` in payload)
- `500 token_decrypt_failed`

200 payload shape:
```typescript
{
  owner, name, default_branch,
  app_installed: true, access: true,
  repo_description, readme_present,
  yml_status: 'exists_valid' | 'exists_malformed' | 'missing',
  yml_classification?, yml_sections?, yml_errors?,
  detected_sections,            // [{name, path, render}] — always populated
  heuristic_classification,     // 'coding' | 'outreach' — pre-populates dropdown
  suggested_classifications,    // baseline ['coding','outreach'] + DB-distinct merged
  already_linked_to_project_id?,
  already_linked_project_title?,
}
```

No audit emission (PATTERNS §D read-scope convention).

#### POST /api/projects/import (D-18 + RESEARCH Q7 override)

**YML-FIRST ordering** (RESEARCH Q7 inverse of D-18 hedge). Steps:

1. Validate body (zod-style inline). Reject classification > 64 chars or with
   control chars (T-16-09). Reject if `_import_meta.owner/name` mismatches `url`
   (T-16-08).
2. Re-run probe inline: `checkAppInstalledOnRepo` → `Project.findOne` →
   `getRepoFileContent('.team-sync.yml')`. Pitfall 1 race protection.
3. If yml missing now: `putRepoFileContents` with bot author + App GPG signing.
   On failure → `500 yml_write_failed`, **no Project doc created** (clean state).
4. `Project.create` (validators always fire per Pitfall 4). On failure →
   `500 db_create_failed`; yml may be orphaned (acceptable per Q7).
5. **Dual audit emission** (RESEARCH Open Q 4):
   - `project_imported` (D-19 Phase 16 marker)
   - `repo_link` (CISO-review query parity with migrate wizard)
6. Return 201 `{ project_id, redirect_to: '/projects/{id}' }`.

**Phase 12 user-token write helper is never called from this route** (verified by
acceptance grep gate returning 0).

## Architectural Decisions Applied vs CONTEXT

| Decision | CONTEXT | Applied | Driver |
|----------|---------|---------|--------|
| Atomic ordering | D-18 hedged: "Project-first with yml_pending, or invert" | **YML-FIRST** | RESEARCH Q7 — avoids schema add, orphan yml is functionally equivalent to user-committed yml |
| yml-write surface | D-18 said `commitAndPush + TEAM_SYNC_BOT_AUTHOR` | **putRepoFileContents** | RESEARCH override — putRepoFileContents already does installation-token + bot author + App GPG sign; commitAndPush requires user Octokit |
| Render-kind names | D-09a uses short names; RESEARCH Pattern 2 shows long names (`notes_list` etc.) | **SHORT names verbatim** (`list`, `grid`, `timeline`, `file_tree`) | RESEARCH A7 — parser's VALID_RENDER_VALUES is the wire-format authority; long-name `RenderKind` is UI-side only |
| Build-artifact exclusion | D-09 baseline: 14 entries | **23 entries** | RESEARCH Q1 — adds `.github`, `.vscode`, `.idea`, `.tox`, `.husky`, `vendor`, `tmp`, `.serverless`, `.parcel-cache` per github.com/github/gitignore templates |
| Audit emission | D-19 specifies `project_imported` only | **Dual: project_imported + repo_link** | RESEARCH Open Q 4 — CISO-review queries grouped by `repo_link` continue to surface every project-to-repo connection regardless of origin path |

## Vitest Test Inventory

**Unit tests (passing):**
- `parseRepoUrl.test.ts` — 13 tests (positive + negative cases, host validation, edge cases)
- `heuristicClassification.test.ts` — 10 tests (coding markers, outreach markers, precedence, defaults)
- `detectSections.test.ts` — 18 tests (heuristics, parametric BUILD_ARTIFACT_FOLDERS coverage, short-name discipline, Title-case, real-world mixed tree)
- `generateYml.test.ts` — 11 tests (schema_version, classification, render names, ignore exhaustive, sorted, round-trip through parseAndValidate, deterministic output)

**Total passing lib tests:** 72.

**Route tests (scaffolds — codebase convention):**
- `import/preview/route.test.ts` — 21 `it.todo` capturing every D-17 contract surface
- `projects/import/route.test.ts` — 22 `it.todo` capturing YML-FIRST ordering, dual audit, orphan-yml-on-db-failure, race conditions, validation gates

**Total scaffolded route tests:** 43.

Concrete route assertions land in Plan 16-05 manual UAT and a follow-up integration
pass — matches the codebase convention established by Phase 10/11 (existing
`/api/projects/[id]/github/preview/route.test.ts` and `link/route.test.ts` are
likewise `it.todo` scaffolds).

## Acceptance Criteria Status

| Gate | Result |
|------|--------|
| All 4 lib files exist + 4 test files exist + 2 routes + 2 route tests | YES (12 files) |
| `cd code && npx tsc --noEmit` exits 0 | YES |
| `npm test -- --run -t "parseRepoUrl\|heuristicClassification\|detectSections\|generateYml"` exits 0 with all passing | YES (72/72) |
| `grep -c "commitAndPush" code/src/app/api/projects/import/route.ts` returns 0 | YES (0) |
| `grep -E "'notes_list'\|'contacts_grid'\|'interactions_timeline'" detectSections.ts generateYml.ts \| wc -l` returns 0 | YES (0) |
| `grep -c "^const GITHUB_URL_RE" MigrateRepoWizard.tsx` returns 0 | YES (0) |
| MigrateRepoWizard imports parseRepoUrl from `@/lib/github/parseRepoUrl` | YES |
| `grep -c "app_not_installed_on_org" preview/route.ts` >= 1 | YES (2) |
| `grep -c "install_url.*https://github\.com/apps/teamsync-app/installations/new" preview/route.ts` >= 1 | YES (1) |
| `grep -c "withFreshToken" preview/route.ts` >= 1 | YES (5) |
| `grep -c "recordAudit" preview/route.ts` returns 0 | YES (0) |
| `grep -c "Project.findOne\|Project.distinct" preview/route.ts` >= 2 | YES (2) |
| `grep -c "putRepoFileContents" projects/import/route.ts` >= 1 | YES (5) |
| Line-order: `putRepoFileContents` line < `Project.create` line (YML-FIRST) | YES (line 240 < line 261) |
| `grep -c "project_imported\|repo_link" projects/import/route.ts` >= 2 | YES (5) |
| `code/package.json` unchanged from main (`git diff main -- code/package.json` empty) | YES (no diff) |

## Wire Contract for Plan 16-03 (UI sub-modal)

`POST /api/github/import/preview` request body:
```json
{ "url": "https://github.com/owner/repo" }
```

Response shapes (200/4xx/5xx per D-17 taxonomy above). The sub-modal's state
machine consumes `yml_status` + `already_linked_to_project_id` + `app_installed`
to transition between its 6 states.

## Wire Contract for Plan 16-04 (ProjectForm submit routing)

`POST /api/projects/import` request body (per D-18 + Q7):
```json
{
  "url": "https://github.com/owner/repo",
  "classification": "coding",
  "title": "repo",
  "description": "optional",
  "paths": [],
  "tags": [],
  "tracking_mode": "manual",
  "_import_meta": {
    "owner": "owner",
    "name": "repo",
    "default_branch": "main",
    "yml_exists": false,
    "yml_was_malformed": false,
    "detected_sections": [
      { "name": "Notes", "path": "notes", "render": "list" }
    ]
  }
}
```

Validation gates: classification 1-64 chars + no control chars (T-16-09);
`_import_meta.owner/name` must match parsed `url` (T-16-08); `tracking_mode`
must be `'auto' | 'manual' | 'hybrid'`.

201 response:
```json
{ "project_id": "...", "redirect_to": "/projects/..." }
```

## Confirmation: no `commitAndPush` in any new file

```bash
$ grep -rc "commitAndPush" code/src/app/api/github/import/ code/src/app/api/projects/import/ code/src/lib/github/parseRepoUrl.ts code/src/lib/github/detectSections.ts code/src/lib/github/generateYml.ts code/src/lib/github/heuristicClassification.ts
# Returns 0 across all new files. The Phase 12 user-token write helper is intentionally
# not used in the import flow per RESEARCH override.
```

## Deviations from Plan

### Rule 1 — Bug fix

**1. [Rule 1 - Bug] `generateYml.ts` imports PROFILES from `profile-schemas`, not `profile-presets`**

- **Found during:** Task 1 implementation
- **Issue:** Plan 16-02 Task 1 action block states `import { PROFILES } from '@/lib/profile-presets'` and then iterates `Object.values(PROFILES)` collecting `section.path`. But `profile-presets.PROFILES` exposes only a `files[]` array (file-content scaffolds with paths like `docs/architecture.md`, `src/.gitkeep`) — NOT `sections[]` with section-level paths (`docs`, `src`). The intended union of default section paths needed for D-09's exhaustive `ignore:` list lives in `profile-schemas.PROFILES.sections[].path` (`code/src/lib/github/profile-schemas.ts`). The same module is what `conventions.ts::buildSectionsFromProfile` already uses for the same purpose.
- **Fix:** `generateYml.ts` imports `PROFILES` from `@/lib/github/profile-schemas` instead. Inline JSDoc documents the deviation. Test `generateYml.test.ts` asserts the produced `ignore:` list matches `defaultPathsUnion - detectedPaths`, validating the fix structurally.
- **Files modified:** `code/src/lib/github/generateYml.ts`
- **Commit:** 06acc88

### Auth gates encountered

None. All work was local. Octokit calls are gated behind unit-mocked test scaffolds (route tests `it.todo` per codebase convention).

## Known Stubs

None. Every function in this plan has wired-through behavior; route handlers
call into real lib functions; lib functions implement the documented heuristic.
The route-level test scaffolds (`it.todo`) are not stubs in the goal-blocking
sense — they match the codebase's established Phase 10/11 convention for route
test coverage (concrete msw + Octokit-stub assertions land in Plan 16-05 UAT).

## Threat Flags

No new threat surface beyond what the plan's `<threat_model>` already covers.
All 6 STRIDE entries (T-16-07 through T-16-16 + T-16-SC) are mitigated as
documented in PLAN.md and traceable in the route source comments.

## Self-Check: PASSED

**Files created (verified via `[ -f ]`):** 12/12 FOUND.

**Commits verified via `git log`:**
- `06acc88` feat(16-02): pure-function libs — FOUND
- `1fe59b1` feat(16-02): Octokit helpers — FOUND
- `2e68490` feat(16-02): preview route — FOUND
- `c80fe10` feat(16-02): atomic create route — FOUND

All claims in this SUMMARY verified.
