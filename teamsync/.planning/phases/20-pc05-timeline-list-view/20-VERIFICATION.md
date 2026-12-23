# Phase 20 Manual UAT — 20-VERIFICATION.md

**Status:** PENDING — awaiting human operator
**Plan reference:** [20-04-PLAN.md](./20-04-PLAN.md) Task 1 (`autonomous: false`)
**Phase gate:** Phase 20 is NOT complete until all 11 scenarios below PASS and
this file is updated to `status: passed`. File any FAIL as a follow-up plan via
`/gsd:plan-phase 20 --gaps`, referencing the failed scenario number(s).

This file is the human-driven UAT runbook for Phase 20 (PC-05 Timeline List View).
The autonomous portion (Plans 20-01 through 20-03) shipped in commits documented
in each plan's `*-SUMMARY.md`:

- **Plan 20-01** — data layer + EstimatePicker C-32 extension: `listIssuesWithFrontmatter`
  + `GET /api/projects/[id]/inbox?include=frontmatter` branch + range auto-fill /
  per-unit validation on the existing `EstimatePicker.tsx` (commits `4daf10e`, `d964d44`)
- **Plan 20-02** — NEW timeline UI subsystem: `useTimelineItems` hook, `ViewToggle.tsx`
  (LIST active / GANTT+CALENDAR disabled v2.2.2 placeholders), `TimelineView.tsx`
  (date-bucketed chronological list + per-row estimate + scope aggregate + status/assignee
  filters + reused parent rollup badge) (commits `059c5e3`, `b181d07` RED → `e568be7` GREEN)
- **Plan 20-03** — TIMELINE tab augment (LM5): 6th `TIMELINE` tab in `ProjectDetailClient`,
  ProjectTOC lockstep, SSR seed (reuses `initialInbox`), and the D-PP-20-05 in-app row
  deep-link (row click → switch to INBOX tab → open `InboxItemDetail` via the additive
  `InboxPanel.initialSelectedIssue` prop) (commits `3f413c9` RED → `c7830d1` GREEN)

Plan 20-04 (this file) is the human gate: the operator walks all 11 scenarios on
the **live App Runner deploy** with a real GitHub repo, then fills in the
**Verdict** + **Notes** columns and signs off. File a follow-up plan for any FAIL.

---

## Header — operator fills in before starting

| Field | Value |
|-------|-------|
| **Phase** | 20-pc05-timeline-list-view |
| **Verification date** | __________ (YYYY-MM-DD) |
| **Operator** | __________ (typically `david@example.com`) |
| **Deploy SHA / image digest tested** | __________ (`docker images teamsync-app:latest` digest) |
| **Environment** | production App Runner — https://<apprunner-id>.us-east-1.awsapprunner.com |
| **Test GitHub repo (v2 project)** | __________ (typically `example-org/23-street`, project id starts `6a156a1…`) |
| **Test v1 project (no linked repo)** | __________ (any project with no GitHub repo linked — for Scenario 9) |

---

## Deploy path note (LM2 — Tier 0 manual `docker push`)

This environment is **Tier 0 manual deploy** — there is **no CI/CD tag-push
pipeline**. After Phase 20 merges to `main`, the operator MUST manually rebuild
the image and push it to ECR before any scenario below can be walked, otherwise
the live App Runner endpoint is still serving the pre-Phase-20 image and the
TIMELINE tab + the C-32 picker extensions will be absent (the project detail page
will still show only the 5 prior tabs).

The build + push is a developer-machine step (NOT something the operator does
in the browser):

1. From `code/`, build the production image (matches the existing Tier 0
   workflow used for prior phases — confirm the exact tag/repo against the
   project's deploy notes / `STATE.md` before running):
   - `docker build -t teamsync-app:latest .`
2. Authenticate to ECR with the `<mgmt-aws-profile>`
   profile (always pass `--profile` explicitly — never rely on default creds).
3. Tag + `docker push` the image to the ECR repo backing the App Runner service.
4. App Runner auto-redeploys on the new `:latest` push (or trigger a manual
   deploy from the App Runner console if auto-deploy is off).
5. Record the pushed image digest in the **Header** table above as the
   "Deploy SHA / image digest tested".

Once App Runner reports the new revision as `Running`, the pre-conditions
checklist below can begin.

---

## Pre-conditions checklist (operator confirms before running scenarios)

- [ ] Live App Runner image refreshed to the post-Phase-20 SHA (see Deploy path note above); App Runner revision shows `Running`.
- [ ] GitHub App `teamsync-app` permission manifest includes **Issues: Read & Write** — visit https://github.com/organizations/example-org/settings/apps/teamsync-app/permissions and confirm `Issues` shows `Read and write`. (Phase 20 creates Issues via the same Phase 17 create path; if it shows only `Read` or is absent, the estimate-picker scenarios that create/edit Issues will 403 — stop and fix the App permission, then accept the new permission on the installation.)
- [ ] Operator user account has at least one **linked v2 project with a GitHub repo** (the `example-org/23-street` test project, id `6a156a1…`, satisfies this).
- [ ] The test v2 repo has **≥ 3 open Issues created on different calendar dates** (needed for the chronological-order scenario; if not, create them — at least one with a point estimate, one with a range estimate, one with no estimate).
- [ ] Operator user account has a **valid GitHub OAuth token** — sign in at `/login` → GitHub OAuth; confirm by visiting `/projects` and landing without a redirect.
- [ ] At least one **v1 project with NO linked GitHub repo** exists (for Scenario 9, the empty-state scenario).
- [ ] Operator has **browser DevTools** available (Network tab) — Scenarios 1, 4, and 11 inspect network traffic (the timeline must hit ONLY the team-sync `?include=frontmatter` route, never github.com directly from the browser — LM8).

### Seeding test data (do this once, on github.com or via the team-sync INBOX tab)

To exercise the estimate display + scope aggregate + rollup scenarios you need
known estimates. The fastest path uses the **team-sync create flow** (so the
frontmatter is serialized by `lib/inbox/frontmatter.ts` exactly as the timeline
reads it back):

1. On the test v2 project's **INBOX** tab, click **NEW ISSUE** and create:
   - **Issue P** — title `UAT timeline: point estimate`; EstimatePicker on **POINT**, value `4`, unit `hours`. Submit. (Creates `estimated_time.manual: { value: 4, unit: hours }`.)
   - **Issue R** — title `UAT timeline: range estimate`; EstimatePicker toggled to **RANGE**, low `4`, high `5`, unit `hours`. Submit. (Creates `{ low: 4, high: 5, unit: hours }`.)
   - **Issue N** — title `UAT timeline: no estimate`; leave the estimate blank. Submit.
   - **Issue D** — title `UAT timeline: one day`; POINT, value `1`, unit `days`. Submit. (For the scope-aggregate arithmetic: `1d = 8h`.)
2. Confirm all four appear in the INBOX OPEN list before proceeding.

**Critical environment sanity check (developer machine, against the merged tree) — also exercised in Scenario 11:**

- [ ] `git diff main -- code/package.json` is empty (no Phase 20 plan added a dependency — LM4).
- [ ] `cd code && npm run build:server` exits 0 (esbuild CJS bundle — LM1 regression detector; no `"type":"module"` in package.json).
- [ ] `cd code && npx tsc --noEmit` exits 0. (Note: there is NO `npm run typecheck` script — the typecheck command is `npx tsc --noEmit`.)

---

## Verdict Table

Fill in **PASS**, **FAIL**, or **REGRESSED** for each row. If FAIL or REGRESSED,
summarize in Notes and file a follow-up plan referencing the scenario number.

| #  | Scenario                                          | Covers                          | Verdict | Notes |
|----|---------------------------------------------------|---------------------------------|---------|-------|
| 1  | TIMELINE tab renders + chronological order        | TIMELINE-01                     | PENDING |       |
| 2  | Per-row estimate display (point / range / dash)   | TIMELINE-02                     | PENDING |       |
| 3  | Scope-at-a-glance aggregate correctness           | TIMELINE-02                     | PENDING |       |
| 4  | Status + assignee filters                         | TIMELINE-03                     | PENDING |       |
| 5  | Estimate range auto-fill + ceiling clamp          | TIMELINE-05                     | PENDING |       |
| 6  | Per-unit validation rejection + unit allowlist    | TIMELINE-05                     | PENDING |       |
| 7  | Sub-issue rollup badge in the timeline            | TIMELINE-06                     | PENDING |       |
| 8  | View-toggle disabled GANTT / CALENDAR             | TIMELINE-04                     | PENDING |       |
| 9  | Non-v2 project empty state                        | TIMELINE-07                     | PENDING |       |
| 10 | LM5 chrome / tab non-regression                   | TIMELINE-01                     | PENDING |       |
| 11 | Row deep-link + build gate                        | TIMELINE-07                     | PENDING |       |

> Note: this runbook ships **11** numbered scenarios, the plan minimum. Every
> requirement TIMELINE-01 through TIMELINE-07 is covered by at least one scenario
> (see the Sign-off coverage map at the bottom).

---

## Scenario details

### Scenario 1: TIMELINE tab renders + chronological order

**Requirement coverage:** TIMELINE-01

**Pre-conditions:**
- Operator signed in; viewing a linked **v2** project (e.g. `example-org/23-street`).
- The repo has **≥ 3 open Issues created on different calendar dates** (the four seed Issues P/R/N/D satisfy this if created across ≥ 2 days; if all four were created today, create one additional Issue or adjust an Issue's creation date so at least two date buckets exist).

**Steps:**
1. Navigate to the v2 project detail page (`/projects/{id}`).
2. Open DevTools → Network tab; filter on `inbox`.
3. Click the **TIMELINE** tab in the TabBar (tab order: OVERVIEW / REPO / THREADS / INBOX / **TIMELINE** / ACTIVITY).
4. Observe the rendered list and the network traffic.

**Expected outcome:**
- The TIMELINE body region renders a **chronological list grouped under date headers**, with the **newest date bucket first**; within a bucket, the **newest `created_at` first** (the date axis is `created_at`, newest-first — D-PP-20-01).
- The set of rows matches the **open** Issues in the repo (the timeline opens with the `open` status filter active by default).
- Each row reuses the inbox vocabulary: title, status dot (open/closed), assignee avatars, label chips, plus an estimate cell (verified in Scenario 2).
- In DevTools, the only data request is to the team-sync route `GET /api/projects/{id}/inbox?...&include=frontmatter&per_page=100` — **the browser never calls github.com directly** (LM8). On first paint the SSR seed (reused `initialInbox`) shows rows immediately; the `include=frontmatter` refresh fires on mount to hydrate per-row estimates.
- No console errors; the chrome above the TabBar and TASKS below remain in place (full LM5 check is Scenario 10).

**Pass/Fail:** [ ] PASS  [ ] FAIL
**Notes:**

---

### Scenario 2: Per-row estimate display (point / range / dash)

**Requirement coverage:** TIMELINE-02

**Pre-conditions:** Seed Issues created (P = `4h` point, R = `4h..5h` range, N = no estimate); operator on the TIMELINE tab of the v2 project.

**Steps:**
1. On the TIMELINE tab, wait for the `include=frontmatter` refresh to complete (estimates hydrate shortly after first paint).
2. Locate the rows for Issue P, Issue R, and Issue N.

**Expected outcome:**
- Issue P's row shows the estimate cell as **`4h`** (point; the AS-BUILT `formatEstimate` uses unit abbreviations `h`/`d`/`w`/`mo`).
- Issue R's row shows **`4h..5h`** (range, double-dot separator — the AS-BUILT format from 20-02-SUMMARY's `formatEstimate`).
- Issue N's row (no estimate) shows **`—`** (em-dash) in the estimate cell.
- A `1 day` estimate (Issue D) renders as **`1d`** (unit abbreviation), confirming days/weeks/months abbreviate to `d`/`w`/`mo`.
- No estimate cell shows a raw JSON object or `[object Object]`; all values render in the human `Nunit` form.

**Pass/Fail:** [ ] PASS  [ ] FAIL
**Notes:**

---

### Scenario 3: Scope-at-a-glance aggregate correctness

**Requirement coverage:** TIMELINE-02

**Pre-conditions:** Seed Issues P (`4h`), R (`4h..5h`), N (no estimate), D (`1d` = 8h) are the visible open set. If other estimated open Issues exist in the repo they will also contribute — for a clean check, either compute the expected total including them or temporarily filter (Scenario 4) to isolate the seeds. Do the arithmetic against whatever set is visible.

**Steps:**
1. On the TIMELINE tab, locate the **scope-at-a-glance aggregate** in the timeline header (rendered on the right side of the header, opposite the ViewToggle).
2. Read the displayed total and the unestimated footnote.

**Expected outcome:**
- The aggregate normalizes every visible item to hours via the shared `UNIT_TO_HOURS` table (`1d = 8h`, `1w = 40h`, `1mo = 160h`) — reusing the Phase 17 rollup math, no new arithmetic (D-PP-20-02).
- Lows and highs are summed separately. With the four seeds (P `4h`, R `4h..5h`, D `1d`=`8h`, N none), the **low sum = 4 + 4 + 8 = 16h** and the **high sum = 4 + 5 + 8 = 17h**; because a range is present, the aggregate displays the range form **`16h..17h`** (if NO range were present it would show a single `Nh` total).
- A **human rollup** at 8h/day is shown alongside (e.g. `~2d` for ~16h).
- An unestimated footnote reads **`1 unestimated`** (Issue N is counted as 0 hours and surfaced in the footnote) — the footnote count equals the number of visible rows with no `estimated_time`.
- If the visible set differs from the four seeds, the low-sum / high-sum / unestimated-count must still match a hand calculation over the visible rows.

**Pass/Fail:** [ ] PASS  [ ] FAIL
**Notes:**

---

### Scenario 4: Status + assignee filters

**Requirement coverage:** TIMELINE-03

**Pre-conditions:** The repo has at least one **closed** Issue and at least one Issue assigned to a known login. Operator on the TIMELINE tab.

**Steps:**
1. Note the current URL and the active TabBar tab.
2. In the timeline filter row, switch the **status** segmented control to **CLOSED**.
3. Switch it to **OPEN** (or **ALL**).
4. In the **assignee** `<select>` filter, pick a specific assignee login.
5. Reset the assignee filter back to "all assignees".
6. Throughout, watch the browser URL and the DevTools Network tab.

**Expected outcome:**
- **CLOSED** → only closed Issues render (the status control changes the hook's `state` and triggers a re-fetch against `?state=closed&include=frontmatter`).
- **OPEN** → open Issues only; **ALL** → both.
- Picking an assignee narrows the visible rows **client-side** to only that assignee's Issues (the assignee `<select>` is built from the union of all visible item assignees and filters in-memory — no re-fetch).
- The **browser URL does NOT change** and the **active tab stays TIMELINE** — filters operate without a full page reload (TIMELINE-03). No console errors.
- The scope aggregate (Scenario 3) recomputes to reflect the currently visible filtered set.

**Pass/Fail:** [ ] PASS  [ ] FAIL
**Notes:**

---

### Scenario 5: Estimate range auto-fill + ceiling clamp (C-32)

**Requirement coverage:** TIMELINE-05

> This scenario exercises the **shared** EstimatePicker (the same component used
> by the Phase 17 INBOX create/detail surfaces — Phase 20 extended it in place,
> NOT a second picker). Run it from the INBOX **NEW ISSUE** form (or an Issue's
> detail edit), since the timeline itself is read-only for estimates.

**Pre-conditions:** Operator on the INBOX tab of the v2 project; **NEW ISSUE** form open with the EstimatePicker visible.

**Steps:**
1. In the EstimatePicker, ensure the toggle is on **POINT**. Set unit = **hours**, value = **4**.
2. Toggle the picker to **RANGE**.
3. Observe the auto-filled high value.
4. Now toggle back to POINT, set value = **24** (hours), and toggle to **RANGE** again.
5. Observe the resulting low/high.

**Expected outcome:**
- After step 2: the range auto-fills to **low `4`, high `5`** (i.e. `4h..5h`) — `high = low + 1`, same unit (C-32 / D-PP-20-04).
- After step 5 (low at the unit ceiling of 24h): the clamp produces **`23h..24h`** — when `low === max`, the picker sets `low = max - 1, high = max` so the range stays valid; it NEVER produces `high > max` or `high <= low` (D-PP-20-04 clamp).
- The auto-fill is the picker's own behavior — no server round-trip is needed to observe it; it happens live in the form.

**Pass/Fail:** [ ] PASS  [ ] FAIL
**Notes:**

---

### Scenario 6: Per-unit validation rejection + unit allowlist (C-32 / C-37)

**Requirement coverage:** TIMELINE-05

**Pre-conditions:** Operator on the INBOX tab; **NEW ISSUE** form open with the EstimatePicker visible.

**Steps:**
1. In the EstimatePicker, set unit = **hours**. Type **30** into the value field.
2. Set unit = **days**. Type **40** into the value field.
3. Open the **unit dropdown** and enumerate the offered options.
4. Set a valid estimate (e.g. `4 hours`), fill a title, and **Create** the Issue. Then open the new Issue on github.com and inspect the saved frontmatter.

**Expected outcome:**
- Step 1 (hours, 30): the value is **clamped/blocked at 24** (hours bound 1–24). The committed/displayed value never exceeds 24h; an inline hint shows the allowed range (the `min-max{abbrev}` hint, e.g. `1-24h`).
- Step 2 (days, 40): the value is **clamped/blocked at 31** (days bound 1–31); inline hint shows `1-31d`. (Weeks bound 1–52, months bound 1–12 follow the same `UNIT_BOUNDS` table.)
- Step 3: the unit dropdown offers **exactly four** options — **hours / days / weeks / months** — with **NO minutes and NO years** (C-37 / OQ-11 allowlist).
- Step 4: on github.com the saved `estimated_time.manual` is **within bounds** (the out-of-range value was never emitted to the Issue frontmatter — T-20-02; the picker clamps on every change before `onChange` fires).

**Pass/Fail:** [ ] PASS  [ ] FAIL
**Notes:**

---

### Scenario 7: Sub-issue rollup badge in the timeline (C-34)

**Requirement coverage:** TIMELINE-06

> The timeline **reuses** the Phase 17 `RollupBadge` + `sumChildren` math verbatim
> (no new rollup logic — 20-02-SUMMARY). The AUTO-SUMMED → MANUALLY PINNED pin
> write-back persistence carries the **same Phase-17 stub caveat**: the badge
> transition + summed display are the deliverable here; if a manually-pinned value
> does not survive a full github.com round-trip reload, note it and continue — it
> is the documented Phase 17 follow-up, NOT a Scenario-7 FAIL.

**Pre-conditions:** Operator on the v2 project; App has Issues RW.

**Steps:**
1. Create (or reuse) a **parent** Issue with **two child sub-issues**, each bearing an estimate (e.g. each `2 hours`), linked via the SubIssueRollup control or github.com's native sub-issues UI. Leave the parent in its default **AUTO-SUMMED** state.
2. Open the **TIMELINE** tab and locate the parent Issue's row.
3. Observe the parent row's estimate + badge.
4. Manually **pin** the parent to a fixed value (e.g. `10 hours`) via the rollup control on the INBOX detail surface.
5. Return to the TIMELINE tab and re-observe the parent row.

**Expected outcome:**
- After step 3 (AUTO-SUMMED): the parent row shows the **summed** estimate (e.g. `4h` for 2+2) and renders the **`AUTO-SUMMED`** badge (the reused `RollupBadge` with `state="auto"`). The summed value matches `sumChildren` arithmetic — lows summed + highs summed, unit-normalized to hours via `UNIT_TO_HOURS`.
- After step 5 (MANUALLY PINNED): the parent row renders the **`MANUALLY PINNED`** badge (`state="manual"`) and shows the pinned value.
- The badge is the **reused** Phase 17 component (no re-implemented badge); interacting with the badge does NOT trigger the row's deep-link click (the badge is wrapped in a `stopPropagation` div per 20-02-SUMMARY).

**Pass/Fail:** [ ] PASS  [ ] FAIL
**Notes:**

---

### Scenario 8: View-toggle disabled GANTT / CALENDAR (C-35 / OQ-12)

**Requirement coverage:** TIMELINE-04

**Pre-conditions:** Operator on the TIMELINE tab of the v2 project.

**Steps:**
1. Locate the **view-toggle** segmented control in the timeline header (left side, opposite the scope aggregate).
2. Observe the three segments: **LIST**, **GANTT**, **CALENDAR**.
3. Attempt to click **GANTT**.
4. Attempt to click **CALENDAR**.
5. Hover over GANTT and CALENDAR.

**Expected outcome:**
- **LIST** is the active segment (accent `#EFECE7` + underline) and the only enabled view in v2.1.4.
- **GANTT** and **CALENDAR** render as **disabled** `<button disabled>` elements with muted styling and a **`v2.2.2`** sublabel/chip.
- Clicking GANTT or CALENDAR **does nothing** — no view change, no console error, no navigation (the `ViewToggle` `onChange` union only permits `'list'`; the disabled buttons are inert).
- Hovering a disabled segment shows the **`Coming in v2.2.2`** title/tooltip.

**Pass/Fail:** [ ] PASS  [ ] FAIL
**Notes:**

---

### Scenario 9: Non-v2 project empty state (TIMELINE-07)

**Requirement coverage:** TIMELINE-07

**Pre-conditions:** A **v1 project with NO linked GitHub repo** exists in the operator's account.

**Steps:**
1. Navigate to the v1 (no-repo) project's detail page.
2. Click the **TIMELINE** tab.
3. Observe the body region and the surrounding chrome.

**Expected outcome:**
- The TIMELINE body shows a graceful muted empty state reading **`Link a GitHub repo to enable Timeline`** (identical pattern to the INBOX/REPO empty states for non-v2 projects).
- **No crash, no console error**; the TimelineView is NOT mounted (the v1 render branch short-circuits to the empty state before attempting any data fetch).
- The rest of the page — the chrome above the TabBar and the TASKS (TodoSection) below — renders intact and unchanged.

**Pass/Fail:** [ ] PASS  [ ] FAIL
**Notes:**

---

### Scenario 10: LM5 chrome / tab non-regression

**Requirement coverage:** TIMELINE-01

**Pre-conditions:** Operator viewing a v2 project detail page.

**Steps:**
1. On the v2 project detail page, observe the chrome elements above/around the TabBar.
2. Confirm the full tab set and order.
3. Click through each tab, then return to OVERVIEW. Confirm only the body region swaps.
4. Resize to ≥ 1024px (desktop) and < 1024px (mobile) to check the ProjectTOC navigator.

**Expected outcome:**
- The TabBar shows **6 tabs** in order: **OVERVIEW, REPO, THREADS, INBOX, TIMELINE, ACTIVITY** (TIMELINE inserted after INBOX, before ACTIVITY — a pure insertion, no existing tab removed or reordered).
- ALL of the following chrome elements still render and were NOT removed by Phase 20 (they live ABOVE the TabBar):
  - **BACK** breadcrumb ("← Back to Projects")
  - Project name + description
  - **EDIT** button / **DELETE** button / **FOLLOW** button / **TODAY** indicator
  - Contributor avatars / contributor count
  - **ACTIVITY** heartbeat row (HeartbeatGraph)
- The **TASKS** section (TodoSection) still renders BELOW the TabBar and never unmounts on a tab switch (its unsaved-changes nav guard survives switching to/from TIMELINE).
- Switching tabs (including to TIMELINE and back to OVERVIEW) swaps ONLY the body region; OVERVIEW's first paint matches the pre-Phase-20 default body; no full re-mount of the tab row; no console errors.
- The **ProjectTOC** navigator lists **TIMELINE** in lockstep: desktop (≥1024px) sticky right-side `<aside>` shows 6 entries; mobile (<1024px) `<select>` dropdown shows the same 6 entries; the active highlight mirrors the active tab.

**Pass/Fail:** [ ] PASS  [ ] FAIL
**Notes:**

---

### Scenario 11: Row deep-link + build gate (D-PP-20-05 / LM1 / LM4)

**Requirement coverage:** TIMELINE-07

**Pre-conditions:** Operator on the TIMELINE tab of the v2 project (deep-link part); developer machine with the merged tree checked out (build-gate part).

**Steps (deep-link — AS-BUILT in-app path, D-PP-20-05):**
1. On the TIMELINE tab, click anywhere on a timeline **row** (not on the rollup badge — that has `stopPropagation`).
2. Observe the active tab and the body region.

**Steps (build gate — developer machine, from `code/`):**
3. Run `npm run build:server` (esbuild CJS bundle — LM1 gate).
4. Run `npx tsc --noEmit`.
5. Run `git diff --stat -- code/package.json` (or `git diff main -- code/package.json`).

**Expected outcome (deep-link):**
- Clicking a timeline row **switches the active tab to INBOX** and opens that Issue's **`InboxItemDetail`** (the preferred in-app deep-link — the row's `onSelectIssue` calls `handleTimelineSelect`, which sets `timelineSelectedIssue` and flips `activeTab` to `'inbox'`; the INBOX `InboxPanel` opens the detail via the additive `initialSelectedIssue` prop). The `html_url` "open on GitHub" fallback was NOT shipped — confirm the in-app path, not a new browser tab.
- No console error; the deep-linked Issue's detail surface matches the Issue clicked.

**Expected outcome (build gate):**
- `npm run build:server` exits **0** (produces `dist-server/server.js`; LM1 regression detector confirms no `"type":"module"` crept into package.json).
- `npx tsc --noEmit` exits **0**.
- `git diff … -- code/package.json` is **empty** — Phase 20 added **zero** npm packages (LM4).

**Pass/Fail:** [ ] PASS  [ ] FAIL
**Notes:**

---

## Sign-off

### Requirement coverage map

| Requirement | Description (abbrev) | Scenario(s) | Operator verdict |
|-------------|----------------------|-------------|------------------|
| TIMELINE-01 | TIMELINE tab renders chronological, date-bucketed list | 1, 10 | [ ] PASS [ ] FAIL |
| TIMELINE-02 | Per-row estimate display + scope-at-a-glance aggregate | 2, 3 | [ ] PASS [ ] FAIL |
| TIMELINE-03 | Status + assignee filters, no full page reload | 4 | [ ] PASS [ ] FAIL |
| TIMELINE-04 | View-toggle LIST active, GANTT/CALENDAR disabled v2.2.2 | 8 | [ ] PASS [ ] FAIL |
| TIMELINE-05 | Estimate range auto-fill + per-unit validation + unit allowlist | 5, 6 | [ ] PASS [ ] FAIL |
| TIMELINE-06 | Parent rows show rollup via sumChildren + AUTO-SUMMED/MANUALLY PINNED badge | 7 | [ ] PASS [ ] FAIL |
| TIMELINE-07 | Data source reuses inbox route; non-v2 empty state; build gate green; zero new packages | 9, 11 | [ ] PASS [ ] FAIL |

All seven TIMELINE-01..TIMELINE-07 requirements are covered by at least one scenario above.

### Overall

- **All scenarios PASS:** [ ] yes  /  [ ] no
- **If any FAIL:** list scenario numbers + filed follow-up todos in `.planning/todos/pending/`:
  - __________________________________________
- **Operator signature:** ________________________
- **Date:** ________________________
- **Approved for ship:** [ ] yes  /  [ ] no

---

## Final summary

After all 11 scenarios complete, fill in this section:

- **Total scenarios:** ___ / 11 PASS
- **Operator:** ___ (name + GitHub handle)
- **Date completed:** ___ (YYYY-MM-DD)
- **Environment:** ___ (production App Runner — https://<apprunner-id>.us-east-1.awsapprunner.com)
- **Deploy SHA / image digest tested:** ___
- **Image rebuilt + pushed before testing (LM2):** ___ (yes / no — must be yes)

**status: pending**

Replace the line above with `status: passed` if all 11 scenarios pass. If any
fail, set `status: failed`, list each failing scenario below (scenario number,
which TIMELINE-XX requirement was violated, step-by-step reproduction, recommended
fix), and re-run `/gsd:plan-phase 20 --gaps` for gap-closure planning.

---

## Phase 20 completion gate

Phase 20 is complete — and PC-05 Timeline List View is shippable — **only** when
all 11 scenarios above pass and this file is updated to `status: passed`. The
`/gsd:verify-work 20` gate cannot complete until this runbook walkthrough is
recorded here. Any FAIL routes to `/gsd:plan-phase 20 --gaps`.
