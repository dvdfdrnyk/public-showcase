# Phase 11 Manual UAT — {DATE}

**Status:** PENDING — awaiting human verifier
**Plan reference:** [11-05-PLAN.md](./11-05-PLAN.md) Task T5 (`autonomous: false`)
**Phase gate:** Phase 11 is NOT complete until all 9 scenarios PASS.

This file is the human-driven UAT scaffold for Phase 11. The autonomous portion
of Plan 11-05 (T1-T4) has shipped — see [11-05-SUMMARY.md](./11-05-SUMMARY.md).
T5 is a human gate: the developer/verifier runs through the 9 acceptance
scenarios below on real linked GitHub repos and fills in the PASS / FAIL +
Notes columns. File an issue + follow-up plan for any FAIL.

---

## Pre-conditions

The verifier must satisfy ALL six pre-conditions before starting the scenarios:

1. **Phase 10 has shipped** — OAuth callback works; `Project` schema includes
   `repo_profile: 'coding' | 'outreach'` per D-NEW-9; wizard Step 4 persists it;
   `code/src/lib/encryption.ts` is available.
2. **Plans 11-01 through 11-04 have shipped** — all schemas + libs + routes +
   components are landed on the branch:
   - 11-01: `RepoCache` model + `AuditLog` action enum additions.
   - 11-02: `cache.ts` / `conventions.ts` / `team-sync-yml.ts` / `profile-schemas.ts`.
   - 11-03: `/api/projects/[id]/repo/{structure,refresh,file}` route handlers.
   - 11-04: Banners (`RateLimitBanner`, `InvalidYmlBanner`, `ConventionDeviationBanner`),
     section components (`ContactsGrid`, `InteractionsTimeline`, `NotesList`,
     `CodeFileTree`), `useRepoRefresh` hook, structure placeholder page.
3. **Plan 11-05 Tasks T1-T4 have shipped** — `ProjectRepoView` + `UpdatedToast`
   wired into `app/projects/[id]/page.tsx`; D-18 install-the-App panel
   renders the exact verbatim copy.
4. **Verifier is signed in via GitHub OAuth** (Phase 10 D-01) on the dev or
   staging environment used for UAT.
5. **Verifier has TWO linked GitHub test repos:**
   - **Repo A (coding profile):** populated `coding` scaffold —
     `README.md`, `docs/architecture.md`, `docs/development.md`,
     `src/<one or more files>`, `tests/<one or more files>`.
   - **Repo B (outreach profile):** populated `outreach` scaffold —
     `README.md`, `contacts/<≥2 valid contact .md files>`,
     `interactions/<≥2 valid interaction .md files>`, `notes/<1+ note files>`.
6. **Verifier can push commits to both test repos** — required to exercise
   Scenarios 3, 4, 5, 6, 7.

Tools the verifier will need access to:
- `mongosh` (or equivalent) for the `db.repocaches.*` and `db.auditlogs.*`
  assertions in Scenarios 2, 5, 6, 8.
- Browser DevTools (Network tab) for cache-hit verification in Scenario 2 and
  rate-limit response inspection in Scenario 8.
- (Optional) CloudWatch / server log access for Scenario 2 cache-hit assertion.

---

## Verdict table

Fill in **PASS** or **FAIL** for each row. If FAIL, summarize the failure in
the Notes column and file an issue + follow-up plan referencing this row.

| Scenario | Description | PASS/FAIL | Notes |
|----------|-------------|-----------|-------|
| 1a | Cold-cache first view — **coding** profile | ✅ PASS | 2026-05-22, dvdfdrnyk. 4 coding sections rendered; no outreach leak. Note: bug #11 CodeFileTree visibility broken (separate fix); bug #16 P0 v2 mode strips v1 chrome (separate fix). |
| 1b | Cold-cache first view — **outreach** profile + frontmatter telemetry | PENDING | Requires Phase 10 UAT-8 round 2 (migrate v1 project to teamsync-uat-outreach) first. |
| 2 | Warm-cache subsequent view | ✅ PASS | 2026-05-22. Tooltip shows `source: cache_hit` with stable sha; no `/structure` re-fetch (RSC server-side cache hit). |
| 3 | Manual refresh (force=true) | ✅ PASS | 2026-05-22. Timestamp updated 08:26 → 08:33; cache_hit on post-reload server-render. |
| 4 | Valid `.team-sync.yml` override | ✅ PASS | 2026-05-22. "Custom Docs" override rendered as file_tree; defaults correctly replaced. |
| 5 | Malformed `.team-sync.yml` | ✅ PASS | 2026-05-22. InvalidYmlBanner with verbatim "Unsupported schema_version: 2. Update team-sync to apply." + matching audit row. |
| 6 | Convention-deviation banner | ✅ PASS | 2026-05-22. Banner ("1 place") + Structure Audit Coming-soon placeholder + audit row (unexpected_file, random.md) + localStorage dismiss persistence. |
| 7 | Cross-tab BroadcastChannel | ✅ PASS | 2026-05-24, dvdfdrnyk. Tab A Refresh click broadcast to Tab B; "New version available" toast + Reload + × appeared in Tab B and persisted until manual dismiss. Underlying broadcast wiring `a4b95fe`. Toast UX fix #31 (`a4e28e5` — removed 8s auto-dismiss) landed during this walkthrough; visual polish + `autoDismiss` parameterization deferred to v2.1 (todo `2026-05-24-v21-toast-autodismiss-and-polish.md`). |
| 8 | Rate-limit banner | PENDING | Requires fake-rate-limit seed in RepoCache (LOW-4 simulation hook). |
| 9 | No-repo-access D-18 panel + install URL (MED-1) | ✅ PASS | 2026-05-24, dvdfdrnyk (paired with P10 UAT-9 via `scripts/uat-6-9-revoke-flows.ts uat-9`). 5/5 assertions: `/check-access` correctly toggles `{access: false/true}` based on App-install scope; `/repo/structure` returns 403 `no_repo_access` post-revoke (the architectural #37 fix at `f861726` closed the prior cache-hit bypass) and 200 post-re-grant; D-10 audit-exclusion holds. The page-level no-access panel render is covered by P10 UAT-9's contract (page.tsx orchestrates `checkRepoAccess` → conditional panel render). |

---

## Scenario details

### Scenario 1a — Cold-cache first view — CODING profile

**Covers:** REPO-02, READ-01, READ-02.

**Setup:**
- Clear any `RepoCache` rows for Repo A:
  `db.repocaches.deleteMany({repo_owner: '<owner>', repo_name: '<repoA>'})`.

**Action:**
- Migrate Repo A's project via the Phase 10 wizard if not already done;
  choose `coding` profile.
- Open `/projects/{id}` for Repo A in a fresh browser tab.

**Expected:**
- Skeleton loaders briefly visible.
- Page renders **4 coding sections**:
  - **Overview** — renders Repo A's `README.md`.
  - **Docs** — accordion of `docs/architecture.md` + `docs/development.md`.
  - **Code** — `CodeFileTree` rooted at `src/`.
  - **Tests** — `CodeFileTree` rooted at `tests/`.

**Verify:**
- NO `ContactsGrid`, NO `InteractionsTimeline`, NO `NotesList` anywhere in
  the DOM (no outreach components).

**Verdict:** PASS if all 4 coding sections render correctly AND no outreach
components leak in. FAIL otherwise.

---

### Scenario 1b — Cold-cache first view — OUTREACH profile

**Covers:** REPO-02, READ-01, READ-02, D-NEW-11-A, MED-5.

**Setup:**
- Clear any `RepoCache` rows for Repo B.
- Confirm the project's `repo_profile` is `'outreach'`:
  `db.projects.findOne({_id: ObjectId('<id>')}).repo_profile === 'outreach'`.

**Action:**
- Open `/projects/{id}` for Repo B in a fresh browser tab.

**Expected:**
- Skeleton loaders briefly visible.
- Page renders **4 outreach sections**:
  - **Overview** — renders Repo B's `README.md`.
  - **Contacts** — `ContactsGrid` 3-col grid on desktop showing contact cards
    from `contacts/*.md`.
  - **Interactions** — `InteractionsTimeline` sorted by `frontmatter.date` DESC.
  - **Notes** — `NotesList` compact list.

**Verify (no leak):**
- NO `CodeFileTree`, NO Code section, NO Tests section anywhere in the DOM.

**Verify (MED-5 telemetry):**
- Drop a contact file with missing `name` frontmatter into Repo B's
  `contacts/`; refresh the page.
- Confirm an AuditLog entry exists:
  `db.auditlogs.findOne({action: 'convention_deviation_observed', deviation_type: 'frontmatter_missing'})`.

**Verdict:** PASS if all 4 outreach sections render correctly AND the
`frontmatter_missing` audit is emitted AND no coding components leak in.
FAIL otherwise.

---

### Scenario 2 — Warm-cache subsequent view

**Covers:** READ-04.

**Action:**
- Refresh the browser tab (Cmd+R / F5) within 5 minutes of completing
  Scenario 1a OR Scenario 1b (TTL window).

**Expected:**
- Page renders instantly (no skeleton).
- Content is identical to the previous render.
- "Last fetched: Nm ago" footer shows updated relative time but the same
  `fetched_at` ISO timestamp on hover (tooltip).

**Verify:**
- NO GitHub API call appears in CloudWatch / network logs for the
  `/repo/structure` endpoint (cache hit). Tooltip `source` should read
  `cache_hit`.

**Verdict:** PASS if no fresh GitHub fetch happens. FAIL if a fresh fetch
fires.

---

### Scenario 3 — Manual refresh (force=true)

**Covers:** READ-03, D-16.

**Action:**
- Click the **Refresh** button in the v2 page header.

**Expected:**
- Button label transitions to "Refreshing…" while in-flight.
- Cache row is purged: `db.repocaches.find({repo_owner: '<owner>', repo_name: '<repo>'}).count()`
  drops to 0 momentarily.
- Fresh GitHub fetch happens (visible in network logs).
- Page reloads with current repo state.

**Verdict:** PASS if refresh visibly hits GitHub AND page reloads. FAIL
otherwise.

---

### Scenario 4 — Valid `.team-sync.yml` override

**Covers:** REPO-03, D-10.

**Action:**
- Push a valid `.team-sync.yml` to Repo A's default branch:
  ```yaml
  schema_version: 1
  profile: coding
  sections:
    - name: Custom Section
      path: docs
      render: list
  ```
- Click **Refresh** in the browser.

**Expected:**
- Section list updates to show **"Custom Section"** instead of the default
  Docs / Code / Tests layout.

**Verdict:** PASS if override applied. FAIL if defaults still shown.

---

### Scenario 5 — Malformed `.team-sync.yml`

**Covers:** D-11.

**Action:**
- Push a broken `.team-sync.yml` to Repo A:
  ```yaml
  schema_version: 2
  profile: coding
  ```
- Click **Refresh**.

**Expected:**
- `InvalidYmlBanner` appears at top with message containing
  "Unsupported schema_version: 2".
- Rendering falls back to profile default sections (Overview / Docs / Code /
  Tests).
- Banner is dismissible via × button (per-session sessionStorage).

**Verify:**
- AuditLog row exists:
  `db.auditlogs.findOne({action: 'team_sync_yml_invalid'})`.

**Verdict:** PASS if banner + fallback + audit all present. FAIL if any
missing.

---

### Scenario 6 — Convention-deviation banner

**Covers:** D-17, D-19.

**Action:**
- Push a file to Repo A's root that's not in the coding scaffold (e.g.,
  `random.md`).
- Click **Refresh**.

**Expected:**
- `ConventionDeviationBanner` appears with `deviation_count = 1` (text reads
  "in 1 place").
- Link "View structure analysis →" navigates to `/projects/{id}/structure`
  and renders the Plan 11-04 T8 "Coming soon" placeholder page.

**Verify (audit):**
- `db.auditlogs.findOne({action: 'convention_deviation_observed'})` exists
  with `random.md` (or equivalent path) in `actual`.

**Verify (dismiss persistence):**
- Click the banner's × button.
- Refresh the page.
- Banner does NOT re-appear (localStorage persistence per D-19).

**Verdict:** PASS if banner shows once + audit emitted + link goes to
placeholder + dismiss persists. FAIL otherwise.

---

### Scenario 7 — Cross-tab BroadcastChannel signaling

**Covers:** D-14.

**Action:**
- Open Repo A in TWO browser tabs (Tab A + Tab B).
- Push a commit to Repo A.
- In Tab A, click **Refresh**.

**Expected:**
- Tab A reloads with new content.
- Tab B (without any user action) shows the "New version available" toast
  + Reload button within ~5 seconds (BroadcastChannel cross-tab signal).

**Verdict:** PASS if Tab B shows the toast within ~5 seconds of Tab A
refreshing. FAIL otherwise.

---

### Scenario 8 — Rate-limit banner

**Covers:** D-03.

**Action:**
Choose ONE of:
- (a) Mock a rate-limited Octokit response in dev (set
  `x-ratelimit-remaining: 0` in a fake response — see existing test
  fixtures), OR
- (b) Use a seeded `RepoCache` row that fakes the rate-limit state:
  ```js
  // LOW-4 simulation hook — exact recipe used in this UAT run:
  db.repocaches.updateOne(
    { repo_owner: '<owner>', repo_name: '<repo>', kind: 'tree' },
    { $set: { /* document the rate-limit-mock fields used here */ } }
  );
  ```
- Click **Refresh**.

**Expected:**
- `RateLimitBanner` appears at top with countdown ("Resets in 23m 14s"
  style format).
- Content is served from stale cache (page still renders sections).

**Verify:**
- `db.auditlogs.findOne({action: 'github_rate_limit_reached'})` exists.
- ONLY ONE such audit emitted in the past 1 hour for this repo (RESEARCH Q8
  throttle).

**Verdict:** PASS if banner + stale render + single audit. FAIL otherwise.

---

### Scenario 9 — No-repo-access D-18 panel (MED-1)

**Covers:** D-18, MED-1.

**Action:**
- Revoke the `teamsync-app` GitHub App's access to ONE of the test repos
  (GitHub UI → Settings → Integrations → uninstall on that repo).
- Refresh the browser tab.

**Expected:**
- Page renders the "No repo access" panel containing the EXACT verbatim copy:

  > Team-sync requires the teamsync-app GitHub App to be installed on
  > this repo. Ask the repo owner to install it from
  > https://github.com/apps/teamsync-app/installations/new.

- The install URL is rendered as a **clickable link**; clicking it opens
  the GitHub App install flow at
  `https://github.com/apps/teamsync-app/installations/new`.

**Verdict:** PASS if exact copy + clickable link + correct link target. FAIL
otherwise.

---

## Cross-checks (after all scenarios PASS)

Before marking Phase 11 complete, confirm:

- [ ] "Last fetched: Nm ago" footer is visible on the v2-mode page.
- [ ] "Refresh" button exists in the v2-mode page header.
- [ ] Scenario 1b confirmed outreach branch renders `ContactsGrid` +
      `InteractionsTimeline` + `NotesList` — D-NEW-11-A closure verified.
- [ ] Scenario 1b confirmed `frontmatter_missing` AuditLog deviation
      emitted — MED-5 closure verified.
- [ ] Scenario 9 confirmed exact D-18 copy + clickable install URL —
      MED-1 closure verified.
- [ ] Opening a v1-mode project (no `github_repos`) renders the existing
      `ProjectDetailClient` untouched — no regression.

---

## Phase 11 completion criteria

Phase 11 is NOT complete until:

- All 9 scenarios above are PASS.
- All 6 cross-checks above are checked.
- This file (`11-MANUAL-UAT.md`) is committed back with the verdict table
  filled in.
- Any FAILs have a follow-up issue or plan filed.

When complete, append the date and verifier identity at the bottom of this
file in a final section:

```
## Final verification

- **Date:** YYYY-MM-DD
- **Verifier:** {name / email}
- **All 9 scenarios:** PASS
- **All 6 cross-checks:** confirmed
- **Phase 11:** CLOSED
```
