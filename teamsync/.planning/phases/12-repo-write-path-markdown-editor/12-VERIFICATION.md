# Phase 12 Manual UAT — {DATE}

**Status:** PENDING — awaiting human verifier
**Plan reference:** [12-06-PLAN.md](./12-06-PLAN.md) Task T4 (`autonomous: false`)
**Phase gate:** Phase 12 is NOT complete until all 8 core scenarios PASS. Bonus
digest scenarios (9, 10) are optional during this window — if cron timing
doesn't permit, they will be verified during Phase 12 deploy verification.

This file is the human-driven UAT scaffold for Phase 12. The autonomous portion
of Plan 12-06 (T1-T3 — page wiring + BroadcastChannel extension) shipped in
commits `54c71e8` (T3 useRepoRefresh), `e141bb4` (T2 CodeFileTree), `d18f9ad`
(T1 ProjectRepoView). T4 is a human gate: the verifier walks through the 8
core acceptance scenarios on a real linked GitHub repo and fills in the
**PASS / FAIL** + **Notes** columns. File an issue + follow-up plan for any
**FAIL**.

---

## Pre-conditions

The verifier must satisfy ALL the pre-conditions below before starting the
scenarios:

1. **Phase 10 + Phase 11 have shipped** — OAuth + structure routes + v2-mode
   ProjectRepoView are live; verifier's Phase 11 UAT (Scenarios 1-9) has
   completed at least once on the test repos.
2. **Plans 12-01 through 12-06 have shipped** — write-route handlers, digest
   git client, write-path components, page wiring, BroadcastChannel
   extension are all landed.
3. **Verifier is signed in via GitHub OAuth** on the dev or staging
   environment used for UAT.
4. **Verifier has THREE linked GitHub test repos:**
   - **Repo W (write-test, coding profile):** populated `coding` scaffold —
     `README.md`, `docs/architecture.md`, `docs/development.md`, `src/<one
     or more files>`, `tests/<one or more files>`. **Verifier has push
     access** (collaborator or owner).
   - **Repo R (read-only, coding profile):** same scaffold; **verifier has
     READ-ONLY access** (e.g. a public repo owned by a different account
     where the verifier is NOT a collaborator).
   - **Repo P (branch-protected, coding profile):** same scaffold; verifier
     has push access BUT the `main` branch has GitHub branch protection
     enabled with "Require a pull request before merging" turned on.
5. **Two browser tabs open** to Repo W's project page (for the cross-tab
   BroadcastChannel scenarios in 1 and parts of 5/6/7).
6. **(Optional but recommended)** A separate tool to push commits directly
   to GitHub (GitHub web editor, `gh api`, or a local clone with `git
   push`) — required to exercise Scenario 2 (auto-merge clean) and
   Scenario 3 (text conflicts).

**Tools the verifier will need access to:**
- `mongosh` (or MongoDB Compass / equivalent) for the `db.auditlogs.*`
  assertions in every scenario.
- Browser DevTools (Network tab) for inspecting the `/api/projects/*/repo/
  file/write` PUT/POST/PATCH/DELETE responses + Console for any
  BroadcastChannel debug logs.
- GitHub web UI for verifying commit landing + Contents-API commit messages
  + bot signature confirmation.

---

## Verdict table

Fill in **PASS** or **FAIL** for each row. If FAIL, summarize the failure in
the Notes column and file an issue + follow-up plan referencing this row.

| Scenario | Description                                                        | PASS / FAIL | Notes |
|----------|--------------------------------------------------------------------|-------------|-------|
| 1        | Save success (D-01, D-02, D-04)                                    | PENDING     |       |
| 2        | Save with auto-pull-merge clean (D-06, D-07, D-08)                 | PENDING     |       |
| 3        | Save with text conflicts (D-09 conflict-markers UX)                | PENDING     |       |
| 4        | Save with markers still present → 422 reject (D-09)                | PENDING     |       |
| 5        | New file create (D-16)                                             | PENDING     |       |
| 6        | Rename (D-17)                                                      | PENDING     |       |
| 7        | Delete (D-17)                                                      | PENDING     |       |
| 8a       | Permission denied — read-only repo (D-15)                          | PENDING     |       |
| 8b       | Permission denied — branch-protected (D-15)                        | PENDING     |       |
| 9 (bonus)| Digest commit success (D-18..D-21)                                 | OPTIONAL    |       |
| 10 (bonus)| Digest zero-activity skip (D-19)                                  | OPTIONAL    |       |

---

## Scenario details

### Scenario 1 — Save success

**Covers:** D-01 (Save & push button), D-02 (auto-generated commit message),
D-04 (cross-tab BroadcastChannel self_pushed + Updated toast).

**Setup:**
- Open Repo W's project page (`/projects/{id}`) in Tab A.
- Open the SAME page in Tab B (different browser tab).
- In Tab A, expand the `docs/` section. Confirm the `[+ New file]` button
  is visible to the right of the section header (Scenario 5 covers this
  control directly; here it should just be present as a permissions
  smoke-test).

**Action:**
1. In Tab A, click `[Edit]` next to `docs/architecture.md` (the Edit
   button appears on hover or when the row is selected; canPush=true).
2. Verify the read-only viewer is replaced by the writable
   `CodeFileEditor` surface (file path shown in the toolbar; `[Save &
   push]` button visible but disabled until isDirty).
3. Type a small change (e.g. add a single line at the bottom).
4. Verify `[Save & push]` becomes enabled (isDirty=true).
5. Click `[Save & push]`.

**Expected:**
- The button transitions to "Saving…" while the PUT is in-flight.
- On 200: `SavedToast` appears top-right with "Saved to {owner}/{name}"
  + "View commit →" link. Editor stays mounted; isDirty=false; cursor
  position preserved.
- Clicking "View commit →" opens the GitHub commit page in a new tab.
- The GitHub commit message is exactly:
  `docs(docs/architecture.md): update via team-sync`.
- In Tab B (the sibling tab), the **Updated toast** appears within a
  fraction of a second of the save completing in Tab A (this exercises
  the BroadcastChannel `self_pushed` event added by Plan 12-06 T3).
- In Tab A (the originating tab), the Updated toast does NOT appear
  (same-tab is naturally suppressed by browser BroadcastChannel
  semantics — RESEARCH Q13).

**Evidence to capture:**
- Screenshot of the SavedToast in Tab A.
- Screenshot of the Updated toast in Tab B (same screen, both tabs side
  by side if possible).
- URL of the new commit on GitHub.
- mongo query result:
  ```
  db.auditlogs.find(
    { action: 'git_commit_pushed', repo_owner: '<W-owner>', repo_name: '<W-repo>' }
  ).sort({createdAt:-1}).limit(1)
  ```
  Should show **exactly one** new row with `path: 'docs/architecture.md'`
  and the freshly-created blob sha.

---

### Scenario 2 — Save with auto-pull-merge clean

**Covers:** D-06 (RemoteDivergedModal), D-07 (merge-and-save action),
D-08 (bot-authored merge commit), RESEARCH Q5 (three-way merge via
node-diff3).

**Setup:**
- Same as Scenario 1, single tab is fine.
- Open `docs/architecture.md` in the editor; make a small local edit at
  the TOP of the file (e.g. change the first line). **Do not save yet.**

**Action:**
1. In a separate window/terminal (GitHub web editor, `gh api`, or local
   git clone), push a different change to `docs/architecture.md` —
   modify a different line (e.g. the BOTTOM of the file). Commit
   directly to `main`.
2. Back in team-sync, click `[Save & push]`.

**Expected:**
- `RemoteDivergedModal` opens. Copy reads (paraphrased):
  "Remote has new changes since you started editing. Merge them with
  your local changes and save?"
- Three buttons visible: `[Merge and save]`, `[Save as new file...]`,
  `[Cancel]`.
- Click `[Merge and save]`.
- After in-flight UI clears: `SavedToast` appears.
- On GitHub the branch now has **TWO new commits** after the verifier's
  baseline:
  1. **User CONTENT commit** authored by the verifier's GitHub identity,
     containing the merged file content (both their TOP-line change AND
     the remote BOTTOM-line change).
  2. **Bot MERGE commit** authored by the team-sync App identity, with
     message `Merge remote changes via team-sync auto-resolve` and
     signed by the App's GPG key.

**Evidence to capture:**
- Screenshot of the RemoteDivergedModal.
- URLs of BOTH new commits on GitHub.
- Screenshot or text of GitHub's commit-signature verification for the
  bot commit (the "Verified" badge with App identity).
- mongo query result:
  ```
  db.auditlogs.find(
    { action: 'merge_resolved_via_autopull', repo_owner: '<W-owner>' }
  ).sort({createdAt:-1}).limit(1)
  ```
  Should show one row with `merge_sha` populated.

---

### Scenario 3 — Save with text conflicts

**Covers:** D-09 (text-conflict marker UX + cm-conflict-marker
highlighting), RESEARCH Q5 (node-diff3 conflict surfaces).

**Setup:**
- Same general setup as Scenario 2 but with **overlapping** edits.

**Action:**
1. Open `docs/architecture.md` in the editor. Type a change on, say,
   line 5 — replacing existing text on that line with new text. Do not
   save.
2. In a separate window, push a DIFFERENT change on the SAME line 5
   directly via GitHub.
3. Back in team-sync, click `[Save & push]` → `RemoteDivergedModal` →
   `[Merge and save]`.

**Expected:**
- The save FAILS to produce a clean merge.
- The editor's content is REPLACED with the merged buffer that contains
  the conflict markers:
  ```
  <<<<<<< local
  <verifier's local-line change>
  =======
  <remote's line change>
  >>>>>>> remote
  ```
- Conflict regions are visually highlighted with a red background
  (cm-conflict-marker CSS class from the conflictMarkerDecorations
  extension).
- A persistent error banner is visible above the editor:
  "Auto-merge produced text conflicts — resolve the markers, then save
  again." (or substantially similar copy).
- `isDirty` is true (the editor's buffer is now dirty with the
  marker-annotated content).
- NO new commits land on GitHub yet — the conflict is local-only.

**Evidence to capture:**
- Screenshot of the editor showing the conflict markers + highlighting.
- Screenshot of the inline error banner.
- mongo query result:
  ```
  db.auditlogs.find(
    { action: 'text_conflict_unresolved', repo_owner: '<W-owner>' }
  ).sort({createdAt:-1}).limit(1)
  ```
  Should show one row with `conflict_count` populated (likely 1 for a
  single-line overlap).

---

### Scenario 4 — Save with markers still present → 422 reject

**Covers:** D-09 (server-side and/or client-side conflict-marker guard).

**Setup:**
- Continue directly from Scenario 3 (editor still has conflict markers).
- DO NOT resolve the markers.

**Action:**
1. Click `[Save & push]`.

**Expected:**
- Either (a) client-side pre-flight catches the markers and shows an
  inline error WITHOUT a network call, OR (b) a 422 response from the
  server with the error body `{error: 'conflict_markers_present',
  line: N}`.
- Inline error: `Conflict markers detected on line N. Resolve before
  saving.`
- NO new commit lands on GitHub.
- NO new `text_conflict_unresolved` audit row is emitted (the 422 path
  is a pre-flight reject, not a fresh merge attempt).

**Evidence to capture:**
- Screenshot of the inline 422 error banner (with the line number).
- DevTools Network tab screenshot showing the request was either NOT
  sent OR returned 422. Note which it was — the design admits either
  surface (client pre-flight or server fallback).
- `db.auditlogs.find({ action: 'text_conflict_unresolved' ... })`
  count should be UNCHANGED from end of Scenario 3.

---

### Scenario 5 — New file create

**Covers:** D-16 (per-section [+ New file] button + NewFileModal +
filename validation).

**Setup:**
- Open Repo W's project page in Tab A.
- Tab B open (cross-tab refresh check).
- Section: `docs/` (or any non-overview section with canPush=true).

**Action:**
1. Confirm the `[+ New file]` button is visible to the right of the
   `Docs` section header. Click it.
2. The NewFileModal opens. Header reads "New file in docs/".
3. Type `test-newfile` (no extension) in the input.
4. Verify the preview line below reads:
   `Will be created as: docs/test-newfile.md`.
5. Click `[Create]`.
6. The modal closes; `CodeFileEditor` opens at the top of the page
   with an empty buffer. The toolbar shows `docs/test-newfile.md`.
7. Type some markdown content (e.g. `# Hello\n\nFirst draft.`).
8. Click `[Save & push]`.

**Expected:**
- On 200: SavedToast appears.
- GitHub commit lands at `docs/test-newfile.md` with message:
  `docs(docs/test-newfile.md): create via team-sync`.
- After a section refetch (manual refresh or natural reload),
  `docs/test-newfile.md` appears in the section's docs accordion.
- In Tab B: the Updated toast appears (BroadcastChannel self_pushed
  cross-tab UX).

**Negative cases to spot-check during the modal session:**
- Empty input → `[Create]` shows inline error "Filename is required".
- Input with `/` (e.g. `subfolder/foo.md`) → "Filename cannot contain
  path separators".
- Duplicate name (e.g. typing `architecture.md`) → "A file with this
  name already exists in docs/".

**Evidence to capture:**
- Screenshot of the NewFileModal with the preview line.
- URL of the new commit on GitHub showing the create-via-team-sync
  message.
- mongo query result for the new `git_commit_pushed` row with the new
  path.

---

### Scenario 6 — Rename

**Covers:** D-17 (right-click FileContextMenu + RenameFileModal),
RESEARCH Q12 (rename = delete-then-create at the GitHub API level but
ONE logical audit entry).

**Setup:**
- Repo W open; canPush=true.
- File to rename: `docs/test-newfile.md` (created in Scenario 5; if
  Scenario 5 was skipped, use any existing file in a non-overview
  section).

**Action:**
1. Right-click the `test-newfile.md` row in the section's file list
   (or in the CodeFileTree for code sections).
2. `FileContextMenu` opens at the mouse position with two items:
   `Rename...` and `Delete`.
3. Click `Rename...`.
4. `RenameFileModal` opens with the current filename pre-filled
   (`test-newfile.md`).
5. Change to `test-renamed.md` and click `[Rename]`.

**Expected:**
- After the in-flight UI clears, the file disappears from the section's
  list at the old path AND reappears at the new path (after a refetch
  triggered by the parent's onFileChanged callback).
- On GitHub: TWO commits land in the rename window:
  1. A CREATE commit at `docs/test-renamed.md` with the existing content.
  2. A DELETE commit at `docs/test-newfile.md`.
- The team-sync AuditLog has **exactly ONE** entry of action
  `git_commit_pushed` (or the rename-specific action if Plan 12-02
  emitted a distinct one — verifier should confirm against the
  AuditLog enum from Plan 11-01 + 12-02). NOT one `git_commit_pushed` +
  one `git_file_deleted` — Plan 12-02 D-NEW-12-A specifies the rename
  collapses to ONE audit row.

**Evidence to capture:**
- Screenshot of the FileContextMenu open at the mouse coords.
- Screenshot of the RenameFileModal with the current filename pre-
  filled.
- URLs of BOTH GitHub commits.
- mongo query for AuditLog entries within the rename timestamp window
  showing the **collapsed-to-one** invariant:
  ```
  db.auditlogs.find(
    {
      repo_owner: '<W-owner>',
      repo_name: '<W-repo>',
      createdAt: { $gt: ISODate('<start>'), $lt: ISODate('<end>') }
    }
  )
  ```

---

### Scenario 7 — Delete

**Covers:** D-17 (right-click → Delete with non-optimistic UI + double
confirmation).

**Setup:**
- Repo W open; canPush=true.
- File to delete: `docs/test-renamed.md` (the rename result from
  Scenario 6).

**Action:**
1. Right-click the `test-renamed.md` row → FileContextMenu opens.
2. Click `Delete`.
3. The context menu transitions to a secondary confirmation panel with
   the copy: "Delete test-renamed.md? This will commit the deletion to
   the repo." and `[Cancel]` / `[Confirm delete]` buttons.
4. Click `[Confirm delete]`.

**Expected:**
- While the DELETE request is in flight: the button reads "Deleting…",
  Cancel is disabled, and the menu cannot be dismissed by click-outside
  / Esc.
- On 200: the file disappears from the section's file list (the parent's
  onFileChanged refetches /structure). The disappearance is **NOT**
  optimistic — it happens only AFTER the server confirms 200 (D-17
  explicit choice).
- GitHub commit lands at `docs/test-renamed.md` with deletion semantics
  and commit message: `docs(docs/test-renamed.md): delete via team-sync`.
- Audit row of action `git_file_deleted` (per the Phase 11 + 12 AuditLog
  enum) lands in mongo.

**Evidence to capture:**
- Screenshot of the secondary confirmation panel inside the
  FileContextMenu.
- URL of the GitHub deletion commit.
- mongo query result for the `git_file_deleted` row.

---

### Scenario 8a — Permission denied (read-only repo)

**Covers:** D-15 read-only branch (`canPush=false`).

**Setup:**
- Open Repo R's project page. Repo R is the read-only test repo from
  pre-conditions (verifier does NOT have write access).

**Action:**
1. Try to find the `[+ New file]` button next to any section header.
2. Hover over any file row in the file list.
3. Click on a file to open it.

**Expected:**
- **NO `[+ New file]` button** is visible on any section header. The
  section headers render exactly as Phase 11 did (name only).
- **NO `[Edit]` button** appears on any file row on hover.
- Clicking a file row opens the read-only CodeMirror viewer (Phase 11
  behavior).
- If the verifier deliberately opens the editor by some other path
  (e.g. constructing the URL directly — not currently supported as a
  test surface in v2.0, so this sub-step may not apply): the editor
  renders in READ-ONLY mode with a banner reading:
  > You have read-only access to this repo. Ask the project owner to
  > add you on GitHub →

**Evidence to capture:**
- Screenshot of Repo R's project page showing section headers WITHOUT
  the [+ New file] button.
- Screenshot of a hovered file row showing NO [Edit] button.
- DevTools Network tab: `/api/projects/{id}/repo/permissions` response
  shows `{canPush: false, branchProtected: ...}`.

---

### Scenario 8b — Permission denied (branch-protected)

**Covers:** D-15 branch-protected branch (`canPush=true` but
`branchProtected=true`).

**Setup:**
- Open Repo P's project page. Repo P has push access AND
  `main` branch protection requiring a PR.

**Action:**
1. Find a file to edit (e.g. `docs/architecture.md`).
2. Click `[Edit]`.

**Expected:**
- The editor opens in NORMAL (writable) mode — the user CAN type.
- The toolbar's `[Save & push]` button is REPLACED by `[Submit via PR →]`.
- Click `[Submit via PR →]`. A new tab opens to GitHub's web-editor
  URL for the file:
  `https://github.com/{owner}/{repo}/edit/{branch}/{path}`
  (per RESEARCH Q7 — the v2.0 PR-required workaround is a GitHub
  web-editor redirect; team-sync-native PR flow is deferred to v2.X).
- NO direct save happens through team-sync.

**Evidence to capture:**
- Screenshot of the editor toolbar showing `[Submit via PR →]` (not
  `[Save & push]`).
- Screenshot of the GitHub web-editor URL the link redirects to.
- DevTools Network tab: `/api/projects/{id}/repo/permissions` response
  shows `{canPush: true, branchProtected: true, requiredPrUrl: '...'}`.

---

### Scenario 9 (BONUS) — Digest commit success

**Covers:** D-18..D-21 (digest job email-then-commit ordering + bot
identity + per-day digest commit semantics).

**Coordination:** This scenario relies on the digest cron job firing
on a project that has non-empty `threadSummaries` for the previous
day. Two ways to exercise it:

- **Admin route (preferred if available):** POST to an admin route
  that triggers the digest manually for a specific project + date.
  Check for `code/src/app/api/admin/digest/route.ts` or similar.
- **Wait for nightly cron** at the configured digest time (verify the
  cron schedule in `code/src/jobs/digest-job.ts` or the equivalent
  Plan 12-05 module).

**Action:**
1. Ensure Repo W has `threadSummaries` for the previous day (create a
   thread in the project and let auto-summarize run, or seed directly
   in mongo).
2. Trigger the digest (admin route OR wait for cron).
3. Wait ~30 seconds for the commit step to complete after the email
   step.

**Expected:**
- An email lands in the verifier's inbox FIRST. Subject includes
  "Digest" or "team-sync update". Body lists the project updates from
  the previous day.
- AFTER the email, a commit lands at `digests/{YYYY-MM-DD}.md` on the
  default branch of Repo W, authored by the team-sync App identity
  (NOT the verifier's identity).
- Commit message: `digest({YYYY-MM-DD}): {N} project updates from
  {prev_date}` where N is the count of distinct projects with
  activity that day.
- The commit is signed by the App's GPG key (verifiable via the
  "Verified" badge on GitHub).

**Evidence to capture:**
- Screenshot of the email (with timestamp).
- URL of the digest commit on GitHub.
- Screenshot of the commit's "Verified" badge.
- mongo query result:
  ```
  db.auditlogs.find(
    { action: 'digest_committed' }
  ).sort({createdAt:-1}).limit(1)
  ```
  Showing `digest_project_count` populated and a `createdAt` AFTER the
  email send timestamp.

---

### Scenario 10 (BONUS) — Digest zero-activity skip

**Covers:** D-19 (digest emails always, but commits ONLY when
activity > 0).

**Action:**
1. Trigger the digest job on a day with ZERO activity (e.g. a freshly-
   seeded project with no threads / no thread summaries).

**Expected:**
- Email STILL sends. Body reads "No activity to report" or similar.
- NO commit lands on GitHub.
- AuditLog row:
  ```
  db.auditlogs.find(
    { action: 'digest_skipped_no_activity' }
  ).sort({createdAt:-1}).limit(1)
  ```
  Returns one row with `digest_skip_reason: 'zero_activity'`.

**Evidence to capture:**
- Email screenshot (the "no activity" body).
- GitHub repo's recent-commit list showing NO digest commit landed.
- mongo audit query result.

---

## Final summary

After all 8 core scenarios complete (and the 2 bonus scenarios, if
exercised), fill in this section:

- **Total core scenarios:** ___ / 8 PASS
- **Total bonus scenarios:** ___ / 2 PASS (or N/A)
- **Verifier:** ___ (name + GitHub handle)
- **Date completed:** ___ (YYYY-MM-DD)
- **Environment:** ___ (dev / staging / prod)

**status: pending**

Replace the line above with `status: passed` if all 8 core scenarios
pass, or `status: failed` if any fail. If `failed`, list each failing
scenario below with:
- The scenario number + sub-scenario letter.
- Which task plan's behavior failed (12-01 / 12-02 / 12-03 / 12-04 /
  12-05 / 12-06).
- Step-by-step reproduction.
- Recommended fix or escalation path.

---

## Phase 12 completion gate

Phase 12 is complete — and v2.0 PC-01 track (Phases 10 + 11 + 12) is
complete — **only** when all 8 core scenarios above pass and this file
is updated to `status: passed`. Bonus digest scenarios may be deferred
to deploy verification at the discretion of the verifier.
