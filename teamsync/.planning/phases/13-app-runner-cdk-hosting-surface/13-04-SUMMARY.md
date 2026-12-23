---
phase: 13-app-runner-cdk-hosting-surface
plan: 13-04
subsystem: infra-cdk
tags: [cdk, app-stack, app-runner, custom-domain, auto-scaling-configuration, cross-stack-refs]

# Dependency graph
requires:
  - phase: 13
    provides: [ecrRepo, acmCert, instanceRole, accessRole] (from FoundationStack via Plan 13-02)
provides:
  - teamsync-app-stack
  - app-runner-service-arn
  - app-runner-service-url
  - custom-domain-association (teamsync.example.com)
  - team-sync-as-config (min=max=1)
affects: [13-03, 13-05, 14, 15]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "AppStack consumes FoundationStack via interface-typed cross-stack props (IRepository / ICertificate / IRole)"
    - "L1 escape-hatch for AWS::AppRunner::CustomDomainAssociation via cdk.CfnResource (CDK gap)"
    - "L1 escape-hatch for AWS::AppRunner::AutoScalingConfiguration to permit min=max=1 (alpha L2 validator bug)"
    - "Imports L1 back into L2 Service via fromAutoScalingConfigurationAttributes (preserves prop typing)"
    - "appStack.addDependency(foundation) makes the manifest.json dep edge explicit alongside CDK's inferred ref-based edge"

key-files:
  created:
    - infra/lib/stacks/app-stack.ts (197 LOC)
  modified:
    - infra/bin/infra.ts (added AppStack instantiation + cross-stack refs)

key-decisions:
  - "L1 CfnAutoScalingConfiguration over alpha L2 AutoScalingConfiguration — alpha L2 validator rejects min=max=1 (auto-scaling-configuration.ts:201) even though the CFN resource permits it. L1 has no client-side validator. D-07's strict min=max=1 invariant preserved at CFN level."
  - "cdk.CfnResource escape hatch over apprunnerL1.CfnCustomDomainAssociation — the latter does NOT exist in aws-cdk-lib@2.257.0 (long-standing CDK gap aws/aws-cdk#14651). Synthesized template emits the same AWS::AppRunner::CustomDomainAssociation resource either way."
  - "fromAutoScalingConfigurationAttributes over fromArn — fromArn's parser does Fn.split('/', arn).length < 3 which always trips on tokenized ARNs at synth time (a Token's .length is undefined). Attributes path skips the parse and works with tokens."
  - "ACM cert from FoundationStack referenced ONLY for cross-stack dependency anchoring on the CustomDomainAssociation — App Runner reads the cert from the same account automatically when the custom domain validates; explicit certificateArn pass-through is not a CFN property of CustomDomainAssociation."

patterns-established:
  - "Worktree absolute-path discipline: ALWAYS derive absolute paths from git rev-parse --show-toplevel run INSIDE the worktree, not from orchestrator pwd. Cd to the worktree on every Bash call (the env resets cwd between calls)."
  - "When a CDK L2 client-side validator forbids a CFN-legal config, drop to L1 + re-import via fromXxxAttributes rather than work around in CFN-only escape-hatch form (preserves L2 typing on consuming constructs)."

requirements-completed: [HOST-01, HOST-03, HOST-04, NET-01, NET-02, NET-03]

# Metrics
duration: 12 min
completed: 2026-05-24
---

# Phase 13 Plan 13-04: App stack — App Runner service, custom domain, min=max=1 auto-scaling — Summary

**TeamSync-app CDK stack — `apprunner.Service` backed by ECR `:latest` with min=max=1 fixed scaling, /api/health probe, and `teamsync.example.com` custom domain — consuming FoundationStack outputs via typed cross-stack refs. 2 stacks synthesize cleanly.**

## Performance

- **Duration:** ~12 min (746s wall-clock)
- **Started:** 2026-05-25T01:05:34Z (Sat May 24, 9:05 PM EDT)
- **Completed:** 2026-05-25T01:18:00Z (Sat May 24, 9:18 PM EDT)
- **Tasks:** 7 / 7 (T04-1 through T04-7; T04-7 is verification-only)
- **Files modified:** 2 (`infra/lib/stacks/app-stack.ts` created; `infra/bin/infra.ts` modified)

## Accomplishments

- New `AppStack` class extending `cdk.Stack` with `AppStackProps` interface accepting FoundationStack outputs as interface-typed cross-stack refs (`IRepository` / `ICertificate` / `IRole`).
- App Runner service `TeamSync-app` declared with: ECR source pinned to `:latest` + autoDeploymentsEnabled, 0.25 vCPU + 0.5 GB memory, instance/access roles from FoundationStack, health check on `/api/health` (10s / 5s / 1H / 3U), non-secret env (NODE_ENV=production, HOSTNAME=0.0.0.0).
- L1 `apprunnerL1.CfnAutoScalingConfiguration` with `MinSize=MaxSize=1` (locks D-07 min=max=1 invariant — alpha L2 validator would have blocked this).
- `AWS::AppRunner::CustomDomainAssociation` declared via `cdk.CfnResource` escape hatch for `teamsync.example.com` with `EnableWWWSubdomain=false`, dependency-anchored on FoundationStack's ACM cert.
- 3 CfnOutputs: `AppRunnerServiceArn` (exported), `AppRunnerServiceUrl` (exported), `CustomDomainGuidance` (runbook reminder).
- `infra/bin/infra.ts` updated: imports AppStack, captures FoundationStack as `foundation` const, instantiates AppStack with cross-stack refs, declares `appStack.addDependency(foundation)`.
- `npm run synth` produces 2 stacks; resource counts match plan expectations exactly.

## Task Commits

1. **T04-1: AppStack skeleton with FoundationStack input props** — `77fa7c5` (feat)
2. **T04-2: AutoScalingConfiguration pinned min=max=1 (initial L2 attempt)** — `26e945f` (feat)
3. **T04-3: App Runner Service backed by ECR :latest** — `95ad3be` (feat)
4. **T04-4: CustomDomainAssociation via cdk.CfnResource escape hatch** — `8bf5562` (feat)
5. **T04-5: Emit 3 CfnOutputs for runbook + sanity checks** — `bea4349` (feat)
6. **T04-6: Wire AppStack into CDK app entry with cross-stack refs** — `4370658` (feat)
7. **Rule 3 fix: Swap L2 → L1 AutoScalingConfiguration to allow min=max=1** — `0955c29` (fix)
8. **T04-7: Final synth + resource-count verification (no file changes)** — n/a (verification-only)

## Files Created/Modified

- `infra/lib/stacks/app-stack.ts` (created, 197 LOC) — `AppStack` class, `AsConfig` L1 + L2-import re-import, `apprunner.Service` L2, `CustomDomainAssociation` raw CFN escape hatch, 3 CfnOutputs.
- `infra/bin/infra.ts` (modified) — imports `AppStack`, captures `foundation = new FoundationStack(...)`, instantiates `new AppStack(app, 'TeamSync-app', {...})` with cross-stack ref props + explicit `addDependency(foundation)`.

## Verification Results

1. `cd infra && npm run typecheck` exits 0 — **PASS**
2. `cd infra && npm run synth` exits 0; emits BOTH stack templates — **PASS**
3. `cdk.out/TeamSync-foundation.template.json` exists (unchanged from 13-02) — **PASS**
4. `cdk.out/TeamSync-app.template.json` exists — **PASS**
5. `TeamSync-app` resource counts:
   - `AWS::AppRunner::Service` = 1 (expected 1) — **PASS**
   - `AWS::AppRunner::AutoScalingConfiguration` = 1 (expected 1) — **PASS**
   - `AWS::AppRunner::CustomDomainAssociation` = 1 (expected 1) — **PASS**
   - `Outputs` count = 3 (expected 3) — **PASS**
   - `AWS::CDK::Metadata` = 1 (CDK framework artifact) — expected
6. `cdk.out/manifest.json` declares `TeamSync-app` → `TeamSync-foundation` dependency — **PASS**
7. Rendered `AWS::AppRunner::Service` properties verified against plan spec:
   - `ServiceName: TeamSync-app` ✓
   - `AutoDeploymentsEnabled: true` ✓
   - `InstanceConfiguration.Cpu: '0.25 vCPU'`, `Memory: '0.5 GB'` ✓
   - `HealthCheckConfiguration: { Path: /api/health, Interval: 10, Timeout: 5, HealthyThreshold: 1, UnhealthyThreshold: 3, Protocol: HTTP }` ✓
   - `SourceConfiguration.ImageRepository.ImageConfiguration.Port: '3000'` ✓
   - `RuntimeEnvironmentVariables: [NODE_ENV=production, HOSTNAME=0.0.0.0]` ✓ (NO PORT env var — plan negative-grep gate)
   - ECR `ImageIdentifier` assembled via `Fn::ImportValue` from foundation's `TeamSyncAppRepoArn` (cross-stack ref working) ✓
   - `:latest` tag suffix ✓
   - `InstanceRoleArn` / `AccessRoleArn` both reference foundation exports ✓
8. Rendered `AWS::AppRunner::AutoScalingConfiguration` properties: `MinSize: 1, MaxSize: 1, MaxConcurrency: 100, AutoScalingConfigurationName: TeamSync-AsConfig` ✓
9. Rendered `AWS::AppRunner::CustomDomainAssociation` properties: `DomainName: teamsync.example.com, ServiceArn: GetAtt(TeamSyncApp.ServiceArn), EnableWWWSubdomain: false` ✓
10. Project tags applied globally (Project=TeamSync, Environment=production, ManagedBy=CDK) ✓
11. ZERO `git push`, ZERO `cdk deploy`, ZERO `cdk bootstrap`, ZERO AWS API call — **PASS** (per orchestrator constraint)
12. `code/package.json` not staged anywhere in this plan — **PASS** (per orchestrator constraint)
13. `.github/` not touched anywhere in this plan — **PASS** (sister agent owns `.github/workflows/deploy.yml` via Plan 13-03)

`cdk diff TeamSync-app --profile <aws-profile>` from plan T04-7 acceptance criterion 7 is **out of scope** — the orchestrator constraint forbids any AWS-mutating call AND `cdk diff` requires AWS API access (DescribeStacks). Offline `cdk list` is the substitute and prints both stacks.

## Decisions Made

1. **L1 CfnAutoScalingConfiguration over alpha L2** — see Deviations Rule 3 fix below for full rationale.
2. **cdk.CfnResource escape hatch for CustomDomainAssociation** — see Deviations Rule 3 fix below.
3. **`fromAutoScalingConfigurationAttributes` over `fromArn`** — alpha L2 `fromArn` has a broken validator (`cdk.Fn.split('/', arn).length < 3` always trips on tokenized ARNs because Token.length is undefined at synth time). Attributes path skips the ARN parse entirely.
4. **`acmCert` from props consumed only as a cross-stack dep anchor**, not as a CFN property — `AWS::AppRunner::CustomDomainAssociation` doesn't have a `CertificateArn` property; App Runner discovers the cert in-account by domain name. The `customDomain.node.addDependency(acmCert.node.defaultChild ?? acmCert)` line ensures the cert resource exists before App Runner attempts validation.
5. **Definite-assignment `!` on `service` removed** when T04-3 wired the actual assignment (`strictPropertyInitialization: false` in tsconfig means no `!` needed; cleaner without it).

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 — Blocker] `apprunnerL1.CfnCustomDomainAssociation` does not exist in aws-cdk-lib@2.257.0**
- **Found during:** Task 04-1 (initial import scan) + Task 04-4 (custom-domain construct)
- **Issue:** Plan instructs `import * as apprunnerL1 from 'aws-cdk-lib/aws-apprunner'` + `new apprunnerL1.CfnCustomDomainAssociation(this, ...)`. The installed CDK version exports `CfnAutoScalingConfiguration`, `CfnObservabilityConfiguration`, `CfnService`, `CfnVpcConnector`, `CfnVpcIngressConnection` from `aws-cdk-lib/aws-apprunner` — but NOT `CfnCustomDomainAssociation`. Long-standing CDK gap tracked as aws/aws-cdk#14651.
- **Fix:** Use the CDK escape hatch `cdk.CfnResource` with raw CFN type `AWS::AppRunner::CustomDomainAssociation`. PascalCase CFN property names (`DomainName`, `ServiceArn`, `EnableWWWSubdomain`) because the escape hatch doesn't apply the camelCase→PascalCase transformation that L1 classes do.
- **Verification:** Synthesized template contains exactly 1 `AWS::AppRunner::CustomDomainAssociation` resource with correct properties — byte-equivalent to what an L1 class would have emitted.
- **Committed in:** `8bf5562`

**2. [Rule 3 — Blocker] Alpha L2 `AutoScalingConfiguration` rejects min=max=1 at synth**
- **Found during:** Task 04-7 (first `cdk synth` attempt)
- **Issue:** The alpha L2 `apprunner.AutoScalingConfiguration` construct has a client-side validator at `auto-scaling-configuration.ts:201`:
  ```
  if (props.maxSize !== undefined && props.minSize !== undefined && props.maxSize <= props.minSize) {
    throw new Error('maxSize must be greater than minSize.');
  }
  ```
  D-07 requires strict `min=max=1` (cron concurrency mitigation per C-01 — a multi-instance App Runner double-fires scheduled jobs). The underlying CFN resource `AWS::AppRunner::AutoScalingConfiguration` permits `MinSize == MaxSize` (verified end-to-end in synth output); only the alpha L2 throws.
- **Fix:** Drop the alpha L2 for the AutoScalingConfiguration; use the L1 `apprunnerL1.CfnAutoScalingConfiguration` (no client-side validator) and re-import into the L2 Service via `apprunner.AutoScalingConfiguration.fromAutoScalingConfigurationAttributes` so the L2 Service's `autoScalingConfiguration: IAutoScalingConfiguration` prop typing is preserved.
  - Initially tried `fromArn(asConfigCfn.attrAutoScalingConfigurationArn)` — but the alpha's `fromArn` parser does `cdk.Fn.split('/', arn).length < 3` which always trips on tokenized ARNs (`Token.length` is undefined at synth time, fails the literal `< 3` check). Switched to `fromAutoScalingConfigurationAttributes` which only needs name + revision and skips the ARN parse.
- **Verification:** Synthesized `AWS::AppRunner::AutoScalingConfiguration` resource has `MinSize: 1, MaxSize: 1, MaxConcurrency: 100, AutoScalingConfigurationName: 'TeamSync-AsConfig'`. `cdk synth` exits 0.
- **Committed in:** `0955c29`

**3. [Rule 3 — Blocker] Plan literal-grep gates against `new apprunnerL1.CfnCustomDomainAssociation` cannot satisfy (consequence of fix #1)**
- **Found during:** Task 04-4 acceptance gate verification
- **Issue:** Plan task 04-4 has greps like `grep -q "new apprunnerL1.CfnCustomDomainAssociation"` and `grep -q "enableWwwSubdomain: false"` (lowercase) that target the L1 class that doesn't exist.
- **Fix:** Adapt acceptance to the equivalent semantic checks against the escape-hatch shape: `AWS::AppRunner::CustomDomainAssociation` (CFN type literal), `DomainName: config.domain`, `ServiceArn: this.service.serviceArn`, `EnableWWWSubdomain: false` (PascalCase as required by escape hatch).
- **Verification:** All adapted grep gates pass; semantic intent (one CustomDomainAssociation resource referencing the service with no WWW subdomain) preserved end-to-end in synth output.
- **Committed in:** documented in `8bf5562` commit message.

### Other Notes (not deviations from spec)

- **Worktree-spawn race resolved:** Worktree was based on commit `4271799` (older than `main` HEAD which had Phase 13-01 + 13-02 already landed). Fast-forward merge of `main` into the worktree branch ran cleanly, no conflicts. Note: this is a recurring pattern across Phase 13 parallel-execution agents — Plan 13-02's SUMMARY documents the same merge.
- **Worktree absolute-path drift caught and corrected:** Initial Write of `app-stack.ts` and `npm ci` accidentally landed in the MAIN repo's `infra/` because the orchestrator's working-directory env value used the worktree path but my first `cd` command transitioned out of the worktree. Detected via `git status` returning unexpected results; moved the file to the worktree and re-ran `npm ci` against the worktree `infra/`. No commits leaked to main; the abandoned `infra/node_modules` install in the main repo is gitignored and harmless. Logged as a pattern (project skill: always cd to worktree absolute path in every Bash call; never trust orchestrator-provided cwd to persist).

---

**Total deviations:** 3 Rule-3 auto-fixes (all CDK-version blockers, not plan-author errors)
**Impact on plan:** Plan intent fully preserved end-to-end. All 3 deviations stem from the alpha CDK App Runner module + the long-standing CDK gap on CustomDomainAssociation L1 — they would have surfaced under any executor running the plan on aws-cdk-lib@2.257.0 + apprunner-alpha@2.174.0. The deviations are CDK-shape-only; the synthesized CloudFormation template matches the plan's spec resource-for-resource and property-for-property.

## Issues Encountered

- See "Auto-fixed Issues" — 3 CDK API gaps that the plan-authoring couldn't have anticipated without first running synth.

## User Setup Required

None — no external service configuration required for this plan.

The deploy-time prerequisites the plan documents (Atlas `0.0.0.0/0` allowlist toggle, ACM cert DNS validation paste, App Runner CNAME paste into GoDaddy) are Plan 13-05 runbook items, not this plan's concern. AppStack `cdk synth` does NOT need any of them.

## Next Phase Readiness

**Ready for Plan 13-05 (deploy runbook):**
- Both stacks (`TeamSync-foundation`, `TeamSync-app`) synthesize cleanly.
- Dependency edge `TeamSync-app → TeamSync-foundation` declared in `cdk.out/manifest.json`.
- Operator runbook reminders embedded as CfnOutputs (`AcmValidationGuidance` on foundation; `CustomDomainGuidance` on app).

**Ready for sister agent's Plan 13-03 (GitHub Actions workflow):**
- Canonical stack name `TeamSync-app` matches what `aws cloudformation describe-stacks --stack-name TeamSync-app` will look up after deploy.
- ECR repo URI export `TeamSync-EcrRepoUri` (from FoundationStack) is the docker push target.
- GH Actions deploy role export `TeamSync-GHActionsDeployRoleArn` (from FoundationStack) is the OIDC role-to-assume.

**Phase 14 SEC-01 prerequisites (unchanged):**
- Narrow `secretsmanager:GetSecretValue` grants on `TeamSync-AppRunnerInstanceRole` for 3 pre-staged secrets are already in place from Plan 13-02 (jwt-secret, mongodb-uri, github-app). Phase 14 Plan 14-03 adds the 4th (github-oauth-enc-key) and wires Secrets Manager env-var refs on App Runner's `imageConfiguration.environmentVariables` / `environmentSecrets`.

## Worktree

Branch: `worktree-agent-a1ec940afc36e1843`
Spawn-time toplevel: an agent worktree

Note: worktree was based on commit `4271799` (older than `main` HEAD); merged `main` (which contains Phase 13 Plans 13-01 and 13-02) into the worktree branch before executing T04-1 — required to obtain `infra/` scaffold + `FoundationStack`. No conflicts; clean fast-forward.

## Self-Check: PASSED

Files exist (verified via `ls`):
- `infra/lib/stacks/app-stack.ts` (197 LOC) — worktree path confirmed
- `infra/bin/infra.ts` (modified) — worktree path confirmed
- `infra/cdk.out/TeamSync-foundation.template.json` (gitignored)
- `infra/cdk.out/TeamSync-app.template.json` (gitignored)

Commits exist (verified via `git log --oneline`):
- `77fa7c5`, `26e945f`, `95ad3be`, `8bf5562`, `bea4349`, `4370658`, `0955c29`

Worktree-local `npm run typecheck` → exit 0
Worktree-local `npm run synth` → exit 0, emits 2 stacks (`TeamSync-foundation` + `TeamSync-app`)

---
*Phase: 13-app-runner-cdk-hosting-surface*
*Completed: 2026-05-24*
