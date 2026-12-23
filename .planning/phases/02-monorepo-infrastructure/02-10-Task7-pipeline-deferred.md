# Plan 02-10 Task 7 — Pipeline deploys deferred (resume guide)

**Authored:** 2026-05-17T23:58Z (Sun May 17, 7:58 PM EDT)
**Status:** DEFERRED — 23-street-{staging,production}-Pipeline NOT deployed tonight; gated on 3 pre-deploy blockers from 2026-04-03 todos
**Tracked task:** Task tracker #13 — "Pipeline stacks: deploy 23-street-{staging,production}-Pipeline"
**Parent artifact:** `02-10-Task7-infra-state.md` (full pre-Task-7 infrastructure snapshot + rationale)

---

## Why deferred

Tonight (2026-05-17) closed 8 of the 10 Task 7 deploys (Vpc + Database + Monitoring + Eks across both staging + production). Pipeline (2 of 10) was deferred behind 3 pre-deploy blockers from 2026-04-03 that have not been resolved. The blockers are independent of the IAM extension work and don't affect the 8 stacks that did deploy.

---

## Blockers — must resolve before Pipeline deploy

### Blocker 1 — GitHub → CodePipeline CodeStar connection

**Todo file:** `.planning/todos/pending/2026-04-03-aws-github-codestar-connection.md`

**Why required:** Pipeline source stage uses AWS CodePipeline's GitHub source action, which requires an authenticated CodeStar connection (the replacement for the deprecated GitHub OAuth tokens). Each AWS account that hosts a pipeline needs its own connection.

**Procedure (interactive, console-only):**

1. AWS Console as `StandardInfraDeploy` in staging (222222222222) → service **CodePipeline** → left nav **Settings → Connections**
2. **Create connection** → Provider: **GitHub** → Connection name: `23-street-github` (or similar) → **Connect to GitHub**
3. OAuth flow opens GitHub authorization page → grant access to the 23-street repository
4. After authorization completes, copy the connection **ARN** — format `arn:aws:codestar-connections:us-east-1:222222222222:connection/<uuid>`
5. Repeat steps 1-4 for production (333333333333)
6. Edit `infra/lib/stacks/pipeline-stack.ts` to wire the per-env ARNs (or read from `environments.ts.pipeline.codestarConnectionArn` if the config supports it)
7. Commit

**Estimated time:** 10-15 min for both accounts + code wiring + commit

---

### Blocker 2 — `your-org/23-street` GitHub repo placeholder

**Todo file:** `.planning/todos/pending/2026-04-03-update-github-repo-config.md`

**Why required:** Pipeline source action specifies the GitHub repository it polls/listens to. `environments.ts` currently has `your-org/23-street` as a placeholder — Pipeline deploys would either fail synth-time validation or deploy but never receive webhook events from the wrong repository.

**Procedure:**

1. Identify the real GitHub org + repo name (e.g., `example-org/23-street` or whatever the team's actual GitHub setup uses)
2. Edit `infra/lib/config/environments.ts` — find `pipeline` config block, replace `your-org/23-street` (or `repo: 'your-org/23-street'`-style placeholder) with the real value
3. Verify via grep that no other `your-org` references remain
4. Commit

**Estimated time:** 5 min including verification

---

### Blocker 3 — Pipeline production-approval emails not populated

**Todo file:** `.planning/todos/pending/2026-04-03-pipeline-approval-emails.md`

**Why required:** Production pipeline deploys include a manual-approval stage that sends notifications to a configured email list. Without populated emails, the approval stage exists but emails go nowhere — defeats the gate's purpose and creates an unreviewed deploy path.

**Procedure:**

1. Determine which emails should receive approval notifications. Reasonable defaults:
   - `developer@example.com` (the developer)
   - `ceo@example.com` (CEO)
   - Possibly a shared `oncall@example.com` or similar
2. Edit `infra/lib/stacks/pipeline-stack.ts` (or `environments.ts` if it's config-driven) — find the production approval-stage notification list, add the emails
3. Test path: when Pipeline first deploys to production, approval stage will email the configured addresses with the deploy details + approve/reject links
4. Commit

**Estimated time:** 5-10 min depending on how config-driven the email list is

---

## Optional pre-deploy check — AZ availability

**Todo file:** `.planning/todos/pending/2026-04-03-verify-az-availability.md`

**Why informational:** New AWS accounts in us-east-1 typically have a-b-c availability, but it's worth confirming before any Vpc-dependent stack deploys. NOT a blocker for Pipeline specifically — Pipeline depends on Eks output (which is deployed tonight and provides its own AZ guarantees through Vpc), so this is informational only.

**Quick check (read-only):**

```powershell
aws ec2 describe-availability-zones --region us-east-1 --profile standard-staging-StandardInfraDeploy --query 'AvailabilityZones[*].ZoneName' --output text
aws ec2 describe-availability-zones --region us-east-1 --profile standard-production-StandardInfraDeploy --query 'AvailabilityZones[*].ZoneName' --output text
```

Expected: at least `us-east-1a us-east-1b us-east-1c us-east-1d us-east-1e us-east-1f` in each account.

---

## After blockers resolved — Pipeline deploy procedure

Once all 3 blockers are addressed and committed:

```powershell
# SSO refresh (if needed):
aws sso login --profile standard-staging-StandardInfraDeploy
aws sso login --profile standard-production-StandardInfraDeploy

# Staging Pipeline (lower blast radius first):
cd "infra"
npx cdk diff 23-street-staging-Pipeline --profile standard-staging-StandardInfraDeploy
npx cdk deploy 23-street-staging-Pipeline --profile standard-staging-StandardInfraDeploy --require-approval never

# Verify staging Pipeline:
aws codepipeline get-pipeline --name <pipeline-name> --profile standard-staging-StandardInfraDeploy
# Expect: pipeline metadata returned; stages list with Source/Build/Deploy

# Production Pipeline (after staging clean):
npx cdk diff 23-street-production-Pipeline --context env=production --profile standard-production-StandardInfraDeploy
# REVIEW DIFF CAREFULLY before next step
npx cdk deploy 23-street-production-Pipeline --context env=production --profile standard-production-StandardInfraDeploy --require-approval never

# Verify production Pipeline:
aws codepipeline get-pipeline --name <pipeline-name> --profile standard-production-StandardInfraDeploy

# Diff-clean check:
npx cdk diff 23-street-staging-Pipeline --profile standard-staging-StandardInfraDeploy 2>&1 | tail -3
npx cdk diff 23-street-production-Pipeline --context env=production --profile standard-production-StandardInfraDeploy 2>&1 | tail -3
# Both should say "There were no differences"
```

**Estimated deploy time:** 5-10 min each = 10-20 min total for both envs

---

## After Pipeline deploys clean — close Plan 02-10

Run the original Task 8 close-out procedure (see `.continue-here.md` §Task 8):

1. Write `02-10-SUMMARY.md` (template from `02-09-SUMMARY.md`)
2. Update `.planning/STATE.md`:
   - `progress.completed_plans: 13 → 14`
   - Session Continuity entry for Pipeline-close session
3. Update `.planning/ROADMAP.md`:
   - Check Phase 2 box `[ ]` → `[x]`
   - Update Phase 2 status row to `Complete YYYY-MM-DD`
4. Close pending todos:
   ```bash
   for TODO in 2026-04-03-aws-github-codestar-connection.md \
               2026-04-03-update-github-repo-config.md \
               2026-04-03-verify-az-availability.md \
               2026-04-03-pipeline-approval-emails.md; do
     [ -f ".planning/todos/pending/$TODO" ] && git mv ".planning/todos/pending/$TODO" ".planning/todos/completed/"
   done
   ```
5. Reconcile `Standard-mgmt-Org` CFN-vs-live drift via `cdk deploy Standard-mgmt-Org` (deviation D3 cleanup — see `02-10-SCP-OBSERVATION.md`)
6. Final commit: `feat(02): Phase 02 IAM extension COMPLETE`
7. Delete `.continue-here.md`, `02-10-Task7-infra-state.md`, this file, and `02-10-Task4-signoff-email.md` (one-shot artifacts; reference from SUMMARY)

---

*This file deletes itself in Task 8 close-out commit (one-shot artifact). Future Pipeline-deploy session reads this once, then it's archived/removed.*
