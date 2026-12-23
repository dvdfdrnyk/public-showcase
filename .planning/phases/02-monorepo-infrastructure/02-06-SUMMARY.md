---
phase: 02-monorepo-infrastructure
plan: 06
subsystem: identity-center-root-mfa
tags: [iam, identity-center, root-mfa, manual-console, d-16-pre-bootstrap-gate, v2-close-gate]
dependency_graph:
  requires: [02-05]
  provides:
    - idc_dual_permission_set_model
    - sso_mfa_dual_device_senior_developer
    - root_mfa_dual_device_all_3_accounts
    - d_16_pre_bootstrap_gate_satisfied
    - v2_close_gate_pass
  affects: [02-07, 02-08, 02-09, 02-10]
tech_stack:
  added: []
  patterns:
    - Console-managed Identity Center per D-19 hybrid model
    - Dual-permission-set: StandardInfraDeploy (always-assigned) + StandardSCPEnforcer (on-demand only) per D-17 + D-17b
    - Path A interim root MFA: phone-TOTP dual-device (primary the developer's phone + backup a family member's phone)
    - Register-based device-naming polish (option D) where in-place rename unsupported
key_files:
  created:
    - .planning/phases/02-monorepo-infrastructure/02-06-IDC-VERIFICATION.md
    - .planning/todos/pending/2026-05-08-totp-seed-backup-pre-launch.md
    - 3. Compliance/logs/mfa-redundancy-test-log.md
  modified:
    - 3. Compliance/policies/access_control.md  # added §Root MFA device register + risk-acceptance note (a family member as backup-MFA-factor holder)
decisions:
  - "[Phase 02-06]: SMS denial in IdC = structurally enforced by AWS (not exposed in MFA Settings UI). D-17/D-17b 'no SMS' requirement satisfied at platform layer. Plan text 'uncheck or remove SMS' is obsolete — recorded as deviation #1 in verification artifact for SOC 2 narrative."
  - "[Phase 02-06]: IdC user provisioning was a missing prerequisite — V1 verification confirmed instance creation but not users. Inserted Step 7.5 (user creation) before Task 1 step 8 assignments. User: IDC_USER / Developer - Standard - the developer / developer@example.com."
  - "[Phase 02-06]: IdC username conventions locked: username `{position}.{project}` lowercase-hyphenated; display name `{Position} - {Project} - {Full Name}`. Saved as memory feedback `feedback_idc_user_naming.md`. SOC 2 forward trigger: revisit person-anchoring when 2+ humans hold role OR SOC 2 readiness begins."
  - "[Phase 02-06]: Root MFA device naming convention (`<account>-root-{primary|backup}-{device}`) deferred — option D register-based polish chosen. Existing labels PRIMARY_MD (Primary Mobile Device, primary) + BACKUP_MD (Backup Mobile Device, backup) preserved; mapping documented in `access_control.md §Root MFA device register`. Compliance research confirms NO framework mandates a specific naming convention."
  - "[Phase 02-06]: Backup MFA factor held on a family member's phone (a family member). The family member holds NO AWS credentials; provides emergency-backup TOTP factor only. Risk-acceptance documented; forward resolution = D-18 strict migration (hardware MFA / sealed envelope) closes trust dependency mechanically."
  - "[Phase 02-06]: TOTP seed backup in 1Password (Polish #2) deferred to post-MVP pre-launch — todo `2026-05-08-totp-seed-backup-pre-launch.md` created with mgmt-only and all-3 options. AWS Support root MFA reset flow provides catastrophic-recovery fallback at MVP. Forward resolution = D-18 strict migration cancels todo entirely if hardware procurement happens first."
  - "[Phase 02-06]: Inaugural quarterly MFA redundancy test PASSED on all 3 root accounts 2026-05-08. BACKUP_MD confirmed working standalone. Baseline cadence established; next test due 2026-08-08. Log at `3. Compliance/logs/mfa-redundancy-test-log.md`."
  - "[Phase 02-06]: D-16-Pre-Bootstrap-Gate SATISFIED + V2 close-gate PASS. Plan 02-07 (CDK bootstrap) cleared to run."
metrics:
  completed_date: "2026-05-08"
  tasks_completed: 5
  files_created: 3
  files_modified: 1
---

## Summary

Plan 02-06 — Wave 1 of the Phase 02 IAM extension close-out — configured AWS IAM Identity Center with the D-17 + D-17b dual-permission-set model, provisioned the developer IdC user with dual-device TOTP MFA, confirmed root MFA dual-device posture on all 3 accounts, and passed the V2 close-gate that unblocks Plan 02-07.

### What was built

**1. Identity Center configuration (`IDENTITY_CENTER_ALIAS` instance, us-east-1, mgmt account)**

- `StandardInfraDeploy` permission set (D-17 parameters): AdministratorAccess; Always-on MFA; 4-hour session; assigned to `IDC_USER` for all 3 AWS accounts (mgmt + staging + production).
- `StandardSCPEnforcer` permission set (D-17b parameters): custom inline policy with 7 `organizations:*` actions; Always-on MFA; 1-hour session; **NO assignments** (on-demand only, per D-17b lifecycle and D-28 procedure — assignment happens per enforcement event in Plan 02-10 step 18).
- Instance MFA: Always-on; allowed methods Authenticator apps + Security keys; SMS structurally not exposed by AWS (defense-in-depth confirmation).

**2. The developer IdC user**

- Username: `IDC_USER`
- Display name: `Developer - Standard - FULL_NAME`
- Email: `developer@example.com`
- TOTP devices: primary `idc-sso-primary-personalphone` (the developer's phone) + backup `idc-sso-backup-secondphone` (independent seed). Both authenticate standalone.
- Verified Console access via StandardInfraDeploy on all 3 accounts; StandardSCPEnforcer correctly NOT visible.

**3. Root MFA dual-device posture (all 3 accounts)**

- Primary `PRIMARY_MD` (Primary Mobile Device — the developer's own phone)
- Backup `BACKUP_MD` (Backup Mobile Device — a family member's phone)
- Both phones biometric-locked
- No SMS recovery path
- Inaugural quarterly redundancy test PASSED — BACKUP_MD authenticates standalone on all 3 accounts

**4. Compliance documentation evolved**

- `3. Compliance/policies/access_control.md` — added §Root MFA device register (PRIMARY_MD/BACKUP_MD → owner mapping) + risk-acceptance note for the family member's backup-MFA role
- `3. Compliance/logs/mfa-redundancy-test-log.md` — new rolling log; first quarterly entry recorded; cadence baseline 2026-05-08 → next 2026-08-08
- `.planning/phases/02-monorepo-infrastructure/02-06-IDC-VERIFICATION.md` — auditable record of all 5 tasks with match tables, deviations, gate results

**5. Memory + todo evolution**

- `feedback_idc_user_naming.md` — IdC username + display name conventions locked across all 23-street AWS Orgs
- `2026-05-08-totp-seed-backup-pre-launch.md` — deferred Polish #2 captured with mgmt-only and all-3 options; trigger = post-MVP pre-Standard-Card-launch; forward-resolution = D-18 strict migration cancels mechanically

### Plan deviations recorded

1. **SMS denial structurally enforced by AWS** — IdC MFA Settings UI doesn't expose SMS. Plan text "uncheck or remove SMS" obsolete. Resolution: D-17/D-17b "no SMS" satisfied at platform layer; defense-in-depth narrative for SOC 2.
2. **IdC user prerequisite missing** — V1 verification confirmed instance, not users. Inserted Step 7.5 (user provisioning) before Task 1 step 8 assignments.
3. **Root MFA device naming** — in-place rename unsupported by AWS root IAM UI; existing PRIMARY_MD/BACKUP_MD labels preserved; register-based polish (option D) chosen over re-enrollment.

Plan text in `02-06-PLAN.md` left as-is (verification artifact preserves the truth; Plan 02-06 will not be re-executed unless catastrophic IdC reset). Future plans + future ops cycles work from the register, not the original plan.

### Honoring memory feedback

- `feedback_plan_step_walkthrough.md` — surfaced Tasks 1–5 individually; awaited user confirmation between each; combined Tasks 4+5 V2 close-gate after substantive completion was confirmed.
- `feedback_browser_first_outage_debug.md` — DevTools-first posture maintained throughout console operations.
- `feedback_compliance_folder_location.md` — all new compliance artifacts authored at `3. Compliance/`.
- New `feedback_idc_user_naming.md` saved during execution.

### Plan 02-06 close gates

| Gate | Status |
|---|---|
| D-16-Pre-Bootstrap-Gate (SSO MFA Always-on for StandardInfraDeploy verified working) | ✓ PASS |
| V2 close-gate (all 3 roots hold 2 MFA devices + redundancy test) | ✓ PASS |

### Self-Check: PASSED

- All 5 task verification blocks present in `02-06-IDC-VERIFICATION.md`
- IdC instance + 2 permission sets + user + assignments verified
- All 3 root accounts hold 2 MFA devices with redundancy-tested standalone backup
- Compliance docs evolved (access_control.md register added)
- Memory feedback saved + indexed
- Deferred polish captured as actionable todo with forward-resolution path

### Hand-off to Wave 2 (Plan 02-07)

Plan 02-07 = CDK bootstrap (mgmt fresh + workload additive `--trust` per D-16). The pre-bootstrap gates are now satisfied. Plan 02-07 reads:
- `02-06-IDC-VERIFICATION.md` "D-16-Pre-Bootstrap-Gate SATISFIED" line
- `account_inventory.md §Bootstrap-Created Roles` schema (will be populated post-bootstrap)
