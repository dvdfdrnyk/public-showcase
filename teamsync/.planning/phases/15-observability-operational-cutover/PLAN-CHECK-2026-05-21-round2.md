# Phase 15 Independent Plan-Check Report - Round 2

Date: 2026-05-21
Reviewer: Independent plan-checker (Claude Opus 4.7 1M context), round-2 re-verification
Scope: Verify revisions applied after round-1 findings (PLAN-CHECK-2026-05-21.md)
Mode: Adversarial / goal-backward verification

## Verdict: PASS-WITH-NOTES (unchanged from round 1)

No plan files were revised between round 1 and round 2. Git log for the Phase 15 directory since 2026-05-21 shows no commits after 2eaccda (the round-1 plan-check + OAuth-only pivot commit). The 3 MEDIUM and 5 LOW findings from round 1 therefore stand unmodified - each is now classified as NOT-ADDRESSED.

CONTEXT.md does NOT contain a post_plan_check_revision block. No revision occurred.

The plans remain coherent, deeply researched, and all 17 locked decisions still have implementing tasks. The architectural pivot to OAuth-only is correctly inherited (only OAuth-action enum values appear in Plan 15-01; no email/password references in cutover runbook or alarm definitions). No NEW HIGH defects detected. One NEW MEDIUM and one NEW LOW surfaced during cross-phase contract re-check.

Counts (round 2):
- HIGH (blockers): 0 (unchanged)
- MEDIUM (warnings; ship-quality concern): 4 (was 3; +1 new)
- LOW (informational): 6 (was 5; +1 new)

## Round-1 Findings Resolution Status

| Finding | Round-1 severity | Round-2 status |
|---|---|---|
| M-1: CronStatusPanel not wired into Settings page | MEDIUM | NOT-ADDRESSED |
| M-2: Intra-instance double-fire race | MEDIUM | NOT-ADDRESSED |
| M-3: Dual writer of bootstrap_failed (centralized-gate violation) | MEDIUM | NOT-ADDRESSED |
| L-1: Plans exceed task-count threshold | LOW | NOT-ADDRESSED |
| L-2: Plan 15-09 hardcodes AWS account ID | LOW | NOT-ADDRESSED |
| L-3: Plan 15-08 Task 08-4 fragile wrap-point | LOW | NOT-ADDRESSED |
| L-4: cron-status lease-expiry shown as wall-clock not countdown | LOW | NOT-ADDRESSED |
| L-5: Plan 15-10 Task 10-1 production-safety qualifier missing | LOW | NOT-ADDRESSED |

### M-1 evidence detail

Plan 15-07 line 25 still calls CronStatusPanel a "sibling admin Settings tab to Phase 14 EmailFailuresPanel". Line 30 says the parent Settings page gates visibility "per Phase 14 D-16 pattern". Line 319 (verification block) explicitly says hosting CronStatusPanel in the Settings page is OUT OF SCOPE. Line 331 (deferred-to-future) says "likely already done by Phase 14 Plan 14-07; verify there".

Verified against actual Phase 14 Plan 14-07 lines 267-275: Phase 14 creates /settings/email-failures as a STANDALONE Next.js route page, NOT a tab strip in a shared Settings layout.

Verified against actual code/src/app/settings/page.tsx line 108: existing tabs are pending/active/suspended account-state tabs only; NO admin tab strip exists in the parent Settings layout.

Result: CronStatusPanel will be created as an orphan component; admin operators cannot reach Scenario 3 Dry Run / Fire Now via UI. Still BLOCKS Scenario 3 UI path in Plan 15-10.

### M-2 evidence detail

grep for double-fire, mutex, in-process across all Phase 15 PLAN and CONTEXT files returns hits ONLY in the round-1 PLAN-CHECK file itself plus references to inter-instance prevention (15-CONTEXT line 108, 15-09 line 49). No new mitigation introduced. No documented accepted-risk note in CONTEXT.md deferred block. No v2.X todo created.

Plan 15-03 Task 03-1 and Plan 15-04 Task 04-3 still allow concurrent scheduler-tick + cron-fire on the same instance: both paths see the same lease-held state and both invoke runMorningDigest concurrently. Could send duplicate emails.

### M-3 evidence detail

Plan 15-05 line 33 still uses the self-contradictory phrasing: "This is the SOLE site that writes the bootstrap_failed flag (other than /api/admin/rebootstrap re-persistence on recovery failure - Plan 15-04 Task 04-7)".

No lib/bootstrap-state.ts helper introduced. Plan 15-04 Task 04-7 still writes bootstrap_failed directly (lines 543-552) AND Plan 15-05 Task 05-1 still writes it directly (lines 117-124). Two SOLE writers persist. No correctness defect (both use atomic upsert) but the centralized-gate pattern is violated.

### L-2 evidence detail

Plan 15-09 line 132 still contains the literal hardcoded ARN:
arn:aws:sns:us-east-1:<aws-account-id>:TeamSync-SchedulerAlerts

No aws sts get-caller-identity runbook step added to verify the account ID matches standard-teamsync.

### L-3 evidence detail

Plan 15-08 Task 08-4 still includes the conditional "IF consumer files do NOT exist (Phase 11/12 not yet executed): log a warning... Plan 15-10 verification checkpoint re-checks". But Plan 15-10 has NO scenario or sub-task that explicitly re-checks the EditorErrorBoundary wrap-point. Scenarios 1-8 cover scheduler / health / bootstrap / cutover / SES; the editor-boundary integration is silently dropped if Phase 11/12 is not ready at execute time.

### L-5 evidence detail

Plan 15-10 line 73 still says "Operator-executed in App Runner staging (or production with safe timing window)". Line 75 still says deploying with cron.schedule calls commented out is the "Better method". No explicit "use staging environment only" qualifier on the better-method option.

### Open Questions From Round 1 - Still Unanswered

Round-1 surfaced 5 open questions to the user (CronStatusPanel wiring, double-fire mitigation, DEFERRED interpretation, SNS topic ARN account ID, lease behavior during cdk-deploy). None resolved in CONTEXT.md or plans. All 5 remain open.

## New Findings (Surfaced During Round 2)

### NEW M-4 (MEDIUM): Plan 15-10 DEFERRED verdict not gated by Task 10-10 acceptance criterion

Where: Plan 15-10 Task 10-10 acceptance criteria (line 480) + Task 10-9 template (lines 327-363).

Issue: Round-1 raised this as L-class ambiguity. Re-reading Task 10-10 acceptance more carefully: the conditional close-todos block fires when "if any of Scenarios 1-8 FAILED in tasks 10-1 through 10-8, SKIP this task entirely". This explicitly checks for FAILED - but NOT for DEFERRED.

The 15-VERIFICATION.md template (Task 10-9) allows three verdicts: PASSED / FAILED / DEFERRED. Task 10-3 line 151 explicitly anticipates a DEFERRED outcome for the sendDigestToGit sub-step if Phase 12 has not yet executed.

If Scenario 3 sub-step is DEFERRED and all other scenarios PASS, Task 10-10 literal acceptance criterion would proceed to close the 3 todos. But the v2.0 release gate should NOT ship if Phase 12 is not integrated.

Severity escalation rationale (LOW to MEDIUM): on re-reading the actual Task 10-10 wiring, the bug is more concrete than round-1 captured. The literal condition mismatch between "ALL passing" (Task 10-9 line 310 prose) and "any FAILED" (Task 10-10 acceptance criterion line 480) means an automated execution flow could mark v2.0 READY-TO-SHIP with DEFERRED scenarios still outstanding.

Recommendation: Either (a) tighten Task 10-10 acceptance to "if any scenario verdict is FAILED or DEFERRED, SKIP", OR (b) restrict the VERIFICATION.md verdict vocabulary to PASSED/FAILED only and force DEFERRED scenarios to be re-attempted before release-gate evaluation.

### NEW L-6 (LOW): Heartbeat-only design surprises operator during parallel-run

Where: Plan 15-02 Task 02-1 lease.ts heartbeatLease + Plan 15-03 Task 03-1 scheduler.ts boot logic.

Issue: Plan 15-03 line 149-154 starts setInterval(heartbeatLease, 60_000) UNCONDITIONALLY at scheduler boot, even when initial acquireLease() fails. heartbeatLease() returns false harmlessly if not the holder - correct. But there is no path to TRY to acquire the lease on subsequent heartbeat ticks. Plan 15-03 line 65 of must_haves justifies as "next tick isLeaseHolder() check will probe + acquire opportunistically".

Re-reading scheduler.ts Task 03-1 lines 99-136 (fireWithLeaseAndAudit): the function ONLY checks isLeaseHolder(), never calls acquireLease() on a tick. Consequence: if App Runner container boots while local Docker holds the lease, App Runner NEVER fires crons until local Docker shuts down AND its lease expires (5min later). For a typical 1-2 day parallel-run window, App Runner never fires crons.

This is BEHAVIORALLY CORRECT for the parallel-run use case (one instance fires until handoff). But Fire Now from App Runner side during parallel-run returns 503 lease_unavailable consistently for 1-2 days - surprising operator experience.

Severity: LOW (operator-experience papercut, not a correctness bug).

Recommendation: Add a runbook line in Plan 15-09 cutover step 7: "Note: during parallel-run, Fire Now from App Runner admin panel will return 503 lease_unavailable until local Docker shuts down. This is expected." OR: scheduler.ts could call acquireLease() on every Nth heartbeat tick when not the holder (opportunistic takeover).

## Cross-Phase Contract Verification

| Contract | Plans referenced | Status |
|---|---|---|
| Cutover runbook uses GitHub-OAuth-only flow (no email/password) | 15-09, 15-10 | OK |
| SchedulerLease MongoDB collection is PERMANENT concurrency guarantee (5-min TTL) | 15-01, 15-02 | OK |
| /api/health overhaul closes v2.1-health-endpoint-db-aware todo | 15-04, 15-10 | OK |
| CloudWatch metric filter matches actual scheduler.ts log line "midnight reset" | 15-03, 15-06 | OK |
| Phase 12 dependency: sendDigestToGit wrapped in dryRun gate | 15-03 | OK with DEFER fallback |
| Phase 13 dependency: App Runner stack extends; no new CDK stack | 15-06 | OK |
| Phase 14 dependency: SES production access verification | 15-09, 15-10 | OK |
| Phase 14 dependency: Anthropic graceful-fallback by reference (D-15) | 15-10 | OK |
| david@example.com wired as SNS endpoint for v2.0 + forward-flag note | 15-06, 15-09 | OK |
| system_config "bootstrap" key coexists with v1 "bootstrapped" marker key | 15-01, 15-04, 15-05 | OK |

### Contract Detail Notes

- grep for password / sign-up / register returns ZERO content-relevant matches in any Phase 15 PLAN file. Plan 15-01 Phase 10 enum lists oauth_signin, oauth_link, oauth_unlink (post-pivot v2.0).
- Plan 15-01 Task 01-1 line 85 sets TTL expireAfterSeconds 0. Plan 15-02 Task 02-1 line 62 sets LEASE_TTL_MS to 5 minutes. D-05 permanent canonical guarantee stated in Plan 15-02 must_haves line 30.
- Plan 15-04 Task 04-1 covers: connectDB check, readyState check, SystemConfig.bootstrap_failed check, db_connect_failed catch path. Plan 15-10 Task 10-10 includes git-mv to close the v2.1 health-endpoint todo.
- Plan 15-03 Task 03-1 line 183 and Plan 15-06 Task 06-2 line 170 both use the Firing midnight reset literal. AuditLog action cron_fired_reset_today (semantic name) is preserved per D-11. Asymmetry is intentional design.
- Plan 15-03 Task 03-3 line 323 wraps sendDigestToGit in if-not-dryRun. Plan 15-10 Task 10-3 line 151 includes explicit DEFER fallback if Phase 12 has not yet executed.
- Plan 15-06 Task 06-2 modifies infra/lib/stacks/app-stack.ts additively (no new stack).
- Plan 15-09 Task 09-1 line 96-104 includes aws sesv2 get-account check; Plan 15-10 Scenario 8 mirrors. Both correctly handle FAILED to ship-blocked.
- Plan 15-10 Task 10-6 references 14-VERIFICATION.md. Verified that file does NOT yet exist (Phase 14 has not executed). Acceptance criterion correctly flags missing-file path as FAILED to ship-BLOCKED.
- Plan 15-06 Task 06-1 sets schedulerAlertsEmail default with JSDoc forward-flag pointing at the email-alias migration todo. Plan 15-09 line 138-145 documents the swap procedure in the runbook.
- Plan 15-01 Task 01-3 line 186-189 explicitly documents the two-keys-no-conflict design. Plans 15-04 and 15-05 all read/write the bootstrap key; legacy bootstrapped key is untouched.

All cross-phase contracts are concretely specified with correct names, paths, and decision references.

## Adversarial Re-Check Performed

1. Grepped for stale email/password references across all 10 PLAN files - ZERO content matches; OAuth-only pivot honored.
2. Grepped for oauth references - confirmed only Phase 10 enum values surface (no Phase 15 code paths touch auth).
3. Verified log-line propagation: Plan 15-03 (4 hits), Plan 15-06 (4 hits), Plan 15-09 (manual-filter CLI block) - all consistent with midnight reset.
4. Verified account_id sentinel 000000000000000000000000 is used in scheduler.ts (Plan 15-03 line 85), health route (Plan 15-04 line 101), server.ts (Plan 15-05 line 70).
5. Cross-checked Plan 15-07 parent-Settings-tab-strip assumption against actual code/src/app/settings/page.tsx (line 108: only account-state tabs) and Phase 14 Plan 14-07 (standalone /settings/email-failures route). Confirmed M-1 root cause persists.
6. Verified Plan 15-10 acceptance criteria do NOT match prose intent for DEFERRED handling - surfaced as new M-4.
7. Walked through lease acquire flow during parallel-run cutover window - surfaced new L-6.
8. Verified <aws-account-id> is still the hardcoded ARN account ID (L-2 unresolved).
9. Verified dependency/wave graph (1, 2, 2, 3, 3, 3, 4, 4, 5, 6) - no cycles, no broken refs, no forward references.
10. Re-counted tasks per plan: 15-01 (7), 15-02 (2), 15-03 (6), 15-04 (8), 15-05 (2), 15-06 (3), 15-07 (2), 15-08 (5), 15-09 (1), 15-10 (10).

## Cumulative Defect Inventory (Round 2)

### MEDIUM (4)

- M-1: CronStatusPanel not wired into Settings page (NOT-ADDRESSED - same severity as round 1)
- M-2: Intra-instance double-fire race condition (NOT-ADDRESSED - same severity as round 1)
- M-3: Dual writer of bootstrap_failed (NOT-ADDRESSED - same severity as round 1)
- M-4 (NEW): Plan 15-10 Task 10-10 acceptance criterion does not gate on DEFERRED scenarios; allows premature todo-closure + ship-gate-PASSED with deferred sub-steps outstanding

### LOW (6)

- L-1: Multiple plans exceed task-count threshold (NOT-ADDRESSED)
- L-2: Plan 15-09 hardcodes AWS account ID <aws-account-id> + missing aws sts get-caller-identity verification step (NOT-ADDRESSED)
- L-3: Plan 15-08 Task 08-4 fragile wrap-point + Plan 15-10 has no re-check scenario for EditorErrorBoundary integration (NOT-ADDRESSED)
- L-4: cron-status lease-expiry shows wall-clock, not countdown (NOT-ADDRESSED - design-audit-wave acceptable)
- L-5: Plan 15-10 Task 10-1 lacks staging-environment-only qualifier; dangerous code-deploy method labeled "Better" (NOT-ADDRESSED)
- L-6 (NEW): Heartbeat-only design means App Runner never fires crons during parallel-run window until local Docker shuts down; runbook should call this out explicitly

## Recommendation

For execute: PROCEED-WITH-CAUTION (PASS-WITH-NOTES). The 4 MEDIUM defects do NOT block execute, but each has a specific operator-time mitigation:

1. M-1 mitigation: Operator manually creates a route or temporary navigation entry to /settings/cron-status mounting CronStatusPanel during cutover (matches Phase 14 /settings/email-failures route pattern). 5-minute fix during execute. Capture in 15-VERIFICATION.md Scenario 3 prerequisites.

2. M-2 mitigation: Accept as v2.0 risk per round-1 recommendation. Operator should AVOID clicking Fire Now within ~1 min of scheduled cron times. Add to v2.1 todo backlog as new file like .planning/todos/pending/2026-05-21-v21-intra-instance-double-fire-mitigation.md.

3. M-3 mitigation: Accept the dual-writer for v2.0. Both writers use atomic upsert so no correctness defect; the centralized-gate violation is architectural-tidiness. Add as v2.1 todo if desired.

4. M-4 mitigation: Operator clarifies before Plan 15-10 execute begins: any DEFERRED verdict in 15-VERIFICATION.md equals ship-BLOCKED until DEFERRED scenarios are re-run and PASS. Capture in 15-VERIFICATION.md preamble.

The 6 LOW defects are nice-to-haves; L-2 and L-6 are most worth fixing pre-execute (5-min runbook edits).

For v2.0 ship: All 4 MEDIUM defects have operator-time mitigations. 3 are inherited from round 1 (M-1, M-2, M-3); M-4 is a documentation-clarity issue. None block execute. Round-1 verdict PASS-WITH-NOTES stands. Round-2 surfaces 1 additional MEDIUM and 1 additional LOW but no escalation to BLOCKER.

If the user requires no MEDIUM defects before execute, return to planner with the M-1 wiring + M-4 acceptance-criterion fix as the minimum revision set. M-2 and M-3 require user decision (accept-as-risk vs. mitigate-now).

## Independent Review Confirmation

I am Claude Opus 4.7 (1M context), spawned as an independent round-2 plan-check agent. For round 2 I:

- Verified git log shows NO revision commits between round 1 and round 2; the directory was last touched at commit 2eaccda (the round-1 plan-check + OAuth pivot commit itself).
- Re-read all 10 PLAN.md files, 15-CONTEXT.md, and round-1 PLAN-CHECK file.
- Verified absence of post-plan-check-revision block in CONTEXT.md.
- Cross-checked Plan 15-07 parent-Settings-tab-strip assumption against actual code (settings/page.tsx) and Phase 14 Plan 14-07. Confirmed M-1 unresolved.
- Re-walked dependency/wave graph - no cycles, no broken refs.
- Re-verified log-line correction propagation (midnight reset literal across Plan 15-03 + 15-06).
- Re-counted tasks per plan.
- Surfaced M-4 (DEFERRED verdict not gated by acceptance criterion).
- Walked through lease acquire flow during parallel-run cutover - surfaced L-6.
- Verified all cross-phase contracts to Phase 12, 13, 14 are concretely specified.

No PLAN.md or CONTEXT.md files were edited during this review (output-only).

The plans remain READY for execute with the same caveats as round 1, plus M-4 (acceptance-criterion gap on DEFERRED scenarios). No round-2 revision is required to proceed if the user accepts the same risk posture as after round 1.

---

Round-2 independent plan-check artifact
Generated: 2026-05-21
Reviewer: Claude Opus 4.7 (1M context) - independent agent, round-2 re-verification
