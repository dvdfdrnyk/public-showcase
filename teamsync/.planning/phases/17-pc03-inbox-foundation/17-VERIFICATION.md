# Phase 17 Manual UAT — 17-VERIFICATION.md

**Status:** PENDING — awaiting human operator
**Plan reference:** [17-08-PLAN.md](./17-08-PLAN.md) Task 1 (`autonomous: false`)
**Phase gate:** Phase 17 is NOT complete until all 12 scenarios below PASS and
this file is updated to `status: passed`. File any FAIL as a follow-up plan via
`/gsd:plan-phase 17 --gaps`, referencing the failed scenario number(s).

This file is the human-driven UAT runbook for Phase 17 (PC-03 Inbox Foundation).
The autonomous portion (Plans 17-01 through 17-07) shipped in commits documented
in each plan's `*-SUMMARY.md`:

- **Plan 17-01** — schema layer: AuditLog +6 actions, `Project.inbox_permission_mode`, `lib/inbox/frontmatter.ts` (commits `684d4c6`, `3131c0e`, `f11513e`)
- **Plan 17-02** — lib-gate: `lib/inbox/{issues,search,notifications,cache,rollup}.ts` + `models/InboxCache.ts` (commits `8ba806f`, `756010f`, `e8d1cb8`, `4d7b9d5`, `3be1913`, `4d9c3b6`)
- **Plan 17-03** — project-scoped API routes: `/api/projects/[id]/inbox` + `[issueNumber]` + sub-issues + context-files (commits `613d0bd`, `cefb336`)
- **Plan 17-04** — account-scoped API routes: `/api/inbox/search` + `/api/notifications/poll` (commits `6af0c6a`, `3aeaec4`)
- **Plan 17-05** — project-detail Inbox tab UI: TabBar, InboxPanel/Detail, CreateIssueForm, EstimatePicker, SubIssueRollup, RollupBadge (commits `102b527`, `56f4638`, `e169f2c`)
- **Plan 17-06** — merged `/inbox`: CrossProjectInbox + notification polling hook + NotificationDot (commits `8eb5ae7`, `822f007`, `d100274`, `01a001a`)
- **Plan 17-07** — TOC navigator: ProjectTOC + useScrollSpy (commits `96f8d95`, `2105568`)

Plan 17-08 (this file) is the human gate: the operator walks all 12 scenarios on
the **live App Runner deploy** with a real GitHub repo, then fills in the
**Verdict** + **Notes** columns and signs off. File a follow-up plan for any FAIL.

---

## Header — operator fills in before starting

| Field | Value |
|-------|-------|
| **Phase** | 17-pc03-inbox-foundation |
| **Verification date** | __________ (YYYY-MM-DD) |
| **Operator** | __________ (typically `david@example.com`) |
| **Deploy SHA / image digest tested** | __________ (`docker images teamsync-app:latest` digest) |
| **Environment** | production App Runner — https://<apprunner-id>.us-east-1.awsapprunner.com |
| **Test GitHub repo (v2 project)** | __________ (typically `example-org/23-street`, project id starts `6a156a1…`) |

---

## Deploy path note (LM2 — Tier 0 manual `docker push`)

This environment is **Tier 0 manual deploy** — there is **no CI/CD tag-push
pipeline**. After Phase 17 merges to `main`, the operator MUST manually rebuild
the image and push it to ECR before any scenario below can be walked, otherwise
the live App Runner endpoint is still serving the pre-Phase-17 image and every
inbox surface will be absent.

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

- [ ] Live App Runner image refreshed to the post-Phase-17 SHA (see Deploy path note above); App Runner revision shows `Running`.
- [ ] GitHub App `teamsync-app` permission manifest includes **Issues: Read & Write** — visit https://github.com/organizations/example-org/settings/apps/teamsync-app/permissions and confirm `Issues` shows `Read and write`. (If it shows only `Read` or is absent, the create/close/sub-issue scenarios will 403 — stop and fix the App permission, then accept the new permission on the installation.)
- [ ] Operator user account has at least one **linked v2 project with a GitHub repo** (the `example-org/23-street` test project, id `6a156a1…`, satisfies this).
- [ ] Operator user account has a **valid GitHub OAuth token** — sign in at `/login` → GitHub OAuth; confirm by visiting `/projects` and landing without a redirect.
- [ ] At least one **OTHER GitHub account** exists to test assignment + @-mention scenarios (a personal account is fine).
- [ ] Operator has **browser DevTools** available (Network tab) — Scenario 11 inspects `/api/notifications/poll` traffic.
- [ ] For Scenario 12: operator has either the project edit/settings modal open OR `mongosh` / MongoDB Compass access to the production DB.

**Critical environment sanity check (developer machine, against the merged tree):**

- [ ] `git diff main -- code/package.json` is empty (no Phase 17 plan added a dependency — LM4).
- [ ] `cd code && npx tsc --noEmit` exits 0.
- [ ] `cd code && npx vitest run src/lib/inbox/ src/components/inbox/ src/hooks/useInbox*.ts src/hooks/useMyInbox.ts src/components/project/ProjectTOC.test.tsx` passes the Phase 17 suites (see each `*-SUMMARY.md` for per-suite counts; 7 pre-existing unrelated failures in accounts/jobs/parseMarkdown/recalculateIntensity are OUT OF SCOPE — tracked in `deferred-items.md`).

---

## Verdict Table

Fill in **PASS**, **FAIL**, or **REGRESSED** for each row. If FAIL or REGRESSED,
summarize in Notes and file a follow-up plan referencing the scenario number.

| #  | Scenario                                       | Covers                       | Verdict | Notes |
|----|------------------------------------------------|------------------------------|---------|-------|
| 1  | Create Issue via team-sync                     | INBOX-01, INBOX-04, INBOX-09 | PENDING |       |
| 2  | List + filter open vs closed                   | INBOX-01                     | PENDING |       |
| 3  | Close Issue with actual_time pre-fill          | INBOX-08                     | PENDING |       |
| 4  | Reopen a closed Issue                          | INBOX-01, INBOX-08           | PENDING |       |
| 5  | Sub-issue link + rollup with override          | INBOX-05                     | PENDING |       |
| 6  | Sub-issue depth-3 rejection                    | INBOX-05                     | PENDING |       |
| 7  | Context file attach + detach                   | INBOX-03                     | PENDING |       |
| 8  | v1 NotificationList preservation (LM6)         | INBOX-06                     | PENDING |       |
| 9  | Cross-project My Inbox via Search API          | INBOX-02                     | PENDING |       |
| 10 | TabBar augment-not-replace (LM5)               | INBOX-01                     | PENDING |       |
| 11 | TOC navigator desktop + mobile                 | INBOX-01                     | PENDING |       |
| 12 | Notification polling page-view-only            | INBOX-06                     | PENDING |       |
| 13 | permission_mode field present but UI hidden    | INBOX-07                     | PENDING |       |

> Note: this runbook ships **13** numbered scenarios. The plan required a minimum
> of 12; Scenario 4 (reopen) is split out from close so the open↔closed
> round-trip is verified independently.

---

## Scenario details

### Scenario 1: Create Issue via team-sync

**Requirement coverage:** INBOX-01, INBOX-04, INBOX-09

**Pre-conditions:**
- Operator signed in; viewing a linked v2 project (e.g. `example-org/23-street`).
- App has `Issues: Read & Write` on the repo (pre-conditions checklist).

**Steps:**
1. Navigate to the v2 project detail page (`/projects/{id}`).
2. Click the **INBOX** tab in the TabBar (tab order: OVERVIEW / REPO / THREADS / INBOX / ACTIVITY).
3. Click **NEW ISSUE**. The `CreateIssueForm` modal opens.
4. Fill **title** = `UAT scenario 1: smoke test`.
5. In the CodeMirror body editor, type `test body` (this is the Phase 12 CodeMirror 6 substrate — INBOX-09).
6. In the EstimatePicker, leave the toggle on **POINT**, set value = `4`, unit = `hours` (the unit dropdown must offer ONLY hours / days / weeks / months — no minutes, no years).
7. If a context-file field is present in the create form, add path `docs/uat-1.md` (the file need not exist in the repo; the path should still append to frontmatter).
8. Click **Create** / submit.

**Expected outcome:**
- The POST to `/api/projects/{id}/inbox` returns **201** (verify in DevTools Network tab) with body `{ issue_number, html_url }`.
- The modal closes; the new Issue appears in the **OPEN** list within ~2 seconds (SSR-seeded list refreshes via the broadcast/refresh hook).
- Open the new Issue on github.com (via the returned `html_url`). The Issue header shows the title `UAT scenario 1: smoke test`.
- The Issue body begins with YAML frontmatter containing `context_files:` listing `docs/uat-1.md` AND `estimated_time:` with `manual: { value: 4, unit: hours }` (serialized by `lib/inbox/frontmatter.ts` with `lineWidth: 0`), followed by the body text `test body` below the closing `---`.
- Issue **author** = operator's GitHub login (NOT `teamsync-app[bot]`) — Issues are created under the user's OAuth identity, not the App identity (LM8 user-attribution).

**Pass/Fail:** [ ] PASS  [ ] FAIL
**Notes:**

---

### Scenario 2: List + filter open vs closed

**Requirement coverage:** INBOX-01

**Pre-conditions:** Scenario 1 completed (at least one open Issue exists).

**Steps:**
1. On the INBOX tab, confirm the **OPEN** sub-tab is active.
2. Observe the issue list.
3. Switch to the **CLOSED** sub-tab.
4. Switch to the **ASSIGNED TO ME** sub-tab.

**Expected outcome:**
- **OPEN** list shows ≥ 1 item, including the `UAT scenario 1: smoke test` Issue, each card showing status badge, assignee avatars (if any), labels (if any), and a relative-time stamp.
- **CLOSED** list shows older closed issues OR the empty-state text `No open issues` / a "no closed issues" empty state if none exist yet in the repo.
- **ASSIGNED TO ME** filters the open list client-side to issues whose assignee login matches the operator's GitHub login. If Scenario 1's Issue is not self-assigned, it will not appear here — that is correct behavior.
- Switching sub-tabs swaps only the list region; no full-page reload; no console errors.

**Pass/Fail:** [ ] PASS  [ ] FAIL
**Notes:**

---

### Scenario 3: Close Issue with actual_time pre-fill

**Requirement coverage:** INBOX-08

**Pre-conditions:** Scenario 1 completed; the issue is open and visible in the OPEN list.

**Steps:**
1. Click the Scenario-1 issue card to open `InboxItemDetail`.
2. Click **CLOSE** (or "CLOSE ISSUE").
3. Observe the close modal's **actual_time** field pre-fill.

**Expected outcome:**
- The actual_time field is **pre-populated** with a value approximately equal to `now − issue.created_at`, rounded to 1 decimal place and expressed in hours (e.g. if Scenario 1 ran ~15 minutes ago, the pre-fill ≈ `0.2`–`0.3` hours). This is a soft default — it does NOT block closure.
- The operator can **clear** the field and still submit; closure proceeds either way (INBOX-08: optional + soft default).
- After submit: the issue moves out of the OPEN list; on github.com the issue state is **closed**.
- On github.com the frontmatter retains the original `context_files` and `estimated_time` keys, PLUS a new `actual_time` key (if the operator accepted the pre-fill) OR no `actual_time` key (if the operator cleared it) — the close merge preserves existing frontmatter keys (`updateIssue` reconstructs via `serializeFrontmatter` before merging).

**Pass/Fail:** [ ] PASS  [ ] FAIL
**Notes:**

---

### Scenario 4: Reopen a closed Issue

**Requirement coverage:** INBOX-01, INBOX-08

**Pre-conditions:** Scenario 3 completed (the Scenario-1 issue is now closed).

**Steps:**
1. On the INBOX tab, switch to the **CLOSED** sub-tab.
2. Click the now-closed `UAT scenario 1` issue to open its detail view.
3. Click **REOPEN**.
4. Switch back to the **OPEN** sub-tab.

**Expected outcome:**
- The PATCH to `/api/projects/{id}/inbox/{issueNumber}` with `state: open` returns **200**.
- On github.com the issue state returns to **open**, and an `inbox_item_reopened` audit row is emitted server-side.
- The issue reappears in the **OPEN** list and is gone from **CLOSED**.
- Frontmatter is unchanged by the reopen (no keys dropped).

**Pass/Fail:** [ ] PASS  [ ] FAIL
**Notes:**

---

### Scenario 5: Sub-issue link + rollup with override

**Requirement coverage:** INBOX-05

> **KNOWN STUB (per 17-05-SUMMARY).** The rollup **badge state + stale-warning UI**
> are fully functional and tested. However, the **pin/reset write-back PATCH**
> (persisting a manual pin or "reset to auto-sum" back to the parent's
> frontmatter) is a thin display-only no-op in v2.1.1 — `onResetToAuto` /
> `onPinManual` re-emit the current estimate locally without a server round-trip.
> So: the badge transitions and the warning toast described below MUST appear
> (that is the INBOX-05 deliverable). If the **persisted** pin value does not
> survive a full page reload from github.com, that is the documented follow-up,
> **NOT a Scenario-5 FAIL** — note it in Notes and continue.

**Pre-conditions:** App has Issues RW; operator on the INBOX tab of a linked project.

**Steps:**
1. Create 2 new child Issues, each with `estimated_time.manual: { value: 2, unit: hours }` (use NEW ISSUE twice, as in Scenario 1).
2. Create a parent Issue.
3. Link both children to the parent — via the SubIssueRollup UI if it exposes a link control, OR via github.com's native sub-issues interface (Issue → "Create sub-issue" / "Add existing").
4. Reload the parent Issue in team-sync (open it on the INBOX tab).
5. Observe the rollup display + badge.
6. Manually pin the parent to `{ value: 10, unit: hours }` via the rollup control.
7. Add a 3rd child (2 hours) to the parent and observe the warning.
8. Click **Reset to auto-sum**.

**Expected outcome:**
- After step 5: the parent's rollup display shows the summed value **`4 hours`** with the badge **`AUTO-SUMMED`** (muted styling).
- After step 6: the badge changes to **`MANUALLY PINNED`** (accent styling) and the displayed value is `10 hours`.
- After step 7: a stale-warning appears reading **`Sub-issues changed — rollup may be stale`** with a **`Reset to auto-sum`** action (D-PP-05).
- After step 8: the badge reverts to **`AUTO-SUMMED`** and the value updates to **`6 hours`** (2+2+2). (Persisted-pin survival across a github.com round-trip is the documented stub — see the KNOWN STUB note.)

**Pass/Fail:** [ ] PASS  [ ] FAIL
**Notes:**

---

### Scenario 6: Sub-issue depth-3 rejection

**Requirement coverage:** INBOX-05

**Pre-conditions:** Two linked levels already exist (A is parent of B from Scenario 5, or set up a fresh A→B link).

**Steps:**
1. Establish a 2-level chain: A (parent) → B (child).
2. Link B → C (so C is a grandchild — this is the depth-2 cap, still allowed).
3. Attempt to link C → D (a 3rd level / depth-3). Use the team-sync UI if it exposes nested linking, OR issue a direct `POST /api/projects/{id}/inbox/{C}/sub-issues` with `child_issue_id` = D's numeric GitHub id.

**Expected outcome:**
- The depth-3 link attempt **fails** with a user-visible error. The API returns **422** with body `{ error: 'depth_exceeded' }` (the lib-gate's `DepthExceededError` runs a `GET /parent` pre-flight and throws BEFORE any mutation — LM10).
- The error message surfaces a "depth" / "max 2" notion to the operator.
- Verify on github.com that **D has no parent** — the depth-3 link was NOT persisted.
- Note: the link uses the numeric GitHub **Issue id** (`sub_issue_id`), not the issue number — if a direct API call is used, pass D's numeric id.

**Pass/Fail:** [ ] PASS  [ ] FAIL
**Notes:**

---

### Scenario 7: Context file attach + detach

**Requirement coverage:** INBOX-03

> **KNOWN STUB (per 17-05-SUMMARY).** In the project-detail `InboxItemDetail`
> sidebar, context-file **+ATTACH** is display-thin in v2.1.1 — the attach/detach
> **API routes exist and work** (`POST`/`DELETE /api/projects/{id}/inbox/{n}/context-files`,
> shipped in 17-03), but the detail-view inline attach button may not be fully
> wired to them; listing + linking-out works today. If the in-app ATTACH button
> is not wired, exercise attach/detach via the API (or via editing the Issue
> frontmatter on github.com) to verify the round-trip, and note the UI-wiring gap
> in Notes — that is the documented follow-up, NOT a Scenario-7 FAIL.

**Pre-conditions:** Scenario 1's Issue exists (its frontmatter already lists `docs/uat-1.md`).

**Steps:**
1. Open the Scenario-1 issue's detail view.
2. Attach a context file at path `docs/uat-6.md` — via the in-app ATTACH control if wired, otherwise via `POST /api/projects/{id}/inbox/{issueNumber}/context-files` with `{ "path": "docs/uat-6.md" }`.
3. Reload the issue (re-open it / refresh).
4. Detach `docs/uat-1.md` — via the in-app DETACH control if present, otherwise via `DELETE …/context-files?path=docs/uat-1.md`.
5. Reload the issue again.

**Expected outcome:**
- After step 3: the sidebar lists `docs/uat-6.md`; on github.com the Issue frontmatter `context_files` now contains BOTH `docs/uat-1.md` AND `docs/uat-6.md` (Set-dedupe on add).
- After step 5: only `docs/uat-6.md` remains in the frontmatter `context_files` array (filter on remove); `docs/uat-1.md` is gone.
- A path containing `..` is rejected (the route's zod regex `^[a-zA-Z0-9_\-./]+$` plus explicit `..`-segment rejection guards traversal) — optionally try `POST` with `{ "path": "../secret.md" }` and confirm a 4xx rejection.
- The attach/detach emits `context_file_attached` / `context_file_detached` audit rows.

**Pass/Fail:** [ ] PASS  [ ] FAIL
**Notes:**

---

### Scenario 8: v1 NotificationList preservation (LM6)

**Requirement coverage:** INBOX-06

**Pre-conditions:** Operator signed in.

**Steps:**
1. Navigate to the `/inbox` page.
2. Observe the page layout top-to-bottom.

**Expected outcome:**
- In this order, top-to-bottom (the three surfaces are wrapped in a `space-y-6` container):
  1. `<h1>Inbox</h1>` heading.
  2. The "Issues assigned to me" section (the new `CrossProjectInbox` — verified in Scenario 9).
  3. The original v1 **`NotificationList`** with its **ALL / UNREAD / MENTIONS / DISMISSED** tab bar, rendering exactly as it did before Phase 17.
- The v1 `NotificationList` is **byte-for-byte unchanged** (Phase 17 only inserted the CrossProjectInbox section between the h1 and NotificationList; the `<NotificationList accountId={accountId} />` line and its import were preserved). Notifications render, tabs switch, dismiss/mark-read all behave as in v1 — **no regression**.

**Pass/Fail:** [ ] PASS  [ ] FAIL
**Notes:**

---

### Scenario 9: Cross-project My Inbox via Search API

**Requirement coverage:** INBOX-02

**Pre-conditions:**
- Operator has at least 2 linked v2 projects with different repos.
- Operator is assignee on at least 1 open Issue in each repo (self-assign Scenario 1 / 5 issues, OR create dummy issues on github.com and assign to the operator).

**Steps:**
1. Navigate to `/inbox`.
2. Observe the **CrossProjectInbox** ("Issues assigned to me") section.
3. Click an Issue title.

**Expected outcome:**
- The section fetches `/api/inbox/search` (backed by the GitHub Search API query `is:open is:issue assignee:@me`, 5-min cache, per_page=100).
- Open Issues assigned to the operator are listed, **grouped by `owner/repo`** heading; each row shows the title as a link, labels, and a relative-time stamp. The Issue **body is never rendered** in the cross-project list (only title + link — T-17-21).
- Clicking a title opens the GitHub URL (`html_url`) in a **new tab** (`target="_blank" rel="noopener noreferrer"`).
- If the operator has > 100 assigned Issues across all repos, the truncation notice **`Showing newest 100 of {N}. Filter by repo to refine.`** is visible (D-PP-01 / LM7 — the search is hard-capped at page 1).
- If no issues are assigned: empty-state text `No issues assigned to you`.
- On a 401 (expired token): a `session_expired` state with a Retry button; on other errors a `load_failed` state with Retry.

**Pass/Fail:** [ ] PASS  [ ] FAIL
**Notes:**

---

### Scenario 10: TabBar augment-not-replace (LM5)

**Requirement coverage:** INBOX-01

**Pre-conditions:** Operator viewing a v2 project detail page.

**Steps:**
1. On the v2 project detail page, observe the chrome elements above/around the TabBar.
2. Click through each tab and confirm only the body region swaps.

**Expected outcome:**
- ALL of the following chrome elements still render and were NOT removed by Phase 17 (they live ABOVE the TabBar):
  - **BACK** breadcrumb ("← Back to Projects")
  - Project name + description
  - **EDIT** button
  - **DELETE** button
  - **FOLLOW** button
  - **TODAY** indicator
  - Contributor avatars / contributor count
  - **ACTIVITY** heartbeat row (HeartbeatGraph)
- The **TASKS** section (TodoSection) still renders BELOW the TabBar and its unsaved-changes nav guard still works (a tab switch must NOT unmount TASKS).
- The TabBar shows **5 tabs** in order: **OVERVIEW, REPO, THREADS, INBOX, ACTIVITY**.
- Switching tabs swaps ONLY the body region — all chrome above and TASKS below remain in place; no full re-mount of the tab row; no console errors.

**Pass/Fail:** [ ] PASS  [ ] FAIL
**Notes:**

---

### Scenario 11: TOC navigator desktop + mobile

**Requirement coverage:** INBOX-01

**Pre-conditions:** Operator viewing a v2 project detail page.

**Steps:**
1. **Desktop:** resize the browser to ≥ 1024px wide. Observe the right-side sticky sidebar. Click a TOC entry.
2. **Mobile:** resize the browser to < 1024px (or use device-emulation). Observe the navigator above the TabBar. Select an entry from it.

**Expected outcome:**
- **Desktop (≥1024px):** a sticky right-side `<aside>` navigator (`ProjectTOC`) shows 5 entries (OVERVIEW / REPO / THREADS / INBOX / ACTIVITY). Clicking an entry updates the TabBar's active tab to match, and the active entry highlight in the TOC updates too (`activeId` mirrors `activeTab`; active color `#EFECE7`, inactive `#A39C8F`).
- **Mobile (<1024px):** a `<select>` dropdown renders ABOVE the TabBar with the same 5 entries; selecting an entry updates the active tab. Only ONE of `<select>`/`<nav>` is in the DOM at a time (the component returns early per breakpoint).
- Both modes work; active highlight stays in lockstep with the TabBar; **no console errors** on resize or selection.

**Pass/Fail:** [ ] PASS  [ ] FAIL
**Notes:**

---

### Scenario 12: Notification polling page-view-only

**Requirement coverage:** INBOX-06

**Pre-conditions:** DevTools open, Network tab filtered on `notifications/poll`.

**Steps:**
1. Open DevTools → Network tab → filter on `/api/notifications/poll`.
2. Navigate to `/inbox`. Wait up to 60 seconds. Observe network requests.
3. Navigate to a non-inbox page (e.g. `/projects`). Observe.
4. Return to `/inbox`; switch the browser tab away (lose visibility). Observe.
5. Bring the tab back to focus. Observe.

**Expected outcome:**
- Step 2: at least 1 GET to `/api/notifications/poll` fires (immediate fetch on mount, then a chained-setTimeout cadence driven by the server-advertised `poll_interval_seconds`, default 60). 304 responses (`source: 'cache_304'`) cost no rate limit (If-Modified-Since).
- Step 3: polling **stops** on the non-inbox page within the next interval (the hook is gated by an `enabled` flag tied to the inbox surface — D-PP-03).
- Step 4: when the tab loses visibility (`document.visibilityState !== 'visible'`), polling **pauses** (the chained timer is torn down on `visibilitychange`).
- Step 5: bringing the tab back to focus **resumes** polling (visibilitychange re-arms).
- A 429 (rate-limited) response skips exactly one cycle, not a tight retry loop.

**Pass/Fail:** [ ] PASS  [ ] FAIL
**Notes:**

---

### Scenario 13: permission_mode field present but UI hidden

**Requirement coverage:** INBOX-07

**Pre-conditions:** Operator has the project edit/settings modal OR `mongosh` / Compass access to the production DB.

**Steps:**
1. Open a v2 project's settings / edit modal (if one exists), OR query the production DB directly:
   ```javascript
   db.projects.findOne({ /* the test project, e.g. by title or _id */ }, { inbox_permission_mode: 1, title: 1 })
   ```
2. Search the entire v2.1.1 UI for any permission-mode toggle (project settings, inbox panel, anywhere).

**Expected outcome:**
- The `inbox_permission_mode` field **exists** on the Project document with value **`'github_default'`** (the Mongoose default — existing pre-Phase-17 docs also read back as `'github_default'` without backfill, per LM3).
- There is **NO UI toggle** for permission mode anywhere in v2.1.1 — the `'project_lead_only'` and `'rbac'` modes are schema-scaffolded but the override UI is intentionally hidden (deferred to v2.2.X per INBOX-07 / CONTEXT Area #7).
- Schema scaffolding present, no UI surface — that is the correct, expected state.

**Pass/Fail:** [ ] PASS  [ ] FAIL
**Notes:**

---

## Sign-off

- **All scenarios PASS:** [ ] yes  /  [ ] no
- **If any FAIL:** list scenario numbers + filed follow-up todos in `.planning/todos/pending/`:
  - __________________________________________
- **Operator signature:** ________________________
- **Date:** ________________________
- **Approved for ship:** [ ] yes  /  [ ] no

---

## Final summary

After all 13 scenarios complete, fill in this section:

- **Total scenarios:** ___ / 13 PASS
- **Operator:** ___ (name + GitHub handle)
- **Date completed:** ___ (YYYY-MM-DD)
- **Environment:** ___ (production App Runner — https://<apprunner-id>.us-east-1.awsapprunner.com)
- **Deploy SHA / image digest tested:** ___
- **Image rebuilt + pushed before testing (LM2):** ___ (yes / no — must be yes)

**status: pending**

Replace the line above with `status: passed` if all 13 scenarios pass. If any
fail, set `status: failed`, list each failing scenario below (scenario number,
which INBOX-XX requirement was violated, step-by-step reproduction, recommended
fix), and re-run `/gsd:plan-phase 17 --gaps` for gap-closure planning.

---

## Phase 17 completion gate

Phase 17 is complete — and PC-03 Inbox Foundation is shippable — **only** when
all 13 scenarios above pass and this file is updated to `status: passed`. The
`/gsd:verify-work 17` gate cannot complete until this runbook walkthrough is
recorded here. Any FAIL routes to `/gsd:plan-phase 17 --gaps`.
