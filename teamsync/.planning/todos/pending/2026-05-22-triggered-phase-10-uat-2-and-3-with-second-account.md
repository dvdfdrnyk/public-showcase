---
title: "Run Phase 10 UAT-2 + UAT-3 when a second GitHub account is available"
created: 2026-05-22
target_milestone: v2.0
priority: medium
trigger: "Second GitHub account not in example-org org + (for UAT-3) ability to toggle primary-email verification on that account"
related:
  - .planning/phases/10-github-auth-storage-hybrid-foundation/10-UAT.md (UAT-2, UAT-3)
  - .planning/phases/10-github-auth-storage-hybrid-foundation/10-VERIFICATION.md (PASS-WITH-NOTES — UAT gate)
---

# Triggered: run Phase 10 UAT-2 + UAT-3 when a second test account is available

## Context

During the 2026-05-22 UAT session, scenarios UAT-2 (org-gate rejection of non-member) and UAT-3 (no-verified-email rejection) were deferred because the verifier (dvdfdrnyk) only had one GitHub account, and that account is an active example-org org owner — so it cannot exercise the rejection paths.

Both scenarios cover **rejection** flows that the Phase 10 code emits via D-NEW-2 (org gate) and D-NEW-4 (verified-email gate). The org-gate rejection path was indirectly observed during UAT-1 setup when a stale user-token (issued before the GitHub App had `Organization Members: Read` permission) caused `verifyOrgMembership` to return false — that produced the exact `oauth_signin_failed_not_in_org` audit + `/login/denied` redirect the test scenarios specify. So the **code path is known to work** at the level of "returns false → redirects + audits"; what was NOT verified is the end-to-end real-GitHub trigger from a genuine non-member account.

## Fires when

The verifier has access to:

1. **A second GitHub account that is NOT a member of the example-org org.** Cannot be dvdfdrnyk (org owner). Can be a personal account, a separately-created throwaway, or a colleague's non-org account if they consent to running the UAT.

2. **(UAT-3 only)** A test GitHub account where the verifier can toggle primary-email verification. Possibilities:
   - A fresh GitHub account whose only email is unverified at creation time (cleanest — no toggling required).
   - The second account from #1 if its primary email is verifiable/unverifiable on demand.
   - Note: GitHub allows removing verification on an email by removing the email from the account and re-adding it. The re-added email lands in unverified state until the user clicks the verification link.

## Scenarios to execute when triggered

### UAT-2 — org-gate rejection (D-NEW-2)

Per `.planning/phases/10-github-auth-storage-hybrid-foundation/10-UAT.md` task `10-06-UAT-2`:

1. Visit `${APP_URL}/login` in a fresh incognito window.
2. Click "Sign in with GitHub". Authorize on GitHub as the **non-example-org** account.
3. Verify browser is 302'd to `${APP_URL}/login/denied` (NOT `/projects`).
4. Verify NO `token` cookie is set.
5. `db.accounts.findOne({ github_id: <rejected-user-github-id> })` returns null (no Account was created).
6. `db.auditlogs.find({ action: 'oauth_signin_failed_not_in_org' }).sort({_id:-1}).limit(1)` returns a row with `success: false` and `account_id: ObjectId('000000000000000000000000')` (SYSTEM_ACTOR_ID).

### UAT-3 — no-verified-email rejection (D-NEW-4)

Per `.planning/phases/10-github-auth-storage-hybrid-foundation/10-UAT.md` task `10-06-UAT-3`:

1. Configure the test account so its primary email is **unverified** on GitHub (Settings → Emails). Test account must be a example-org org member for the email gate to be the rejector (org gate must pass first).
2. Visit `${APP_URL}/login` in a fresh incognito window. Authorize as the unverified-email user.
3. Verify browser is 302'd to `${APP_URL}/login/no-email`.
4. No token cookie. No Account created in mongo.
5. `db.auditlogs.find({ action: 'oauth_signin_failed_no_verified_email' }).sort({_id:-1}).limit(1)` returns row with `success: false` and `account_id: SYSTEM_ACTOR_ID`.
6. Re-verify the email on GitHub. Repeat sign-in via `/login`. Verify happy path now succeeds (token cookie set, redirect to `/projects`, audit `{ action: 'oauth_signin', success: true }`).

## Why kept open (rather than closed as "logic verified, manual test deferred")

The Phase 10 verification scorecard (`10-VERIFICATION.md`) lists UAT as a human gate. Closing UAT-2/UAT-3 without execution would require flipping the verifier verdict from PASS-WITH-NOTES to PASS — but the verifier's notes call out that the rejection-path audits are **not yet observed via real GitHub flows**. Until they are observed, this todo stays open and Phase 10 stays at PASS-WITH-NOTES.

## Estimated effort when triggered

~10 minutes once the second account is available:
- 3-5 min for UAT-2 (sign-in attempt, mongosh check)
- 5-7 min for UAT-3 (email-verification toggle on GitHub, two sign-in attempts, mongosh checks)

## Close-out

When triggered + scenarios PASS:
1. Update `.planning/phases/10-github-auth-storage-hybrid-foundation/10-UAT.md` UAT verdicts table.
2. Append to `10-06-SUMMARY.md` under `## UAT Outcome`.
3. Move this file to `.planning/todos/done/`.
4. If all 10 Phase 10 UAT scenarios now PASS, promote `10-VERIFICATION.md` from PASS-WITH-NOTES to PASS + flip `Plan 10-06` and `Phase 10` from ◐ to ✅ in ROADMAP.md.
