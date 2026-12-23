# team-sync v2.0 — Pre-Deploy Operator Checklist

**Audience:** David (operator running cutover day)
**Purpose:** Single top-to-bottom walkthrough from "7 days out" through "team is using it." Replaces hunting through `STATE.md` + `HANDOFF.json` + `infra/RUNBOOK.md` + `14-FINDINGS.md` + Phase 15 plans on cutover day.
**Estimated total reading time:** 15-20 min
**Estimated total execution time:** ~7 days elapsed (mostly external waits) + ~3-4 hrs of focused operator work on cutover day
**Source of truth precedence:** `git log` + per-phase `FINDINGS.md` / `SUMMARY.md` > `HANDOFF.json` > `STATE.md` frontmatter (snapshots may lag active work)

**Legend:**
- `- [ ]` actionable operator step
- ⚠️ **cannot proceed if this fails** — hard gate
- 🟢 **if green, proceed** — soft gate / confidence check
- 🟡 informational / FYI
- 🔁 rollback breadcrumb at the end of each section

**Cross-references (always absolute paths):**
- `<repo>\.planning\STATE.md` — current snapshot (top frontmatter + 2026-05-25 handoff block)
- `<repo>\.planning\HANDOFF.json` — `deploy_readiness_gates`, `deploy_cutover_sequence`, `critical_identifiers_for_v2_buildout`
- `<repo>\infra\RUNBOOK.md` — Phase 13's 8-section, 420-line operator runbook
- `<repo>\.planning\phases\13-app-runner-cdk-hosting-surface\13-CONTEXT.md` — Phase 13 D-XX decisions
- `<repo>\.planning\phases\14-ses-email-migration-secrets-wiring\14-FINDINGS.md` — Phase 14 build findings + operator-staging step for `teamsync/github-oauth-enc-key`
- `<repo>\.planning\phases\15-observability-operational-cutover\15-09-PLAN.md` — Phase 15 cutover runbook (DNS swap)
- `<repo>\.planning\phases\15-observability-operational-cutover\15-10-PLAN.md` — Phase 15 rollback runbook
- `<repo>\TEAM-HANDOFF.md` — team onboarding doc (post-deploy)

---

## 0. Pre-conditions before starting any step below

🟡 Confirm before you walk this doc:

- [ ] Phase 15 build is complete and on `main` (per `STATE.md`, this is the v2.0 release gate; currently 0/10 plans built as of the last STATE refresh; check `git log --oneline -50` for any `15-XX` SUMMARY commits)
- [ ] Parallel Claude session's Phase 12-04 + 12-06 work has landed OR you've consciously chosen to ship read-only v2.0 and add the editor in v2.0.1 (per `HANDOFF.json` gate_6_phase_12_pc01_closeout_OPTIONAL)
- [ ] AWS workload stacks for account `<aws-account-id>` (<aws-account-name>) are re-verified post-teardown 2026-05-19

If any of these is "no," STOP here. The rest of the checklist assumes these have landed.

---

## 1. Pre-flight (T-7 days)

**Goal:** Kick off external dependencies that have multi-day lead times.
**Time budget:** ~30 min of operator work; the wait clock runs externally for ~5-7 days.

### 1.1 AWS account verification (the long pole)

- [ ] ⚠️ Open AWS Support ticket OR follow the self-service verification flow for `<aws-account-name>` account `<aws-account-id>`. Workload stacks were torn down 2026-05-19; AWS may flag the account for re-verification before allowing redeploy.
- [ ] Track the ticket ID in `.planning/notifications/2026-05-XX-aws-account-verification-filed.md`
- [ ] 🟢 When AWS confirms the account is unblocked: sanity check with

```powershell
aws sts get-caller-identity --profile <aws-profile>
```

  Expect: `"Account": "<aws-account-id>"`. If this returns the wrong account, see `infra/RUNBOOK.md` Gate 1 — DO NOT use the default profile (falls back to legacy `<legacy-iam-user>` IAM user in mgmt account per memory "aws profile always explicit").

### 1.2 Confirm Atlas access

- [ ] Log into https://cloud.mongodb.com/ as the project owner for `team-sync` (project id `<atlas-project-id>`, cluster `<atlas-cluster>`)
- [ ] Confirm you can navigate to **Network Access** and **Database Access** in the project nav (you'll need both on cutover day)
- [ ] 🟢 Confirm the `teamsync-app` DB user does NOT yet exist (it'll be created by CDK during `cdk deploy TeamSync-foundation`). If it already exists from a prior aborted deploy, leave it — the CDK Atlas custom resource will reconcile.

### 1.3 Confirm GoDaddy access

- [ ] Log into GoDaddy → My Products → example.com → DNS Management
- [ ] Confirm you can edit records for the `example.com` zone
- [ ] 🟡 Do NOT change any records yet — this is access-confirmation only

### 1.4 Confirm Phase 14 AWS-side deferrals are still pending

- [ ] Read `.planning\phases\14-ses-email-migration-secrets-wiring\14-FINDINGS.md` § "AWS-side deferrals" — confirm the 6 items there match your mental model:
  1. Stage `teamsync/github-oauth-enc-key` secret (covered in §4 below)
  2. `cdk deploy TeamSync-foundation`
  3. `cdk deploy TeamSync-app`
  4. SES domain verification at GoDaddy (1 TXT + 3 DKIM CNAMEs)
  5. SES Production Access ticket (24-48 hr approval)
  6. Smoke-test send

### 1.5 SES Production Access ticket (file now if possible)

- [ ] ⚠️ SES Production Access approval is 24-48 hr typical and gates the Phase 15 HOST-05 cutover. File the ticket via SES Console as soon as AWS account verification opens (per `14-FINDINGS.md` AWS-side deferral #5).
- [ ] Record ticket ID in `.planning/notifications/2026-05-XX-ses-production-access-filed.md`

🔁 **Rollback breadcrumb for §1:** No infra has been touched yet. If AWS verification stalls, work pauses here indefinitely — no rollback needed.

---

## 2. T-1 day

**Goal:** Last-mile DNS prep + final code-on-main sanity.
**Time budget:** ~20 min.

### 2.1 GoDaddy CNAME TTL drop

- [ ] ⚠️ In GoDaddy DNS Manager, find the existing `teamsync.example.com` CNAME record (whatever it points to today — local host, staging, etc.)
- [ ] Edit TTL → drop to **5 minutes** (300 seconds)
- [ ] Save
- [ ] 🟢 Verify with

```bash
dig +short CNAME teamsync.example.com
```

  The value may not change for ~old TTL window, but new TTL takes effect once old TTL elapses. Rationale: per `HANDOFF.json` gate_5_godaddy_cname_prep, this enables fast rollback during cutover if anything goes sideways.

### 2.2 Confirm GitHub tag-push permissions

- [ ] On https://github.com/example-org/team-sync → Settings → Actions → General → confirm "Workflow permissions" allows the OIDC role assumption (per `13-CONTEXT.md` D-06)
- [ ] Confirm you (your GitHub user) have the **push tags** permission on `example-org/team-sync` — try a dry-run locally:

```powershell
git tag --dry-run v2.0.0-precheck
```

  (This is a local dry-run only; do NOT push it.)

### 2.3 Confirm Phase 15 is on main + tests green

- [ ] Run

```powershell
git log --oneline -50
```

  Expect: at least one Plan 15-XX SUMMARY commit per the 10 plans, plus the merge commit chain. If Phase 15 commits are NOT visible, STOP — Phase 15 is the v2.0 release gate (see `STATE.md` Why Phase 15 is the v2.0 release gate block).

- [ ] Run the test suite:

```powershell
cd code
npm test
```

  🟢 All tests pass (or only the pre-existing v1 test failures documented in `14-FINDINGS.md` Potential issues #10 — `auto-detect.test.ts`, `parseMarkdown.test.ts`, `recalculateIntensity.test.ts`). Phase 14 + Phase 15 changes must NOT have regressed anything else.

### 2.4 Heads-up to the team

- [ ] Send a Slack/email ping to the rest of the team: "Cutover tomorrow at <time>; you'll get the production URL + the TEAM-HANDOFF.md doc once it's live."

🔁 **Rollback breadcrumb for §2:** TTL drop is reversible (raise TTL back up); tag-push permission check is read-only. No state has changed in AWS or production.

---

## 3. Cutover morning — pre-deploy checks

**Goal:** Confirm working tree + CDK + workflow are clean before pushing the deploy button.
**Time budget:** ~15 min.

### 3.1 Clean working tree

- [ ] ⚠️

```powershell
git status
```

  Expect: working tree clean (or only intentional uncommitted files like the `code/package.json --webpack` flag that's been preserved untouched across the entire v2.0 effort per `STATE.md` 2026-05-22 critical post-batch caveats).

- [ ] ⚠️ Confirm you're on `main`:

```powershell
git rev-parse --abbrev-ref HEAD
```

  Expect: `main`.

### 3.2 cdk synth clean

- [ ] ⚠️

```powershell
cd infra
npm run synth
```

  🟢 Expect: exits 0; emits both `TeamSync-foundation.template.json` and `TeamSync-app.template.json` under `infra/cdk.out/`.

  🟡 Cross-reference: the hygiene BG agent producing `.planning/DEPLOY-PREFLIGHT-CDK-SYNTH-2026-05-25.md` (per `HANDOFF.json` this_session_bg_agent_plan) is responsible for a deeper drift / IAM-impact / unexpected-resource-change review. If that file exists at deploy time, read it before proceeding. If it does NOT exist (the BG agent didn't run or hadn't completed), the local synth above is sufficient as a gate but not a deep review.

- [ ] Spot-check the synthesized templates per `14-FINDINGS.md` Cross-plan integration check:
  - `RuntimeEnvironmentSecrets` block in App Runner CFN has 4 entries (`JWT_SECRET`, `MONGODB_URI`, `GITHUB_OAUTH_ENC_KEY`, `GITHUB_APP_SECRET`)
  - `AppRunnerInstanceRole` has 4 explicit per-ARN allow statements, ZERO `teamsync/*` wildcard:

```powershell
Select-String -Path infra\cdk.out\TeamSync-foundation.template.json -Pattern "teamsync/\*"
# Expect: no matches
Select-String -Path infra\cdk.out\TeamSync-app.template.json -Pattern "teamsync/\*"
# Expect: no matches
```

### 3.3 deploy.yml clean

- [ ] ⚠️ Read `.github/workflows/deploy.yml` end-to-end. Confirm:
  - Trigger is `push: tags: ['v2.0.*']` (per Phase 13 D-04)
  - OIDC role ARN matches the role created by `TeamSync-foundation` (`TeamSync-GHActionsDeployRole`)
  - Trust policy `sub` condition is `repo:example-org/team-sync:ref:refs/tags/v2.0.*` (per Phase 13 D-06; note: hyphen in `example-org`)
  - ECR URI is looked up from FoundationStack outputs (not hardcoded)
  - No AWS access keys in repo secrets — OIDC only

  🟡 Cross-reference: the hygiene BG agent producing `.planning/DEPLOY-PREFLIGHT-WORKFLOW-2026-05-25.md` is responsible for a deeper validation pass. If that file exists, read it.

🔁 **Rollback breadcrumb for §3:** No state has changed. If any of these gates fail, fix forward (commit + push) before tagging v2.0.0.

---

## 4. Secret staging — `teamsync/github-oauth-enc-key`

**Goal:** Stage the 4th secret that Phase 14 references but did NOT create (per `14-FINDINGS.md` AWS-side deferral #1; HANDOFF.json gate_3_secret_staging).
**Time budget:** ~5 min.
**⚠️ This MUST happen BEFORE `cdk deploy TeamSync-app`. The 4 per-ARN secret grants in `AppRunnerInstanceRole` reference this secret's ARN by name; if the secret doesn't exist, App Runner's runtime env injection will fail-fast on container boot.**

### 4.1 Generate the key

- [ ] On a machine where `openssl` is available (WSL, macOS, Linux, or Git Bash on Windows):

```bash
openssl rand -hex 32 > /tmp/oauth-key
cat /tmp/oauth-key  # confirm 64 hex chars; copy this value
```

  🟡 If on plain Windows PowerShell without openssl:

```powershell
$bytes = New-Object byte[] 32
[System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
($bytes | ForEach-Object { $_.ToString("x2") }) -join "" | Out-File -Encoding ascii -NoNewline C:\Temp\oauth-key
Get-Content C:\Temp\oauth-key  # 64 hex chars
```

### 4.2 Create the secret in AWS Secrets Manager

- [ ] ⚠️ Run the create-secret command:

```bash
aws --profile <aws-profile> secretsmanager create-secret \
  --name teamsync/github-oauth-enc-key \
  --secret-string file:///tmp/oauth-key \
  --region us-east-1
```

  (PowerShell equivalent if you went the PS route in §4.1: substitute `file://C:\Temp\oauth-key`.)

- [ ] ⚠️ Capture the `ARN` from the response. It looks like:

  `arn:aws:secretsmanager:us-east-1:<aws-account-id>:secret:teamsync/github-oauth-enc-key-XXXXXX`

  The last 6 chars after the final dash are the **arn_suffix**. Note it down.

### 4.3 Save the value to 1Password

- [ ] 🟡 Per memory "password manager 1password": save the 32-byte hex value to **1Password vault <vault>** as `team-sync github-oauth-enc-key (<aws-account-id>)`. This is the only durable copy — if Secrets Manager were ever wiped, you need it to decrypt existing `Account.github_oauth_token_enc` rows.

### 4.4 Backfill `arn_suffix`

- [ ] Edit `.planning/HANDOFF.json` → `critical_identifiers_for_v2_buildout.secrets_manager.to_stage_during_operator_cutover[0].arn_suffix` → change `"DEFER0"` to the real 6-char suffix.

- [ ] Edit `infra/lib/config/environments.ts` → find the `githubOauthEncKeyArn` literal → backfill the suffix. (Alternative: set `CDK_TEAMSYNC_GITHUB_OAUTH_ENC_KEY_ARN` env var on the deploy machine instead of editing the file — per `14-FINDINGS.md` Plan 14-01 deferral.)

- [ ] Search Phase 14 docs for any `DEFER0` references and backfill consistently:

```powershell
Select-String -Path .planning\phases\14-ses-email-migration-secrets-wiring\*.md -Pattern "DEFER0"
```

- [ ] Commit the backfill:

```powershell
git add .planning/HANDOFF.json infra/lib/config/environments.ts
git commit -m "chore: backfill teamsync/github-oauth-enc-key arn_suffix post-AWS-staging"
git push origin main
```

### 4.5 Cleanup local key file

- [ ] ⚠️ Delete the local key file immediately:

```bash
rm /tmp/oauth-key
# or PowerShell:
Remove-Item C:\Temp\oauth-key
```

  Confirm it's gone. This file is a complete bypass of Secrets Manager if leaked.

🔁 **Rollback breadcrumb for §4:** If you need to abort, delete the secret:

```bash
aws --profile <aws-profile> secretsmanager delete-secret \
  --secret-id teamsync/github-oauth-enc-key \
  --force-delete-without-recovery \
  --region us-east-1
```

  And revert the `arn_suffix` backfill commit. Note: deleting a Secrets Manager secret with `--force-delete-without-recovery` is irreversible.

---

## 5. Atlas IP allowlist

**Goal:** Open MongoDB Atlas to App Runner egress (per Phase 13 D-02 / D-11; `HANDOFF.json` gate_4_atlas_ip_allowlist).
**Time budget:** ~5 min.

### 5.1 Decide: 0.0.0.0/0 (Path 1) or NAT-IP-only (deferred)

- [ ] 🟡 Per `13-CONTEXT.md` D-11 + `HANDOFF.json` current_ip_allowlist: v2.0 ships on Path 1 (`0.0.0.0/0` with strong DB-user auth + TLS as the security boundary). NAT-IP-only requires a VPC connector deferred to v2.3+ per C-02.
- [ ] 🟢 Confirm: you're going with Path 1. (If a SOC 2 auditor or CISO review has tightened this requirement since 2026-05-21, STOP here and consult the deferred ideas in `13-CONTEXT.md`.)

### 5.2 Add the allowlist entry

- [ ] In Atlas: **Network Access** → **Add IP Address**
  - Entry: `0.0.0.0/0`
  - Comment: `App Runner v2.0 — Path 1 per C-02`
- [ ] Click Confirm. Status should flip to `Active` within 1-2 min.

### 5.3 Verify the network path is open

- [ ] Use the verification snippet from `infra/RUNBOOK.md` Gate 2:

```bash
curl -v https://<atlas-cluster>.xxxxx.mongodb.net 2>&1 | head -20
```

  🟢 Expect `SSL connection established` (auth will fail without creds, but the TLS handshake reaching Atlas confirms network is open).

🔁 **Rollback breadcrumb for §5:** Remove the `0.0.0.0/0` entry from Atlas Network Access. App Runner will lose Atlas connectivity within seconds.

---

## 6. CDK deploy — walk `infra/RUNBOOK.md` sections 1-8

**Goal:** Stand up FoundationStack + AppStack on AWS.
**Time budget:** 45-90 min (mostly ACM cert + DNS propagation wait windows).
**Source of truth:** `<repo>\infra\RUNBOOK.md` is the authoritative walkthrough. This section is a CHECKLIST OVERLAY — refer to RUNBOOK for full prose.

### 6.1 Phase 1 — Foundation stack (RUNBOOK sections "Pre-Deploy Gates" + "Phase 1")

- [ ] ⚠️ Walk RUNBOOK **Gate 0** — D-10 billing-alarm IAM prereq (`aws ce get-cost-and-usage` returns data, not AccessDenied)
- [ ] ⚠️ Walk RUNBOOK **Gate 1** — `aws sts get-caller-identity --profile <aws-profile>` returns account `<aws-account-id>`
- [ ] ⚠️ Walk RUNBOOK **Gate 2** — Atlas `0.0.0.0/0` allowlist confirmed (already done in §5)
- [ ] ⚠️ Walk RUNBOOK **Gate 3** — Atlas API key has `GROUP_DATA_ACCESS_ADMIN` role (curl probe in Task 05-4)
- [ ] ⚠️ Walk RUNBOOK **Gate 4** — GoDaddy DNS access confirmed (already done in §1.3)
- [ ] 🟡 Note: RUNBOOK Gate 5 (placeholder image in ECR) requires `TeamSync-foundation` to exist first — handle in order

- [ ] Run `cdk diff TeamSync-foundation` per RUNBOOK Step 1.1 → all resources should be **additions** (no `Modify` / `Destroy`)
- [ ] Run `cdk deploy TeamSync-foundation --profile <aws-profile> --require-approval broadening`
- [ ] ⚠️ CFN blocks at ACM cert creation — paste the validation CNAME into GoDaddy per RUNBOOK Step 1.3
- [ ] 🟢 Wait for ACM `Issued` (5-30 min after CNAME propagates)
- [ ] 🟢 Confirm CFN reports `CREATE_COMPLETE` for `TeamSync-foundation`; record outputs (`EcrRepoUri`, `AcmCertArn`, etc.) per RUNBOOK Step 1.4
- [ ] Walk RUNBOOK Step 1.5 — SES alarm exists in `INSUFFICIENT_DATA` state (expected; SES not yet used)
- [ ] Walk RUNBOOK Step 1.6 — confirm cost-warn SNS email subscription from `david@example.com` inbox; click the AWS confirmation link

### 6.2 ECR seed-push (RUNBOOK Gate 5 / Task 05-3)

- [ ] ⚠️ Build a no-op placeholder image and push to the ECR repo created by FoundationStack (full sub-steps in RUNBOOK Task 05-3 — not duplicated here)
- [ ] Verify with:

```bash
aws ecr describe-images \
  --repository-name teamsync-app \
  --profile <aws-profile> \
  --region us-east-1 \
  --query 'length(imageDetails)'
```

  🟢 Expect: `>= 1`. If `0`, AppStack deploy will CREATE_FAILED with no image to pull.

### 6.3 Phase 2 — App stack (RUNBOOK "Phase 2")

- [ ] `cdk deploy TeamSync-app --profile <aws-profile> --require-approval broadening` per RUNBOOK Step 2.2
- [ ] App Runner creation takes ~3-5 min
- [ ] 🟢 Confirm `TeamSync-app` reports `CREATE_COMPLETE`
- [ ] Paste the 4 custom-domain CNAMEs into GoDaddy per RUNBOOK Step 2.3 (1 alias CNAME + 3 ACM validation CNAMEs)
- [ ] 🟢 Wait for App Runner custom domain status to flip to `active` (1-5 min after CNAMEs propagate)

### 6.4 Phase 14 SES domain verification (separate from RUNBOOK; per `14-FINDINGS.md` AWS-side deferral #4)

- [ ] In GoDaddy DNS: add SES domain verification records
  - 1 TXT record: `_amazonses.teamsync` → SES-provided 60-char token
  - 3 CNAME records: DKIM tokens 1/2/3 from FoundationStack CFN outputs (`SesDkimToken1/2/3`)
- [ ] ⚠️ **W-DNS-1 evidence** (per `14-FINDINGS.md`): snapshot `dig +short MX example.com` BEFORE and AFTER — must be byte-identical (Microsoft 365 apex MX preservation per memory "compliance folder location")

```bash
dig +short MX example.com > /tmp/mx-pre.txt
# ... after DNS edits ...
dig +short MX example.com > /tmp/mx-post.txt
diff /tmp/mx-pre.txt /tmp/mx-post.txt
# Expect: no diff
```

- [ ] 🟢 SES Console → Verified identities → `teamsync.example.com` status flips to `Verified` + DKIM `Successful`

🔁 **Rollback breadcrumb for §6:**
- Failure during foundation deploy → `cdk destroy TeamSync-foundation` (note: ECR repo is `RETAIN` per RUNBOOK; will survive — delete manually with `aws ecr delete-repository --repository-name teamsync-app --force` if needed)
- Failure during app deploy → `cdk destroy TeamSync-app && cdk deploy TeamSync-app` after fixing root cause
- See `infra/RUNBOOK.md` § "Rollback Procedures" + § "Failure-Mode Triage" for specific symptoms
- See `.planning/phases/15-observability-operational-cutover/15-10-PLAN.md` for the Phase 15 rollback playbook

---

## 7. GitHub Actions trigger — push v2.0.0 tag

**Goal:** Build the real app image via GH Actions OIDC and trigger App Runner auto-deploy.
**Time budget:** ~10 min total (build ~3-5 min + App Runner auto-deploy ~5 min).

### 7.1 Tag and push

- [ ] ⚠️ Confirm the tag matches the deploy.yml gate exactly (`v2.0.*`):

```powershell
git tag v2.0.0
git push origin v2.0.0
```

### 7.2 Watch the workflow run

- [ ] Open https://github.com/example-org/team-sync/actions
- [ ] 🟢 Find the run triggered by `v2.0.0` tag; expect ~3-5 min total
- [ ] 🟢 Expect tags pushed to ECR: `${commit_sha}`, `:latest`, `v2.0.0`

### 7.3 Watch App Runner auto-deploy

- [ ] Per RUNBOOK Step 3.2:

```bash
SERVICE_ARN=$(aws cloudformation describe-stacks --stack-name TeamSync-app \
  --query "Stacks[0].Outputs[?OutputKey=='AppRunnerServiceArn'].OutputValue" \
  --output text --profile <aws-profile>)

aws apprunner describe-service --service-arn "$SERVICE_ARN" \
  --profile <aws-profile> \
  --query "Service.Status"
# Expect transitions: RUNNING -> OPERATION_IN_PROGRESS -> RUNNING
```

- [ ] 🟢 Final state: `RUNNING` on the real v2.0.0 image (not the placeholder)

🔁 **Rollback breadcrumb for §7:**
- If the workflow run fails: see RUNBOOK § "Failure-Mode Triage" → "GitHub Actions workflow fails with `Could not assume role`"
- If App Runner auto-deploy fails or container boot-fails: `runtimeEnvironmentSecrets` injection is the most likely culprit per `14-FINDINGS.md` Unverified runtime item #4 (especially malformed `GITHUB_APP_SECRET` JSON triggering `parseGitHubAppSecret`'s `process.exit(1)`)
- Image rollback: re-tag a prior `${commit_sha}` as `:latest` in ECR per RUNBOOK § "Rollback an image deploy"

---

## 8. DNS cutover

**Goal:** Flip `teamsync.example.com` from its current target to App Runner.
**Time budget:** ~10 min edit + ~5 min propagation (assumes TTL=300 from §2.1).

### 8.1 Edit the CNAME

- [ ] In GoDaddy DNS Manager:
  - Find the existing `teamsync` CNAME record
  - Change Value to the App Runner domain target (the `xxxxxxx.us-east-1.awsapprunner.com` from §6.3 / RUNBOOK Step 2.3)
  - Keep TTL at 300 seconds
- [ ] Save

### 8.2 Wait for propagation

- [ ] 🟢

```bash
dig +short CNAME teamsync.example.com
# Expect: xxxxxxx.us-east-1.awsapprunner.com
nslookup teamsync.example.com
# Expect: resolves to an awsapprunner.com address
```

  Should resolve within 5 min given TTL=300.

### 8.3 First smoke test

- [ ] 🟢

```bash
curl -i https://teamsync.example.com/api/health
# Expect: HTTP/2 200 + JSON body
```

🔁 **Rollback breadcrumb for §8:** Edit the CNAME back to the prior target in GoDaddy; with TTL=300 you can fully revert within 5 min. This is why §2.1's TTL drop matters.

---

## 9. Phase 15 cutover runbook walk

**Goal:** Execute the parallel-run safety net + structured DNS swap monitoring per Phase 15's cutover plans.
**Time budget:** ~1 hr active monitoring + 24-48 hr parallel-run window.

- [ ] ⚠️ Open `<repo>\.planning\phases\15-observability-operational-cutover\15-09-PLAN.md` and walk it top-to-bottom (cutover runbook — DNS swap + 5-min TTL prep + monitor first hour)

- [ ] ⚠️ Keep `<repo>\.planning\phases\15-observability-operational-cutover\15-10-PLAN.md` open in a side tab (rollback runbook)

- [ ] 🟡 Per `HANDOFF.json` deploy_cutover_sequence step 9: monitor first hour after DNS cutover. Expected metrics:
  - App Runner service `RUNNING`
  - CloudWatch logs show scheduler boot lines (`[scheduler] Registered job runResetToday` / `runMorningDigest` / `runAutoDetect`) per RUNBOOK Test 3
  - No 5xx spike on `/api/health` (per Phase 15 critical scheduler alarm wiring from Plan 15-08)

- [ ] 🟡 Per `STATE.md` Phase 15 description: SchedulerLease (Plan 15-01) is PERMANENT concurrency guarantee superseding C-01 pin=1 floor — App Runner deploy windows are now safe against double-firing crons. First scheduled cron tick after cutover should fire exactly once across the (potentially overlapping) deploy and post-deploy instances.

🔁 **Rollback breadcrumb for §9:** Follow `15-10-PLAN.md` rollback runbook end-to-end. The CNAME revert from §8 is the fastest rollback path; the structured rollback in 15-10 covers data + audit-log + secret-rotation considerations.

---

## 10. Smoke tests

**Goal:** Confirm the full live stack works end-to-end.
**Time budget:** ~20 min.

### 10.1 `/api/health` returns 200 with DB-aware body

- [ ] 🟢

```bash
curl -i https://teamsync.example.com/api/health
```

  Expect: HTTP/2 200 + `{"status":"ok","mongo":"ok"}` per `STATE.md` 2026-05-24 Tier 2 polish (Phase 15-02..03 overhauls this further; either way the basic shape is `status:ok, mongo:ok`).

  🟡 If Mongo is down: still expects HTTP 200 + `{"status":"ok","mongo":"fail"}` (per the same `STATE.md` block). App Runner's health check stays green to prevent flap during transient Atlas blips.

### 10.2 `/login` flow

- [ ] In a fresh incognito browser tab, navigate to https://teamsync.example.com/login
- [ ] 🟢 Click "Sign in with GitHub" → redirected to GitHub OAuth authorize page for `teamsync-app` GitHub App
- [ ] Authorize → bounce back → land at `/projects` (or `/pending` if first sign-in)

### 10.3 Cron status admin panel

- [ ] Navigate to https://teamsync.example.com/admin/cron-status (per Phase 15-04..06 — `STATE.md` cron status admin panel description)
- [ ] 🟢 Page renders without 5xx; shows the 3 cron jobs (`runResetToday` / `runMorningDigest` / `runAutoDetect`) with last-fired timestamps + Dry Run + Fire Now buttons

  🟡 If this path doesn't render or doesn't exist, check Phase 15 plan-check finding M-1 (`STATE.md` Pre-execute round-2 plan-check) — the CronStatusPanel may need a `/settings/cron-status` standalone route instead.

### 10.4 First scheduled cron tick within an hour

- [ ] 🟢 Wait until the next scheduled cron fire time (whichever of `CRON_RESET_TIME` / `CRON_DIGEST_TIME` / `CRON_AUTODETECT_TIME` is closest)
- [ ] In CloudWatch Logs → `/aws/apprunner/TeamSync-app/<service-id>/service`, search for the `[scheduler] Firing` log line
- [ ] 🟢 Per Phase 15-08 critical scheduler alarm: if no fire is detected within ~25 hrs, the SNS alarm fires. So a successful first-hour tick confirms the whole chain is live.

### 10.5 Email-failures admin panel + SES smoke send (per `14-FINDINGS.md` UAT probes #11-14)

- [ ] 🟢 Navigate to https://teamsync.example.com/settings/email-failures → page renders (host-only)
- [ ] Per `14-FINDINGS.md` UAT probe #11: verify a personal recipient + trigger a digest manually + confirm SES Console shows 1 send + Lambda CloudWatch shows SNS event + Mongo `db.emailevents.find` returns 1 doc

### 10.6 Anthropic graceful fallback (per `14-FINDINGS.md` UAT probe #15)

- [ ] 🟡 `ANTHROPIC_API_KEY` is intentionally NOT staged in v2.0 (deferred to v2.1). Trigger `runAutoDetect` manually and confirm:
  - CloudWatch log line `[auto-detect] Anthropic API key missing; synopsis fallback applied`
  - Mongo Update doc with `synopsis_fallback: true`
  - 🟡 AuditLog action `anthropic_unavailable_fallback` may or may not be emitted — this is `14-FINDINGS.md` Unverified runtime item #5 (the enum was added but the emit site was not modified). If missing, the operator must add the `AuditLog.create()` call at the fallback branch in `code/src/jobs/auto-detect.ts` and redeploy.

🔁 **Rollback breadcrumb for §10:** If any smoke test fails irrecoverably → `15-10-PLAN.md` rollback runbook or the CNAME revert from §8.

---

## 11. Team onboarding

**Goal:** Get the rest of the team signed in.
**Time budget:** ~10 min operator effort + async team uptake.

### 11.1 Send `TEAM-HANDOFF.md`

- [ ] Send `<repo>\TEAM-HANDOFF.md` (or the production-URL-adjusted version produced by the parallel hygiene BG agent) to:
  - each of the four teammates

  Channel: Slack DM or email (the doc itself says "David will share the localhost or staging URL" — this is now the production URL).

### 11.2 Each team member signs in

- [ ] 🟡 Each member visits https://teamsync.example.com/login → "Sign in with GitHub" → authorizes `teamsync-app` app → lands at `/pending` (first sign-in creates Account with `status: pending` per `TEAM-HANDOFF.md` § "First-time setup" #2)

### 11.3 David approves each pending account

- [ ] As host (dvdfdrnyk has host role per `STATE.md` 2026-05-24 v1 sweep block), navigate to the host-only admin UI OR run the API:

```bash
# List pending accounts
curl -X GET https://teamsync.example.com/api/accounts \
  -H "Cookie: <your-jwt-cookie>"
# Approve each
curl -X PATCH https://teamsync.example.com/api/accounts/<id> \
  -H "Cookie: <your-jwt-cookie>" \
  -d '{"status":"active"}'
```

  Per `TEAM-HANDOFF.md` § "Host workflow for David". Repeat for each of the 4 members.

- [ ] 🟢 Confirm each team member can refresh their `/pending` page and now lands at `/projects`

🔁 **Rollback breadcrumb for §11:** Set an Account back to `status: pending` via the same PATCH endpoint with `{"status":"pending"}`. Or invalidate their JWT via the denylist (per Phase 10 token denylist feature).

---

## 12. Post-deploy cleanup

**Goal:** Tidy up planning artifacts; tag the release.
**Time budget:** ~10 min.

### 12.1 Tag a release confirmation

- [ ] Once the team has signed in successfully and used the app for ~24 hr without rollback:

```powershell
git tag v2.0.0-release
git push origin v2.0.0-release
```

  🟡 This is purely a human-bookmark; doesn't trigger any workflow (the deploy gate is `v2.0.*` and you've already used `v2.0.0`).

### 12.2 Delete `HANDOFF.json`

- [ ] ⚠️ Per `HANDOFF.json` resume_protocol_for_next_session.after_successful_deploy_delete_this_file: delete the file ONLY after team is onboarded AND deploy is solidly underway (~24-48 hr post-cutover).

```powershell
Remove-Item .planning\HANDOFF.json
git add .planning/HANDOFF.json
git commit -m "chore: remove HANDOFF.json post-v2.0-deploy (one-shot artifact, deploy solidly underway)"
git push origin main
```

  🟡 Per memory "verify handoffs and destructive actions": verify deploy is genuinely solidly underway BEFORE deleting (e.g., team has logged in, first scheduled cron has fired successfully, no rollback in 24 hr). Context-window state is fragile; don't delete prematurely.

### 12.3 Close open v2.0 todos

- [ ] Walk `.planning/todos/pending/` for any v2.0-tagged items and close them (or roll to v2.1 if still relevant):

```powershell
Get-ChildItem .planning\todos\pending\ -Filter "*v20*"
Get-ChildItem .planning\todos\pending\ -Filter "*v2.0*"
```

- [ ] 🟡 Per `STATE.md` Carryover items: 6 v2.1 audit todos are already filed; verify they're correctly classified `target_milestone: v2.1` and not lingering as v2.0.

### 12.4 Final notification

- [ ] Send team a "v2.0 is live; please log issues" follow-up.
- [ ] 🟢 Mark v2.0 milestone complete per `gsd:complete-milestone` (separate workflow; out of scope for this checklist).

🔁 **Rollback breadcrumb for §12:** None — this section is cleanup only. If you need to roll back AFTER deletion of HANDOFF.json, recover from git history (`git show HEAD~1:.planning/HANDOFF.json > .planning/HANDOFF.json`).

---

## Appendix A — One-glance gate summary

| Gate | Section | Owner | Blocker if missing |
|---|---|---|---|
| AWS account verification | §1.1 | AWS Support | All deploy |
| Phase 15 build on main | §0, §2.3 | Claude (per STATE.md, 0/10 plans built at last snapshot) | v2.0 release |
| `teamsync/github-oauth-enc-key` staged | §4 | Operator | `cdk deploy TeamSync-app` |
| Atlas IP allowlist `0.0.0.0/0` | §5 | Operator | App Runner → Atlas connectivity |
| GoDaddy CNAME TTL=300 | §2.1 | Operator | Fast rollback during cutover |
| GoDaddy ACM validation CNAME pasted | §6.1 / RUNBOOK Step 1.3 | Operator | FoundationStack `CREATE_COMPLETE` |
| ECR seed image pushed | §6.2 / RUNBOOK Task 05-3 | Operator | AppStack `CREATE_COMPLETE` |
| SES domain verified (W-DNS-1 MX preserved) | §6.4 | Operator | Email sends |
| SES Production Access ticket approved | §1.5 | AWS Support (24-48hr) | Phase 15 HOST-05 cutover |
| `v2.0.0` tag pushed | §7.1 | Operator | Real image lands in ECR |
| CNAME flipped to App Runner | §8.1 | Operator | Public URL live |
| First scheduled cron fires within 1 hr | §10.4 | Time | Phase 15 alarm doesn't fire |

---

## Appendix B — Gaps in this checklist (couldn't fill from source material)

The following were either not yet authored at the time this checklist was generated, or referenced forward to in-flight work:

1. **`.planning/DEPLOY-PREFLIGHT-CDK-SYNTH-2026-05-25.md`** — referenced by the task prompt; not yet on disk. Produced by the parallel hygiene BG agent per `HANDOFF.json` this_session_bg_agent_plan. Cross-referenced in §3.2 as a "if it exists, read it" gate; local `npm run synth` is the fallback gate.

2. **`.planning/DEPLOY-PREFLIGHT-WORKFLOW-2026-05-25.md`** — same situation; cross-referenced in §3.3 with local `deploy.yml` inspection as the fallback gate.

3. **Phase 15-09 and 15-10 specifics** — the plan files exist on disk (`15-09-PLAN.md` / `15-10-PLAN.md`) but per `STATE.md` Phase 15 is `0/10 NOT STARTED`. The plans are designed but their executed SUMMARYs / FINDINGS won't exist until the Phase 15 BG agent finishes. This checklist references the plan files as the cutover-day source-of-truth; final operator walk should be against the eventual SUMMARY/FINDINGS docs if available.

4. **`/admin/cron-status` exact path** — `STATE.md` cron status admin panel description suggests `/admin/cron-status`; Phase 15 plan-check finding M-1 (referenced in `STATE.md` Pre-execute round-2 plan-check) suggests it may need a `/settings/cron-status` standalone route instead. §10.3 covers both possibilities with a fallback note.

5. **Exact host-approval admin UI route** — `TEAM-HANDOFF.md` mentions "the host-only admin UI" but doesn't pin the path; §11.3 falls back to direct API calls.

6. **AuditLog `anthropic_unavailable_fallback` emit site** — per `14-FINDINGS.md` Unverified runtime item #5, Phase 14 added the enum value but did NOT touch the emit site in `code/src/jobs/auto-detect.ts`. §10.6 flags this as an operator-to-verify-or-fix item.

7. **Concrete time-of-day for cutover** — left as operator's call; the only constraint is GoDaddy CNAME TTL has elapsed since §2.1 (24 hr lead is safe).

---

*Authored: 2026-05-25 — DEPLOY-READINESS PIVOT consolidated checklist.*
*Source: `.planning/STATE.md` + `.planning/HANDOFF.json` + `infra/RUNBOOK.md` + `.planning/phases/13-app-runner-cdk-hosting-surface/13-CONTEXT.md` + `.planning/phases/14-ses-email-migration-secrets-wiring/14-FINDINGS.md` + `TEAM-HANDOFF.md` + Phase 15 plan files (`15-09-PLAN.md` + `15-10-PLAN.md`).*
*Lane discipline: this is the only file written by this agent run.*
