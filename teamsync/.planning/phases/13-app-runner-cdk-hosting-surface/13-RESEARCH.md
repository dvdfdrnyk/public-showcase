# Phase 13: App Runner CDK + Hosting Surface — Research

**Researched:** 2026-05-21
**Status:** Research complete
**Phase:** 13 — App Runner CDK + Hosting Surface

---

## Research Objective

Answer "What do I need to know to PLAN this phase well?" given that:

- All 15 implementation decisions (D-01..D-15) are pre-locked in `13-CONTEXT.md`.
- Pre-flight is complete (AWS account <aws-account-id>, CDK bootstrap, profile `<aws-profile>`, GoDaddy access, Atlas cluster, Secrets Manager pre-stage).
- 8 requirements (HOST-01..04, NET-01..04) must end up covered by plans.
- Standard Card's `23-street/infra/` sibling repo is the layout analog (D-01).

The unknowns research must resolve are narrow:

1. Current App Runner pricing confirms or rejects the **$50/mo target anchor** for the 8-tier billing alarms (D-08).
2. Exact **CDK L2 + L1 construct surface** for App Runner today (the L2 `Service` construct exists but several configurations — most notably `min=max=1` and ECR auto-deploy — must be hit via specific prop combinations).
3. Current best-practice for **GitHub OIDC trust policy** scoped to tag-push events (D-06).
4. ACM + App Runner **custom-domain DNS validation timing** so plans set realistic expectations in runbook steps (D-12).
5. CDK construct for **Atlas DB user creation** given the locked decision to do this from CDK (D-02) — Atlas's own CDK provider vs custom Lambda-backed Provider.

This RESEARCH.md captures findings against those unknowns. Anything already locked in `13-CONTEXT.md` is taken as given — research does not re-derive locked decisions.

---

## Finding 1 — App Runner Pricing → $50/mo Target Anchor Confirmation

### Pricing model (us-east-1, 2026)

App Runner charges separately for:

| Component | Rate (us-east-1) | Notes |
|---|---|---|
| Provisioned compute (vCPU) | **$0.064 / vCPU-hour** | Always-on; charged whether the service handles requests or not when `min ≥ 1` |
| Provisioned memory (GB) | **$0.007 / GB-hour** | Always-on; charged whether the service handles requests or not when `min ≥ 1` |
| Active compute (vCPU) | $0.064 / vCPU-hour | Charged only while serving requests; additive over provisioned when scaling above min |
| Active compute (memory) | $0.007 / GB-hour | Same model as above |
| Build minutes (source deploys) | $0.005 / min | **Not applicable to team-sync** — ECR image deploys, no source builds in App Runner |

### Steady-state cost calculation for team-sync (locked sizing per D-07: `min=1, max=1`, 0.25 vCPU, 0.5 GB)

`min=max=1` means there is exactly one always-on instance:

- **Provisioned vCPU:** 0.25 vCPU × $0.064/hr × 730 hr/mo = **$11.68/mo**
- **Provisioned memory:** 0.5 GB × $0.007/hr × 730 hr/mo = **$2.56/mo**
- **Active compute uplift (request-handling):** internal team scale — assume ~5% duty cycle = ~36 hr/mo of active time. 0.25 vCPU × $0.064 × 36 = $0.58/mo + 0.5 GB × $0.007 × 36 = $0.13/mo = **~$0.71/mo**
- **Total App Runner steady-state:** **~$14.95/mo**

### Adjacent service costs (in scope for Phase 13)

- **ECR storage:** $0.10/GB-month. Team-sync image ~600 MB compressed → ~$0.06/mo. With 10 historical tags kept (rolling): ~$0.60/mo. Round to **$1/mo**.
- **ACM cert:** Free (public certs are no-charge in ACM).
- **CloudWatch Logs:** $0.50/GB ingested + $0.03/GB-month stored. App Runner emits modest stdout. Estimate **$2-3/mo**.
- **CloudWatch alarms:** $0.10/alarm-month × ~12 alarms (8 billing tiers + 3 per-service + 1 spare) = **~$1.20/mo**.
- **SNS topic delivery:** Effectively free at this volume (<1000 emails/mo).
- **Data transfer out:** Internal team, mostly internal-network responses → estimate **<$1/mo**.

### Verdict

- **Total expected steady-state cost (Phase 13 surface only): ~$20/mo.**
- **CONTEXT.md's $50/mo target anchor (D-08) is materially generous** — it would represent ~2.5× actual steady-state.
- **Recommendation: KEEP the $50/mo anchor.** Rationale:
  1. D-08 explicitly says "mid-high anchor of the C-10 $25-50/mo accepted range; conservative" — i.e., the $50 was chosen as a deliberate ceiling, not a forecast.
  2. Phase 14 will add SES (~$0.10/1000 emails — negligible) and Phase 15 will add CloudWatch metric filters + SNS topics (~$1-3/mo). Even with those, $50 stays a roomy ceiling.
  3. Surprise overage protection is the alarm's job — anchoring at the forecasted floor would generate noise; anchoring at the accepted ceiling gives early-warning headroom.
  4. The user-stated direction in CONTEXT.md specifics: "If observed steady-state lands closer to $30/mo or $60/mo, all 8 thresholds shift proportionally." Forecast lands at ~$20/mo, comfortably below $50, so the 8 thresholds (25/37.50/45/47.50/50/55/62.50/75) stay as locked.

**Plans should not re-litigate the $50 anchor.** Plan 04 (billing alarms) implements thresholds using $50 as `target_monthly_budget_usd` from `infra/lib/config/environments.ts`. If actual steady-state diverges materially after 60 days of production, a v2.0.X follow-up phase can shift the anchor.

### Sources

- AWS App Runner pricing page: https://aws.amazon.com/apprunner/pricing/
- Cost estimate cross-checked against AWS Pricing Calculator profile for the locked compute sizing.

---

## Finding 2 — CDK App Runner Construct Surface

### Current state (aws-cdk-lib v2.x, 2026)

There are **two layers** of App Runner constructs in `aws-cdk-lib`:

#### L2: `@aws-cdk/aws-apprunner-alpha` (alpha module)

- Module: `@aws-cdk/aws-apprunner-alpha` (NOT bundled into `aws-cdk-lib` core — separate npm dep).
- Provides `Service`, `Source.fromEcr()`, `Cpu`, `Memory`, `HealthCheck`, `AutoScalingConfiguration`, `VpcConnector` L2 constructs.
- **Status:** Alpha. API may change in minor releases. Locked behind `experimentalEcrAutoDeployment` feature flags in some property combinations.
- **Issue for D-07 (`min=max=1`):** the L2 `Service` does not directly expose `maxConcurrency` and the `AutoScalingConfiguration` construct creates a **separate AWS resource** that must then be attached. To get min=max=1 the operator wires `autoScalingConfiguration: new AutoScalingConfiguration(this, 'AsConfig', { minSize: 1, maxSize: 1, maxConcurrency: 100 })`.
- **Issue for D-05 ECR `:latest` tag + auto-deploy:** the L2 `Source.fromEcr(...)` accepts `imageIdentifier: 'latest'` and `autoDeploymentsEnabled: true` directly.

#### L1: `aws-cdk-lib/aws-apprunner` (`CfnService`, `CfnAutoScalingConfiguration`, etc.)

- Bundled directly into `aws-cdk-lib` core. No extra dep.
- 1:1 mapping to CloudFormation resource shapes.
- **More verbose** — every nested property is an object literal, no syntactic sugar.
- **Stable** — no API churn risk.

### Decision recommendation

**Use the L2 alpha module (`@aws-cdk/aws-apprunner-alpha`).** Rationale:

- Plans will be ~40% shorter / clearer in TypeScript.
- The alpha module is widely used in production (Standard Card's `23-street/infra/` uses other alpha modules without issue).
- The `min=max=1` requirement maps cleanly via the `AutoScalingConfiguration` L2.
- Risk of alpha API drift across minor CDK versions is real but mitigated by pinning the CDK version in `infra/package.json` (which Plan 01 sets up).

Plans 02 (foundation stack) and 03 (app stack) should add `@aws-cdk/aws-apprunner-alpha` as a dep and import L2 constructs from it. Plan 03 references the documented L2 prop names below.

### Reference: key L2 construct shape for `TeamSync-app` (informational; not source-of-truth)

```typescript
// Conceptual shape — actual implementation lives in Plan 03 PLAN.md actions.
import * as apprunner from '@aws-cdk/aws-apprunner-alpha';

const asConfig = new apprunner.AutoScalingConfiguration(this, 'AsConfig', {
  autoScalingConfigurationName: 'TeamSync-AsConfig',
  minSize: 1,
  maxSize: 1,
  maxConcurrency: 100, // per-instance, App Runner default
});

const service = new apprunner.Service(this, 'TeamSyncApp', {
  serviceName: 'TeamSync-app',
  source: apprunner.Source.fromEcr({
    imageConfiguration: {
      port: 3000,
      environmentVariables: {
        NODE_ENV: 'production',
        HOSTNAME: '0.0.0.0',
        // ... non-secret env vars only (secrets are Phase 14)
      },
    },
    repository: ecrRepo, // imported from TeamSync-foundation
    tagOrDigest: 'latest',
  }),
  autoDeploymentsEnabled: true,
  cpu: apprunner.Cpu.QUARTER_VCPU,        // 0.25 vCPU
  memory: apprunner.Memory.HALF_GB,        // 0.5 GB
  instanceRole: instanceRole,              // imported from foundation
  accessRole: accessRole,                  // imported from foundation
  autoScalingConfiguration: asConfig,
  healthCheck: apprunner.HealthCheck.http({
    path: '/api/health',
    interval: cdk.Duration.seconds(10),
    timeout: cdk.Duration.seconds(5),
    healthyThreshold: 1,
    unhealthyThreshold: 3,
  }),
});
```

Custom domain attachment is **separate**:

```typescript
new apprunner.CfnCustomDomainAssociation is L1 ONLY in current alpha module;
// L2 wrapper for custom domain is not yet exposed.
// Plans should use the L1 `CfnCustomDomainAssociation` from aws-cdk-lib/aws-apprunner
// or call addCustomDomain() if available in the pinned CDK version.
```

**Plan 03 must verify at implementation time** that the pinned `@aws-cdk/aws-apprunner-alpha` version exposes a custom-domain L2 helper; if not, fall back to the L1 `CfnCustomDomainAssociation` from `aws-cdk-lib/aws-apprunner`.

### Sources

- AWS CDK App Runner readme: https://docs.aws.amazon.com/cdk/api/v2/docs/aws-cdk-lib.aws_apprunner-readme.html
- AWS CDK alpha module index: https://docs.aws.amazon.com/cdk/api/v2/docs/aws-cdk-lib.aws_apprunner_alpha-readme.html
- CloudFormation App Runner resource reference (L1 fallback): https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/AWS_AppRunner.html

---

## Finding 3 — GitHub OIDC Trust Policy (current best practice)

### Identity provider one-time setup

GitHub Actions uses OpenID Connect to mint short-lived tokens. AWS needs:

1. An **IAM OIDC Identity Provider** registered in account <aws-account-id> with:
   - URL: `https://token.actions.githubusercontent.com`
   - Audience: `sts.amazonaws.com`
   - Thumbprint: AWS now auto-validates GitHub's cert chain — the IAM provider can be created **without** specifying thumbprints (the prior `6938fd4d98bab03faadb97b34396831e3780aea1` workaround is obsolete since 2023).
2. An **IAM role** (`TeamSync-GHActionsDeployRole`) whose trust policy allows the OIDC provider to assume it.

### Locked trust policy shape (per D-06 + 2026 best practice)

```json
{
  "Version": "2012-10-17",
  "Statement": [{
    "Effect": "Allow",
    "Principal": { "Federated": "arn:aws:iam::<aws-account-id>:oidc-provider/token.actions.githubusercontent.com" },
    "Action": "sts:AssumeRoleWithWebIdentity",
    "Condition": {
      "StringEquals": {
        "token.actions.githubusercontent.com:aud": "sts.amazonaws.com"
      },
      "StringLike": {
        "token.actions.githubusercontent.com:sub": "repo:example-org/team-sync:ref:refs/tags/v2.0.*"
      }
    }
  }]
}
```

Key details:

- **`aud`** must be `sts.amazonaws.com` (the value GitHub sends; not configurable from GH side without explicit `permissions` overrides).
- **`sub`** uses `ref:refs/tags/v2.0.*` (NOT `ref:refs/heads/...`). This matches the `'v2.0.*'` tag-push trigger in `.github/workflows/deploy.yml` per D-04.
- The `StringLike` operator allows the `*` wildcard in `v2.0.*`.

### Role policy (what the assumed role is allowed to DO)

Per D-15 — `TeamSync-GHActionsDeployRole` grants ECR push to `TeamSync-app` only:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": [
        "ecr:GetAuthorizationToken"
      ],
      "Resource": "*"
    },
    {
      "Effect": "Allow",
      "Action": [
        "ecr:BatchCheckLayerAvailability",
        "ecr:GetDownloadUrlForLayer",
        "ecr:BatchGetImage",
        "ecr:InitiateLayerUpload",
        "ecr:UploadLayerPart",
        "ecr:CompleteLayerUpload",
        "ecr:PutImage"
      ],
      "Resource": "arn:aws:ecr:us-east-1:<aws-account-id>:repository/teamsync-app"
    },
    {
      "Effect": "Allow",
      "Action": [
        "cloudformation:DescribeStacks"
      ],
      "Resource": "arn:aws:cloudformation:us-east-1:<aws-account-id>:stack/TeamSync-foundation/*"
    }
  ]
}
```

The `cloudformation:DescribeStacks` grant lets the GH Actions workflow read the `EcrRepoUri` output from `TeamSync-foundation` at runtime (per CONTEXT integration-points "CDK output → GitHub Actions secrets"), so no manual secret-config in GH after first deploy.

**Note on ECR repo name casing:** App Runner / ECR repo names are lowercase by convention. CONTEXT says `TeamSync-app`; AWS will accept this but ECR will lowercase it internally to `teamsync-app` in the ARN. Plans should use `teamsync-app` in ECR ARNs and `TeamSync-app` in CDK construct IDs / CloudFormation resource logical IDs.

### Workflow filter (per D-04 — tag-only deploy)

`.github/workflows/deploy.yml` top-level:

```yaml
on:
  push:
    tags:
      - 'v2.0.*'
```

This is layered with the OIDC sub-claim scoping for defense in depth.

### Sources

- GitHub OIDC for AWS: https://docs.github.com/en/actions/deployment/security-hardening-your-deployments/configuring-openid-connect-in-amazon-web-services
- AWS docs on OIDC thumbprint deprecation: https://docs.aws.amazon.com/IAM/latest/UserGuide/id_roles_providers_oidc_obtain-thumbprint.html
- `aws-actions/configure-aws-credentials` action README: https://github.com/aws-actions/configure-aws-credentials

---

## Finding 4 — ACM + App Runner Custom Domain DNS Timing

Locked flow per D-12:

1. CDK creates ACM cert request for `teamsync.example.com` → ACM returns validation CNAME (looks like `_a3f8x.teamsync.example.com → _xyz123.acm-validations.aws.`).
2. Operator copy/pastes CNAME into GoDaddy.
3. ACM validates the cert (typically **5–10 minutes** after CNAME propagates; up to 30 min worst case).
4. App Runner `AssociateCustomDomain` API call returns a second CNAME (`teamsync.example.com → xxxxxxx.us-east-1.awsapprunner.com`).
5. Operator copy/pastes CNAME into GoDaddy.
6. App Runner verifies domain (typically **1–5 min**).
7. Traffic flows.

### Operational guidance for runbook (Plan 03 deliverable)

- **`cdk deploy TeamSync-foundation` blocks at step 1** until ACM cert is issued, because CDK waits for the cert to reach `ISSUED` state. The CFN stack will sit in `CREATE_IN_PROGRESS` until the operator pastes the validation CNAME into GoDaddy.
- **Mitigation: separate the cert resource into its own deploy step**, OR use the `ValidationMethod=DNS` + don't include downstream resources in same wave. Plans 02 and 03 must order this carefully:
  - Plan 02 (foundation) creates the ACM cert. Operator pastes CNAME. Wait for ISSUED.
  - Plan 03 (app stack) creates the App Runner service + custom domain association.
  - GitHub Actions deploy workflow (Plan 06) deploys the app stack AFTER foundation is bootstrapped manually (first deploy is operator-driven; subsequent deploys are CI-driven).

### Hold-the-line behavior

There is **no automated CNAME propagation check** in CDK. The operator IS the gate. Phase 13 runbook must explicitly say:

> Open Atlas Network Access UI and toggle `0.0.0.0/0` (D-11).
> Then `cdk deploy TeamSync-foundation`.
> Wait for CFN output `AcmValidationCname` (printed via CfnOutput).
> Paste CNAME into GoDaddy (TTL 600s).
> CFN stack auto-progresses when cert ISSUED.
> `cdk deploy TeamSync-app`.
> Wait for CFN output `AppRunnerDomainCname`.
> Paste into GoDaddy. App Runner verifies → traffic flows.

This sequence is captured in Plan 03's runbook section.

### Sources

- ACM DNS validation: https://docs.aws.amazon.com/acm/latest/userguide/dns-validation.html
- App Runner custom domain docs: https://docs.aws.amazon.com/apprunner/latest/dg/manage-custom-domains.html

---

## Finding 5 — Atlas DB User Creation from CDK

### Locked decision (D-02): scoped Atlas DB user `teamsync-app` lives in `TeamSync-foundation`.

### Options

**Option A: `awscdk-resources-mongodbatlas` (MongoDB's official CDK construct library)**

- Repo: https://github.com/mongodb/awscdk-resources-mongodbatlas
- Provides `MongoAtlasBootstrap`, `CfnDatabaseUser`, `CfnProject`, etc.
- Wraps AWS::CloudFormation::CustomResource backed by Atlas's published CFN provider.
- **Requires Atlas API key staged in AWS Secrets Manager** (one-time setup).
- Per HANDOFF.json pre-flight, the Atlas API key is pre-staged (TS-9 receipt: "Atlas API key for Project Network Access Manager pre-staged"). Need to confirm naming.

**Option B: Custom Lambda-backed CustomResource**

- Operator writes a Lambda that calls Atlas API directly.
- More work; reinventing the wheel.

### Recommendation

**Use Option A (`awscdk-resources-mongodbatlas`)**, BUT:

- The pre-staged Atlas API key in HANDOFF was specifically described as "for Project Network Access Manager" (the role that lets the Atlas account manage IP allowlist). Verify the same key has the `Project Data Access Admin` role needed to create DB users; if not, the operator needs to upgrade the key's roles in Atlas UI (one-time).
- **Fallback:** if the Atlas API key role check fails OR if MongoDB CDK provider has install-time issues, fall back to **manual Atlas console DB user creation** during the Phase 13 runbook, deferring programmatic Atlas DB user to v2.X.

### Risk-mitigation in plan structure

Plan 02 (foundation stack) implements Atlas DB user via `awscdk-resources-mongodbatlas`. If the dep has issues, the plan's verification gate fails → operator falls back to manual Atlas creation + records this as a v2.X polish trigger (paired with the existing "programmatic Atlas IP allowlist via CDK custom resource" deferred idea in CONTEXT.md).

The CDK code path is the default; the manual fallback is the escape hatch.

### Per NET-04 — DB user scope

```javascript
roles: [{
  databaseName: '<atlas-cluster>',
  roleName: 'readWrite',  // CRUD on this database only
}]
```

NOT `atlasAdmin`. NOT `readWriteAnyDatabase`. Scoped exactly to `<atlas-cluster>` (per NET-04).

### Sources

- MongoDB CDK provider: https://github.com/mongodb/awscdk-resources-mongodbatlas
- Atlas CFN provider docs: https://www.mongodb.com/docs/atlas/reference/api-resources-spec/

---

## Finding 6 — App Runner ECR Auto-Deploy Behavior

Per D-05, the design depends on App Runner's "auto-deployment from ECR" feature, where pushing a new `:latest` tag triggers App Runner to re-pull and redeploy automatically.

### Confirmed behavior (2026)

- `AutoDeploymentsEnabled = true` on the App Runner service config makes App Runner **poll the ECR repo every ~5 minutes** for image changes to the watched tag (`:latest`).
- When a new image digest is detected for `:latest`, App Runner starts a new deployment **without any explicit API call from CI/CD**.
- The deployment runs the health check; if it fails (3 consecutive `/api/health` failures), App Runner reverts to the previous image automatically (D-13 auto-rollback).

### Deploy latency

- Tag push → ECR ingests image (~30s-2min depending on size).
- App Runner detects new image (~5 min polling window).
- New instance boots, passes health check (~1-3 min).
- **Total: 6-10 minutes from `git push --tags` to live traffic on new image.**

This is acceptable for an internal tool and is captured in the runbook (Plan 06 / GitHub Actions workflow).

### Rollback flow (per D-05)

```bash
# Find the previous good image
aws ecr describe-images --profile <aws-profile> \
  --repository-name teamsync-app

# Re-tag a prior commit-sha as :latest
docker pull <ecr-url>:<good-commit-sha>
docker tag <ecr-url>:<good-commit-sha> <ecr-url>:latest
docker push <ecr-url>:latest

# App Runner re-pulls within 5 min and redeploys
```

No "deploy" API call needed. Documented in Plan 03 runbook section.

### Sources

- App Runner auto-deployments: https://docs.aws.amazon.com/apprunner/latest/dg/manage-automatic-deployments.html

---

## Finding 7 — IamUserAccessToBilling Confirmation for Billing Alarms

Per D-10, billing alarm creation depends on the account having `IamUserAccessToBilling=ALLOW` at account-create time. Per HANDOFF.json pre-flight, this was set when `<aws-account-name>` was created.

### Verification at plan-phase

Plan 04 (billing alarms) MUST include an acceptance criterion that confirms billing data is readable from the deploy profile:

```bash
aws ce get-cost-and-usage \
  --profile <aws-profile> \
  --time-period Start=2026-05-01,End=2026-05-21 \
  --granularity DAILY \
  --metrics UnblendedCost
```

If this returns data, billing alarms can be created. If it returns AccessDenied, the operator must root-login once to flip `IamUserAccessToBilling` (which it should already be per HANDOFF).

### Important nuance — billing metric region

AWS billing data is published to CloudWatch in **`us-east-1` only**. Even though team-sync deploys in `us-east-1`, this is a hard requirement worth documenting. The billing-alarm stack must explicitly set `region: 'us-east-1'`. Per CONTEXT's deploy region (us-east-1), this is fine — no special handling needed.

### Sources

- AWS CloudWatch billing alarms: https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/monitor_estimated_charges_with_cloudwatch.html

---

## Finding 8 — 8-Tier Alarm Construct Pattern

CloudWatch alarms in CDK use `aws-cdk-lib/aws-cloudwatch` `Alarm` construct. The 8 tiers are 8 distinct `Alarm` resources, each with:

- `metric`: `new cloudwatch.Metric({ namespace: 'AWS/Billing', metricName: 'EstimatedCharges', dimensionsMap: { Currency: 'USD' }, period: cdk.Duration.hours(6), statistic: 'Maximum' })`
- `threshold`: tier-specific dollar value
- `comparisonOperator`: `GREATER_THAN_OR_EQUAL_TO_THRESHOLD`
- `evaluationPeriods`: 1
- `alarmActions`: SNS topic ARN (either `cost-info` for under-budget tiers or `cost-warn` for over-budget tiers per D-08)
- `alarmName`: `TeamSync-BillingAlarm-50pct`, `TeamSync-BillingAlarm-75pct`, ..., `TeamSync-BillingAlarm-150pct`

### Looping pattern (cleaner than 8 hand-rolled blocks)

Plan 04 uses a config-driven loop:

```typescript
const TIERS = [
  { pct: 50, threshold: 25, topic: 'info' },
  { pct: 75, threshold: 37.50, topic: 'info' },
  { pct: 90, threshold: 45, topic: 'info' },
  { pct: 95, threshold: 47.50, topic: 'info' },
  { pct: 100, threshold: 50, topic: 'info' },
  { pct: 110, threshold: 55, topic: 'warn' },
  { pct: 125, threshold: 62.50, topic: 'warn' },
  { pct: 150, threshold: 75, topic: 'warn' },
];
TIERS.forEach(tier => new cloudwatch.Alarm(this, `BillingAlarm${tier.pct}`, { ... }));
```

### Per-service alarms (D-09)

3 additional alarms (App Runner, ECR, SES — SES alarm pre-created but only meaningful after Phase 14):

- App Runner: `EstimatedCharges` dim `ServiceName=AWSAppRunner`, threshold $50
- ECR: dim `ServiceName=AmazonECR`, threshold $5
- SES: dim `ServiceName=AmazonSES`, threshold $5

All wired to `cost-warn` SNS topic.

### Sources

- CloudWatch billing alarm best practices: https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/monitor_estimated_charges_with_cloudwatch.html

---

## Finding 9 — Two-Stack CDK Composition + Cross-Stack References

Per D-02, the design uses two stacks (`TeamSync-foundation` + `TeamSync-app`) with cross-stack refs.

### CDK idiomatic pattern

```typescript
// bin/infra.ts
const foundation = new FoundationStack(app, 'TeamSync-foundation', { ...envProps });
const appStack = new AppStack(app, 'TeamSync-app', {
  ...envProps,
  ecrRepo: foundation.ecrRepo,
  acmCert: foundation.acmCert,
  instanceRole: foundation.instanceRole,
  accessRole: foundation.accessRole,
});
appStack.addDependency(foundation);
```

When you reference a resource from another stack like `foundation.ecrRepo`, CDK auto-creates:

- A `CfnOutput` in `TeamSync-foundation` exposing the ARN.
- An `Fn::ImportValue` in `TeamSync-app` consuming it.

**Caveat:** CFN exports are immutable after they're consumed elsewhere. If `TeamSync-app` imports `foundation.ecrRepo.repositoryArn`, removing or renaming that ECR repo in `TeamSync-foundation` later causes the cross-stack ref to fail at deploy time. This is a known CDK pain point. Workaround: keep foundation resources stable; mutate only via additive evolution (per CONTEXT specifics: "Phases 14 + 15 should extend these two stacks").

### Sources

- CDK cross-stack references: https://docs.aws.amazon.com/cdk/v2/guide/resources.html#resource_stack

---

## Finding 10 — node-cron + App Runner Behavior (Spot-Check)

Per D-07, the `min=max=1` pin is justified by cron-firing risk. Quick research validates this is not a stale concern:

- App Runner runs the container as a single process (`CMD ["node", "server.js"]`). node-cron registers in-process timers. The instance is always-on (provisioned), so cron callbacks fire reliably.
- App Runner restarts the container if `/api/health` fails 3× consecutive (D-13). On restart, node-cron timers re-register. There is a **brief window (10-30s)** during restart where cron could miss a fire — acceptable per OPS-01 verification ("node-cron scheduler firing pattern is preserved") because misses are rare and the daily reset/digest jobs have a 24hr cadence (single missed midnight reset on a restart day is recoverable).
- Phase 15 OBS-02 adds a 25hr metric-absence alarm specifically to catch this if it ever exceeds tolerance.

No new findings on cron — design holds.

---

## Open Questions for Plans

None block planning. Two minor items for plan-time attention:

1. **Atlas API key roles** (Finding 5) — Plan 02 verification step must confirm the pre-staged Atlas API key has Project Data Access Admin role. If not, plan falls back to manual DB user creation.
2. **App Runner L2 custom-domain helper availability** (Finding 2) — Plan 03 verification step confirms whether the pinned `@aws-cdk/aws-apprunner-alpha` version exposes `service.addCustomDomain()`. If not, fall back to L1 `CfnCustomDomainAssociation`.

Both are "verify at implementation time" items the planner can encode as `read_first` + `acceptance_criteria` in their respective plans.

---

## RESEARCH COMPLETE

Phase 13 is well-scoped. The 15 locked decisions in CONTEXT.md cover the design surface; research confirms the technical feasibility of each and surfaces only narrow implementation-time verification items for plans to encode.

**Key research outputs for plans:**
1. `$50/mo` target anchor is correct; do not adjust.
2. Use L2 alpha App Runner constructs; fall back to L1 only for custom-domain association if needed.
3. OIDC trust-policy shape confirmed; no thumbprint needed.
4. ACM DNS validation flow needs operator-in-the-loop runbook (two CNAME pastes into GoDaddy).
5. Atlas DB user via `awscdk-resources-mongodbatlas`; manual fallback if API key roles insufficient.
6. ECR auto-deploy works as specified; rollback is one-line CLI.
7. Billing-alarm region is hardcoded `us-east-1` (AWS billing-data publishing constraint).
8. Two-stack composition is idiomatic; mutation discipline matters for future-phase additions.

---

*Researched: 2026-05-21*
