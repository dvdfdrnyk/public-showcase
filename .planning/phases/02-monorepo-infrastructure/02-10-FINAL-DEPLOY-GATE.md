# Plan 02-10 Final Deploy Gate

**Status:** IN PROGRESS — Tasks 1-6 PASS as of 2026-05-17T23:55Z. Task 7 (final 5-stack cdk deploy) is the only remaining upstream gate before close-out.

**Decision anchors:** D-16, D-18 Path A, V4 4B end-to-end, pick 6C (final 5-stack cdk deploy), `<execution-checklist-iam>` step 22

---

## Upstream gate references

| Gate | Plan | Artifact | Status |
|---|---|---|---|
| V2 close-gate (root MFA dual-device) | 02-06 | `02-06-IDC-VERIFICATION.md` (line ~120 V2 PASS section) | ✓ PASS (2026-05-08) |
| V5A pre-flight gate (Object Lock Compliance lock-release) | 02-08 | `02-08-V5A-PREFLIGHT.md` | ✓ PASS (2026-05-11) |
| V6A invariant + Path B reconstitution | 02-09 | `02-09-V6-VERIFICATION.md` | ✓ PASS (2026-05-11) |
| V5B+V5A SCP observation gate | 02-10 Task 1 | `02-10-SCP-OBSERVATION.md` | ✓ PASS (2026-05-14T22:03Z; commit `9f013dc`) |
| Per-SCP enforcement (3 SCPs) | 02-10 Task 2 | `02-10-SCP-ENFORCEMENT-LOG.md` | ✓ PASS (Events #1+#2+#3 all enforce by 2026-05-17T23:11Z) |
| Compliance docs population | 02-10 Task 3 | `access_control.md` + `account_inventory.md` + `data_cloud.md` | ✓ PASS (2026-05-11) |
| CEO sign-offs (D-16, D-18 Path A) | 02-10 Task 4 | `risk_acceptance_log.md` + `02-10-Task4-signoff-email.md` | ✓ PASS (2026-05-16T23:34Z; commit `f9d2653`) |
| SecurityStack canary V4 4B | 02-10 Task 5 | this file §Task 5 | ✓ PASS (staging + production fresh creates 2026-05-17T23:24+23:39Z; commit `f6f763e`) |
| temp-dev-admin deletion | 02-10 Task 6 | this file §Task 6 | ✓ PASS (2026-05-17T23:55Z; `NoSuchEntity` verified) |
| Final 5-stack cdk deploy (pick 6C) | 02-10 Task 7 | this file §Task 7 + `02-10-Task7-infra-state.md` | ⏱ IN PROGRESS — scope reframed as fresh creates per Task7-infra-state finding; Pipeline gated on 3 pre-deploy todos |

---

## Task 5 — SecurityStack canary V4 4B verification

**Procedure (run after Tasks 1-4 close):**

```bash
# Canary deploy: redeploy SecurityStack to staging (smaller blast radius than production)
cd infra
npx cdk deploy 23-street-staging-Security \
  --profile standard-staging-StandardInfraDeploy \
  --require-approval never

# Expected: UPDATE_COMPLETE (or NO CHANGES if already current)
# Then verify:
aws kms list-aliases \
  --profile standard-staging-StandardInfraDeploy \
  --query 'Aliases[?starts_with(AliasName, `alias/23-street/`)].AliasName' \
  --output text
# Expected: alias/23-street/staging/master-key (already deployed Plan 02-04)
```

**Pass criteria:**
- [ ] `cdk deploy 23-street-staging-Security` exits 0 (UPDATE_COMPLETE or NO CHANGES)
- [ ] No drift between synth and live state (`cdk diff 23-street-staging-Security` shows clean)
- [ ] KMS alias `alias/23-street/staging/master-key` exists and is reachable
- [ ] Same for production: `cdk deploy 23-street-production-Security` then equivalent verify

**On PASS:** the SSO StandardInfraDeploy → bootstrap deploy role chain is operational end-to-end (V4 4B confirmed); proceed to Task 6.

---

## Task 6 — Delete `temp-dev-admin` IAM user (mgmt)

**Pre-condition:** Tasks 1-5 closed. `<gate>` confirmation from operator required (this is destructive).

**Procedure:**

```bash
# Pre-delete state check:
aws iam get-user --user-name temp-dev-admin \
  --profile standard-deployment-StandardInfraDeploy
# Expected: user exists (output includes UserName=temp-dev-admin)

# List + delete attached policies (managed + inline)
aws iam list-attached-user-policies --user-name temp-dev-admin \
  --profile standard-deployment-StandardInfraDeploy \
  --query 'AttachedPolicies[*].PolicyArn' --output text | \
  while read policy_arn; do
    aws iam detach-user-policy --user-name temp-dev-admin --policy-arn "$policy_arn" \
      --profile standard-deployment-StandardInfraDeploy
  done

aws iam list-user-policies --user-name temp-dev-admin \
  --profile standard-deployment-StandardInfraDeploy \
  --query 'PolicyNames[*]' --output text | \
  while read policy_name; do
    aws iam delete-user-policy --user-name temp-dev-admin --policy-name "$policy_name" \
      --profile standard-deployment-StandardInfraDeploy
  done

# Delete access keys
aws iam list-access-keys --user-name temp-dev-admin \
  --profile standard-deployment-StandardInfraDeploy \
  --query 'AccessKeyMetadata[*].AccessKeyId' --output text | \
  while read key_id; do
    aws iam delete-access-key --user-name temp-dev-admin --access-key-id "$key_id" \
      --profile standard-deployment-StandardInfraDeploy
  done

# Delete login profile (if any)
aws iam delete-login-profile --user-name temp-dev-admin \
  --profile standard-deployment-StandardInfraDeploy 2>&1 || true

# Delete MFA devices (if any)
aws iam list-mfa-devices --user-name temp-dev-admin \
  --profile standard-deployment-StandardInfraDeploy \
  --query 'MFADevices[*].SerialNumber' --output text | \
  while read mfa_serial; do
    aws iam deactivate-mfa-device --user-name temp-dev-admin --serial-number "$mfa_serial" \
      --profile standard-deployment-StandardInfraDeploy
    aws iam delete-virtual-mfa-device --serial-number "$mfa_serial" \
      --profile standard-deployment-StandardInfraDeploy 2>&1 || true
  done

# Delete the user itself
aws iam delete-user --user-name temp-dev-admin \
  --profile standard-deployment-StandardInfraDeploy

# Post-delete verification
aws iam get-user --user-name temp-dev-admin \
  --profile standard-deployment-StandardInfraDeploy 2>&1 | grep -q "NoSuchEntity"
# Expected: exit code 0 (NoSuchEntity confirms deletion)
```

**Pass criteria:**
- [ ] `aws iam get-user --user-name temp-dev-admin` returns `NoSuchEntity`
- [ ] All managed + inline policies detached/deleted prior to user deletion
- [ ] All access keys / MFA devices / login profile cleaned up

**On PASS:** the temp scaffolding IAM user is permanently gone from mgmt; CloudShell-as-root is no longer the access path for any CDK work; proceed to Task 7.

---

## Task 7 — Final cdk deploy of 5 application stacks (pick 6C)

**Pre-condition:** Tasks 1-6 ALL closed.

**Procedure:**

```bash
cd infra

# Staging first (lower blast radius)
for STACK in 23-street-staging-Vpc 23-street-staging-Database 23-street-staging-Monitoring 23-street-staging-Eks 23-street-staging-Pipeline; do
  echo "=== Deploying $STACK ==="
  npx cdk deploy "$STACK" \
    --profile standard-staging-StandardInfraDeploy \
    --require-approval never
  if [ $? -ne 0 ]; then
    echo "FAIL: $STACK deploy exited non-zero. Investigate before proceeding."
    break
  fi
done

# Then production
for STACK in 23-street-production-Vpc 23-street-production-Database 23-street-production-Monitoring 23-street-production-Eks 23-street-production-Pipeline; do
  echo "=== Deploying $STACK ==="
  npx cdk deploy "$STACK" \
    --profile standard-production-StandardInfraDeploy \
    --require-approval never
  if [ $? -ne 0 ]; then
    echo "FAIL: $STACK deploy exited non-zero. Investigate before proceeding."
    break
  fi
done
```

**Note on the 8-stack drift surfaced by Plan 02-07:** `cdk diff` reported drift on 8 stacks in staging + production (CDK 2.174 → 2.1121.0 cosmetic feature-flag metadata + asset hash drift). This deploy will reconcile that drift. Plan 02-10 user should review `cdk diff` per stack before each deploy to confirm changes are cosmetic-only.

**Pass criteria:**
- [ ] All 5 staging stacks: CREATE_COMPLETE or UPDATE_COMPLETE or NO CHANGES
- [ ] All 5 production stacks: CREATE_COMPLETE or UPDATE_COMPLETE or NO CHANGES
- [ ] All workload accounts have the full 6-stack application architecture deployed
- [ ] No unauthorized IAM policy/role changes (verifiable via CloudTrail event review)

**On PASS:** Phase 02 IAM extension is COMPLETE; the production-grade IAM posture replaces CloudShell-as-root; ROADMAP.md Phase 2 close-out reflects this.

---

## Phase 02 IAM extension — final close-out checklist

After Tasks 5-7 close:

- [ ] All upstream gates (V2, V5A, V6, V5B+V5A) PASS
- [ ] All 3 SCPs in enforce mode + env-config synced (Step 5b)
- [ ] CEO sign-offs captured in `risk_acceptance_log.md` (D-16 + D-18 Path A)
- [ ] SecurityStack canary V4 4B end-to-end verified
- [ ] `temp-dev-admin` deleted from mgmt (`NoSuchEntity`)
- [ ] All 5 application stacks deployed in staging + production (no drift)
- [ ] ROADMAP.md Phase 2 box checked + status updated
- [ ] Phase 02 todo file entries (`.planning/todos/pending/2026-04-03-*`) closed
- [ ] STATE.md updated to reflect Phase 02 IAM close-out
- [ ] Forward triggers logged for Phase 03 / Standard Card launch readiness checklist:
  - YubiKey hardware MFA migration (D-18 Path A → Path B)
  - Dedicated Log Archive account migration (D-22-Bucket-Location)
  - StandardSCPEnforcer permission set restriction to specific IP range (D-17b enhancement)
  - V6B end-to-end smoke test execution (deferred from Plan 02-09)
  - MFA Delete on org-trail bucket (deferred from Plan 02-08)

---

## Phase 02 IAM extension status

**TBD — set to `COMPLETE` after the entire checklist above passes.**

*Skeleton authored 2026-05-11 by Plan 02-10 Task 5+6+7 prep; tasks executed when upstream gates open.*
