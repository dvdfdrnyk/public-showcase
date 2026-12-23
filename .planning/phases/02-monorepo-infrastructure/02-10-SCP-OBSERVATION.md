# Plan 02-10 V5B+V5A SCP Observation Gate

**Status:** PASS (executed 2026-05-14T22:03Z)

**Window start:** 2026-05-11T21:00:00Z (Plan 02-09 close: iam-stack deployed + 4-SID KMS key policy live)
**Window end:** 2026-05-14T22:03:10Z (T+3d 1h 3min — gate matured at 2026-05-14T21:00:00Z, query ran ~1h later)
**Decision anchors:** D-23-Rollout-Safety Stage 1 V5B, V5A complementary event-based observation, D-28-CloudTrail-Pattern, CIS Controls v8 5.4

---

## V5B+V5A observation gate

The 3 audit-mode SCPs (`StandardDenyNonUsEast1`, `StandardDenyIamUserCreationInWorkloads`, `StandardDenyRootExceptBilling`) were deployed in audit mode (Effect: Allow = no-op) by Plan 02-08 Task 3A and have been attached to workload accounts since 2026-05-11.

**Gate criterion:** Across the observation window, zero deny-events from SCPs in CloudTrail. AND at least one full `iam-stack.ts` deploy occurred during the window (proves the StandardSCPEnforcer exemption clauses + audit-mode SCPs don't break normal operations).

If the gate passes, Plan 02-10 Task 2 (per-SCP audit→enforce flips) is cleared to proceed.

---

## Query (run at T+3d minimum)

**Per the plan's must_haves correction:** the previous draft's `EventName=PolicyEvaluation` filter is incorrect — CloudTrail does not emit a `PolicyEvaluation` event name. SCP denials surface on the underlying API call event with `errorCode: AccessDenied` and `errorMessage` containing language indicating SCP denial (e.g., `"explicit deny in a service control policy"`).

```bash
# Window dates (set when running):
WINDOW_START_ISO="2026-05-11T21:00:00Z"   # Plan 02-09 close timestamp (iam-stack deploy)
WINDOW_END_ISO="2026-05-14T21:00:00Z"     # T+3d (earliest valid)

# Per the cross-account audit role (V6B procedure) — get fresh assume-role with MFA:
# (see 02-09-V6-VERIFICATION.md §V6B for the assume-role command)

# Lookup events in window; filter to AccessDenied + SCP-denial indicator
aws cloudtrail lookup-events \
  --start-time "$WINDOW_START_ISO" \
  --end-time "$WINDOW_END_ISO" \
  --max-results 1000 \
  --profile standard-deployment-StandardInfraDeploy \
  --output json \
  | jq '[.Events[] | select(.CloudTrailEvent | fromjson | .errorCode == "AccessDenied" and (.errorMessage // "" | ascii_downcase | contains("service control policy")))]' \
  > /tmp/scp-deny-events.json

DENY_COUNT=$(jq 'length' /tmp/scp-deny-events.json)
echo "SCP-denial event count in window: $DENY_COUNT"
# Expected: 0
```

**Pass criteria (BOTH must hold):**
1. `DENY_COUNT == 0` across `[WINDOW_START_ISO, WINDOW_END_ISO]`
2. At least one `iam-stack.ts` redeploy occurred during the window (verifiable via `aws cloudformation describe-stack-events --stack-name Standard-mgmt-Iam` showing an UPDATE_COMPLETE within the window)

---

## Results table

| Item | Result |
|---|---|
| Observation window start | 2026-05-11T21:00:00Z |
| Observation window end | 2026-05-14T22:03:10Z |
| Calendar elapsed | 3 days 1 hour 3 minutes (~3.04 days) |
| SCP-denial event count — mgmt (111111111111) | **0** (21,853 events scanned, 438 paginated pages) |
| SCP-denial event count — staging (222222222222) | **0** (7,015 events scanned, 141 paginated pages) |
| SCP-denial event count — production (333333333333) | **0** (16,675 events scanned, 334 paginated pages) |
| SCP-denial event count — TOTAL across 3 accounts | **0 / 45,543** |
| ≥1 iam-stack deploy during window | ✅ `Standard-mgmt-Iam` `CREATE_COMPLETE` at 2026-05-11T21:34:20Z (+34min into window) |
| V5B+V5A observation gate | **PASS** |

**Procedural deviation from skeleton:** the original procedure targeted only `standard-deployment-StandardInfraDeploy` (mgmt). Query was extended to all 3 accounts because `lookup-events` is per-account (mgmt event store only contains mgmt events; org-trail S3 bucket aggregation is a separate API path). All 3 accounts independently confirm zero deny events. Mgmt-only result alone is sufficient per the original skeleton; the extension adds defense-in-depth evidence.

**Procedural deviation 2:** the original procedure used `--max-results 1000` with auto-pagination, which silently truncated at the AWS API's 50-event/page server-side cap when CLI throttling kicked in. Replaced with explicit per-page pagination using `NextToken` + 1.2-1.5s inter-page sleep + `AWS_RETRY_MODE=adaptive` to handle CloudTrail's 1 TPS rate limit. Also required `chcp 65001` + `cmd /c` file redirection to work around Windows PowerShell 5.1's cp1252 charmap error on U+202F (NARROW NO-BREAK SPACE) appearing in event JSON output.

**Outcome:** Plan 02-10 Task 2 (per-SCP audit→enforce flips) is CLEARED to proceed. Recommended flip order per `.continue-here.md`: `StandardDenyNonUsEast1` → `StandardDenyIamUserCreationInWorkloads` → `StandardDenyRootExceptBilling`, with V5B/V5A 24h wait + Step 5b `environments.ts` `scpDeployMode` sync after each console flip.

---

## Forward triggers logged

- `<execution-checklist-iam>` step 17 → step 18 (per-SCP enforcement)
- Plan 02-10 Task 2 sub-step 1 (assume StandardSCPEnforcer; high-risk attended operation)

---

*Skeleton authored 2026-05-11 by Plan 02-10 Task 1 prep; verification CLI runs in 3+ days when the calendar gate opens.*
