# Phase 16 Manual UAT — 16-VERIFICATION.md

**Status:** PENDING — awaiting human verifier
**Plan reference:** [16-05-PLAN.md](./16-05-PLAN.md) Task 1 (`autonomous: false`)
**Phase gate:** Phase 16 is NOT complete until UAT-0 (backfill) plus UAT-1 through
UAT-6 all PASS. File any FAIL or REGRESSED outcome as a follow-up plan
referencing this runbook by line number.

This file is the human-driven UAT scaffold for Phase 16. The autonomous portion
(Plans 16-01 through 16-04) shipped in commits documented in each plan's
`*-SUMMARY.md`:

- **Plan 16-01** — schema rename + parser transition + runtime fallback + backfill script (commits `d36c2c4`, `dc84224`, `d05661b`, `41b03ed`)
- **Plan 16-02** — preview + atomic-create routes + section auto-detection libs (commits `06acc88`, `1fe59b1`, `2e68490`, `c80fe10`)
- **Plan 16-03** — ImportFromGitHubModal + ClassificationPicker (commits `d170e33`, `f2dc9f7`)
- **Plan 16-04** — ProjectForm integration (commits `c0916a1`, `0224d10`)

Plan 16-05 (this file) is a human gate: the verifier walks through UAT-0 (pre-
flight backfill check) plus six core acceptance scenarios against the merged
code on a real dev environment with real GitHub repos, then fills in the
**Verdict** + **Notes** columns. File a follow-up plan for any **FAIL**.

---

## Pre-conditions

The verifier must satisfy ALL the pre-conditions below before starting the
scenarios:

1. **Plans 16-01 through 16-04 have shipped to the dev environment.** The
   verifier's local checkout (or staging deploy) must include every commit
   referenced above.
2. **`npm run dev` is running locally at http://localhost:3000** from the
   `code/` directory. The Phase 16 import surface has no AWS dependency — the
   probe + create routes call GitHub from the user's session, and the only
   external service is GitHub itself.
3. **Verifier is signed in as `dvdfdrnyk` (or operator name)** via
   `/login` → GitHub OAuth. Confirm the session by visiting `/projects` and
   landing without a redirect.
4. **GitHub App `teamsync-app` is installed on the target org.** Verify
   at `https://github.com/organizations/{org}/settings/installations` — the
   app appears with at least Contents (RW) + Metadata (R) + Pull Requests (RW)
   permissions. UAT-5 specifically requires a SECOND org where the app is
   NOT installed; identify that second org now.
5. **Plan 16-01 backfill script has been executed against the dev DB.** See
   UAT-0 below for the exact command sequence — do that as the first step of
   this walkthrough.
6. **Three test repos prepared on a writable GitHub org you control:**
   - **REPO-A (yml-exists, valid):** contains `.team-sync.yml` with
     `schema_version: 2`, `classification: outreach`, and a `sections:` block
     listing at least two folders that exist in the repo (e.g.
     `contacts/`, `interactions/`).
   - **REPO-B (yml-missing):** no `.team-sync.yml`. Has at least three
     top-level folders that exercise the auto-detection heuristic — pick
     from: `docs/`, `src/`, `notes/`, `interactions/`, `contacts/`. Also
     include some build-artifact noise that the detector must skip:
     `node_modules/`, `.git/`, optionally `dist/` or `.next/`.
   - **REPO-C (yml-malformed):** contains `.team-sync.yml` with a deliberate
     schema mismatch. Recommended payload: `schema_version: 1\nclassification: outreach\n`
     (triggers the `mismatched_schema` ERROR code per
     `code/src/lib/github/team-sync-yml.ts` D-10a case 3).
7. **One repo on a DIFFERENT org where `teamsync-app` is NOT installed**
   — used by UAT-5 (the install-gate scenario). Easiest path: create a fresh
   personal repo under your own user account where the app has never been
   installed.
8. **Tools the verifier needs at hand:**
   - `mongosh` (or MongoDB Compass) pointed at the dev DB for the assertions
     in every scenario.
   - Browser DevTools (Network tab) — UAT-5 requires inspecting the 412
     response payload before any retry.
   - GitHub web UI — used to verify the bot-signed yml commit in UAT-2 and
     the install link in UAT-5.
   - A throwaway browser tab to the install URL
     (`https://github.com/apps/teamsync-app/installations/new`) for
     UAT-5 — the runbook navigates here from the install-gate state.

**Critical environment sanity check:**
- `code/package.json` is unchanged from main (no Phase 16 plan installed new
  dependencies — `git diff main -- code/package.json` is empty).
- `cd code && npx tsc --noEmit` exits 0 against the merged tree.
- `cd code && npx vitest run src/components/ImportFromGitHubModal.test.tsx src/components/ClassificationPicker.test.tsx src/components/ProjectForm.test.tsx` exits 0 (39 tests pass: 17 + 13 + 9).

---

## Verdict Table

Fill in **PASS**, **FAIL**, or **REGRESSED** for each row. If FAIL or REGRESSED,
summarize the failure in the Notes column and file a follow-up plan referencing
the scenario number.

| #     | Scenario                              | Covers                              | Verdict     | Notes |
|-------|---------------------------------------|-------------------------------------|-------------|-------|
| UAT-0 | Backfill verification (pre-flight)    | D-10 / D-16                         | PENDING     |       |
| UAT-1 | yml-exists path                       | D-06 / IMPORT-03                    | PENDING     |       |
| UAT-2 | yml-missing + auto-generate           | D-09 / D-09a / IMPORT-03            | PENDING     |       |
| UAT-3 | yml-malformed block                   | D-08 / D-10a / IMPORT-03            | PENDING     |       |
| UAT-4 | duplicate-block                       | D-07 / IMPORT-05                    | PENDING     |       |
| UAT-5 | App-not-installed gate                | D-03 / IMPORT-02                    | PENDING     |       |
| UAT-6 | free-form classification (end-to-end) | D-12 / D-13 / D-14 / IMPORT-04 / IMPORT-06 | PENDING     |       |

---

## Scenario details

### UAT-0 — Backfill verification (pre-flight)

**Covers:** D-10 (schema rename `repo_profile` → `classification`),
D-16 (one-time mongosh-style backfill before any live consumer reads).

**Why pre-flight:** Plan 16-01 dropped the Mongoose `enum` constraint and
renamed the field. Any project doc still carrying the legacy
`repo_profile` key will read as `classification: undefined` at runtime,
which the new `buildSectionsFromProfile` graceful fallback (D-14) handles
without crashing — but any `coding` / `outreach` semantic is lost until the
backfill runs. Run the backfill BEFORE walking the import scenarios so the
existing v2 baseline project (the `dvdfdrnyk` project referenced in
`STATE.md`) renders with its original classification preserved.

**Setup:**
- Plan 16-01 commits are present in the running environment.
- `mongosh` connected to the dev DB used by `npm run dev`.

**Action:**
1. Dry-run first:
   ```bash
   cd code && npx tsx src/scripts/migrate-classification-rename.ts
   ```
   - The script header documents the dry-run-default behavior; no `--execute`
     flag = no mutation.
2. Inspect the dry-run output. It reports:
   - `findCount`: number of Project docs with `repo_profile` set.
   - `Would update`: per-doc preview of the rename.
3. Run for real:
   ```bash
   cd code && npx tsx src/scripts/migrate-classification-rename.ts --execute
   ```
4. Re-run the dry-run (`without --execute`) and confirm `findCount: 0`.

**Expected:**
- Dry-run reports a finite `findCount` (typically 1 — the `dvdfdrnyk`
  baseline v2 project per `STATE.md`); zero mutation in dry-run mode.
- `--execute` run reports `matchedCount` and `modifiedCount` equal to
  `findCount`. The script sets `classification = $repo_profile` and `$unset`s
  `repo_profile` in a single aggregation-pipeline `updateMany` (see
  `code/src/scripts/migrate-classification-rename.ts`).
- Post-execute dry-run reports `findCount: 0` (no stragglers).
- The existing v2 baseline project still renders normally at `/projects/{id}`
  — open it and confirm the page loads (no 500), the section headers appear,
  and the read-only file tree shows files.
- mongo sanity check returns 0:
  ```javascript
  db.projects.countDocuments({ repo_profile: { $exists: true } })
  // expected: 0
  ```
- And the migrated docs carry the new field:
  ```javascript
  db.projects.findOne({ classification: { $exists: true } }, { title: 1, classification: 1 })
  // expected: { _id: ..., title: '...', classification: 'coding' (or whatever the original repo_profile value was) }
  ```

**Evidence to capture:**
- Terminal output of the three script runs (dry / execute / post-execute dry).
- Screenshot of the existing v2 project still rendering at `/projects/{id}`.
- mongo count query result showing 0.
- mongo `findOne` query result showing the populated `classification` field.

---

### UAT-1 — yml-exists path

**Covers:** D-06 (yml wins silently; classification picker readonly with
`(from .team-sync.yml)` annotation; repo untouched on Create), IMPORT-03.

**Backing code (read once before walking the scenario):**
- `code/src/components/ImportFromGitHubModal.tsx` — `'review'` state branch
  when `probe.yml_status === 'exists_valid'` mounts `<ClassificationPicker
  readOnly />`.
- `code/src/components/ClassificationPicker.tsx` — `readOnly` branch
  renders the value with `(from .team-sync.yml)` and does NOT mount an input.
- `code/src/app/api/github/import/preview/route.ts` — sets
  `yml_status: 'exists_valid'` + `yml_classification` + `yml_sections` when
  the parser returns a valid config.
- `code/src/app/api/projects/import/route.ts` — when `yml_was_missing` is
  false, skips the `putRepoFileContents` step entirely (yml-write only fires
  for D-09 path).

**Setup:**
- REPO-A on a writable org with `.team-sync.yml` (schema_version: 2,
  classification: outreach, at least two folders listed in `sections:`).
- App installed on the org owning REPO-A.

**Action:**
1. Open `/projects` and click `New Project`.
2. Confirm both import buttons are visible at the bottom of the modal:
   `↑ Import from Markdown` and `📥 Import from GitHub` (this is the D-21
   sibling button shipped in Plan 16-04 — visible only in `mode === 'create'`).
3. Click `📥 Import from GitHub`. The `ImportFromGitHubModal` mounts.
4. Paste REPO-A's full URL (e.g. `https://github.com/your-org/repo-a`). The
   `Preview` button enables.
5. Click `Preview`.

**Expected:**
- The sub-modal transitions to the `'review'` state.
- Header reads `Review import — {owner}/{name}`.
- Repo metadata block shows: default branch, repo description (or empty if
  GitHub repo has none), `README.md found ✓` (assuming REPO-A has a README;
  if not, "No README exists for this project" placeholder appears — D-09b).
- yml status block: `Custom .team-sync.yml found (classification: outreach)`.
- `<ClassificationPicker>` renders the value `outreach` with the
  `(from .team-sync.yml)` annotation; the picker is NOT an editable input —
  no caret appears on click, no dropdown opens.
- Section preview reads from `probe.yml_sections` (not the heuristic
  `detected_sections`) and lists the folders from REPO-A's yml verbatim.
- `Import as Project` button is ENABLED.

**Then click `Import as Project`:**
- Main `New Project` modal receives the auto-fill payload:
  - `title` = `repo-a` (the repo name)
  - `description` = REPO-A's GitHub description, or the README first H1,
    or empty
  - `paths` = the yml's section paths
  - `tags` = empty
  - `classification` (hidden state in `ProjectForm`) = `outreach`
- Click `Create project` in the main modal.
- The form's submit handler reads `importMeta != null` and POSTs the body to
  `/api/projects/import` (not `/api/projects`). Inspect Network tab to confirm
  the URL.
- Server returns 201 `{ project_id, redirect_to: '/projects/{id}' }`.
- Browser navigates to `/projects/{id}`.
- The project renders normally (D-14: `buildSectionsFromProfile` returns []
  for unknown classification `outreach`, but the yml's `sections:` carry the
  render layer via `applyTeamSyncYmlOverrides`).

**Then verify REPO-A is untouched:**
- Open REPO-A on GitHub.
- Latest commit SHA should be the same as before the import (D-06: no yml
  write happens when yml already exists).
- File tree shows the original `.team-sync.yml` byte-for-byte (use the
  GitHub "View file" UI and check there's no new commit on the file's
  history).

**Evidence to capture:**
- Screenshot of the review screen showing the readonly classification +
  `(from .team-sync.yml)` annotation.
- Screenshot of `/projects/{id}` after import.
- mongo query:
  ```javascript
  db.projects.findOne({ 'github_repos.0.owner': '<REPO-A-owner>', 'github_repos.0.name': '<REPO-A-name>' })
  ```
  Should show: `classification: 'outreach'`, `github_repos: [{ owner, name, default_branch }]`, `tracking_mode: 'manual'`, no `_import_meta` leak into the doc.
- AuditLog check:
  ```javascript
  db.auditlogs.find({ action: 'project_imported' }).sort({createdAt:-1}).limit(1)
  ```
  Should show ONE new row with `repo_owner`, `repo_name`, `classification`,
  and `yml_was_missing: false`. Plan 16-02 also emits a parallel `repo_link`
  row (RESEARCH Open Q 4) — check that exists too.
- Screenshot of REPO-A's GitHub commit history page showing NO new commit
  from `team-sync[bot]`.

---

### UAT-2 — yml-missing + auto-generate

**Covers:** D-09 (auto-detect sections + bot-write yml on Create with
exhaustive `ignore:`), D-09a (folder-name heuristic for render kind),
D-09b (README placeholder), IMPORT-03.

**Backing code:**
- `code/src/lib/github/detectSections.ts` — D-09 + D-09a folder → render
  mapping. SHORT render names (`list` / `grid` / `timeline` / `file_tree`)
  per Plan 16-02 SUMMARY. 23-entry `BUILD_ARTIFACT_FOLDERS` exclusion
  (extended from D-09's 14-entry baseline per RESEARCH Q1).
- `code/src/lib/github/generateYml.ts` — D-09 yml shape. Imports
  `PROFILES` from `@/lib/github/profile-schemas` (per Plan 16-02 Rule 1 bug
  fix); `ignore:` block is the exhaustive union of PROFILES default paths
  MINUS detected paths. Deterministic YAML.stringify output.
- `code/src/app/api/projects/import/route.ts` — YML-FIRST atomic ordering
  (RESEARCH Q7 override of D-18). `putRepoFileContents` writes the generated
  yml BEFORE `Project.create` runs, so a successful import is guaranteed to
  have both the repo write and the DB row.
- `code/src/lib/github-app.ts` — `putRepoFileContents` uses installation
  Octokit + `TEAM_SYNC_BOT_AUTHOR` + App GPG signing.

**Setup:**
- REPO-B on a writable org with NO `.team-sync.yml`. Folders to include:
  - `docs/` (heuristic → `file_tree`)
  - `src/` (heuristic → `file_tree`)
  - `notes/` (heuristic → `list`)
  - `interactions/` (heuristic → `timeline`)
  - Build artifacts to test exclusion: `node_modules/` and `.git/` (the
    repo's actual `.git/` is excluded by default; `node_modules/` should
    NOT appear in section preview).
- App installed on the org owning REPO-B.

**Action:**
1. Open New Project → click `📥 Import from GitHub`.
2. Paste REPO-B's URL → click `Preview`.

**Expected — review screen, sub-modal:**
- yml status block: `No .team-sync.yml — one will be created on project create`.
- `<ClassificationPicker>` is EDITABLE.
- Pre-populated default value: `coding` (per D-13 heuristic — REPO-B has
  `src/` AND likely `package.json` if it's a real code repo; outreach
  precedence is the `contacts/` / `interactions/` / `outreach/` / `crm/`
  marker. Note: `interactions/` IS an outreach marker per
  `code/src/lib/github/heuristicClassification.ts`, so if REPO-B has
  `interactions/` at top level the heuristic flips to `outreach`. Both are
  acceptable; the heuristic precedence is documented and this scenario
  validates that whichever fires, the dropdown value is sensible).
- Click the picker → dropdown shows `coding` and `outreach` at top with
  `(baseline)` annotation, plus any DB-derived classifications from
  existing projects (sorted alphabetically below the baseline).
- Section preview shows 4 entries (one per detected folder):
  - `Docs` → render `file_tree`
  - `Src` → render `file_tree`
  - `Notes` → render `list`
  - `Interactions` → render `timeline`
- `node_modules` does NOT appear (build-artifact exclusion).
- README status: whichever applies — `README.md found ✓` if present, or
  `No README exists for this project` placeholder if 404 (D-09b).
- `Import as Project` enabled.

**Then click `Import as Project` → main modal opens with the auto-fill:**
- `title` = `repo-b`
- `paths` = the 4 section paths
- `classification` = whatever the picker shows (state lives in
  `ProjectForm.tsx` as `classification` + `importMeta.classification`)

**Then click `Create project`:**
- Submit goes to `POST /api/projects/import` (verified via Network tab).
- Server runs the YML-FIRST sequence:
  1. Re-runs the probe inline (race protection — Pitfall 1).
  2. `putRepoFileContents` writes `.team-sync.yml` to REPO-B's root branch
     with bot author + App GPG signing.
  3. `Project.create` writes the DB row.
  4. Emits TWO audit rows: `project_imported` + `repo_link`.
  5. Returns 201 → browser navigates to `/projects/{id}`.

**Then verify on GitHub:**
- REPO-B now has a `.team-sync.yml` at root.
- View the commit. Author: `team-sync[bot]` (the App's bot identity, NOT
  the verifier's GitHub account).
- Commit message includes the import marker (e.g. `chore: add .team-sync.yml via team-sync import` — the exact string is set in
  `code/src/app/api/projects/import/route.ts`'s `putRepoFileContents`
  call; verify against the source).
- Commit is signed: green `Verified` badge on the commit detail page (App's
  GPG key — confirms `TEAM_SYNC_BOT_AUTHOR` flow).
- Open the yml file content. Shape:
  ```yaml
  schema_version: 2
  classification: <whatever was picked>
  sections:
    - name: Docs
      path: docs/
      render: file_tree
    - name: Src
      path: src/
      render: file_tree
    - name: Notes
      path: notes/
      render: list
    - name: Interactions
      path: interactions/
      render: timeline
  ignore:
    - <each PROFILES default path NOT in the 4 detected sections, e.g. contacts/, outreach/, etc.>
  ```
- The `ignore:` block contains the exhaustive union of PROFILES defaults
  minus detected paths. Verify by cross-referencing
  `code/src/lib/github/profile-schemas.ts` PROFILES.sections paths — every
  one of those paths that is NOT in `['docs', 'src', 'notes', 'interactions']`
  appears under `ignore:` in the generated yml.

**Then verify on TeamSync:**
- `/projects/{id}` renders the 4 sections with the correct render kind
  (Docs / Src as file_tree, Notes as list, Interactions as timeline).
- The runtime path: `applyTeamSyncYmlOverrides` reads the yml's `sections:`,
  applies the `ignore:` block to nullify PROFILES defaults — so even though
  the project's `classification` field may be set to `coding` (which would
  normally produce coding-PROFILES sections), the yml fully overrides at
  runtime. This is the "profile-is-just-a-tag" mechanism described in D-09.

**Evidence to capture:**
- Screenshot of review screen showing 4 detected sections + heuristic
  classification.
- GitHub commit URL for the bot-authored `.team-sync.yml` commit; screenshot
  of the `Verified` badge + bot author.
- Copy-paste of the generated yml file content.
- Screenshot of `/projects/{id}` showing 4 sections rendering with correct
  kinds.
- mongo:
  ```javascript
  db.projects.findOne({ 'github_repos.0.name': '<REPO-B-name>' })
  ```
  Should show: `classification: '<picked value>'`, `github_repos[0]` populated.
- AuditLog:
  ```javascript
  db.auditlogs.find({ action: 'project_imported', repo_name: '<REPO-B-name>' }).sort({createdAt:-1}).limit(1)
  ```
  Should show ONE row with `yml_was_missing: true`. And the parallel
  `repo_link` row from RESEARCH Open Q 4.

---

### UAT-3 — yml-malformed block

**Covers:** D-08 (block import with inline errors when yml fails parser
ERROR-severity), D-10a (5-case schema_version × field decision tree),
IMPORT-03.

**Backing code:**
- `code/src/lib/github/team-sync-yml.ts` — D-10a 5-case decision tree. Error
  codes: `mismatched_schema`, `legacy_field_with_new_schema`,
  `conflicting_fields`, `missing_classification`, plus the legacy
  `legacy_profile_field` WARN code that does NOT block.
- `code/src/app/api/github/import/preview/route.ts` — returns
  `yml_status: 'exists_malformed'` + `yml_errors` array (the parser's
  ERROR-severity issues) when the parser errors out.
- `code/src/components/ImportFromGitHubModal.tsx` — `'yml-malformed'` state
  renders the error list with a `Retry probe` button and the primary action
  (`Import as Project`) disabled.

**Setup:**
- REPO-C on a writable org with `.team-sync.yml` payload:
  ```yaml
  schema_version: 1
  classification: outreach
  ```
  This triggers D-10a case 3: `schema_version: 1 AND classification:` →
  ERROR `mismatched_schema` ("classification requires schema_version: 2").
- App installed on the org owning REPO-C.

**Action:**
1. Open New Project → `📥 Import from GitHub`.
2. Paste REPO-C's URL → click `Preview`.

**Expected:**
- Sub-modal transitions to `'yml-malformed'` state (NOT `'review'`).
- Header: `Cannot import — .team-sync.yml has errors:`
- Error list contains at least one entry:
  - `mismatched_schema: classification field requires schema_version: 2`
    (verify the exact wording against
    `code/src/lib/github/team-sync-yml.ts`'s error messages — the test file
    `team-sync-yml.test.ts` has the canonical string).
- `Import as Project` button is DISABLED.
- `Retry probe` button is visible (and enabled).
- Footer instruction: `Fix the yml in the repo and click [Retry probe].`
  (or substantially similar copy — verify against
  `ImportFromGitHubModal.tsx`).

**Recovery action:**
1. Open REPO-C on GitHub, edit `.team-sync.yml` to set `schema_version: 2`.
2. Commit directly to default branch.
3. Back in the sub-modal, click `Retry probe`.

**Expected after retry:**
- Sub-modal transitions to `'review'` state with the now-valid yml.
- `<ClassificationPicker>` is readonly (D-06 yml-wins).
- `Import as Project` is enabled.

**Evidence to capture:**
- Screenshot of the `'yml-malformed'` state showing the error list +
  disabled primary action.
- Screenshot of the recovery — `'review'` state after the yml is fixed and
  `Retry probe` succeeds.
- Network tab screenshot of the first preview call showing
  `yml_status: 'exists_malformed'` + `yml_errors` array in the 200 response.
- NO AuditLog rows should land for the malformed attempt — verify:
  ```javascript
  db.auditlogs.find({ action: 'project_imported', repo_name: '<REPO-C-name>' }).count()
  // expected before recovery: 0
  ```

---

### UAT-4 — duplicate-block

**Covers:** D-07 (duplicate repo detection — block import; "Open existing →"
button replaces the primary action), IMPORT-05.

**Backing code:**
- `code/src/app/api/github/import/preview/route.ts` — runs
  `Project.findOne({ 'github_repos.owner': owner, 'github_repos.name': name })`
  during probe; returns `already_linked_to_project_id` and
  `already_linked_project_title` if a match exists.
- `code/src/components/ImportFromGitHubModal.tsx` — `'already-linked'` state
  supersedes all other branches (D-07 takes precedence over D-06/D-09 per
  Plan 16-03 SUMMARY). Renders a banner + `[Open existing →]` link
  replacing the primary action.
- `code/src/app/api/projects/import/route.ts` — re-runs the probe inline
  (Pitfall 1 race protection); returns 409 if the duplicate races into
  existence between preview and create.

**Setup:**
- REPO-A from UAT-1 has already been imported. If you skipped UAT-1, run
  the import once first to seed the duplicate state.

**Action:**
1. Open New Project → `📥 Import from GitHub`.
2. Paste REPO-A's URL (the same one from UAT-1) → click `Preview`.

**Expected:**
- Sub-modal transitions DIRECTLY to `'already-linked'` state — does NOT pass
  through `'review'`.
- Banner: `Repo {owner}/{name} is already imported as project '{UAT-1 title}'.`
- The primary action button is REPLACED with `[Open existing →]` (NOT
  `Import as Project` disabled — the button itself swaps).
- Click `[Open existing →]` → navigates to `/projects/{UAT-1-id}`.
- The Project doc count for REPO-A is unchanged (one project, not two):
  ```javascript
  db.projects.countDocuments({ 'github_repos.0.owner': '<REPO-A-owner>', 'github_repos.0.name': '<REPO-A-name>' })
  // expected: 1
  ```

**Evidence to capture:**
- Screenshot of the `'already-linked'` banner showing the link to the
  existing project title.
- URL of the navigated-to existing project page.
- mongo count query result showing 1.
- Network tab screenshot of the preview call showing
  `already_linked_to_project_id` populated in the 200 response payload.

---

### UAT-5 — App-not-installed gate

**Covers:** D-03 (install-gate fires FIRST at URL submit, before any
metadata fetch — Phase 10 ordering reversed in Plan 16-02), IMPORT-02.

**Backing code:**
- `code/src/app/api/github/import/preview/route.ts` — calls
  `checkAppInstalledOnRepo(owner, name)` BEFORE any other GitHub API call.
  Returns 412 `app_not_installed_on_org` with `install_url` payload
  pointing to `https://github.com/apps/teamsync-app/installations/new`.
- `code/src/lib/github-app.ts` — `checkAppInstalledOnRepo` at line ~433.
- `code/src/components/ImportFromGitHubModal.tsx` — `'install-gate'` state
  renders the install link from the server response (T-16-18 mitigation:
  NEVER hardcoded in the modal). `target="_blank" rel="noopener noreferrer"`
  per Plan 16-03 SUMMARY.

**Setup:**
- A GitHub repo on an org where `teamsync-app` is NOT installed. The
  cleanest setup is a personal repo under your own user account where
  you've never installed the app.
- Open browser DevTools → Network tab BEFORE clicking Preview, so you can
  inspect the 412 response in real time.

**Action:**
1. Open New Project → `📥 Import from GitHub`.
2. Paste the uninstalled-org repo URL → click `Preview`.

**Expected:**
- Sub-modal transitions IMMEDIATELY to `'install-gate'` state.
- In DevTools Network tab: ONE call to `/api/github/import/preview` returning
  **412**. NO subsequent calls to `/api/projects/[id]/*` or any other
  metadata endpoint (this is the D-03 reversal — Phase 10 ordering would
  have made a metadata call first; Plan 16-02 guarantees install-gate
  fires first).
- 412 response body shape (inspect the response JSON):
  ```json
  {
    "code": "app_not_installed_on_org",
    "install_url": "https://github.com/apps/teamsync-app/installations/new"
  }
  ```
- `'install-gate'` state in the modal shows:
  - Copy: `teamsync-app isn't installed on {owner}.`
  - A link: `Install on GitHub →` with `target="_blank"` and
    `rel="noopener noreferrer"` (inspect the `<a>` element in DevTools).
  - `Retry probe` button.

**Recovery action:**
1. Click `Install on GitHub →`. A new tab opens at the install URL.
2. In the new tab, install `teamsync-app` on the target org/account
   with at least Contents (RW), Metadata (R), Pull Requests (RW)
   permissions. Grant access to the repo from step 1.
3. Return to the TeamSync tab.
4. Click `Retry probe`.

**Expected after retry:**
- Sub-modal transitions to `'review'` state (whichever branch — yml-exists,
  yml-missing, or yml-malformed — matches the repo's actual yml state).
- The full import flow can now complete.

**Evidence to capture:**
- DevTools Network tab screenshot of the 412 response, including the
  response payload showing `install_url`.
- Screenshot of the `'install-gate'` state with the install link visible.
- Right-click → Inspect on the install link, screenshot of the `<a>`
  element showing `target="_blank" rel="noopener noreferrer"`.
- Screenshot after retry showing the modal transitions to `'review'`.

---

### UAT-6 — free-form classification (end-to-end)

**Covers:** D-12 (free-form classification dropdown with create-novel-value
+ DB-distinct merging), D-13 (heuristic default picker), D-14 (runtime
graceful fallback for unknown classifications), IMPORT-04, IMPORT-06.

**Backing code:**
- `code/src/components/ClassificationPicker.tsx` — autocomplete with
  `Use new classification: '{trimmed}'` create-option when input doesn't
  match any existing baseline or DB-distinct value. Case-sensitive commits.
- `code/src/app/api/github/import/preview/route.ts` — `Project.distinct('classification', ...)`
  query returns DB-derived suggestions; baseline `['coding', 'outreach']`
  pinned at the top.
- `code/src/lib/github/conventions.ts` — `buildSectionsFromProfile`:
  ```typescript
  const profile = PROFILES[args.classification];
  if (!profile) return [];
  ```
  Graceful fallback for unknown values per D-14. The yml's `sections:`
  override carries the render layer at runtime.

**Setup:**
- At least one project exists with a non-baseline classification already
  set in the DB (or this scenario will only show the baseline values in
  the dropdown). If you've completed UAT-1 and UAT-2, you may already have
  values like `outreach` (from REPO-A's yml) or whatever picker value you
  chose for REPO-B. Acceptable to use a fresh repo for this scenario; the
  point is to verify a NOVEL value flows end-to-end.
- Pick a novel classification name you have NOT used anywhere yet — e.g.
  `pricing-spike`. This must NOT exist in `Project.distinct('classification')`
  results.

**Action — part A: create a project with the novel classification:**
1. Open New Project → `📥 Import from GitHub`.
2. Paste a yml-missing repo URL (REPO-B from UAT-2 works if you've reset its
   state, or use a fresh test repo). The point of this scenario is to
   exercise the EDITABLE picker — so the repo MUST be yml-missing
   (D-09 branch).
3. Click `Preview` → modal transitions to `'review'`.
4. Click the `<ClassificationPicker>` — dropdown opens showing baseline
   `coding` and `outreach` at top with `(baseline)` annotations, plus any
   DB-distinct values sorted alphabetically below.
5. Type `pricing-spike` in the input.
6. The dropdown shows `Use new classification: 'pricing-spike'` as the
   first (and only) option.
7. Click that option (or press Enter). The picker commits the novel value.
8. Click `Import as Project` → main modal auto-fills with
   `classification: 'pricing-spike'`.
9. Click `Create project`.

**Expected — part A:**
- Submit goes to `/api/projects/import`.
- Server creates the Project doc with `classification: 'pricing-spike'`
  (no enum rejection — Plan 16-01 dropped the Mongoose enum constraint).
- yml is written to the repo (D-09) with `classification: pricing-spike`
  in the generated content.
- Browser navigates to `/projects/{id}`.
- `/projects/{id}` renders normally. The structure route's
  `buildSectionsFromProfile({ classification: 'pricing-spike', tree_entries })`
  returns `[]` (D-14 graceful fallback — `PROFILES['pricing-spike']` is
  undefined, the `if (!profile) return []` guards), and the yml's
  `sections:` block carries the render layer. No 500. No empty page —
  the yml's sections render.

**Action — part B: verify the value appears in the dropdown for the next import:**
1. Open New Project → `📥 Import from GitHub`.
2. Paste ANY URL (could even be a non-existent repo — the suggestion list
   loads at `Preview` time from the probe response, but the dropdown
   merge populates from the suggestion list).
3. Click `Preview` → reach `'review'` state (whichever branch).
4. If the picker is editable, click it to open the dropdown.

**Expected — part B:**
- Dropdown shows:
  - `coding` (baseline)
  - `outreach` (baseline)
  - `pricing-spike` (DB-derived, sorted alphabetically with other
    DB-distinct values)
- The picker recognizes `pricing-spike` as an EXISTING value — typing it
  does NOT surface the `Use new classification: ...` option.

**Evidence to capture:**
- Screenshot of the picker showing `Use new classification: 'pricing-spike'`
  during part A typing.
- mongo:
  ```javascript
  db.projects.findOne({ title: '<the imported repo title>' }, { classification: 1, title: 1 })
  // expected: { _id: ..., title: '...', classification: 'pricing-spike' }
  ```
- Screenshot of `/projects/{id}` for the new project rendering correctly
  with the yml's sections appearing.
- GitHub view of the generated `.team-sync.yml` showing
  `classification: pricing-spike` in the yml body.
- Screenshot from part B showing `pricing-spike` in the dropdown
  alongside the baseline values.
- mongo verification of the DB-distinct query result:
  ```javascript
  db.projects.distinct('classification', { classification: { $nin: [null, ''] } })
  // expected: array including 'pricing-spike'
  ```

---

## Final summary

After UAT-0 plus UAT-1 through UAT-6 all complete, fill in this section:

- **Total scenarios:** ___ / 7 PASS (UAT-0 plus UAT-1..6)
- **Verifier:** ___ (name + GitHub handle)
- **Date completed:** ___ (YYYY-MM-DD)
- **Environment:** ___ (dev / staging / prod)
- **Backfill ran:** ___ (yes / no — must be yes before any scenario)

**status: pending**

Replace the line above with `status: passed` if all 7 scenarios pass. If
any fail, set `status: failed` and list each failing scenario below with:
- The scenario number (UAT-N).
- Which decision/requirement was violated (D-NN / IMPORT-NN).
- Step-by-step reproduction.
- Recommended fix or follow-up plan name.

If FAIL or REGRESSED outcomes need formal tracking, file a per-walkthrough
bug log at `.planning/UAT-BUG-LOG-{YYYY-MM-DD}.md` following the team's
existing convention from Phase 12 UAT.

---

## Phase 16 completion gate

Phase 16 is complete — and the import-from-GitHub track is shippable —
**only** when UAT-0 and all six core scenarios above pass and this file is
updated to `status: passed`. The `/gsd:verify-work 16` gate cannot complete
until this runbook walkthrough is recorded here.
