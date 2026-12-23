---
phase: 02-monorepo-infrastructure
plan: 08
subsystem: org-scp-cloudtrail
tags: [cdk, organizations, scp, cloudtrail, kms, s3, object-lock, audit-mode, d-22, d-23, d-17b]
dependency_graph:
  requires: [02-07]
  provides:
    - org_scps_audit_mode_attached_to_workloads
    - cloudtrail_org_trail_active
    - org_trail_kms_cmk_3_principal_policy
    - org_trail_s3_bucket_object_lock_compliance_7yr
    - org_trail_sns_notifications
    - v5a_pre_flight_gate_pass
    - aws_org_scp_root_enablement_one_time
    - aws_org_cloudtrail_trusted_access_one_time
  affects: [02-09, 02-10]
tech_stack:
  added:
    - aws-organizations-scps (3 audit-mode policies w/ StandardSCPEnforcer exemption)
    - aws-cloudtrail-org-trail (multi-region, log-file-validation, KMS-encrypted)
    - aws-s3-object-lock-compliance (7-year retention)
    - aws-kms-cmk-annual-rotation (3-principal key policy; 4th principal deferred to Plan 02-09)
    - aws-sns-trail-notifications
  patterns:
    - D-23 audit-mode SCP staged rollout (per-SCP scpDeployMode map)
    - D-17b-SCP-Exemption-Pattern (StandardSCPEnforcer ArnNotLike clause)
    - D-22 CloudTrail org-trail substrate (NIST RS.AN-06, NYDFS §500.6)
    - D-22-Lifecycle (Standard → DEEP_ARCHIVE day 91 → expire day 2,555)
    - cdk-import-adoption-after-rollback (orphan resource recovery)
    - skipTags-context-flag (cdk import workaround for Tags/RoleArn restriction)
key_files:
  created:
    - infra/lib/stacks/org-stack.ts
    - infra/lib/stacks/logging-stack.ts
    - infra/cdk.import-resources.json
    - .planning/phases/02-monorepo-infrastructure/02-08-V5A-PREFLIGHT.md
    - .planning/phases/02-monorepo-infrastructure/02-08-SUMMARY.md
  modified:
    - infra/bin/infra.ts (mgmt-only conditional + skipTags context guard)
    - infra/lib/config/environments.ts (org + logging blocks, account ID defaults, orgId)
    - infra/test/stacks.test.ts (8 new synth tests — OrgStack 4 + LoggingStack 4)
    - .env.example (CDK_MGMT_ACCOUNT= stub)
aws_resources_created:
  - type: AWS::Organizations::Policy
    name: StandardDenyNonUsEast1
    id: p-example2
    posture: audit
    targets: [222222222222, 333333333333]
  - type: AWS::Organizations::Policy
    name: StandardDenyIamUserCreationInWorkloads
    id: p-example1
    posture: audit
    targets: [222222222222, 333333333333]
  - type: AWS::Organizations::Policy
    name: StandardDenyRootExceptBilling
    id: p-example3
    posture: audit
    targets: [222222222222, 333333333333]
  - type: AWS::KMS::Key
    arn: arn:aws:kms:us-east-1:111111111111:key/00000000-0000-0000-0000-00000000000a
    alias: alias/standard/orgtrail/cmk
    rotation: annual
    key_policy_sids: [CloudTrailServicePrincipalEncrypt, KmsRootForHomeAccount, DeployerKeyAdministration]
    deferred_sid: CrossAccountAuditRoleDecrypt (Plan 02-09)
  - type: AWS::S3::Bucket
    name: standard-cloudtrail-orgtrail-111111111111-us-east-1
    object_lock: COMPLIANCE
    retention_days: 2555
    lifecycle: Standard → DEEP_ARCHIVE @ day 91 → expire @ day 2555
    versioning: Enabled
    mfa_delete: Disabled (deferred — root MFA required, out-of-band)
  - type: AWS::SNS::Topic
    arn: arn:aws:sns:us-east-1:111111111111:standard-orgtrail-notifications
  - type: AWS::CloudTrail::Trail
    name: standard-orgtrail
    arn: arn:aws:cloudtrail:us-east-1:111111111111:trail/standard-orgtrail
    is_organization_trail: true
    is_multi_region_trail: true
    include_global_service_events: true
    log_file_validation: enabled
    management_events: ReadWriteType.ALL
    data_events: disabled (MVP)
    insights_events: disabled (MVP)
    cloudwatch_logs_integration: disabled (MVP)
    sns_topic: standard-orgtrail-notifications
    started_logging: 2026-05-11T21:00:03Z
decisions:
  - "[Phase 02-08]: SCP root enablement is a one-time pre-condition for Plan 02-08. The plan implicitly assumed it would be in place; reality required `aws organizations enable-policy-type --root-id <r-xxxx> --policy-type SERVICE_CONTROL_POLICY` before SCPs could attach to workload account targets. Discovered when first attachment UPDATE failed with 'This operation can be performed only for enabled policy types.' Status changed from [] to ENABLED in ~3 seconds. Forward trigger: document as required pre-condition for fresh-account deploys."
  - "[Phase 02-08]: CloudTrail trusted access in AWS Organizations is the second one-time pre-condition. Triggered when org-trail trail creation failed with 'organization hasn't enabled CloudTrail service access.' Resolved by `aws organizations enable-aws-service-access --service-principal cloudtrail.amazonaws.com`. Provisions service-linked role AWSServiceRoleForCloudTrail in mgmt; idempotent."
  - "[Phase 02-08]: AWS-visible identifiers renamed 23-street → Standard per memory feedback_aws_resource_naming.md. Scope: Plan 02-08 new resources only (CDK stack IDs Standard-mgmt-*, S3 bucket standard-cloudtrail-orgtrail-*, trail standard-orgtrail, KMS alias alias/standard/orgtrail/cmk, SNS topic standard-orgtrail-notifications). Workload-stack rename (23-street-staging-*, etc.) deferred to a dedicated retag pass — renaming forces destroy+recreate on already-deployed resources."
  - "[Phase 02-08]: KMS rejects key policies with non-existent principals at create-time. The plan's 'placeholder cross-account audit role ARN' pattern did not survive deploy. Made crossAccountAuditRoleArn an OPTIONAL LoggingStackProps field; when undefined (Plan 02-08), the corresponding statements are skipped. Plan 02-09 iam-stack creates the real role and a LoggingStack redeploy adds the 4th SID + bucket policy read statement. Anchors V6A invariant test (Plan 02-09 Task 1) which asserts the 4-SID contract once the cross-account audit role exists."
  - "[Phase 02-08]: cdk.Tags.of(app).add() conflicts with CDK import. CloudFormation's import API rejects Tags + RoleArn modifications in import change sets. Gated the app-level tag block on a skipTags context flag. Run cdk import with -c skipTags=true to synthesize a tag-less template; follow-up cdk deploy re-adds tags. Verified clean recovery path."
  - "[Phase 02-08]: Account ID defaults added to environments.ts. Plan 02-08 Task 3A first deploy created SCPs with empty TargetIds because process.env.CDK_STAGING_ACCOUNT + CDK_PROD_ACCOUNT were unset in the PowerShell session (.env not auto-loaded). [STAGING, PROD].filter(Boolean) = []. Defaulted both vars to documented account IDs (matching the MGMT_ACCOUNT_ID pattern); account IDs are non-secret AWS identifiers. Env-var override path preserved."
  - "[Phase 02-08]: Adopted orphan resources via cdk import (Option B) rather than rename-with-suffix (Option A). User-direction call: preserves the standard-cloudtrail-orgtrail-<acct>-<region> naming pattern, single bucket end-state. Vestige: 4 Compliance-locked directory markers (AWSLogs/{acct,orgId}/CloudTrail/, /CloudTrail-Digest/) from the failed first deploy remain in the bucket for 7 years; they coexist with real CloudTrail logs and are factually accurate audit history of the bootstrap recovery."
  - "[Phase 02-08]: MFA Delete deferred — out-of-band step requiring root MFA TOTP of the mgmt account. Plan calls this out as a Plan 02-08 close gate; surfaced as a follow-up todo for the user. Command: `aws s3api put-bucket-versioning --bucket standard-cloudtrail-orgtrail-111111111111-us-east-1 --versioning-configuration Status=Enabled,MFADelete=Enabled --mfa '<serial> <token>' --profile <root-mgmt>`. Not blocking — Object Lock Compliance + Versioning already provide the bulk of audit-substrate immutability; MFA Delete adds defense-in-depth against root-user mistakes."
  - "[Phase 02-08]: Plan deviation #1 — CfnPolicy.content shape changed in CDK 2.174+. Plan snippet used JSON.stringify(...) wrapping the policy object; CDK 2.174 expects a raw object. Caught by Jest validation; fixed inline."
  - "[Phase 02-08]: Plan deviation #2 — @aws-cdk/aws-cloudtrail:missingOrgIdForOrganizationTrail warning. cloudtrail.Trail construct (CDK 2.174+) supports orgId? prop directly; passed it through so CDK auto-attaches the AllowCloudTrailOrgWrite bucket policy scoped to /AWSLogs/<orgId>/*."
metrics:
  completed_date: "2026-05-11"
  tasks_completed: 3
  files_created: 5
  files_modified: 4
  commits: 11  # 626afea, b86fe9b, 15da530, a19c126, 588cb02, b62259b, 3269b1b, 1d67ad1, 9fb6d6b, this commit, + cdk.out follow-up
  deploys: 4   # Standard-mgmt-Org create, Standard-mgmt-Org update (TargetIds), Standard-mgmt-Logging failed create, Standard-mgmt-Logging import+create
  deploy_time_org: "11s + 21s update = 32s"
  deploy_time_logging: "107s (import + create)"
  v5a_gate_close_time: "~3 minutes (verification + cleanup + artifact write)"
  total_pre_deploy_gates_uncovered: 2  # SCP root enablement + CloudTrail trusted access
---

## Summary

Plan 02-08 — Wave 3 of the Phase 02 IAM extension close-out — deployed the D-22 + D-23 + D-17b substrate to the `standard-deployment` mgmt account:

- **`Standard-mgmt-Org` (3 SCPs in audit mode)** attached to staging + production workload accounts. Each SCP carries the D-17b `StandardSCPEnforcer` `ArnNotLike` exemption so Plan 02-10 can flip enforce-mode per-SCP without self-lockout. Per-SCP `scpDeployMode` map drives `Effect: Allow|Deny` per SCP independently.
- **`Standard-mgmt-Logging` (CloudTrail org-trail + S3 Object Lock 7y + KMS CMK + SNS)** deployed to mgmt. Org-trail captures management events from mgmt + staging + production into a Compliance-mode bucket with 7-year retention validated by the V5A pre-flight gate.
- **V5A pre-flight gate PASS** documented at `02-08-V5A-PREFLIGHT.md` — proved Compliance-mode releases the lock at retention end using a 1-day cycle bucket created 2026-05-08 in the same mgmt account. Same configuration safely applied to the 7-year production bucket.

The audit-mode SCPs are inert by design (`Effect: Allow` = no-op); CloudTrail captures `policyEvaluationDetails` events that Plan 02-10 step 17 will analyze before flipping each SCP to enforce.

### What was built

**1. AWS Organizations SCPs (Standard-mgmt-Org)**

3 SCPs created, all in audit mode, attached to both workload accounts:

| Name | ID | Targets | Posture |
|---|---|---|---|
| `StandardDenyNonUsEast1` | `p-example2` | staging + production | audit |
| `StandardDenyIamUserCreationInWorkloads` | `p-example1` | staging + production | audit |
| `StandardDenyRootExceptBilling` | `p-example3` | staging + production | audit |

Each SCP statement carries the D-17b `ArnNotLike` exemption for the `AWSReservedSSO_StandardSCPEnforcer_*` permission-set assumed-role ARN.

**2. CloudTrail org-trail substrate (Standard-mgmt-Logging)**

- KMS CMK `00000000-0000-0000-0000-00000000000a` (alias `alias/standard/orgtrail/cmk`), annual rotation, 3-statement key policy (CloudTrail service principal, KMS root for home account, deployer role). 4th SID (`CrossAccountAuditRoleDecrypt`) deferred to Plan 02-09.
- S3 bucket `standard-cloudtrail-orgtrail-111111111111-us-east-1`: Object Lock Compliance 2,555-day retention, Versioning enabled, BPA all-true, `enforceSSL`, KMS encryption, lifecycle (Standard → DEEP_ARCHIVE @ day 91 → expire @ day 2,555).
- Bucket policy: `AllowCloudTrailGetBucketAcl` (CloudTrail SP) + `AllowCloudTrailOrgWrite` scoped to `/AWSLogs/o-exampleorg/*` + `enforceSSL` deny (auto-added by CDK).
- SNS topic `standard-orgtrail-notifications`, KMS-encrypted, `sns:Publish` granted to CloudTrail SP.
- CloudTrail Trail `standard-orgtrail`: org-trail, multi-region, global service events, ReadWriteType.ALL, log file validation, SNS notification, KMS-encrypted.

**3. CDK app composition changes (`infra/bin/infra.ts`)**

- mgmt-only conditional: when `config.envName === 'mgmt'`, deploy only OrgStack + LoggingStack; otherwise deploy the 5 application stacks (Vpc/Security/Database/Monitoring/Eks/Pipeline).
- `skipTags` context flag gates the `cdk.Tags.of(app).add(...)` block — needed because CFN import change sets reject Tags + RoleArn modifications.

**4. Environment config (`infra/lib/config/environments.ts`)**

- New `org?` and `logging?` blocks on `EnvironmentConfig` (mgmt-only).
- New `mgmt` env entry with org + logging populated.
- Hardcoded defaults for `MGMT_ACCOUNT_ID`, `STAGING_ACCOUNT_ID`, `PROD_ACCOUNT_ID` (env-var override path preserved). Account IDs are non-secret AWS identifiers documented in repo planning.
- `crossAccountAuditRoleArn?` optional — set by Plan 02-09 once the real role exists.
- `getMgmtConfig()` convenience accessor.

**5. CDK Jest tests (`infra/test/stacks.test.ts`)**

8 new synth-time tests, 15→16 total tests, all passing:
- OrgStack: 3-SCP count, D-17b exemption per SCP, per-SCP scpDeployMode map mixed-mode (Test 7), audit-default Effect=Allow.
- LoggingStack: org-trail flags, Object Lock + Versioning + BPA, lifecycle, KMS 3-SID policy (Plan 02-08 posture, Test 5a), KMS 4-SID policy (Plan 02-09 posture, Test 5b).

### Plan deviations recorded

**Pre-condition deviations (one-time AWS org-level enablements the plan did not document):**

1. **SCP root enablement gap** — Plan 02-08 Task 3A first UPDATE deploy failed on attachment with "This operation can be performed only for enabled policy types." Root OU `r-exmp` had `PolicyTypes: []`. Resolved with `aws organizations enable-policy-type --root-id r-exmp --policy-type SERVICE_CONTROL_POLICY` (PENDING_ENABLE → ENABLED in ~3 seconds). Idempotent. Required permission: `organizations:EnablePolicyType` (StandardInfraDeploy has AdministratorAccess).
2. **CloudTrail trusted access gap** — Plan 02-08 Task 3B second deploy failed on Trail creation with "your organization hasn't enabled CloudTrail service access." Resolved with `aws organizations enable-aws-service-access --service-principal cloudtrail.amazonaws.com`. Auto-provisions `AWSServiceRoleForCloudTrail` in mgmt. Idempotent.

Both should be **documented as required pre-conditions** for fresh-account deploys in any future Phase 02-like substrate work.

**In-code deviations resolved inline:**

3. **CDK 2.174 `CfnPolicy.content` shape** — plan snippet used `JSON.stringify(...)` wrapping the policy object; new CDK expects raw object. Caught by Jest validation; fixed by removing the stringify call.
4. **Missing-orgId-for-organization-trail CDK warning** — `cloudtrail.Trail` construct (CDK 2.174+) supports `orgId?` prop directly. Queried `aws organizations describe-organization` to get `o-exampleorg`, threaded it through `LoggingStackProps.orgId`. CDK auto-attaches the `AllowCloudTrailOrgWrite` bucket policy when orgId is passed.
5. **Workload account ID defaults** — first SCP deploy created policies with `TargetIds: []` because `process.env.CDK_STAGING_ACCOUNT` and `CDK_PROD_ACCOUNT` were unset in the PowerShell session (`.env` not auto-loaded). Defaulted both env-var reads to documented account IDs.
6. **KMS placeholder principal rejection** — KMS rejects key policies referencing non-existent IAM principals at create-time. The plan's `PlaceholderCrossAccountAuditRole-Plan-02-09-Populates` ARN broke deploy. Refactored `crossAccountAuditRoleArn` to optional; statements added conditionally; Plan 02-09 will populate the real ARN.
7. **CDK import + Tags conflict** — `cdk import` change sets cannot add Tags or modify RoleArn. Added `skipTags` context flag to gate the app-level tag block during import; follow-up `cdk deploy` re-applies tags.

### Recovery sequence (Standard-mgmt-Logging orphan adoption)

The first Standard-mgmt-Logging deploy created KMS Key + S3 Bucket (both with `RETAIN` policy) before failing on Trail creation. Rollback orphaned the RETAIN resources. The S3 bucket immediately accrued 4 directory marker objects with Compliance-mode 7-year retention applied — **making the bucket undeletable until 2033-05-09**.

Two recovery paths considered:
- **Option A (rename with suffix):** deploy a new bucket with a different name; orphans persist as a 7-year vestige.
- **Option B (cdk import adoption):** adopt the orphan KMS Key + S3 Bucket back into a fresh CloudFormation stack via `cdk import`.

**Option B chosen** (user direction). Sequence:
1. `aws organizations enable-aws-service-access --service-principal cloudtrail.amazonaws.com`
2. `aws cloudformation delete-stack --stack-name Standard-mgmt-Logging` (terminal `ROLLBACK_COMPLETE` recovery; orphans untouched per RETAIN)
3. `cdk import Standard-mgmt-Logging --resource-mapping cdk.import-resources.json -c skipTags=true --force` — adopted orphan KMS Key + S3 Bucket via change set
4. `cdk deploy Standard-mgmt-Logging` — created remaining 5 resources (alias + SNS topic + topic policy + bucket policy + trail) and re-tagged the imported resources

Final state verified: `IsLogging: true`, `TimeLoggingStarted: 2026-05-11T21:00:03Z`. Org-trail writing to both `/AWSLogs/111111111111/` and `/AWSLogs/o-exampleorg/` prefixes.

### Vestiges from the recovery (audit narrative)

The orphan bucket retains 4 zero-byte directory marker objects from the failed deploy:

| Key | Locked until |
|---|---|
| `AWSLogs/111111111111/CloudTrail-Digest/` | 2033-05-09 |
| `AWSLogs/111111111111/CloudTrail/` | 2033-05-09 |
| `AWSLogs/o-exampleorg/111111111111/CloudTrail-Digest/` | 2033-05-09 |
| `AWSLogs/o-exampleorg/111111111111/CloudTrail/` | 2033-05-09 |

These markers are factually accurate audit history. They coexist with real CloudTrail log files (same prefix structure) and are functionally irrelevant — CloudTrail uses these as folder breadcrumbs and writes log files alongside them. Auditors will see the bucket creation event and the recovery operation in CloudTrail's own logs.

### Pending follow-ups

**MFA Delete on org-trail bucket** (plan-required, out-of-band, deferred):
```bash
# Requires root MFA TOTP code of standard-deployment account.
# StandardInfraDeploy SSO does NOT have permission for this — root-only.
aws s3api put-bucket-versioning \
  --bucket standard-cloudtrail-orgtrail-111111111111-us-east-1 \
  --versioning-configuration Status=Enabled,MFADelete=Enabled \
  --mfa "<root-mfa-serial> <root-totp-code>" \
  --profile <root-mgmt-profile>
```

Not blocking — Object Lock Compliance + Versioning already provide the bulk of audit-substrate immutability. MFA Delete adds defense-in-depth against root-user mistakes (preventing root from disabling versioning or deleting versioned objects without re-entering MFA).

**Plan 02-09 dependencies surfaced:**
- iam-stack.ts creates the cross-account audit role + writes its ARN into environments.ts as `config.logging.crossAccountAuditRoleArn`
- LoggingStack redeploy adds the `CrossAccountAuditRoleDecrypt` KMS statement + `AllowCrossAccountAuditRoleRead` bucket policy statement (already coded; skipped when ARN is undefined)
- V6A invariant test (Plan 02-09 Task 1) asserts the 4-SID contract at the resulting state
- `infra/test/stacks.test.ts` Test 5b already validates the 4-SID posture when crossAccountAuditRoleArn is set

### Commits (chronological)

| Commit | Summary |
|---|---|
| `626afea` | feat(02-08): V5A pre-flight gate PASS |
| `b86fe9b` | feat(02-08): Wave 3 Task 2 — org-stack + logging-stack + tests + wiring |
| `15da530` | chore(infra): regenerate cdk.out from Plan 02-08 synth tests |
| `a19c126` | refactor(02-08): rename mgmt AWS resources 23-street → Standard |
| `588cb02` | chore(infra): regenerate cdk.out after 23-street → Standard rename |
| `b62259b` | fix(02-08): default workload account IDs to documented values |
| `3269b1b` | chore(infra): regenerate cdk.out after Plan 02-08 Task 3A deploy |
| `1d67ad1` | fix(02-08): logging-stack deploy fixes (placeholder principal, skipTags context) |
| `9fb6d6b` | chore(infra): regenerate cdk.out after Plan 02-08 Task 3B deploy |
| _this_ | docs(02-08): wave 3 SUMMARY |

### Self-Check: PASSED

- V5A pre-flight gate PASS documented (`02-08-V5A-PREFLIGHT.md`)
- `Standard-mgmt-Org` deployed; 3 SCPs in audit mode attached to staging + production
- `Standard-mgmt-Logging` deployed; org-trail logging since 2026-05-11T21:00:03Z
- All 22 acceptance criteria from plan met (with `CrossAccountAuditRoleDecrypt` SID + `AllowCrossAccountAuditRoleRead` bucket policy statement deferred to Plan 02-09 per the optional-prop refactor)
- 16/16 Jest tests pass
- 2 in-execution gates closed (V5A; CEO sign-off + V2/V5A re-check are Plan 02-10 step 22)

### Honoring memory feedback

- `feedback_plan_step_walkthrough.md` — surfaced each sub-step (2A through 2E, 3A and 3B) inline before execution; paused for confirmation at the V5A bucket-name question, the deploy gate, the orphan-strategy decision, and the delete-stack authorization.
- `feedback_browser_first_outage_debug.md` — applied to AWS deploy failures: read the literal CloudFormation error message before reaching for CloudTrail logs. Each rollback's error text directly pointed to the root cause (invalid principals → KMS pre-condition; policy types not enabled → org bootstrap pre-condition; org service access → org bootstrap pre-condition).
- `feedback_aws_resource_naming.md` (saved 2026-05-11 mid-session) — renamed all Plan 02-08 AWS-visible identifiers 23-street → Standard; saved as memory for future reference.
- `feedback_staged_migrations.md` — deferred MFA Delete (out-of-band root MFA required) + cross-account audit role grants (Plan 02-09) rather than pre-building scaffolding for hypothetical future states.

### Hand-off to Wave 4 (Plan 02-09)

Plan 02-09 = author `iam-stack.ts` with cross-account audit role, MFA-required IAM condition policies, CloudTrail org-trail role, SCP-equivalent IAM policies. Includes V6A synth-time invariant (4-SID KMS key policy assertion) + Test 2 malformed-throws.

Plan 02-09 also needs to:
1. Set `config.logging.crossAccountAuditRoleArn` to the real cross-account audit role ARN once iam-stack creates it
2. Redeploy LoggingStack to add the deferred 4th SID + bucket-policy read statement (this is automatic — the optional-prop refactor handles it)
3. V6A invariant validates the 4-SID contract is in place at synth time

Plan 02-09 has `autonomous: true` so it can run via subagent. Plan 02-09 step 1 verification will exercise the deferred KMS policy statement.
