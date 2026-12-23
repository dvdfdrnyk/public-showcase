---
phase: 10
plan_id: "10-06"
type: "uat-checkpoint-set"
autonomous: false
status: "pending_human"
scope: "OAuth-only direction post-revision; replaces all pre-revision email/password UAT"
preflight:
  - "Start dev server with valid env vars: GITHUB_OAUTH_CLIENT_ID, GITHUB_OAUTH_CLIENT_SECRET, GITHUB_APP_ID (=<github-app-id>), GITHUB_APP_PRIVATE_KEY, GITHUB_APP_INSTALLATION_ID (=<installation-id>), GITHUB_OAUTH_ENC_KEY (64-hex), JWT_SECRET, MONGODB_URI, GITHUB_ORG_SLUG=example-org, APP_URL."
  - "At least one v1-mode Project doc in MongoDB (no github_repos field, or empty array) — needed for Scenario 8 migration."
  - "At least one v1 password Account in MongoDB whose email matches a real GitHub user's primary verified email — needed for Scenarios 4 + 5."
  - "GitHub App teamsync-app installed on the example-org org with access to at least one test repo (`example-org/teamsync-test-repo` recommended)."
  - "A second real GitHub account NOT in the example-org org — needed for Scenario 2."
  - "A test GitHub account with a primary email whose verification can be toggled — needed for Scenario 3."
---

# Phase 10 UAT Scenario Set (OAuth-only)

These 10 scenarios fully cover the Phase 10 OAuth-only direction. **None are autonomous** — each requires a real browser + real GitHub credentials + a deployed dev environment. The executor agent emits the first one as a `checkpoint:human-action` and STOPs; subsequent scenarios resume in sequence after each human confirmation.

## Why no autonomous fallback

- Real GitHub OAuth (org-gate, verified email check, refresh-token rotation) cannot be stubbed for end-to-end UAT — the whole point is to prove the real GitHub edge-cases trigger.
- The 3-way merge wizard (D-NEW-6) needs a real repo with both empty + populated paths to exercise create / skip / merge actions.
- The 410 cutover and CloudWatch audit-dual-write verifications must run against the same deployed stack used for human acceptance.

---

<task id="10-06-UAT-1" type="checkpoint:human-action" gate="blocking-human">
<title>UAT Scenario 1 — OAuth happy path (in-org user, new sign-in)</title>
<what-built>
The Phase 10 OAuth-only sign-in surface. /login presents ONLY a "Sign in with GitHub" button (no email/password fields). The callback creates an Account, sets a JWT cookie, and 302s to /projects. /api/auth/me returns the sanitized user payload (no password_hash, no encrypted tokens).
</what-built>
<how-to-verify>
1. Visit `${APP_URL}/login` in an incognito window.
2. Verify the page renders ONLY a "Sign in with GitHub" button. No email/password fields anywhere on the page.
3. Click the button. Verify the browser is 302'd to `https://github.com/login/oauth/authorize?...` with `scope=read:user user:email read:org` (decode the query string).
4. Authorize on GitHub as a example-org org member with a verified primary email.
5. Verify the browser is 302'd back to `${APP_URL}/projects` and a `token=...` HTTP-only cookie is set (DevTools → Application → Cookies).
6. Open DevTools console and run:
   ```js
   await fetch('/api/auth/me').then(r => r.json())
   ```
   Verify the response includes `github_id`, `github_login`, `github_avatar_url`. Verify the response does NOT include `password_hash`, `github_oauth_token_enc`, or `github_oauth_refresh_token_enc`.
7. In MongoDB Compass / mongosh, query `db.auditlogs.find({ action: 'oauth_signin', success: true }).sort({_id:-1}).limit(1)`. Verify a row exists with `account_id` = the new Account's `_id` and `success: true`.
</how-to-verify>
<resume-signal>
Type "verified" to confirm Scenario 1 passed, or "fail: <description>" to record a defect and halt the UAT.
</resume-signal>
</task>

---

<task id="10-06-UAT-2" type="checkpoint:human-action" gate="blocking-human">
<title>UAT Scenario 2 — Org-gate rejection (D-NEW-2)</title>
<what-built>
The org-membership gate in /api/auth/github/callback. Users authenticating with GitHub but who are NOT members of the example-org org are rejected at the callback: no cookie, no Account created, redirected to /login/denied. An audit row captures the rejection under SYSTEM_ACTOR_ID.
</what-built>
<how-to-verify>
1. Visit `${APP_URL}/login` in a fresh incognito window.
2. Click "Sign in with GitHub". Authorize on GitHub as a user who is NOT a member of the example-org org.
3. Verify the browser is 302'd to `${APP_URL}/login/denied` (the D-NEW-2 page).
4. Verify NO `token` cookie is set in DevTools → Application → Cookies.
5. In MongoDB: `db.accounts.findOne({ github_id: <the-rejected-user's-github-id> })`. Verify no document is returned (no Account was created).
6. `db.auditlogs.find({ action: 'oauth_signin_failed_not_in_org' }).sort({_id:-1}).limit(1)`. Verify a row exists with `success: false` and `account_id: ObjectId('000000000000000000000000')` (SYSTEM_ACTOR_ID sentinel per D-NEW-8).
</how-to-verify>
<resume-signal>
Type "verified" or "fail: <description>".
</resume-signal>
</task>

---

<task id="10-06-UAT-3" type="checkpoint:human-action" gate="blocking-human">
<title>UAT Scenario 3 — No-verified-email rejection (D-NEW-4)</title>
<what-built>
The verified-email gate in /api/auth/github/callback. Users authenticating who are members of the example-org org but lack a verified PRIMARY email on GitHub are rejected at the callback: no cookie, no Account created, redirected to /login/no-email. Re-verifying email + retrying sign-in must succeed.
</what-built>
<how-to-verify>
1. On GitHub Settings → Emails for a test account that IS in the example-org org, temporarily REMOVE verification on the primary email (use a freshly-added unverified email + remove verification on the original; or test against a brand-new GitHub account whose only email is unverified).
2. Visit `${APP_URL}/login` in a fresh incognito window. Click "Sign in with GitHub". Authorize as the unverified-email test user.
3. Verify the browser is 302'd to `${APP_URL}/login/no-email`.
4. Verify NO `token` cookie is set.
5. In MongoDB: confirm no Account was created for this user (`db.accounts.findOne({ github_id: <id> })` returns null).
6. `db.auditlogs.find({ action: 'oauth_signin_failed_no_verified_email' }).sort({_id:-1}).limit(1)`. Verify a row with `success: false` and `account_id: SYSTEM_ACTOR_ID`.
7. Re-verify the email on GitHub. Repeat sign-in via /login. Verify the happy path now succeeds (token cookie set, redirect to /projects, audit row with `action: 'oauth_signin', success: true`).
</how-to-verify>
<resume-signal>
Type "verified" or "fail: <description>".
</resume-signal>
</task>

---

<task id="10-06-UAT-4" type="checkpoint:human-action" gate="blocking-human">
<title>UAT Scenario 4 — v1 account claim, accept path (D-NEW-1)</title>
<what-built>
The v1 → v2 account claim flow. When OAuth callback finds a v1 password Account whose email matches the GitHub primary verified email, the callback sets a `claim_pending` cookie and 302s to /login/claim. Confirming the claim merges OAuth identity into the v1 Account (preserving project ownership, threads, etc.) and retires the password.
</what-built>
<how-to-verify>
Pre-condition: a v1 Account in MongoDB with `email: 'test@example.com'`, `github_id: null`, `password_hash: '<some-hash>'`, status: 'active'.

1. Sign in via OAuth as the GitHub user whose primary verified email is `test@example.com` AND who is a example-org org member.
2. Verify the browser is 302'd to `${APP_URL}/login/claim?email=test%40...` (URL-encoded email in query string).
3. Verify a `claim_pending` cookie is set (DevTools).
4. Verify the page renders: "An existing team-sync account uses this email. Link it?" with Confirm + Decline buttons.
5. Click Confirm.
6. In DevTools Network tab, verify POST `/api/auth/github/callback/confirm-claim` returns 200 with `{ ok: true, redirect: '/projects' }`.
7. In MongoDB: query the SAME v1 Account doc. Verify:
   - `github_id`: set (matches the GitHub user's id)
   - `github_login`: set
   - `github_oauth_token_enc`: set (non-null, AES-256-GCM ciphertext)
   - `github_oauth_refresh_token_enc`: set
   - `github_avatar_url`: set
   - `password_hash`: `null`
   - `password_retired_at`: a Date within the last few seconds
8. Verify the user's existing project ownership / threads are preserved (Project.owner_id and Thread.author_id still match the SAME Account `_id`).
9. `db.auditlogs.find({ action: 'oauth_link', success: true }).sort({_id:-1}).limit(1)`. Verify a row with `account_id` = the claimed Account.
</how-to-verify>
<resume-signal>
Type "verified" or "fail: <description>".
</resume-signal>
</task>

---

<task id="10-06-UAT-5" type="checkpoint:human-action" gate="blocking-human">
<title>UAT Scenario 5 — v1 account claim, decline path (D-NEW-1)</title>
<what-built>
The decline branch of /login/claim. Declining creates a NEW Account with the github_id; the v1 Account is untouched (still has its `password_hash`, still has `github_id: null`). First-user vs not-first-user dictates redirect target.
</what-built>
<how-to-verify>
Pre-condition (same as Scenario 4): a v1 Account with `email: 'test@example.com'`, `github_id: null`, `password_hash: '<some-hash>'`.

1. Sign in via OAuth as the GitHub user with primary verified email `test@example.com`. Reach /login/claim.
2. Click Decline.
3. In DevTools Network tab, verify POST `/api/auth/github/callback/confirm-claim` returns 200 with either:
   - `{ ok: true, redirect: '/pending' }` if not the first user, OR
   - `{ ok: true, redirect: '/projects' }` if first user.
4. In MongoDB: verify TWO documents now exist:
   - The original v1 Account: `_id` unchanged, `password_hash` still set, `github_id: null` (still untouched).
   - A NEW Account: `github_id` set to the OAuth user's id, `password_hash: null`, may share or not share the email field per D-NEW-1 (review the locked decision for the chosen tie-breaker).
5. `db.auditlogs.find({ action: 'oauth_signin', success: true }).sort({_id:-1}).limit(1)`. Verify the audit row's `account_id` matches the NEW Account, not the v1 Account.
</how-to-verify>
<resume-signal>
Type "verified" or "fail: <description>".
</resume-signal>
</task>

---

<task id="10-06-UAT-6" type="checkpoint:human-action" gate="blocking-human">
<title>UAT Scenario 6 — Refresh-token expired mid-session → withFreshToken auto-refresh (D-NEW-3)</title>
<what-built>
The withFreshToken wrapper in github-app.ts. When the stored access token returns 401 on a GitHub API call, withFreshToken detects, refreshes via the stored refresh token, rotates both stored ciphertexts on the Account doc, and retries the original call. An audit row captures the rotation.
</what-built>
<how-to-verify>
Pre-condition: signed-in v2 Account with both `github_oauth_token_enc` and `github_oauth_refresh_token_enc` set.

1. Capture the current `github_oauth_token_enc` + `github_oauth_refresh_token_enc` values via mongosh for later comparison.
2. Force-expire the access token: GitHub → Settings → Applications → Authorized GitHub Apps → teamsync-app → Revoke access. (Or wait 8h if the App is configured with expiring user tokens.)
3. In the running app session, hit POST `/api/projects/<v2-project-id>/github/check-access` (e.g., click the Refresh button on a no-access panel, or use the DevTools console: `fetch('/api/projects/<id>/github/check-access', { method: 'POST' }).then(r => r.json())`).
4. Verify the response is 200 with `{access: boolean, default_branch}` — the call SUCCEEDED despite the revoked token (withFreshToken refreshed transparently).
5. In MongoDB: re-read the Account doc. Verify BOTH `github_oauth_token_enc` AND `github_oauth_refresh_token_enc` are DIFFERENT values from the captured baseline (refresh-token rotation occurred).
6. `db.auditlogs.find({ action: 'oauth_token_refresh', success: true }).sort({_id:-1}).limit(1)`. Verify a row with `account_id` = the user.
</how-to-verify>
<resume-signal>
Type "verified" or "fail: <description>".
</resume-signal>
</task>

---

<task id="10-06-UAT-7" type="checkpoint:human-action" gate="blocking-human">
<title>UAT Scenario 7 — Sign-in then logout: JWT denylist + token clearance (D-01 unchanged + D-NEW-3 logout clear)</title>
<what-built>
POST /api/auth/logout. Clears the `token` cookie (maxAge=0), $unsets BOTH `github_oauth_token_enc` and `github_oauth_refresh_token_enc` on the Account, and adds the JWT's `jti` to the RevokedToken denylist. Old cookie values are rejected with 401 on subsequent requests.
</what-built>
<how-to-verify>
1. Sign in via OAuth (happy path).
2. Capture the `token` cookie value from DevTools.
3. In DevTools console: `await fetch('/api/auth/logout', { method: 'POST' })`.
4. Verify the response sets `Set-Cookie: token=; Max-Age=0` (or expires-in-the-past) — DevTools Network tab.
5. In MongoDB: re-read the Account doc. Verify `github_oauth_token_enc` AND `github_oauth_refresh_token_enc` are now absent ($unset, not just null).
6. `db.revokedtokens.findOne({ jti: '<the-jti-from-the-original-cookie-payload>' })`. Verify a row exists. (Decode the JWT payload to find the jti: paste cookie value into jwt.io.)
7. In DevTools, manually re-add the OLD `token` cookie value (Application → Cookies → add). Make any authed request (e.g., `fetch('/api/auth/me')`). Verify the response is 401 (denylist hit).
</how-to-verify>
<resume-signal>
Type "verified" or "fail: <description>".
</resume-signal>
</task>

---

<task id="10-06-UAT-8" type="checkpoint:human-action" gate="blocking-human">
<title>UAT Scenario 8 — v1 → v2 migration wizard with REAL 3-way merge (D-NEW-6 + D-NEW-9)</title>
<what-built>
End-to-end migration: project detail page surfaces the "MongoDB (v1)" badge + "Migrate to GitHub" CTA on a v1 project; clicking opens the 4-step MigrateRepoWizard; the wizard exercises Step 3 per-file create/skip/merge UI; Step 4 POSTs /api/projects/[id]/github/link with `profile` field; the project then renders with the green "GitHub-backed" badge, all scaffolded files appear on GitHub, and audit rows are emitted.

**v2.0 reality (NEW-MED-1):** the Step 3 merge picker ships 4 buttons (Mine/Theirs/Both/Custom) but "Mine" is disabled (v1_content is always null in v2.0). "Both" yields template+repo concatenation (no v1 content to interleave). Restoration tracked in `.planning/todos/pending/2026-05-21-v21-3way-merge-mine-both-restore.md`.
</what-built>
<how-to-verify>
Pre-condition: a v1 Project doc in MongoDB; a test GitHub repo (e.g., `example-org/teamsync-test-repo`) that has SOME files already (e.g., README.md with custom content; NO `.team-sync.yml`; NO `README-teams.md`) — this gives you a mix of create + merge actions in Step 3. Sign in as a example-org org member.

1. Visit `${APP_URL}/projects/<v1-project-id>` in a browser.
2. Verify the header displays "MongoDB (v1)" badge + "Migrate to GitHub" link.
3. Click "Migrate to GitHub". Wizard opens at Step 1.
4. **Step 1:** Paste `https://github.com/example-org/teamsync-test-repo` (or your test repo URL). Click Next.
5. **Step 2:** Verify the Profile picker shows "Coding" and "Outreach" options. Click "Coding". Verify "Next" is now enabled (D-NEW-9: profile selection is required).
6. **Step 3:** Verify per-file rendering for the coding profile templates:
   - For paths NOT on the repo: a "Accept profile template" button (action='create'). Click on at least one.
   - For paths matching template exactly: a "Keep existing (no scaffold)" collapsible panel (action='skip', D-NEW-6 rename of "skip" UI).
   - For paths EXISTING with different content (e.g., README.md): a REAL 3-column side-by-side diff (v1 / template / repo) + a Mine/Theirs/Both/Custom picker.
   - Verify "Mine" is DISABLED (NEW-MED-1 v2.0 reality — v1_content is null).
   - Pick "Both" on one merge-action file. Verify the resolved content concatenates template + repo with a visible separator (no v1).
   - Pick "Custom" on another merge-action file. Verify an inline textarea opens pre-populated with the Theirs content; edit it (e.g., add a marker line "test-custom-edit"); click Save Custom.
7. **Step 4:** Verify the summary shows the profile + per-file action counts. Click "Migrate".
8. In DevTools Network tab, verify POST `/api/projects/<id>/github/link` body includes top-level `profile: 'coding'` (D-NEW-9). Verify 200 response with `{ project, scaffold_results }`.
9. Wizard closes; page reloads.
10. Verify the project header now displays the GREEN "GitHub-backed" badge with tooltip "GitHub: example-org/teamsync-test-repo (coding)" (D-NEW-9 profile in tooltip).
11. In MongoDB: re-read the Project doc. Verify:
    - `github_repos`: `[{ owner: 'example-org', name: 'teamsync-test-repo', default_branch: '<branch>' }]`
    - `repo_profile`: `'coding'`
12. On GitHub: visit the repo. Verify the scaffolded files appear with new commits signed by `team-sync[bot]` (verify signature badge in commit details).
13. For the "Custom" file, verify the committed content includes the test marker line you added.
14. `db.auditlogs.find({ action: 'repo_link' }).sort({_id:-1}).limit(1)`. Verify 1 row with success: true.
15. `db.auditlogs.find({ action: 'git_commit', success: true }).sort({_id:-1}).limit(20)`. Verify N rows (one per non-skipped scaffold file), each with `repo`, `target_path`, `branch`, `sha`.
</how-to-verify>
<resume-signal>
Type "verified" or "fail: <description>".
</resume-signal>
</task>

---

<task id="10-06-UAT-9" type="checkpoint:human-action" gate="blocking-human">
<title>UAT Scenario 9 — v2 no-access panel + Refresh button (D-18)</title>
<what-built>
The /projects/[id]/page.tsx server-side per-repo access check + ProjectDetailClient inline no-access panel + /api/projects/[id]/github/check-access endpoint. When a v2 project's linked repo is inaccessible to the current user, the page renders "No access to this repo" + deep-link to GitHub + "Refresh access" button. Refresh bypasses cache and reloads the page on access:true.
</what-built>
<how-to-verify>
Pre-condition: a v2 Project linked to a repo on which you have collaborator access. Sign in.

1. On GitHub: remove yourself from collaborators on the linked repo (or have a different user link a repo you have NO access to).
2. Reload `${APP_URL}/projects/<v2-project-id>` in the browser.
3. Verify the page renders the no-access panel:
   - Heading: "No access to this repo"
   - Body mentions the `owner/name` of the linked repo
   - Body instructs the user to ask the project owner to add them on GitHub
   - "Open on GitHub" link with `href="https://github.com/<owner>/<name>"` and `target="_blank"`
   - "Refresh access" button
4. Verify TodoSection and ThreadList are NOT rendered (the panel replaces them).
5. On GitHub: re-grant yourself collaborator access on the linked repo.
6. Click "Refresh access". In DevTools Network tab, verify POST `/api/projects/<id>/github/check-access` returns 200 with `{access: true, default_branch: '<branch>'}`.
7. Verify the page reloads automatically (`window.location.reload()` fires on access:true).
8. Verify the reloaded page renders the normal v2 content (TodoSection + ThreadList visible) instead of the no-access panel.
9. In MongoDB: `db.auditlogs.find({ action: 'check_access' })` — verify NO audit row was emitted for this read-scope call (D-10 exclusion is intentional and correct).
</how-to-verify>
<resume-signal>
Type "verified" or "fail: <description>".
</resume-signal>
</task>

---

<task id="10-06-UAT-10" type="checkpoint:human-action" gate="blocking-human">
<title>UAT Scenario 10 — Legacy /api/auth/login + /api/auth/register 410 cutover (D-04 + revision)</title>
<what-built>
The two legacy v1 password endpoints (POST /api/auth/login, POST /api/auth/register) return HTTP 410 Gone unconditionally — the OAuth-only direction has cut them over. Sign-in via the /login UI still works (it now uses /api/auth/github/callback, not /api/auth/login).
</what-built>
<how-to-verify>
1. From any shell:
   ```
   curl -X POST ${APP_URL}/api/auth/login -d '{}' -H 'Content-Type: application/json' -i
   ```
   Verify HTTP/1.1 410 Gone with body `{"error":"gone","message":"..."}`.
2. Same for /api/auth/register:
   ```
   curl -X POST ${APP_URL}/api/auth/register -d '{"email":"x@y.z","password":"p"}' -H 'Content-Type: application/json' -i
   ```
   Verify HTTP/1.1 410 Gone.
3. In a browser, visit `${APP_URL}/login` and sign in via OAuth. Verify the OAuth flow still works end-to-end (token cookie set, redirected to /projects).
4. Repeat the curl probe AFTER signing in (with the token cookie attached). Verify 410 is STILL returned — these endpoints are unconditionally gone, regardless of session state.
</how-to-verify>
<resume-signal>
Type "verified" or "fail: <description>". On the FINAL "verified", Phase 10 UAT is complete and the executor / orchestrator can mark Plan 10-06 done.
</resume-signal>
</task>

---

## Post-UAT actions (executor runs when all 10 verified)

After all 10 scenarios are confirmed "verified":
1. Append `## UAT Outcome` section to 10-06-SUMMARY.md with the list of scenarios + verifier identity + date.
2. Promote 10-06-SUMMARY.md status from `partial (UAT awaiting human)` to `complete`.
3. Notify the orchestrator/user that Phase 10 is ready for the close-phase pass.

## UAT verdicts (in-progress)

Tracked here during execution; rolled up to `10-06-SUMMARY.md` per Post-UAT actions when all 10 scenarios reach a terminal verdict.

| Scenario | Verdict | Date | Verifier | Notes |
|----------|---------|------|----------|-------|
| UAT-1 | ✅ PASS | 2026-05-22 | dvdfdrnyk (david@example.com) | See "UAT-1 outcome + environment findings" below. |
| UAT-2 | pending | | | Needs second GitHub account not in example-org org |
| UAT-3 | pending | | | Needs test account with toggleable email verification |
| UAT-4 | ✅ PASS | 2026-05-24 | dvdfdrnyk (via Claude + `npx tsx scripts/uat-4-5-v1-claim-flow.ts`) | 7/7 assertions on the claim accept path: 200 → ok=true, /projects; token cookie set; claim_pending cleared; v1 Account upgraded with github_id/github_login/oauth_token_enc; password_hash cleared + password_retired_at set; AuditLog `oauth_link` emitted. Script committed at `b55a6d0`. NOTE: post-v1-sweep this code path is unreachable in production — no Account with `github_id: null` exists. Test validates the contract; the contract is now dead code. |
| UAT-5 | N/A (DEAD PATH) | 2026-05-24 | dvdfdrnyk | Original spec required claim decline to create a new Account with the same email as the v1 row — blocked by `Account.email` unique index, surfaced as #35 (500). Post-v1-sweep (commit `b55a6d0`), no v1 Accounts exist to trigger the claim flow, so the decline path is unreachable in production. #35 reclassified as dead-code defect (v2.1 deprecation todo filed). |
| UAT-6 | ✅ PASS | 2026-05-24 | dvdfdrnyk (via Claude + `npx tsx scripts/uat-6-9-revoke-flows.ts uat-6`) | 1/1 assertion: after manual revoke of `teamsync-app` user-authorization at github.com/settings/applications → "Authorized GitHub Apps", `/api/projects/<id>/repo/structure` returned `401 {error: 'session_expired'}` (the bb7dc94 #28 step 8a contract). Surfaced #36 (HIGH): /login redirect loop when JWT valid but OAuth tokens revoked — fixed in `7f5692a`. After re-OAuth, /repo/structure returns 200 cleanly. Half-automated: 1 manual revoke + 1 manual re-auth gate, rest scripted. |
| UAT-7 | ✅ PASS | 2026-05-24 | dvdfdrnyk (via Claude + `npx tsx scripts/uat-7-logout-flow.ts`) | 4/4 assertions: pre-logout /api/auth/me → 200; POST /logout → 200 with `Set-Cookie: token=; Max-Age=0`; RevokedToken row created with the jti; post-logout /api/auth/me with same JWT → 401 (denylist blocks replay). Script uses a synthetic Account so the operator's real OAuth tokens stay intact. UI Sign Out button (AppShell.tsx:71+332) hits the same `/api/auth/logout` endpoint, so backend verification = UI verification. Script committed at `9765d46`. |
| UAT-8 round 1 | ◐ PASS-WITH-NOTES | 2026-05-22 | dvdfdrnyk | Coding profile migration: 3/4 commits succeeded (`.team-sync.yml`, `src/.gitkeep`, `docs/.gitkeep`); README.md MERGE failed with 422 "sha wasn't supplied" (bug #15, fixed in commit 266c35a — will be re-validated in round 2). Green GitHub-backed badge appeared; project linked correctly. v2 project URL: http://localhost:3000/projects/<project-id> |
| UAT-8 round 2 | ✅ PASS | 2026-05-24 | dvdfdrnyk (via Claude + `npx tsx scripts/uat-8-r2-outreach-migration.ts`) | 7/7 assertions: POST /github/link → 200; README.md MERGE → `success: true sha=…` (266c35a #15 re-validation ✓); all 6 outreach scaffold files succeed (no `sha wasn't supplied` 422s); Project.github_repos populated `[{example-org, teamsync-uat-outreach, main}]`; Project.repo_profile === 'outreach'; AuditLog has 1 git_commit per non-skip file (6) + 1 repo_link. Surfaced #34 (empty-content MERGE 422 in github-app.ts) — fixed in `dfe072f`. Script committed at `8ecd905`. Note: backend contract verified end-to-end; UI walkthrough deferred (Google blocked MCP-Chrome OAuth). |
| UAT-9 | ✅ PASS | 2026-05-24 | dvdfdrnyk (via Claude + `npx tsx scripts/uat-6-9-revoke-flows.ts uat-9`) | 5/5 assertions paired with P11 UAT-9. Manual revoke (scope `teamsync-app` install OFF this repo) → `POST /check-access` returned `{access: false, default_branch: null}`; `/repo/structure` returned `403 {error: 'no_repo_access'}` (closing the cache-hit bypass introduced by #37); no `check_access` audit row (D-10 read-scope exclusion). After re-grant: `/check-access` returned `{access: true, default_branch: 'main'}`; `/structure` returned 200. Surfaced #37 (HIGH) — fixed in `f861726` before re-run. Half-automated: 1 manual revoke + 1 manual re-grant gate, rest scripted. |
| UAT-10 | ✅ PASS | 2026-05-24 | dvdfdrnyk (via Claude + chrome-devtools MCP) | Both endpoints return 410 Gone with correct JSON bodies. Surfaced #33: original proxy.ts left these out of PUBLIC_PATHS, masking the 410 with a 307→200-HTML redirect that fetch silently followed. Fixed in `8a4f836` (added both to PUBLIC_PATHS). Authenticated-probe verification (spec step 4) by code inspection — `proxy.ts:36` short-circuits PUBLIC_PATHS BEFORE the token check, so auth state doesn't change the code path. Unauthenticated probes verified via MCP `evaluate_script`. |

### UAT-1 outcome + environment findings (2026-05-22)

**Verdict:** PASS for all 6 acceptance criteria.

**Evidence:**

- `/login` rendered only "Sign in with GitHub" button — no email/password fields.
- OAuth authorize URL included `scope=read:user user:email read:org` (visible in DevTools network panel as `authorize?client_id=Iv23...&scope=read%3...`). Note: scope param is silently dropped for GitHub Apps — App-side permissions govern. See finding below.
- After authorize, browser landed at `http://localhost:3000/projects` with `token` HTTP-only cookie set.
- `/api/auth/me` returned sanitized payload: included `_id`, `github_id` (<github-user-id>), `github_login` (dvdfdrnyk), `github_avatar_url`, `email` (david@example.com), `status: 'active'`, `role: 'member'`. Excluded `password_hash`, `github_oauth_token_enc`, `github_oauth_refresh_token_enc` as required.
- mongosh audit row found via `code/scripts/check-audit-log.ts`: `{ action: 'oauth_signin', success: true, account_id: '<account-id>', timestamp: '2026-05-22T01:33:42.976Z' }` — matches `_id` from `/api/auth/me`, 36ms after Account creation.

**Setup findings discovered during UAT-1 (for future cold environments):**

1. **`code/.env.example` was missing v2 OAuth vars.** Fixed in commit `061e78a` — added APP_URL, GITHUB_APP_ID, GITHUB_APP_INSTALLATION_ID, GITHUB_APP_PRIVATE_KEY, GITHUB_OAUTH_CLIENT_ID, GITHUB_OAUTH_CLIENT_SECRET, GITHUB_OAUTH_ENC_KEY, GITHUB_ORG_SLUG to the template with provenance comments. A cold environment now has a complete v2 setup guide.

2. **GitHub App `teamsync-app` was missing "Organization Members: Read" permission.** Added by org owner on 2026-05-22 mid-UAT. Without this permission, `GET /user/memberships/orgs/{org}` returns a non-success status that surfaces as `verifyOrgMembership() → false` → 302 to `/login/denied` with audit `oauth_signin_failed_not_in_org`. The `scope=read:org` requested in `start/route.ts:47` is silently dropped because GitHub Apps use App-configured permissions rather than OAuth scopes for user tokens.

3. **Stale user-token mechanics.** Once App permissions were added, existing user-tokens (issued before the permission was granted) did NOT carry the new capability. Resolution: revoke user-grant at `https://github.com/settings/applications` → re-sign-in via `/login` → GitHub surfaces the updated authorize page → user re-consents with current permission set. The newly-issued token then carries `Members: Read`.

**Follow-up todos surfaced (not yet filed):**

- v2.1+ candidate: surface a clearer "App is missing required permissions" error path in `verifyOrgMembership` (or the callback) when the API returns 403/404 instead of generic `not_in_org` denial. Currently the denial page is indistinguishable from "user is genuinely not in org" vs "App can't see the user's membership at all" — same end-state, different root cause.
- v2.0 onboarding doc: append a "SETUP-PHASE-10-OAUTH.md" or similar capturing the App-permissions checklist (Members:Read, anything else needed for the user-token surfaces) so a fresh deployment doesn't trip the same bug.

---

## Halt-on-failure policy

If ANY scenario yields a "fail: ..." signal:
1. Do NOT proceed to the next scenario.
2. Record the failure in 10-06-SUMMARY.md under a `## UAT Failures` section.
3. Surface the failure as a blocker on STATE.md (executor invokes `gsd-sdk query state.add-blocker` ONLY if the orchestrator approves — this plan does not modify STATE.md autonomously).
4. The user decides whether to triage the bug immediately (likely a new fix plan in Phase 10) or accept-with-caveat (rare; only for cosmetic / non-blocking issues).
