# Phase 16: Import Existing GitHub Repo as TeamSync Project - Context

**Gathered:** 2026-05-25
**Status:** Decisions locked via interactive context-gather (no `/gsd:discuss-phase` ran — decisions captured directly from the originating conversation). Ready for `/gsd:plan-phase 16`.
**Depends on:** Phase 10 (auth + migrate-wizard pattern + `checkAppInstalledOnRepo` lib + Project schema), Phase 11 (yml parser + `/structure` route + repo-tree read path + conventions lib)

---

<domain>

## Phase Boundary

Phase 16 adds a **second on-ramp for creating TeamSync projects**: importing an existing GitHub repo without modifying the repo's content (except writing a minimal `.team-sync.yml` if absent). Today the only paths to create a v2 project are (a) "Import from Markdown" (v1, content-only) and (b) the Phase 10 migrate wizard (linked-repo with scaffolding). Phase 16 is the third path: link an existing repo as-is.

The phase has a load-bearing schema rename: `Project.repo_profile` → `Project.classification` (free-form string, not enum). The "profile" name reflected an old "scaffold template" semantic; the new "classification" name reflects the actual semantic (a free-form tag describing what kind of project this is). Migrate wizard's UX stays enum-bound (radio cards 'coding' / 'outreach') because scaffolding genuinely needs known templates; only the import flow surfaces the free-form dropdown. Over time, aggregated classifications across imported projects can inform what real-world "coding" projects look like and refine the scaffolding templates accordingly.

**In scope:**

- New `Import from GitHub` button in `New Project` modal (sibling to `Import from Markdown`)
- Import sub-modal: URL input → App-install gate → repo-probe → review screen (metadata + yml status + README status + classification dropdown + section preview + duplicate warning) → "Import as Project" auto-fills main New Project modal
- Two new API routes: `POST /api/github/import/preview` (validates URL, gates on App install, fetches metadata + yml + README, detects sections, returns duplicate-check) and `POST /api/projects/import` (atomic create: write yml-if-missing + Project doc + audit row)
- Schema migration: `Project.repo_profile` enum → `Project.classification` free-form string; yml `profile:` field → `classification:` with `schema_version` bump 1 → 2; legacy parser transition (accept both names during overlap)
- yml auto-generation when missing: `schema_version: 2`, classification: <user's pick>, `sections:` <auto-detected>, `ignore:` <every PROFILES default not in detected sections — nullifies template>
- Section auto-detection lib: scans repo's top-level directories (depth 1, excludes build artifacts), maps to render kinds via folder-name heuristics
- DB-derived classification suggestions: distinct existing `classification` values across all projects, deduplicated, merged with hardcoded baseline `['coding', 'outreach']`
- Runtime `buildSectionsFromProfile()` graceful fallback for unknown classification values (returns empty defaults; yml's `sections:` carries the load)
- One-time backfill: rename `repo_profile` → `classification` on existing Project + AuditLog docs (no data loss; existing 'coding'/'outreach' values remain valid)
- Manual UAT runbook (`16-VERIFICATION.md`) covering 6 scenarios: yml-exists, yml-missing-auto-detect, yml-malformed-block, duplicate-block, App-not-installed-gate, free-form-classification

**Out of scope (Phase 16 specifically):**

- Bare `owner/repo` URL format — full GitHub URL only (matches migrate wizard regex). → v2.X if requested.
- README variants (`.rst`, `.org`, `.txt`) — `README.md` only. → v2.X if requested.
- Subdir scoping / monorepo-aware imports — v2.1 (matches existing subfolder-mapping deferral).
- Custom branch picker in import — `default_branch` only (matches migrate wizard's v2.0 behavior). → v2.1.
- Webhook setup on import — uses cron-based activity detection. → v2.1.
- Retroactive activity backfill from existing repo history — imported projects track from-import-forward. → v2.1+.
- Auto-fill tags from GitHub topics — yml has no tags field. → v2.1.
- Migrate wizard going free-form — UX stays enum-bound (scaffolding requires known templates). → not planned.
- Field rename rollout to v1.x/legacy archived data — only active Project + AuditLog collections. → not needed.
- Classification merge / rename UI (post-hoc consolidation of "coding" + "coding-app") — v2.X analytics.
- Free-form classification picker on the project-edit page (post-import) — v2.X.

</domain>

<decisions>

## Implementation Decisions

### Import flow UX (Area #1)

- **D-01: Entry point — second import button in New Project modal.** `ProjectForm.tsx` line ~566 currently renders a single `↑ Import from Markdown` button. Phase 16 adds a sibling `📥 Import from GitHub` button next to it. Click opens the new `ImportFromGitHubModal` sub-modal.

- **D-02: Full GitHub URL only.** Import sub-modal accepts URLs matching the same regex the migrate wizard uses: `/^https?:\/\/github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/`. Bare `owner/repo` is rejected with inline guidance ("Enter a full GitHub URL like https://github.com/owner/repo"). Regex extracted to a shared lib `code/src/lib/github/parseRepoUrl.ts` (or wherever the migrate wizard's parser already lives — Plan 16-02 verifies and dedupes).

- **D-03: App-install gate fires at URL submit, BEFORE metadata fetch.** Probe endpoint validates URL → calls `checkAppInstalledOnRepo(owner, name)`. If `installed: false`, returns 412 `app_not_installed_on_org` with `install_url` payload. Sub-modal renders: "teamsync-app isn't installed on `{owner}`. [Install on GitHub →]" deep-linking to `https://github.com/apps/teamsync-app/installations/new`. User installs in a new tab, returns, clicks "Retry probe". Only after install confirmation does metadata fetch / yml check / section detection happen — avoids modal showing partial state.

- **D-04: Single-modal review screen.** After probe succeeds, the SAME sub-modal swaps to the review state (no separate step component):
  - Repo metadata block (read-only): `{owner}/{name}`, default branch, repo description, README status ("README.md found ✓" or "No README exists for this project" placeholder if 404)
  - yml status block: one of "Custom yml found (classification: X)" (D-06), "No `.team-sync.yml` — one will be created on project create" (D-09), or error UX (D-08)
  - Classification dropdown (D-12)
  - Section preview (read-only list): if yml exists, show its `sections:`; if yml missing, show auto-detected sections (D-09)
  - Duplicate warning (D-07) — renders only if `already_linked_to_project_id` present
  - Primary action: `[Import as Project]` (disabled for D-08 malformed-yml + D-07 duplicate cases) → opens main New Project modal with auto-fills (D-05)
  - Secondary: `[Cancel]`

- **D-05: Auto-fill the main New Project modal on "Import as Project".** Fields populated:
  - `title` = repo name (e.g., `team-sync`)
  - `description` = priority chain: GitHub repo's `description` field → README's first H1 → empty
  - `paths` = the section paths (from yml if exists, from auto-detect otherwise)
  - `tags` = empty array
  - `classification` = the dropdown value chosen in the sub-modal
  - `tracking_mode` = `manual` (default; user adjusts)
  - `_import_meta` (hidden form state passed to create handler): `{ owner, name, default_branch, yml_exists: bool, yml_classification?: string, yml_was_malformed: false, detected_sections, classification }`
  - User reviews + edits any field, clicks "Create project" → main create handler sees `_import_meta` and routes to `POST /api/projects/import` (D-18) instead of the standard create endpoint

### yml + README behavior (Area #2)

- **D-06: yml exists + valid → use as-is, repo unchanged on Create.** Parser returns `config`; sub-modal renders "Custom yml found (classification: `{yml.classification}`)". Section preview reads from yml's `sections:`. **yml wins silently** — the classification dropdown shows the yml's value as read-only with "(from `.team-sync.yml`)" annotation; the user CANNOT override it from the import UI. On Create: no yml write happens. Project doc gets `classification` = yml's `classification:` value.

- **D-07: Duplicate repo detection blocks import.** Probe runs `Project.findOne({ 'github_repos.owner': owner, 'github_repos.name': name })`. If a match exists:
  - Probe response includes `{ already_linked_to_project_id, already_linked_project_title }`
  - Sub-modal renders banner: "Repo `{owner}/{name}` is already imported as project '{title}'."
  - Primary action button replaced with `[Open existing →]` linking to `/projects/{id}`
  - "Import as Project" remains disabled
  - Rationale: multiple projects on one repo would race on writes (digests, audit log) and double-count activity. Block now; revisit if real-world demand surfaces.

- **D-08: yml exists + malformed → block import with inline error.** Parser returns ERROR-severity issues (per existing D-10 in 12-CONTEXT — but covering Phase 11's yml parser behavior). Sub-modal renders:
  - Header: "Cannot import — `.team-sync.yml` has errors:"
  - List: one line per error from parser's ERROR-severity array (`{code}: {message}`)
  - Footer: "Fix the yml in the repo and click [Retry probe]."
  - "Import as Project" button disabled.
  - No automatic migration, no silent fallback to "yml missing". Preserves user intent — overwriting a broken-but-existent yml on Create would destroy whatever the user was trying to express.

- **D-09: yml missing → auto-detect sections + generate on Create.** Probe scans repo's top-level tree (default branch) via Octokit's `git/trees` API at depth 1.
  - Excludes common build/cache artifacts: `.git/`, `node_modules/`, `dist/`, `.next/`, `coverage/`, `.cache/`, `target/`, `__pycache__/`, `.venv/`, `venv/`, `build/`, `out/`, `.vercel/`, `.turbo/`
  - For each remaining directory, picks a render kind via heuristics (D-09a)
  - Returns `{ detected_sections: [{name, path, render}], yml_missing: true }`
  - On Create: writes `.team-sync.yml` to repo root via `commitAndPush` with `TEAM_SYNC_BOT_AUTHOR`. yml shape:
    ```yaml
    schema_version: 2
    classification: <user's pick>
    sections:
      - name: <Title-cased folder name (e.g. "Notes" from "notes/")>
        path: <folder>/
        render: <heuristic-picked render>
    ignore:
      - <every PROFILES default path NOT in detected_sections>
    ```
  - The `ignore:` block fully nullifies `buildSectionsFromProfile()` for this project — runtime sections come exclusively from yml's `sections:`. This is the mechanism that makes "profile-is-just-a-tag" actually work at runtime.

- **D-09a: Render-kind heuristics for auto-detection.** Folder-name match (case-insensitive, exact match against folder name without trailing slash):
  - `notes` | `journal` | `log` | `diary` → `list`
  - `contacts` | `people` | `members` | `team` | `customers` → `grid`
  - `interactions` | `events` | `meetings` | `calls` | `history` | `timeline` → `timeline`
  - `docs` | `documentation` | `guides` | `references` → `file_tree`
  - any other folder → `file_tree` (default; safest fallback for unknown shapes)
  - Section `name`: Title-Case the folder name (e.g., `notes/` → "Notes", `interactions/` → "Interactions")

- **D-09b: README handling — show status, never auto-create.** Probe checks for `README.md` at repo root via `getRepoFileContent`.
  - 200 → `readme_present: true`; sub-modal displays "README.md found ✓"
  - 404 → `readme_present: false`; sub-modal displays "No README exists for this project" placeholder
  - In either case: no automatic README creation. The placeholder is informational only — encourages good practice without TeamSync silently committing content the user didn't ask for.

### Classification semantics (Area #3) — schema rename

- **D-10: Schema rename — `repo_profile` → `classification` (free-form string).** Coordinated rename across:
  - **Project model** (`code/src/models/Project.ts`): `repo_profile: { type: String, enum: ['coding', 'outreach'], default: null }` → `classification: { type: String, default: null }`. Enum constraint dropped.
  - **yml schema** (`code/src/lib/github/team-sync-yml.ts`): bump `schema_version` from 1 → 2; field renamed from `profile` to `classification`; type relaxed from enum to free-form string.
  - **Parser** keeps a backwards-compat transition layer (D-10a).
  - **All consumer code references**: TypeScript compiler-driven find-and-replace across `code/src/lib/github/conventions.ts`, `code/src/app/api/projects/[id]/repo/structure/route.ts`, `code/src/app/api/projects/[id]/github/link/route.ts`, `code/src/app/api/projects/[id]/github/preview/route.ts`, `code/src/components/MigrateRepoWizard.tsx`, and all tests.
  - **AuditLog columns** (`code/src/models/AuditLog.ts`): if `repo_profile` field present, rename to `classification`.
  - **One-time mongosh migration script** runs as part of Plan 16-01 deployment: `db.projects.updateMany({ repo_profile: { $exists: true } }, [{ $set: { classification: '$repo_profile' } }, { $unset: 'repo_profile' }])` + parallel script for AuditLog.

- **D-10a: yml parser transition layer — accept BOTH `profile:` (legacy) and `classification:` (new).** During v2.0 → v2.x rollout, existing real-world `.team-sync.yml` files in linked repos still use `profile:`. The parser's behavior:
  - yml has `schema_version: 1` AND `profile:` → translate to `classification` in-memory; **WARN** with `code: legacy_profile_field` ("profile is deprecated; rename to classification"); flow through to runtime
  - yml has `schema_version: 2` AND `classification:` → use directly
  - yml has `schema_version: 1` AND `classification:` → **ERROR** `mismatched_schema` ("classification requires schema_version 2")
  - yml has `schema_version: 2` AND `profile:` → **ERROR** `legacy_field_with_new_schema` ("profile is not valid in schema_version 2; use classification")
  - yml has `schema_version: 2` AND both `profile:` AND `classification:` → **ERROR** `conflicting_fields` ("specify only classification, not profile")
  - All other parser rules (missing schema_version, unknown top-level keys, etc.) carry forward unchanged
  - Transition deprecation window: not explicitly time-boxed in v2.0; emit `legacy_yml_profile_warning` AuditLog action on every `/structure` request that consumes a v1-schema yml → analytics decides when to drop support

- **D-11: Migrate wizard UX unchanged.** Phase 10's `MigrateRepoWizard.tsx` keeps its enum-bound radio cards ('coding' | 'outreach'). The underlying field is now `classification` (renamed schema), but the picker UI remains restricted to known scaffold templates. Rationale: migrate wizard's job is scaffolding, which requires a known PROFILES template. The schema relaxation only opens free-form classifications via the import flow. Migrate users get 'coding' or 'outreach'; import users get anything. The field name in the wizard's TypeScript code changes (`profile` → `classification`) but the UI behavior is identical.

- **D-12: Classification dropdown UX — v1-tag-system pattern.** Import sub-modal renders a free-form classification picker:
  - Pre-populated with the heuristic-picked default value (D-13) — visible on first render
  - Click → dropdown shows: hardcoded baseline `['coding', 'outreach']` + dynamic query results from `Project.distinct('classification', { classification: { $nin: [null, ''] } })`, deduplicated and sorted alphabetically (baseline pinned to the top)
  - User can click an existing value OR type a brand-new value (the input is editable; pressing Enter or clicking away with a non-empty unique value commits it)
  - Values are case-sensitive (`coding` ≠ `Coding`) — matches v1 tag-slug behavior; users see them rendered as typed
  - On Create: chosen value flows to yml's `classification:` field (D-09 yml generation) AND to Project doc's `classification` field
  - Component name: `ClassificationPicker.tsx`; pattern reference: existing v1 `TagInput.tsx` (Plan 16-03 verifies its name + adapts)

- **D-13: Heuristic classification picker — repo content inspection.** Probe inspects repo's top-level entries:
  - `src/` OR `tests/` OR `package.json` OR `pyproject.toml` OR `Cargo.toml` OR `go.mod` OR `Gemfile` present → default `coding`
  - `contacts/` OR `interactions/` OR `outreach/` OR `crm/` present → default `outreach`
  - Otherwise → default `coding`
  - Used only as the dropdown's pre-populated value; user can override freely.

### Runtime / consumer impact (Area #4)

- **D-14: `buildSectionsFromProfile()` graceful fallback for unknown classifications.** Currently throws on `PROFILES[unknown]` → `undefined.sections.map()`. Plan 16-01 changes the function:
  - Signature: `buildSectionsFromProfile({ classification, tree_entries })` (parameter renamed from `profile` to `classification`; type relaxed from `ProfileId` to `string`)
  - Body: `const profile = PROFILES[classification]; if (!profile) return [];` — returns empty defaults for unknown values. The yml's `sections:` overrides carry the load for imported projects.
  - All existing callers updated; no behavior change for projects with `classification: 'coding'` or `'outreach'`.

- **D-15: `applyTeamSyncYmlOverrides()` is already correct — no code change.** Existing logic supports `ignore:` to neutralize defaults + `sections:` to define explicit ones. Plan 16-02's yml-generation just needs to populate `ignore:` exhaustively (D-09).

- **D-16: One-time backfill migration.** Runs as part of Plan 16-01 (NOT a runtime fallback — clean rename + leave only the new field). Two mongosh scripts:
  - `db.projects.updateMany({ repo_profile: { $exists: true } }, [{ $set: { classification: '$repo_profile' } }, { $unset: 'repo_profile' }])`
  - `db.auditlogs.updateMany({ repo_profile: { $exists: true } }, [{ $set: { classification: '$repo_profile' } }, { $unset: 'repo_profile' }])` (only if AuditLog actually uses this field — Plan 16-01 verifies)
  - Run AFTER all consumer code is updated (so no live reader expects the old field). Committed as `code/scripts/migrate-classification-rename.ts` alongside the existing `code/scripts/audit-v1-projects.ts` pattern.

### Endpoint design (Area #5)

- **D-17: New endpoint — `POST /api/github/import/preview`.** URL-keyed probe; doesn't mutate. Request body: `{ url: string }`. Authenticated via existing user-JWT cookie + GitHub OAuth token from `Account.github_oauth_token_enc`.
  - **200 success**: `{ owner, name, default_branch, app_installed: true, access: true, repo_description, readme_present, yml_status: 'exists_valid' | 'exists_malformed' | 'missing', yml_classification?, yml_sections?, yml_errors?, detected_sections?, heuristic_classification, suggested_classifications: string[], already_linked_to_project_id?, already_linked_project_title? }`
  - **400 `invalid_url`**: URL regex doesn't match
  - **412 `app_not_installed_on_org`**: response body has `install_url`
  - **403 `no_access`**: App installed but user lacks read access (private repo not granted to user's installation scope)
  - **404 `repo_not_found`**: App installed and user has access but repo doesn't exist
  - **422 `yml_malformed`**: included in the 200 path as `yml_status: 'exists_malformed'` + `yml_errors` — no separate status code (UI handles inline; not a transport error)
  - **409 `already_linked`**: included in the 200 path as `already_linked_to_project_id` — same reason
  - Request rate-limit: standard route protection (no special rate limit needed; reads are cheap)

- **D-18: New endpoint — `POST /api/projects/import`.** Atomic create.
  - Request body: `{ url, classification, title, description, paths, tags, tracking_mode, _import_meta }` where `_import_meta` carries the probe-time state (`{ owner, name, default_branch, yml_exists, yml_was_malformed, detected_sections }`)
  - Behavior:
    1. Re-runs the probe in-route (state could have changed between preview and create — e.g., another user imported the same repo)
    2. If probe returns `already_linked_to_project_id` now (wasn't there before) → 409 with project ID + title in body; client navigates to existing project
    3. If yml was missing during probe AND is still missing → generates yml (per D-09) and writes via `commitAndPush` with `TEAM_SYNC_BOT_AUTHOR`, commit message `chore: add .team-sync.yml via team-sync import`, signed via GHApp GPG
    4. Creates Project doc with `classification`, `github_repos: [{owner, name, default_branch}]`, plus the user-edited fields from request body
    5. Records AuditLog `project_imported` action with `{ repo, classification, yml_was_missing, sections_count }`
    6. Returns 201 `{ project_id, redirect_to: '/projects/{id}' }`
  - **Atomicity**: if yml write succeeds but Project create fails → yml is now in the repo but no Project doc exists. The route should attempt Project creation FIRST (with `yml_pending: true`-style state), then write yml, then update Project to `yml_pending: false`. If yml write fails after Project create, the route deletes the Project doc and returns 500 with diagnostic. (Plan 16-02 finalizes this ordering — could also be inverted with a 2-step UI confirmation.)
  - **Error responses**:
    - 412 `app_not_installed_on_org` — probe re-run fails the install gate
    - 422 `validation` — Joi/Zod-style payload errors
    - 409 `already_linked` — race condition; returns existing project info
    - 500 `yml_write_failed` — yml couldn't be committed (network / 403 / merge conflict); no Project doc created or Project doc cleaned up
    - 500 `db_create_failed` — Project create failed even though probe was clean (logs full error; user can retry)

- **D-19: AuditLog enum extension.** Plan 16-01 adds:
  - `project_imported` (new) — emitted by `/api/projects/import` on successful create
  - `legacy_yml_profile_warning` (new) — emitted by `/structure` route when consuming a yml with `schema_version: 1` + `profile:` field (D-10a transition warning)
  - Both go in the existing AuditLog action enum array (currently 22 values per Phase 12 Plan 12-01; this is the second extension).

### UI surfaces (Area #6)

- **D-20: Import sub-modal — new file `code/src/components/ImportFromGitHubModal.tsx`.** Mounted by `ProjectForm.tsx` when the "Import from GitHub" button is clicked. State machine inside the modal:
  - **State 1 (URL entry):** URL input, "Preview" button, "Cancel" button
  - **State 2 (App-install gate):** install copy + "[Install on GitHub →]" deep-link + "Retry probe" button — entered on 412 `app_not_installed_on_org`
  - **State 3 (review — yml exists, valid):** read-only classification display, section preview, "Import as Project" button
  - **State 4 (review — yml missing):** editable classification dropdown, section preview (auto-detected), "Import as Project" button
  - **State 5 (yml malformed):** error list, "Retry probe" button; primary action disabled
  - **State 6 (already linked):** duplicate warning, "[Open existing →]" button replacing primary action
  - All states share the same modal shell; React state machine handles transitions. No multi-step wizard component reuse — keeps the import flow self-contained.

- **D-21: ProjectForm.tsx integration — add sibling button + import-meta routing.**
  - Add `📥 Import from GitHub` button next to `↑ Import from Markdown` at ProjectForm line ~566
  - On click: mount `<ImportFromGitHubModal />` with `onImport={(parsed, importMeta) => applyParsedFields(parsed); setImportMeta(importMeta);}`
  - `applyParsedFields` is the existing function (line ~228) used by markdown import — works as-is for the auto-fill payload
  - `setImportMeta` is new state: when present, the form's submit handler routes to `POST /api/projects/import` instead of the standard create endpoint
  - On modal close without import: no state change

### Phase boundaries / deferrals (Area #7)

- **D-22: No webhook setup.** Imported projects use the same cron-based activity detection as migrate-wizard-created projects. Webhook setup → v2.1 (matches roadmap deferral).
- **D-23: No retroactive activity backfill.** Imported projects start tracking activity from import time. Past commits / PRs / issues are NOT replayed into the activity log. Matches migrate wizard's behavior.
- **D-24: No subdir scoping.** Imported projects track the repo root. Monorepo-aware imports → v2.1 (matches subfolder-mapping deferral).
- **D-25: `default_branch` only.** Custom branch picker in import → v2.1 (matches migrate wizard's v2.0 behavior).
- **D-26: README variants out of scope.** Only `README.md`. Other variants are signal noise relative to the import goal — `.md` is the dominant convention.
- **D-27: No bare `owner/repo` URL.** Full GitHub URL required — matches migrate wizard regex; minimizes ambiguity (e.g., is `gh/team-sync` GitHub or GitHub Enterprise?).
- **D-28: No GitHub-topics auto-fill for tags.** yml has no `tags:` field; tags stay user-managed in the New Project modal. → v2.1 if requested.
- **D-29: No free-form classification on migrate wizard.** Migrate wizard's UX stays enum-bound (D-11). Free-form lives only in the import flow.
- **D-30: One-shot v2 schema bump.** yml `schema_version` goes 1 → 2 in this phase. Future schema changes get future bumps; the parser's transition layer (D-10a) is the model for those rollouts.

</decisions>

<canonical>

## Canonical References

- Phase 10 Plan 10-04 `code/src/components/MigrateRepoWizard.tsx` — URL parsing regex (`parseRepoUrl` line 96) + step structure pattern + radio-card profile picker (the UX that stays enum-bound per D-11)
- Phase 10 `code/src/app/api/projects/[id]/github/preview/route.ts` — closest analog for `/api/github/import/preview`. Already does install-gate + access-check + file-preview. Phase 16 ships a URL-keyed variant.
- Phase 10 `code/src/app/api/projects/[id]/github/link/route.ts` — closest analog for `/api/projects/import`. Already creates Project doc + sets `github_repos[]`. Phase 16 adds the yml-write-if-missing branch.
- Phase 10 `code/src/lib/github-app.ts` — helpers: `checkAppInstalledOnRepo` (line 433+), `checkRepoAccess` (line 398), `getRepoFileContent` (line 561+). Plan 16-02 adds `getRepoMetadata()` if it doesn't exist (calls Octokit's `GET /repos/{owner}/{repo}`).
- Phase 11 `code/src/lib/github/team-sync-yml.ts` — yml parser. Plan 16-01 extends to handle `schema_version: 2` + `classification:` field + D-10a transition logic.
- Phase 11 `code/src/lib/github/conventions.ts` — `buildSectionsFromProfile` (line 175) + `applyTeamSyncYmlOverrides` (line 214). Plan 16-01 adds graceful fallback to `buildSectionsFromProfile` for unknown classifications.
- Phase 12 Plan 12-01 `code/src/lib/github/write.ts` — `commitAndPush` + `TEAM_SYNC_BOT_AUTHOR`. Plan 16-02 reuses for the yml-write-on-create flow.
- v1 `code/src/components/ProjectModal.tsx` + `ProjectForm.tsx` — main New Project modal. Phase 8 (markdown import) sets the pattern Phase 16 follows for the second import button.
- v1 `code/src/lib/parseMarkdown.ts` — markdown import parser. Reference for the analog flow shape.
- v1 tag-system: search for `TagInput.tsx` or `TagAutocomplete` — the autocomplete-with-typeahead pattern Plan 16-03 reuses for `ClassificationPicker`.

</canonical>

<existing>

## Existing Code Insights

- `Project.repo_profile` is currently `enum: ['coding', 'outreach'], default: null` at the Mongoose schema level (`code/src/models/Project.ts` line ~131-136). The rename in D-10 requires schema rebuild via the migration script (D-16); Mongoose enum validation will reject `'imported-custom'`-style values until the rename lands.
- `code/src/models/Project.ts` line 159 has an index on `{ 'github_repos.owner', 'github_repos.name' }` — used by D-07's duplicate check (no new index needed; existing index supports the query).
- `code/src/models/Project.ts` line 166-170 has a pre-save hook enforcing `github_repos.length === 0 || === 1` (v1 vs v2 mode). Phase 16 imports always set length 1; hook unchanged.
- `team-sync-yml.ts` returns `{ config: null, errors }` on ERROR-severity issues (existing pattern). Plan 16-01 extends:
  - Adds `'legacy_profile_field'` (WARN) and `'mismatched_schema'`, `'legacy_field_with_new_schema'`, `'conflicting_fields'` (ERROR) to the `ParseError.code` union
  - Adds `schema_version: 2` to the `TeamSyncYmlConfig.schema_version` union
  - Adds `classification: string` to the config (replaces `profile: 'coding' | 'outreach'`)
  - Transition logic per D-10a
- `MigrateRepoWizard.tsx` line 96 — URL regex. Plan 16-02 extracts to a shared lib if not already exported (current source: inline `const REPO_URL_REGEX = ...` per investigation).
- `ProjectForm.tsx` line ~566-578 — existing markdown-import button location. Insertion point for D-21.
- `ProjectForm.tsx` line ~228 — `applyParsedFields` function. Reusable for D-05 auto-fill.
- `checkAppInstalledOnRepo()` in `github-app.ts` line 433+ — exact function used by D-03's gate.
- `commitAndPush()` in `code/src/lib/github/write.ts` — used by D-18 to write the generated yml. Already supports `TEAM_SYNC_BOT_AUTHOR` (Plan 12-01).
- `buildSectionsFromProfile` in `conventions.ts` line 175 — currently does `const profile = PROFILES[args.profile]; return profile.sections.map(...)`. D-14's fallback is: insert `if (!profile) return [];` before the map. Two-line change.
- `applyTeamSyncYmlOverrides` in `conventions.ts` line 214 — supports `ignore:` already; D-15 confirms no code change needed.
- AuditLog enum (`code/src/models/AuditLog.ts`): current count 22 values per Phase 12 Plan 12-01. D-19 adds 2 more → 24 values.
- Cross-org imports: org-membership is gate is sign-in-only (`/api/auth/github/callback/route.ts` line 104, `verifyOrgMembership`). Once signed in, users can import repos from any org. No runtime per-repo org gate.

</existing>

<specific>

## Specific Ideas (likely plan boundaries — `/gsd:plan-phase 16` refines)

Phase 16 likely breaks into ~5 plans:

- **Plan 16-01 — Schema rename + parser transition + runtime fallback + backfill.** The most load-bearing plan; everything else depends on it.
  - Project model: `repo_profile` → `classification` (free-form string)
  - yml parser: schema_version 2 support + `classification:` field + D-10a transition (legacy `profile:` accepted with WARN)
  - `buildSectionsFromProfile` graceful fallback
  - mongosh migration scripts (Project + AuditLog backfill)
  - Update all consumer code references via TS find-and-replace
  - Migrate wizard's TypeScript code adapted (UX unchanged per D-11)
  - All existing tests updated
- **Plan 16-02 — New API routes + section auto-detection lib.**
  - `POST /api/github/import/preview` (probe; D-17)
  - `POST /api/projects/import` (atomic create with yml write; D-18)
  - `code/src/lib/github/detectSections.ts` (D-09 + D-09a heuristics + build-artifact exclusion)
  - `code/src/lib/github/generateYml.ts` (D-09 yml shape construction)
  - `code/src/lib/github/getRepoMetadata.ts` (Octokit `GET /repos/{owner}/{repo}` wrapper if missing)
  - Vitest unit tests for each lib + integration tests for the routes
- **Plan 16-03 — Import sub-modal + classification picker UI.**
  - `code/src/components/ImportFromGitHubModal.tsx` (D-20 state machine)
  - `code/src/components/ClassificationPicker.tsx` (D-12 v1-tag-style autocomplete)
  - DB-derived suggestion query for the classification dropdown (`Project.distinct('classification', ...)`)
  - Vitest component tests
- **Plan 16-04 — New Project modal integration.**
  - `ProjectForm.tsx`: second import button (D-21)
  - Auto-fill plumbing (`applyParsedFields` + new `setImportMeta` state)
  - Form submit routing: `_import_meta` present → POST `/api/projects/import`; absent → existing create endpoint
  - Vitest tests for the routing branch + integration test for the auto-fill flow
- **Plan 16-05 — Manual UAT runbook (`16-VERIFICATION.md`).**
  - 6 scenarios matching the decisions: yml-exists, yml-missing-auto-detect, yml-malformed-block, duplicate-block, App-not-installed-gate, free-form-classification
  - Mirror the format of `12-VERIFICATION.md` (HOW + EXPECTED + EVIDENCE-TO-CAPTURE per scenario)
  - autonomous: false — operator runs after merge

</specific>

<deferred>

## Deferred Ideas

- **Webhook setup on import** — v2.1. Matches existing webhook deferral.
- **Retroactive activity backfill from existing repo history** — v2.1+.
- **Subdir scoping / monorepo-aware imports** — v2.1. Matches subfolder-mapping deferral.
- **Custom branch picker in import** — v2.1. Matches migrate wizard's v2.0 behavior.
- **README variants** (`.rst`, `.org`, `.txt`) — v2.X if requested.
- **Auto-fill tags from GitHub topics** — v2.1. yml has no tags field.
- **Migrate wizard going free-form** — not planned (intentional: scaffolding requires known templates).
- **Classification merge / rename UI** (consolidate "coding" + "coding-app" into one tag after free-form usage drift) — v2.X analytics work.
- **Bare `owner/repo` URL format** — v2.X if users request.
- **Free-form classification picker on the project-edit page (post-import)** — v2.X.
- **Drop legacy `profile:` yml field support** — v2.X analytics-driven; transition layer (D-10a) carries until usage data justifies removal.
- **yml schema_version 3 forward-planning** — out of scope; v2.X+ when a real driver surfaces.

</deferred>
