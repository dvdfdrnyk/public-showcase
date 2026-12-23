# Plan 02-10 Task 7 — Pre-deploy Infrastructure State + Findings

**Authored:** 2026-05-17T23:30Z (Sun May 17, 7:30 PM EDT)
**Author:** The developer (the developer) — pre-Task-7 verification before final 5-stack deploy
**Purpose:** capture the live AWS infrastructure state across all 3 accounts at the moment of Task 7 preparation, including the surprise finding that the prior CloudShell-as-root deploy never actually executed. Resume guide for any future session that picks up Task 7.

---

## Headline finding: prior CloudShell deploy never executed

**All 12 `23-street-{staging,production}-*` stacks are stuck in `REVIEW_IN_PROGRESS`** state from 2026-05-09 — meaning the CloudShell-as-root `cdk deploy` from Plans 02-01..02-04 created CloudFormation change sets but **never executed them**. Zero workload resources exist in either staging or production. The "Plan 02-07 cdk diff showed 8 cosmetic drift items" claim in `.continue-here.md` was based on a planning misread of CFN state; what looked like deployed-with-drift was actually `REVIEW_IN_PROGRESS` placeholder stacks.

**This changes the Task 7 plan materially:**
- Task 7 is now **fresh creates of 5 stacks × 2 environments = 10 deploys**, not drift reconciliations
- EKS will create the cluster from scratch (~30 min per env)
- Realistic Task 7 elapsed: **2-2.5 hours** (up from the original "60-90 min for drift reconciliation" estimate)
- More surface area for SCP-deny surprises, but cleaner audit story (fresh creates produce clean CloudTrail event chains rooted in the new SSO + bootstrap-role posture)

**CDK behavior verified:** `cdk deploy` correctly overwrites the `REVIEW_IN_PROGRESS` placeholder by creating a new change set and executing it. No manual cleanup of zombie stacks needed. Confirmed via `23-street-staging-Security` deploy 2026-05-17T23:24:01Z — overwrote zombie placeholder in 26 sec.

---

## Live infrastructure status — pre-Task-7 snapshot

### mgmt (111111111111) — substrate is healthy

| Check | Result |
|---|---|
| `Standard-mgmt-Org` stack | `UPDATE_COMPLETE` (last update 2026-05-11T19:59Z) |
| `Standard-mgmt-Logging` stack | `UPDATE_COMPLETE` (last update 2026-05-11T21:35Z) |
| `Standard-mgmt-Iam` stack | `UPDATE_COMPLETE` (last update 2026-05-15T00:53Z post Task #7 C-full import + reconcile) |
| `temp-dev-admin` IAM user | EXISTS (target of Task 6 destructive deletion) |
| SCP `p-example2` `StandardDenyNonUsEast1` | `Effect: Deny` ✅ exemption clause present |
| SCP `p-example1` `StandardDenyIamUserCreationInWorkloads` | `Effect: Deny` ✅ exemption clause present |
| SCP `p-example3` `StandardDenyRootExceptBilling` | `Effect: Deny` ✅ exemption clause present |
| `StandardSCPEnforcer` IdC permission set | 2 inline-policy statements (7 write actions + Describe*/List* read for console nav) ✅ |
| `StandardCrossAccountAuditRole` | EXISTS (created 2026-05-11T21:33Z) |
| `StandardCloudTrailServiceRole` | EXISTS (created 2026-05-11T21:33Z) |
| `standard-orgtrail` CloudTrail | `IsLogging: True`, latest delivery ~minutes-fresh |

### staging (222222222222) — clean, ready for fresh creates

| Check | Result |
|---|---|
| `CDKToolkit` (CDK bootstrap) | `UPDATE_COMPLETE` `BootstrapVersion=32` (current; no re-bootstrap needed) |
| `23-street-staging-Security` | **`CREATE_COMPLETE`** (deployed 2026-05-17T23:24:01Z as Task 5 canary; 26-sec deploy through new SSO + bootstrap-role chain) |
| `23-street-staging-Vpc` | `REVIEW_IN_PROGRESS` zombie (CDK will overwrite) |
| `23-street-staging-Database` | `REVIEW_IN_PROGRESS` zombie |
| `23-street-staging-Monitoring` | `REVIEW_IN_PROGRESS` zombie |
| `23-street-staging-Eks` | `REVIEW_IN_PROGRESS` zombie |
| `23-street-staging-Pipeline` | `REVIEW_IN_PROGRESS` zombie |
| AWS Config recorder | `recording: True`, `lastStatus: SUCCESS` |
| Config rule `iam-policy-no-statements-with-admin-access` | `ACTIVE` |
| SCPs attached (direct account attach, not via OU) | All 3 `StandardDeny*` + `FullAWSAccess` (AWS-managed default) |
| KMS aliases `alias/23-street/staging/*` | 1 (created by Task 5 SecurityStack — `master-key`, `arn:aws:kms:us-east-1:222222222222:key/00000000-0000-0000-0000-00000000000b`) |

### production (333333333333) — same posture, Security still pending deploy

| Check | Result |
|---|---|
| `CDKToolkit` (CDK bootstrap) | `UPDATE_COMPLETE` `BootstrapVersion=32` (current) |
| `23-street-production-Security` | `REVIEW_IN_PROGRESS` (pre-deploy — Task 5 production canary not yet executed) |
| `23-street-production-Vpc` | `REVIEW_IN_PROGRESS` zombie |
| `23-street-production-Database` | `REVIEW_IN_PROGRESS` zombie |
| `23-street-production-Monitoring` | `REVIEW_IN_PROGRESS` zombie |
| `23-street-production-Eks` | `REVIEW_IN_PROGRESS` zombie |
| `23-street-production-Pipeline` | `REVIEW_IN_PROGRESS` zombie |
| AWS Config recorder | `recording: True`, `lastStatus: SUCCESS` |
| Config rule `iam-policy-no-statements-with-admin-access` | `ACTIVE` |
| SCPs attached (direct account attach) | All 3 `StandardDeny*` + `FullAWSAccess` |
| KMS aliases `alias/23-street/production/*` | (none yet — created by Task 5 production deploy) |

---

## Pipeline-stack-specific blockers (NOT BLOCKING Vpc/Database/Monitoring/Eks)

The Pipeline stack has 3 outstanding pre-deploy todos from 2026-04-03 that will cause Pipeline deploy to fail if left unaddressed. None of these affect the other 4 application stacks (Vpc/Database/Monitoring/Eks). Recommended Task 7 split:

**Run tonight (no blockers):**
- `23-street-{staging,production}-Vpc`
- `23-street-{staging,production}-Database`
- `23-street-{staging,production}-Monitoring`
- `23-street-{staging,production}-Eks` (slow — ~30 min per env for cluster create)

**Defer to future session (after addressing blockers):**
- `23-street-{staging,production}-Pipeline`

### Blocker detail

1. **GitHub → CodePipeline CodeStar connection ARN missing**
   - Todo: `.planning/todos/pending/2026-04-03-aws-github-codestar-connection.md`
   - Action: create CodeStar connection in BOTH staging + production AWS accounts; capture both ARNs; update `infra/lib/stacks/pipeline-stack.ts` `connectionArn` per-env wiring
   - Manual console step (CodeStar connections require GitHub OAuth handshake)

2. **GitHub repo placeholder still in environments.ts**
   - Todo: `.planning/todos/pending/2026-04-03-update-github-repo-config.md`
   - Action: replace `your-org/23-street` (placeholder) with the real GitHub org/repo for 23-street in `infra/lib/config/environments.ts`
   - Affects Pipeline source-stage wiring

3. **Pipeline production-approval emails not populated**
   - Todo: `.planning/todos/pending/2026-04-03-pipeline-approval-emails.md`
   - Action: add notification email addresses to the production approval gate in `infra/lib/stacks/pipeline-stack.ts`
   - Without this: production deploys via Pipeline will email no one for manual approval (defeats the approval gate)

4. **AZ availability check (informational, not blocking)**
   - Todo: `.planning/todos/pending/2026-04-03-verify-az-availability.md`
   - Action: verify us-east-1a/b/c availability in both workload accounts. AZ availability is usually fine for new accounts in us-east-1 but worth confirming before Vpc deploy.
   - Quick CLI check: `aws ec2 describe-availability-zones --region us-east-1 --profile standard-{staging,production}-StandardInfraDeploy`

---

## Resume sequence (for future session pickup)

If Task 7 was paused after some subset of stacks deployed:

1. Re-verify SSO sessions (`aws sso login` for all 3 profiles)
2. Run `aws cloudformation list-stacks --stack-status-filter REVIEW_IN_PROGRESS CREATE_COMPLETE UPDATE_COMPLETE --profile <profile>` for each workload account to see which 23-street-* stacks have deployed vs. remain
3. For each remaining stack, in order (Vpc → Database → Monitoring → Eks → Pipeline):
   - `cdk diff 23-street-<env>-<stack> --context env=<env> --profile standard-<env>-StandardInfraDeploy` (preview)
   - `cdk deploy 23-street-<env>-<stack> --context env=<env> --profile standard-<env>-StandardInfraDeploy --require-approval never` (deploy)
4. After both envs have all 5 application stacks deployed cleanly:
   - Run Task 6 (delete `temp-dev-admin`)
   - Run Task 8 close-out (write `02-10-SUMMARY.md`, update `STATE.md`, check Phase 2 box in `ROADMAP.md`, close 4 pre-deploy todos, delete `.continue-here.md`)
   - Reconcile `Standard-mgmt-Org` CFN-vs-live drift via `cdk deploy Standard-mgmt-Org` as part of close-out

### Deploy order rationale

- **Vpc first** — no dependencies; creates VPC, subnets, NAT gateways, IGW, route tables
- **Database second** — depends on Vpc + Security (Security done)
- **Monitoring** — independent of Database, can run in parallel logically (in practice run sequential)
- **Eks** — depends on Vpc + Security; slowest stack (~30 min cluster create); start it before Database if you want parallelism, or after if you want sequential simplicity
- **Pipeline last** — depends on Eks (ecrRepository output); also requires the 3 todo-gated config items above

---

## Verified patterns (for future sessions)

### CDK overwrites REVIEW_IN_PROGRESS zombie cleanly
Confirmed via Task 5 staging deploy 2026-05-17T23:24:01Z. The zombie placeholder from 2026-05-09 was overwritten by a new executed change set with no manual cleanup needed. Deploy took 26 sec for the simple KMS-only SecurityStack. Future operators don't need to `delete-stack` the zombies before fresh deploy.

### SCPs attached at account level, not OU level
Both workload accounts have all 3 `StandardDeny*` SCPs attached directly via `aws organizations attach-policy --target-id <account-id>`. This is the pattern Plan 02-08 deployed (D-22-Account-Regional-Namespace). When verifying SCP attachment in future sessions, query by target-id = workload account ID directly, not by OU ID.

### Workload deploys go through SSO → bootstrap-role chain
Each `cdk deploy` from operator workstation:
1. SSO session as `StandardInfraDeploy` (4hr session, MFA at portal sign-in)
2. CDK reads bootstrap version from CDKToolkit stack, looks up `cdk-hnb659fds-deploy-role-<account>-us-east-1`
3. CDK assumes deploy-role via STS, uses it to upload synth assets to S3 + create CFN change set
4. CFN executes change set via `cdk-hnb659fds-cfn-exec-role-<account>-us-east-1` (which has D-16 risk-accepted `AdministratorAccess`)
5. Stack resources created/updated; CloudTrail captures each step
6. Stack reaches terminal state

All 4 chain roles intact in both workload accounts (verified via Task 5 staging deploy). The new IAM posture works end-to-end.

---

*Append-only audit-trail artifact. Future Task 7 sessions can read this for full context. Will be referenced from `02-10-SUMMARY.md` in Task 8 close-out as the "Wave 5 pre-deploy state evidence" artifact.*
