---
phase: 02-monorepo-infrastructure
plan: 06
artifact_type: idc-verification
authored: 2026-05-08
operator: The developer
idc_instance: IDENTITY_CENTER_ALIAS (us-east-1, mgmt account standard-deployment)
---

# Plan 02-06 — Identity Center + Root MFA Verification Artifact

This file is the auditable record for Plan 02-06's IdC + root-MFA close gate. Plan 02-07 (CDK bootstrap) reads this artifact as evidence that the D-16-Pre-Bootstrap-Gate is satisfied; Plan 02-10 step 22 final-deploy gate reads the V2 close-gate row.

---

## Task 1 — StandardInfraDeploy permission set verification

**Date:** 2026-05-08 (during `/gsd:execute-phase 2` Wave 1 inline run)
**Decision anchors:** D-17, D-19, D-26 (`access_control.md §Console-Managed IAM`)
**Operator:** the developer

### Match table

| Parameter | D-17 spec | Verified value | Match |
|---|---|---|---|
| Name | `StandardInfraDeploy` | `StandardInfraDeploy` | ✓ |
| Permission policy | `AdministratorAccess` AWS-managed | `AdministratorAccess` | ✓ |
| Session duration | 4 hours | 4 hours | ✓ |
| MFA enforcement | Always-on (instance-level) | Always-on ("Every time they sign in") | ✓ |
| MFA methods | TOTP + hardware key only; SMS denied | Authenticator apps + Security keys/built-in authenticators checked; SMS not present in UI (structurally enforced by AWS — see deviation #1 below) | ✓ |
| Tags | Owner=Developer + Purpose=InfraDeploy + RiskTier=High | Owner=Developer + Purpose=InfraDeploy + RiskTier=High | ✓ |
| Assignments | The developer → mgmt + staging + production | `IDC_USER` → `standard-deployment` + `standard-staging` + `standard-production` | ✓ |

### IdC user identity captured

| Field | Value |
|---|---|
| Username | `IDC_USER` |
| Display name | `Developer - Standard - FULL_NAME` |
| Email | `developer@example.com` |
| First name | FIRST_NAME |
| Last name | LAST_NAME |
| Identity source | Identity Center directory (built-in; per V1 verification 2026-05-07) |
| Groups | (none — single-operator MVP posture) |
| Initial password | Sent via emailed invitation (not yet activated; activation = Task 3 self-enrollment with TOTP MFA) |

### Naming conventions locked (memory feedback `feedback_idc_user_naming.md` saved 2026-05-08)

- **Username format:** `{position}.{project}` — lowercase, hyphenated within position (e.g., `IDC_USER`).
- **Display name format:** `{Position} - {Project} - {Full Name}` — Title Case, hyphen-separated with spaces.
- **Why:** project-scoped + role-anchored design. Lets future multi-project AWS Orgs provision parallel users without collision.
- **SOC 2 forward-trigger:** still role-anchored at the username level. When 2+ humans hold the same role OR SOC 2 Type 2 readiness work begins (per `<deferred-iam>` Q4), revisit to person-anchor (e.g., `FIRST_NAME.standard` instead of `IDC_USER`) for individual audit accountability.

### Plan deviations recorded

#### Deviation #1 — SMS denial: structurally enforced by AWS, not a per-instance toggle

**Plan instruction (02-06-PLAN.md Task 1 step 7):** "DENY: SMS messages (uncheck or remove) — SIM-swap rationale per D-17 + access_control.md §MFA Requirements."

**Observed reality (2026-05-08 console screenshot):** AWS IdC MFA Settings UI does NOT expose SMS as an MFA-type option. Only two checkboxes exist: "Security keys and built-in authenticators" (FIDO2 / hardware key / TouchID / Windows Hello) and "Authenticator apps" (TOTP). AWS deprecated SMS as an IdC MFA option years ago — it never met NIST 800-63B AAL2 phishing-resistance criteria.

**Resolution:** D-17 / D-17b "no SMS" requirement is **structurally enforced by the AWS platform**, not a per-instance configuration toggle. The policy intent is satisfied; the verification artifact records this as ✓ in the MFA-methods row. Plan text fix (remove the obsolete "uncheck or remove SMS" instruction from `02-06-PLAN.md` Task 1 step 7) deferred to Wave 1 close commit.

**Auditor note (forward):** This is favorable framing for SOC 2 Type 2 — controls in `access_control.md §MFA Requirements` are reinforced by platform-level enforcement (defense in depth), not solely by tenant configuration.

#### Deviation #2 — IdC user prerequisite was missing; inserted Step 7.5 (user provisioning)

**Plan instruction (02-06-PLAN.md Task 1 step 8):** "Account assignment ... users → the developer → permission sets → `StandardInfraDeploy`"

**Observed reality (2026-05-08):** No user named "The developer" existed in the IdC instance. V1 verification (2026-05-07) confirmed instance creation but did not provision any users. Step 8 cannot search for a user that doesn't exist.

**Resolution:** Inserted **Step 7.5 (user provisioning)** before Step 8:

1. Identity Center → **Users** → **Add user**
2. Username: `IDC_USER`; Email: `developer@example.com` (with confirm); First: The developer; Last: The developer; Display name: `Developer - Standard - FULL_NAME`
3. Password: "Send an email to this user with password setup instructions"
4. Skip "Add user to groups" (no groups at MVP single-operator posture)
5. Add user → AWS sends invitation email (activation deferred to Task 3)

After Step 7.5 completed, Step 8 was performed three times (mgmt + staging + production), assigning `StandardInfraDeploy` to `IDC_USER` in each.

**Plan text fix:** insert Step 7.5 into `02-06-PLAN.md` Task 1 — deferred to Wave 1 close commit.

#### Mid-execution navigation note

When attempting the production-account assignment, the operator briefly signed into `standard-production` directly and saw the "Enable IAM Identity Center" workload-account prompt. **No second IdC instance was created.** Operator signed back into `standard-deployment` (mgmt) and completed the production assignment from mgmt's IdC (correct architecture: one Org-wide IdC instance in mgmt manages all account assignments via Organizations integration).

### D-16-Pre-Bootstrap-Gate

**Status (Task 1 contribution):** SSO MFA Always-on for `StandardInfraDeploy` = **VERIFIED** at the instance level. The developer self-enrollment with dual-device TOTP is Task 3; full D-16-Pre-Bootstrap-Gate satisfaction reported there. Plan 02-07 cleared to bootstrap mgmt + workload accounts only after Task 3 (and V2 close-gate Task 5) both PASS.

---

---

## Task 2 — StandardSCPEnforcer permission set verification

**Date:** 2026-05-08
**Decision anchors:** D-17b, D-19, D-26 (`access_control.md §Console-Managed IAM`), D-28 (V7B+V7C SCP enforcement procedure)
**Operator:** the developer

### Match table

| Parameter | D-17b spec | Verified value | Match |
|---|---|---|---|
| Name | `StandardSCPEnforcer` | `StandardSCPEnforcer` | ✓ |
| Permission policy | Custom inline (organizations:* per D-17b) | Custom inline; 7 `organizations:*` actions | ✓ |
| Session duration | 1 hour | 1 hour | ✓ |
| MFA enforcement | Always-on (instance-level) | Always-on (inherited from instance setting) | ✓ |
| MFA methods | TOTP + hardware key only; SMS denied | TOTP + hardware key; SMS structurally not exposed by AWS (see Task 1 deviation #1) | ✓ |
| Tags | Owner + Purpose=SCPEnforcement + RiskTier=High + LifecycleType=OnDemand | Owner=Developer + Purpose=SCPEnforcement + RiskTier=High + LifecycleType=OnDemand | ✓ |
| Assignments | NONE (on-demand only per D-17b-Lifecycle) | No account assignments — Account assignments tab empty | ✓ |

### Inline policy excerpt for traceability

7 `organizations:*` actions (least-privilege Org-policy-only per D-17b):

`AttachPolicy`, `DetachPolicy`, `UpdatePolicy`, `ListPolicies`, `ListTargetsForPolicy`, `EnablePolicyType`, `DisablePolicyType`

### D-17b-Permission-Set-Count-Implication

**Current state:** 2 permission sets in `IDENTITY_CENTER_ALIAS` (`StandardInfraDeploy` + `StandardSCPEnforcer`).

**Forward trigger:** "3+ permission sets exist" fires the IdC-permission-sets-in-CDK migration per `<deferred-iam>` Q3 — at that threshold, console-managed permission sets are pulled into IaC for drift detection + change review. The trigger is now 1 permission set away. Likely activator: when Phase 03 (auth + onboarding) introduces a `StandardReadOnlyAuditor` permission set for the cross-account audit role, OR Phase 06 risk engine introduces `StandardRiskEngineDeployer`.

### D-28 lifecycle posture

`StandardSCPEnforcer` is now in the correct pre-enforcement state per D-17b-Lifecycle / D-28-Per-SCP-Procedure:

1. ✓ Permission set exists (Task 2 — done now)
2. ⏳ Pre-assignment: NOT assigned (correct posture; assignment is on-demand per enforcement event)
3. ⏳ On-demand assignment: per Plan 02-10 step 18, when each SCP flips audit→enforce
4. ⏳ Modify SCP: within the 1-hour session window
5. ⏳ Revoke assignment: immediately after, before session expiry

Per-SCP enforcement events log to `3. Compliance/policies/incident_response.md §SCP Enforcement Log` (currently empty; populates Plan 02-10 step 18).

---

---

## Task 3 — SSO MFA verification on the developer (V3 strategy)

**Date:** 2026-05-08
**Decision anchors:** D-16-Pre-Bootstrap-Gate, D-17, D-17b, V3 (SSO MFA mirrors root dual-phone)
**Operator:** the developer

### Verification table

| Item | Status |
|---|---|
| The developer signed into IdC access portal (`IDENTITY_CENTER_START_URL`) | ✓ |
| Initial password set via emailed invitation (1Password generator-backed) | ✓ |
| TOTP registered (NOT SMS — instance-level structural denial per Task 1 deviation #1) | ✓ |
| TWO TOTP devices registered: primary `idc-sso-primary-personalphone` + backup `idc-sso-backup-secondphone` (independent TOTP seeds) | ✓ |
| Primary device authenticates standalone | ✓ |
| Backup device authenticates standalone (redundancy test PASS) | ✓ |
| StandardInfraDeploy assignment to `standard-deployment` verified working (sign-in → AWS Console) | ✓ |
| StandardInfraDeploy assignment to `standard-staging` verified working | ✓ |
| StandardInfraDeploy assignment to `standard-production` verified working | ✓ |
| StandardSCPEnforcer NOT visible to the developer (correct D-17b on-demand posture — no current assignment) | ✓ |

### Side-note (non-blocking) — Console region default

On first sign-in to `standard-staging` via StandardInfraDeploy, AWS Console defaulted to `us-east-2` (Ohio) instead of the project-baseline `us-east-1` (N. Virginia). AWS Console region is a per-(user × account) sticky preference; fresh users get an arbitrary default. Fixed by selecting `us-east-1` from the top-right region dropdown — sticky for future sign-ins. Other accounts checked + corrected as needed.

This is **not load-bearing** for D-22 region pinning — `infra/lib/config/environments.ts` pins all CDK deploys to `us-east-1`, and Plan 02-08's `DenyNonUSEast1Regions` SCP will mechanically enforce region constraint at the API level (Console region picker becomes cosmetic; non-us-east-1 API calls are denied). Recorded here so the SOC 2 narrative around region constraint is complete (defense in depth: code pins region, SCP denies cross-region, Console preference defaults to baseline).

### D-16-Pre-Bootstrap-Gate — SATISFIED

**SSO MFA Always-on for `StandardInfraDeploy` is verified working for the developer (via `IDC_USER`).** Plan 02-07 cleared to run `cdk bootstrap` against mgmt + workload accounts (subject to Task 5 V2 close-gate also passing — both gates together unblock Plan 02-07).

---

---

## Task 4 — Root MFA primary device verification (D-18 Path A; V2 partial-pass continuation from 2026-05-08)

**Date:** 2026-05-08
**Decision anchors:** D-18 Path A, D-21, D-18-Compensating-Controls (b)(c)(e)
**Operator:** the developer

### Verification table

| Account | Primary device label | Owner | Registered? | SMS removed? |
|---|---|---|---|---|
| `standard-deployment` | `PRIMARY_MD` | The developer (own phone) | ✓ (since V2 verification 2026-05-07/08) | ✓ (structurally — AWS root MFA SMS deprecated) |
| `standard-staging` | `PRIMARY_MD` | The developer (own phone) | ✓ | ✓ |
| `standard-production` | `PRIMARY_MD` | The developer (own phone) | ✓ | ✓ |

**Personal phone biometric lock:** ✓ confirmed (user-attested per D-18-Compensating-Controls (c)).

### Plan deviation #3 — Device naming convention deferred (Polish #1 → option D, register-based)

**Plan instruction (02-06-PLAN.md Task 4 step 3):** "Device naming pattern: `<account-name>-root-primary-personalphone` per D-18-Compensating-Controls (e)."

**Observed reality:** existing device labels are `PRIMARY_MD` ("Primary Mobile Device") and `BACKUP_MD` ("Backup Mobile Device" — a family member, see Task 5 register). AWS root account MFA UI does not support in-place rename; only remove + re-add. Re-enrollment risk + cost (~25-30 min for all 6 devices) does not justify the polish at MVP scale.

**Resolution (Polish #1 option D):** preserve existing labels; document the device → owner → role mapping in `3. Compliance/policies/access_control.md §1Password Emergency Kit → Root MFA device register`. Compliance research confirms NO framework (SOC 2 CC6.x, NYDFS §500.12, PCI-DSS Req 8.3, CIS v8 6.x, NIST 800-63B) mandates a specific naming convention; the auditor question is "show me the devices and who owns each" — answered by the register entry. PASS.

**Forward trigger:** D-18 strict migration replaces phone-TOTP with sealed-envelope hardware keys — device labels become unambiguous by physical artifact location.

---

## Task 5 — V2 close-gate: Backup MFA on all 3 root accounts (D-18 Path A backup)

**Date:** 2026-05-08 (3 distinct sign-in test events on the same day)
**Decision anchors:** D-18 Path A, D-21, D-18-Compensating-Controls (a)(c)(e)(f), `<execution-checklist-iam>` step 7 V2 in-execution gate
**Operator:** the developer
**Backup device holder:** a family member ( — emergency-backup-MFA factor; no AWS credentials; biometric-locked own phone)

### V2 close-gate substantive criterion (load-bearing)

| Account | Backup device label | Owner | Registered? | Independent TOTP seed? |
|---|---|---|---|---|
| `standard-deployment` | `BACKUP_MD` | a family member | ✓ (pre-existing from V2 verification 2026-05-07/08) | ✓ |
| `standard-staging` | `BACKUP_MD` | a family member | ✓ | ✓ |
| `standard-production` | `BACKUP_MD` | a family member | ✓ | ✓ |

### V2 optional polish status (3 items)

#### Polish #1 — Device naming convention (option D — REGISTER-BASED, COMPLETE)

`PRIMARY_MD` / `BACKUP_MD` labels preserved (operator-meaningful: The developer / Backup Mobile Device). Device → owner → role mapping documented in `3. Compliance/policies/access_control.md §Root MFA device register`. Risk-acceptance note also documented there: The backup holder is a trusted family member providing emergency-backup TOTP factor only; holds NO AWS credentials. Forward trigger to D-18 strict (hardware MFA / sealed envelope) closes trust dependency mechanically.

#### Polish #2 — TOTP seed backup in 1Password (DEFERRED — todo created)

**Status:** SKIP at MVP per operator direction 2026-05-08.

**Reason:** TOTP seeds can only be captured at moment of enrollment; current devices already enrolled. Re-enrollment cost (~25-30 min for all 6 devices) + lockout risk doesn't justify the polish at MVP scale. AWS Support root MFA reset flow (multi-day) provides the catastrophic-recovery fallback.

**Deferred to:** post-MVP, pre-Standard-Card-launch — captured as todo `.planning/todos/pending/2026-05-08-totp-seed-backup-pre-launch.md` with two options (mgmt-only ~10 min OR all-3 ~25-30 min). Forward resolution: D-18 strict migration (hardware MFA) cancels this todo entirely if hardware procurement happens first.

#### Polish #3 — Backup-device standalone redundancy test (PASS)

**Status:** PASS on all 3 accounts on 2026-05-08.

**Method:** Signed in to root for each account using **BACKUP_MD** TOTP code only (NOT primary `PRIMARY_MD`). All 3 sign-ins succeeded standalone. BACKUP_MD confirmed working as a proper second factor across all 3 root accounts.

**Recorded in:** `3. Compliance/logs/mfa-redundancy-test-log.md` (inaugural quarterly test entry; baseline established 2026-05-08; next test due 2026-08-08).

### V2 close-gate result: PASS

All 3 root accounts hold **2 MFA devices** with **independent TOTP seeds** + **standalone redundancy test confirmed working**. Backup-device redundancy substantively addresses the single-point-of-failure concern surfaced during V2 verification 2026-05-07/08.

V2 optional polish: 2 of 3 closed (Polish #1 via register, Polish #3 via test); Polish #2 deferred to post-MVP pre-launch with todo + forward-resolution path.

### D-18 Path A risk acceptance still pending

CEO sign-off on D-18 Path A (interim phone-TOTP-dual-device posture deviating from D-18 strict hardware-MFA-stored-offline) required at Plan 02-10 step 22 final-deploy gate (joint with D-16 sign-off). Plan 02-06 does not request CEO sign-off; that's Plan 02-10 step 22 work.

**Forward trigger to D-18 strict** (hardware MFA stored offline): Standard Card launch / PCI-DSS scope determination OR Series A close, per `<deferred-iam>` V1–V8 row 1 / `access_control.md §MFA Requirements`.

---

## Plan 02-06 close gates — both PASS

| Gate | Source | Status |
|---|---|---|
| **D-16-Pre-Bootstrap-Gate** | Task 3 — SSO MFA Always-on for `StandardInfraDeploy` verified working for the developer | ✓ PASS |
| **V2 close-gate** | Task 5 — all 3 roots hold 2 MFA devices + redundancy test | ✓ PASS |

**Plan 02-07 (CDK bootstrap) is cleared to run.**

---

*End of Task 5. Plan 02-06 verification artifact complete; Plan 02-06 SUMMARY.md authored separately at `02-06-SUMMARY.md`.*
