# Phase 19 Manual UAT — 19-VERIFICATION.md

**Status:** PENDING — awaiting human operator
**Plan reference:** [19-06-PLAN.md](./19-06-PLAN.md) Task 1 (`autonomous: false`)
**Phase gate:** Phase 19 is NOT complete until all 12 scenarios below PASS and
this file is updated to `status: passed`. File any FAIL as a follow-up plan via
`/gsd:plan-phase 19 --gaps`, referencing the failed scenario number(s).

This file is the human-driven UAT runbook for Phase 19 (PC-06 Wikilinks +
Backlinks). The autonomous portion (Plans 19-01 through 19-05) shipped in commits
documented in each plan's `*-SUMMARY.md`:

- **Plan 19-01** — primitives: `parseWikilinks` tokenizer + `resolveWikilink`
  (filename-match) + `WikilinkIndex` model + `Project.obsidian_commit_mode` field
  + 3 AuditLog actions (`code/src/lib/wikilink/parse.ts`, `resolve.ts`,
  `code/src/models/WikilinkIndex.ts`; 16/16 lib tests).
- **Plan 19-02** — backlink engine: `buildIndex` (forward+reverse maps, per-entry
  sha incremental diff, ~12 MB oversized guard, `.obsidian/` + embed skip) +
  `ensureIndexFresh` (sha-validated, best-effort read-through) + `getBacklinks`
  (`code/src/lib/wikilink/index-builder.ts`, `index-cache.ts`; 15/15 lib tests).
- **Plan 19-03** — HTTP surface + read-path hook: `GET /wikilinks/backlinks`,
  `GET /wikilinks/resolve`, `POST /wikilinks/rebuild` (on a shared
  `validateProjectAndRepo` guard + `withFreshToken`-wrapped `getOrFetch` closures)
  + a best-effort `ensureIndexFresh` hook in `/repo/structure` + `/repo/refresh`.
- **Plan 19-04** — render integration: hand-rolled `remarkWikilink` transformer
  (code-fence-safe, `![[embed]]` left literal) + opt-in `MarkdownRenderer`
  `resolveWikilink` / `onWikilinkNavigate` props (default OFF — legacy render
  byte-identical) + `DisambiguationPicker` modal.
- **Plan 19-05** — user surfaces: `useWikilinkResolver` client hook (async
  `/resolve` bridged to a synchronous resolver) + `BacklinksPanel`
  ("Linked from N") + dual-syntax `ContextFilesPanel` + `ObsidianModeToggle` +
  `PATCH /obsidian-mode` (set mode) + `POST {action:'write_gitignore'}` (lazy
  opt-in `.gitignore` write) + `InboxItemDetail` AUGMENTED with both panels.

Plan 19-06 (this file) is the human gate: the operator walks all 12 scenarios on
the **live App Runner deploy** with a real GitHub repo containing the wikilink
fixture, then fills in the **Verdict** + **Notes** columns and signs off. File a
follow-up plan for any FAIL.

---

## Header — operator fills in before starting

| Field | Value |
|-------|-------|
| **Phase** | 19-pc06-wikilinks-backlinks |
| **Verification date** | __________ (YYYY-MM-DD) |
| **Operator** | __________ (typically `david@example.com`) |
| **Deploy SHA / image digest tested** | __________ (`docker images teamsync-app:latest` digest) |
| **Environment** | production App Runner — https://<apprunner-id>.us-east-1.awsapprunner.com |
| **Test GitHub repo (v2 project)** | __________ (a linked v2 project whose repo carries the wikilink fixture — see "Wikilink fixture" below) |

---

## Deploy path note (LM2 — Tier 0 manual `docker push`)

This environment is **Tier 0 manual deploy** — there is **no CI/CD tag-push
pipeline**. After Phase 19 merges to `main`, the operator MUST manually rebuild
the image and push it to ECR before any scenario below can be walked, otherwise
the live App Runner endpoint is still serving the pre-Phase-19 image and every
wikilink / backlink surface will be absent.

The build + push is a developer-machine step (NOT something the operator does in
the browser). It matches the Tier 0 workflow recorded in `STATE.md` for prior
phases:

1. From `code/`, build the production image:
   - `docker build -t teamsync-app:latest .`
2. Authenticate to ECR with the deploy profile (always pass `--profile`
   explicitly — never rely on default creds, which silently fall back to a legacy
   IAM user):
   - `aws ecr get-login-password --profile <aws-profile> --region us-east-1 | docker login --username AWS --password-stdin <aws-account-id>.dkr.ecr.us-east-1.amazonaws.com`
3. Tag + push to the ECR repo backing the App Runner service:
   - `docker tag teamsync-app:latest <aws-account-id>.dkr.ecr.us-east-1.amazonaws.com/teamsync-app:latest`
   - `docker push <aws-account-id>.dkr.ecr.us-east-1.amazonaws.com/teamsync-app:latest`
4. App Runner auto-redeploys on the new `:latest` push (~5–7 min to `RUNNING`).
   If auto-deploy does not fire, trigger it explicitly:
   - `aws apprunner start-deployment --service-arn arn:aws:apprunner:us-east-1:<aws-account-id>:service/TeamSync-app/<apprunner-service-id> --profile <aws-profile> --region us-east-1`
5. Record the pushed image digest in the **Header** table above as the
   "Deploy SHA / image digest tested".

Once App Runner reports the new revision as `Running` and `/api/health` returns
200, the pre-conditions checklist below can begin.

---

## Wikilink fixture (operator prepares in the test repo before starting)

These scenarios require a small set of markdown notes in the linked v2 project's
repo. Create them on a branch the project tracks (the project's default branch),
commit, and let the page-view fetch pick them up. Recommended fixture:

| Path | Contents (key part) |
|------|---------------------|
| `Alpha.md` | a prose line containing `[[Beta]]` (a resolved link to Beta) |
| `Beta.md` | any prose; the link target of `[[Beta]]` |
| `Gamma.md` | created later in Scenario 7 to add a NEW inbound link to Beta |
| `Broken.md` | a prose line containing `[[NonExistentNote]]` (unresolved) |
| `x/Dup.md` | any prose — first of two colliding basenames |
| `y/Dup.md` | any prose — second colliding basename; `[[Dup]]` is ambiguous |
| `Fenced.md` | a fenced ` ``` ` code block whose body includes `[[Beta]]`, plus inline code `` `[[x]]` ``, plus one normal-prose `[[Beta]]` outside the fence |
| `Embed.md` | a prose line containing `![[image.png]]` (an embed) |
| `.obsidian/app.json` | a stub Obsidian config file (so a real `.obsidian/` dir exists) |

Also have ONE Phase 17 inbox Issue available whose frontmatter `context_files`
lists BOTH a plain path and a wikilink, e.g.
`context_files: ["docs/primer.md", "[[Beta]]", "[[Unresolvable]]"]`. The plain
path `docs/primer.md` need not exist for the path-link render; `[[Beta]]` must
resolve to `Beta.md`; `[[Unresolvable]]` must NOT resolve.

> **Out of scope — do NOT test (CONTEXT "Out of scope"):** graph view, block
> references `^block-id`, highlights `==text==`, callout blocks `> [!note]`,
> embed *rendering* (`![[file]]` is verified for non-mangling ONLY in Scenario 5),
> frontmatter-alias resolution, persistent disambiguation memory, "create note"
> on unresolved click, cross-repo links, and `[[` editor autocomplete. These are
> all deferred to v2.1+/v2.2.X and are NOT part of this acceptance gate.

---

## Pre-conditions checklist (operator confirms before running scenarios)

- [ ] Live App Runner image refreshed to the post-Phase-19 SHA (see Deploy path note above); App Runner revision shows `Running`; `/api/health` returns 200.
- [ ] **`git diff main -- code/package.json` is EMPTY** (LM4 — no Phase 19 plan added a dependency; the wikilink parser + remark transformer are hand-rolled in-repo). Spot-check on the developer machine against the merged tree.
- [ ] **`cd code && npx tsc --noEmit` exits 0** and **`npm run build:server` exits 0** (LM1 guard — the ESM render pipeline must not leak into the esbuild CJS server bundle).
- [ ] Operator has a **linked v2 project whose repo contains the wikilink fixture** above (`Alpha.md → [[Beta]]`, `Beta.md`, `x/Dup.md` + `y/Dup.md`, `Broken.md`, `Fenced.md`, `Embed.md`, a `.obsidian/` dir).
- [ ] Operator has a **valid GitHub OAuth token** — sign in at `/login` → GitHub OAuth; confirm by landing on `/projects` without a redirect.
- [ ] Operator has **browser DevTools** available (Network tab) — Scenarios 7, 8, and 12 inspect API traffic.
- [ ] For Scenario 8 (full rebuild) and Scenario 10 (`.gitignore` write): operator can reach github.com for the test repo (to confirm the rebuild's `file_count` and the `.gitignore` commit), and optionally has admin/audit or DB visibility to confirm the `wikilink_index_built` / `obsidian_gitignore_written` audit rows.

---

## Verdict Table

Fill in **PASS**, **FAIL**, or **REGRESSED** for each row. If FAIL or REGRESSED,
summarize in Notes and file a follow-up plan referencing the scenario number.

| #  | Scenario                                            | Covers                       | Verdict | Notes |
|----|-----------------------------------------------------|------------------------------|---------|-------|
| 1  | Resolved wikilink renders as in-app link            | WIKI-01, WIKI-02, WIKI-03    | PENDING |       |
| 2  | Unresolved wikilink renders broken                  | WIKI-02, WIKI-03             | PENDING |       |
| 3  | Ambiguous wikilink → disambiguation picker          | WIKI-02, WIKI-03             | PENDING |       |
| 4  | Code-fence / inline-code `[[x]]` NOT linkified      | WIKI-01, WIKI-03             | PENDING |       |
| 5  | Embed `![[file]]` left literal (not rendered)       | WIKI-01                      | PENDING |       |
| 6  | Backlink index correctness ("Linked from N")        | WIKI-04, WIKI-06             | PENDING |       |
| 7  | Incremental index update on git fetch               | WIKI-05                      | PENDING |       |
| 8  | Full rebuild on demand                              | WIKI-05, WIKI-04             | PENDING |       |
| 9  | context_files dual-syntax — path AND wikilink       | WIKI-07, WIKI-03             | PENDING |       |
| 10 | `.obsidian/` toggle + lazy gitignore write          | WIKI-08                      | PENDING |       |
| 11 | LM5 — InboxItemDetail chrome preserved              | WIKI-06, WIKI-07             | PENDING |       |
| 12 | Phase 11 read-substrate non-regression              | WIKI-03 (best-effort hook)   | PENDING |       |

---

## Scenario details

### Scenario 1: Resolved wikilink renders as in-app link

**Requirement coverage:** WIKI-01, WIKI-02, WIKI-03

**Pre-conditions:**
- Fixture present: `Alpha.md` contains `[[Beta]]`; `Beta.md` exists.
- Operator signed in; viewing the linked v2 project.

**Steps:**
1. Navigate to the v2 project detail page (`/projects/{id}`) and open the
   read-substrate file view for `Alpha.md` (the rendered-markdown surface that
   feeds `MarkdownRenderer` the live resolver — i.e. the project file/repo view
   that renders `.md` content, NOT the CodeMirror edit mode).
2. Locate the `[[Beta]]` token in the rendered prose.
3. Click it.

**Expected outcome:**
- `[[Beta]]` renders as a **clickable link** showing the text `Beta` (or the
  alias if `[[Beta|label]]` was used) — NOT the literal characters `[[Beta]]`.
- The link uses the **resolved style**: a solid underline in the resolved color
  (`#EFECE7`), distinct from the unresolved/broken style verified in Scenario 2.
- Clicking it invokes the in-app navigate handler (`onWikilinkNavigate`), which
  opens the canonical github.com blob URL for `Beta.md`
  (`https://github.com/{owner}/{name}/blob/{default_branch}/Beta.md`) in a **new
  tab** (the in-app deep-link file-view is a documented v2.2 nicety per
  19-05-SUMMARY; new-tab github.com open is the shipped behavior).
- No console errors; no page 404.

**Pass/Fail:** [ ] PASS  [ ] FAIL
**Notes:**

---

### Scenario 2: Unresolved wikilink renders broken

**Requirement coverage:** WIKI-02, WIKI-03

**Pre-conditions:** Fixture present: `Broken.md` contains `[[NonExistentNote]]`
(no file named `NonExistentNote.md` anywhere in the repo).

**Steps:**
1. Open the read-substrate file view for `Broken.md`.
2. Locate the `[[NonExistentNote]]` token in the rendered prose.
3. Hover it; attempt to click it.

**Expected outcome:**
- The token renders in the **muted / broken style**: a `<span>` (NOT an active
  link) in the muted color `#A39C8F` with a **dashed underline**, `title`
  "Unresolved note".
- It is **non-navigating** — clicking does nothing (no new tab, no navigation,
  no 404 of the current page).
- The page does not error; the rest of the document renders normally.

**Pass/Fail:** [ ] PASS  [ ] FAIL
**Notes:**

---

### Scenario 3: Ambiguous wikilink → disambiguation picker

**Requirement coverage:** WIKI-02, WIKI-03

**Pre-conditions:** Fixture present: BOTH `x/Dup.md` AND `y/Dup.md` exist; a note
contains `[[Dup]]` (basename `Dup` collides). If no fixture note links `[[Dup]]`,
add a one-line `[[Dup]]` to `Alpha.md` for this scenario.

**Steps:**
1. Open the read-substrate file view for the note containing `[[Dup]]`.
2. Observe the `[[Dup]]` token's render style.
3. Click it.
4. In the picker, select `x/Dup.md`.

**Expected outcome:**
- `[[Dup]]` renders as a link in the **ambiguous style** (a dotted underline,
  distinct from both resolved-solid and unresolved-dashed).
- Clicking it opens the **`DisambiguationPicker` modal** titled
  `Multiple notes named "Dup"`, listing BOTH candidate paths `x/Dup.md` and
  `y/Dup.md` as clickable mono-font rows.
- Selecting `x/Dup.md` navigates to that file (new-tab github.com blob URL for
  `x/Dup.md`) and **closes the picker**.
- The picker does **NOT** reopen after selection (Pitfall 3 — selection navigates
  directly from the inline candidate list, no re-resolve). ESC or backdrop click
  also closes it without navigating.

**Pass/Fail:** [ ] PASS  [ ] FAIL
**Notes:**

---

### Scenario 4: Code-fence / inline-code `[[x]]` NOT linkified

**Requirement coverage:** WIKI-01, WIKI-03

**Pre-conditions:** Fixture present: `Fenced.md` has a fenced code block whose body
includes `[[Beta]]`, an inline code span `` `[[x]]` ``, AND one normal-prose
`[[Beta]]` outside any code.

**Steps:**
1. Open the read-substrate file view for `Fenced.md`.
2. Inspect each of the three `[[...]]` occurrences: inside the fenced block,
   inside the inline-code span, and in normal prose.

**Expected outcome:**
- Inside the **fenced code block**, `[[Beta]]` renders as **literal text**
  `[[Beta]]` (monospace, no link) — the transformer skips `code` mdast nodes.
- Inside the **inline code span**, `` `[[x]]` `` renders as literal `[[x]]`
  (monospace, no link) — the transformer skips `inlineCode` nodes.
- Only the **normal-prose** `[[Beta]]` linkifies (resolved style, clickable as in
  Scenario 1).
- This is the code-fence-safety guarantee (T-19-12): no `[[...]]` inside any code
  context is ever turned into a link.

**Pass/Fail:** [ ] PASS  [ ] FAIL
**Notes:**

---

### Scenario 5: Embed `![[file]]` left literal (not rendered)

**Requirement coverage:** WIKI-01 (embed recognized-not-rendered, OPEN-2)

**Pre-conditions:** Fixture present: `Embed.md` contains a prose line with
`![[image.png]]`.

**Steps:**
1. Open the read-substrate file view for `Embed.md`.
2. Inspect how `![[image.png]]` renders.

**Expected outcome:**
- The literal text **`![[image.png]]`** is shown as-is in the rendered prose.
- It is **NOT** rendered as an embedded image, **NOT** a broken `<img>`, and
  **NOT** a stray `!` followed by a rendered `[[image.png]]` link (the parser
  classifies the leading-`!` token as `embed` and the renderer emits it as
  literal text — embeds are out of scope, only non-mangling is verified here).

**Pass/Fail:** [ ] PASS  [ ] FAIL
**Notes:**

---

### Scenario 6: Backlink index correctness ("Linked from N")

**Requirement coverage:** WIKI-04, WIKI-06

**Pre-conditions:** Fixture present: `Alpha.md` contains `[[Beta]]`. The index has
been built at least once (a page-view of the project or a `/repo/refresh`
triggers `ensureIndexFresh`; or run Scenario 8's rebuild first).

**Steps:**
1. Open a surface that shows backlinks for `Beta.md` — the `BacklinksPanel`. This
   appears in the Phase 17 `InboxItemDetail` sidebar for an Issue whose
   `context_files` references a concrete `.md` note (e.g. an Issue with
   `context_files: ["[[Beta]]"]`), OR the read-substrate file detail view for
   `Beta.md` if it surfaces the panel.
2. Read the panel header + list.
3. Repeat for a note with no inbound links (e.g. open `BacklinksPanel` keyed on a
   note nothing links to).

**Expected outcome:**
- For `Beta.md`: the panel header reads **`Linked from 1`** (or `Linked from N`
  if other fixture notes also link Beta) and lists **`Alpha.md`** as a source-path
  row (clickable → opens `Alpha.md`).
- The underlying `GET /api/projects/{id}/wikilinks/backlinks?path=Beta.md`
  returns `{ backlinks: [{ source_path: "Alpha.md" }], source_sha }` (verify in
  DevTools Network if desired).
- For a note with no inbound links: the panel shows the empty state
  **`No backlinks`** (header `Linked from 0` / empty list).

**Pass/Fail:** [ ] PASS  [ ] FAIL
**Notes:**

---

### Scenario 7: Incremental index update on git fetch

**Requirement coverage:** WIKI-05

**Pre-conditions:** Scenario 6 baseline established (`Beta.md` backlinks currently
list `Alpha.md` only). DevTools Network tab available.

**Steps:**
1. On **github.com**, create (or edit) `Gamma.md` to contain `[[Beta]]` — a NEW
   inbound link to Beta — and commit it to the project's default branch.
2. Back in team-sync, trigger a fetch of the fresh tree: either re-open the
   project (the page-view `/repo/structure` fetch) OR click the manual
   **Refresh** control on the repo view (`/repo/refresh`).
3. Re-open `Beta.md`'s `BacklinksPanel` (re-fetch backlinks).

**Expected outcome:**
- After the fetch, `Beta.md`'s backlinks now include **`Gamma.md`** in addition to
  `Alpha.md` — the index updated **incrementally** on the git fetch (only the
  changed `.md` entry, `Gamma.md`, was re-scanned; `Alpha.md`'s edges were carried
  forward by unchanged sha).
- The freshness is bounded by the Phase 11 RepoCache (~5-min cache TTL): if the
  page-view fetch returns a 304 (no sha change yet), a **manual Refresh** forces
  the fresh tree immediately and the index follows.
- The `/repo/structure` (or `/repo/refresh`) response shape is unchanged and
  returns normally — the `ensureIndexFresh` hook is best-effort and never blocks
  or errors the read path (see Scenario 12).

**Pass/Fail:** [ ] PASS  [ ] FAIL
**Notes:**

---

### Scenario 8: Full rebuild on demand

**Requirement coverage:** WIKI-05, WIKI-04

**Pre-conditions:** Operator signed in; valid OAuth token; the test project's repo
contains the fixture `.md` notes.

**Steps:**
1. Trigger a full rebuild: `POST /api/projects/{id}/wikilinks/rebuild` — via the
   UI control if one is exposed, otherwise via DevTools / a `curl` carrying the
   session cookie:
   - `curl -X POST https://<apprunner-id>.us-east-1.awsapprunner.com/api/projects/{id}/wikilinks/rebuild -H "Cookie: <session cookie>"`
2. Inspect the JSON response.
3. Re-open a `BacklinksPanel` to confirm the rebuilt index reflects current repo
   state.
4. (Optional) Confirm the audit row in the admin/audit surface or DB.

**Expected outcome:**
- The response is **`{ rebuilt: true, source_sha: "<current tree sha>", file_count: <N> }`**
  where `file_count` equals the number of scannable `.md` files in the repo
  (excluding any path under `.obsidian/`).
- The rebuild **deletes the prior `WikilinkIndex` doc and rebuilds clean** (full
  build, not incremental) — backlinks/resolve now reflect the live repo state.
- A **`wikilink_index_built`** audit row is recorded (verify in the audit surface
  or DB if accessible). If the serialized index ever exceeds the ~12 MB guard, a
  `wikilink_index_oversized` row is also recorded and the index is truncated — not
  expected for a 23 Street-sized repo, but confirm it is NOT present for a normal
  fixture.

**Pass/Fail:** [ ] PASS  [ ] FAIL
**Notes:**

---

### Scenario 9: context_files dual-syntax — path AND wikilink

**Requirement coverage:** WIKI-07, WIKI-03

**Pre-conditions:** A Phase 17 inbox Issue exists whose frontmatter is
`context_files: ["docs/primer.md", "[[Beta]]", "[[Unresolvable]]"]` (`Beta.md`
exists; no `Unresolvable.md` exists).

**Steps:**
1. Open that Issue in `InboxItemDetail` (INBOX tab → click the issue card).
2. Observe the **Context Files** panel (`ContextFilesPanel`) in the sidebar.
3. Click `docs/primer.md`; click `[[Beta]]`; inspect `[[Unresolvable]]`.
4. Use the existing **attach/detach** control to add a context file, then remove
   one.

**Expected outcome:**
- `docs/primer.md` renders as a **path link** (in-app link → opens the github.com
  blob URL for `docs/primer.md`).
- `[[Beta]]` **resolves** via the wikilink resolver and renders as a link to
  `Beta.md` (clicking opens `Beta.md`). BOTH the path entry and the wikilink entry
  open their file — the dual-syntax (C-43 EXTEND) works.
- `[[Unresolvable]]` renders **muted / non-navigating** (dashed underline,
  `#A39C8F`) — it does not resolve and does not navigate (T-19-13).
- The **attach/detach** flow still works unchanged (Phase 17 write semantics
  preserved — EXTEND, not replace): adding a path appends it to frontmatter;
  removing one filters it out. A wikilink entry typed into the attach input
  round-trips verbatim (stored as the literal `[[...]]` string, resolved on read).

**Pass/Fail:** [ ] PASS  [ ] FAIL
**Notes:**

---

### Scenario 10: `.obsidian/` toggle + lazy gitignore write

**Requirement coverage:** WIKI-08

**Pre-conditions:** Fixture present: the test repo has a `.obsidian/` directory
(e.g. `.obsidian/app.json`). Operator can reach the repo on github.com to verify
the `.gitignore` commit.

**Steps:**
1. In project settings, locate the **`ObsidianModeToggle`**. Observe the current
   mode (default **`gitignored`**).
2. Confirm `.obsidian/` does **NOT** render as a project content section anywhere
   in the read substrate (regardless of mode).
3. Toggle the mode to `committed`, reload the settings, and confirm it persisted.
   Toggle it back to `gitignored`.
4. Click the explicit **"Write `.obsidian/` to .gitignore"** action.
5. On github.com, inspect the repo's `.gitignore` and the resulting commit.
6. Click the same action a **second** time (idempotency check).

**Expected outcome:**
- The mode flag **persists across reload** (`PATCH /api/projects/{id}/obsidian-mode`
  updates `Project.obsidian_commit_mode`).
- `.obsidian/` is **never rendered as a content section** in any mode — the scan +
  section builders skip any path under a `.obsidian/` segment.
- The explicit write action (`POST {action:'write_gitignore'}`) appends
  `.obsidian/` to the repo's `.gitignore` via a **real commit** — authored by the
  **operator's GitHub user** (user-OAuth, not the App bot), with a message
  referencing team-sync. Verify the commit on github.com.
- The action is **idempotent**: the second click returns
  **`{ written: false, reason: "already_present" }`** with **no duplicate
  `.obsidian/` line** and **no new commit** (T-19-14).
- **No commit ever happens merely from toggling the mode or from importing the
  repo** — ONLY the explicit write action mutates the repo (OPEN-5, Phase 16
  no-surprise-write principle). Confirm no stray commit appeared after steps 1–3.
- An **`obsidian_gitignore_written`** audit row is recorded on the first
  (effective) write.

**Pass/Fail:** [ ] PASS  [ ] FAIL
**Notes:**

---

### Scenario 11: LM5 — InboxItemDetail chrome preserved

**Requirement coverage:** WIKI-06, WIKI-07 (AUGMENT, not replace)

**Pre-conditions:** Operator on the INBOX tab of a linked v2 project; an Issue open
in `InboxItemDetail` (the same Issue as Scenario 9 is fine).

**Steps:**
1. Open an Issue in `InboxItemDetail`.
2. Enumerate every element in the sidebar + action area, top to bottom.

**Expected outcome:**
- ALL pre-Phase-19 chrome still renders and was NOT removed or relocated by
  Phase 19:
  - **EstimatePicker** (estimate control)
  - **SubIssueRollup** (rollup display + badge)
  - **SAVE** button
  - **CLOSE ISSUE** button (and **REOPEN** when the issue is closed)
  - the context-file **attach/detach** control
  - the body **CodeMirror** editor + the close-issue modal (actual_time pre-fill)
- The **NEW** panels appear **BELOW** EstimatePicker + SubIssueRollup, in this
  order (OPEN-6): (1) **Context Files** panel, (2) **Backlinks** panel.
- Nothing pre-existing is removed, hidden, or moved — the new panels are purely
  additive at the sidebar bottom. (The only swap is the former inline
  context-files `<ul>` becoming the richer `ContextFilesPanel`, same data.)

**Pass/Fail:** [ ] PASS  [ ] FAIL
**Notes:**

---

### Scenario 12: Phase 11 read-substrate non-regression

**Requirement coverage:** WIKI-03 / WIKI-05 best-effort hook (must not regress
Phase 11 read path)

**Pre-conditions:** Operator viewing a v2 project; DevTools Network + Console open.

**Steps:**
1. Open a v2 project; view its rendered repo sections (the Phase 11 read
   substrate).
2. Click the section-header **Refresh** button.
3. Watch the Network tab for `/api/projects/{id}/repo/structure` and
   `/api/projects/{id}/repo/refresh`, and the Console for errors.

**Expected outcome:**
- Sections render **exactly as before Phase 19** — no layout change, no missing
  sections, no new errors.
- The **Refresh** button still works and reports updated / no-change as it did
  pre-Phase-19.
- `/repo/structure` and `/repo/refresh` return **200** with their **unchanged
  response shapes** — the `ensureIndexFresh` index hook is best-effort, wrapped in
  try/catch, and inserted strictly between the prior logic and the unchanged
  `return`; it cannot alter the response or throw into the read path (Pitfall 6 /
  T-19-06). Even if the index build fails, the read path is unaffected.
- **No new errors** in the browser console; **no 500s** on `/repo/structure` or
  `/repo/refresh`.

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

After all 12 scenarios complete, fill in this section:

- **Total scenarios:** ___ / 12 PASS
- **Operator:** ___ (name + GitHub handle)
- **Date completed:** ___ (YYYY-MM-DD)
- **Environment:** ___ (production App Runner — https://<apprunner-id>.us-east-1.awsapprunner.com)
- **Deploy SHA / image digest tested:** ___
- **Image rebuilt + pushed before testing (LM2):** ___ (yes / no — must be yes)
- **`git diff main -- code/package.json` empty (LM4 zero-package):** ___ (yes / no — must be yes)

**status: pending**

Replace the line above with `status: passed` if all 12 scenarios pass. If any
fail, set `status: failed`, list each failing scenario below (scenario number,
which WIKI-0X requirement was violated, step-by-step reproduction, recommended
fix), and re-run `/gsd:plan-phase 19 --gaps` for gap-closure planning.

---

## Phase 19 completion gate

Phase 19 is complete — and PC-06 Wikilinks + Backlinks is shippable — **only**
when all 12 scenarios above pass and this file is updated to `status: passed`. The
`/gsd:verify-work 19` gate cannot complete until this runbook walkthrough is
recorded here. Any FAIL routes to `/gsd:plan-phase 19 --gaps`.
