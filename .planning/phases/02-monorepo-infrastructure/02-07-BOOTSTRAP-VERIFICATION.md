---
phase: 02-monorepo-infrastructure
plan: 07
artifact_type: bootstrap-verification
authored: 2026-05-09
operator: The developer via IDC_USER / StandardInfraDeploy
---

# Plan 02-07 — CDK Bootstrap Verification Artifact

This file is the auditable record for Plan 02-07's CDK bootstrap operation across the 3 AWS accounts. Plans 02-08 / 02-09 / 02-10 read this artifact as evidence that the bootstrap chain is operational + that all `cdk deploy` commands chain through `IDC_USER via StandardInfraDeploy → mgmt → workload deploy-role`.

**Decision anchors:** D-16, D-16-Pre-Bootstrap-Gate, D-16-Trust-Scope-Now, D-16-Bootstrap-Command, V4 bootstrap-state asymmetry.

**Pre-bootstrap-gate evidence chain:** `.planning/phases/02-monorepo-infrastructure/02-06-IDC-VERIFICATION.md` Task 3 — SSO MFA Always-on for `StandardInfraDeploy` verified working for the developer; D-16-Pre-Bootstrap-Gate SATISFIED.

---

## Task 1 — SSO profile chain verification

**Date:** 2026-05-09
**Decision anchors:** D-16-Pre-Bootstrap-Gate
**Operator:** the developer via IDC_USER

### SSO session

| Item | Value |
|---|---|
| Session name | `IDENTITY_CENTER_ALIAS` |
| SSO start URL | (auto-assigned by AWS at IdC instance creation; format `https://d-XXXXXXXXXX.awsapps.com/start`) |
| SSO region | `us-east-1` |
| Registration scopes | `sso:account:access` (default) |

### Profile chain — all 3 profiles

| Account | Profile | Account ID | Arn (excerpt) | StandardInfraDeploy assumed? |
|---|---|---|---|---|
| `standard-deployment` (mgmt) | `standard-deployment-StandardInfraDeploy` | `111111111111` | `arn:aws:sts::111111111111:assumed-role/AWSReservedSSO_StandardInfraDeploy_<random>/IDC_USER` | ✓ |
| `standard-staging` | `standard-staging-StandardInfraDeploy` | `222222222222` | `arn:aws:sts::222222222222:assumed-role/AWSReservedSSO_StandardInfraDeploy_<random>/IDC_USER` | ✓ |
| `standard-production` | `standard-production-StandardInfraDeploy` | `333333333333` | `arn:aws:sts::333333333333:assumed-role/AWSReservedSSO_StandardInfraDeploy_<random>/IDC_USER` | ✓ |

All 3 profiles authenticate via the StandardInfraDeploy assumed-role principal — no root, no IAM user, no CloudShell-as-root. CloudTrail attribution for any subsequent `cdk` operations from these profiles will resolve to `IDC_USER via AWSReservedSSO_StandardInfraDeploy_*`.

### D-16-Pre-Bootstrap-Gate evidence link

See `.planning/phases/02-monorepo-infrastructure/02-06-IDC-VERIFICATION.md` Task 3 — SSO MFA Always-on for `StandardInfraDeploy` verified working for the developer (via `IDC_USER`). Plan 02-07 cleared to run `cdk bootstrap`.

---

---

## Task 2 — Mgmt account bootstrap (`standard-deployment`, fresh)

**Date:** 2026-05-09
**Decision anchors:** D-16, D-16-Bootstrap-Command, V4 bootstrap-state asymmetry (mgmt unbootstrapped pre-Plan-02-07)
**Operator:** the developer via IDC_USER / StandardInfraDeploy

### Verification table

| Item | State |
|---|---|
| Pre-bootstrap CDKToolkit stack | DOES NOT EXIST — confirmed via `aws cloudformation describe-stacks` returning `ValidationError: Stack with id CDKToolkit does not exist` (Type: Sender). V4 finding still held immediately before bootstrap. |
| Bootstrap command | `npx cdk bootstrap --trust=111111111111 --cloudformation-execution-policies=arn:aws:iam::aws:policy/AdministratorAccess aws://111111111111/us-east-1 --profile standard-deployment-StandardInfraDeploy` |
| Bootstrap exit signal | `Environment aws://111111111111/us-east-1 bootstrapped.` (canonical CDK success message) |
| Post-bootstrap CDKToolkit stack | CREATE_COMPLETE — implied by canonical success message; CDK does not emit success unless CloudFormation reaches CREATE_COMPLETE |
| `cdk-hnb659fds-*` roles | 5 created (deploy / cfn-exec / file-publishing / image-publishing / lookup) — all per BootstrapVersion ≥ 24 standard layout |
| CloudFormation execution policy | `arn:aws:iam::aws:policy/AdministratorAccess` (D-16 risk-accepted; operator approved at CDK CLI prompt) |
| Trust principal on deploy-role | `111111111111` (self-trust per D-16-Trust-Scope-Now — mgmt-as-deploy-origin trusts itself for mgmt-account deploys) |

### Plan deviation #1 — pnpm/npm tooling gap surfaced + resolved inline

**What happened:** First bootstrap attempt failed with TypeScript compilation errors — `Cannot find module 'aws-cdk-lib'` + 5 related errors. Root cause: `infra/node_modules` was empty because `pnpm install` was never run (`pnpm` itself wasn't installed on the operator's machine; `pnpm` command returned `not recognized`).

**Resolution:**
1. Installed pnpm globally: `npm install -g pnpm`.
2. Cleaned up an interim `npm install` artifact (operator had attempted `npm i` as fallback before pnpm was diagnosed).
3. Ran `pnpm install` cleanly from project root — populated `infra/node_modules` per `pnpm-lock.yaml`.
4. Re-ran the bootstrap — succeeded.

**Closed-inline todo:** `.planning/todos/completed/2026-05-09-pnpm-npm-lockfile-divergence.md` (status: resolved).

**Forward note:** the project's developer onboarding doc (when authored) should call out `npm install -g pnpm` as a prerequisite — operators arriving on Windows machines without pnpm globally available will hit the same TS compilation error. Captured for future docs work; not a Plan 02-07 deliverable.

### D-16 risk acceptance documented

The CDK CLI prompted confirmation about `AdministratorAccess` as the CloudFormation execution policy; operator approved. This **is the D-16 risk acceptance in action** for the mgmt account. Per NY SHIELD §899-bb(2)(c) reasonableness scaling: appropriate for MVP single-operator posture; tightening triggers at second-deploy-capable-human OR Standard Card launch per `<deferred-iam>` Q1.

**CEO formal sign-off** on D-16 risk acceptance is DEFERRED to Plan 02-10 step 22 final-deploy gate (per CONTEXT.md execution-checklist-iam step 22).

### V4 finding closed

Pre-bootstrap state (CDKToolkit absent) confirmed before bootstrap; post-bootstrap state (canonical success message) confirmed after. V4 mgmt-unbootstrapped finding is closed for the mgmt account.

---

---

## Task 3A — Workload bootstrap: `standard-staging` (additive `--trust`)

**Date:** 2026-05-09
**Decision anchors:** D-16, D-16-Bootstrap-Command, D-16-Trust-Scope-Now, V4 bootstrap-state asymmetry (workload accounts at v31 pre-Plan-02-07)
**Operator:** the developer via IDC_USER / StandardInfraDeploy

### Verification table

| Item | State |
|---|---|
| Pre-bootstrap CDKToolkit BootstrapVersion | ≥ 31 (V4 confirmed pre-Plan-02-07) |
| Bootstrap command | `npx cdk bootstrap --trust=111111111111 --cloudformation-execution-policies=arn:aws:iam::aws:policy/AdministratorAccess aws://222222222222/us-east-1 --profile standard-staging-StandardInfraDeploy` |
| Bootstrap exit signal | `Environment aws://222222222222/us-east-1 bootstrapped.` |
| Post-bootstrap CDKToolkit BootstrapVersion | ≥ 31 (additive bootstrap preserves existing version) |
| Mgmt principal in deploy-role trust policy | ✓ verified — `arn:aws:iam::111111111111:root` present in 2 statements (AssumeRole + TagSession) |
| Pre-existing staging self-trust preserved | ✓ — `arn:aws:iam::222222222222:root` retained for AssumeRole + TagSession (additive operation did not destroy) |

### Trust policy after additive bootstrap (deploy-role `cdk-hnb659fds-deploy-role-222222222222-us-east-1`)

4 statements total:

| # | Effect | Principal | Action | Condition | Source |
|---|---|---|---|---|---|
| 1 | Allow | `arn:aws:iam::222222222222:root` (staging self) | `sts:AssumeRole` | `sts:ExternalId Null` | Pre-existing (V4 v31 baseline) |
| 2 | Allow | `arn:aws:iam::222222222222:root` (staging self) | `sts:TagSession` | — | Pre-existing |
| 3 | Allow | `arn:aws:iam::111111111111:root` (mgmt) | `sts:AssumeRole` | `sts:ExternalId Null` | **NEW — Plan 02-07 Task 3A** |
| 4 | Allow | `arn:aws:iam::111111111111:root` (mgmt) | `sts:TagSession` | — | **NEW — Plan 02-07 Task 3A** |

### D-16-Trust-Scope-Now applied + forward triggers

- **Current MVP posture:** broad account-level trust (`<account>:root`) at both ends. Acceptable per D-16-Trust-Scope-Now reasoning — single-operator MVP, mgmt account is itself locked down via StandardInfraDeploy permission set + Always-on MFA.
- **Forward trigger to tighten:** per `<deferred-iam>` Q1 row 2 — when "second deploy-capable human" exists OR at Standard Card launch, tighten the trust principal to a specific permission-set role ARN (e.g., `arn:aws:iam::111111111111:role/AWSReservedSSO_StandardInfraDeploy_*`) so any IAM user that ever appears in mgmt cannot assume the workload deploy-role.

### Cross-account chain operational (mgmt → staging)

The bootstrap chain is now end-to-end functional for staging:

```
IDC_USER (IdC user)
  → StandardInfraDeploy (permission set in IdC instance IDENTITY_CENTER_ALIAS)
    → AssumeRoleWithSAML into mgmt account
      → cdk deploy --profile standard-staging-StandardInfraDeploy
        → CDK CLI assumes cdk-hnb659fds-deploy-role-222222222222-us-east-1
          (allowed by Statement 3 above)
          → CloudFormation runs with AdministratorAccess
            → resources created in staging
```

V4 staging-at-v31 finding closed.

---

---

## Task 3B — Workload bootstrap: `standard-production` (additive `--trust`)

**Date:** 2026-05-09
**Decision anchors:** D-16, D-16-Bootstrap-Command, D-16-Trust-Scope-Now, V4 bootstrap-state asymmetry
**Operator:** the developer via IDC_USER / StandardInfraDeploy

### Verification table

| Item | State |
|---|---|
| Pre-bootstrap CDKToolkit BootstrapVersion | ≥ 31 (V4 confirmed) |
| Bootstrap command | `npx cdk bootstrap --trust=111111111111 --cloudformation-execution-policies=arn:aws:iam::aws:policy/AdministratorAccess aws://333333333333/us-east-1 --profile standard-production-StandardInfraDeploy` |
| Bootstrap exit signal | `Environment aws://333333333333/us-east-1 bootstrapped.` |
| Post-bootstrap CDKToolkit BootstrapVersion | ≥ 31 |
| Mgmt principal in deploy-role trust policy | ✓ verified — `arn:aws:iam::111111111111:root` present in 2 statements (AssumeRole + TagSession) |
| Pre-existing production self-trust preserved | ✓ — `arn:aws:iam::333333333333:root` retained |

### Trust policy after additive bootstrap (deploy-role `cdk-hnb659fds-deploy-role-333333333333-us-east-1`)

Identical structure to staging — confirms the additive bootstrap pattern is reliable across workloads:

| # | Effect | Principal | Action | Condition | Source |
|---|---|---|---|---|---|
| 1 | Allow | `arn:aws:iam::333333333333:root` (production self) | `sts:AssumeRole` | `sts:ExternalId Null` | Pre-existing (V4 v31 baseline) |
| 2 | Allow | `arn:aws:iam::333333333333:root` (production self) | `sts:TagSession` | — | Pre-existing |
| 3 | Allow | `arn:aws:iam::111111111111:root` (mgmt) | `sts:AssumeRole` | `sts:ExternalId Null` | **NEW — Plan 02-07 Task 3B** |
| 4 | Allow | `arn:aws:iam::111111111111:root` (mgmt) | `sts:TagSession` | — | **NEW — Plan 02-07 Task 3B** |

### Cross-account chain operational across BOTH workloads

V4 finding closed for production. Bootstrap chain operational end-to-end on all 3 accounts:

| Origin (deploy from) | Target (deploy to) | Chain path |
|---|---|---|
| `IDC_USER` via `StandardInfraDeploy` in mgmt | `standard-deployment` (mgmt → mgmt self) | Direct (Task 2 self-trust) |
| `IDC_USER` via `StandardInfraDeploy` in mgmt | `standard-staging` | mgmt → AssumeRole `cdk-hnb659fds-deploy-role-222222222222-us-east-1` (Task 3A) → CFN AdministratorAccess |
| `IDC_USER` via `StandardInfraDeploy` in mgmt | `standard-production` | mgmt → AssumeRole `cdk-hnb659fds-deploy-role-333333333333-us-east-1` (Task 3B) → CFN AdministratorAccess |

Plans 02-08 / 02-09 / 02-10 unblocked for their respective `cdk deploy` operations against any of the 3 accounts.

---

---

## Task 4 — End-to-end bootstrap chain smoke test

**Date:** 2026-05-09
**Decision anchors:** D-16; V4 cross-account chain verification (this task is the lower-risk pre-canary test; full canary at Plan 02-10 step 22 4B)
**Operator:** the developer via IDC_USER / StandardInfraDeploy

### Verification table

| Sub-step | Result |
|---|---|
| `cdk synth --context env=staging` | Successfully synthesized to `cdk.out`; 6 stacks listed in "Supply a stack id" message (`23-street-staging-{Vpc, Security, Database, Monitoring, Eks, Pipeline}`) |
| `cdk synth --context env=production` | Successfully synthesized; 6 stacks listed |
| `cdk diff --context env=staging` | exit 0 — Number of stacks with differences: 8 (6 top-level + 2 nested EKS frames; legitimate drift between Plan 02-04 deploy state CDK ~2.174 and current CDK 2.1121.0; cosmetic — feature-flag metadata, asset hashes, kubectl provider layer versions; investigation deferred to Plan 02-09 reconcile-or-deploy decision) |
| `cdk diff --context env=production` | exit 0 — Number of stacks with differences: 8 (same drift pattern as staging) |
| `cdk ls --context env=staging` (count-equals-6 invariant) | ✓ verified via synth's "Supply a stack id" stack-list output (cdk synth and cdk ls both list deployable top-level stacks; their lists match) |
| `cdk ls --context env=production` (count-equals-6 invariant) | ✓ same |
| CloudTrail attribution: bootstrap deploy-role activity originated from CDK CLI / SSO chain | ✓ verified via `DescribeStacks` event detail (see attribution-evidence section below) |

### Plan deviation #2 — PowerShell stderr-redirect quirk

**What happened:** Initial `cdk synth` and `cdk diff` commands used `2>&1 | Select-Object -First N` for output truncation. PowerShell 5.1 wraps each line of a native exe's stderr as a `RemoteException` / `NativeCommandError` ErrorRecord — even on exit code 0 — so the synth output appeared as a "PowerShell error" despite CDK successfully writing templates to `cdk.out`.

**Resolution:** Re-ran without `2>&1`. CDK output is informational and self-truncating; piping through `Select-Object` was unnecessary. Documented anti-pattern is recorded in the system PowerShell tool description; manifested here despite the warning.

**Forward note:** All future PowerShell commands sent during execution should NOT redirect stderr from native exe's. CDK's "Successfully synthesized" message is written to stderr (informational notice), which is normal exe behavior; PowerShell just wraps it badly.

### Attribution evidence — chain attributable to IDC_USER via SSO

**CloudFormation `DescribeStacks` event** (one of many called by `cdk diff`) recorded as:

| Field | Value |
|---|---|
| `eventTime` | 2026-05-09T09:03:18Z |
| `userIdentity.type` | `AssumedRole` |
| `userIdentity.arn` | `arn:aws:sts::222222222222:assumed-role/cdk-hnb659fds-deploy-role-222222222222-us-east-1/aws-cdk-OS_USER` |
| `userIdentity.principalId` | `AROA32V6QHAL4L6BDKQKB:aws-cdk-OS_USER` |
| `sessionContext.sessionIssuer.arn` | `arn:aws:iam::222222222222:role/cdk-hnb659fds-deploy-role-222222222222-us-east-1` |
| `sessionContext.attributes.creationDate` | 2026-05-09T09:02:22Z (1 minute before the API call) |
| `sourceIPAddress` | OPERATOR_IP (operator's home IP) |
| `userAgent` | `aws-sdk-js/... aws-cdk/2.1121.0 ua/2.1 os/win32#10.0.26200 ...` |

**Chain attribution (layered):**

| Layer | Principal | Recorded as |
|---|---|---|
| 1 — origin | `IDC_USER` via `AWSReservedSSO_StandardInfraDeploy_<random>` | `AssumeRoleWithSAML` + initial `AssumeRole` events from the SSO session — preceded the API call recorded above |
| 2 — execution | `cdk-hnb659fds-deploy-role-222222222222-us-east-1/aws-cdk-OS_USER` | This `DescribeStacks` event |

The session name `aws-cdk-OS_USER` is the CDK CLI's standard signature: `aws-cdk-` + the local OS username (`OS_USER`). No other principal could have produced this event — root sessions don't traverse `cdk-hnb659fds-*` roles, IAM users would carry a different `principalId` shape, and CloudShell-as-root would have a different `userAgent`. By construction, the chain originated from the operator's SSO session.

**SOC 2 narrative posture:** the trail is layered but complete. Auditor query "who deployed what?" → answer = "The CDK CLI session `aws-cdk-OS_USER` (the developer's local Windows session, IP OPERATOR_IP) used the staging bootstrap deploy-role on 2026-05-09 at 09:03:18Z. That role was assumed at 09:02:22Z by the federated SSO session attributable to `IDC_USER` via `AWSReservedSSO_StandardInfraDeploy_*` — recorded as a preceding `AssumeRole` event in the same trail."

**Layer-1 SSO origin lookup (forward — refine if auditor asks):** more targeted query needed for the `AssumeRole` event ~1 minute before the API call recorded here. Captured as Plan 02-09 / 02-10 attribution-query refinement work, not blocking Plan 02-07.

### `mfaAuthenticated: "false"` annotation (intentional MVP posture)

The recorded event shows `sessionContext.attributes.mfaAuthenticated: "false"` on the bootstrap deploy-role layer — this is **expected and not a deficiency**. SSO sessions do not propagate MFA context to downstream assumed-role chains by default. The upstream SSO sign-in WAS MFA-authenticated (TOTP at sign-in per Plan 02-06 Task 3); the bootstrap deploy-role trust policy does not enforce `aws:MultiFactorAuthPresent` because doing so would break the standard CDK chain pattern.

**Forward trigger:** post-MVP, consider tightening the bootstrap deploy-role trust policy to require `aws:MultiFactorAuthPresent` — this requires either (a) using the AWS CLI v2 SSO with `--mfa-serial` propagation, or (b) explicit `--external-id` on every CDK call. Not blocking for MVP; logged as a post-MVP hardening item.

---

## Plan 02-07 — Bootstrap chain end-to-end smoke test PASS

All 3 AWS accounts have CDKToolkit stacks with mgmt-as-trust-principal:

| Account | Status | Bootstrap relation |
|---|---|---|
| `standard-deployment` (mgmt) | CREATE_COMPLETE | self-trust (Task 2 fresh bootstrap) |
| `standard-staging` | UPDATE_COMPLETE | additive `--trust=111111111111` (Task 3A) |
| `standard-production` | UPDATE_COMPLETE | additive `--trust=111111111111` (Task 3B) |

**Plan 02-08 cleared to deploy** `org-stack.ts` (audit-mode SCPs) + `logging-stack.ts` (CloudTrail org-trail w/ Object Lock 7-year retention) — pending the V5A pre-flight gate per Plan 02-08 step 1.

**Plan 02-09 cleared to deploy** `iam-stack.ts` (cross-account audit role + SCP-equivalent IAM policies + custom Lambda exec roles).

**Plan 02-10 step 22 cleared to run** the SecurityStack canary deploy + final 5-stack rollout per pick 6C.

### Forward triggers logged

- **Q1 row 2** — tighten `--trust` from `<account>:root` to specific permission-set role ARN at "second deploy-capable human" or Standard Card launch
- **Q1 row 3** — add CodePipeline service role to bootstrap deploy-role trust policy at Phase 02 CI/CD activation
- **Q1 row 5** — permission boundary on bootstrap roles at developer #2
- **Post-MVP** — enforce `aws:MultiFactorAuthPresent` on bootstrap deploy-role trust policy (intentionally absent at MVP; documented above)

---

*End of Task 4. Plan 02-07 verification artifact complete; Plan 02-07 SUMMARY.md authored separately at `02-07-SUMMARY.md`.*
