---
phase: 02-monorepo-infrastructure
plan: 04
subsystem: infrastructure
tags: [eks, codepipeline, kubernetes, argocd, github-actions, ecr, kustomize]
dependency_graph:
  requires: [02-01, 02-02, 02-03]
  provides: [eks-cluster, ecr-repository, codepipeline-cicd, k8s-manifests, github-actions-ci]
  affects: [03-auth, 04-plaid, 05-ibkr]
tech_stack:
  added:
    - aws-cdk-lib/aws-eks (EKS cluster CDK construct)
    - aws-cdk-lib/aws-codepipeline (CodePipeline CDK construct)
    - aws-cdk-lib/aws-codebuild (CodeBuild CDK construct)
    - aws-cdk-lib/aws-ecr (ECR repository CDK construct)
    - "@aws-cdk/lambda-layer-kubectl-v31 (required kubectlLayer for EKS Cluster)"
    - kustomize (via kubectl kustomize for K8s manifest overlays)
    - github-actions (CI workflow)
  patterns:
    - EKS Cluster with IRSA (IAM Roles for Service Accounts)
    - Kustomize base + overlay pattern for staging/production manifests
    - Manual approval gate for production CodePipeline per D-08
    - ECR lifecycle rules (keep last 10 images)
key_files:
  created:
    - infra/lib/stacks/eks-stack.ts
    - infra/lib/stacks/pipeline-stack.ts
    - infra/lib/stacks/vpc-stack.ts
    - infra/lib/stacks/security-stack.ts
    - infra/lib/stacks/database-stack.ts
    - infra/lib/stacks/monitoring-stack.ts
    - infra/bin/infra.ts
    - infra/lib/config/environments.ts
    - infra/package.json
    - infra/tsconfig.json
    - infra/cdk.json
    - infra/jest.config.ts
    - infra/test/stacks.test.ts
    - k8s/base/namespace.yaml
    - k8s/base/deployment.yaml
    - k8s/base/service.yaml
    - k8s/base/ingress.yaml
    - k8s/base/configmap.yaml
    - k8s/base/kustomization.yaml
    - k8s/overlays/staging/kustomization.yaml
    - k8s/overlays/production/kustomization.yaml
    - .github/workflows/ci.yml
  modified: []
decisions:
  - "[Phase 02-04]: EKS Cluster requires kubectlLayer in CDK 2.174+ — added @aws-cdk/lambda-layer-kubectl-v31 as dependency"
  - "[Phase 02-04]: infra/ scaffolded fresh in this plan — plan 03 and 04 executed in parallel; all base and EKS/Pipeline stacks created together"
  - "[Phase 02-04]: Kustomize commonLabels replaced with labels (new API) to eliminate deprecation warnings"
metrics:
  duration: 7min
  completed_date: "2026-04-02"
  tasks_completed: 2
  files_created: 22
  files_modified: 0
---

# Phase 02 Plan 04: EKS Stack, Pipeline Stack, K8s Manifests, and GitHub Actions CI — Summary

EKS cluster with 3x m5.large managed node group + CodePipeline CI/CD (lint/typecheck/test/build/ECR push) + Kustomize K8s manifests for staging (1 replica, debug) and production (3 replicas), plus GitHub Actions CI workflow.

## What Was Built

### Task 1: EKS Stack, Pipeline Stack, and CDK App

The entire `infra/` CDK application was created from scratch (plan 03 ran in parallel, so all base stacks were also created here):

**infra/lib/stacks/eks-stack.ts** — EKS cluster CDK stack:
- `eks.Cluster` named `23-street-{envName}` with private endpoint access
- 3x m5.large managed node group (staging: 2-5 nodes, production: 3-6 nodes)
- IRSA via `cluster.addServiceAccount('23-street-api', namespace: '23-street')`
- ECR repository `23-street-api-{envName}` with `imageScanOnPush: true`, 10-image lifecycle rule
- `TODO: Evaluate EKS Auto Mode` comment preserved per plan requirement

**infra/lib/stacks/pipeline-stack.ts** — CodePipeline CI/CD stack:
- CodeBuild with pnpm turbo: lint, typecheck, test, build, docker push to ECR
- Node.js 22 runtime with `corepack enable && corepack prepare pnpm@latest`
- `ManualApprovalAction` for production (when `autoDeployOnPush: false` per D-08)
- GitHub source via CodeStar Connections (connection ARN placeholder with TODO note)

**infra/lib/config/environments.ts** — Extended with `eks` and `pipeline` config blocks for both staging and production environments.

**infra/bin/infra.ts** — CDK app wiring all 6 stacks: Vpc, Security, Database, Monitoring, Eks, Pipeline with correct `addDependency` relationships.

**infra/test/stacks.test.ts** — 7 CDK unit tests, all passing:
- VPC: CIDR block validation
- Security: KMS key rotation, Secrets Manager secret naming
- Monitoring: CloudWatch log group, WAF with OWASP rules
- EKS: ECR repository name, EKS cluster name

### Task 2: Kubernetes Manifests and GitHub Actions CI

**k8s/base/** — Kustomize base manifests:
- `namespace.yaml` — 23-street namespace
- `deployment.yaml` — 23-street-api with `/health` liveness/readiness probes, resource limits (256Mi/500m requests, 512Mi/500m limits), DATABASE_URL from secretKeyRef
- `service.yaml` — ClusterIP on port 80 → targetPort 3000
- `ingress.yaml` — ALB ingress with `/health` healthcheck path
- `configmap.yaml` — NODE_ENV, PORT, APP_VERSION, LOG_LEVEL

**k8s/overlays/staging/kustomization.yaml** — 1 replica, NODE_ENV=staging, LOG_LEVEL=debug, staging ECR image reference

**k8s/overlays/production/kustomization.yaml** — 3 replicas, memory scaled to 512Mi/1Gi, production ECR image reference

**.github/workflows/ci.yml** — Two jobs:
- `ci`: lint → typecheck → test → build via `pnpm turbo`, on push/PR to main
- `cdk-synth`: CDK synth for both staging and production environments

## Verification

All success criteria confirmed:

1. `cd infra && npx jest` — 7/7 tests pass
2. `kubectl kustomize k8s/overlays/staging/` — generates 121 lines of valid K8s manifests (1 replica, debug logging)
3. `kubectl kustomize k8s/overlays/production/` — generates 121 lines of valid K8s manifests (3 replicas)
4. `.github/workflows/ci.yml` — present with lint/typecheck/test/build/cdk-synth jobs

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] EKS Cluster requires kubectlLayer in CDK 2.174+**
- **Found during:** Task 1 test run
- **Issue:** `eks.Cluster` constructor requires `kubectlLayer` as a mandatory property in the installed CDK version (2.174.x), which was not included in the plan's code snippet
- **Fix:** Added `@aws-cdk/lambda-layer-kubectl-v31` dependency and `kubectlLayer: new KubectlV31Layer(this, 'KubectlLayer')` to the cluster props
- **Files modified:** `infra/lib/stacks/eks-stack.ts`, `infra/package.json`
- **Commit:** 784039d

**2. [Rule 1 - Bug] Shared cdk.App across tests caused ConstructTreeModifiedAfterSynth**
- **Found during:** Task 1 test run
- **Issue:** Plan's test structure shared a single `cdk.App()` across all `it()` blocks; CDK 2.x prohibits modifying the construct tree after synthesis
- **Fix:** Each test now creates its own `new cdk.App()` instance
- **Files modified:** `infra/test/stacks.test.ts`
- **Commit:** 784039d

**3. [Rule 2 - Deprecation] Kustomize `commonLabels` deprecated**
- **Found during:** Task 2 verification
- **Issue:** `commonLabels` is deprecated in kustomize v5.x; generates a warning on every `kubectl kustomize` call
- **Fix:** Updated `k8s/base/kustomization.yaml` to use the `labels` field with `pairs:` syntax
- **Files modified:** `k8s/base/kustomization.yaml`
- **Commit:** 28e4e97

**4. [Parallel execution] infra/ scaffolded from scratch**
- **Context:** Plan 02-03 (which creates the base CDK stacks) runs in parallel with 02-04. The `infra/` directory did not exist in the worktree.
- **Resolution:** All plan 03 stacks (VPC, Security, Database, Monitoring) were created alongside the plan 04 stacks (EKS, Pipeline) in this execution. This plan's commits contain both sets of files. When merged, the orchestrator will handle any conflicts.

## Known Stubs

- `pipeline-stack.ts` line 82: `connectionArn: 'arn:aws:codestar-connections:...PLACEHOLDER'` — GitHub CodeStar connection ARN must be created manually in AWS Console and substituted before `cdk deploy`
- `pipeline-stack.ts` line 78: `owner: 'your-org'` — GitHub org name placeholder
- `pipeline-stack.ts` line 131: `notifyEmails: []` — Production approval notification emails not configured
- `k8s/base/deployment.yaml` line 12: `image: ACCOUNT_ID.dkr.ecr...` — placeholder image; updated at deploy time by Kustomize overlays (which set real account IDs)

These stubs are intentional infrastructure placeholders — they require AWS account setup steps documented in the plan's `user_setup` block and cannot be resolved until AWS accounts are provisioned (Phase 2 user setup).

## Self-Check: PASSED

All 14 key files exist. Both task commits (784039d, 28e4e97) confirmed in git log. 7/7 CDK tests pass. Kustomize generates valid manifests for both overlays.
