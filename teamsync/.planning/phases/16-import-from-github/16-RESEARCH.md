# Phase 16: Import Existing GitHub Repo as TeamSync Project — Research

**Generated:** 2026-05-25
**Source:** `16-CONTEXT.md` (30 locked decisions D-01..D-30) + Phase 10 + Phase 11 + Phase 12 shipped code surfaces.
**Purpose:** Resolve implementation-level questions before `/gsd:plan-phase 16`. Each Q answers a specific design or code-integration question. Answers are anchored in the **already-shipped** v2.0 codebase (Phase 10/11/12) — Phase 16 is additive on top of fully landed primitives, not greenfield.

> Phase 16 is the **second on-ramp** for v2 project creation. The CONTEXT locks 30 decisions; this RESEARCH answers the open questions about HOW to wire them into the existing `MigrateRepoWizard` pattern, the Phase 11 `/structure` route's yml parser, the Phase 12 `commitAndPush` write surface, and the v1 `TagCombobox` autocomplete component.

---

<user_constraints>

## User Constraints (from 16-CONTEXT.md)

### Locked Decisions

The CONTEXT.md locks **30 decisions D-01..D-30**. Verbatim summary by area:

**Import flow UX (D-01..D-05):**
- D-01: Second import button in New Project modal (`ProjectForm.tsx` line ~566 sibling to `↑ Import from Markdown`).
- D-02: Full GitHub URL only; share regex with `MigrateRepoWizard.tsx` line 96 (`/^https?:\/\/github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/`); extract to `code/src/lib/github/parseRepoUrl.ts`.
- D-03: App-install gate fires at URL submit, BEFORE metadata fetch. On 412 `app_not_installed_on_org`, sub-modal renders install deep-link `https://github.com/apps/teamsync-app/installations/new` + "Retry probe".
- D-04: Single-modal review screen (6 states: URL entry, App-install gate, review-with-yml, review-no-yml, malformed-yml, already-linked).
- D-05: On "Import as Project", opens main New Project modal with auto-filled `title` / `description` / `paths` / `tags=[]` / `classification` / `tracking_mode=manual` plus hidden `_import_meta`.

**yml + README behavior (D-06..D-09b):**
- D-06: yml exists + valid → use as-is; repo unchanged on Create; classification is read-only "(from `.team-sync.yml`)" annotation.
- D-07: Duplicate detection via `Project.findOne({ 'github_repos.owner': owner, 'github_repos.name': name })` — existing compound index supports this.
- D-08: yml exists + malformed → block import; show inline error list; "Import as Project" disabled.
- D-09: yml missing → auto-detect sections from top-level tree (depth 1) via Octokit `git/trees`; on Create, write yml with `schema_version: 2` + `classification` + `sections:` + exhaustive `ignore:` block.
- D-09a: Render-kind heuristics — `notes|journal|log|diary` → `list`; `contacts|people|members|team|customers` → `grid`; `interactions|events|meetings|calls|history|timeline` → `timeline`; `docs|documentation|guides|references` → `file_tree`; other → `file_tree` (default).
- D-09b: README handling — status only ("README.md found ✓" or "No README exists" placeholder); NEVER auto-create.

**Classification semantics — schema rename (D-10..D-13):**
- D-10: `Project.repo_profile` enum → `Project.classification` free-form String; yml `profile:` → `classification:` with `schema_version` bump 1 → 2; parser transition layer.
- D-10a: yml parser accepts BOTH `profile:` (legacy) and `classification:` (new) with specific error/warn codes per schema_version + field combo (5 cases).
- D-11: Migrate wizard UX stays enum-bound; only TypeScript field name changes.
- D-12: Classification dropdown UX — v1-tag-system pattern (`TagCombobox.tsx` reference); free-form + autocomplete + create-new; case-sensitive.
- D-13: Heuristic default — `src/`|`tests/`|`package.json`|`pyproject.toml`|`Cargo.toml`|`go.mod`|`Gemfile` → `coding`; `contacts/`|`interactions/`|`outreach/`|`crm/` → `outreach`; else `coding`.

**Runtime / consumer impact (D-14..D-16):**
- D-14: `buildSectionsFromProfile()` graceful fallback — `if (!profile) return [];` for unknown classifications.
- D-15: `applyTeamSyncYmlOverrides()` is already correct; no code change.
- D-16: One-time mongosh backfill `repo_profile` → `classification` on Project collection (AuditLog has NO `repo_profile` field — verified below).

**Endpoint design (D-17..D-19):**
- D-17: `POST /api/github/import/preview` — URL-keyed probe; 200/400/403/404/412 status taxonomy.
- D-18: `POST /api/projects/import` — atomic create with optional yml write; re-runs probe in-route to detect race conditions.
- D-19: AuditLog enum extension — `project_imported` + `legacy_yml_profile_warning` (2 new values → 33 total).

**UI surfaces (D-20..D-21):**
- D-20: New file `code/src/components/ImportFromGitHubModal.tsx` with 6-state machine.
- D-21: `ProjectForm.tsx` integration — sibling button at line ~566; `applyParsedFields` reused for auto-fill; new `setImportMeta` state routes form submit to `/api/projects/import` instead of standard create.

**Phase boundaries (D-22..D-30):** No webhooks (D-22), no retroactive activity backfill (D-23), no subdir scoping (D-24), `default_branch` only (D-25), `README.md` only (D-26), no bare `owner/repo` (D-27), no GitHub-topics auto-fill (D-28), migrate wizard stays enum (D-29), one-shot v2 schema bump (D-30).

### Claude's Discretion

The CONTEXT does NOT carve out a "Claude's Discretion" block, but several implementation-level questions remain open:

- **Atomic write ordering** (D-18 raises both inversions explicitly): "the route should attempt Project creation FIRST (with `yml_pending: true`-style state), then write yml, then update Project to `yml_pending: false`. If yml write fails after Project create, the route deletes the Project doc and returns 500 with diagnostic. (Plan 16-02 finalizes this ordering — could also be inverted with a 2-step UI confirmation.)" — **Plan 16-02 picks final ordering.** This RESEARCH recommends ordering in Q7.
- **`suggested_classifications` query timing** — eager on probe response, or lazy on dropdown click? Performance tradeoff is small (~single-digit projects). This RESEARCH recommends eager-on-preview in Q8.
- **`detectSections.ts` heuristics test strategy** — pure-function unit test coverage of the heuristic map (D-09a) is the natural test boundary. Q10 covers Vitest split.
- **Whether to add `yml_pending` to the Project schema** — required if Plan 16-02 picks the "create Project first, then write yml" ordering. This RESEARCH recommends inverse ordering (write yml first) to avoid the schema change. See Q7.

### Deferred Ideas (OUT OF SCOPE)

Verbatim from CONTEXT.md `<deferred>` block:

- Webhook setup on import — v2.1
- Retroactive activity backfill from existing repo history — v2.1+
- Subdir scoping / monorepo-aware imports — v2.1
- Custom branch picker in import — v2.1
- README variants (`.rst`, `.org`, `.txt`) — v2.X if requested
- Auto-fill tags from GitHub topics — v2.1
- Migrate wizard going free-form — not planned
- Classification merge / rename UI — v2.X analytics
- Bare `owner/repo` URL format — v2.X if requested
- Free-form classification picker on project-edit page — v2.X
- Drop legacy `profile:` yml support — v2.X analytics-driven
- yml schema_version 3 — out of scope

</user_constraints>

---

<phase_requirements>

## Phase Requirements

The ROADMAP entry for Phase 16 declares `IMPORT-01..05` as expected new IDs (TBD: assigned during planning). Below is the **recommended** ID set mapped from the 8 ROADMAP Success Criteria (SC) and the 30 CONTEXT decisions:

| ID | Description | Maps to SC | Maps to CONTEXT |
|----|-------------|-----------|-----------------|
| **IMPORT-01** | A signed-in user can paste a full GitHub URL into the New Project modal's new "Import from GitHub" sub-modal and complete the import without modifying repo content (only `.team-sync.yml` written if absent) | SC-1 | D-01, D-02, D-04, D-05, D-20, D-21 |
| **IMPORT-02** | The import flow's App-install gate fires BEFORE any metadata fetch — on 412, user sees install deep-link and can retry | SC-2 | D-03, D-17 (412 path) |
| **IMPORT-03** | yml-exists + valid → respect verbatim; yml-malformed → block with inline error; yml-missing → auto-detect sections + generate on Create with exhaustive `ignore:` | SC-3, SC-4 | D-06, D-08, D-09, D-09a, D-09b |
| **IMPORT-04** | Classification is a free-form string; schema relaxation drops `'coding'|'outreach'` enum on Project + yml; dropdown suggests baseline + DB-distinct values + accepts novel values | SC-5 | D-10, D-10a, D-12, D-13 |
| **IMPORT-05** | Cross-project duplicate detection blocks importing a repo already linked elsewhere (404 → "Open existing →" link replaces primary action) | SC-6 | D-07 |
| **IMPORT-06** | Existing v2 projects (`repo_profile: 'coding'|'outreach'`) keep working after schema rename — backfill migration runs as part of Plan 16-01 deployment; runtime `buildSectionsFromProfile()` gracefully falls back for unknown classifications | SC-7 | D-14, D-15, D-16 |
| **IMPORT-07** | Migrate wizard UX stays enum-bound (radio cards 'coding' / 'outreach'); only the import flow surfaces free-form classification dropdown | SC-8 | D-11, D-29 |

**Recommendation:** Open `/gsd:plan-phase 16` with `IMPORT-01..07` as the locked requirement IDs. The planner reconciles against ROADMAP placeholder `IMPORT-01..05` by either: (a) collapsing IMPORT-04+IMPORT-07 into a single classification requirement and IMPORT-03+IMPORT-06 into a yml requirement (gets to 5), or (b) adopting the 7-ID set above (cleaner separation, recommended). REQUIREMENTS.md Traceability table should be updated to add all 7 → Phase 16.

</phase_requirements>

---

## Project Constraints (from CLAUDE.md)

**`./CLAUDE.md` does not exist** at the repo root. No project-level CLAUDE.md directives apply.

Project conventions inferred from the shipped Phase 10/11/12 code (these are de-facto rules the plan-checker enforces):

- **Lib-gate pattern (`PATTERNS §2 / §3`):** route handlers MUST call into the lib layer (`code/src/lib/github/*.ts` or `code/src/lib/github-app.ts`) for ALL GitHub API access. No route ever invokes `Octokit.rest.*` or raw `fetch('https://api.github.com')` directly. Phase 16 routes (`/api/github/import/preview` + `/api/projects/import`) MUST honor this — any tree fetch / metadata fetch / yml read goes through the lib boundary.
- **Pure-classifier libs (`PATTERNS §5`):** modules like `conventions.ts` have NO I/O — they take pre-fetched data and return data structures. `detectSections.ts` (new in Plan 16-02) should follow the same pattern — input: `{ tree_entries }`, output: `{ detected_sections }`. The Octokit fetch happens in the route or a separate I/O-only wrapper, NOT in `detectSections.ts`.
- **withFreshToken (D-NEW-3, Phase 10):** every user-OAuth-token call MUST be wrapped in `withFreshToken(account, async (accessToken) => ...)` so an expired access token auto-refreshes via the stored refresh token. Routes calling `checkRepoAccess` / user-scope reads — wrap. Routes calling installation-scope ops (`checkAppInstalledOnRepo`, `getRepoFileContent`, `putRepoFileContents`) — do NOT wrap (App auth, not user auth).
- **AuditLog never wrapped in try/catch (D-NEW-7, Phase 10):** `recordAudit` already swallows internal errors; route handlers call it directly.
- **Vitest + msw for route tests; MongoMemoryServer for lib tests touching Mongoose.** Standard pattern across Phase 10/11/12.
- **`runValidators: true` on `findByIdAndUpdate`** when updating enum-validated fields. After the D-10 rename drops the enum constraint on `classification`, this flag becomes irrelevant for that field but should stay for other validators.

---

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| URL parsing + regex match (D-02) | Shared lib (`lib/github/parseRepoUrl.ts`) | UI sub-modal (eager-validate) | Pure function; same regex needed in migrate wizard + new sub-modal; extract once. |
| App-install gate probe (D-03) | API route (`/api/github/import/preview`) | UI sub-modal (412 state) | Server-side because installation token + GitHub App auth lives server-side only. |
| Tree fetch at depth 1 (D-09) | Lib layer (`lib/github/detectSections.ts` + `lib/github/client.ts` extension) | API route (caller) | Lib-gate pattern: Octokit access goes through `client.ts`; pure-classifier `detectSections.ts` takes tree entries and returns sections. |
| Section heuristics (D-09a) | Lib layer (`lib/github/detectSections.ts`) | — | Pure function: input `tree_entries` → output `RenderedSection[]`. No I/O. |
| yml schema_version 2 parser (D-10a) | Lib layer (`lib/github/team-sync-yml.ts` extension) | — | Already-shipped pure parser; extend in-place with transition logic. |
| Duplicate detection (D-07) | API route (`/api/github/import/preview` + re-run in `/api/projects/import`) | DB layer (Mongoose query on existing index) | Existing compound index `{ 'github_repos.owner': 1, 'github_repos.name': 1 }` supports the query. Re-run in atomic create route catches race. |
| Schema rename + backfill (D-10 + D-16) | Mongoose model edit + one-time mongosh script | Code-side TS find-and-replace | One-shot ops; script committed as `code/src/scripts/migrate-classification-rename.ts`. |
| Classification dropdown UI (D-12) | Client component (`ClassificationPicker.tsx`) | API route (`/api/github/import/preview` returns `suggested_classifications`) | New file; pattern reference is `TagCombobox.tsx`. Server returns the DB-distinct list; UI handles the autocomplete + create-new affordance. |
| yml-write on Create (D-09, D-18) | Lib layer (`lib/github/write.ts` `commitAndPush` REUSED) | API route (`/api/projects/import` orchestrator) | Phase 12's `commitAndPush` already does exactly what Plan 16-02 needs — including conflict-marker scan + cache invalidation + audit. No new write primitive needed. |
| Atomic create orchestration (D-18) | API route (`/api/projects/import`) | — | Server-only; sequences yml write + Project doc create + audit row. |
| Runtime fallback for unknown classification (D-14) | Lib layer (`lib/github/conventions.ts`) | — | Two-line change to `buildSectionsFromProfile()`. |
| Migrate wizard adaptation (D-11) | Client component (`MigrateRepoWizard.tsx` TypeScript-only edits) | — | Field name `profile` → `classification` in TS code; UI stays radio-card identical. |

---

## Standard Stack

### Core

All Phase 16 dependencies are **already installed** (verified `code/package.json` head of file):

| Library | Version (installed) | Purpose | Status |
|---------|---------------------|---------|--------|
| `@octokit/rest` | ^22.0.1 | Tree fetch at depth 1 (D-09); already used by Phase 11 `client.ts` | [VERIFIED: code/package.json] |
| `@octokit/app` | ^16.1.2 | Installation Octokit factory (D-03 install-gate probe) | [VERIFIED: code/package.json] |
| `@octokit/plugin-throttling` | ^11.0.3 | Throttling plugin on user-scope Octokit | [VERIFIED: code/package.json] |
| `yaml` | ^2.9.0 | yml parsing (already used by `team-sync-yml.ts`); also used to **serialize** generated yml on D-09 yml-write | [VERIFIED: code/package.json] |
| `mongoose` | ^9.3.0 | Schema rename + backfill | [VERIFIED: code/package.json] |
| `zod` | ^3.23.8 | Request body validation for new routes (already used by Phase 12 routes) | [VERIFIED: code/package.json] |
| `vitest` | ^4.1.0 | Test framework | [VERIFIED: code/package.json] |
| `mongodb-memory-server` | ^11.0.1 | DB-touching test harness | [VERIFIED: code/package.json] |

### Supporting

| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| `next` | 16.1.6 | App Router routes (already used) | New API routes follow `code/src/app/api/.../route.ts` pattern |
| `react` | 19.2.3 | UI components | New modals use existing patterns |

### Alternatives Considered

None. Phase 16 is purely additive on top of the v2.0 stack. No new dependency adds.

**Installation:** No new packages need to be added. `npm install` already covers everything.

---

## Package Legitimacy Audit

**Not applicable.** Phase 16 installs ZERO new packages. All required libraries are already in `code/package.json` at versions verified above. No slopcheck run needed.

---

## Architecture Patterns

### System Architecture Diagram

```
                          USER (browser)
                                │
                                │ pastes GitHub URL
                                ▼
                  ┌──────────────────────────────────┐
                  │ <ImportFromGitHubModal /> (D-20) │
                  │  6-state machine (1..6)          │
                  └──────────────────────────────────┘
                                │
                                │ POST { url }
                                ▼
              ┌──────────────────────────────────────────┐
              │ /api/github/import/preview (D-17)        │
              │  • parseRepoUrl (D-02 shared lib)        │
              │  • checkAppInstalledOnRepo (Phase 10)    │ ← 412 if not installed
              │  • withFreshToken → checkRepoAccess       │
              │  • Project.findOne (D-07 duplicate-check) │
              │  • getRepoMetadata (NEW; small wrapper)  │
              │  • getRepoFileContent('README.md')        │ ← 200/404
              │  • getRepoFileContent('.team-sync.yml')   │ ← 200/404
              │  • parseAndValidate (yml; D-10a aware)    │
              │  • IF yml missing: getTreeDepth1 →        │
              │    detectSections.ts (D-09 + D-09a)       │
              │  • Project.distinct('classification')     │
              │    (D-12 suggestions)                     │
              │  • heuristicClassification (D-13)         │
              └──────────────────────────────────────────┘
                                │
                                │ probe response (one of 6 shapes)
                                ▼
                  ┌──────────────────────────────────┐
                  │ Sub-modal switches to State 3/4/ │
                  │ 5/6 based on response shape      │
                  └──────────────────────────────────┘
                                │
                                │ user clicks "Import as Project"
                                ▼
                  ┌──────────────────────────────────┐
                  │ Main New Project modal (D-21)    │
                  │  applyParsedFields(parsed)        │
                  │  setImportMeta(meta)              │
                  └──────────────────────────────────┘
                                │
                                │ user reviews + clicks "Create"
                                ▼
              ┌──────────────────────────────────────────┐
              │ /api/projects/import (D-18)              │
              │  1. Re-run probe inline                  │
              │  2. IF yml_missing: serialize generated  │
              │     yml + commitAndPush (Phase 12)       │
              │     (RECOMMENDED ordering — see Q7)      │
              │  3. Project.create({ classification,     │
              │     github_repos, ... })                 │
              │  4. recordAudit('project_imported')      │
              └──────────────────────────────────────────┘
                                │
                                ▼ 201 { project_id, redirect_to }
                          Client navigates to /projects/{id}
                                │
                                ▼
              ┌──────────────────────────────────────────┐
              │ Phase 11 /repo/structure (already shipped)│
              │  • buildSectionsFromProfile (D-14 graceful│
              │    fallback for unknown classifications)  │
              │  • applyTeamSyncYmlOverrides (D-15        │
              │    unchanged — yml `sections:` carries    │
              │    the load via exhaustive `ignore:`)     │
              └──────────────────────────────────────────┘
```

### Component Responsibilities

| File | Responsibility | New / Modified |
|------|----------------|----------------|
| `code/src/components/ImportFromGitHubModal.tsx` | 6-state sub-modal (D-20) | **NEW** (Plan 16-03) |
| `code/src/components/ClassificationPicker.tsx` | Free-form autocomplete (D-12) | **NEW** (Plan 16-03) |
| `code/src/components/ProjectForm.tsx` | Second import button + `setImportMeta` state (D-21) | **MODIFIED** (Plan 16-04) |
| `code/src/lib/github/parseRepoUrl.ts` | Shared URL parser (D-02) | **NEW** (Plan 16-02; extracted from MigrateRepoWizard) |
| `code/src/lib/github/detectSections.ts` | Pure-function heuristics (D-09 + D-09a) | **NEW** (Plan 16-02) |
| `code/src/lib/github/generateYml.ts` | yml serialization with exhaustive `ignore:` (D-09) | **NEW** (Plan 16-02) |
| `code/src/lib/github/heuristicClassification.ts` | D-13 default-picker logic | **NEW** (Plan 16-02; could fold into detectSections.ts) |
| `code/src/lib/github-app.ts` | Add `getRepoMetadata()` + `getTreeDepth1()` helpers | **MODIFIED** (Plan 16-02) |
| `code/src/lib/github/team-sync-yml.ts` | schema_version 2 + transition layer (D-10a) | **MODIFIED** (Plan 16-01) |
| `code/src/lib/github/conventions.ts` | `buildSectionsFromProfile` graceful fallback (D-14) | **MODIFIED** (Plan 16-01) |
| `code/src/models/Project.ts` | `repo_profile` → `classification` rename (D-10) | **MODIFIED** (Plan 16-01) |
| `code/src/scripts/migrate-classification-rename.ts` | mongosh backfill (D-16) | **NEW** (Plan 16-01) |
| `code/src/app/api/github/import/preview/route.ts` | Probe endpoint (D-17) | **NEW** (Plan 16-02) |
| `code/src/app/api/projects/import/route.ts` | Atomic create (D-18) | **NEW** (Plan 16-02) |
| `code/src/components/MigrateRepoWizard.tsx` | TS rename `profile` → `classification` (D-11) | **MODIFIED** (Plan 16-01) |
| `code/src/app/api/projects/[id]/github/preview/route.ts` | TS rename + body param `profile` → `classification` | **MODIFIED** (Plan 16-01) |
| `code/src/app/api/projects/[id]/github/link/route.ts` | TS rename + body param + DB write | **MODIFIED** (Plan 16-01) |
| `code/src/app/api/projects/[id]/repo/structure/route.ts` | TS rename (line ~98 + others) + D-10a `legacy_yml_profile_warning` emission | **MODIFIED** (Plan 16-01) |
| `code/src/types/project.ts` | Type rename `repo_profile?` → `classification?` (string) | **MODIFIED** (Plan 16-01) |
| `code/src/components/GitHubBackedBadge.tsx` | Field rename | **MODIFIED** (Plan 16-01) |
| `code/src/components/ProjectDetailClient.tsx` | Field rename | **MODIFIED** (Plan 16-01) |
| `code/src/app/projects/[id]/page.tsx` | Field rename | **MODIFIED** (Plan 16-01) |
| `code/src/models/AuditLog.ts` | Add 2 enum values (`project_imported`, `legacy_yml_profile_warning`) per D-19 | **MODIFIED** (Plan 16-01) |
| Test files (multiple) | Field rename in fixtures + assertions | **MODIFIED** (Plan 16-01) |

---

## Q1 — Section auto-detection: how to fetch top-level directories at depth 1?

**Recommendation:** Use Octokit's `GET /repos/{owner}/{repo}/git/trees/{tree_sha}` **without** the `recursive=1` param. This returns only direct children of the tree (depth 1). The existing `getTree()` helper in `code/src/lib/github/client.ts` line 166 ALWAYS passes `recursive=1` — Plan 16-02 should add a sibling `getTreeDepth1()` or an `args.recursive: boolean` parameter that defaults to true (preserving current behavior).

**Rationale (Q-WHY):**
- The probe path doesn't need the full recursive tree — only top-level entries to feed `detectSections.ts` heuristics (D-09a). The recursive call wastes API budget and risks `truncated: true` responses on large repos.
- A depth-1 tree fetch is ALWAYS bounded: max ~1000 entries (GitHub's hard cap; doesn't paginate at depth 1) but in practice 99%+ of repos have <50 top-level entries. No truncation risk in practice.
- Existing `TreeEntry` type from `RepoCache.ts` re-uses cleanly.

**Implementation sketch (Plan 16-02):**

```typescript
// lib/github-app.ts (NEW helper, uses installation Octokit since auth gate
// has already confirmed App is installed on the repo)
export async function getRepoTreeDepth1(args: {
  owner: string;
  name: string;
  branch: string;
}): Promise<{ entries: Array<{ path: string; type: 'blob' | 'tree' }> }> {
  const octokit = await getInstallationOctokit();
  const res = await octokit.request(
    'GET /repos/{owner}/{repo}/git/trees/{tree_sha}',
    { owner: args.owner, repo: args.name, tree_sha: args.branch },
  );
  return {
    entries: (res.data.tree ?? []).map((e) => ({
      path: e.path ?? '',
      type: (e.type === 'tree' ? 'tree' : 'blob') as 'blob' | 'tree',
    })),
  };
}
```

**Authentication choice (D-03 implication):** Since the install-gate already passed in the probe route, all subsequent reads can use the installation Octokit (`getInstallationOctokit()`) rather than the user OAuth token. This is symmetric with how `/api/projects/[id]/github/preview/route.ts` uses `getRepoFileContent` (installation-token-only). User token is used only for the access-check step.

**Build-artifact exclusion list (D-09 explicit):**

```typescript
// detectSections.ts — verified against Phase 9 .gitignore conventions
const BUILD_ARTIFACT_FOLDERS = new Set([
  '.git',
  '.github',          // ← ADDED: GitHub Actions workflows; not user content
  '.vscode',          // ← ADDED: editor settings
  '.idea',            // ← ADDED: editor settings
  'node_modules',
  'dist',
  '.next',
  'coverage',
  '.cache',
  'target',           // Rust
  '__pycache__',      // Python
  '.venv',
  'venv',
  '.tox',             // ← ADDED: Python test envs
  'build',
  'out',
  '.vercel',
  '.turbo',
  '.husky',           // ← ADDED: git hooks
  'vendor',           // ← ADDED: PHP / Go modules vendor
  'tmp',
  '.serverless',      // ← ADDED: SLS
  '.parcel-cache',    // ← ADDED: Parcel
]);
```

`[CITED: github.com/github/gitignore]` — these match the standard `.gitignore` templates GitHub publishes for Node, Python, Rust, Go, JVM ecosystems. The CONTEXT D-09 list is a subset; the additions above close common ecosystem gaps without false positives.

**Confidence:** HIGH. Octokit `git/trees` API behavior is well-documented and already used in `client.ts`.

---

## Q2 — yml schema_version transition pattern: how to extend the parser for v1 → v2 rollout?

**Recommendation:** Extend `team-sync-yml.ts` IN PLACE with a discriminated transition table. Keep `parseAndValidate` as the single entry point; route handlers don't need to know which schema_version they got back — the parser returns a normalized `TeamSyncYmlConfig` with `classification: string` regardless of input schema.

**Rationale:**
- The existing parser is already a pure function returning `{ config, errors }` — extending the validation table is mechanical.
- A single normalized output type lets callers treat the post-parse value uniformly (no `if (config.schema_version === 1) ...` branches downstream).
- This is the same pattern Phase 12 Plan 12-01 used to extend the AuditLog enum without breaking existing consumers.

**Implementation sketch (Plan 16-01) — code-grade outline:**

```typescript
// team-sync-yml.ts — POST D-10a

export interface TeamSyncYmlConfig {
  schema_version: 1 | 2;
  classification: string;         // CHANGED: was profile: 'coding' | 'outreach'
  sections?: Array<{ name: string; path: string; render: RenderKind }>;
  ignore?: string[];
  render_overrides?: Record<string, Record<string, unknown>>;
}

export type ParseErrorCode =
  | 'parse_failed'
  | 'missing_schema_version'
  | 'schema_version_unsupported'
  | 'missing_profile'                    // RETAINED: still emitted for v1 schema parse failures
  | 'missing_classification'             // NEW: schema_version 2 missing classification
  | 'unknown_top_level_key'
  | 'unknown_nested_key'
  | 'invalid_render_value'
  // --- D-10a transition codes ---
  | 'legacy_profile_field'               // WARN: v1 schema + profile field → translate
  | 'mismatched_schema'                  // ERROR: v1 schema + classification field
  | 'legacy_field_with_new_schema'       // ERROR: v2 schema + profile field
  | 'conflicting_fields';                // ERROR: v2 schema + both profile AND classification

// Inside parseAndValidate, after schema_version check:
const schemaVersion = obj.schema_version;
const hasProfile = 'profile' in obj;
const hasClassification = 'classification' in obj;

if (schemaVersion === 1) {
  if (hasClassification && !hasProfile) {
    errors.push({ severity: 'error', code: 'mismatched_schema',
      message: 'classification field requires schema_version: 2' });
  } else if (hasProfile) {
    // Accept with WARN — translate profile → classification in-memory
    errors.push({ severity: 'warn', code: 'legacy_profile_field',
      message: 'profile is deprecated; rename to classification + bump schema_version to 2' });
    obj.classification = obj.profile;
  } else {
    errors.push({ severity: 'error', code: 'missing_profile',
      message: 'profile key is required for schema_version 1' });
  }
} else if (schemaVersion === 2) {
  if (hasProfile && hasClassification) {
    errors.push({ severity: 'error', code: 'conflicting_fields',
      message: 'specify only classification, not profile' });
  } else if (hasProfile) {
    errors.push({ severity: 'error', code: 'legacy_field_with_new_schema',
      message: 'profile is not valid in schema_version 2; use classification' });
  } else if (!hasClassification) {
    errors.push({ severity: 'error', code: 'missing_classification',
      message: 'classification key is required for schema_version 2' });
  }
  // Validate classification is non-empty string (free-form per D-10)
  if (hasClassification && (typeof obj.classification !== 'string' || obj.classification.trim() === '')) {
    errors.push({ severity: 'error', code: 'missing_classification',
      message: 'classification must be a non-empty string' });
  }
}

// schema_version 3+ → schema_version_unsupported (existing behavior; carries forward)
```

**Audit emission for D-10a (legacy_yml_profile_warning per D-19):**

The `/structure` route (`code/src/app/api/projects/[id]/repo/structure/route.ts`) already has an audit dedup map for `team_sync_yml_invalid`/`team_sync_yml_unknown_key` rows (lines 47–70). Extend the same pattern: when `errors` contains a `'legacy_profile_field'` WARN, emit `legacy_yml_profile_warning` (the new D-19 action) with `success: true` and `yml_error_message: '<error message>'`. Use the same hour-bucket throttle pattern from `conventions.ts` `deviationAuditEmitted` (line 387) so we don't audit-spam on every page reload.

**Confidence:** HIGH. Parser is a pure function with a clean error-table extension point.

---

## Q3 — yml generation: how to serialize the `.team-sync.yml` for D-09 yml-write on Create?

**Recommendation:** Use the already-installed `yaml` v2.x library's `YAML.stringify()` function. Build a plain JS object, pass through stringify, then prepend a fixed header comment block. Write via Phase 12's existing `commitAndPush` — no new write primitive needed.

**Rationale:**
- `yaml` v2.x is the parser we already use; using it for both directions keeps a single dependency in the dependency graph.
- `YAML.stringify()` produces deterministic output (consistent key order, sane indentation, no surprise tags). It's safe to commit verbatim.
- A fixed header comment (matches `profile-presets.ts` lines 102–124 style) guides users to the override docs.

**Implementation sketch (Plan 16-02):**

```typescript
// lib/github/generateYml.ts
import YAML from 'yaml';
import { PROFILES } from '@/lib/profile-presets';     // for the exhaustive ignore: list

const HEADER = `# .team-sync.yml — auto-generated on TeamSync import.
#
# This repo was imported as a TeamSync project. The 'sections:' block below
# was detected from your repo's top-level folders. 'ignore:' nullifies the
# default profile templates so runtime sections come exclusively from this yml.
#
# To customize, see SETUP.md "Per-repo .team-sync.yml override" section.
`;

export function generateImportYml(args: {
  classification: string;
  detected_sections: Array<{ name: string; path: string; render: string }>;
}): string {
  // Per D-09: ignore: contains EVERY PROFILES default path NOT in detected_sections.
  // Build the union of all profile default paths.
  const defaultPaths = new Set<string>();
  for (const profile of Object.values(PROFILES)) {
    for (const section of profile.sections) {
      if (section.path !== '') defaultPaths.add(section.path);
    }
  }
  const detectedPathSet = new Set(args.detected_sections.map((s) => s.path.replace(/\/$/, '')));
  const ignore = [...defaultPaths].filter((p) => !detectedPathSet.has(p)).sort();

  const obj = {
    schema_version: 2,
    classification: args.classification,
    sections: args.detected_sections.map((s) => ({
      name: s.name,
      path: s.path.endsWith('/') ? s.path : s.path + '/',
      render: s.render,
    })),
    ignore,
  };
  return HEADER + '\n' + YAML.stringify(obj, { lineWidth: 0 });
}
```

**Caveat — yml-write uses installation-token, NOT user-token:** D-18 step 3 says "writes via `commitAndPush` with `TEAM_SYNC_BOT_AUTHOR`". This is **inconsistent** with how `commitAndPush` works today: it requires a USER Octokit (signature line 141), because content commits are user-authored. To get a bot-authored yml commit, Plan 16-02 has two options:

- **Option A (RECOMMENDED):** Reuse `putRepoFileContents` from `lib/github-app.ts` line 519 — already does installation-token PUT with the `team-sync[bot]` committer. This is the EXACT function used by the migrate wizard for scaffold commits, and matches the D-18 commit message format. Trade-off: no automatic conflict-marker scan (our generated yml has no conflict markers by construction, so this is fine), no automatic cache invalidation (we're creating a Project doc, the Phase 11 cache row doesn't exist yet — also fine).
- **Option B:** Pass the user Octokit to `commitAndPush`, accept user-authored yml commit. Loses the "bot-attributed" semantics from D-18.

**Plan 16-02 should pick Option A.** It already exists, already signs commits with the App's GPG key, and matches D-18's `TEAM_SYNC_BOT_AUTHOR` intent.

**Confidence:** HIGH. `yaml` lib has stable serialization API; `putRepoFileContents` is shipped and proven.

---

## Q4 — Mongoose schema relaxation: how to drop the enum constraint on `repo_profile`?

**Recommendation:** Rename + retype in the schema, then run a one-time `mongosh` script to rename the field on existing docs. Mongoose handles in-memory schema changes the moment the model module is reloaded (which happens on every `tsx server.ts` restart). The migration script runs AFTER the code lands on `main` but BEFORE the next deploy serves traffic.

**Rationale:**
- Mongoose enum validation is enforced at validation time (on `.save()` / `findByIdAndUpdate({...}, {runValidators: true})`). It does NOT enforce on existing documents — there's no "schema constraint" stored in MongoDB itself. So existing `'coding'` / `'outreach'` values remain valid the moment the enum is removed; nothing rejects them.
- Renaming a field requires either an explicit `$rename` (data migration) OR a virtual alias. D-16 picks the explicit rename — cleaner long-term, no permanent shim code.
- `Model.updateMany` with an aggregation pipeline (`[{ $set: { classification: '$repo_profile' } }, { $unset: 'repo_profile' }]`) does this atomically per doc.

**Mongoose change (Plan 16-01) — clean diff:**

```typescript
// models/Project.ts — replaces lines 40, 127-136
// In the interface:
classification: string | null;      // was: repo_profile: 'coding' | 'outreach' | null

// In the schema:
classification: {
  type: String,
  required: false,
  default: null,
  // No `enum` constraint — free-form per D-10
},
```

**Backfill script (Plan 16-01) — runs once via `npx tsx`:**

```typescript
// code/src/scripts/migrate-classification-rename.ts
import dotenv from 'dotenv';
dotenv.config({ path: '.env' });
dotenv.config({ path: '.env.local', override: true });
import mongoose from 'mongoose';
import { connectDB } from '../lib/db';

async function migrate() {
  await connectDB();

  // Pre-flight: count v1-mode (null) + v2-mode docs before
  const totalBefore = await mongoose.connection.db
    .collection('projects')
    .countDocuments({ repo_profile: { $exists: true } });
  console.log(`[migrate] Found ${totalBefore} projects with repo_profile field`);

  // Aggregation-pipeline updateMany: atomic per-doc rename.
  const result = await mongoose.connection.db
    .collection('projects')
    .updateMany(
      { repo_profile: { $exists: true } },
      [
        { $set: { classification: '$repo_profile' } },
        { $unset: 'repo_profile' },
      ],
    );
  console.log(`[migrate] Migrated ${result.modifiedCount} project documents`);

  // Verify no stragglers
  const stragglers = await mongoose.connection.db
    .collection('projects')
    .countDocuments({ repo_profile: { $exists: true } });
  console.log(`[migrate] Remaining repo_profile fields: ${stragglers} (should be 0)`);

  await mongoose.disconnect();
  process.exit(stragglers === 0 ? 0 : 1);
}

migrate().catch((err) => { console.error(err); process.exit(1); });
```

**Critical ordering:** The migration script MUST run AFTER all consumer code is updated on production, otherwise a running app instance reading `repo_profile` from a doc that no longer has it would crash. Plan 16-01 must call this out in `<execute_steps>`:

1. Deploy code changes (rename + parser + runtime fallback) — `repo_profile` AND `classification` both read tolerantly during this window.
2. Run migration script — flips all docs to the new field name.
3. Optional: deploy a follow-up that removes the tolerant-read shim. (Or skip this — the read code already references the new field exclusively post-step-1.)

**AuditLog clarification:** `code/src/models/AuditLog.ts` does NOT contain a `repo_profile` field (verified by reading the file end-to-end). The CONTEXT D-16 hedge "only if AuditLog actually uses this field — Plan 16-01 verifies" resolves to: **AuditLog backfill is NOT NEEDED**. Plan 16-01 backfill is Project-only.

**Confidence:** HIGH. The script pattern matches `audit-v1-projects.ts` and `sweep-v1-data.ts` already shipped. Mongoose's runtime behavior on enum removal is documented.

---

## Q5 — Rename cascade impact: how many files reference `repo_profile`?

**Recommendation:** 16 source files + 2 standalone scripts = **18 files total** require TypeScript find-and-replace. The compiler-driven rename catches everything; manual sweep handles `.test.ts` fixtures + the 2 standalone script files in `code/scripts/`.

**Evidence:** `grep -r "repo_profile" code` from this research session returned the following count breakdown:

| File | `repo_profile` hits | Type of edit |
|------|----|-------|
| `code/src/models/Project.ts` | 4 | Schema definition + interface + comments |
| `code/src/types/project.ts` | 1 | Wire-level type |
| `code/src/models/Project.test.ts` | 5 | Test fixtures + assertions |
| `code/src/components/GitHubBackedBadge.tsx` | 3 | Prop type + render expression |
| `code/src/components/ProjectDetailClient.tsx` | 3 | Conditional render + prop pass |
| `code/src/app/projects/[id]/page.tsx` | 2 | Server-component prop + error log key |
| `code/src/app/api/projects/[id]/repo/structure/route.ts` | 7 | Schema check + validator + comment refs |
| `code/src/app/api/projects/[id]/github/link/route.ts` | 5 | Body validation + DB write + comments |
| `code/src/app/api/projects/[id]/github/unlink/route.ts` | 2 | DB unset write |
| `code/src/app/api/projects/[id]/github/link/route.test.ts` | 2 | Test fixtures |
| `code/src/app/api/projects/[id]/github/unlink/route.test.ts` | 1 | Test fixture |
| `code/src/app/api/projects/[id]/repo/structure/route.test.ts` | 2 | Test fixtures |
| `code/src/app/api/projects/[id]/repo/file/write/route.test.ts` | 1 | Test fixture |
| `code/src/app/api/projects/[id]/repo/merge/route.test.ts` | 1 | Test fixture |
| `code/src/app/api/projects/[id]/repo/permissions/route.test.ts` | 1 | Test fixture |
| `code/src/scripts/audit-v1-projects.ts` | 4 | CSV output column |
| `code/scripts/uat-1b-outreach-cold-cache.ts` | 1 | UAT fixture script (kept for ops reference) |
| `code/scripts/uat-8-r2-outreach-migration.ts` | 4 | UAT fixture script |

**Total occurrences:** 49 hits across 18 files. None inside `node_modules` or build output.

**Body-param rename in routes (not just field rename):** Three routes accept `profile` as a request body field (because the FRONTEND sends it that way):

- `/api/projects/[id]/github/preview/route.ts` — accepts `body.profile`, validates against `'coding' | 'outreach'`
- `/api/projects/[id]/github/link/route.ts` — accepts `body.profile`
- (Plus `/api/projects/import/route.ts` NEW — will accept `body.classification`)

Plan 16-01 must decide: (a) rename body param `profile` → `classification` on the existing two routes (breaking change for any pinned client; not actually a problem because the only client is `MigrateRepoWizard.tsx`, in-repo), OR (b) keep body param `profile` for backwards compat. **Recommendation: rename body param** — it's cleaner, the only consumer is `MigrateRepoWizard.tsx` which Plan 16-01 already touches, and there's no external API contract to honor.

**Scope estimate:** 1–2 hours of mechanical TypeScript work, validated by `tsc --noEmit` + `npm test` exit-clean.

**Confidence:** HIGH (exhaustive grep, all hits enumerated above).

---

## Q6 — Free-form classification dropdown UX: how to imitate `TagCombobox.tsx`?

**Recommendation:** Adapt `TagCombobox.tsx` line-by-line into a new `ClassificationPicker.tsx`. The pattern is a near-perfect fit: type-to-filter dropdown with a "Create '{slug}' tag" affordance for novel values. The differences are:

| Dimension | `TagCombobox.tsx` | `ClassificationPicker.tsx` (D-12) |
|-----------|-------------------|-----------------------------------|
| Selection model | Multi-select (array of tags) | Single-select (one classification) |
| Value shape | `{ slug, label }` object | Single string |
| Normalization | `normalizeSlug()` to derive slug | None — values are case-sensitive (D-12 explicit) |
| Empty-state | "Add tags..." placeholder | Pre-populated with heuristic default (D-13) |
| On-create flow | Add to selected list, keep dropdown open | Replace selected value, close dropdown |

**Implementation sketch (Plan 16-03):**

```tsx
'use client';
import { useState, useRef, useEffect } from 'react';

interface ClassificationPickerProps {
  value: string;
  baseline: string[];                    // ['coding', 'outreach']
  suggestions: string[];                  // DB-distinct list from probe response
  onChange: (next: string) => void;
  disabled?: boolean;                     // true when D-06 yml-locked
}

export default function ClassificationPicker({
  value, baseline, suggestions, onChange, disabled,
}: ClassificationPickerProps) {
  const [inputValue, setInputValue] = useState(value);
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Merge baseline + suggestions, dedupe, sort alpha — baseline pinned first.
  const allOptions = [
    ...baseline,
    ...suggestions.filter((s) => !baseline.includes(s)).sort(),
  ];

  const filteredOptions = allOptions.filter((opt) => {
    if (!inputValue) return true;
    return opt.toLowerCase().includes(inputValue.toLowerCase());
  });

  const trimmedInput = inputValue.trim();
  const hasExactMatch = allOptions.some((opt) => opt === trimmedInput);
  const showCreateOption = trimmedInput.length > 0 && !hasExactMatch;

  function handleCommit(next: string) {
    onChange(next);
    setInputValue(next);
    setIsOpen(false);
  }

  // Close on outside click (copied verbatim from TagCombobox lines 62-70)
  useEffect(() => {
    function handleOutsideClick(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  if (disabled) {
    return (
      <div className="text-xs text-[#A39C8F]">
        {value} <span className="text-[#A39C8F]/60">(from .team-sync.yml)</span>
      </div>
    );
  }

  return (
    <div ref={containerRef} className="relative">
      <input
        type="text"
        ref={inputRef}
        value={inputValue}
        onChange={(e) => { setInputValue(e.target.value); setIsOpen(true); }}
        onFocus={() => setIsOpen(true)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') { e.preventDefault(); if (trimmedInput) handleCommit(trimmedInput); }
        }}
        placeholder="Classification"
        className="..."
      />
      {isOpen && (filteredOptions.length > 0 || showCreateOption) && (
        <ul className="...">
          {filteredOptions.map((opt) => (
            <li key={opt}>
              <button type="button" onMouseDown={(e) => { e.preventDefault(); handleCommit(opt); }}>
                {opt}
                {baseline.includes(opt) && <span className="ml-1 text-xs">(baseline)</span>}
              </button>
            </li>
          ))}
          {showCreateOption && (
            <li>
              <button type="button" onMouseDown={(e) => { e.preventDefault(); handleCommit(trimmedInput); }}>
                Use new classification: '{trimmedInput}'
              </button>
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
```

**Confidence:** HIGH (TagCombobox.tsx is in shipped v1 code; pattern is well-tested).

---

## Q7 — Atomic create with yml-write: which ordering does the route use?

**Recommendation:** **yml-write FIRST, then Project doc create.** Inverse of the ordering suggested in D-18 hedge. Rationale:

| Scenario | yml-first (RECOMMENDED) | Project-first |
|----------|--------------------------|---------------|
| yml write fails | No Project doc created; user gets 500 with diagnostic; can retry. Repo unchanged. **Clean.** | Project doc exists with `yml_pending: true`; need cleanup logic OR a new schema field. **Messy.** |
| Project create fails | yml is now in the repo (orphan); next import retry re-detects yml-exists and uses it. **Cleaner than expected** — the orphan yml is INDISTINGUISHABLE from a yml the user committed manually. Subsequent attempts get the D-06 happy path. | Need to delete Project doc + leave yml orphan OR delete yml (which is messy because Phase 12's `commitAndPush` doesn't have a "rollback last commit" path). |
| Race: another import lands between probe and create | The duplicate-check re-runs in the route catches this. Same outcome either ordering. | Same. |

**Why this is acceptable:** D-09's exhaustive `ignore:` strategy means a generated yml works correctly even without a Project doc — it's just an inert file in the repo. The next probe sees `yml_status: 'exists_valid'`, the D-06 path takes over, and the user proceeds. No `yml_pending` schema field needed.

**Recommended route flow for `/api/projects/import` (Plan 16-02):**

```
1. parseRepoUrl + auth + load Account (existing patterns)
2. Re-run probe inline (D-18 step 1)
   - If install gate fails NOW → 412
   - If duplicate detected NOW → 409 with existing project info
3. IF probe says yml_missing:
   3a. Generate yml via generateImportYml({ classification, detected_sections })
   3b. putRepoFileContents({ ..., path: '.team-sync.yml', content: generatedYml,
        message: 'chore: add .team-sync.yml via team-sync import', branch: default_branch })
   3c. On failure → 500 yml_write_failed (no DB writes attempted; nothing to roll back)
4. Project.create({ classification, github_repos: [{owner,name,default_branch}],
   title, description, paths, tags, tracking_mode, created_by })
   - On failure → 500 db_create_failed; yml may be orphaned in repo (acceptable per above)
5. recordAudit('project_imported', { repo, classification, yml_was_missing, sections_count })
6. Return 201 { project_id, redirect_to: `/projects/${id}` }
```

**`_import_meta` plumbing:** The hidden form state carries `{ owner, name, default_branch, yml_exists, yml_was_malformed, detected_sections, classification }` from sub-modal → main modal → `/api/projects/import`. The route trusts it for the **shape** of the request but re-runs the probe for the **state** (D-18 step 1) — `_import_meta` is convenience, not security.

**Confidence:** HIGH on ordering recommendation; MEDIUM on whether Plan 16-02 accepts this vs. picks the schema-field approach. Decision is the planner's per CONTEXT explicit hedge.

---

## Q8 — DB-derived classification suggestions: when to run the query?

**Recommendation:** Run `Project.distinct('classification', { classification: { $nin: [null, ''] } })` **inline in the `/api/github/import/preview` probe response**. Add as the `suggested_classifications: string[]` field per D-17. No caching.

**Rationale:**
- v2 DB has ~1 GitHub-linked project today (per STATE.md v1-sweep summary). `Project.distinct()` over a tiny collection is sub-millisecond. Even at 100x scale (100 projects), it's still negligible compared to the GitHub API roundtrips happening on the same probe (`checkAppInstalledOnRepo`, `getRepoFileContent` x2, `getRepoTreeDepth1`).
- Lazy-on-dropdown-click would require a separate `/api/projects/classifications` endpoint, which is more code for zero measurable performance gain.
- The list won't grow unbounded — even with heavy import use over years, it stays in the dozens.

**Index implications:** No new index needed. `distinct()` on a non-indexed field is a collection scan, but the collection is tiny.

**Implementation (Plan 16-02):**

```typescript
// Inside /api/github/import/preview/route.ts handler, after Project.findOne duplicate check
const distinctValues = await Project.distinct('classification', {
  classification: { $nin: [null, ''] },
}) as string[];

// Response includes:
return NextResponse.json({
  // ... other fields per D-17
  suggested_classifications: distinctValues,
});
```

**Confidence:** HIGH. Single Mongoose API call; behavior is well-defined.

---

## Q9 — GitHub App install-detection flow: response shape + deep-link

**Already-shipped reference:** `code/src/app/api/projects/[id]/github/link/route.ts` lines 159–169 (Phase 10).

```typescript
const appInstalled = await checkAppInstalledOnRepo(owner, name);
if (!appInstalled) {
  return NextResponse.json(
    {
      error: 'app_not_installed',
      install_url: 'https://github.com/apps/teamsync-app/installations/new',
    },
    { status: 412 },
  );
}
```

**Plan 16-02 should EXACTLY replicate this contract**, except:

- D-17 specifies error code `app_not_installed_on_org` (vs Phase 10's `app_not_installed`) — minor inconsistency. **Recommendation:** Plan 16-02 follows D-17's `app_not_installed_on_org` naming; existing routes stay at `app_not_installed` (no need to re-rename Phase 10 contracts). Frontend handles both names if it ever calls both.
- Response includes `install_url` (verbatim same string as above).

**Error code taxonomy summary (consolidating D-17):**

| HTTP Status | error code | Trigger |
|-------------|------------|---------|
| 400 | `invalid_url` | URL regex doesn't match (D-02) |
| 400 | `invalid_json` | Request body not JSON |
| 401 | `session_expired` | `withFreshToken` refresh-also-failed |
| 401 | `no_github_token` | User account has no `github_oauth_token_enc` |
| 403 | `no_access` | App installed but user lacks read access |
| 404 | `repo_not_found` | App installed + user has access but repo missing |
| 412 | `app_not_installed_on_org` | `checkAppInstalledOnRepo` returns false |
| 200 + body.yml_status: 'exists_malformed' | n/a | yml parse failed — UI handles inline |
| 200 + body.already_linked_to_project_id | n/a | Duplicate detected — UI handles inline |

**`checkRepoAccess` rate-limit / refresh wrapper:** Use `withFreshToken(user, async (accessToken) => checkRepoAccess(accessToken, owner, name))` exactly as the migrate-wizard preview route does (lines 102–127 of `github/preview/route.ts`). Copy the catch block verbatim — same `session_expired` 401 and `token_decrypt_failed` 500 contracts.

**Confidence:** HIGH (verbatim copy from shipped Phase 10 routes).

---

## Q10 — Validation Architecture (Vitest vs manual UAT split for Plan 16-05)

Phase 16's behavioral surface is mostly UI orchestration (sub-modal state machine) + a handful of pure-function libs + 2 new API routes + 1 schema rename + 1 backfill script. Most of this is automatable; only the end-to-end "real GitHub, real browser" scenarios remain manual.

### Test Framework

| Property | Value |
|----------|-------|
| Framework | Vitest 4.1.0 [VERIFIED: code/package.json] |
| Config file | `code/vitest.config.ts` (shipped via Phase 9) |
| Quick run command | `cd code && npm test -- --run --reporter=verbose -t "<pattern>"` |
| Full suite command | `cd code && npm test -- --run` |

### Phase Requirements → Test Map

| Req ID | Behavior | Test Type | Automated Command | Wave 0 / Wave N |
|--------|----------|-----------|-------------------|-----------------|
| IMPORT-01 | URL paste → probe → import flow happy path | integration (msw + MongoMemoryServer) | `npm test -- --run -t "POST /api/projects/import happy path"` | Wave N (Plan 16-02 test surface) |
| IMPORT-02 | 412 `app_not_installed_on_org` returns install_url | integration | `npm test -- --run -t "preview returns 412 on app not installed"` | Wave N (Plan 16-02 test surface) |
| IMPORT-03 | yml-exists valid path; yml-malformed blocks; yml-missing auto-detects | integration + lib unit | `npm test -- --run -t "team-sync-yml schema_version 2"` + `npm test -- --run -t "detectSections heuristics"` | Wave N (Plan 16-01 + 16-02 test surfaces) |
| IMPORT-04 | Schema relaxation accepts free-form values; dropdown UI accepts novel | lib unit + component | `npm test -- --run -t "Project schema accepts free-form classification"` + `npm test -- --run -t "ClassificationPicker creates novel value"` | Wave N (Plan 16-01 + 16-03) |
| IMPORT-05 | Duplicate detection returns `already_linked_to_project_id` | integration | `npm test -- --run -t "preview detects duplicate linked repo"` | Wave N (Plan 16-02 test surface) |
| IMPORT-06 | Existing 'coding'/'outreach' projects continue rendering after rename; runtime fallback for unknown | lib unit + integration | `npm test -- --run -t "buildSectionsFromProfile graceful fallback"` + structure route test | Wave N (Plan 16-01 test surface) |
| IMPORT-07 | Migrate wizard UX unchanged | component snapshot | `npm test -- --run -t "MigrateRepoWizard radio cards"` | Wave N (Plan 16-01 test surface) |

### Manual-Only Scenarios (Plan 16-05 — `16-VERIFICATION.md`)

These cannot be automated against MongoMemoryServer + msw because they require **real GitHub state** (a real App install on a real org with a real repo):

| # | Scenario | Why Manual |
|---|----------|-----------|
| UAT-1 | yml-exists path: pre-create `.team-sync.yml` in a real repo + observe D-06 read-only display | Real Octokit auth + real repo state |
| UAT-2 | yml-missing path: real repo without yml → import → verify generated yml lands as a real signed commit | Real `putRepoFileContents` → real GitHub bot commit + signature verification (visible in GitHub UI) |
| UAT-3 | yml-malformed path: write a broken yml in a test repo → probe surfaces inline errors → import blocked | Real Octokit fetch of malformed content |
| UAT-4 | Duplicate-block path: import the same repo twice → second attempt shows "Open existing →" CTA | Real DB state across two browser flows |
| UAT-5 | App-not-installed-gate: target a repo on an org where teamsync-app is NOT installed → 412 + install deep-link flow → install in new tab → retry probe succeeds | Real GitHub App admin UI interaction |
| UAT-6 | Free-form classification: type novel value (e.g., `'pricing-spike'`) → import → reload project page → render works → verify subsequent import probe surfaces it in `suggested_classifications` | Real cross-session DB persistence |

**Sampling Rate:**
- **Per task commit:** `cd code && npm test -- --run --reporter=basic` (quick — full suite is fast)
- **Per wave merge:** `cd code && npm test -- --run` + `cd code && npx tsc --noEmit`
- **Phase gate:** Full suite green + `16-VERIFICATION.md` UAT-1..6 hand-walked before `/gsd:verify-work`

### Wave 0 Gaps

None. Vitest + MongoMemoryServer + msw are already set up; no new test infrastructure required.

**`_RECOMMENDATION_:`** Plan 16-05 is `autonomous: false` per CONTEXT `<specific>`. Operator walks the 6 manual scenarios above, marks each PASS / FAIL in `16-VERIFICATION.md`. Same format as `12-VERIFICATION.md` (already shipped).

---

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| URL regex matching | Custom GitHub URL parser | Extract `GITHUB_URL_RE` from `MigrateRepoWizard.tsx` line 96 → shared `lib/github/parseRepoUrl.ts` (D-02) | Pattern already battle-tested in Phase 10 wizard; copy exactly. |
| Tree fetch | Raw `fetch('https://api.github.com/repos/...')` | Octokit via `lib/github/client.ts` or `lib/github-app.ts` (lib-gate per PATTERNS §3) | Centralizes auth + error classification + throttling. |
| yml parsing | New parser | Extend shipped `team-sync-yml.ts` with schema_version 2 transition (D-10a) | Pure function; already handles errors/warnings; just add error codes. |
| yml serialization | Hand-built string concatenation | `YAML.stringify()` from the `yaml` v2.x lib already in package.json | Deterministic, escapes safely, produces valid yaml. |
| Free-form autocomplete dropdown | New React component | Adapt `TagCombobox.tsx` (147 LOC) into `ClassificationPicker.tsx` | Pattern is identical; v1 component is already production-tested. |
| Bot-signed commit for yml-write | New write primitive | `putRepoFileContents` in `lib/github-app.ts` line 519 | Already does installation-token PUT + App GPG signing + correct committer email format. |
| App-install detection | Custom installation check | `checkAppInstalledOnRepo` in `lib/github-app.ts` line 433 | Already filters by locked `GITHUB_APP_INSTALLATION_ID`; same code used by Phase 10. |
| OAuth refresh on token expiry | Inline refresh logic | `withFreshToken(user, fn)` wrapper from Phase 10 D-NEW-3 | Auto-refreshes on 401; surfaces `session_expired` cleanly. |
| Audit emission with throttling | Inline dedup logic | Existing module-level `Set` patterns: `_ymlAuditFiredAt` in structure route line 47, `deviationAuditEmitted` in conventions.ts line 387 | Hour-bucket throttling already proven; copy the structure. |
| Mongoose enum migration | Multi-step manual mongosh commands | Single-pipeline `db.projects.updateMany({}, [{ $set: ... }, { $unset: ... }])` script | Atomic per-doc; runs once; safe to re-run (idempotent on already-migrated docs). |
| Markdown auto-fill from imported repo description | Custom string parser | Existing `applyParsedFields` function in `ProjectForm.tsx` line 228 | Reuse the same plumbing as markdown-import (D-21). |

**Key insight:** Phase 16 is heavily code-reuse-oriented. Almost every new line of code maps to "extend a shipped primitive" rather than "build from scratch." The total NEW surface is ~6 small files (parseRepoUrl, detectSections, generateYml, heuristicClassification, ImportFromGitHubModal, ClassificationPicker) + 2 new routes + 1 schema rename. Everything else is mechanical TypeScript edits.

---

## Runtime State Inventory

> Phase 16 includes a schema rename (`repo_profile` → `classification`) — this is a refactor surface. Inventory all runtime state that embeds the old field name.

| Category | Items Found | Action Required |
|----------|-------------|-----------------|
| **Stored data** | MongoDB Atlas `<atlas-cluster>` `projects` collection: `repo_profile` field on every active v2-mode Project doc (currently ~1 doc per STATE.md baseline summary, more in dev/staging environments) | **Data migration** via `code/src/scripts/migrate-classification-rename.ts` (Plan 16-01) using `db.projects.updateMany` aggregation pipeline. |
| **Live service config** | None. `repo_profile` is not exposed in any service configuration outside the codebase. | None. |
| **OS-registered state** | None. No Windows Task Scheduler / launchd / systemd / pm2 / cron registrations reference `repo_profile`. | None. |
| **Secrets / env vars** | None. No env var, Secrets Manager entry, or `.env*` file references `repo_profile`. (Verified: GITHUB_OAUTH_ENC_KEY / JWT_SECRET / MONGODB_URI / GITHUB_APP_* are the only Phase 10-16 secrets; none reference profile.) | None. |
| **Build artifacts / installed packages** | None. No compiled binary or globally-installed package embeds the field name. | None — full `npm test` re-run validates TypeScript exits 0 after rename. |
| **AuditLog field** | **None.** Verified by reading `code/src/models/AuditLog.ts` end-to-end — `repo_profile` is NOT in the AuditLog schema. The CONTEXT D-16 hedge "only if AuditLog actually uses this field" resolves to: NOT NEEDED. | None — Plan 16-01 backfill is Project-only. |
| **`.team-sync.yml` content in linked repos** | At least 1 yml file in a real linked repo today contains `schema_version: 1` + `profile: outreach` (per the v2 baseline project). After D-10a, the parser **accepts these with a WARN** rather than ERROR. | **No yml rewrites.** The transition layer (D-10a) lets these v1 yml files keep flowing. Users migrate at their own pace by rewriting the yml (or never). |
| **Phase 11 RepoCache** | RepoCache stores tree_entries and blob content — NOT `repo_profile`. Verified by reading `code/src/models/RepoCache.ts` references. | None. |
| **Stale `code/scripts/uat-*.ts` fixtures** | 2 standalone UAT scripts under `code/scripts/` reference `repo_profile`. These are operator-run fixtures, not server runtime. | **Code rename only** — included in Plan 16-01's TS find-and-replace scope (low risk; not on hot path). |

**The canonical question — answered:** After every file in the repo is updated, what runtime systems still have the old string cached / stored / registered? Answer: **only the `projects` collection in MongoDB Atlas**. The backfill script handles that. Everything else is fully encompassed by the TypeScript rename + git commit.

**Critical ordering for safe deployment:**

1. Merge Plan 16-01 (rename + parser transition + runtime fallback) onto `main`. Code is now reading `classification` exclusively — but existing docs still have `repo_profile`. **Briefly inconsistent state.**
2. Run `npx tsx code/src/scripts/migrate-classification-rename.ts` against the target environment(s). This flips all docs to `classification`.
3. Verify with mongosh: `db.projects.countDocuments({ repo_profile: { $exists: true } })` should return 0.
4. **Optional follow-up:** Drop the parser's `legacy_profile_field` transition support in v2.X analytics phase, once telemetry confirms no real-world yml files still use the legacy field.

For local dev / staging where the schema rename lands before the migration script runs, the application code reading `project.classification` from a doc that still has `repo_profile` would get `undefined`. Plan 16-01 should harden this for the deployment window by:

- Step 1 deploys code that uses `classification` exclusively.
- For the briefest possible window between code deploy and migration script: route handlers that READ `repo_profile` from the DB and write to other surfaces (e.g., `/structure` route line 98) will see `undefined` → trigger D-NEW-11-A 500 error.
- **Mitigation:** Run migration script IMMEDIATELY after merge and before the App Runner container picks up the new image. On local dev, run the migration before restarting `npm run dev`.

---

## Common Pitfalls

### Pitfall 1: Race between probe and create — duplicate import
**What goes wrong:** User A starts an import for `org/repo`, gets to the review screen. User B does the same import 30 seconds later. User A clicks "Create" → Project doc lands. User B clicks "Create" → second Project doc lands referencing the same repo → digest jobs double-fire on the next run.
**Why it happens:** Probe is a read-only snapshot; create is a write. They're not transactional.
**How to avoid:** D-18 explicit step 1 — re-run the probe inline in `/api/projects/import` BEFORE the Project.create. If `Project.findOne({ 'github_repos.owner': ..., 'github_repos.name': ... })` matches, return 409 with the existing project info.
**Warning signs:** Two Project docs sharing the same `github_repos[0].owner/name` triple. Spot via `Project.aggregate([{$group: {_id: {owner: '$github_repos.0.owner', name: '$github_repos.0.name'}, count: {$sum: 1}}}, {$match: {count: {$gt: 1}}}])`.

### Pitfall 2: Generated yml's `ignore:` block isn't exhaustive — runtime sections double up
**What goes wrong:** User imports a repo with a `docs/` folder. `detectSections` correctly emits a `docs/` section override. But `generateYml` forgets to add the coding profile's `src/` and `tests/` paths to `ignore:`. Runtime: `buildSectionsFromProfile()` returns Code + Tests defaults (because `classification: 'coding'`), then `applyTeamSyncYmlOverrides()` merges-by-path with the yml's Docs override, but Code + Tests still render with EMPTY file lists (because the repo has no `src/` or `tests/`).
**Why it happens:** Easy off-by-one in the `ignore:` exhaustive-list construction. D-09 explicitly calls this out ("every PROFILES default path NOT in detected_sections").
**How to avoid:** Plan 16-02's `generateYml.ts` MUST iterate `Object.values(PROFILES)` and build the union of all default paths. Test: Vitest unit test that asserts generated yml's `ignore:` is exactly `defaultPathsUnion - detectedPaths`.
**Warning signs:** Imported project's `/repo/structure` response includes sections with empty `files: []` arrays for paths the user's repo doesn't have.

### Pitfall 3: D-10a `mismatched_schema` false positive on v2 yml with explicit profile
**What goes wrong:** A user manually authors a `.team-sync.yml` with `schema_version: 2` AND `profile: coding` (because they read old docs). Parser emits `legacy_field_with_new_schema` ERROR → block. User has no clear remediation path other than reading the error message carefully.
**Why it happens:** D-10a's 5-case decision table is dense. The error message must clearly say "use classification: instead of profile:" and link to docs.
**How to avoid:** Plan 16-01 ParseError.message strings should always say exactly what to change AND show the corrected line. Match the existing pattern in `missing_profile` error message (`team-sync-yml.ts` line 174-176).
**Warning signs:** `team_sync_yml_invalid` audit row spike after a user's first attempt to author a v2 yml manually.

### Pitfall 4: `Project.create` validators don't fire on findByIdAndUpdate
**What goes wrong:** Existing routes (Phase 10 `/github/link`) use `Project.findByIdAndUpdate(..., { runValidators: true })` to trigger the enum validator. After D-10 drops the enum, the validator is no-op for `classification` — but other unrelated validators (e.g., `tracking_mode` enum, `paths` shape) MUST still fire. Plan 16-02's `/api/projects/import` should use `Project.create({...})` (which always runs validators) NOT `findByIdAndUpdate` — but ensure the rest of the codebase doesn't lose validation coverage.
**Why it happens:** Mongoose middleware behavior is documented but subtle.
**How to avoid:** Use `Project.create` for the import route (validators always fire). Keep `runValidators: true` on every existing `findByIdAndUpdate` call (it doesn't hurt that `classification` is no longer enum-validated — it still benefits the other validators).
**Warning signs:** Invalid `tracking_mode` or `status` values landing in new project docs.

### Pitfall 5: TypeScript find-and-replace catches `Project.repo_profile` but misses `repo_profile_*` substrings
**What goes wrong:** A regex find-replace on `repo_profile` would corrupt anything containing the substring (test fixture names like `'test_repo_profile_outreach'`, audit log query keys, comment strings). Whole-identifier replacement is safer.
**Why it happens:** Newcomers may use `sed 's/repo_profile/classification/g'` instead of TypeScript-aware refactoring.
**How to avoid:** Use TypeScript's "Rename Symbol" feature (or `tsc --noEmit` after each batch of edits) instead of naive string replacement. Verify each touched file individually.
**Warning signs:** Compilation errors in test files; test names mutated unintentionally.

### Pitfall 6: yml-write succeeds but Project create fails — orphan yml in repo
**What goes wrong:** Plan 16-02 picks "yml-first ordering" per Q7 recommendation. yml lands on GitHub. Mongoose `Project.create` then fails (e.g., validation error in user-edited fields). yml is now in the repo with no Project doc.
**Why it happens:** Non-transactional sequence of writes. Q7's recommendation accepts this as preferable to the alternative.
**How to avoid:** Two layers of mitigation:
- Validate user-edited fields BEFORE step 3 (yml-write). The route uses zod (already a dep) to validate title length, paths shape, tags shape — and rejects with 422 if any field is invalid. This catches 99% of would-be DB-create failures before any GitHub write.
- Document the orphan-yml behavior in inline route comments AND in `16-VERIFICATION.md`. Subsequent retries succeed via D-06 path; user experience is uninterrupted.
**Warning signs:** `db_create_failed` audit emissions after a successful yml-write call.

---

## Code Examples

Verified patterns from already-shipped Phase 10/11/12 code (read directly during this research session):

### Pattern 1: Tree fetch with depth 1 (NEW in Plan 16-02)

```typescript
// lib/github-app.ts (NEW helper to add)
// Source: extension of existing pattern at lib/github/client.ts line 178
export async function getRepoTreeDepth1(args: {
  owner: string;
  name: string;
  branch: string;
}): Promise<{ entries: Array<{ path: string; type: 'blob' | 'tree' }> }> {
  const octokit = await getInstallationOctokit();
  const res = await octokit.request(
    'GET /repos/{owner}/{repo}/git/trees/{tree_sha}',
    { owner: args.owner, repo: args.name, tree_sha: args.branch },
  );
  return {
    entries: (res.data.tree ?? []).map((e) => ({
      path: e.path ?? '',
      type: (e.type === 'tree' ? 'tree' : 'blob') as 'blob' | 'tree',
    })),
  };
}
```

### Pattern 2: Section heuristic mapping (D-09a — pure function)

```typescript
// lib/github/detectSections.ts (NEW in Plan 16-02)
import type { RenderKind } from './profile-schemas';

const RENDER_HEURISTICS: Record<string, RenderKind> = {
  notes: 'notes_list', journal: 'notes_list', log: 'notes_list', diary: 'notes_list',
  contacts: 'contacts_grid', people: 'contacts_grid', members: 'contacts_grid',
    team: 'contacts_grid', customers: 'contacts_grid',
  interactions: 'interactions_timeline', events: 'interactions_timeline',
    meetings: 'interactions_timeline', calls: 'interactions_timeline',
    history: 'interactions_timeline', timeline: 'interactions_timeline',
  docs: 'file_tree', documentation: 'file_tree', guides: 'file_tree',
    references: 'file_tree',
};

// NOTE: CONTEXT D-09a says `list` / `grid` / `timeline` / `file_tree` as render values.
// These map to Phase 11 RenderKind values `notes_list` / `contacts_grid` /
// `interactions_timeline` / `file_tree` (which are the actual constants in
// `code/src/lib/github/profile-schemas.ts` line 25-31). The yml spec exposes the
// short names; Plan 16-02 normalizes during yml-write.

const BUILD_ARTIFACT_FOLDERS = new Set([
  '.git', '.github', '.vscode', '.idea', 'node_modules', 'dist', '.next',
  'coverage', '.cache', 'target', '__pycache__', '.venv', 'venv', '.tox',
  'build', 'out', '.vercel', '.turbo', '.husky', 'vendor', 'tmp',
  '.serverless', '.parcel-cache',
]);

export function detectSections(args: {
  tree_entries: Array<{ path: string; type: 'blob' | 'tree' }>;
}): Array<{ name: string; path: string; render: RenderKind }> {
  return args.tree_entries
    .filter((e) => e.type === 'tree')
    .filter((e) => !BUILD_ARTIFACT_FOLDERS.has(e.path))
    .filter((e) => !e.path.startsWith('.'))   // hide other hidden dirs
    .map((e) => ({
      name: titleCase(e.path),
      path: e.path,
      render: RENDER_HEURISTICS[e.path.toLowerCase()] ?? 'file_tree',
    }));
}

function titleCase(s: string): string {
  return s.replace(/[-_]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}
```

### Pattern 3: D-13 heuristic classification picker

```typescript
// lib/github/heuristicClassification.ts (NEW in Plan 16-02)
// Could be folded into detectSections.ts if Plan 16-02 prefers fewer files.
export function heuristicClassification(args: {
  tree_entries: Array<{ path: string; type: 'blob' | 'tree' }>;
}): 'coding' | 'outreach' {
  const paths = new Set(args.tree_entries.map((e) => e.path.toLowerCase()));
  const CODING_MARKERS = ['src', 'tests', 'package.json', 'pyproject.toml',
    'cargo.toml', 'go.mod', 'gemfile'];
  const OUTREACH_MARKERS = ['contacts', 'interactions', 'outreach', 'crm'];

  if (OUTREACH_MARKERS.some((m) => paths.has(m))) return 'outreach';
  if (CODING_MARKERS.some((m) => paths.has(m))) return 'coding';
  return 'coding';   // D-13 default
}
```

### Pattern 4: withFreshToken + checkRepoAccess (verbatim from `github/preview/route.ts` lines 102–127)

```typescript
// Source: code/src/app/api/projects/[id]/github/preview/route.ts (Phase 10 shipped)
let access: boolean;
let default_branch: string | null;
try {
  const result = await withFreshToken(user as AccountDocument, async (accessToken) => {
    return await checkRepoAccess(accessToken, owner, name);
  });
  access = result.access;
  default_branch = result.default_branch;
} catch (err) {
  const e = err as Error;
  if (e.message?.includes('GitHub OAuth refresh failed')) {
    return NextResponse.json({ error: 'session_expired' }, { status: 401 });
  }
  if (e.message?.includes('decrypt') || e.message?.toLowerCase().includes('cipher')) {
    return NextResponse.json(
      { error: 'token_decrypt_failed', detail: e.message },
      { status: 500 },
    );
  }
  throw err;
}
```

### Pattern 5: AuditLog throttled emission (verbatim from `structure/route.ts` lines 47–70)

```typescript
// Source: code/src/app/api/projects/[id]/repo/structure/route.ts (Phase 11 shipped)
const _legacyYmlAuditFiredAt = new Map<string, number>();
function shouldSkipDuplicateLegacyYmlAudit(key: string): boolean {
  const now = Date.now();
  if (_legacyYmlAuditFiredAt.size > 64) {
    for (const [k, t] of _legacyYmlAuditFiredAt) {
      if (now - t > 60_000) _legacyYmlAuditFiredAt.delete(k);
    }
  }
  const lastAt = _legacyYmlAuditFiredAt.get(key) ?? 0;
  if (now - lastAt < 1000) return true;
  _legacyYmlAuditFiredAt.set(key, now);
  return false;
}
// Used in D-10a's `legacy_yml_profile_warning` emission:
const key = `${owner}/${name}:legacy_yml_profile_warning`;
if (!shouldSkipDuplicateLegacyYmlAudit(key)) {
  await recordAudit({
    account_id: userId,
    action: 'legacy_yml_profile_warning',
    repo: { owner, name },
    success: true,
    yml_error_message: 'schema_version: 1 + profile field; recommend migrating to schema_version: 2 + classification field',
  });
}
```

---

## State of the Art

This is **not** a state-of-the-art research question; Phase 16 builds on team-sync's own conventions, not external library trends. The "stack" is the team-sync v2.0 stack, frozen as of 2026-05-21 ROADMAP lock.

No external deprecation risks identified.

---

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | `RENDER_KINDS` in yml exposed as short names (`list`/`grid`/`timeline`/`file_tree`) but Phase 11 `RenderKind` type uses long names (`notes_list`/`contacts_grid`/`interactions_timeline`/`file_tree`). Plan 16-02's yml-write normalizes during serialization; Phase 11 `applyTeamSyncYmlOverrides` may need to accept both. | Q3, Pattern 2 | [ASSUMED] — verify in Plan 16-02 by checking how `team-sync-yml.ts` line 196 currently validates `render` values against `VALID_RENDER_VALUES`. If it expects long names, the yml-write must serialize as long names (`notes_list` not `list`). The CONTEXT D-09a uses short names. If parser validates short names, yml-generation uses short names. **Either way, verify before locking the yml schema.** |
| A2 | Migrate wizard regex is the ONLY GitHub URL parser in the codebase today. Extraction to `parseRepoUrl.ts` doesn't create a second copy. | Q5, "Don't hand-roll" | [ASSUMED] — confirm via `grep -r "github\.com/" code/src/lib code/src/components` during Plan 16-02. If a second copy exists in (say) the markdown-import parser, dedupe both. |
| A3 | `yaml` library v2.9.0's `YAML.stringify({ lineWidth: 0 })` produces commit-friendly output without surprise tag annotations. | Q3 | [ASSUMED] — verify with a quick interactive test before committing the `generateYml.ts` implementation. yaml v2.x has had some surprising serialization defaults in past versions. |
| A4 | Mongoose v9.3.0's `Model.distinct()` without index returns in <10ms for collections under 1000 docs. | Q8 | [ASSUMED] — well-established Mongoose behavior; would only break if the collection grows to >10k docs. Not a concern at current scale. |
| A5 | Plan 16-01 deploys code rename first, then runs migration script, before the next request hits a v2-mode project page. The deployment window is short enough that no traffic catches a doc with `repo_profile` set but code looking for `classification`. | "Runtime State Inventory" — Critical ordering | [ASSUMED] — operator-disciplined deploy. If a request lands during the window, D-NEW-11-A's 500 path triggers. Mitigation could include a brief read-tolerance shim in the structure route (read both field names during deploy, then drop the shim post-migration). Plan 16-01 should pick: discipline-only, or shim. **Recommendation: discipline-only — the window is ~minutes, the affected request count at our scale is ~zero.** |
| A6 | The 2 standalone UAT fixture scripts in `code/scripts/` referencing `repo_profile` are NOT executed during normal runtime; they're operator tools. Renaming them is mechanical and low-risk. | Q5 | [VERIFIED: code/scripts paths inspected] — these are stamped with header comments declaring "operator-run scripts". Safe to include in the rename batch. |
| A7 | The `team-sync-yml.ts` parser at line 196 validates `render` against `{ 'list', 'grid', 'timeline', 'file_tree' }` (short names per file content review). If Phase 11 uses long names elsewhere, there's a translation layer somewhere — needs Plan 16-02 verification. | Q3, Pattern 2 | [VERIFIED: team-sync-yml.ts line 87-88] — `VALID_RENDER_VALUES = new Set(['list', 'grid', 'timeline', 'file_tree'])`. So the yml spec uses short names. The TypeScript `RenderKind` (`profile-schemas.ts` line 25-31) uses long names. There's a translation step somewhere between yml parse and section render — likely `applyTeamSyncYmlOverrides` casts via `override.render as RenderKind`. **Plan 16-02 yml-write should use short names** to match what the parser accepts. |

---

## Open Questions

These are NOT blockers — the planner makes a call at `/gsd:plan-phase 16` time. Listed for visibility:

1. **Should the orphan-yml-on-failed-create scenario surface a separate audit row?**
   - What we know: Q7 recommends accepting orphans (subsequent imports take D-06 path); no audit row exists for this case today.
   - What's unclear: whether to add a new AuditLog action `orphan_yml_created` for visibility into how often this happens.
   - Recommendation: **No** — add as v2.X analytics if telemetry warrants it.

2. **Should `/api/github/import/preview` cache results for the same URL within a short window?**
   - What we know: GitHub API calls are not free; rapid retries (user pasting + immediate retry) hit the same endpoint multiple times.
   - What's unclear: whether 30-second in-process caching is worth the code complexity.
   - Recommendation: **No caching in v2.0** — the rate-limit overhead is small (a probe is ~3-4 API calls), and 60-second-class caching would mask real state changes during user flow.

3. **Should we ship the `yml_pending` schema field for the alternative "Project-first" atomic-create ordering?**
   - What we know: Q7 recommends yml-first ordering, avoiding the schema add entirely.
   - What's unclear: whether Plan 16-02 picks Q7's ordering vs. the inverse.
   - Recommendation: **Pick yml-first; no schema add.** Q7's tradeoff analysis is favorable.

4. **Should the new endpoint `POST /api/projects/import` write to a separate AuditLog action namespace?**
   - What we know: D-19 specifies `project_imported` as a new action.
   - What's unclear: whether the existing `repo_link` audit row should ALSO fire for imported projects (mirroring migrate wizard semantics).
   - Recommendation: **Both** — emit `project_imported` (the import-specific marker) AND `repo_link` (the structural marker). CISO-review queries grouped by `repo_link` continue to surface every project-to-repo connection regardless of how it happened.

5. **Plan 16-02 / Plan 16-03 split — single wave or sequential waves?**
   - What we know: Plan 16-02 (lib + routes) and Plan 16-03 (UI components) have minimal file overlap.
   - What's unclear: whether they can land in the same wave (parallel BG agents) or must be sequential.
   - Recommendation: **Parallel in same wave** — file scopes don't overlap. Wave 1: Plan 16-01 alone (everyone else depends on the rename). Wave 2: Plans 16-02 + 16-03 in parallel. Wave 3: Plan 16-04 (ProjectForm integration). Wave 4: Plan 16-05 (UAT).

---

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|-------------|-----------|---------|----------|
| Node.js 20+ | `tsx server.ts` runtime + Vitest test runner | ✓ | Inherited from Phase 13 Dockerfile + dev env | — |
| MongoDB Atlas `<atlas-cluster>` | Project schema rename + backfill script (Plan 16-01) | ✓ | M0 shared cluster (HANDOFF.json reference) | — |
| GitHub App `teamsync-app` (Install <installation-id> on example-org) | App-install gate (D-03) + bot-signed yml writes (D-18) | ✓ | Inherited from Phase 10 | None — phase is gated on App; this is a hard requirement, not a tool dep |
| `@octokit/rest`, `@octokit/app`, `yaml`, `mongoose`, `zod`, `vitest`, `mongodb-memory-server` | All Phase 16 implementation needs | ✓ | All in `code/package.json` | — |

**Missing dependencies:** None.

**Note on AWS workload stack status:** Per STATE.md, AWS workload stacks are torn down 2026-05-19; awaiting re-verification. **This does NOT block Phase 16.** Phase 16 is local-dev + MongoDB + GitHub. Runtime UAT (Plan 16-05) can run against `localhost:3000` with the v2 dev environment — no App Runner / AWS required. Deploy to AWS happens out-of-band per the v2.0 cutover sequence.

---

## Validation Architecture

### Test Framework
| Property | Value |
|----------|-------|
| Framework | Vitest 4.1.0 |
| Config file | `code/vitest.config.ts` (shipped) |
| Quick run command | `cd code && npm test -- --run -t "<pattern>"` |
| Full suite command | `cd code && npm test -- --run` |

### Phase Requirements → Test Map
See Q10 above. Summary: 7 requirements → mix of integration tests (4) + lib unit tests (2) + component tests (1). Each Plan adds its own slice of test surface; all run via standard `npm test`.

### Sampling Rate
- **Per task commit:** `cd code && npm test -- --run --reporter=basic` (full suite is fast)
- **Per wave merge:** Full suite + `cd code && npx tsc --noEmit`
- **Phase gate:** All Vitest green + 16-VERIFICATION.md UAT-1..6 hand-walked before `/gsd:verify-work`

### Wave 0 Gaps
None — Vitest + MongoMemoryServer + msw infrastructure is fully provisioned from Phase 9/10/11.

---

## Security Domain

Phase 16's security posture is **inherited from Phase 10** (OAuth + AuditLog + token encryption); Phase 16 introduces no new authentication or authorization surface. Listing applicable ASVS categories for completeness:

### Applicable ASVS Categories

| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V2 Authentication | yes | Phase 10 `withAuth` middleware on all new routes; user OAuth token via Phase 10 D-NEW-3 `withFreshToken` |
| V3 Session Management | yes | JWT cookie auth from Phase 10; nothing new |
| V4 Access Control | yes | Route-level: only the signed-in user creates a Project for themselves; no cross-account writes. Repo-level: GitHub App + user OAuth gate combine to enforce real GitHub access. |
| V5 Input Validation | yes | zod-validated request bodies for both new routes; URL regex match before any external call |
| V6 Cryptography | yes | GitHub OAuth tokens stored AES-256-GCM via Phase 10 `encryptToken`; no new crypto code |
| V7 Error Handling | yes | Phase 10 D-NEW-7 — `recordAudit` never throws; route handlers don't wrap it in try/catch |
| V12 File Operations | yes | yml writes via `putRepoFileContents` (D-18) use server-controlled content from `generateYml.ts` — user input flows in as classification string but is bounded by the validator (Q2) |

### Known Threat Patterns for v2.0 stack

| Pattern | STRIDE | Standard Mitigation |
|---------|--------|---------------------|
| Imported project doc poisons another user's project view | Tampering | Project doc has `created_by` from authenticated user; cross-user contamination requires DB-level breach (out of scope) |
| Malicious `.team-sync.yml` injection | Tampering | Parser validates all top-level keys (D-10); unknown keys → ERROR. Render values restricted (Q2). yml content can't execute server code. |
| Classification string XSS (user types `<script>`) | Tampering / cross-site | Classification renders as text content in React (auto-escaped). Database stores string verbatim. No raw HTML insertion path. |
| URL parameter SSRF (user pastes `http://localhost/...`) | Tampering | URL regex (D-02) requires `github.com/` host; only GitHub-API calls happen against the parsed owner/name. Octokit doesn't hit user-controlled hosts. |
| Duplicate-import race / replay | Tampering | D-18 inline probe re-run before write (Q7 / Pitfall 1) |
| yml-write-then-fail leaves orphan yml | Information Disclosure | Acceptable per Q7 — orphan yml is functionally equivalent to a user-committed yml, no info leaks |

**No new attack surface introduced** beyond what Phase 10 + Phase 12 already handle.

---

## Sources

### Primary (HIGH confidence)

- `code/src/lib/github-app.ts` lines 390–587 — `checkRepoAccess`, `checkAppInstalledOnRepo`, `getRepoFileContent`, `putRepoFileContents`, `getInstallationOctokit` shipped surfaces
- `code/src/lib/github/team-sync-yml.ts` — full file read for D-10a transition strategy
- `code/src/models/Project.ts` — schema, indexes, pre-save hook
- `code/src/models/AuditLog.ts` — full enum + optional-field landscape; verified NO `repo_profile` field
- `code/src/lib/github/conventions.ts` — `buildSectionsFromProfile`, `applyTeamSyncYmlOverrides`, `deviationAuditEmitted` throttle pattern
- `code/src/app/api/projects/[id]/github/preview/route.ts` (full) + `link/route.ts` (full) — Phase 10 analog routes
- `code/src/app/api/projects/[id]/repo/structure/route.ts` lines 1–100 — Phase 11 audit-dedup pattern + 412 contract
- `code/src/lib/github/write.ts` lines 1–217 — `commitAndPush` shipped surface
- `code/src/lib/github/client.ts` lines 130–211 — `getTree` shipped surface (read for depth-1 extension)
- `code/src/lib/github/cache.ts` lines 130–225 — RepoCache row shape
- `code/src/components/TagCombobox.tsx` — full v1 autocomplete component pattern
- `code/src/components/ProjectForm.tsx` lines 200–580 — `applyParsedFields` + import button location
- `code/src/components/MigrateRepoWizard.tsx` lines 80–230 — URL regex + 4-step wizard pattern
- `code/src/lib/profile-presets.ts` lines 90–170 — yml shape reference + scaffold file structure
- `code/src/scripts/audit-v1-projects.ts` — migration-script pattern
- `code/package.json` — verified all dependencies + versions
- `code/src/types/project.ts` — wire-level type
- `.planning/phases/16-import-from-github/16-CONTEXT.md` — 30 locked decisions
- `.planning/ROADMAP.md` lines 162–180 — Phase 16 entry + 8 Success Criteria
- `.planning/REQUIREMENTS.md` — v2.0 requirement structure
- `.planning/STATE.md` — current project state baseline

### Secondary (MEDIUM confidence)

- GitHub REST API Trees endpoint docs (https://docs.github.com/en/rest/git/trees) — referenced via existing client.ts comment
- Mongoose 9 schema migration patterns — verified via existing `audit-v1-projects.ts` + `sweep-v1-data.ts` shipping behavior
- yaml v2.x stringify behavior — verified via existing `team-sync-yml.ts` parse usage

### Tertiary (LOW confidence)

- None. Phase 16 is built entirely on already-shipped patterns; no new-territory web searches needed.

---

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH — all deps verified installed at specific versions in `code/package.json`
- Architecture: HIGH — every new file maps to a shipped pattern in Phase 10/11/12
- Pitfalls: HIGH — 6 pitfalls anchored in real shipped-code surfaces with explicit "warning signs"
- Schema rename impact: HIGH — exhaustive grep returned 49 hits in 18 files
- Atomic create ordering: MEDIUM — Q7 recommendation is supported by tradeoff analysis but the planner could justify the inverse
- Build-artifact exclusion list (Q1): MEDIUM — extended beyond CONTEXT D-09's explicit list with [CITED] gitignore reference; planner should review additions

**Research date:** 2026-05-25
**Valid until:** 2026-06-24 (30 days; stable patterns; no upstream-API moving parts)
