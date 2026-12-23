# Phase 5.1 Observability — CloudWatch Alarm Specifications

**Status:** Specification only (deferred execution).
**Captured:** Phase 5.1 Plan 05, 2026-05-13.
**Phase scope reference:** 5.1-CONTEXT.md `<decisions>` "Claude's Discretion" — CloudWatch alarm thresholds for `classifier_error` and `pending_classification` lifetime.

CDK infrastructure to create these alarms is OUT OF SCOPE for Phase 5.1 (per CONTEXT.md `<canonical_refs>` — risk-engine compute/math UNTOUCHED, no infra/ CDK changes in scope). This doc captures the spec so a future phase (Phase 6 monitoring stack expansion, or a dedicated observability phase) can land the alarms without re-deriving thresholds from first principles.

## Alarm 1: classifier_error rate

**Trigger:** `classifier_error fail-closed (D-08)` log lines exceed **1% of refresh attempts** in any rolling **24-hour window**.

**Source:** nestjs-pino structured log lines emitted by `EligibilityService.evaluate` under the D-08 fail-closed path (`apps/api/src/eligibility/eligibility.service.ts:185-208`). Match pattern:

- **Error counter:** log message contains `"classifier_error fail-closed (D-08)"`.
- **Total-refresh counter:** log message starts with `"eligibility: user="` AND contains `" outcome="` (every successful or successful-with-rejection eligibility evaluation emits this final summary line).

**Implementation hint (CloudWatch Logs Insights):**

```
fields @timestamp, @message
| filter @message like /classifier_error fail-closed/
| stats count() as errors by bin(24h)
```

Compared against the total-refresh counter from the same window:

```
fields @timestamp, @message
| filter @message like /eligibility: user=/ and @message like /outcome=/
| stats count() as total_refreshes by bin(24h)
```

Alarm fires when `errors / total_refreshes > 0.01` (1%).

**Severity:** WARN — operations team investigates; no auto-rollback. A spike indicates either a Plaid SDK shape change, a regression in `strategy-classifier.ts`, or upstream data corruption.

**Action:** page on-call (PagerDuty / Slack via Lambda subscriber). Investigation runbook: pull the `errMsg` and `holdingCount` / `securityCount` fields from the structured log payload (T-5.1-PII1 redacted — no raw holdings logged), correlate with recent Plaid SDK version bumps or schema migrations.

## Alarm 2: pending_classification lifetime

**Trigger:** any user remains in `outcome='pending_classification'` for **> 48 hours**.

**Source:** SQL query on `eligibility_evaluations` table. The D-07 grace window per `apps/api/src/eligibility/eligibility.service.ts:283-313` is 24 hours — the first observation of a lone-leg-no-cover lands as `pending_classification`, and the next refresh either confirms (→ `hard_reject`) or self-heals (→ `eligible`). If a user remains pending past **2× the grace window**, their refresh pipeline has stalled (refresh failures, Plaid webhook drops, scheduled-refresh cron failure) — investigation needed.

**Implementation (PostgreSQL):**

```sql
SELECT e.user_id, MAX(e.evaluated_at) AS latest_evaluated_at
FROM eligibility_evaluations e
GROUP BY e.user_id
HAVING (
  SELECT outcome FROM eligibility_evaluations
  WHERE user_id = e.user_id
  ORDER BY evaluated_at DESC
  LIMIT 1
) = 'pending_classification'
AND MAX(e.evaluated_at) < NOW() - INTERVAL '48 hours';
```

Alternative implementation via CloudWatch Logs Insights (if relying on log lines instead of DB query — useful for blue/green deployments where the DB read path is restricted):

```
fields @timestamp, @message
| filter @message like /outcome=pending_classification/
| stats max(@timestamp) as latest by user
| filter latest < now() - 48h
```

**Severity:** INFO — review user portfolio manually (likely a long-running multi-leg ambiguity OR a stalled refresh pipeline).

**Action:** weekly digest to operations Slack channel. Manual remediation playbook:
1. Confirm the user's Plaid item is still active (`plaid_items.status='active'`, `last_refresh_at` recent).
2. If the refresh pipeline is healthy, the lone-leg detection is persistent — the user has held a partial multi-leg position for > 48h. Escalate to operations review.
3. If the refresh pipeline is unhealthy (recent webhook failures, scheduled-refresh failures), prioritize the upstream fix; eligibility re-evaluates automatically on the next successful refresh.

## Implementation path

Both alarms ship as part of the CDK Monitoring stack when a dedicated infra phase brings in the broader alarm catalog (Phase 6 risk-engine consumers will need similar alarms for `RiskBucketCalculated` event errors, `connected_12pct` vs `unconnected_30pct` ratio shifts, etc.). For Phase 5.1, these are documented thresholds only — no infrastructure is created.

**TODO(phase-6-or-later):** wire these CloudWatch alarm definitions into `infra/lib/stacks/monitoring-stack.ts` (or equivalent) alongside Phase 6's RiskBucketCalculated event consumer alarms. Both alarms attach to the API service's CloudWatch Log Group (created by the Phase 02 monorepo infrastructure).

## D-09 EventBridge fan-out observability (forward-looking)

A separate set of alarms will be needed once Phase 6.5 LendAPI / NotificationModule / audit-pipeline consumers subscribe to the `EligibilityOutcomeChanged` event:

- **Publisher-side failure rate** — log line `[eligibility-event] publish failed — event lost` from `apps/api/src/eligibility/eligibility-events.service.ts`. Fire if > 0.5% of refreshes lose their event (events are best-effort but a high loss rate signals AWS auth/network problems).
- **Subscriber-side lag** — Phase 6.5+ responsibility; not Phase 5.1's scope.

**TODO(phase-6.5-or-later):** add publisher failure-rate alarm to this catalog when LendAPI consumer onboarding begins.

**TODO(phase-6.5-or-later):** EventBridge bus policy — restrict `EligibilityOutcomeChanged` subscribers to known AWS account principals (T-5.1-EVENT-AUTH primary mitigation; payload privacy at T-5.1-EVENT-PRIV via the closed 6-key schema is defense-in-depth and already in place in Phase 5.1).

## Cross-reference

- Source-of-truth alarm thresholds: 5.1-CONTEXT.md `<decisions>` "Claude's Discretion" — `CloudWatch alarm thresholds for classifier_error and pending_classification lifetime (e.g., flag if any user remains in pending for > 48h). Planner sets initial values.`
- D-07 grace window: `apps/api/src/eligibility/eligibility.service.ts` constant `D07_GRACE_WINDOW_MS = 24 * 60 * 60 * 1000`.
- D-08 fail-closed implementation: `apps/api/src/eligibility/eligibility.service.ts:185-208`.
- D-09 publisher: `apps/api/src/eligibility/eligibility-events.service.ts`.
