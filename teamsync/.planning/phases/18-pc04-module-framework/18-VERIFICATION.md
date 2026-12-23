# Phase 18 Manual UAT — 18-VERIFICATION.md

**Status:** PENDING — awaiting human operator
**Plan reference:** [18-06-PLAN.md](./18-06-PLAN.md) Task 1 (`autonomous: false`)
**Phase gate:** Phase 18 is NOT complete until all 13 scenarios below PASS and
this file is updated to `status: passed`. File any FAIL as a follow-up plan via
`/gsd:plan-phase 18 --gaps`, referencing the failed scenario number(s).

This file is the human-driven UAT runbook for Phase 18 (PC-04 Module Framework +
Guides + Resources). The autonomous portion (Plans 18-01 through 18-05) shipped
in commits documented in each plan's `*-SUMMARY.md`:

- **Plan 18-01** — schema + protocol layer: `AuditLog` +8 module actions (42 → 50),
  `lib/modules/{manifest,scopes,protocol,host}.ts` (commits `11f8c2f`, `960300c`, `ec338e7`)
- **Plan 18-02** — install model + registry + content fetch: `models/ModuleInstall.ts`,
  `lib/modules/{install,registry,content}.ts`, `lib/audit.ts` +`module_id`/`module_scope`
  (commits `d8478c9`, `fb10779`)
- **Plan 18-03** — API routes: `GET/POST /api/modules`, `PATCH /api/modules/[moduleId]`,
  `GET /api/modules/[moduleId]/content` (commits `6841112`, `a914498`)
- **Plan 18-04** — UI: `useModuleInstalls`, `ModuleNavEntries` (AppShell augmentation),
  `EnableModulePanel`/`ScopeConsentRow`, `ModuleListPanel`, `ModuleRenderHost`/`ContentModuleView`,
  `/modules/[moduleId]` page (commits `9dbe882`, `e66263d`, `68ca835`)
- **Plan 18-05** — share-publicly + canonical seed: `lib/modules/{share,seed}.ts`,
  `POST /api/modules/share`, `POST /api/modules/share/[inboxNumber]`, `POST /api/modules/seed`,
  `SharePubliclyButton.tsx` (commits `943c263`, `1f9bdfb`)

Plan 18-06 (this file) is the human gate: the operator walks all 13 scenarios on
the **live App Runner deploy** with the canonical `example-org/teamsync-modules`
repo, then fills in the **Verdict** + **Notes** columns and signs off. File a
follow-up plan for any FAIL.

---

## Header — operator fills in before starting

| Field | Value |
|-------|-------|
| **Phase** | 18-pc04-module-framework |
| **Verification date** | __________ (YYYY-MM-DD) |
| **Operator** | __________ (typically `david@example.com`) |
| **Deploy SHA / image digest tested** | __________ (`docker images teamsync-app:latest` digest) |
| **Environment** | production App Runner — https://<apprunner-id>.us-east-1.awsapprunner.com |
| **Test accounts** | one `host`-role account: __________  +  one `member`-role account: __________ |

---

## Deploy path note (LM1 / LM2 — Tier 0 manual `docker push`)

This environment is **Tier 0 manual deploy** — there is **no CI/CD tag-push
pipeline**. After Phase 18 merges to `main`, the operator MUST manually rebuild
the image and push it to ECR before any scenario below can be walked, otherwise
the live App Runner endpoint is still serving the pre-Phase-18 image and every
module surface (navbar entries, `/modules/*`, the consent panel, the share flow)
will be absent.

The build + push is a developer-machine step (NOT something the operator does in
the browser):

1. From `code/`, build the production image (matches the existing Tier 0
   workflow used for prior phases — confirm the exact tag/repo against the
   project's deploy notes / `STATE.md` before running):
   - `docker build -t teamsync-app:latest .`
   - (The image build runs `npm run build:server` (esbuild CJS) — confirm it
     exits green; LM1 means `code/package.json` must still have NO `"type": "module"`.)
2. Authenticate to ECR with the `<mgmt-aws-profile>`
   profile (always pass `--profile` explicitly — never rely on default creds).
3. Tag + `docker push` the image to the ECR repo backing the App Runner service.
4. App Runner auto-redeploys on the new `:latest` push (or trigger a manual
   deploy from the App Runner console if auto-deploy is off).
5. Record the pushed image digest in the **Header** table above as the
   "Deploy SHA / image digest tested".

> **Note (workload-stack teardown):** if the App Runner service / workload
> stacks were torn down (see the standing 2026-05-19 restoration todo), they must
> be restored BEFORE this runbook can be walked. The website + frontend + mgmt
> org stay live, but the App Runner service backing the module UI is workload.

Once App Runner reports the new revision as `Running`, the pre-conditions
checklist below can begin.

---

## Pre-conditions checklist (operator confirms before running scenarios)

- [ ] Live App Runner image refreshed to the post-Phase-18 SHA (see Deploy path note above); App Runner revision shows `Running`.
- [ ] GitHub App `teamsync-app` permission manifest includes **Contents: Read & Write** AND **Issues: Read & Write** — visit https://github.com/organizations/example-org/settings/apps/teamsync-app/permissions and confirm BOTH show `Read and write`. (Contents RW is required for the canonical-repo seed + share-publicly accept commit; Issues RW was enabled in Phase 17 for the inbox item. If either shows only `Read`, the seed / accept scenarios will fail — fix the App permission, then accept the new permission on the installation.)
- [ ] Canonical repo `example-org/teamsync-modules` is seeded — either run **Scenario 1** first (it IS the seed), or confirm on github.com that `README.md` + `guides/` + `resources/` already exist. (The repo was pre-created empty per HANDOFF.json; the first commit is part of this UAT.)
- [ ] Operator has BOTH a **`host`-role account** and a **`member`-role account** to test the admin gate (Scenarios 9, 10, 11). The `host` role is the admin reviewer (OD-4). Confirm each account's `role` via the project settings UI OR `db.accounts.findOne({...}, { role: 1 })`.
- [ ] Operator has a **valid GitHub OAuth token** on each account — sign in at `/login` → GitHub OAuth; confirm by visiting `/projects` and landing without a redirect.
- [ ] For Scenario 4 (sensitive-scope click-through): a **test repo** the operator controls, containing a `module.yml` at a sub-path that declares a sensitive scope (e.g. `write.repos`). A minimal manifest is given inline in Scenario 4.
- [ ] Operator has **browser DevTools** available (Network tab) — Scenarios 6 + 7 inspect `/api/modules/.../content` traffic and the host round-trip.
- [ ] For Scenario 13 (AuditLog): operator has `mongosh` / MongoDB Compass access to the production DB (no admin audit UI is exposed in v2.1.2).

**Critical environment sanity check (developer machine, against the merged tree):**

- [ ] `git diff main -- code/package.json` is empty (no Phase 18 plan added a dependency — LM4; zero new packages).
- [ ] `grep -v '^#' code/package.json | grep -c '"type": "module"'` returns `0` (LM1).
- [ ] `cd code && npx tsc --noEmit` exits 0.
- [ ] `cd code && npx vitest run src/lib/modules/` passes the Phase 18 module suites (manifest / scopes / host / install / content / share — see each `*-SUMMARY.md` for per-suite counts; any pre-existing unrelated failures are OUT OF SCOPE — track in `deferred-items.md`).

---

## Verdict Table

Fill in **PASS**, **FAIL**, or **REGRESSED** for each row. If FAIL or REGRESSED,
summarize in Notes and file a follow-up plan referencing the scenario number.

| #  | Scenario                                                  | Covers                          | Verdict | Notes |
|----|-----------------------------------------------------------|---------------------------------|---------|-------|
| 1  | Canonical repo seed — first commit (App identity)         | MODULE-10                       | PENDING |       |
| 2  | Module list shows Guides + Resources curated + paste-URL  | MODULE-09, MODULE-04            | PENDING |       |
| 3  | Enable first-party module — read-only auto-grant          | MODULE-05, MODULE-03            | PENDING |       |
| 4  | Sensitive-scope click-through on a paste-URL module        | MODULE-05, MODULE-03            | PENDING |       |
| 5  | Navbar augmentation — existing chrome preserved (LM5)     | MODULE-07                       | PENDING |       |
| 6  | Module render surface + content fetch + 304 cache         | MODULE-06, MODULE-08            | PENDING |       |
| 7  | ModuleHost boundary — module reads only via host          | MODULE-02, MODULE-08            | PENDING |       |
| 8  | Manifest parse + reject (malformed `module.yml`)          | MODULE-01                       | PENDING |       |
| 9  | Share publicly — request → host accept → canonical commit | MODULE-11                       | PENDING |       |
| 10 | Share publicly — host deny (no commit)                    | MODULE-11                       | PENDING |       |
| 11 | Admin gate — member cannot accept / deny / seed (403)     | MODULE-11                       | PENDING |       |
| 12 | Disable a module + navbar removal (grants retained)       | MODULE-04, MODULE-07            | PENDING |       |
| 13 | AuditLog rows present for module lifecycle                | MODULE-12                       | PENDING |       |

> Note: this runbook ships **13** numbered scenarios. The plan required a minimum
> of 11; Scenarios 9 + 10 split the share-publicly accept and deny paths so each
> admin decision is verified independently.

---

## Scenario details

### Scenario 1: Canonical repo seed — first commit (App identity)

**Requirement coverage:** MODULE-10

**Pre-conditions:**
- Operator signed in on the **`host`-role** account (seed is host-gated — see Scenario 11).
- App has `Contents: Read & Write` on `example-org/teamsync-modules` (pre-conditions checklist).
- The repo `example-org/teamsync-modules` exists but may be empty (pre-created per HANDOFF.json).

**Steps:**
1. As the `host` account, trigger the canonical-repo seed via `POST /api/modules/seed` — use the module list UI seed action if exposed, OR issue the request directly (e.g. DevTools console / `curl` with the session cookie).
2. Visit https://github.com/example-org/teamsync-modules on github.com.
3. Re-run the seed a second time (repeat step 1) to verify idempotency.

**Expected outcome:**
- The seed returns **2xx** (not an error). On github.com the repo now has a default branch containing:
  - `README.md`
  - `guides/module.yml` + `guides/index.md`
  - `resources/module.yml` + `resources/index.md`
- The commits are authored by the **`teamsync-app[bot]`** App identity (OD-5 — bot-attributed; check the commit author on github.com), NOT the operator's personal GitHub login. This is the App-identity `commitAndPush` path (LM8).
- Each `module.yml` is a full valid manifest (the guides manifest declares `id: org.example.guides`, the resources manifest `id: org.example.resources`; both `content_source.repo: example-org/teamsync-modules`).
- **Re-running seed does NOT error** — an already-present file is treated as a skip (the route swallows the "sha wasn't supplied" 422 as idempotent), so step 3 returns 2xx with no duplicate-file failure.

**Pass/Fail:** [ ] PASS  [ ] FAIL
**Notes:**

---

### Scenario 2: Module list shows Guides + Resources curated + paste-URL

**Requirement coverage:** MODULE-09, MODULE-04

**Pre-conditions:** Operator signed in (either role); Scenario 1 completed (canonical repo seeded).

**Steps:**
1. Open the module list UI — the surface rendering `ModuleListPanel` (the `/modules/[moduleId]` page renders it as the enable-prompt fallback for a not-yet-installed module; or wherever the app surfaces module management).
2. Observe the curated cards and the paste-URL input.

**Expected outcome:**
- Exactly **two first-party curated cards** appear: **"Guides"** and **"Resources"**, each showing its `name` + `description` + an **Enable** button.
- The Guides card maps to module id `org.example.guides`; the Resources card to `org.example.resources`.
- A **"paste a repo URL"** text input is present (the manual paste-URL install path — MODULE-04; marketplace discovery is intentionally deferred to v2.2.X, so there is NO browse/search marketplace).
- No console errors; the list renders without requiring any module to be installed first.

**Pass/Fail:** [ ] PASS  [ ] FAIL
**Notes:**

---

### Scenario 3: Enable first-party module — read-only auto-grant

**Requirement coverage:** MODULE-05, MODULE-03

**Pre-conditions:** Scenario 2 completed; "Guides" is visible and not yet enabled.

**Steps:**
1. Click **Enable** on the **Guides** card. The `EnableModulePanel` consent screen opens.
2. Observe the listed scope rows.
3. Click **Enable** to confirm.

**Expected outcome:**
- The consent panel lists Guides' manifest-declared scope(s) — the first-party manifest requests `read.repos` (a **non-sensitive, read-only** scope). It renders as **auto-granted**: the row is pre-checked, **locked/disabled**, with an "auto-granted" hint (this is the `autoGrantable(scope, firstParty=true)` path — non-sensitive first-party scopes auto-grant).
- There are **NO sensitive-scope rows** for Guides (no "Sensitive" badge, no per-scope acknowledgment required); the **Enable** button is immediately actionable.
- On confirm, `POST /api/modules { module_id: 'org.example.guides', granted_scopes: [...] }` returns success; the panel closes.
- "Guides" is now **installed + enabled** — verify it appears as a navbar entry (Scenario 5) and via `GET /api/modules` (the install row shows `module_id: org.example.guides`, `enabled: true`, `granted_scopes` includes `read.repos`).

**Pass/Fail:** [ ] PASS  [ ] FAIL
**Notes:**

---

### Scenario 4: Sensitive-scope click-through on a paste-URL module

**Requirement coverage:** MODULE-05, MODULE-03

**Pre-conditions:**
- A **test repo** the operator controls (e.g. `your-account/uat-sensitive-module`) containing a `module.yml` at a known sub-path that declares a **sensitive** scope. Minimal valid manifest:
  ```yaml
  id: org.uat.sensitive
  version: 0.1.0
  name: UAT Sensitive Module
  description: UAT fixture declaring a sensitive scope.
  module_type: content
  content_source:
    repo: your-account/uat-sensitive-module
    path: mod
  entry_point: index.md
  permissions:
    - read.repos
    - write.repos        # sensitive — must require click-through
  update_channel: stable
  navbar:
    label: UAT Sensitive
    position: top
    group: content
  ```
  (Place the `module.yml` and an `index.md` under `mod/`.)

**Steps:**
1. In the module list, paste the test repo URL (github.com URL or bare `owner/name`; include the sub-path if the input accepts it) into the paste-URL input → submit. The consent panel opens.
2. Observe how the `write.repos` row renders.
3. Attempt to click **Enable** WITHOUT acknowledging the sensitive scope.
4. Decline / leave the sensitive scope un-acknowledged and Enable with only the read scope; inspect the persisted grants.
5. Re-open the consent flow, this time explicitly toggle AND acknowledge `write.repos`, then Enable; inspect grants again.

**Expected outcome:**
- The `write.repos` row carries a visible **"Sensitive"** badge and is **NOT pre-granted** — it is unchecked by default (paste-URL / third-party modules require explicit consent on ALL scopes; sensitive scopes are never auto-granted).
- Step 3: **Enable stays disabled** until every *granted* sensitive scope is explicitly toggled AND its per-scope **"I understand"** acknowledgment is checked — a sensitive scope cannot be silently granted (T-18-15).
- Step 4: after enabling without the sensitive scope, `GET /api/modules` (or `db.moduleinstalls.findOne({ module_id: 'org.uat.sensitive' })`) shows `granted_scopes` **does NOT contain `write.repos`** (only `read.repos`). The server route intersects the request with the resolved `manifest.permissions` and never persists a sensitive scope the user didn't explicitly grant.
- Step 5: after re-enabling with `write.repos` toggled + acknowledged, `granted_scopes` now **DOES contain `write.repos`**, and a `module_scope_granted` audit row was emitted for it (verified in Scenario 13).

**Pass/Fail:** [ ] PASS  [ ] FAIL
**Notes:**

---

### Scenario 5: Navbar augmentation — existing chrome preserved (LM5)

**Requirement coverage:** MODULE-07

**Pre-conditions:** Scenario 3 completed (Guides enabled); enable **Resources** too (repeat Scenario 3 on the Resources card) so two module entries are present.

**Steps:**
1. Observe the global top navbar (`AppShell`) on any page.
2. Click the **Guides** navbar entry.

**Expected outcome:**
- The navbar STILL shows ALL of its ORIGINAL chrome — NONE removed by Phase 18:
  - the **team-sync** brand / wordmark,
  - **Projects**,
  - **Team**,
  - **Inbox**,
  - **Digest**,
  - the notification **bell**,
  - the **profile** avatar / dropdown.
- The new module entries **"Guides"** and **"Resources"** appear in the navbar (rendered by `ModuleNavEntries`, inserted immediately after the **Digest** link), styled identically to the existing nav links (same active-state styling). They AUGMENT the nav — they do not replace any existing link (LM5 / T-18-14).
- Only **enabled** modules appear; a disabled module shows no entry (verified in Scenario 12).
- Clicking **Guides** navigates to **`/modules/org.example.guides`** (the render surface — Scenario 6). No console errors on navigation.

**Pass/Fail:** [ ] PASS  [ ] FAIL
**Notes:**

---

### Scenario 6: Module render surface + content fetch + 304 cache

**Requirement coverage:** MODULE-06, MODULE-08

**Pre-conditions:** Scenario 5 completed (Guides enabled + navbar entry present); DevTools Network tab open.

**Steps:**
1. Open **`/modules/org.example.guides`** (via the navbar entry or directly).
2. In DevTools → Network, observe the requests fired on load.
3. Reload the page within ~5 minutes (within the RepoCache TTL window).

**Expected outcome:**
- On first load, a **`GET /api/modules/org.example.guides/content`** request fires and returns **200** with body `{ source, items, rate_limit? }`. The first (uncached) fetch has `source: 'fresh'`.
- The page renders the canonical `guides/` content — the seeded `index.md` placeholder (rendered via the shared `MarkdownRenderer` substrate). The content is REAL (fetched from `example-org/teamsync-modules` via `withFreshToken` Octokit — LM8), not a hardcoded stub.
- On reload within the TTL window, the content route returns **`source: 'cache_hit'`** (served from RepoCache TTL) OR **`source: 'cache_304'`** (If-Modified-Since revalidated, GitHub returned 304 — costs no rate-limit budget). It is NOT a fresh GitHub fetch.
- (Optional) Appending `?refresh=1` to the content request forces re-validation (`source: 'fresh'` or `cache_304`).

**Pass/Fail:** [ ] PASS  [ ] FAIL
**Notes:**

---

### Scenario 7: ModuleHost boundary — module reads only via host

**Requirement coverage:** MODULE-02, MODULE-08

**Pre-conditions:** Scenario 6 completed (Guides content renders).

**Steps:**
1. **Functional check (browser):** on `/modules/org.example.guides`, confirm the content appears and the page has **no console errors** — this proves the module-side view obtained its content through the host round-trip.
2. **Source check (developer-assisted):** inspect the shipped source / bundle for the module-side render component `ContentModuleView.tsx`.

**Expected outcome:**
- **Functional:** content renders, proving `ContentModuleView` successfully called `host.request('content.fetch', 'read.repos')` and the `ModuleRenderHost` handler resolved it against the `GET /api/modules/.../content` route. No `scope_denied` error (Guides has the `read.repos` grant from Scenario 3).
- **Source:** `ContentModuleView.tsx` has **ZERO runtime `@/lib/*` imports** — its only `@/lib` reference is `import type { ModuleHost } from '@/lib/modules/protocol'` (a type-only import, no runtime coupling). It talks to team-sync ONLY via `host.request(...)`. Direct runtime `import()` of team-sync objects is PROHIBITED (C-27 / Pitfall 2 / T-18-13). The API-touching code lives entirely in the host's handler map (`ModuleRenderHost`), and every `host.request` envelope is scope-checked in `host.ts` before dispatch.
- Grep to confirm (developer machine): `grep -E "@/lib/(github|inbox|projects|db|audit)" code/src/components/modules/ContentModuleView.tsx` returns **0** runtime matches.

**Pass/Fail:** [ ] PASS  [ ] FAIL
**Notes:**

---

### Scenario 8: Manifest parse + reject (malformed `module.yml`)

**Requirement coverage:** MODULE-01

**Pre-conditions:** Operator signed in; access to a test repo where malformed `module.yml` fixtures can be placed (or distinct test repos / sub-paths per case).

**Steps:**
For each of the three malformed cases below, paste the repo URL into the module list paste-URL input and attempt to install:
1. **Bad semver:** `module.yml` with `version: not-a-semver`.
2. **Disallowed module_type:** `module.yml` with `module_type: code` (code modules are not supported in v2.1.2).
3. **Path traversal entry_point:** `module.yml` with `entry_point: ../escape.md` (or `icon: /abs/path`).

**Expected outcome:**
- Each install attempt is **REJECTED** — the `POST /api/modules` route returns **422** with a `manifest_invalid` error (the paste-URL manifest is routed through the SAME `parseManifest` zod guards as first-party — there is no second validation path). The error surfaces inline in the consent / install UI.
- **NO `ModuleInstall` row is created** for any of the three malformed cases — verify `GET /api/modules` (or `db.moduleinstalls`) shows no row for the rejected ids.
- Specifically:
  - bad semver → rejected (zod semver refine),
  - `module_type: code` → rejected (`content`-only enforcement in v2.1.2),
  - `entry_point: ../escape` (or leading-`/` `icon`) → rejected (path-traversal guard on `entry_point` + `icon`).

**Pass/Fail:** [ ] PASS  [ ] FAIL
**Notes:**

---

### Scenario 9: Share publicly — request → host accept → canonical commit

**Requirement coverage:** MODULE-11

**Pre-conditions:** Guides enabled (Scenario 3); operator has BOTH a `member` and a `host` account; App has `Contents: RW` + `Issues: RW`.

**Steps (as `member`):**
1. On a piece of local Guides/Resources content, click **"Share publicly"** (the `SharePubliclyButton`). The modal opens.
2. Fill **title** + **body**, pick target sub-folder **`guides`**, and submit.
3. Observe the success toast / returned inbox-item link.

**Expected outcome (member side):**
- `POST /api/modules/share` succeeds; a **PC-03 inbox item** (GitHub Issue) is created on `example-org/teamsync-modules` via the Phase 17 `createIssue` lib-gate.
- The inbox item is **assigned to the `host`** account (host-admin resolution, OD-4) and carries the **`share-publicly`** label (plus the module id label).
- The success toast links to the inbox item's **`html_url`** (clicking opens it on github.com).

**Steps (as `host`):**
4. Sign in as the `host` account; open the inbox item created above.
5. **Accept** the request via the admin accept action (`POST /api/modules/share/[inboxNumber]`), providing the target path + content.

**Expected outcome (host side):**
- The content is **committed to `guides/`** in `example-org/teamsync-modules` (verify on github.com — the commit is **`teamsync-app[bot]`-authored**, App identity per OD-5 / LM8). The committed path is confined to `guides/`|`resources/` (the route validates the `target_subfolder` enum + sanitizes the filename — a `..` payload cannot escape the sub-folder).
- The **inbox item is CLOSED** after the accept.
- The Guides module content now reflects the new file after the cache TTL expires OR a `?refresh=1` content fetch (Scenario 6 mechanism).

**Pass/Fail:** [ ] PASS  [ ] FAIL
**Notes:**

---

### Scenario 10: Share publicly — host deny (no commit)

**Requirement coverage:** MODULE-11

**Pre-conditions:** A second `share-publicly` inbox item exists (repeat Scenario 9 steps 1–3 as `member` to create one); operator signed in as `host`.

**Steps (as `host`):**
1. Open the second `share-publicly` inbox item.
2. **Deny** it with a reason (via the admin deny action on `POST /api/modules/share/[inboxNumber]`).

**Expected outcome:**
- The inbox item is **CLOSED with the deny reason recorded** (the reason appears as a comment / in the close).
- **NO commit** is made to `example-org/teamsync-modules` — verify on github.com the canonical repo has no new commit for the denied request (deny is close-only, no `commitAndPush`).

**Pass/Fail:** [ ] PASS  [ ] FAIL
**Notes:**

---

### Scenario 11: Admin gate — member cannot accept / deny / seed (403)

**Requirement coverage:** MODULE-11 (security — T-18-16)

**Pre-conditions:** Operator signed in as the **`member`** account; at least one open `share-publicly` inbox item exists (from Scenario 9/10).

**Steps (as `member`):**
1. Attempt the accept/deny action directly: `POST /api/modules/share/<inboxNumber>` (accept or deny payload).
2. Attempt the seed directly: `POST /api/modules/seed`.

**Expected outcome:**
- BOTH requests return **403** with an **`admin_only`** error (the host-gate rejects `user.role !== 'host'`).
- **No canonical-repo write occurs** — verify github.com `example-org/teamsync-modules` has no new commit and the targeted inbox item is unchanged (still open / not modified by the member's attempt).

**Pass/Fail:** [ ] PASS  [ ] FAIL
**Notes:**

---

### Scenario 12: Disable a module + navbar removal (grants retained)

**Requirement coverage:** MODULE-04, MODULE-07

**Pre-conditions:** Scenario 5 completed — both **Guides** and **Resources** are enabled and appear in the navbar.

**Steps:**
1. In the module list, **disable** "Resources" via the enable/disable toggle (`PATCH /api/modules/org.example.resources { enabled: false }`).
2. Observe the navbar.
3. Inspect `GET /api/modules` (or `db.moduleinstalls.findOne({ module_id: 'org.example.resources' })`).

**Expected outcome:**
- The **"Resources"** navbar entry **disappears** (only enabled modules render nav entries).
- **"Guides"** AND the original chrome (**Projects / Team / Inbox / Digest** + bell + profile) all **remain** — only the disabled module's entry is removed (LM5: augment, never remove existing chrome).
- `GET /api/modules` shows the Resources install row with **`enabled: false`** but its **`granted_scopes` are RETAINED** (disable hides the navbar entry + deactivates; it does NOT purge the grant set — full uninstall/purge is deferred to v2.2.X).
- (Optional) re-enabling Resources (`PATCH { enabled: true }`) restores its navbar entry without re-prompting for already-granted scopes.

**Pass/Fail:** [ ] PASS  [ ] FAIL
**Notes:**

---

### Scenario 13: AuditLog rows present for module lifecycle

**Requirement coverage:** MODULE-12

**Pre-conditions:** Scenarios 1–12 completed; `mongosh` / Compass access to the production DB.

**Steps:**
1. Query the AuditLog collection for Phase 18 module actions, e.g.:
   ```javascript
   db.auditlogs.find(
     { action: { $regex: /^module_/ } },
     { action: 1, module_id: 1, module_scope: 1, createdAt: 1 }
   ).sort({ createdAt: -1 }).limit(50)
   ```

**Expected outcome:**
- Rows exist for the actions exercised across Scenarios 1–12:
  - **`module_installed`** (Scenario 3 / 4 — install)
  - **`module_enabled`** (enable)
  - **`module_disabled`** (Scenario 12)
  - **`module_content_fetched`** (Scenario 6 — emitted on a `fresh` fetch only; cache_hit / cache_304 are intentionally not audited)
  - **`module_share_requested`** (Scenario 9/10 — member share request)
  - **`module_share_accepted`** (Scenario 9 — host accept)
  - **`module_share_denied`** (Scenario 10 — host deny)
  - **`module_scope_granted`** (Scenario 4 — present if a sensitive scope was explicitly granted; carries `module_scope: write.repos`)
- Each row carries `module_id` (and `module_scope` for `module_scope_granted`). The action strings match the AuditLog enum (additive Phase 18 block, 42 → 50 actions; prior actions untouched — LM9).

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
- **Image rebuilt + pushed before testing (LM1/LM2):** ___ (yes / no — must be yes)

**status: pending**

Replace the line above with `status: passed` if all 13 scenarios pass. If any
fail, set `status: failed`, list each failing scenario below (scenario number,
which MODULE-XX requirement was violated, step-by-step reproduction, recommended
fix), and re-run `/gsd:plan-phase 18 --gaps` for gap-closure planning.

---

## Phase 18 completion gate

Phase 18 is complete — and PC-04 Module Framework + Guides + Resources is
shippable — **only** when all 13 scenarios above pass and this file is updated to
`status: passed`. The `/gsd:verify-work 18` gate cannot complete until this
runbook walkthrough is recorded here. Any FAIL routes to
`/gsd:plan-phase 18 --gaps`.
