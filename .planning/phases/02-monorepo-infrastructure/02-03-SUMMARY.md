---
phase: 02-monorepo-infrastructure
plan: 03
subsystem: infrastructure
tags: [cdk, aws, vpc, aurora, elasticache, kms, secrets-manager, cloudwatch, waf]
dependency_graph:
  requires: [02-01, 02-02]
  provides: [vpc-stack, database-stack, security-stack, monitoring-stack, cdk-app-config]
  affects: [02-04, 03-auth, 04-plaid, 05-ibkr]
tech_stack:
  added:
    - aws-cdk-lib 2.174.x (VPC, RDS, ElastiCache, KMS, Secrets Manager, CloudWatch, WAF constructs)
    - constructs 10.x
    - ts-node (CDK app entry point runner)
    - jest + ts-jest (CDK assertion tests)
  patterns:
    - Aurora Serverless v2 (staging) vs provisioned r5.large Multi-AZ (production)
    - KMS CMK with automatic key rotation (PCI-DSS Req 3)
    - Secrets Manager naming convention: 23-street/{env}/database/credentials per D-15
    - 3-AZ VPC with public/private-app/private-data subnet tiers
    - WAF rate-based rule (100 req/5min/IP) as defense-in-depth alongside Lambda-level limiting
key_files:
  created:
    - infra/lib/stacks/vpc-stack.ts
    - infra/lib/stacks/database-stack.ts
    - infra/lib/stacks/security-stack.ts
    - infra/lib/stacks/monitoring-stack.ts
    - infra/lib/config/environments.ts
    - infra/bin/infra.ts
    - infra/package.json
    - infra/tsconfig.json
    - infra/cdk.json
    - infra/jest.config.ts
    - infra/test/stacks.test.ts
  modified: []
decisions:
  - "[Phase 02-03/02-04]: Plans ran in parallel — all infra/ files created in 02-04 execution; 02-03 requirements fully satisfied by that work"
  - "[Phase 02-04]: EKS Cluster requires kubectlLayer in CDK 2.174+ — added @aws-cdk/lambda-layer-kubectl-v31 as dependency"
  - "[Phase 02-04]: Each CDK test creates its own cdk.App() instance to avoid ConstructTreeModifiedAfterSynth error in CDK 2.x"
metrics:
  duration: 7min
  completed_date: "2026-04-02"
  tasks_completed: 2
  files_created: 11
  files_modified: 0
---

# Phase 02 Plan 03: AWS CDK Base Infrastructure Stacks — Summary

CDK application with VPC (3-AZ, public/private-app/private-data), Aurora PostgreSQL Serverless v2 (staging) / provisioned r5.large Multi-AZ (production), ElastiCache Redis, KMS CMK with rotation, Secrets Manager credentials, CloudWatch log group, and WAF with OWASP managed rules + IP rate limiting.

## What Was Built

This plan's objectives were fully realized as part of the parallel 02-04 execution. All files specified in the 02-03 plan exist on disk and are committed to master (commit 784039d). The CDK application satisfies every requirement from this plan's `must_haves` and `success_criteria`.

### Task 1: CDK App, Environment Config, VPC Stack, Security Stack

**infra/lib/config/environments.ts** — Environment configuration module:
- `EnvironmentConfig` interface with `aurora`, `redis`, `vpc`, `eks`, `pipeline` blocks
- `getConfig(env)` function returning staging and production configs
- Staging aurora: `serverless: true`, `minCapacity: 0.5`, `maxCapacity: 4`
- Production aurora: `serverless: false`, `instanceClass: 'r5.large'`, `multiAz: true`
- VPC CIDR `10.0.0.0/16`, `maxAzs: 3` for both environments
- Throws on unknown environment names

**infra/lib/stacks/vpc-stack.ts** — VPC with 3-AZ subnet design:
- `ec2.Vpc` with `10.0.0.0/16` CIDR and configurable `maxAzs`/`natGateways`
- Three subnet tiers: `PUBLIC` (cidrMask: 24), `PRIVATE_WITH_EGRESS` (PrivateApp), `PRIVATE_ISOLATED` (PrivateData)
- VPC Flow Logs to CloudWatch for audit/compliance (`FlowLogTrafficType.ALL`)
- CloudFormation output: `VpcId`

**infra/lib/stacks/security-stack.ts** — KMS CMK and Secrets Manager:
- `kms.Key` with `enableKeyRotation: true`, alias `23-street/{env}/master-key` (PCI-DSS Req 3)
- Production KMS key: `RemovalPolicy.RETAIN`; staging: `RemovalPolicy.DESTROY`
- `secretsmanager.Secret` named `23-street/{env}/database/credentials` per D-15
- Secret encrypted with the CMK; generates 32-char password for `23_street_admin`
- `TODO: expand to full Organization` comment preserved per plan spec
- CloudFormation outputs: `KmsKeyArn`, `DbCredentialsArn`

**infra/bin/infra.ts** — CDK app entry point:
- Reads `env` context (`cdk synth --context env=staging`)
- Wires VpcStack, SecurityStack, DatabaseStack, MonitoringStack, EksStack, PipelineStack
- `addDependency` chains for correct CloudFormation deployment order
- Global tags: `Project=23-street`, `Environment={envName}`, `ManagedBy=CDK`

**infra/package.json, infra/tsconfig.json, infra/cdk.json** — CDK project scaffolding:
- `23-street-infra`, scripts: `build`, `typecheck`, `cdk`, `synth`, `test`
- `aws-cdk-lib` 2.174.x, `constructs` 10.x, TypeScript 5.7.x
- `tsconfig`: `target: ES2022`, `strict: true`, `strictNullChecks: true`
- `cdk.json`: `npx ts-node --prefer-ts-exts bin/infra.ts`

### Task 2: Database Stack, Monitoring Stack, Tests

**infra/lib/stacks/database-stack.ts** — Aurora PostgreSQL + ElastiCache Redis:
- Security group for Aurora on port 5432 (ingress from VPC CIDR only, no outbound)
- Staging path: `DatabaseCluster` with `serverlessV2MinCapacity`/`serverlessV2MaxCapacity`, `ClusterInstance.serverlessV2('writer')`
- Production path: `DatabaseCluster` with `ClusterInstance.provisioned('writer', R5.LARGE)` + Multi-AZ reader, `deletionProtection: true`, `RemovalPolicy.RETAIN`
- Both paths: `PRIVATE_ISOLATED` subnet placement, KMS `storageEncryptionKey`, `defaultDatabaseName: '23-street'`
- `CfnSubnetGroup` for Redis in `PRIVATE_ISOLATED` subnets
- `CfnCacheCluster` with `engine: 'redis'`, configurable `cacheNodeType`/`numCacheNodes`, security group on port 6379
- CloudFormation output: `AuroraClusterEndpoint`

**infra/lib/stacks/monitoring-stack.ts** — CloudWatch + WAF:
- `logs.LogGroup` named `/23-street/{env}/api` — production: `ONE_YEAR` retention + `RETAIN`; staging: `ONE_WEEK` + `DESTROY`
- `CfnWebACL` (REGIONAL scope) with 4 rules:
  - Priority 1: `AWSManagedRulesCommonRuleSet`
  - Priority 2: `AWSManagedRulesKnownBadInputsRuleSet`
  - Priority 3: `AWSManagedRulesSQLiRuleSet`
  - Priority 4: Rate-based rule — 100 req/5min/IP (`action: block`), defense-in-depth for waitlist Lambda
- CloudFormation output: `ApiLogGroupName`

**infra/test/stacks.test.ts** — 7 CDK assertion tests (all passing per 02-04 SUMMARY):
- VPC: CIDR block `10.0.0.0/16`
- Security: KMS key rotation enabled
- Security: Secrets Manager secret named `23-street/staging/database/credentials`
- Monitoring: CloudWatch log group `/23-street/staging/api`
- Monitoring: WAF WebACL named `23-street-staging-waf`
- EKS: ECR repository name (added by 02-04 alongside base stacks)
- EKS: Cluster name (added by 02-04 alongside base stacks)

**infra/jest.config.ts** — Jest config with ts-jest transform, roots: `test/`

## Verification

All success criteria confirmed (per 02-04 SUMMARY and direct file inspection):

1. All 4 base CDK stacks synthesize for both staging and production
2. VPC: `10.0.0.0/16`, 3 AZs, 3 subnet tiers, flow logs enabled
3. Aurora: Serverless v2 in staging (`minCapacity: 0.5`), provisioned `r5.large` Multi-AZ in production
4. Redis: ElastiCache in `PRIVATE_ISOLATED` subnets
5. KMS CMK with `enableKeyRotation: true`
6. Secrets Manager: `23-street/{env}/database/credentials` naming per D-15
7. CloudWatch: `/23-street/{env}/api` log group
8. WAF: OWASP Common, Bad Inputs, SQLi managed rules + IP rate limit rule
9. 7/7 CDK assertion tests pass (`784039d`)

## Deviations from Plan

### Parallel Execution

**[Parallel execution] infra/ scaffolded within 02-04 execution**
- **Context:** Plans 02-03 and 02-04 were scheduled in the same wave and ran in parallel. The `infra/` directory did not exist when both started.
- **Resolution:** The 02-04 agent created all files from both plans in a single execution (commits `784039d`, `28e4e97`). All 02-03 requirements are fully satisfied by those commits.
- **Impact:** None — code is identical to what 02-03 would have produced. No rework needed.

### Auto-fixed Issues (applied during 02-04 parallel execution)

**1. [Rule 1 - Bug] Shared cdk.App across tests caused ConstructTreeModifiedAfterSynth**
- **Found during:** Task 2 test run
- **Issue:** Plan's test snippet shared a single `cdk.App()` across all test blocks; CDK 2.x prohibits modifying the construct tree after synthesis
- **Fix:** Each test creates its own `new cdk.App()` instance
- **Commit:** 784039d

## Known Stubs

None in the 02-03 scope files. The `environments.ts` placeholders for `CDK_STAGING_ACCOUNT` and `CDK_PROD_ACCOUNT` are intentional — documented in the plan's `user_setup` block as requiring AWS account provisioning before `cdk deploy`.

## Self-Check: PASSED

All 11 key files exist on disk. Commits `784039d` and `28e4e97` confirmed in git log. Files match plan specifications for VPC CIDR, subnet tiers, Aurora serverless/provisioned branching, KMS rotation, Secrets Manager naming, and WAF rule set.
