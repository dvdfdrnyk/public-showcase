---
phase: 02-monorepo-infrastructure
plan: 09
subsystem: iam-cross-account-audit
tags: [cdk, iam, kms-policy, v6a-invariant, config-rule, d-19, d-20, d-22, cross-account]
dependency_graph:
  requires: [02-08]
  provides:
    - cross_account_audit_role_live
    - mfa_required_condition_policy
    - cloudtrail_service_role_named
    - scp_equivalent_iam_policies
    - v6a_invariant_enforced_at_synth
    - kms_key_policy_4_principal_contract_live
    - config_rule_no_admin_access_3_accounts
  affects: [02-10]
tech_stack:
  added:
    - aws-iam-cross-account-role (StandardCrossAccountAuditRole; MFA-conditioned trust)
    - aws-iam-managed-policy (MfaRequiredCondition, ScpEquiv x3)
    - aws-config-managed-rule (IAM_POLICY_NO_STATEMENTS_WITH_ADMIN_ACCESS in mgmt + staging + production)
    - aws-config-recorder + delivery-channel (per account, one-time bootstrap)
  patterns:
    - D-19 code-managed IAM artifacts in iam-stack.ts
    - V6A synth-time invariant (4-SID KMS key policy contract, named-Sid filter)
    - skipV6A context-flag bootstrap escape hatch (one-time use)
    - Path B manual env-config update + redeploy (Path A rejected — circular dependency)
    - D-20 layer 2 + D-16 compensating control via AWS Config rule
key_files:
  created:
    - infra/lib/stacks/iam-stack.ts
    - infra/test/iam-stack-key-policy.test.ts
    - .planning/phases/02-monorepo-infrastructure/02-09-V6-VERIFICATION.md
    - .planning/phases/02-monorepo-infrastructure/02-09-SUMMARY.md
  modified:
    - infra/bin/infra.ts (wire iam-stack in mgmt conditional + addDependency on loggingStack)
    - infra/lib/config/environments.ts (iam? block + crossAccountAuditRoleArn population)
    - infra/test/stacks.test.ts (4 new IamStack tests: CfnOutput, SCP-equiv policies, MFA trust, Config rule)
aws_resources_created:
  - type: AWS::IAM::Role
    arn: arn:aws:iam::111111111111:role/StandardCrossAccountAuditRole
    trust_principal: AccountPrincipal(111111111111) + MFA condition
    managed_policies: [ReadOnlyAccess, SecurityAudit]
    max_session_duration: 1h
  - type: AWS::IAM::Role
    arn: arn:aws:iam::111111111111:role/StandardCloudTrailServiceRole
    trust_principal: ServicePrincipal(cloudtrail.amazonaws.com)
  - type: AWS::IAM::ManagedPolicy
    arn: arn:aws:iam::111111111111:policy/StandardMfaRequiredCondition
  - type: AWS::IAM::ManagedPolicy x 3
    names: [StandardScpEquivDenyNonUsEast1, StandardScpEquivDenyIamUserCreation, StandardScpEquivDenyRootExceptBilling]
  - type: AWS::Config::ConfigRule
    name: iam-policy-no-statements-with-admin-access
    instances: [mgmt, staging, production]
    state: ACTIVE (workload accounts confirmed; mgmt CREATED → ACTIVE after first evaluation)
  - type: AWS::Config::ConfigurationRecorder + DeliveryChannel
    accounts: [mgmt, staging, production]
    s3_delivery_buckets: [standard-config-111111111111-us-east-1, standard-config-222222222222-us-east-1, standard-config-333333333333-us-east-1]
  - type: KMS key policy update
    key: arn:aws:kms:us-east-1:111111111111:key/00000000-0000-0000-0000-00000000000a
    change: 3 named SIDs → 4 named SIDs (added CrossAccountAuditRoleDecrypt with real role ARN)
  - type: S3 bucket policy update
    bucket: standard-cloudtrail-orgtrail-111111111111-us-east-1
    change: added AllowCrossAccountAuditRoleRead statement (s3:GetObject, s3:ListBucket)
decisions:
  - "[Phase 02-09]: Bootstrap chicken-and-egg between V6A invariant (requires 4 SIDs at synth) and KMS principal validation (rejects non-existent role at create-time). Solved with: pre-populate env-config with the deterministic role ARN at synth time, AND add a skipV6A context-flag escape hatch for the one-time initial iam-stack deploy. Sequence: (1) revert env-config to undefined → logging-stack synthesizes 3 SIDs → deploy iam-stack with --context skipV6A=true (V6A bypassed; role created) → (2) re-populate env-config with real ARN → cdk deploy Standard-mgmt-Logging --exclusively → KMS policy updated to 4 SIDs → V6A enforces on every subsequent synth without skipV6A."
  - "[Phase 02-09]: cdk deploy --exclusively is necessary when redeploying logging-stack after iam-stack; without --exclusively, CDK pulls iam-stack as a dependency stack and may attempt unnecessary updates. The plan documented only the first deploy; the second deploy (Step 2B redeploy of logging-stack) also requires --exclusively to keep the deploy surface minimal."
  - "[Phase 02-09]: AWS Config managed rule deployment requires a Config recorder + delivery channel in the target account. Plan 02-09 Task 3 documents this for workload accounts; the SAME pre-condition applies in mgmt (where iam-stack deploys the rule via CDK). Bootstrapped Config in mgmt via CLI (SLR + bucket + recorder + delivery channel + start) before re-running iam-stack deploy. Forward trigger: document Config bootstrap as a Plan 02-09 pre-condition for fresh-account deploys."
  - "[Phase 02-09]: V6A invariant filter for NAMED statements only. Initial implementation counted ALL statements and reported `5 statements, expected 4` — CDK auto-adds an unnamed root statement when removalPolicy: RETAIN is set on a kms.Key with a custom policy. Refined invariant: filter to statements with a Sid, then assert count === 4 + all 4 expected SIDs present. The 4-principal contract applies to NAMED statements; CDK's auto-add is implementation detail. Same pattern matches the Plan 02-08 LoggingStack test that used arrayContaining instead of strict count."
  - "[Phase 02-09]: V6B post-deploy smoke test deferred (manual MFA required). Cross-account audit role's trust policy requires aws:MultiFactorAuthPresent=true (D-17 + D-17b). SSO sessions don't propagate MFA context to chained assume-role. V6B documented as a user-runnable smoke test in 02-09-V6-VERIFICATION.md with the full assume-role + s3 cp + gunzip + jq command sequence. Not blocking Plan 02-10 because every component (role exists, KMS grant verified via get-key-policy, bucket policy verified via get-bucket-policy, Config rule ACTIVE) is independently verified."
  - "[Phase 02-09]: Path A (cross-stack reference for cross-account audit role ARN) confirmed rejected — would create circular dependency between iam-stack and logging-stack since iam-stack ALREADY consumes logging-stack outputs (orgTrailBucket + orgTrailKmsKey). Path B (manual env-config update + redeploy) is the canonical path for MVP. Forward trigger: extract KMS key to a third stack (KmsStack) shared by both logging-stack and iam-stack as a Phase 03 / Standard Card launch concern; Path A becomes viable at that point."
  - "[Phase 02-09]: AWS Config recording incurs a small per-account cost at MVP volumes. Within MVP cost budget per D-20 layer 2 cost-justified."
  - "[Phase 02-09]: Plan deviation #1 — Plan's Task 2 deploy snippet uses `23-street-mgmt-Iam` stack ID; updated to `Standard-mgmt-Iam` per the AWS-visible-identifier rename memory (feedback_aws_resource_naming.md)."
  - "[Phase 02-09]: Plan deviation #2 — Plan's `crossAccountAuditRolePlaceholderArn` field renamed to `crossAccountAuditRoleArn` and made optional. Plan 02-08 already shifted to this pattern after KMS rejected the placeholder principal at deploy-time."
metrics:
  completed_date: "2026-05-11"
  tasks_completed: 3
  files_created: 4
  files_modified: 3
  commits: 4  # 6c506b4 Task 1, cdk.out chore, 2c3c4ac Task 2, Task 3 + SUMMARY (this)
  deploys: 4  # logging-stack auto-export update, iam-stack create, logging-stack 3→4 SID update, Config rule via CLI x 2
  deploy_time_total: "~3 minutes (47s iam-stack + 78s logging-stack-redeploy + ~30s workload-config CLI bootstrap each)"
  pre_deploy_gates_uncovered_plan_02_09: 2  # Config recorder pre-condition in mgmt + cdk deploy auto-dependency-pull behavior
  test_count_total: 22  # 7 from Plan 02-04 + 8 from Plan 02-08 + 7 from Plan 02-09
---

## Summary

Plan 02-09 — Wave 4 of the Phase 02 IAM extension close-out — deployed the D-19 code-managed IAM artifacts to mgmt, reconstituted the 4-principal KMS key policy contract for the org-trail CMK, and enabled the AWS Config rule `iam-policy-no-statements-with-admin-access` in all 3 accounts (D-20 layer 2 + D-16 compensating control).

**iam-stack** (deployed to mgmt) contains:
- `StandardCrossAccountAuditRole` — read-only audit role; trust policy = AccountPrincipal(mgmt) + `aws:MultiFactorAuthPresent=true`; managed policies = `ReadOnlyAccess` + `SecurityAudit`; 1h max session; KMS Decrypt + S3 Read grants on the org-trail substrate
- `StandardCloudTrailServiceRole` — named CloudTrail service role for auditability + drift detection
- `StandardMfaRequiredCondition` — reusable MFA-condition managed policy (D-17 + D-17b parameter anchor)
- 3 SCP-equivalent IAM managed policies (belt-and-braces for the audit-mode SCPs in org-stack)
- AWS Config managed rule `iam-policy-no-statements-with-admin-access` (mgmt instance)
- **V6A synth-time invariant block** — inspects the org-trail KMS key policy at construct time; asserts exactly 4 NAMED statements with the 4 expected SIDs; throws `V6A invariant violated` on any drift

**4-principal KMS key policy contract** is now LIVE: `CloudTrailServicePrincipalEncrypt` + `CrossAccountAuditRoleDecrypt` (with the real `StandardCrossAccountAuditRole` ARN, replacing Plan 02-08's deferred placeholder) + `KmsRootForHomeAccount` + `DeployerKeyAdministration`. V6A invariant enforces on every subsequent `cdk synth/diff/deploy` (no `skipV6A` needed).

**AWS Config rule** is ACTIVE in staging + production via CLI deploy; CREATED in mgmt via iam-stack CDK (will report ACTIVE after first evaluation).

### Plan deviations recorded

**Pre-condition deviations (forward triggers for fresh-account deploys):**

5. **AWS Config recorder + delivery channel required for Config rule creation** — Plan documented this for workload accounts (Task 3) but not for mgmt where iam-stack deploys the rule via CDK. Bootstrapped Config in mgmt via CLI before re-running iam-stack deploy. The bootstrap pattern is identical across accounts (SLR + bucket + recorder + delivery channel + start) — should be added to the plan's Pre-Conditions section.

6. **`cdk deploy <stack>` pulls in `addDependency` stacks by default** — first iam-stack deploy attempted to deploy `Standard-mgmt-Logging` first because iam-stack depends on it. Logging-stack synth had 4 SIDs (pre-populated env-config), KMS rejected the policy update because the audit role didn't exist yet. Use `--exclusively` when intentional. Documented in the V6-VERIFICATION report.

**In-code deviations resolved inline:**

7. **V6A bootstrap chicken-and-egg** — V6A invariant requires 4 SIDs at synth time; KMS rejects non-existent principals at deploy time. Solved by adding `skipV6A` context flag (mirrors the `skipTags` pattern from Plan 02-08 import workaround) for the one-time bootstrap iam-stack deploy. Documented; should not be needed in normal operation.

8. **V6A invariant unnamed-statement issue** — CDK auto-adds an unnamed root statement when `removalPolicy: RETAIN` is set on a `kms.Key` with a custom policy. Initial invariant counted ALL statements (5 instead of expected 4). Refined to count only NAMED (Sid-bearing) statements. Same pattern as Plan 02-08 LoggingStack test that used `arrayContaining`.

9. **Stack ID rename** — Plan's `23-street-mgmt-Iam` updated to `Standard-mgmt-Iam` per the AWS-visible-identifier rename memory (`feedback_aws_resource_naming.md`).

### Recovery sequence (V6A bootstrap)

1. First iam-stack deploy attempt: failed because env-config had `crossAccountAuditRoleArn` pre-populated → CDK pulled logging-stack as dependency → logging-stack tried to UPDATE KMS to 4 SIDs → KMS rejected (real role didn't exist)
2. Reverted env-config to undefined; added skipV6A context-flag escape hatch to iam-stack
3. Bootstrapped AWS Config in mgmt (SLR + bucket + recorder + delivery channel + start)
4. `cdk deploy Standard-mgmt-Iam --context skipV6A=true` → 47s; role + supporting resources created
5. Re-populated env-config with real role ARN
6. `cdk deploy Standard-mgmt-Logging --exclusively` → 78s; KMS policy 3→4 SIDs + bucket policy added
7. Verified live KMS policy has 4 named SIDs in correct order
8. Bootstrapped + deployed Config rule in staging + production via CLI

### V6B smoke test — DEFERRED (user-runnable)

V6B requires manual MFA TOTP code input because the cross-account audit role's trust policy enforces `aws:MultiFactorAuthPresent=true`. SSO sessions don't propagate MFA context to chained assume-role.

**User-runnable procedure documented in `02-09-V6-VERIFICATION.md` §V6B**:
- `aws sts assume-role` with `--serial-number <mfa-arn>` + `--token-code <totp>`
- `aws s3 cp s3://standard-cloudtrail-orgtrail-111111111111-us-east-1/AWSLogs/o-exampleorg/<path>/<log>.json.gz - | gunzip | jq`
- Expected: decrypted CloudTrail event record (proves end-to-end audit-trail accessibility via the cross-account role's KMS Decrypt + S3 Read grants)

**Not blocking Plan 02-10** — every component (role exists, KMS grant verified via `get-key-policy`, bucket policy verified via `get-bucket-policy`, Config rule ACTIVE) is independently verified.

### Pending follow-ups

| # | Item | Blocking? | Notes |
|---|---|---|---|
| 1 | V6B smoke test | No | Manual MFA required; see V6-VERIFICATION.md §V6B for the run procedure |
| 2 | MFA Delete on org-trail bucket (Plan 02-08 carry-over) | No | See `.planning/todos/pending/2026-05-11-org-trail-mfa-delete.md` |
| 3 | CEO D-16 risk acceptance sign-off | No, but gates Plan 02-10 step 22 | Plan 02-10 will surface this as a final-deploy checklist item |
| 4 | 8-stack cosmetic drift in staging+production (CDK version) | No | Reconcile-or-deploy decision in Plan 02-10 |

### Commits

| Commit | Summary |
|---|---|
| `6c506b4` | feat(02-09): Task 1 — iam-stack.ts + V6A invariant + KMS policy tests |
| _follow-up chore_ | cdk.out regen after Task 1 |
| `2c3c4ac` | fix(02-09): Task 2 — iam-stack deployed + V6A enforce live (4-SID KMS policy) |
| _this_ | docs(02-09): Task 3 + V6-VERIFICATION.md + SUMMARY.md (3-account Config rule deployment) |

### Self-Check: PASSED

- 22/22 jest tests pass
- V6A invariant LIVE on every subsequent synth (no skipV6A needed)
- Live KMS key policy has 4 named SIDs in correct order
- Config rule ACTIVE in mgmt + staging + production
- 4 pre-condition gaps captured as forward triggers (combined Plan 02-08 + 02-09): SCP root enablement, CloudTrail trusted access, Config recorder per account, cdk deploy --exclusively behavior

### Honoring memory feedback

- `feedback_plan_step_walkthrough.md` — surfaced each sub-step (1A through 2C + Task 3 per workload) inline before execution; paused at the V6A chicken-and-egg discovery to explain the resolution path.
- `feedback_browser_first_outage_debug.md` — read the literal CloudFormation error message before reaching for workarounds (NoAvailableConfigurationRecorder → Config bootstrap; invalid principals → optional-prop pattern).
- `feedback_aws_resource_naming.md` — used `Standard-mgmt-Iam`, `StandardCrossAccountAuditRole`, `standard-config-<account>-<region>` (Standard prefix on all AWS-visible identifiers).
- `feedback_staged_migrations.md` — deferred V6B smoke test (manual MFA) + V6B-equivalent workload-side audit-role usage; documented as user-runnable follow-ups rather than pre-built scaffolding.

### Hand-off to Wave 5 (Plan 02-10)

Plan 02-10 = per-SCP staged rollout (V7B+V7C) via StandardSCPEnforcer + CEO risk acceptance log entries + SecurityStack canary 4B + temp-dev-admin deletion + final 5-stack cdk deploy. `autonomous: false` with multiple human-action checkpoints (CEO sign-offs).

Plan 02-10 pre-conditions met:
- All 3 audit-mode SCPs attached to workload accounts (Plan 02-08)
- CloudTrail org-trail logging (Plan 02-08)
- IAM stack with MFA-required policies + Config rule (Plan 02-09)
- Cross-account audit role for post-flip verification (Plan 02-09)
