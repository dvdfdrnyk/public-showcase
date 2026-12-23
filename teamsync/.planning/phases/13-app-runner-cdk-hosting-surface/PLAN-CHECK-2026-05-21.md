# Phase 13 — Independent Plan-Check (2026-05-21)

**Reviewer:** Independent `gsd-plan-checker` (fresh context, spawned post-inline-orchestrator)
**Phase:** 13 — App Runner CDK + Hosting Surface (PC-02 entry)
**Artifacts reviewed:** 13-CONTEXT.md (15 D-decisions), 13-RESEARCH.md, 13-PATTERNS.md, 13-DISCUSSION-LOG.md, 13-01 through 13-05 PLAN.md (5 plans, ~30 tasks)
**Note:** Findings persisted by parent orchestrator from agent's verbatim response (agent's system instructions blocked direct write).

---

## Verdict: **PASS-WITH-NOTES (one BLOCKER)**

**Findings:** 1 HIGH/BLOCKER + 2 MEDIUM-blockers + 2 MEDIUM-warns + 4 LOW

Plans are unusually well-formed — each task has `<action>` / `<read_first>` / `<acceptance_criteria>` and every D-XX traces to a concrete construct. But three real defects survive, one load-bearing for Phase 14.

---

## Goal-Backward: D-01..D-15 Coverage

| Decision | Plan | Task(s) | Status |
|---|---|---|---|
| D-01 `infra/` at root | 13-01 | 01-1..01-6 | COVERED |
| D-02 two-stack split | 13-02 / 13-04 | 02-1, 04-1, 04-6 | COVERED |
| D-03 GH Actions + OIDC | 13-03 | 03-2 | COVERED |
| D-04 tag-only `v2.0.*` | 13-03 | 03-2 | COVERED |
| D-05 ECR 3-tag scheme | 13-03 | 03-2 | COVERED |
| D-06 OIDC sub scoping | 13-02 | 02-6 | COVERED |
| D-07 min=max=1 | 13-04 | 04-2 | COVERED |
| D-08 8-tier billing | 13-02 | 02-5 | COVERED |
| D-09 per-service alarms | 13-02 | 02-5 | COVERED |
| D-10 billing IAM prereq | 13-05 | RUNBOOK Gate 0 | COVERED |
| D-11 manual Atlas toggle | 13-05 | RUNBOOK Gate 2 | COVERED |
| D-12 ACM auto-validation | 13-02 / 13-05 | 02-3, 02-8, RUNBOOK 1.3 | COVERED |
| D-13 health check config | 13-04 | 04-3 | COVERED |
| D-14 `ScanOnPush=true` | 13-02 | 02-2 | COVERED |
| D-15 IAM roles + Phase 14 extension | 13-02 | 02-6 | **PARTIAL (H-1)** |

HOST-01..04 + NET-01..04 all map to tasks. Pre-flight assets correctly referenced; **no plan re-bootstraps or re-stages.**

---

## Defects Found

### HIGH/BLOCKER — H-1: AppRunnerInstanceRole secret scope contradicts Phase 14 SEC-02

**Location:** `13-02-PLAN.md` task 02-6, ~line 295:
```typescript
this.instanceRole.addToPolicy(new iam.PolicyStatement({
  actions: ['secretsmanager:GetSecretValue'],
  resources: [`arn:aws:secretsmanager:${config.region}:${this.account}:secret:teamsync/*`],
}));
```

**Conflict:** `REQUIREMENTS.md:88` SEC-02 (Phase 14): *"App Runner IAM role grants read-only access to **the 3 staged secrets** — **never the broader Secrets Manager namespace**."* `ROADMAP.md:134` Phase 14 success criterion #4 repeats: *"grants read on exactly those 3 secret ARNs — not the broader `teamsync/*` namespace or Secrets Manager wildcard."*

CONTEXT D-15 says *"Phase 14 extends `TeamSync-AppRunnerInstanceRole` with specific Secrets Manager ARN grants."* But the wildcard already grants superset access — Phase 14's narrower grants would be no-ops, and SEC-02 would fail verification because the broader namespace grant remains.

**Forward-compat verdict on AppRunnerInstanceRole: BROKEN as written.**

**Fix options:**
1. **Recommended:** Plan 13-02 task 02-6 grants nothing on Secrets Manager. Phase 14 SEC-02 adds the 3 specific-ARN grants. Role "extendable" by being empty on this dimension.
2. Plan 13-02 grants the 3 specific ARNs by name (config.secrets array). Phase 14 only verifies, doesn't add.

### MEDIUM/BLOCKER — H-2: Non-standard `type="execute"` on all 30 tasks

All 30 tasks use `<task id="XX-Y" type="execute">`. The gates reference dimension only knows `auto`, `checkpoint:*`, `tdd`. `execute` not in allowed enum. Plan 04 task `04-7` runs `npx cdk diff ... --profile ...` which actually hits AWS — arguably should be `checkpoint:cdk-diff`.

**Fix:** Rename to `auto` repo-wide, OR confirm project's gsd config aliases `execute → auto`. Add `checkpoint:cdk-diff` task before 04-7 and 02-10.

### MEDIUM — M-1: First `cdk deploy TeamSync-app` produces CREATE_FAILED

Plan `13-05-PLAN.md` Step 2.1 admits *"first deployment will FAIL its initial health check because no image exists in ECR yet — the service goes into `OPERATION_IN_PROGRESS` then `CREATE_FAILED`."* Offers Option A (push image manually before `cdk deploy`).

**Recommendation:** Promote Option A sequence to an explicit Plan 13-05 task (not just runbook prose) so the operator can't skip it. Alternative: ship a no-op placeholder image in `TeamSync-foundation` via CDK custom resource so the App Runner service's first deploy has *something* to pull.

### MEDIUM — M-2: Atlas API key role check operator-side only

If Atlas key lacks `Project Data Access Admin`, `cdk deploy TeamSync-foundation` fails mid-stack with **partial resources already created** (ECR + ACM + IAM + SNS + alarms exist; CFN rolls back the FAILED resource only because Atlas DB user is a CustomResource at the end). Recovery requires commenting out the `atlas.CfnDatabaseUser` block and redeploying.

**Recommendation:** Move Atlas DB user creation to a separate stack `TeamSync-data` OR gate Plan 13-05 to confirm Atlas key role BEFORE `cdk deploy TeamSync-foundation`.

### LOW — L-1: Billing math anchors high

RESEARCH Finding 1: $50/mo anchor is ~2.5× actual steady-state ($20/mo). 50% alarm at $25 likely fires on month 2 + first-90-day burn-rate curve. Alarm-fatigue risk. **Fix:** Lower anchor to $30, or document expected first-90-day info-tier firings.

### LOW — L-2: Tag pattern glob over-matches

`v2.0.*` GH Actions glob matches `v2.0.0-beta1`, `v2.0.0-rc.1`, `v2.0.1` (intended) but also `v2.0X` (theoretical). No realistic exploitation.

### LOW — L-3: Custom domain CNAME paste count off

RUNBOOK Step 2.2 says "3 validation CNAMEs." App Runner returns alias CNAME + 3 validation CNAMEs = 4 records total to paste.

### LOW — L-4: `code/src/app/api/health/route.ts` CONTEXT-vs-code discrepancy

CONTEXT D-13 says returns 503 if Mongoose disconnected; actual code returns 200 always. PATTERNS correctly flags + Plan 13-04 says "DO NOT modify." Per "track planning discrepancies to v21", auto-track as v2.1 todo.

---

## AppRunnerInstanceRole Forward-Compat Verdict for Phase 14

**BROKEN as currently planned.** Required fix before execution: Plan 13-02 task 02-6 either grants nothing on Secrets Manager (Phase 14 adds the 3 specific ARNs) OR grants the 3 specific ARNs by name (Phase 14 only verifies, doesn't add).

SES `ses:SendEmail` on `Resource: '*'` (Phase 13) with comment "Phase 14 may scope further to verified identity ARN" — same shape but lower stakes since MAIL-02 doesn't carry an equivalent "exactly those identities" requirement. Track as L-5.

---

## Open Questions Flagged for User

1. **Does the project's gsd config accept `type="execute"`?** If not, all 30 tasks need a type swap.
2. **Atlas API key role upgrade** — does existing key have `Project Data Access Admin`, or accept manual-fallback as default?
3. **Are you OK with first `cdk deploy TeamSync-app` producing CREATE_FAILED** unless operator perfectly executes Option A?

---

## Independent Review Confirmation

Performed review fresh against artifacts on disk; did not load or trust the orchestrator's self-check verdict. The orchestrator's self-check missed:
- **Secrets Manager scope conflict** with Phase 14 SEC-02 (blocker)
- **First-deploy CREATE_FAILED path** buried in runbook prose with no plan-level task
- **Task type `execute`** that may not be a recognized enum value

Independent review revealed all three — exactly the "inline self-check" failure mode: when planner and checker share context, both miss the same forward-compat conflicts because both are anchored on Phase 13 in isolation. Phase 14's requirements were loaded into mine, not into the self-check's working set.
