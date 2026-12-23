# Phase 15 Independent Plan-Check Report

Date: 2026-05-21
Reviewer: Independent plan-checker (Claude Opus 4.7 1M context)
Scope: All Phase 15 plans (15-01 through 15-10)
Mode: Adversarial / goal-backward verification

## Verdict: PASS-WITH-NOTES

Plans are coherent, deeply researched, and correctly trace user decisions D-01..D-17 to implementing tasks. The corrected Firing midnight reset log line is consistently propagated through all relevant plans (15-03, 15-06). SchedulerLease race-safety is sound. Cutover/rollback runbook is comprehensive. However, 3 MEDIUM defects and 5 LOW defects require attention before or during execute.

Counts:
- HIGH (blockers): 0
- MEDIUM (warnings; ship-quality concern): 3
- LOW (informational): 5

## Goal-Backward Findings Table

| Phase requirement | Decision | Covering plan(s) | Status |
|---|---|---|---|
| OBS-01 CloudWatch log ingestion | (App Runner native) | 15-06 log group reference | COVERED |
| OBS-02 Metric filter on scheduler firing | D-01 | 15-06 Task 06-2 + 15-03 Task 03-1 | COVERED |
| OBS-03 25hr SNS alarm | D-02, D-03 | 15-06 Task 06-2 | COVERED |
| OBS-04 /api/health probe | D-12 | 15-04 Task 04-1 | COVERED |
| OPS-01 Cron jobs on App Runner | D-04..D-07, D-08..D-10 | 15-02, 15-03, 15-04, 15-07 | COVERED |
| OPS-02 Anthropic graceful fallback | D-15 | 15-10 Task 10-6 by reference | COVERED-BY-REFERENCE |
| OPS-03 First-run bootstrap idempotent | D-13 | 15-04 Task 04-7, 15-05 | COVERED |
| HOST-05 Cutover Docker to App Runner | D-16, D-17 | 15-09 + 15-10 Task 10-7 | COVERED |
| D-01 Hybrid alarm strategy | D-01 | 15-06 Task 06-2 | COVERED |
| D-02 SNS topic + david@example.com + forward-flag | D-02 | 15-06 Task 06-1 + 15-09 | COVERED |
| D-03 Alarm thresholds (25h, datapoints=1, BREACHING) | D-03 | 15-06 Task 06-2 | COVERED |
| D-04 SchedulerLease schema | D-04 | 15-01 Task 01-1 + 15-02 Task 02-1 | COVERED |
| D-05 Lease permanent canonical guarantee | D-05 | 15-02 must_haves.truths | COVERED |
| D-06 Instance UUID generation | D-06 | 15-02 Task 02-1 | COVERED |
| D-07 Lease + cutover interaction | D-07 | 15-02 + 15-09 | COVERED |
| D-08 Admin Cron Status tab | D-08 | 15-07 Task 07-1 | COVERED (M-1: NOT wired into Settings page) |
| D-09 Dry-run plumbing per cron | D-09 | 15-03 Tasks 03-2/03-3/03-4 + tests | COVERED |
| D-10 /api/admin/cron-fire endpoint | D-10 | 15-04 Task 04-3 | COVERED |
| D-11 7 new AuditLog actions | D-11 | 15-01 Tasks 01-5/01-6/01-7 | COVERED |
| D-12 /api/health overhaul | D-12 | 15-04 Task 04-1 | COVERED |
| D-13 Bootstrap failure persistence + recovery | D-13 | 15-04 Task 04-7 + 15-05 Task 05-1 | COVERED |
| D-14 App-wide try/catch resilience audit | D-14 | 15-08 Tasks 08-1..08-5 | COVERED (L-3: Task 08-4 fragile) |
| D-15 Anthropic OPS-02 by reference | D-15 | 15-10 Task 10-6 | COVERED |
| D-16 Cutover runbook + go/no-go | D-16 | 15-09 Task 09-1 | COVERED |
| D-17 Rollback procedure | D-17 | 15-09 Task 09-1 + 15-10 Task 10-7 | COVERED |

All 17 locked decisions have implementing tasks. No deferred-idea scope creep detected.

## SchedulerLease Race-Condition Analysis

Verdict: SOUND (no defects)

Scenario A - Two instances acquire concurrently on fresh DB
Both run findOneAndUpdate with upsert. MongoDB serializes via unique index on lease_key. Winner inserts, returns own holder_id, returns true. Loser hits E11000, caught, returns false. PASS.

Scenario B - Lease expired; two instances take over
Filter or-clause matches existing expired doc. Winner replaces holder_id. Loser sees filter mismatch (expires_at now future), tries insert, E11000, returns false. PASS.

Scenario C - Holder crashes without releasing
TTL index deletes doc once expires_at less than now (60s polling). Compensation: acquireLease filter checks expires_at directly. 5min TTL means at most 5min dead time.

Scenario D - Network partition
Holder loses DB for over 5min, heartbeatLease returns false. Another instance acquires expired lease. When original reconnects, isLeaseHolder returns false (correct). No split-brain.

Scenario E - Intra-instance double-fire (M-2)
If /api/admin/cron-fire is called at the same moment as scheduled tick on SAME instance, BOTH invoke the cron function concurrently. Both paths see lease-held=true. Morning-digest could send duplicate emails.

Scenario F - Heartbeat vs TTL alignment
Heartbeat every 60s, TTL of 5min: 5 chances to renew. Safe margin.

Overall: lease design correct. Scenario E is a separate concern (M-2), not a lease defect.

## Log-Line Correction Propagation Check

User-flagged: scheduler.ts:39 actual log line is [scheduler] Firing midnight reset (NOT Firing reset-today).

| Location | Uses midnight reset correctly? |
|---|---|
| 15-03 Task 03-1 scheduler.ts wrap | YES (line 184) |
| 15-03 must_haves.truths D-01 | YES (line 48) |
| 15-06 Task 06-2 CDK metric filter | YES (line 170) |
| 15-06 acceptance criteria | YES (line 238) |
| 15-RESEARCH.md Q1 | YES (line 28-37) |
| AuditLog action name | CORRECTLY divergent: cron_fired_reset_today (semantic name per D-11) |

Result: PERFECT propagation. Log-line correction consistently applied to CloudWatch filters and scheduler.ts. AuditLog action cron_fired_reset_today deliberately preserved for v1 enum semantic consistency. The asymmetry is intentional design.

No cross-wiring defect detected.

## Cutover / Rollback Safety Verdict

Verdict: SAFE (with one execute-time gap)

Strengths:
1. TTL prep (300s) lowered 24h+ before cutover
2. Go/no-go criteria explicit (GREEN/YELLOW/RED table)
3. Parallel-run safety via lease - both instances run; only one fires crons
4. Same-hostname rollback (no PWA reinstall needed)
5. DR fallback documented with tunnel placeholder
6. Manual metric-filter fallback if CDK attachment fails
7. Bootstrap recovery flow documented
8. SES production access verification CLI captured
9. SNS subscription confirmation step explicit

Gaps:
1. App Runner ARN account ID hardcoded (15-09 line 132): arn:aws:sns:us-east-1:<aws-account-id>:TeamSync-SchedulerAlerts - verify matches standard-teamsync account (LOW)
2. No explicit abort-cutover path if /api/health 503 after DNS propagation (LOW)
3. Rollback duration claim (under 10min total) tight but feasible (LOW)
4. No MongoDB Atlas IP allowlist verification in pre-cutover - needs both local-Docker host IP AND App Runner egress during parallel-run (LOW; Phase 13/14 concern)

## Defects Found

### MEDIUM (3)

M-1: CronStatusPanel not wired into Settings page

- Where: Plan 15-07 line 319 + Plan 15-08 (no integration task)
- Issue: Plan 15-07 creates CronStatusPanel.tsx but explicitly defers integration: actually hosting CronStatusPanel in the Settings page is OUT OF SCOPE for this plan; the parent Settings layout integration is a Plan 15-08 concern or deferred entirely if Phase 14 EmailFailuresPanel was integrated already. Plan 15-08 covers error boundaries, NOT Settings page integration.
- Impact: If unwired, Scenario 3 (Plan 15-10) cannot execute via the UI. Operator would need curl, contradicting D-08 admin Settings tab requirement.
- Recommendation: Either (a) add Task 07-3 wiring CronStatusPanel into Settings layout, OR (b) confirm Phase 14 Plan 14-07 creates the tab strip and add one-line slot-in task, OR (c) explicitly add as Plan 15-10 Scenario 3 prerequisite check.

M-2: Intra-instance double-fire race condition

- Where: Plan 15-04 Task 04-3 (cron-fire) + Plan 15-03 Task 03-1 (scheduler)
- Issue: If scheduled cron tick fires at exact moment operator clicks Fire Now on SAME App Runner instance, both paths see lease-held=true and BOTH invoke runMorningDigest. Morning-digest could send duplicate emails. Auto-detect could create duplicate Update docs. Reset-today is idempotent.
- Impact: Low probability (timing collision rare) but high blast radius if it occurs (duplicate emails to all team members).
- Recommendation: Either (a) add in-process mutex per cron name shared between scheduler.ts and cron-fire route, OR (b) document as accepted v2.0 risk in CONTEXT.md + add to v2.X deferred. Currently neither is done.

M-3: Wave-3 parallel plans share file dependency (centralized-gate violation)

- Where: Plan 15-04 Task 04-7 (rebootstrap route) + Plan 15-05 Task 05-1 (server.ts wrap)
- Issue: Both write to SystemConfig.bootstrap_failed. 15-05 declares itself SOLE site that writes the bootstrap_failed flag, but acknowledges 15-04 also writes - contradictory phrasing. Both wave 3 parallel; no depends_on relationship.
- Impact: No correctness defect (both use atomic upsert). Design has two SOLE writers, contradicting centralized-gate pattern (Pattern 2).
- Recommendation: Either (a) introduce lib/bootstrap-state.ts helper for setBootstrapFailed/clearBootstrapFailed, OR (b) accept dual-writer with explicit CONTEXT.md note.

### LOW (5)

L-1: Multiple plans exceed task-count threshold
- Plans 15-01 (7 tasks), 15-04 (8), 15-08 (5), 15-10 (10) all exceed 2-3 target per plan-checker dimension 5.
- 15-10 is justified (verification with 8 scenarios + 2 closure tasks).
- 15-01 could split into models (01-1..01-4) and AuditLog widening (01-5..01-7).
- 15-04 could split into health + cron-fire and cron-status + rebootstrap.
- Risk: Execute quality may degrade in large plans. Not strictly blocking.

L-2: Plan 15-09 hardcodes AWS account ID in runbook
- Line 132: arn:aws:sns:us-east-1:<aws-account-id>:TeamSync-SchedulerAlerts
- Should match the standard-teamsync account. If not, verification fails silently.
- Recommendation: Add runbook step to verify account ID via aws sts get-caller-identity.

L-3: Plan 15-08 Task 08-4 fragile wrap-point assumption
- Task 08-4 wraps CodeFileEditor with EditorErrorBoundary only if Phase 11/12 consumer files exist.
- Plan 15-10 verification scenarios do not include a re-check for EditorErrorBoundary integration.
- Recommendation: Add verification step in Plan 15-10 (or extend scenario 3) that re-checks editor error boundary wrapping.

L-4: Plan 15-04 Task 04-5 cron-status missing lease-expiry countdown clarity
- Response includes leaseExpiresAt (ISO timestamp) but D-08 implies a countdown display.
- Frontend (Plan 15-07) shows wall-clock display, not countdown.
- Impact: UX degradation only.
- Recommendation: Defer to design audit wave; not ship-blocking.

L-5: Plan 15-10 Task 10-1 (Scenario 1) lacks production-safety qualifier
- Suggests deploying a build with cron.schedule calls commented out - dangerous for production.
- Recommendation: Add explicit use staging environment only qualifier OR exclusively use the CloudWatch set-alarm-state shortcut.

## Release-Gate Criteria Clarity Verdict

Verdict: ADEQUATE (with one ambiguity)

Plan 15-10 has explicit v2.0 release gate sign-off section in 15-VERIFICATION.md template, with 8 scenario verdicts (PASSED/FAILED/DEFERRED) and overall READY TO SHIP / BLOCKED status. Cross-phase prerequisites listed. Todo closures gated on all-pass.

Ambiguity: What does DEFERRED mean for release-gate?
- Scenario 3 has a DEFERRED sub-step path if Phase 12 not yet executed.
- Per planning wave (v2.0), Phase 12 executes BEFORE Phase 15, so DEFERRED unlikely in practice.
- But if ANY scenario is DEFERRED at execute-time, is v2.0 ship blocked? Current binary READY/BLOCKED does not account.
- Recommendation: Clarify - any DEFERRED equals BLOCKED, period.

## Open Questions Flagged for User

1. CronStatusPanel Settings page integration (M-1): Is the parent Settings tab strip integrated by Phase 14 Plan 14-07, or does Phase 15 need to add this? Confirm before execute.

2. Intra-instance double-fire (M-2): Acceptable v2.0 risk, or add mitigation now? Recommendation: document as known accepted risk in CONTEXT.md + add to v2.1 todo backlog. Probability is low (around 1min collision window per day) and lease primary purpose is inter-instance protection.

3. DEFERRED scenario interpretation (release-gate ambiguity): Clarify whether DEFERRED counts as ship-blocker or ship-allowing-with-followup.

4. SNS topic ARN account ID (L-2): Confirm <aws-account-id> matches <aws-profile>. If not, runbook needs templating.

5. Lease behavior during cdk-deploy: When CDK deploys new App Runner image, App Runner restarts the container. Old container holds lease until expires_at (5min). New container acquireLease fails until expiry. Crons could miss 1 firing during deploy. Acceptable v2.0 behavior? Read: yes, given 24h cron cadence + 5min lease window.

## Independent Review Confirmation

I am Claude Opus 4.7 (1M context), spawned as an independent plan-check agent. I performed the following:

- Read all 10 PLAN.md files in full
- Read 15-CONTEXT.md (17 locked decisions)
- Read 15-RESEARCH.md (12 questions resolved)
- Read 15-PATTERNS.md (12 patterns inventoried)
- Verified the actual scheduler.ts:39 log line - confirmed [scheduler] Firing midnight reset
- Traced each D-XX decision to implementing task(s)
- Walked through 6 lease race-condition scenarios manually
- Audited dependency graph (wave assignments, depends_on chain)
- Counted tasks per plan + assessed scope per dimension 5 thresholds
- Verified cross-phase dependencies (Phase 10/12/13/14 not yet executed; chained correctly)
- Cross-checked log-line correction propagation across 15-03, 15-06, 15-RESEARCH, 15-PATTERNS

No PLAN.md or CONTEXT.md files were edited during this review (output-only).

The plans are READY for execute provided the 3 MEDIUM defects are addressed:
- M-1 (CronStatusPanel wiring) - should fix before execute
- M-2 (double-fire race) - accept as v2.0 risk OR mitigate
- M-3 (dual writer of bootstrap_failed) - accept OR introduce helper lib

Low defects are nice-to-haves or execute-time discoveries.

---

Independent plan-check artifact
Generated: 2026-05-21
Reviewer: Claude Opus 4.7 (1M context) - independent agent
