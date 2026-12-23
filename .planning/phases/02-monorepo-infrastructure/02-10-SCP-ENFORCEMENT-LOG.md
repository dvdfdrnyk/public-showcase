# Plan 02-10 SCP Enforcement Log

**Status:** COMPLETE — all 3 SCPs in enforce mode. Event #1 PASS (2026-05-14); Event #2 PASS (2026-05-16); Event #3 PASS (2026-05-17).

**Decision anchors:** D-28-Per-SCP-Procedure (10-step lifecycle), D-17b-SCP-Exemption-Pattern, D-17b-Lifecycle (StandardSCPEnforcer on-demand permission set), `<execution-checklist-iam>` step 18

---

## Per-SCP enforcement procedure (10-step lifecycle per D-28)

For each SCP, executed in attended sequence:

1. AWS Console → IAM Identity Center → AWS accounts → mgmt → Assign users → the developer → **StandardSCPEnforcer** permission set
2. AWS access portal → sign in via StandardSCPEnforcer (D-17b session = 1 hour, MFA required)
3. **Exemption-clause sanity check:** verify the target SCP's StandardSCPEnforcer exemption (`ArnNotLike` on `aws:PrincipalArn` matching `arn:aws:sts::*:assumed-role/AWSReservedSSO_StandardSCPEnforcer_*/*`) is present before flipping
4. AWS Console → AWS Organizations → Policies → select target SCP → Edit → flip the `Effect` of the single statement from `Allow` to `Deny`
5. Verify the change persisted (refresh the policy view)
   - **5b. SYNC env-config:** `infra/lib/config/environments.ts` `mgmt.org.scpDeployMode.<scpKey>` set from `'audit'` to `'enforce'`. Commit. `cdk diff Standard-mgmt-Org` should show zero drift. (Without this step, a future `cdk deploy Standard-mgmt-Org` will silently re-revert all 3 SCPs back to audit.)
6. **Enforcement verification (from a SEPARATE StandardInfraDeploy session — new browser tab):** confirm the SCP's effect is now visibly enforced via a controlled test (e.g., attempt a `eu-west-1` API call from staging account; expect AccessDenied)
7. Sign out of StandardSCPEnforcer
8. AWS Console → IAM Identity Center → revoke the StandardSCPEnforcer assignment from the developer (per D-17b on-demand lifecycle)
9. Log the event in this file (table below) AND in `3. Compliance/policies/incident_response.md §SCP Enforcement Log` per D-28-CloudTrail-Pattern
10. **Wait per V5B/V5A:** observe CloudTrail for ≥ 24 hours (or per project decision) for unexpected deny events triggered by the new enforce-mode SCP before flipping the next SCP

---

## Per-event log

Recommended flip order (low-blast-radius first): **DenyNonUsEast1** → **DenyIamUserCreation** → **DenyRootExceptBilling**. Each row populated when the event completes.

### Event #1 — StandardDenyNonUsEast1 — PASS (2026-05-14)

| Field | Value |
|---|---|
| Target SCP name | `StandardDenyNonUsEast1` |
| Target SCP ID | `p-example2` |
| `CreateAccountAssignment` event timestamp | 2026-05-14T23:26:11Z (Thu May 14, 7:26:11 PM EDT) |
| `AssumeRoleWithSAML` (StandardSCPEnforcer assumption) timestamps | 2026-05-14T23:30Z (1st sign-in, MFA presented) + 2026-05-14T23:35Z (re-auth after C-fast patch, MFA SKIPPED — see Notes / compliance notification) |
| `UpdatePolicy` (audit → enforce flip) timestamp | 2026-05-14T23:46:25Z (Thu May 14, 7:46:25 PM EDT) — Effect `Allow` → `Deny` saved via AWS Organizations console as `StandardSCPEnforcer/IDC_USER` |
| Step 5b env-config commit | `33f6cf3` — `feat(02-10): Step 5b — sync env-config for SCP #1 enforce flip` (environments.ts `denyNonUsEast1: 'audit' → 'enforce'`) |
| `cdk diff Standard-mgmt-Org` after Step 5b | **NON-ZERO** drift shown: `[~] AWS::Organizations::Policy ScpDenyNonUsEast1` Content `Effect: "Allow" → "Deny"` plus Output `ScpDeployModeDenyNonUsEast1 audit → enforce`. **This is CFN-template-vs-live drift, NOT CDK-source-vs-live drift** — CDK source and live AWS state both = `Deny`; only CFN's stored template is stale (console flip bypassed CFN). Procedure deviation captured in Notes. |
| Enforcement verification result | **PASS** — `aws ec2 describe-regions --region eu-west-1 --profile standard-staging-StandardInfraDeploy` returned `UnauthorizedOperation` with message `"explicit deny in a service control policy: arn:aws:organizations::111111111111:policy/o-exampleorg/service_control_policy/p-example2"`. Counter-test: us-east-1 returned 17 regions normally. |
| `DeleteAccountAssignment` (StandardSCPEnforcer revoke) timestamp | 2026-05-14T23:54:11Z click (Thu May 14, 7:54:11 PM EDT) — propagation completed 23:54:53Z. Method: IdC console → standard-deployment account → Users and groups tab → select `IDC_USER` → "Change permission sets" → uncheck `StandardSCPEnforcer` (kept `StandardInfraDeploy` checked) → Save changes. |
| Total elapsed time within 1-hour StandardSCPEnforcer session | ~28 min (CreateAccountAssignment 23:26:11Z → DeleteAccountAssignment 23:54:11Z); well inside the 1-hour D-17b limit. |
| V5B/V5A wait period before next SCP | ≥24h. Earliest Event #2 (`StandardDenyIamUserCreationInWorkloads`) start: 2026-05-15T23:54:11Z (Fri May 15, 7:54 PM EDT). |
| Verifier sign-off | the developer (via this session, traced by git commit author + CloudTrail principal `IDC_USER`). |
| Notes | **Three procedural deviations captured during this event** (none invalidate the SCP flip; all logged for audit + forward-trigger remediation). See "Deviations log" section below for full detail. |

### Event #2 — StandardDenyIamUserCreationInWorkloads — PASS (2026-05-16)

| Field | Value |
|---|---|
| Target SCP name | `StandardDenyIamUserCreationInWorkloads` |
| Target SCP ID | `p-example1` |
| `CreateAccountAssignment` event timestamp | 2026-05-16T22:19:55Z (Sat May 16, 6:19:55 PM EDT) |
| `AssumeRoleWithSAML` (StandardSCPEnforcer assumption) timestamp | ~2026-05-16T22:21Z (Sat May 16, ~6:21 PM EDT); MFA presented on initial sign-in. Precise CloudTrail timestamp recoverable via Event history filter `EventName=AssumeRoleWithSAML, UserName=IDC_USER` within window. |
| `UpdatePolicy` (audit → enforce flip) timestamp | ~2026-05-16T22:33Z (Sat May 16, ~6:33 PM EDT) — Effect `Allow` → `Deny` saved via AWS Organizations console as `StandardSCPEnforcer/IDC_USER`. Verified post-save via JSON view refresh. Precise CloudTrail timestamp recoverable via Event history filter `EventName=UpdatePolicy, ResourceArn=arn:aws:organizations::111111111111:policy/o-exampleorg/service_control_policy/p-example1`. |
| Step 5b env-config commit | `2525454` — `feat(02-10): Step 5b — sync env-config for SCP #2 enforce flip` (environments.ts `denyIamUserCreation: 'audit' → 'enforce'`) |
| `cdk diff Standard-mgmt-Org` after Step 5b | **NON-ZERO** drift shown (expected per deviation D3 from Event #1): two `[~] AWS::Organizations::Policy` content changes (`ScpDenyNonUsEast1` and `ScpDenyIamUserCreation` both `Effect: "Allow" → "Deny"`) plus two Output changes (`ScpDeployModeDenyNonUsEast1` and `ScpDeployModeDenyIamUserCreation` both `audit → enforce`). All four deltas are CFN-template-vs-live drift (CDK source and live AWS both = `Deny` for both SCPs; CFN template stale because mgmt-org was never redeployed between Events #1 and #2). Will reconcile on next `cdk deploy Standard-mgmt-Org`. |
| Enforcement verification result | **PASS** — `aws iam create-user --user-name test-scp-block-event2 --profile standard-staging-StandardInfraDeploy` returned `AccessDenied` with message `"User: arn:aws:sts::222222222222:assumed-role/AWSReservedSSO_StandardInfraDeploy_RANDOM_SUFFIX/IDC_USER is not authorized to perform: iam:CreateUser on resource: arn:aws:iam::222222222222:user/test-scp-block-event2 with an explicit deny in a service control policy: arn:aws:organizations::111111111111:policy/o-exampleorg/service_control_policy/p-example1"`. SCP cited explicitly by ARN. No test user created (denied before creation; no cleanup required). |
| `DeleteAccountAssignment` (StandardSCPEnforcer revoke) timestamp | 2026-05-16T22:46:26Z (Sat May 16, 6:46:26 PM EDT). Method: IdC console → standard-deployment account → Users and groups → `IDC_USER` → "Change permission sets" → uncheck `StandardSCPEnforcer` (kept `StandardInfraDeploy` checked) → Save changes. |
| Total elapsed time within 1-hour StandardSCPEnforcer session | ~26 min 31 sec (CreateAccountAssignment 22:19:55Z → DeleteAccountAssignment 22:46:26Z); well inside the 1-hour D-17b limit and ~1.5 min faster than Event #1 (no C-fast deviation this time). |
| V5B/V5A wait period before next SCP | ≥24h. Earliest Event #3 (`StandardDenyRootExceptBilling` `p-example3`) start: **2026-05-17T22:46:26Z (Sun May 17, 6:46:26 PM EDT)**. (Supersedes the previously-projected 2026-05-16T23:54Z estimate that was anchored to Event #1's DeleteAccountAssignment.) |
| Verifier sign-off | the developer (via this session, traced by git commit author + CloudTrail principal `IDC_USER`). |
| Notes | **Clean execution — zero procedural deviations.** Event #1's three deviations (D1 C-fast permission set patch, D2 IdC MFA design-vs-live gap, D3 `cdk diff` benign drift) were all closed forward by Plan 02-10 Task #7 (StandardSCPEnforcer permission set migrated to CDK management 2026-05-15 via commits `1c4c49e` + `3a9eb0b`) and the D-28 procedure-wording revision (deviation D3 documented but not blocking; observed again here as expected). MFA was presented on initial sign-in (deviation D2 manifests only on rapid same-session re-auth; not exercised here). |

### Event #3 — StandardDenyRootExceptBilling — PASS (2026-05-17)

| Field | Value |
|---|---|
| Target SCP name | `StandardDenyRootExceptBilling` |
| Target SCP ID | `p-example3` |
| `CreateAccountAssignment` event timestamp | 2026-05-17T23:05:18Z (Sun May 17, 7:05:18 PM EDT) — confirmed via CloudTrail; click was ~3 sec earlier per user-reported time |
| `Federate` / `AssumeRoleWithSAML` (StandardSCPEnforcer sign-in) timestamp | 2026-05-17T23:06:31Z (Sun May 17, 7:06:31 PM EDT) — IdC `Federate` event for the StandardSCPEnforcer role launch; MFA inherited from active SSO portal session (per D2 deviation analysis from Event #1; portal session was already MFA-authenticated within the day) |
| `UpdatePolicy` (audit → enforce flip) timestamp | 2026-05-17T23:09:03Z (Sun May 17, 7:09:03 PM EDT) — Effect `Allow` → `Deny` saved via AWS Organizations console as `StandardSCPEnforcer/IDC_USER`. Single statement, single-word delta. Live-state verified via CLI immediately post-save (Effect: Deny, exemption clause intact, root principal condition intact). |
| Step 5b env-config commit | `76dbb94` — `feat(02-10): Step 5b — sync env-config for SCP #3 enforce flip` (environments.ts `denyRootExceptBilling: 'audit' → 'enforce'`) |
| `cdk diff Standard-mgmt-Org` after Step 5b | **NON-ZERO** drift shown (expected per deviation D3 from Event #1): three `[~] AWS::Organizations::Policy` Content changes (`ScpDenyNonUsEast1`, `ScpDenyIamUserCreation`, `ScpDenyRootExceptBilling` — all three `Effect: "Allow" → "Deny"`) plus three Output changes (`ScpDeployModeDenyNonUsEast1`, `ScpDeployModeDenyIamUserCreation`, `ScpDeployModeDenyRootExceptBilling` — all three `audit → enforce`). All six deltas are CFN-template-vs-live drift; CDK source and live AWS now match (all three Deny / enforce); CFN template stale because mgmt-org was never redeployed between Events #1, #2, #3. Will reconcile on next `cdk deploy Standard-mgmt-Org`. |
| Enforcement verification result | **PASS** — inspection-based per procedure (root-block can't be tested with a controlled CLI call without an actual root sign-in, which we avoid for non-emergency reasons). CLI confirmed live state immediately after Step 4 save: `Effect: Deny`, `Condition.StringLike aws:PrincipalArn = arn:aws:iam::*:root` (binds to root principal only), `Condition.ArnNotLike aws:PrincipalArn = arn:aws:sts::*:assumed-role/AWSReservedSSO_StandardSCPEnforcer_*/*` (exemption intact), `NotAction = [aws-portal:*, budgets:*, ce:*, cur:*, invoicing:*, payments:*, tax:*]` (the 7 allowed billing/account-management action prefixes). `<sla-brief>` Tier 1 deviation alert pattern will surface if anyone uses root for a non-billing action post-enforce. |
| `DeleteAccountAssignment` timestamp | 2026-05-17T23:11:07Z (Sun May 17, 7:11:07 PM EDT) — confirmed via CloudTrail; click was ~3 sec later per user-reported time. Method: IdC console → standard-deployment account → Users and groups tab → select `IDC_USER` → "Change permission sets" → uncheck `StandardSCPEnforcer` (kept `StandardInfraDeploy` checked) → Save changes. |
| Total elapsed time within 1-hour StandardSCPEnforcer session | **5min 49sec** (CreateAccountAssignment 23:05:18Z → DeleteAccountAssignment 23:11:07Z). Fastest of all 3 events (vs. Event #1's ~28min, Event #2's ~26min). Pre-stage work done 65 min before the V5B gate opened (live SCP read + env-config edit pre-drafted + V5B observation query pre-run) eliminated all mid-session friction. |
| V5B/V5A wait period | **N/A** — Event #3 is the final SCP flip. Plan 02-10 Task 2 (per-SCP enforcement) now COMPLETE with all 3 SCPs in enforce mode. No further V5B/V5A wait gates apply within Task 2. The remaining Task 7 gates (SecurityStack canary Task 5, temp-dev-admin deletion Task 6, final 5-stack cdk deploy Task 7) proceed in their own sequence without 24h waits between. |
| Verifier sign-off | the developer (traced by Step 5b commit `76dbb94` author + CloudTrail principal `IDC_USER` across all 5 D-28 events in this session). |
| Notes | **Clean execution — no new procedural deviations.** Pre-stage work eliminated all friction from Event #1's deviation surface (no C-fast patch needed since StandardSCPEnforcer permission set is now CDK-managed with correct console-nav permissions; no MFA prompt concern since portal session was already MFA'd; cdk diff CFN-vs-live drift is the documented D3 pattern, not new). D-28-CloudTrail-Pattern sequence captured cleanly: CreateAccountAssignment → Federate → UpdatePolicy → Federate (sign-out) → DeleteAccountAssignment, all within 6 minutes. |

---

## D-28-CloudTrail-Pattern (deviation alert reference)

The expected CloudTrail sequence per enforcement event:
1. `CreateAccountAssignment` (the developer ← StandardSCPEnforcer)
2. `AssumeRoleWithSAML` (the developer signs in)
3. `UpdatePolicy` or `AttachPolicy` (SCP modification) within ~5–10 min
4. `DeleteAccountAssignment` within 1-hour StandardSCPEnforcer session window

**Deviation alerts** (`<sla-brief>` Tier 1):
- `CreateAccountAssignment` without subsequent `UpdatePolicy`/`AttachPolicy` within 5 min → assignment leaked
- `UpdatePolicy` without `DeleteAccountAssignment` within 1 hour → session leaked
- Any `UpdatePolicy` on SCPs outside an active StandardSCPEnforcer session → unauthorized modification

---

## Deviations log (Event #1, 2026-05-14)

### D1 — C-fast permission set patch (StandardSCPEnforcer console-navigation read permissions)

**What:** the StandardSCPEnforcer permission set, as originally created in Plan 02-06, granted only the 7 write actions needed to modify SCPs (`AttachPolicy`, `DetachPolicy`, `UpdatePolicy`, `ListPolicies`, `ListTargetsForPolicy`, `EnablePolicyType`, `DisablePolicyType`). It was MISSING the read permissions AWS Organizations console requires to render its service page (`DescribeOrganization`, `DescribePolicy`, etc.) — so the user could not reach the SCP edit screen via console.

**Detected at:** 2026-05-14T23:33Z when user attempted Step 4 and hit "You don't have permissions to access this resource" service-page error.

**Fix applied (C-fast):** added a second statement `OrgReadForConsoleNavigation` granting `organizations:Describe*` + `organizations:List*` (matches AWS-managed `AWSOrganizationsReadOnlyAccess` pattern). Applied via CLI `PutInlinePolicyToPermissionSet` as `StandardInfraDeploy` (mgmt) at 2026-05-14T23:34Z. Re-provisioned to mgmt assignment (RequestId `REQUEST_ID`) — SUCCEEDED on first poll. User signed out + back in as StandardSCPEnforcer (~23:35Z) to refresh SSO token with new permissions, then proceeded to Step 4.

**Forward trigger:** Task #7 — migrate StandardSCPEnforcer permission set to CDK management (`infra/lib/stacks/iam-stack.ts` via `aws_sso_admin.CfnPermissionSet`). Currently console-managed; CDK adoption requires careful naming/import handling to avoid orphaning the live assignment. Scheduled directly after this Event #1 close-out per user direction.

### D2 — IdC MFA design-vs-live gap

**What:** Plan 02-06 V2 documented `StandardSCPEnforcer` as "Always-on MFA" but live IdC behavior is context-aware — user's re-sign-in at 23:35Z (5 min after first sign-in at 23:30Z, same browser/device) skipped MFA prompt.

**Root cause:** AWS IdC's default MFA setting is "Prompt users for MFA: Only when their sign-in context changes". Rapid re-auth from the same context rides the SSO trusted-device cache.

**Captured in:** `3. Compliance/notifications/2026-05-14-idc-mfa-design-vs-live-gap.md` (compliance-notification severity Low — initial sign-in DID present MFA; only same-session re-auth skipped).

**Forward trigger:** Task #8 — flip IdC instance setting at IAM Identity Center → Settings → Authentication → "Prompt users for MFA" to "Every time they sign in".

### D3 — `cdk diff` does not show zero drift after console-driven Step 5b

**What:** the D-28 procedure's Step 5b expects `cdk diff Standard-mgmt-Org` to show "There were no differences" after committing the env-config flip. In practice, it shows a non-empty `Allow → Deny` content delta on the SCP resource because `cdk diff` compares CDK synth vs. last-CFN-deployed-template (not vs. live AWS). The console flip at Step 4 changed live AWS but did NOT update CFN's stored template — so CFN still thinks "Allow" is deployed even though "Deny" is live.

**Impact:** none real — CDK source and live AWS state both = Deny. The shown diff is a stale CFN-template mismatch that will reconcile silently the next time `cdk deploy Standard-mgmt-Org` runs (no-op at AWS, just updates CFN's view).

**Forward trigger:** revise the D-28 procedure wording in Plan 02-10's `.continue-here.md` and the plan's must_haves to clarify that "zero drift" applies to CDK-source-vs-live, not to `cdk diff` output directly. Suggested replacement: "Step 5b verification: confirm CDK source flip pushed correctly via `grep 'denyNonUsEast1' infra/lib/config/environments.ts` showing `'enforce'`; `cdk diff` may show a benign CFN-template-vs-live delta which will reconcile on next mgmt-org deploy."

---

## CloudTrail event sequence captured for Event #1 (D-28-CloudTrail-Pattern)

| # | CloudTrail event | Timestamp (UTC) | Principal | Notes |
|---|---|---|---|---|
| 1 | `CreateAccountAssignment` | 2026-05-14T23:26:11Z | `IDC_USER` via `StandardInfraDeploy` (mgmt) | Step 1 |
| 2 | `AssumeRoleWithSAML` (StandardSCPEnforcer) | ~2026-05-14T23:30Z | `IDC_USER` ← `StandardSCPEnforcer` (mgmt) | Step 2 first sign-in; MFA presented |
| 2b | `PutInlinePolicyToPermissionSet` | 2026-05-14T23:34Z | `IDC_USER` via `StandardInfraDeploy` (mgmt) | C-fast deviation D1 — patch permission set with read actions |
| 2c | `ProvisionPermissionSet` | 2026-05-14T23:34Z | same | C-fast re-provision (RequestId `REQUEST_ID`) |
| 2d | `AssumeRoleWithSAML` (StandardSCPEnforcer) | ~2026-05-14T23:35Z | `IDC_USER` ← `StandardSCPEnforcer` (mgmt) | Re-auth to pick up new permissions; **MFA SKIPPED** (deviation D2) |
| 3 | `UpdatePolicy` (SCP `p-example2`) | 2026-05-14T23:46:25Z | `IDC_USER` ← `StandardSCPEnforcer` (mgmt) | Step 4 — Effect `Allow` → `Deny` saved |
| 4 | `DeleteAccountAssignment` | 2026-05-14T23:54:11Z | `IDC_USER` via `StandardInfraDeploy` (mgmt) | Step 8 — assignment revoked |

All 4 D-28-CloudTrail-Pattern core events present in expected sequence within the 1-hour D-17b window. C-fast events 2b + 2c added (deviation D1 reconciliation). Event 2d's missing-MFA flagged separately as deviation D2.

---

## CloudTrail event sequence captured for Event #2 (D-28-CloudTrail-Pattern)

| # | CloudTrail event | Timestamp (UTC) | Principal | Notes |
|---|---|---|---|---|
| 1 | `CreateAccountAssignment` | 2026-05-16T22:19:55Z | `IDC_USER` via `StandardInfraDeploy` (mgmt) | Step 1 — IdC console click |
| 2 | `AssumeRoleWithSAML` (StandardSCPEnforcer) | ~2026-05-16T22:21Z | `IDC_USER` ← `StandardSCPEnforcer` (mgmt) | Step 2 sign-in; MFA presented on initial assumption |
| 3 | `UpdatePolicy` (SCP `p-example1`) | ~2026-05-16T22:33Z | `IDC_USER` ← `StandardSCPEnforcer` (mgmt) | Step 4 — Effect `Allow` → `Deny` saved |
| 4 | `DeleteAccountAssignment` | 2026-05-16T22:46:26Z | `IDC_USER` via `StandardInfraDeploy` (mgmt) | Step 8 — assignment revoked (IdC console "Change permission sets" → uncheck SCPEnforcer → Save) |

All 4 D-28-CloudTrail-Pattern core events present in expected sequence within the 1-hour D-17b window (total elapsed ~26 min 31 sec). No C-fast deviations (StandardSCPEnforcer permission set was CDK-managed with full org-nav reads going into this event, per Task #7 forward-trigger closure from Event #1).

---

*Skeleton authored 2026-05-11 by Plan 02-10 Task 2 prep. Event #1 populated 2026-05-14 during attended SCP-flip session. Event #2 populated 2026-05-16 during attended SCP-flip session.*
