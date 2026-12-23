# PLAN-CHECK ROUND 2 — Phase 13 (2026-05-21)

**Reviewer:** Independent `gsd-plan-checker` (round 2; FORCE stance)
**Phase:** 13 — App Runner CDK + Hosting Surface
**Artifacts reviewed (revised):** `13-CONTEXT.md` (with `<post_plan_check_revision>` block), `13-01..05-PLAN.md`, plus cross-checks against `14-03-PLAN.md`, `14-CONTEXT.md`, `REQUIREMENTS.md`, `ROADMAP.md`, `HANDOFF.json`.
**Persistence note:** Findings persisted by parent orchestrator from agent's verbatim response — agent's system instructions blocked direct write (matches round-1 pattern).

---

## Verdict: **PASS-WITH-NOTES**

The single load-bearing BLOCKER from round 1 (H-1: Secrets Manager wildcard scope) is **RESOLVED** by D-NEW-13-A. All cross-phase contracts hold: Phase 14 Plan 14-03 T03-2 will add exactly 1 more narrow grant (`GetSecretGithubOauthEncKey`) to produce the net-4-narrow-grants outcome with zero wildcards.

No new BLOCKERs. 2 new LOW findings surfaced (one is roadmap-doc drift; the other is a sid-uniqueness concern at the synthesized template level that is procedural, not load-bearing). Two round-1 issues remain unresolved-by-design (H-2 deferred to v2.1 audit per project memory; L-4 already tracked as v2.1 todo).

---

## Round-1 Findings Resolution

| Finding | Severity | Status | Evidence |
|---|---|---|---|
| **H-1** AppRunnerInstanceRole `teamsync/*` wildcard contradicts Phase 14 SEC-02 | HIGH/BLOCKER | **RESOLVED** | `13-02-PLAN.md` task 02-6 (lines 297-315) replaces wildcard with 3 narrow `PolicyStatement`s for the pre-staged secrets only. Acceptance gates (lines 386-394) include `grep -q "secret:teamsync/\\*" ... exits 1` (NO wildcard) and `cdk synth ... \| grep -c "GetSecret"` returns exactly 3. ARN suffixes (`<suffix>`/`<suffix>`/`<suffix>`) match HANDOFF.json lines 292-294 verbatim. |
| **H-2** Non-standard `type="execute"` on all auto tasks | MEDIUM/BLOCKER (round 1) | **NOT-ADDRESSED (by design)** | All auto tasks still `type="execute"`. Project memory + user-supplied prompt note explicitly: "task-type=execute convention is in use across plans (v2.1 audit todo logged — non-blocking)." Plan 13-05 tasks 05-3 and 05-4 correctly use `type="checkpoint:human-action"`. Re-classify from round 1's MEDIUM/BLOCKER to a tracked v2.1 audit item. **Acceptable.** |
| **M-1** First `cdk deploy TeamSync-app` CREATE_FAILED buried in runbook prose | MEDIUM | **RESOLVED** | `13-05-PLAN.md` adds Task 05-3 (`type="checkpoint:human-action"`, lines 530-612) "Pre-push placeholder Docker image to ECR before TeamSync-app stack deploy." RUNBOOK Gate 5 (lines 140-152) gates `cdk deploy TeamSync-app` on `aws ecr describe-images ... --query 'length(imageDetails)'` >= 1. Option A (nginx placeholder) and Option B (real image) both documented. |
| **M-2** Atlas API key role check operator-side prose only | MEDIUM | **RESOLVED** | `13-05-PLAN.md` adds Task 05-4 (`type="checkpoint:human-action"`, lines 614-695) — automated curl pre-flight against `cloud.mongodb.com/api/atlas/v1.0/groups/${ATLAS_PROJECT_ID}`. Acceptance requires `GROUP_DATA_ACCESS_ADMIN` in `roleAssignments[]`. Manual-fallback path (comment out `atlas.CfnDatabaseUser`) documented. |
| **L-1** $50/mo anchor over-shoots actual $20/mo steady-state | LOW | **ACCEPTED (no fix)** | CONTEXT line 77: "Anchor stays at $50/mo per CONTEXT D-08 (mid-high anchor)." RUNBOOK Step 1.7 (lines 247-249) adds the 90-day burn-in note explicitly. Acceptable. |
| **L-2** `v2.0.*` tag glob over-matches `v2.0X` theoretically | LOW | **ACCEPTED (no fix)** | CONTEXT line 78: "Accepted as low-risk; no realistic exploitation." Acceptable. |
| **L-3** CNAME paste count off (3 vs 4) | LOW | **RESOLVED** | `13-05-PLAN.md` line 300: "You will paste 4 records total into GoDaddy: 1 alias CNAME + 3 ACM validation CNAMEs." Acceptance criterion line 503 enforces the literal phrasing. |
| **L-4** `/api/health` returns 200 always vs CONTEXT D-13 saying 503-if-disconnected | LOW | **ACCEPTED (v2.1 todo)** | CONTEXT line 80 confirms `.planning/todos/pending/2026-05-21-v21-health-endpoint-db-aware.md` filed. `13-04-PLAN.md` line 42 confirms "DO NOT modify ... CONTEXT.md D-13 description is aspirational, not required for v2.0." Acceptable. |
| **L-5** `ses:SendEmail` on `Resource: '*'` (lower-stakes parallel of H-1) | LOW (round 1) | **ACCEPTED (no fix needed)** | Cross-verified against `14-RESEARCH.md` Finding 2 (line 158): "Phase 14 keeps this; no narrowing." SES sender identity is enforced out-of-band via SES verified-identity, not via IAM resource ARN. Acceptable. |

**Resolution summary:** 5 resolved (H-1, M-1, M-2, L-3) + 1 deferred-by-policy (H-2 → v2.1) + 3 accepted-no-fix (L-1, L-2, L-4, L-5). Zero unaddressed defects from round 1.

---

## New Findings (Round 2)

### LOW — N-1: ROADMAP.md Phase 14 Success Criteria #3/#4 say "3 secret ARNs" but revised reality is 4

**Location:** `ROADMAP.md` lines 133-134 (Phase 14 Success Criteria #3 + #4).

**Discrepancy:**
- Criterion #3: "App Runner reads `teamsync/jwt-secret`, `teamsync/mongodb-uri`, and `teamsync/github-app` from Secrets Manager at startup" — lists 3.
- Criterion #4: "grants read on exactly those 3 secret ARNs — not the broader `teamsync/*` namespace or Secrets Manager wildcard" — says exactly 3.

But D-NEW-13-A's net architecture is **4 narrow grants** (3 in P13 + 1 in P14 for `teamsync/github-oauth-enc-key` carry-forward from Phase 10 D-19). Plan 14-03 T03-2 acceptance criterion line 206 says `>= 4`.

**Why this is not a BLOCKER for Phase 13:**
- The 4th secret is a Phase 10 carry-forward (not a Phase 13 concern).
- The *semantic* intent of criterion #4 ("never the broader `teamsync/*` namespace or Secrets Manager wildcard") is fully preserved — no wildcards anywhere.
- Plans 13-02 + 14-03 are internally consistent (4 narrow grants).

**Recommendation:** v2.1 doc cleanup — update ROADMAP.md Phase 14 criteria #3/#4 to say "4 secret ARNs" or use the "the N pre-staged secrets" abstraction. **Track as v2.1 todo, not a Phase 13 blocker.** This matches the user-supplied prompt context ("Phase 14 separately grants a 4th narrow ARN").

**Severity:** LOW (doc drift; no execution impact).

### LOW — N-2: Per-statement `sid` field on `PolicyStatement` may not always emit to synthesized CFN template

**Location:** `13-02-PLAN.md` task 02-6 acceptance criterion line 394: `cdk synth TeamSync-foundation 2>&1 | grep -c "GetSecret"` returns exactly 3.

**Concern:** CDK's `iam.PolicyStatement({ sid: 'GetSecretJwtSecret', ... })` typically emits `"Sid": "GetSecretJwtSecret"` to the synthesized CloudFormation template when the statement is rendered into a policy document. However, CDK's policy-document optimizer can sometimes consolidate or rewrite statements. The post-synth invariant `grep -c '"Sid": "GetSecret"'` (with the JSON-quoted form) on the template file is more reliable than `cdk synth | grep -c "GetSecret"` (which counts grep matches in stdout text, which also includes comments, type names, and unrelated mentions).

The acceptance criterion on task 02-10 (line 613) DOES use the correct form: `grep -c '"Sid": "GetSecret"' infra/cdk.out/TeamSync-foundation.template.json` returns exactly 3. The 02-6 form (line 394) is the looser stdout grep — keep both, but rely on the 02-10 template-file assertion as authoritative.

**Why this is not a BLOCKER:**
- Task 02-10's stronger acceptance gate compensates for task 02-6's softer one.
- Standard CDK behavior emits `sid` reliably (no known optimizer flattening for sid'd statements).

**Recommendation:** During execution, if task 02-6's grep returns >3 or <3, the executor should fall through to task 02-10's authoritative template-file check before raising an issue.

**Severity:** LOW (defensive concern; the stronger gate already exists at task 02-10).

---

## Cross-Phase Contract Verification

### Contract 1: Plan 13-02 IAM grants list exactly 3 narrow ARNs, no wildcards — **VERIFIED**

`13-02-PLAN.md` task 02-6 (lines 297-315):
- 3 entries in `PRE_STAGED_SECRETS` array (jwt-secret/<suffix>, mongodb-uri/<suffix>, github-app/<suffix>).
- 3 sid'd `PolicyStatement`s emitted via `for...of` loop.
- ARN format: `arn:aws:secretsmanager:${config.region}:${this.account}:secret:${name}-${arn_suffix}` (full per-secret ARN with suffix, no wildcard).
- Acceptance criteria explicitly include `grep -q "secret:teamsync/\\*" ... exits 1` (NO wildcard match) and per-suffix positive grep assertions on lines 387-389.
- Task 02-10 acceptance line 614: `grep -E '"Resource":.*teamsync/\*' infra/cdk.out/TeamSync-foundation.template.json` returns nothing.

**Contract HONORED.**

### Contract 2: AppRunnerInstanceRole defined in P13 is EXTENDED by P14 Plan 14-03 — **VERIFIED**

- `13-02-PLAN.md` task 02-1 line 71: `public readonly instanceRole: iam.Role;` — exposed as public class field.
- `13-02-PLAN.md` task 02-6 line 291: `this.instanceRole = new iam.Role(...)` — concrete assignment.
- `13-02-PLAN.md` task 02-8 lines 473-476: `AppRunnerInstanceRoleArn` CfnOutput with `exportName: 'TeamSync-AppRunnerInstanceRoleArn'`.
- `13-04-PLAN.md` line 73 + `infra/bin/infra.ts` line 311 (task 04-6): App stack consumes `instanceRole: foundation.instanceRole` via cross-stack reference.
- `14-03-PLAN.md` task 03-2 line 178: `this.instanceRole.addToPolicy(...)` — Phase 14 mutates the SAME role on the SAME foundation stack file (`files_modified: infra/lib/stacks/foundation-stack.ts`).
- `14-CONTEXT.md` line 50: "Phase 14 EXTENDS this role with 1 per-ARN secret grant. Does NOT create a new role; uses the existing `instanceRole` field of `FoundationStack`."

**Extension hook is unambiguous. Contract HONORED.**

### Contract 3: 2-stack split (foundation + app) is internally consistent and matches P14 + P15 expectations — **VERIFIED**

**Phase 13 internal consistency:**
- `13-02-PLAN.md` task 02-9 (lines 533-537): `new FoundationStack(app, 'TeamSync-foundation', ...)`.
- `13-04-PLAN.md` task 04-6 (lines 305-314): `new AppStack(app, 'TeamSync-app', { ecrRepo: foundation.ecrRepo, acmCert: foundation.acmCert, instanceRole: foundation.instanceRole, accessRole: foundation.accessRole, ... })` + `appStack.addDependency(foundation)`.
- `13-04-PLAN.md` task 04-1 (lines 68-74): AppStackProps interface declares interface types (`IRepository`, `ICertificate`, `IRole`) — correct CDK cross-stack-ref pattern.

**Phase 14 alignment:**
- `14-03-PLAN.md` `files_modified` (line 9-10): `infra/lib/stacks/foundation-stack.ts` (extends instanceRole + adds SES) AND `infra/lib/stacks/app-stack.ts` (adds `environmentSecrets` on App Runner Service).
- Phase 14 introduces ZERO new stacks (per CONTEXT.md `<specifics>` line 300: "Phases 14 + 15 should extend these two stacks (NOT introduce a third)").

**Phase 15 alignment:**
- Per CONTEXT line 300: "Phase 15 adds CloudWatch Logs metric filter + scheduler SNS alarm into `TeamSync-app`." This is consistent with the 2-stack model.

**Contract HONORED across all 3 phases.**

### Contract 4: ARN suffixes match HANDOFF.json source of truth — **VERIFIED**

`HANDOFF.json` lines 292-294 (`staged_secrets_v2_0_pre_flight`):
- `teamsync/jwt-secret` → `<suffix>`
- `teamsync/mongodb-uri` → `<suffix>`
- `teamsync/github-app` → `<suffix>`

`13-02-PLAN.md` task 02-6 lines 302-304 hardcode the same values. Acceptance gates (lines 387-389) grep for exact strings.

**Contract HONORED.**

### Contract 5: sid naming convention is consistent across phases — **VERIFIED**

Phase 13 sids (per task 02-6 line 302-304):
- `GetSecretJwtSecret`
- `GetSecretMongodbUri`
- `GetSecretGithubApp`

Phase 14 sid (per `14-03-PLAN.md` line 179):
- `GetSecretGithubOauthEncKey`

All 4 follow `GetSecret{PascalCaseName}` per CONTEXT post-plan-check revision lines 31-32 and `14-03-PLAN.md` lines 189-192. The 4 sids are deterministic and unique. **Contract HONORED.**

### Contract 6: `task-type=execute` convention noted as v2.1 audit todo — **CONFIRMED NON-BLOCKING**

User-supplied prompt note explicitly states this is a v2.1 audit item, non-blocking. Re-verification of all 30 task type attributes confirms 28 use `type="execute"` and 2 (Plan 05 T05-3 + T05-4) correctly use `type="checkpoint:human-action"`. The 2 checkpoint tasks gate AWS-touching operator actions, which is the load-bearing distinction. The `cdk diff` tasks (02-10, 04-7) remain `type="execute"`; per user direction this is accepted for v2.0.

---

## What Was Not Re-Litigated (Per Prompt Direction)

- Phase 10 OAuth-only architectural pivot — locked, no Phase 13 impact.
- GoDaddy DNS for v2.0 (Route 53 deferred) — locked.
- Tag-only deploy (v2.0.*) — locked.
- min=max=1 App Runner — locked.
- 8-tier billing alarms — locked.

---

## Recommendation

**PROCEED with execution.** All round-1 blockers and mediums are resolved or accepted by explicit user direction. The 2 new LOW findings (N-1 ROADMAP.md doc drift on "3 vs 4 secret ARNs"; N-2 sid grep precision at task 02-6 vs task 02-10) are non-blocking and can be folded as v2.1 audit todos during execution if the executor notices them.

**Track as v2.1 todos (proactively, per project memory "track planning discrepancies to v21"):**
1. ROADMAP.md Phase 14 success criteria #3/#4: "3 secret ARNs" → "4 secret ARNs" (or abstract count). Path: `.planning/todos/pending/2026-05-21-v21-roadmap-phase14-secret-count.md`.
2. (Already tracked) `type="execute"` non-standard task-type — phase-wide rename to `auto`.
3. (Already tracked) `/api/health` 503-if-disconnected behavior to match CONTEXT D-13.

---

## Cited Files

- `.planning/phases/13-app-runner-cdk-hosting-surface/13-CONTEXT.md` (lines 8-82: `<post_plan_check_revision>` block)
- `.planning/phases/13-app-runner-cdk-hosting-surface/13-02-PLAN.md` (lines 30-43 must_haves; 276-403 task 02-6; 560-617 task 02-10)
- `.planning/phases/13-app-runner-cdk-hosting-surface/13-05-PLAN.md` (lines 530-695: tasks 05-3 and 05-4)
- `.planning/phases/14-ses-email-migration-secrets-wiring/14-03-PLAN.md` (lines 167-211: task 03-2 — Phase 14's 4th grant)
- `.planning/phases/14-ses-email-migration-secrets-wiring/14-CONTEXT.md` (line 50: extension contract)
- `.planning/REQUIREMENTS.md` (line 88: SEC-02; lines 66-77: HOST-01..04 + NET-01..04)
- `.planning/ROADMAP.md` (lines 126-136: Phase 14 success criteria — source of N-1 doc drift)
- `.planning/HANDOFF.json` (lines 292-294: ARN suffix source of truth)
