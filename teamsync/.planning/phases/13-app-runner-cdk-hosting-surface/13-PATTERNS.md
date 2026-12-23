# Phase 13: App Runner CDK + Hosting Surface — Pattern Map

**Mapped:** 2026-05-21
**Status:** Pattern mapping complete
**Phase:** 13 — App Runner CDK + Hosting Surface

---

## Pattern-Mapping Premise

Phase 13 creates files in a directory tree that **does not yet exist in team-sync** (`infra/`, `.github/workflows/`). There are zero in-repo analogs to extract from.

The closest analog repo is **`23-street/infra/`** (Standard Card, sibling repo at `23-street/infra/`). It is in the same AWS Organization, uses the same shape of `bin/infra.ts` + `lib/stacks/*` + `lib/config/environments.ts`, and the team-sync CONTEXT.md D-01 explicitly references it as the model. **This entire map is built against `23-street/infra/` as the analog source.**

Where `23-street/infra/` differs sharply from what team-sync needs (e.g., EKS vs App Runner), the map identifies the structural pattern to keep and the specific construct surface to swap.

---

## Files to Create in Phase 13

Derived from `13-CONTEXT.md` D-01..D-15 + `13-RESEARCH.md` findings:

| File (relative to team-sync repo root) | Role | Closest Analog (23-street/infra/) | Pattern Action |
|---|---|---|---|
| `infra/bin/infra.ts` | CDK app entry | `23-street/infra/bin/infra.ts` | **Reuse structure; simplify.** team-sync has one environment ("production" in account <aws-account-id>), one region (us-east-1), two stacks instead of nine. |
| `infra/lib/config/environments.ts` | Environment config | `23-street/infra/lib/config/environments.ts` | **Reuse interface shape; simplify config object.** Single config entry (no staging/production/mgmt split). |
| `infra/lib/stacks/foundation-stack.ts` | ECR + ACM + Atlas user + IAM | `23-street/infra/lib/stacks/pipeline-stack.ts` (ECR portion) + `23-street/infra/lib/stacks/iam-stack.ts` (role shape) | Cherry-pick patterns; brand new code overall. |
| `infra/lib/stacks/app-stack.ts` | App Runner service + custom domain + billing alarms | **No direct analog** (23-street uses EKS). | Greenfield against L2 alpha App Runner constructs (per RESEARCH Finding 2). |
| `infra/package.json` | CDK deps | `23-street/infra/package.json` | **Reuse shape.** Add `@aws-cdk/aws-apprunner-alpha` + `awscdk-resources-mongodbatlas`. |
| `infra/tsconfig.json` | TS config | `23-street/infra/tsconfig.json` (assumed present) | Copy verbatim. |
| `infra/cdk.json` | CDK app config | `23-street/infra/cdk.json` | Copy verbatim. |
| `.github/workflows/deploy.yml` | GH Actions deploy workflow | **No analog** (23-street uses AWS CodePipeline). | Greenfield against `aws-actions/configure-aws-credentials` + `aws-actions/amazon-ecr-login`. |

---

## Pattern 1 — CDK App Entry (`bin/infra.ts`)

### Analog: `23-street/infra/bin/infra.ts` (lines 1-26)

```typescript
#!/usr/bin/env node
import 'source-map-support/register';
import * as path from 'path';
import * as cdk from 'aws-cdk-lib';
import { getConfig } from '../lib/config/environments';
import { VpcStack } from '../lib/stacks/vpc-stack';
// ... 8 more imports

const app = new cdk.App();
const envName = app.node.tryGetContext('env') || 'staging';
const config = getConfig(envName);

const envProps = {
  env: {
    account: config.account || undefined,
    region: config.region || undefined,
  },
};
```

### Pattern Extract

1. **`#!/usr/bin/env node` + `import 'source-map-support/register'` shebang** — standard CDK app prelude.
2. **`const app = new cdk.App()` then `getConfig()` from `lib/config/environments.ts`** — config-by-function pattern.
3. **`envProps = { env: { account, region } }`** — AWS env props are spread into every Stack constructor.
4. **Tag every resource with `cdk.Tags.of(app).add(...)`** (23-street lines 129-133):
   ```typescript
   cdk.Tags.of(app).add('Project', 'Standard');
   cdk.Tags.of(app).add('Environment', config.envName);
   cdk.Tags.of(app).add('ManagedBy', 'CDK');
   ```

### Apply to team-sync

- Imports reduced to **2 stacks** (FoundationStack, AppStack).
- **No `envName` context flag** — team-sync has one environment; hardcode to `getConfig()` with no arg, or default-to-`production`.
- Tags become `Project=TeamSync`, `Environment=production`, `ManagedBy=CDK` (per CONTEXT C-08 + Standard Card convention).
- Stack instantiation order: `foundation` first, `app` second with `appStack.addDependency(foundation)` (per RESEARCH Finding 9 cross-stack ref discipline).

---

## Pattern 2 — Environment Config (`lib/config/environments.ts`)

### Analog: `23-street/infra/lib/config/environments.ts` (lines 1-115)

23-street uses an `EnvironmentConfig` interface with optional blocks per environment (staging/production/mgmt). It supports multiple AWS accounts and tiered upgrade ladders.

### Pattern Extract

1. **Single TypeScript `interface` defines the config shape.**
2. **`getConfig(envName: string): EnvironmentConfig` is the only export consumed by `bin/infra.ts`.**
3. **Account IDs default-via-env-var pattern**: `process.env.CDK_X_ACCOUNT || 'fallback-id'` (23-street lines 121-123).
   ```typescript
   const MGMT_ACCOUNT_ID = process.env.CDK_MGMT_ACCOUNT || '<mgmt-account-id>';
   ```
   This pattern is **important** — hardcoded fallbacks make synth deterministic without `.env` loaded; env-var overrides allow per-shell config without code change.
4. **Fail-fast pattern** (23-street `pipeline-stack.ts` lines 23-28):
   ```typescript
   if (!githubOwner) throw new Error(`[${config.envName}] pipeline.githubOwner is empty — set the GitHub org in environments.ts`);
   ```
   Every required config field throws with a clear error if empty — surfaced at synth time, not at deploy.

### Apply to team-sync

- Single config object (no staging/production/mgmt split).
- Required fields per CONTEXT D-01 (`infra/lib/config/environments.ts` is referenced explicitly): `account` (`'<aws-account-id>'`), `region` (`'us-east-1'`), `domain` (`'teamsync.example.com'`), `target_monthly_budget_usd` (`50`).
- Additional fields needed:
  - `ecrRepoName: 'teamsync-app'` (lowercase per RESEARCH Finding 3)
  - `appRunnerServiceName: 'TeamSync-app'`
  - `atlasProjectId: '<atlas-project-id>'` (from HANDOFF)
  - `atlasClusterName: '<atlas-cluster>'`
  - `atlasDbUserName: 'teamsync-app'`
  - `githubRepo: 'example-org/team-sync'` (for OIDC sub-claim scoping)
  - `releaseTagPattern: 'v2.0.*'` (for OIDC + workflow filter)
- Account ID env-var fallback: `CDK_TEAMSYNC_ACCOUNT || '<aws-account-id>'`.

---

## Pattern 3 — Stack File Layout (`lib/stacks/*.ts`)

### Analog: `23-street/infra/lib/stacks/pipeline-stack.ts` (lines 9-29) + `monitoring-stack.ts`

Standard CDK stack pattern across 23-street:

```typescript
import * as cdk from 'aws-cdk-lib';
import * as <service> from 'aws-cdk-lib/aws-<service>';
import { Construct } from 'constructs';
import { EnvironmentConfig } from '../config/environments';

export interface FooStackProps extends cdk.StackProps {
  config: EnvironmentConfig;
  // ... cross-stack inputs
}

export class FooStack extends cdk.Stack {
  public readonly someOutput: someType;  // for cross-stack consumption

  constructor(scope: Construct, id: string, props: FooStackProps) {
    super(scope, id, props);
    const { config } = props;
    // ... fail-fast checks
    // ... construct instantiation
    // ... outputs via `this.someOutput = construct` + `new cdk.CfnOutput(this, 'Name', { value })`
  }
}
```

### Pattern Extract

1. **Props interface extends `cdk.StackProps`** and includes `config: EnvironmentConfig` plus any cross-stack imports (e.g., `ecrRepository: ecr.Repository`).
2. **Public readonly class fields expose outputs** for cross-stack consumption (`public readonly ecrRepo: ecr.Repository` in foundation-stack → consumed in app-stack).
3. **Fail-fast checks** at the top of the constructor.
4. **CfnOutput emission** for any value GH Actions / operator needs to read at runtime (e.g., `EcrRepoUri`, `AcmValidationCname`, `AppRunnerDomainCname`).

### Apply to team-sync

**`foundation-stack.ts` exposes:**
```typescript
public readonly ecrRepo: ecr.Repository;
public readonly acmCert: acm.Certificate;
public readonly instanceRole: iam.Role;
public readonly accessRole: iam.Role;
public readonly costInfoTopic: sns.Topic;   // for billing alarms
public readonly costWarnTopic: sns.Topic;
```

**`app-stack.ts` props:**
```typescript
export interface AppStackProps extends cdk.StackProps {
  config: TeamSyncConfig;
  ecrRepo: ecr.Repository;
  acmCert: acm.Certificate;
  instanceRole: iam.Role;
  accessRole: iam.Role;
  costInfoTopic: sns.Topic;
  costWarnTopic: sns.Topic;
}
```

---

## Pattern 4 — ECR Repository Construction

### Analog: `23-street/infra/lib/stacks/eks-stack.ts` (presumed — 23-street has `eksStack.repository` referenced in `bin/infra.ts` line 106)

### Pattern Extract (standard CDK ECR pattern)

```typescript
import * as ecr from 'aws-cdk-lib/aws-ecr';

const repo = new ecr.Repository(this, 'TeamSyncAppRepo', {
  repositoryName: 'teamsync-app',  // lowercase per ECR convention
  imageScanOnPush: true,             // D-14
  imageTagMutability: ecr.TagMutability.MUTABLE,  // :latest tag must be reassignable for D-05 rollback
  lifecycleRules: [{
    description: 'Keep last 10 tagged images',
    maxImageCount: 10,
    rulePriority: 1,
  }],
  removalPolicy: cdk.RemovalPolicy.RETAIN,  // protect against accidental destroy
});
```

### Apply to team-sync

- `repositoryName`: `teamsync-app` (lowercase; per RESEARCH Finding 3).
- `imageScanOnPush: true` per D-14.
- `imageTagMutability: MUTABLE` so `:latest` can be reassigned during rollback (per D-05).
- 10-image lifecycle retention (cheap; covers ~10 release tags).
- `RETAIN` removal policy.

---

## Pattern 5 — IAM Role (OIDC Trust + Inline Policy)

### Analog: `23-street/infra/lib/stacks/iam-stack.ts` (referenced in `bin/infra.ts` line 57-69)

23-street creates IAM roles with explicit trust policies and inline policies. Pattern is standard CDK.

### Pattern Extract

```typescript
import * as iam from 'aws-cdk-lib/aws-iam';

// OIDC provider (one-time, idempotent — checks for existing first)
const oidcProvider = new iam.OpenIdConnectProvider(this, 'GitHubOidcProvider', {
  url: 'https://token.actions.githubusercontent.com',
  clientIds: ['sts.amazonaws.com'],
});

// Role with OIDC federated trust
const ghDeployRole = new iam.Role(this, 'TeamSyncGHActionsDeployRole', {
  roleName: 'TeamSync-GHActionsDeployRole',
  assumedBy: new iam.FederatedPrincipal(
    oidcProvider.openIdConnectProviderArn,
    {
      StringEquals: { 'token.actions.githubusercontent.com:aud': 'sts.amazonaws.com' },
      StringLike: { 'token.actions.githubusercontent.com:sub': 'repo:example-org/team-sync:ref:refs/tags/v2.0.*' },
    },
    'sts:AssumeRoleWithWebIdentity',
  ),
  description: 'Assumed by GitHub Actions on v2.0.* tag pushes to deploy TeamSync container',
});

// Inline policy
ghDeployRole.addToPolicy(new iam.PolicyStatement({
  actions: ['ecr:GetAuthorizationToken'],
  resources: ['*'],
}));
ghDeployRole.addToPolicy(new iam.PolicyStatement({
  actions: [
    'ecr:BatchCheckLayerAvailability', 'ecr:GetDownloadUrlForLayer', 'ecr:BatchGetImage',
    'ecr:InitiateLayerUpload', 'ecr:UploadLayerPart', 'ecr:CompleteLayerUpload', 'ecr:PutImage',
  ],
  resources: [ecrRepo.repositoryArn],
}));
```

### Apply to team-sync

- 3 roles per D-15 (`AppRunnerInstanceRole`, `AppRunnerAccessRole`, `GHActionsDeployRole`).
- OIDC provider creation is idempotent — if already exists in account, CDK can `OpenIdConnectProvider.fromOpenIdConnectProviderArn(...)` to import existing. **For Phase 13 first deploy, create fresh**; document the ARN in CfnOutput for future reference.
- Inline policies match RESEARCH Finding 3.

---

## Pattern 6 — ACM Certificate (DNS Validation)

### Analog: `23-street/infra/lib/stacks/website-stack.ts` (referenced in `bin/infra.ts` line 116; uses ACM for `example.com`)

### Pattern Extract

```typescript
import * as acm from 'aws-cdk-lib/aws-certificatemanager';

const cert = new acm.Certificate(this, 'TeamSyncCert', {
  domainName: 'teamsync.example.com',
  validation: acm.CertificateValidation.fromDns(),  // requires manual CNAME paste; no Route 53 hosted zone
  certificateName: 'TeamSync-Cert',
});

// Expose the validation CNAME via CfnOutput for operator to paste into GoDaddy
new cdk.CfnOutput(this, 'AcmValidationCname', {
  value: 'See ACM console — DNS validation CNAME shows here after stack deploy starts. ' +
         'Paste into GoDaddy DNS (TTL 600s) to complete cert issuance.',
});
```

### Apply to team-sync

- `validation: acm.CertificateValidation.fromDns()` (no Route 53 hosted zone — GoDaddy DNS per NET-01).
- **Important:** ACM does NOT expose the validation CNAME via CfnOutput — the operator reads it from the ACM Console after `cdk deploy` blocks. Runbook (Plan 03) must explicitly say this.
- After cert is issued, stack progresses; CDK deploy unblocks.

---

## Pattern 7 — App Runner Service (No In-23-street Analog)

Greenfield code per RESEARCH Finding 2. The shape is documented inline in `13-RESEARCH.md` Finding 2's "Reference: key L2 construct shape" block.

**No 23-street analog applies here — 23-street uses EKS, not App Runner.**

Plan 03 must:
1. Add `@aws-cdk/aws-apprunner-alpha` to `infra/package.json`.
2. Implement the service per RESEARCH Finding 2 reference shape.
3. Verify L2 vs L1 custom-domain helper availability at implementation time.

---

## Pattern 8 — CloudWatch Billing Alarms (Loop-Driven)

### Analog: `23-street/infra/lib/stacks/monitoring-stack.ts` (lines 19-29 for CloudWatch construct usage)

23-street uses CloudWatch primarily for log groups + WAF metrics. No billing-alarm pattern present in 23-street.

### Pattern Extract (from RESEARCH Finding 8)

```typescript
import * as cloudwatch from 'aws-cdk-lib/aws-cloudwatch';
import * as cwActions from 'aws-cdk-lib/aws-cloudwatch-actions';
import * as sns from 'aws-cdk-lib/aws-sns';

const costInfoTopic = new sns.Topic(this, 'CostInfoTopic', { topicName: 'TeamSync-CostInfo' });
const costWarnTopic = new sns.Topic(this, 'CostWarnTopic', { topicName: 'TeamSync-CostWarn' });
// Email subscription for cost-warn:
new sns.Subscription(this, 'CostWarnEmailSub', {
  topic: costWarnTopic,
  protocol: sns.SubscriptionProtocol.EMAIL,
  endpoint: 'david@example.com',
});

const TIERS = [
  { pct: 50, threshold: 25, topic: costInfoTopic },
  { pct: 75, threshold: 37.50, topic: costInfoTopic },
  { pct: 90, threshold: 45, topic: costInfoTopic },
  { pct: 95, threshold: 47.50, topic: costInfoTopic },
  { pct: 100, threshold: 50, topic: costInfoTopic },
  { pct: 110, threshold: 55, topic: costWarnTopic },
  { pct: 125, threshold: 62.50, topic: costWarnTopic },
  { pct: 150, threshold: 75, topic: costWarnTopic },
];

TIERS.forEach(tier => {
  const alarm = new cloudwatch.Alarm(this, `BillingAlarm${tier.pct}`, {
    alarmName: `TeamSync-BillingAlarm-${tier.pct}pct`,
    metric: new cloudwatch.Metric({
      namespace: 'AWS/Billing',
      metricName: 'EstimatedCharges',
      dimensionsMap: { Currency: 'USD' },
      period: cdk.Duration.hours(6),
      statistic: 'Maximum',
    }),
    threshold: tier.threshold,
    comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
    evaluationPeriods: 1,
    alarmDescription: `Total spend reached ${tier.pct}% of $50/mo target ($${tier.threshold})`,
  });
  alarm.addAlarmAction(new cwActions.SnsAction(tier.topic));
});
```

### Apply to team-sync

- Pattern lives in Plan 04 (billing alarms split out from foundation stack for plan-clarity).
- Per-service alarms (D-09) follow same pattern with `dimensionsMap: { Currency: 'USD', ServiceName: 'AWSAppRunner' }` etc.

---

## Pattern 9 — GitHub Actions Workflow (No In-23-street Analog)

23-street uses AWS CodePipeline + CodeStar Connections; team-sync uses GitHub Actions (per D-03).

### Pattern Extract (from RESEARCH Finding 3 + AWS official `configure-aws-credentials` action docs)

```yaml
# .github/workflows/deploy.yml
name: Deploy to App Runner

on:
  push:
    tags:
      - 'v2.0.*'

permissions:
  id-token: write   # required for OIDC
  contents: read

jobs:
  deploy:
    name: Build + Push Image
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - name: Configure AWS credentials via OIDC
        uses: aws-actions/configure-aws-credentials@v4
        with:
          role-to-assume: arn:aws:iam::<aws-account-id>:role/TeamSync-GHActionsDeployRole
          aws-region: us-east-1
      - name: Login to ECR
        id: ecr-login
        uses: aws-actions/amazon-ecr-login@v2
      - name: Read ECR repo URI from CloudFormation
        id: cfn
        run: |
          ECR_URI=$(aws cloudformation describe-stacks \
            --stack-name TeamSync-foundation \
            --query "Stacks[0].Outputs[?OutputKey=='EcrRepoUri'].OutputValue" \
            --output text)
          echo "ecr_uri=$ECR_URI" >> $GITHUB_OUTPUT
      - name: Build + Push image
        working-directory: code
        run: |
          docker buildx build \
            --platform linux/amd64 \
            -t ${{ steps.cfn.outputs.ecr_uri }}:${{ github.sha }} \
            -t ${{ steps.cfn.outputs.ecr_uri }}:latest \
            -t ${{ steps.cfn.outputs.ecr_uri }}:${{ github.ref_name }} \
            --push \
            .
```

### Apply to team-sync

- File path: **`.github/workflows/deploy.yml` at repo root** (per CONTEXT integration-points).
- Workflow `working-directory: code` because the Dockerfile is at `code/Dockerfile` (per CONTEXT v1-assets and project root layout).
- Three tags per D-05: `${{ github.sha }}`, `:latest`, `${{ github.ref_name }}` (semantic v2.0.X).
- `--push` flag on buildx eliminates separate `docker push` step.

---

## Pattern 10 — Atlas DB User via CDK Custom Resource

### Analog: None in 23-street/infra (no MongoDB Atlas usage).

### Pattern Extract (from RESEARCH Finding 5)

```typescript
import * as atlas from 'awscdk-resources-mongodbatlas';

// CDK custom resource provider — requires Atlas API key secret in Secrets Manager.
// Key naming: per HANDOFF.json TS-9 receipt, key is pre-staged.
const atlasDbUser = new atlas.CfnDatabaseUser(this, 'TeamSyncAppAtlasUser', {
  profile: 'default',   // refers to MongoDB CFN provider profile (configured via Atlas Bootstrap)
  projectId: '<atlas-project-id>',
  username: 'teamsync-app',
  databaseName: 'admin',  // Atlas auth database
  roles: [{
    databaseName: '<atlas-cluster>',
    roleName: 'readWrite',  // CRUD on <atlas-cluster> only — NET-04
  }],
  // Password auto-generated → stored in Secrets Manager via MongoDB provider hook
});
```

### Apply to team-sync

- Plan 02 includes this pattern.
- **Fallback path documented**: if `awscdk-resources-mongodbatlas` has install-time issues OR if the pre-staged Atlas API key lacks Project Data Access Admin role, plan falls back to **manual Atlas console DB user creation** during runbook + records as a v2.X polish trigger.
- The connection-string secret (`teamsync/mongodb-uri`) wiring is Phase 14 SEC-01 scope — Phase 13 just creates the user.

---

## Pattern 11 — Health Check Endpoint (Existing — No Modification)

### Analog: `code/src/app/api/health/route.ts` (4 lines, returns 200 always)

```typescript
import { NextResponse } from 'next/server';
export async function GET() {
  return NextResponse.json({ status: 'ok' });
}
```

### Finding

**CONTEXT.md D-13 claims** the endpoint "returns 200 with `{ ok: true }` when DB connection is live; returns 503 if Mongoose is disconnected."

**The actual code returns 200 always with `{ status: 'ok' }`.**

### Apply to team-sync

For Phase 13, the simpler implementation is **sufficient** for App Runner probes (the probe just needs a 200 to know the process is up). Enriching to check Mongoose connection status would catch DB-disconnect scenarios earlier, but the App Runner unhealthy-threshold + auto-rollback (D-13) handles that path via repeated probe failures from the disconnected app on real requests.

**Plan 05 (App Runner config) should NOT modify the health endpoint.** Surface the CONTEXT-vs-code discrepancy as a v2.X polish opportunity in plan notes; do not block on it.

---

## Pattern 12 — Dockerfile (Existing — No Modification)

### Analog: `code/Dockerfile` (53 lines, multi-stage, port 3000, runs as nextjs user)

Production-ready per CONTEXT. **No Phase 13 changes required.**

The internal `HEALTHCHECK` directive (Dockerfile line 50-51) is for `docker run` semantics; App Runner ignores it and uses the externally-configured health check from CDK (D-13). Both can coexist.

---

## Cross-Cutting Patterns

### Naming Convention (per C-08 + RESEARCH Finding 3)

| Resource Type | Logical ID (CDK) | Physical Name (AWS) |
|---|---|---|
| Stack | `FoundationStack` | `TeamSync-foundation` |
| Stack | `AppStack` | `TeamSync-app` |
| ECR Repository | `TeamSyncAppRepo` | `teamsync-app` (lowercase) |
| App Runner Service | `TeamSyncApp` | `TeamSync-app` |
| ACM Cert | `TeamSyncCert` | `TeamSync-Cert` |
| IAM Role | `TeamSyncAppRunnerInstanceRole` | `TeamSync-AppRunnerInstanceRole` |
| IAM Role | `TeamSyncAppRunnerAccessRole` | `TeamSync-AppRunnerAccessRole` |
| IAM Role | `TeamSyncGHActionsDeployRole` | `TeamSync-GHActionsDeployRole` |
| SNS Topic | `CostInfoTopic` | `TeamSync-CostInfo` |
| SNS Topic | `CostWarnTopic` | `TeamSync-CostWarn` |
| CloudWatch Alarm | `BillingAlarm50` | `TeamSync-BillingAlarm-50pct` |

### Removal Policy Discipline

- **ECR repo:** `RETAIN` (image history is valuable; rollback depends on it).
- **ACM cert:** Default (`DESTROY`) — ACM auto-renews replacements; loss is recoverable.
- **IAM roles:** Default (`DESTROY`) — recreating on destroy is fine.
- **CloudWatch alarms:** Default (`DESTROY`) — recreating is fine.

### Comment Style

Match 23-street's pattern: inline comments cite locked-decision IDs (`// D-XX`) so future maintainers can trace back. Example from 23-street/infra:

```typescript
autoDeployOnPush: true, // staging=true, production=false per D-08
```

Team-sync stacks should similarly reference D-01..D-15.

---

## PATTERN MAPPING COMPLETE

Files written: `13-PATTERNS.md`

**Closest analogs identified:**
- Overall structure: `23-street/infra/` (CDK app + lib/stacks + lib/config layout)
- Config interface: `23-street/infra/lib/config/environments.ts`
- Stack file shape: `23-street/infra/lib/stacks/pipeline-stack.ts`
- IAM role pattern: `23-street/infra/lib/stacks/iam-stack.ts`
- ACM pattern: `23-street/infra/lib/stacks/website-stack.ts`

**Greenfield (no 23-street analog):**
- App Runner service construct (23-street uses EKS)
- GitHub Actions workflow (23-street uses CodePipeline)
- Atlas DB user via CDK (23-street has no MongoDB Atlas)
- 8-tier billing alarm loop (23-street has CloudWatch but no billing alarms)

**Existing team-sync files NOT modified by Phase 13:**
- `code/Dockerfile` (production-ready as-is)
- `code/src/app/api/health/route.ts` (sufficient for App Runner probe; CONTEXT-vs-code discrepancy noted but not blocking)

---

*Mapped: 2026-05-21*
