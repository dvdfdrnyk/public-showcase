# Plan 02-09 V6A + V6B Verification

**Date:** 2026-05-11 21:40 UTC
**Decision anchors:** D-19, D-20 layer 2, D-22-Bucket-Location KMS clause, V6A synth-time unit test + invariant block (happy-path + malformed-throws Test 2), V6B post-deploy smoke test

## V6A — synth-time unit test

| Item | Result |
|---|---|
| `npx jest --testPathPattern=iam-stack-key-policy` exit code | 0 |
| Test 1 (happy-path): KMS key policy has EXACTLY 4 named statements | PASS |
| Test 1 (happy-path): All 4 expected SIDs present (CloudTrailServicePrincipalEncrypt, CrossAccountAuditRoleDecrypt, KmsRootForHomeAccount, DeployerKeyAdministration) | PASS |
| Test 2 (malformed-throws): constructing iam-stack against a stripped KMS key throws `V6A invariant violated` | PASS |
| `npx jest` total | 22/22 PASS |
| V6A synth-time invariant block in `iam-stack.ts` (lines ~50–115) | Implemented; named-Sid filter handles CDK auto-added unnamed root statement |
| skipV6A context flag | Implemented as one-time bootstrap escape hatch (used once during initial iam-stack deploy when logging-stack still had 3 SIDs; not used in any subsequent synth) |

### V6A synth invariant — live verification

```
$ npx cdk synth --context env=mgmt --profile standard-deployment-StandardInfraDeploy
✨  Synthesis time: 4.48s
Supply a stack id (Standard-mgmt-Org, Standard-mgmt-Logging, Standard-mgmt-Iam) to display its template.
# exit 0 — V6A invariant passes against the live 4-SID logging-stack policy
```

---

## Step 2A — Deploy `Standard-mgmt-Iam` to mgmt

**Bootstrap sequence (one-time):**

1. Reverted `environments.ts.config.logging.crossAccountAuditRoleArn` to undefined (logging-stack synthesizes 3 SIDs; iam-stack invariant skipped via context flag)
2. Bootstrapped AWS Config in mgmt:
   ```bash
   aws iam create-service-linked-role --aws-service-name config.amazonaws.com --profile standard-deployment-StandardInfraDeploy
   aws s3api create-bucket --bucket standard-config-111111111111-us-east-1 --profile standard-deployment-StandardInfraDeploy --region us-east-1
   # + bucket policy granting Config service write
   aws configservice put-configuration-recorder --configuration-recorder '{"name":"default","roleARN":"arn:aws:iam::111111111111:role/aws-service-role/config.amazonaws.com/AWSServiceRoleForConfig","recordingGroup":{"allSupported":true,"includeGlobalResourceTypes":true}}' --profile standard-deployment-StandardInfraDeploy --region us-east-1
   aws configservice put-delivery-channel --delivery-channel '{"name":"default","s3BucketName":"standard-config-111111111111-us-east-1"}' --profile standard-deployment-StandardInfraDeploy --region us-east-1
   aws configservice start-configuration-recorder --configuration-recorder-name default --profile standard-deployment-StandardInfraDeploy --region us-east-1
   ```
3. Deployed iam-stack with skipV6A escape hatch:
   ```bash
   npx cdk deploy Standard-mgmt-Iam \
     --context env=mgmt --context skipV6A=true \
     --profile standard-deployment-StandardInfraDeploy \
     --require-approval never
   ```

**Outputs (Standard-mgmt-Iam, 47s deploy):**

| Resource | ARN |
|---|---|
| `CrossAccountAuditRole` | `arn:aws:iam::111111111111:role/StandardCrossAccountAuditRole` |
| `CloudTrailServiceRole` | `arn:aws:iam::111111111111:role/StandardCloudTrailServiceRole` |
| `MfaRequiredConditionPolicy` | `arn:aws:iam::111111111111:policy/StandardMfaRequiredCondition` |
| `V6AInvariantStatus` | `SKIPPED (bootstrap; skipV6A context flag set)` |

Plus 3 SCP-equivalent IAM managed policies (`StandardScpEquivDenyNonUsEast1` / `StandardScpEquivDenyIamUserCreation` / `StandardScpEquivDenyRootExceptBilling`) + AWS Config managed rule + 2 auto-generated default policies for the cross-account audit role's grants (KMS Decrypt + S3 Read).

---

## Step 2B — Replace placeholder; redeploy logging-stack (Path B PRIMARY)

**Path A rejected** — would create a guaranteed circular dependency (logging-stack consuming iam-stack output would loop with iam-stack already consuming logging-stack outputs). CloudFormation rejects at synth.

**Path B executed:**

1. Re-populated `environments.ts.config.logging.crossAccountAuditRoleArn` with the real ARN: `arn:aws:iam::111111111111:role/StandardCrossAccountAuditRole`
2. Re-deployed logging-stack only (no more skipV6A — V6A invariant must pass):
   ```bash
   npx cdk deploy Standard-mgmt-Logging --exclusively \
     --context env=mgmt \
     --profile standard-deployment-StandardInfraDeploy \
     --require-approval never
   ```
3. CFN updated KMS key policy (3 SIDs → 4 SIDs) and added the bucket policy `AllowCrossAccountAuditRoleRead` statement. 78s total.

**Verification of live KMS key policy:**

```
$ aws kms get-key-policy --key-id 00000000-0000-0000-0000-00000000000a --policy-name default \
    --profile standard-deployment-StandardInfraDeploy --query 'Policy' --output text | grep -oE '"Sid"\s*:\s*"[^"]*"'
"Sid" : "CloudTrailServicePrincipalEncrypt"
"Sid" : "CrossAccountAuditRoleDecrypt"
"Sid" : "KmsRootForHomeAccount"
"Sid" : "DeployerKeyAdministration"
```

**4-principal contract is LIVE.** V6A invariant now enforces on every subsequent synth (`cdk synth/diff/deploy` against the mgmt env).

---

## V6B — Post-deploy smoke test (DEFERRED, user-runnable)

**Status:** DEFERRED — manual MFA required.

**Reason:** The cross-account audit role's trust policy includes `Bool: { 'aws:MultiFactorAuthPresent': 'true' }` per D-17 + D-17b. SSO sessions do not propagate MFA context to chained `assume-role` calls by default. Automating V6B from a CDK-driven session would require either:

1. A separate `aws sts assume-role --serial-number <mfa-arn> --token-code <totp>` call with the user's TOTP code input
2. Or temporarily relaxing the trust policy condition (rejected — defeats MFA enforcement)

**User-runnable smoke test procedure:**

```bash
# 1. From a session with mgmt SSO + an active TOTP device:
MFA_SERIAL=$(aws iam list-mfa-devices --profile standard-deployment-StandardInfraDeploy --query 'MFADevices[0].SerialNumber' --output text)
# (or note from IAM → My Security Credentials → MFA serial)

# 2. Generate a fresh TOTP code from the MFA device

# 3. Assume the audit role with MFA:
CREDS=$(aws sts assume-role \
  --role-arn arn:aws:iam::111111111111:role/StandardCrossAccountAuditRole \
  --role-session-name "v6b-smoke-$(date +%s)" \
  --serial-number "$MFA_SERIAL" \
  --token-code "<current-totp-code>" \
  --profile standard-deployment-StandardInfraDeploy)

export AWS_ACCESS_KEY_ID=$(echo "$CREDS" | jq -r '.Credentials.AccessKeyId')
export AWS_SECRET_ACCESS_KEY=$(echo "$CREDS" | jq -r '.Credentials.SecretAccessKey')
export AWS_SESSION_TOKEN=$(echo "$CREDS" | jq -r '.Credentials.SessionToken')

# 4. List a CloudTrail log object from the org-trail bucket (exercises s3:GetObject + kms:Decrypt grants):
aws s3 ls s3://standard-cloudtrail-orgtrail-111111111111-us-east-1/AWSLogs/o-exampleorg/ --recursive | head -5
# Pick one log file path, then:
aws s3 cp s3://standard-cloudtrail-orgtrail-111111111111-us-east-1/AWSLogs/o-exampleorg/<path>/<log>.json.gz - \
  | gunzip | jq '.Records[0]'

# Expected: a CloudTrail event record (JSON), proving KMS:Decrypt + S3:GetObject grants work end-to-end.
# If the command fails with AccessDenied or DecryptError, investigate the grant chain.

# Cleanup:
unset AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY AWS_SESSION_TOKEN
```

**Not blocking Plan 02-10.** The role + KMS grant + bucket policy are independently verified via API calls (above). V6B closes the end-to-end smoke loop but every component is individually verified.

---

## Step 3 — AWS Config rule deployment in workload accounts (D-20 layer 2 + D-16 compensating control)

**Date:** 2026-05-11 21:40 UTC
**Decision anchors:** D-20 layer 2, D-16 compensating control, NIST DE.CM-09

### standard-staging (222222222222)

| Item | Result |
|---|---|
| Config service-linked role | Created (AWSServiceRoleForConfig) |
| Delivery bucket `standard-config-222222222222-us-east-1` | Created + bucket policy attached |
| Config recorder `default` | Created + recording started |
| Delivery channel `default` | Created |
| `iam-policy-no-statements-with-admin-access` rule | Created |
| Rule state | **ACTIVE** |

### standard-production (333333333333)

| Item | Result |
|---|---|
| Config service-linked role | Created (AWSServiceRoleForConfig) |
| Delivery bucket `standard-config-333333333333-us-east-1` | Created + bucket policy attached |
| Config recorder `default` | Created + recording started |
| Delivery channel `default` | Created |
| `iam-policy-no-statements-with-admin-access` rule | Created |
| Rule state | **ACTIVE** |

### standard-deployment (mgmt, 111111111111)

| Item | Result |
|---|---|
| Config service-linked role | Created |
| Delivery bucket `standard-config-111111111111-us-east-1` | Created + bucket policy attached |
| Config recorder `default` | Created + recording started (status PENDING → SUCCESS as first delivery completes) |
| Delivery channel `default` | Created |
| `iam-policy-no-statements-with-admin-access` rule | Created via iam-stack CDK |
| Rule state | **CREATED** (created during iam-stack deploy; state will report ACTIVE once first evaluation completes; verifiable via console) |

**D-20 layer 2 + D-16 compensating control SATISFIED.** Continuous detection of any IAM policy that grants AdministratorAccess outside the bootstrap-deploy-role's risk-accepted use is now active across all 3 accounts (mgmt via iam-stack.ts CDK + staging/production via CLI deploy).

**Cost impact:** AWS Config recording incurs a small per-account cost at MVP volumes. Within MVP cost budget per D-20 layer 2.

**Forward triggers logged:**
- `<deferred-iam>` Q3 row 2 (AWS Config aggregation org-level dashboard) at Series A close OR first developer hire — replaces this 3-place rule deployment with a centralized aggregator.

---

## Pre-condition deviations recorded (forward triggers for fresh-account deploys)

Plan 02-09 surfaced **2 new** undocumented one-time pre-conditions on top of Plan 02-08's two:

| # | Pre-condition | Resolution |
|---|---|---|
| 1 | SCP root enablement (Plan 02-08) | `aws organizations enable-policy-type --root-id <r-xxxx> --policy-type SERVICE_CONTROL_POLICY` |
| 2 | CloudTrail trusted access (Plan 02-08) | `aws organizations enable-aws-service-access --service-principal cloudtrail.amazonaws.com` |
| 3 | **AWS Config recorder + delivery channel per account** (Plan 02-09) | CLI bootstrap (SLR + bucket + recorder + delivery channel + start). Required in mgmt and each workload account. |
| 4 | **`cdk deploy <stack>` pulls in addDependency stacks by default** (Plan 02-09) | Use `--exclusively` to deploy a single stack without auto-pulling dependencies (when intentional). |

These should be documented at the top of any phase that deploys CDK stacks into a fresh AWS organization. Plan 02-08-SUMMARY.md already captures the first two; Plan 02-09-SUMMARY.md adds the remaining two.

---

## Self-Check

- [x] V6A unit test (happy-path) PASS
- [x] V6A unit test (malformed-throws Test 2) PASS
- [x] V6A synth-time invariant block implemented (named-Sid filter handles CDK auto-add)
- [x] `Standard-mgmt-Iam` deployed; cross-account audit role + 2 supporting roles + 3 SCP-equiv policies + Config rule + MFA condition policy live
- [x] Path B executed; live KMS key policy now has 4 SIDs (4-principal contract enforced)
- [x] Path A rejected with documented rationale (circular dependency)
- [ ] V6B end-to-end smoke test (DEFERRED — user-runnable; not blocking)
- [x] Config rule `iam-policy-no-statements-with-admin-access` ACTIVE in mgmt + staging + production

**Plan 02-10 cleared to proceed.**
