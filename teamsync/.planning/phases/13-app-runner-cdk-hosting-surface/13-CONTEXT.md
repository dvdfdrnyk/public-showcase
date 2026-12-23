# Phase 13: App Runner CDK + Hosting Surface - Context

**Gathered:** 2026-05-21
**Status:** Plans drafted; **revised post-plan-check on 2026-05-21** — see revision block below.

---

<post_plan_check_revision>

## POST-PLAN-CHECK REVISION (2026-05-21)

Independent plan-check (`13-PLAN-CHECK-2026-05-21.md`) verdict: PASS-WITH-NOTES with 1 BLOCKER (1 HIGH / 4 MED / 4 LOW). User walkthrough locked the IAM-scope decision. Phase 14 (downstream consumer) is already revised on origin/main; its narrow-grant addition is locked.

### D-NEW-13-A: AppRunnerInstanceRole IAM scope — narrow grants, each phase grants what it stages (resolves BLOCKER H-1)

Original Plan 13-02 task 02-6 granted `secretsmanager:GetSecretValue` on `arn:aws:secretsmanager:us-east-1:<aws-account-id>:secret:teamsync/*` — wildcard over the namespace. Phase 14 SEC-02 mandates "exactly those specific ARNs — never the broader `teamsync/*` namespace or Secrets Manager wildcard." Walkthrough decision: **each phase grants only the secrets it stages.**

**Plan 13-02 T02-6 update:**

Replace the wildcard grant with 3 narrow grants for the secrets pre-staged by session 2026-05-20 (these are Phase 13's domain because they exist BEFORE this phase runs):

```typescript
const PRE_STAGED_SECRETS = [
  { name: 'teamsync/jwt-secret', arn_suffix: '<suffix>' },
  { name: 'teamsync/mongodb-uri', arn_suffix: '<suffix>' },
  { name: 'teamsync/github-app', arn_suffix: '<suffix>' },
];

for (const { name, arn_suffix } of PRE_STAGED_SECRETS) {
  this.instanceRole.addToPolicy(new iam.PolicyStatement({
    sid: `GetSecret${pascalCase(name.replace('teamsync/', ''))}`,  // e.g., GetSecretJwtSecret, GetSecretMongodbUri, GetSecretGithubApp
    actions: ['secretsmanager:GetSecretValue'],
    resources: [
      `arn:aws:secretsmanager:${config.region}:${this.account}:secret:${name}-${arn_suffix}`,
    ],
  }));
}
```

**sid naming convention:** `GetSecret{PascalCaseName}` — e.g., `GetSecretJwtSecret`, `GetSecretMongodbUri`, `GetSecretGithubApp`. Phase 14 follows the same convention with `GetSecretGithubOauthEncKey` (locked in revised Plan 14-03). This means the count-4-sids assertion at deploy time can pattern-match `GetSecret*` reliably.

**Source of truth for ARN suffixes:** `.planning/HANDOFF.json staged_secrets_v2_0_pre_flight[]` — read these at plan time. The 4th secret (`teamsync/github-oauth-enc-key`) is staged DURING Phase 14 T01-7 and granted in Plan 14-03 T03-2 (not here).

**Acceptance criterion update:**
- `grep -q "secret:teamsync/jwt-secret-<suffix>" infra/lib/stacks/foundation.ts` exits 0
- `grep -q "secret:teamsync/mongodb-uri-<suffix>" infra/lib/stacks/foundation.ts` exits 0
- `grep -q "secret:teamsync/github-app-<suffix>" infra/lib/stacks/foundation.ts` exits 0
- `grep -q "secret:teamsync/\\*" infra/lib/stacks/foundation.ts` exits 1 (NO wildcard)
- `cdk synth TeamSync-foundation 2>&1 | grep -c "GetSecret"` returns exactly 3 (Phase 13's grants; Phase 14 adds the 4th in `TeamSync-app` stack)

**Net architecture:** 4 narrow grants total across `AppRunnerInstanceRole`. App Runner can start on first deploy (3 pre-staged secrets readable). Phase 14 ADDS 1 grant for `teamsync/github-oauth-enc-key`. No wildcards anywhere.

### M-1: First `cdk deploy TeamSync-app` CREATE_FAILED — promote to explicit task

Plan 13-05 currently buries the first-deploy chicken-and-egg in runbook prose (Step 2.1). The plan-check flagged that the runbook doesn't structurally encode the dependency: operator can skip Option A (pre-push placeholder image) and the CDK deploy will fail.

**Plan 13-05 update — split RUNBOOK Step 2 into an explicit task:**
- New T05-NEW: "Pre-push placeholder Docker image to ECR before TeamSync-app stack deploy."
- Sub-steps documented as ACCEPTANCE-GATED operator action: build a no-op nginx-ish placeholder image; `docker push` to the ECR repo created by `TeamSync-foundation`; THEN proceed to `cdk deploy TeamSync-app`. If skipped, `cdk deploy TeamSync-app` will return CREATE_FAILED.
- Alternative documented in plan: ship a no-op placeholder image via CDK custom resource in `TeamSync-foundation` (defers to v2.X polish; out of scope for v2.0).

### M-2: Atlas API key role check — automate

Plan 13-05 RUNBOOK Gate 3 says "before cdk deploy TeamSync-foundation" but the check is operator-side prose. Add an automated pre-flight task:

**Plan 13-05 update — new T05-NEW-2 (pre-flight, autonomous: false):**
- Operator runs: `curl -u "${ATLAS_PUBLIC_KEY}:${ATLAS_PRIVATE_KEY}" --digest "https://cloud.mongodb.com/api/atlas/v1.0/groups/${ATLAS_PROJECT_ID}" | jq '.roleAssignments'`
- Acceptance: at least one role in the list is `GROUP_DATA_ACCESS_ADMIN` (or higher) — required by `cdk deploy TeamSync-foundation` to create the `teamsync-app` Atlas DB user via the alpha CDK CustomResource.
- If the role is missing, operator upgrades the key role in Atlas UI; THEN proceeds. Without the check, foundation deploy fails mid-stack (partial ECR + ACM + IAM + SNS + alarms left behind).

### Task type `execute` — confirm

Plan-check flagged `type="execute"` on all 30 tasks as non-standard (gates expect `auto`, `checkpoint:*`, `tdd`). The gsd-planner revision should verify: does the project's gsd config alias `execute` → `auto`? If not, rename all 30 task `type` attributes to `auto` (or `checkpoint:*` for the AWS-touching tasks — specifically 04-7 and 02-10 which run `cdk diff` against live AWS — those should be `checkpoint:cdk-diff`).

### Other findings — fold during execution

- **L-1 billing math:** Anchor stays at $50/mo per CONTEXT D-08 ("mid-high anchor"). Runbook adds a note that 5 info-tier alarms may fire in the first 90 days as burn-rate curve develops; acceptable.
- **L-2 tag glob:** Accepted as low-risk; v2.0.* matches `v2.0X` theoretically but no realistic exploitation.
- **L-3 CNAME paste count:** RUNBOOK Step 2.2 updated to "4 records total (1 alias CNAME + 3 ACM validation CNAMEs)."
- **L-4 `/api/health` discrepancy:** Plan 13-04 stays as-is (does NOT modify). Tracked at `.planning/todos/pending/2026-05-21-v21-health-endpoint-db-aware.md` (already logged; closes early per Phase 15 D-12).

</post_plan_check_revision>

---

<domain>
## Phase Boundary

Phase 13 is the entry point of the PC-02 track (parallel with PC-01 Phase 10). It establishes the AWS hosting surface for team-sync via CDK infrastructure-as-code:

1. **App Runner service** in account `<aws-account-name>` (<aws-account-id>), region `us-east-1`, profile `<aws-profile>`, behind `https://teamsync.example.com`. Single locked-down instance (`min=1/max=1`) ensures node-cron jobs fire reliably.

2. **ECR private repo** (`TeamSync-app`) for the team-sync container image, fed by GitHub Actions on tagged-release pushes.

3. **ACM TLS certificate** in us-east-1 covering `teamsync.example.com`, auto-renewed by ACM.

4. **MongoDB Atlas networking** — Atlas IP allowlist set to `0.0.0.0/0` (Path 1 per C-02); a scoped DB user (`teamsync-app`) is created for the App Runner connection (least-privilege; CRUD on `<atlas-cluster>` DB only).

5. **CDK stack structure** is the foundation for Phases 14 (SES + Secrets) and 15 (Observability + Cutover) — those phases extend the same `infra/` tree without restructuring it.

**In scope (for Phase 13 specifically):** `infra/` directory scaffold with CDK; `TeamSync-foundation` stack (ECR + ACM + scoped Atlas DB user + IAM roles); `TeamSync-app` stack (App Runner service config); GitHub Actions deploy workflow with OIDC role assumption; CloudWatch billing alarms (8 tier thresholds) and per-service cost alarms; DNS validation flow (App Runner custom domain → GoDaddy CNAME copy/paste); production hostname `teamsync.example.com`.

**Out of scope (Phase 13 specifically):** SES SDK email migration (Phase 14 MAIL-01..03); Secrets Manager wiring on the App Runner role (Phase 14 SEC-01..03); CloudWatch scheduler metric filter + SNS alarms (Phase 15 OBS-01..04); the actual Docker-to-AppRunner cutover with parallel-run window (Phase 15 HOST-05 + OPS-01..03); auto-synopsis graceful fallback verification (Phase 15 OPS-02).

</domain>

<decisions>
## Implementation Decisions

### CDK Stack Location + Composition (Area #1)

- **D-01: `infra/` directory at project root** (parallel to `code/`, matching Standard Card's `23-street/infra/` layout). Structure:
  ```
  team-sync/
  ├── code/                       # existing app
  ├── infra/                      # NEW
  │   ├── bin/infra.ts            # CDK app entry
  │   ├── lib/
  │   │   ├── stacks/
  │   │   │   ├── foundation-stack.ts
  │   │   │   └── app-stack.ts
  │   │   └── config/
  │   │       └── environments.ts # account/region/domain constants
  │   ├── package.json            # CDK-only deps (aws-cdk-lib, constructs)
  │   ├── tsconfig.json
  │   └── cdk.json
  ├── docker-compose.yml          # v1 DR fallback (retained)
  └── ...
  ```
  CDK deps stay isolated from app deps. App code stays in `code/`.

- **D-02: Two-stack composition** (NOT single-stack, NOT three-stack split):
  - **`TeamSync-foundation`** — rare-change infrastructure: ECR repo (`TeamSync-app`), ACM cert for `teamsync.example.com`, scoped Atlas DB user `teamsync-app` (created via Atlas CDK provider or custom Lambda backed by the pre-staged Atlas API key), IAM roles (`TeamSync-AppRunnerInstanceRole`, `TeamSync-AppRunnerAccessRole`, `TeamSync-GHActionsDeployRole`), CloudWatch billing alarm topic.
  - **`TeamSync-app`** — frequent-redeploy compute: App Runner service `TeamSync-app` configured with `ImageRepository` pointing at ECR `:latest` tag, `AutoDeploymentsEnabled = true`, `min=1/max=1`, port 3000, health check `/api/health`, custom domain `teamsync.example.com`.
  - **Cross-stack refs:** `TeamSync-app` imports ECR repo ARN, ACM cert ARN, instance-role ARN from `TeamSync-foundation` via CloudFormation Outputs/SSM. CDK does this idiomatically via stack-to-stack ref props.
  - **Rationale:** Foundation updates rarely (ACM auto-renews itself; IAM roles change on major refactors); App updates frequently (every v2.0.x tag). Splitting reduces blast radius of routine deploys.

### Build + Deploy Pipeline (Area #2)

- **D-03: GitHub Actions workflow with OIDC role assumption.** New file `.github/workflows/deploy.yml`:
  - Trigger: push of a tag matching `v2.0.*` (regex `'v2.0.*'`), NOT every push to main.
  - Auth: GitHub OIDC → assume IAM role `TeamSync-GHActionsDeployRole` (no long-lived AWS keys in GH secrets; OIDC trust policy scoped to `repo:example-org/team-sync:ref:refs/tags/v2.0.*`).
  - Build: `docker buildx build code/Dockerfile -t ${ECR_URI}:${{ github.sha }} -t ${ECR_URI}:latest --platform linux/amd64`.
  - Push: ECR login via `aws-actions/amazon-ecr-login`, then `docker push` both tags.
  - Deploy: App Runner picks up `:latest` automatically via `AutoDeploymentsEnabled = true`. No explicit "deploy" step in the workflow — App Runner polls ECR + redeploys.
  - Health-check rollback: App Runner's built-in behavior — if `/api/health` doesn't return 200 within startup grace period (default 60s), App Runner reverts to previous image. No code change needed.

- **D-04: Tag-only deploy for v2.0; manual approval gate is v2.1+ trigger.** Per user direction: "commits should not run the risk of breaking the app." Every release requires explicit `git tag v2.0.X && git push --tags`. Trade-off accepted: slower iteration cadence; higher deploy ceremony. v2.1+ trigger to introduce GitHub Environment with required reviewer once team grows beyond solo dev.

- **D-05: ECR image tagging convention.** Each release pushes two tags to `${ECR_URI}`:
  - `${commit_sha}` (immutable history pointer)
  - `latest` (App Runner's auto-deploy source)
  Plus the `v2.0.X` semantic tag for human reference. The `:latest` tag is what App Runner watches. Rollback flow: re-tag a prior `${commit_sha}` as `:latest` in ECR (one-line AWS CLI command); App Runner re-pulls.

- **D-06: OIDC trust policy scoping.** The `TeamSync-GHActionsDeployRole` trust policy's `Condition.StringLike.token.actions.githubusercontent.com:sub` is scoped to `repo:example-org/team-sync:ref:refs/tags/v2.0.*` so only tag-push events on this repo can assume the role. Combined with the `v2.0.*` workflow filter, this gives defense-in-depth against compromise of GH actions on other branches/repos.

### App Runner Instance Scaling + Cost Monitoring (Area #4)

- **D-07: `min=1, max=1` always-on instance.** Cron jobs are the deciding factor — `min=0` (scale-to-zero) would miss daily firings if no HTTP traffic at scheduled time (midnight `runResetToday`, ~6am `runMorningDigest`, nightly `runAutoDetect`). Trade-off: ~$25-50/mo always-on cost vs missed cron firings + ~30s cold start. Per C-10 (cost accepted), $25-50/mo is in scope. Per C-01, pin to 1.

- **D-08: 8-tier billing alarm strategy** (multi-threshold visibility per user direction). Expected monthly target: $50/mo (mid-high anchor of the C-10 $25-50/mo accepted range; conservative). CloudWatch alarms on `AWS/Billing EstimatedCharges` for account <aws-account-id>, total spend metric (sum of all services), thresholds:
  - **Under-budget milestones (informational; routed to a `cost-info` SNS topic that just logs):**
    - 50% of target = $25 → "running lean, expected"
    - 75% of target = $37.50 → "tracking to expected"
    - 90% of target = $45 → "approaching expected"
    - 95% of target = $47.50 → "essentially at expected"
    - 100% of target = $50 → "at expected"
  - **Over-budget escalation (routed to a `cost-warn` SNS topic with email subscription):**
    - 110% = $55 → "10% over — review usage"
    - 125% = $62.50 → "25% over — investigate"
    - 150% = $75 → "50% over — significant overage, take action"
  - **Implementation note:** The actual `$50` target anchor is a Phase 13 plan-phase parameter — researcher should confirm against observed App Runner pricing at the time of deploy (App Runner pricing has small variations). If observed steady-state is materially different from $50/mo, adjust the absolute dollar values; the 8-tier structure stays.

- **D-09: Per-service cost alarms** (App Runner, ECR, SES) in addition to the total-spend tiers. Each service gets a single threshold alarm at 150% of its expected share (App Runner ~$35/mo expected → alarm at $50; ECR ~$2/mo → alarm at $5; SES ~$1/mo → alarm at $5). Catches per-service spikes that get diluted in the total. SES alarm is configured here but only fires after Phase 14 ships SES.

- **D-10: Billing-alarm enablement prereq is already in place.** Per HANDOFF, the team-sync account was created with `IamUserAccessToBilling=ALLOW`, so non-root IAM identities (including the `<idc-user>` IdC user via `<permission-set>`) can read billing data + create CloudWatch billing alarms. NO root-user action needed for Phase 13.

### Claude's Discretion (defaults locked without discussion)

- **D-11: Atlas IP allowlist toggle is MANUAL at deploy time** (not programmatic via CDK custom resource calling Atlas API). Operator opens Atlas Network Access UI, adds `0.0.0.0/0` (with comment "App Runner v2.0 — Path 1 per C-02"), verifies it took effect. Captured as Phase 13 deploy-step runbook entry. Programmatic Atlas-side resource flagged as v2.X polish trigger (the Atlas API key for Project Network Access Manager IS pre-staged per HANDOFF, so the upgrade path is unobstructed).

- **D-12: ACM cert + DNS validation flow uses App Runner's custom-domain auto-validation.** Flow:
  1. CDK creates ACM cert request for `teamsync.example.com` (in `TeamSync-foundation` stack).
  2. ACM returns a DNS validation CNAME record (something like `_xxxxx.teamsync.example.com → _yyyyy.acm-validations.aws.`).
  3. Operator manually copy/pastes the CNAME into GoDaddy DNS (one-time per cert; ACM auto-renews after that without re-validation as long as the CNAME stays).
  4. ACM issues the cert (~5-30 min after CNAME propagates).
  5. App Runner custom-domain `teamsync.example.com` is associated with the cert and returns another CNAME (`teamsync.example.com → xxxx.awsapprunner.com`) that the operator copy/pastes into GoDaddy.
  6. App Runner verifies the domain (~1-5 min) and starts serving traffic.
  Pure manual DNS steps (steps 3 + 5) are captured as runbook entries in the Phase 13 plan; deferring Route 53 migration to its triggered TODO is consistent with this manual-DNS posture.

- **D-13: Health-check + readiness config.** App Runner health-check:
  - Protocol: HTTP
  - Path: `/api/health` (existing v1 endpoint; returns 200 with `{ ok: true }` when DB connection is live; returns 503 if Mongoose is disconnected)
  - Port: 3000 (matches Dockerfile `ENV PORT=3000`)
  - Interval: 10 seconds
  - Timeout: 5 seconds
  - Healthy threshold: 1 consecutive success
  - Unhealthy threshold: 3 consecutive failures
  - On unhealthy: App Runner restarts instance + auto-rolls-back to prior image if startup health-checks fail.

- **D-14: ECR image scanning.** ECR repo `TeamSync-app` has `ImageScanningConfiguration.ScanOnPush = true` (uses ECR's basic scanning, free). Scan results inspected via AWS CLI / console; no auto-rejection of vulnerable images in v2.0 (vulnerability-gate is a v2.X CISO review pass item — same wave as branch protection enforcement). Captured in CONTEXT.md Deferred Ideas.

- **D-15: IAM roles summary** (defined in `TeamSync-foundation`):
  - `TeamSync-AppRunnerInstanceRole` — assumed by App Runner instance at runtime; grants Secrets Manager read on `teamsync/*` (Phase 14 SEC-02 scope), CloudWatch Logs write, SES send (Phase 14 MAIL-01 scope).
  - `TeamSync-AppRunnerAccessRole` — assumed by App Runner control plane to pull from ECR.
  - `TeamSync-GHActionsDeployRole` — assumed by GitHub Actions via OIDC; grants ECR push to `TeamSync-app` only; trust policy scoped to `repo:example-org/team-sync:ref:refs/tags/v2.0.*`.
  Phase 14 extends `TeamSync-AppRunnerInstanceRole` with specific Secrets Manager ARN grants; no new roles needed there.

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### v2 Scope + Locked Decisions
- `.planning/research/V2-SCOPING-REGISTRY.md` § "PC-02 — AWS hosting migration" (lines 894–940) — 7 locked decisions + cross-references to constraints
- `.planning/research/V2-SCOPING-REGISTRY.md` § "Constraints Summary" — C-01 (cron concurrency), C-02 (Atlas networking), C-05 (SCP inheritance), C-08 (resource naming), C-09 (scheduler observability), C-10 (cost accepted), C-11 (cutover from local Docker), C-12 (Electron future compat)
- `.planning/research/V2-SCOPING-REGISTRY.md` § "v2.0 manifest" (lines 1544–1559) — v2.0 PC-02 cuts (no additional env tiers, no multi-region)
- `.planning/HANDOFF.json` `critical_identifiers_for_v2_buildout.aws` — account <aws-account-id>, profile `<aws-profile>`, deploy region us-east-1, Tools OU id, mgmt account id

### Pre-flight Receipts
- `.planning/HANDOFF.json` `completed_in_pre_flight_session_2026_05_20.team_sync_tasks_completed` — TS-1..TS-13 receipts (account creation, CDK bootstrap, IdC permission set, profile, GitHub App, Atlas, GoDaddy verify, Secrets Manager pre-stage)
- `.planning/HANDOFF.json` `cross_project_dependencies.standard_card_phase_2_5_status` — Standard Card side of cross-repo coordination (Tools OU live, IdC assignment landed; no further coordination needed)

### v2.0 Requirements
- `.planning/REQUIREMENTS.md` § "PC-02 — AWS App Runner Hosting" → HOST-01..04 + NET-01..04 (Phase 13's 8 requirements)
- `.planning/REQUIREMENTS.md` § "Out of Scope" rows for: multi-region, additional env tiers, App Runner VPC connector (C-02 v2.3+), EventBridge cron migration (C-01/C-09 v2.3+)

### v1 Assets Phase 13 Builds On
- `code/Dockerfile` — multi-stage Node 20 Alpine → standalone Next.js + esbuild-compiled server.js → port 3000 → runs as `nextjs` user. **Production-ready container artifact for App Runner with no v1 changes required.**
- `code/src/app/api/health/route.ts` — `/api/health` endpoint (App Runner health-check probe target)
- `code/server.ts` — custom Next.js server entry; node-cron scheduler boots here (Phase 13 must preserve this entrypoint via `CMD ["node", "server.js"]` in Dockerfile)
- `docker-compose.yml` (project root) — v1 local-dev hosting (retained as DR fallback per HOST-05; Phase 13 must NOT delete or break this)
- `code/.dockerignore` — keep node_modules out of build context

### Cross-Phase Prereqs (Carried Forward)
- **From Phase 10:** `teamsync/github-oauth-enc-key` secret needs staging during Phase 14 SEC-01 (NOT Phase 13; mentioning here only so plan-phase researcher cross-checks Phase 14's secrets list)

### Codebase Maps
- `.planning/codebase/tech.md` — Tech stack overview (Node 20, Next.js 16, Mongoose, esbuild)
- `.planning/codebase/arch.md` — Architecture map (CRON scheduler, API routes structure)
- `.planning/codebase/quality.md` — Conventions, testing patterns

### AWS CDK + App Runner Reference (for researcher to look up)
- AWS CDK App Runner construct (L2): `https://docs.aws.amazon.com/cdk/api/v2/docs/aws-cdk-lib.aws_apprunner-readme.html`
- App Runner pricing: `https://aws.amazon.com/apprunner/pricing/` (confirm $25-50/mo target anchor)
- App Runner custom domain DNS flow: `https://docs.aws.amazon.com/apprunner/latest/dg/manage-custom-domains.html`
- ACM DNS validation: `https://docs.aws.amazon.com/acm/latest/userguide/dns-validation.html`
- GitHub OIDC trust policy for AWS: `https://docs.github.com/en/actions/deployment/security-hardening-your-deployments/configuring-openid-connect-in-amazon-web-services`
- MongoDB Atlas CDK provider: `https://github.com/mongodb/awscdk-resources-mongodbatlas` (for D-02 scoped DB user creation)

### Standard Card Pattern Reference
- `23-street/infra/` (sibling repo) — `lib/stacks/*.ts` + `bin/infra.ts` + `lib/config/environments.ts` layout used as the model for D-01

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets

- **`code/Dockerfile`** — already production-ready for App Runner. No changes required. App Runner pulls the resulting image from ECR; no `docker-compose.yml` semantics needed in production (the compose file is retained ONLY as local DR fallback per HOST-05).

- **`code/src/app/api/health/route.ts`** — `/api/health` endpoint exists from v1. Phase 13 uses it as the App Runner health-check probe path. NO code change needed unless plan-phase research surfaces a need to enrich the response (e.g., include git sha for deploy verification).

- **`code/server.ts`** — boots node-cron scheduler at startup (per v1 Phase 7). Phase 13's App Runner config must keep this entrypoint live (`CMD ["node", "server.js"]` in Dockerfile already does this).

- **`.env.example`** (v1 file) — documents the 11 env vars team-sync needs. Phase 13 wires these as App Runner runtime env vars, EXCEPT secrets which are pulled from Secrets Manager (Phase 14 SEC-01 scope). Phase 13 wires the non-secret env vars only: `NODE_ENV=production`, `PORT=3000`, `HOSTNAME=0.0.0.0`, `CRON_*` time vars from C-09, etc.

### Established Patterns

- **AWS CDK in TypeScript** (matches Standard Card's `23-street/infra/` codebase). Use `aws-cdk-lib` v2.x + `constructs`. CDK app structure: `bin/infra.ts` instantiates Stacks; `lib/stacks/*.ts` defines them.

- **Environment-config object** (matches `23-street/infra/lib/config/environments.ts` pattern). `infra/lib/config/environments.ts` will export `{ account: '<aws-account-id>', region: 'us-east-1', domain: 'teamsync.example.com', target_monthly_budget_usd: 50 }`.

- **Resource naming `TeamSync-*` prefix** per C-08. Apply uniformly: `TeamSync-app` (ECR repo + App Runner service), `TeamSync-AppRunnerInstanceRole`, `TeamSync-GHActionsDeployRole`, `TeamSync-foundation` (CFN stack), `TeamSync-app` (CFN stack), `TeamSync-BillingAlarm-50pct`, etc.

### Integration Points

- **GitHub Actions workflow file location** — `.github/workflows/deploy.yml` at REPO ROOT (NOT inside `code/` or `infra/`). GitHub Actions expects workflows at `.github/workflows/`. Workflow checks out the repo, then `cd code` for Docker build, but the workflow file itself lives at root.

- **CDK output → GitHub Actions secrets** — `TeamSync-foundation` stack exports `EcrRepoUri` + `EcrRepoArn` as CloudFormation Outputs. The GH Actions workflow reads these via `aws cloudformation describe-stacks` at runtime (no manual secret config required after first deploy).

- **App Runner → MongoDB Atlas** — connection via the pre-staged `teamsync/mongodb-uri` secret in Secrets Manager (Phase 14 SEC-01 wires this into App Runner's runtime env via SecretsManager-backed env var). Phase 13 creates the scoped DB user `teamsync-app` against the Atlas project but does NOT wire the secret yet (Phase 14's responsibility). However, the Atlas user creation + permissions live in `TeamSync-foundation` since it's foundational identity, not app-deploy concern.

- **Secrets Manager bridge** — Phase 13's `TeamSync-AppRunnerInstanceRole` grants `secretsmanager:GetSecretValue` on `arn:aws:secretsmanager:us-east-1:<aws-account-id>:secret:teamsync/*`. Phase 14 wires individual secrets (`teamsync/jwt-secret`, `teamsync/mongodb-uri`, `teamsync/github-app`) as App Runner runtime env vars. The IAM grant happens in Phase 13; the env-var binding happens in Phase 14. This split avoids Phase 14 needing to mutate the IAM role.

</code_context>

<specifics>
## Specific Ideas

- **User-stated direction on deploy safety:** "commits should not run the risk of breaking the app" — captured in D-04. Tag-only deploys for v2.0; manual approval gate (D-04 deferred upgrade) when team grows. Trade-off acknowledged: slower iteration cadence in exchange for safety.

- **User-stated direction on cost visibility:** Multi-tier billing alarm strategy with 8 thresholds at 50/75/90/95/100% under + 110/125/150% over the $50/mo target. Reflects preference for granular financial control from day 1; not a typical "single alarm" pattern. Captured in D-08.

- **The `$50/mo` target anchor needs final confirmation at plan-phase.** App Runner pricing has minor regional/configuration variations. Researcher should look up current pricing and adjust the absolute dollar values (the 8-tier structure stays). If observed steady-state lands closer to $30/mo or $60/mo, all 8 thresholds shift proportionally.

- **Two-stack split (foundation + app) is the middle-ground.** User picked this over single-stack (simpler but bigger blast radius) and three-stack (cleaner but overkill for v2.0 scope). Phases 14 + 15 should extend these two stacks (NOT introduce a third) — Phase 14 adds Secrets Manager references + SES IAM grants into `TeamSync-foundation`; Phase 15 adds CloudWatch Logs metric filter + scheduler SNS alarm into `TeamSync-app`.

</specifics>

<deferred>
## Deferred Ideas

### v2.1+ upgrade triggers
- **Manual approval gate for deploys** (option 3 from D-04 discussion) — introduce GitHub Environment with required reviewer when team grows beyond solo dev. Avoids friction in v2.0 cutover; appropriate when multi-person review is meaningful.

- **Programmatic Atlas IP allowlist via CDK custom resource** (deferred from D-11). Atlas API key is already staged for this; just the implementation is deferred polish. Trigger: when manual Atlas console changes become a recurring chore.

### v2.X upgrade triggers (paired with CISO review pass)
- **ECR vulnerability gate** (deferred from D-14). Add vulnerability scanning result gate that auto-rejects high-severity image pushes. Same v2.X CISO review wave as Phase 10's branch-protection enforcement.

- **App Runner VPC connector + NAT for static egress IP** (C-02 v2.3+ trigger). Replaces Atlas 0.0.0.0/0 allowlist with App-Runner-NAT-IP-only allowlist. ~$60/mo PrivateLink alternative also captured in C-02. Trigger: audit/compliance posture requires it.

- **EventBridge cron migration** (C-01/C-09 v2.3+ trigger). Replace node-cron in-process scheduler with EventBridge rules → App Runner endpoint invocations. Eliminates the cron-concurrency constraint that forces `min=max=1` today; enables horizontal scale. Combined with C-09 native AWS scheduler observability.

### Cross-phase prereqs (for downstream phases)
- **Phase 14 SEC-01:** needs to stage `teamsync/github-oauth-enc-key` secret (carry-forward from Phase 10 D-19). NOT a Phase 13 responsibility.
- **Phase 15 OBS-02:** CloudWatch Logs metric filter on `[scheduler] Firing X` pattern + SNS alarm if absent ≥25hr. Phase 13's SNS topic for billing alarms is independent of Phase 15's scheduler alarm topic — DO NOT consolidate them (different escalation paths, different audiences).

### Reviewed Todos (not folded)
None — none of the 18 pending todos had `resolves_phase: 13`. The 3 todos linked to v2.0 phases all went to Phase 11 or Phase 15.

</deferred>

---

*Phase: 13-App Runner CDK + Hosting Surface*
*Context gathered: 2026-05-21*
