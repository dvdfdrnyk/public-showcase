# Phase 15: Observability + Operational Cutover - Research

**Researched:** 2026-05-21
**Status:** Research complete
**Method:** Inline phase-researcher (orchestrator role, Task tool unavailable per v2.0 quality-process gap — see `v21-plan-checker-independent-review.md` todo)

This document answers "what do I need to know to PLAN Phase 15 well?" — focused on the 9 key research questions surfaced by CONTEXT.md and the orchestrator's plan-phase scoping.

---

## Q1. CloudWatch Logs metric filter pattern syntax — exact `[scheduler] Firing` match

**Question:** Does the CloudWatch metric filter pattern `[scheduler] Firing ` match the literal log lines emitted by scheduler.ts? Or do the square brackets in `[scheduler]` get interpreted as the JSON-field-extraction syntax?

**Findings:**

CloudWatch Logs supports **two filter pattern modes**:
1. **Plain-text mode** — quoted strings or unquoted single tokens. Square brackets in the literal text are treated as literal characters when the pattern is QUOTED.
2. **JSON / metric extraction mode** — uses `[$.field]` syntax for JSON field extraction OR `[a, b, c]` for space-separated field extraction. Square brackets at the START of an unquoted pattern trigger field-extraction mode.

**Decision:** Phase 15 uses the **quoted plain-text mode** to avoid ambiguity:
- Pattern literal in CDK: `'"[scheduler] Firing "'` (the OUTER quotes are CDK's JS string literal; the INNER quotes are the CloudWatch pattern's quote-delimiters)
- This unambiguously matches any log line containing the literal substring `[scheduler] Firing ` (with trailing space)

**Verified pattern matches** (from scheduler.ts inspection):
- `"[scheduler] Firing auto-detect"` ✓ matches
- `"[scheduler] Firing morning digest"` ✓ matches
- `"[scheduler] Firing midnight reset"` ✓ matches (NOTE: actual v1 log line is `midnight reset`, NOT `reset-today` per CONTEXT.md D-01 verify directive — confirmed in `code/src/jobs/scheduler.ts` line 39)
- `"[scheduler] Skipped — not lease holder"` ✗ does NOT match (no "Firing " token; expected — lease-skip should NOT count as a firing)
- `"[scheduler] Jobs registered — auto-detect: ..."` ✗ does NOT match (no "Firing " token; expected — startup log is not a firing event)

**Per-job forensic metric filter patterns** (D-01 forensic metrics):
- `SchedulerFiring/AutoDetect`: pattern `"[scheduler] Firing auto-detect"` (literal substring)
- `SchedulerFiring/MorningDigest`: pattern `"[scheduler] Firing morning digest"`
- `SchedulerFiring/MidnightReset`: pattern `"[scheduler] Firing midnight reset"` (NOT `reset-today` — adjust CONTEXT.md D-01's "reset-today" reference; the actual scheduler.ts line is "Firing midnight reset")

**Critical correction logged:** CONTEXT.md D-01 says the third forensic filter matches `[scheduler] Firing reset-today`, but the actual scheduler.ts emits `[scheduler] Firing midnight reset`. Per CONTEXT.md's own instruction ("verify exact log line in scheduler.ts when planning — adjust to match actual text"), Phase 15 plans use `midnight reset`. Forensic metric ID retained as `SchedulerFiring/MidnightReset` to match the log line.

**References:**
- AWS docs: https://docs.aws.amazon.com/AmazonCloudWatch/latest/logs/FilterAndPatternSyntax.html
- Filter pattern test in AWS console: paste literal log line + pattern → "Test pattern" button returns match count

---

## Q2. CloudWatch Alarm `treat_missing_data: breaching` semantics

**Question:** Does `treat_missing_data: BREACHING` correctly cover the "CloudWatch agent dead" case (no metric data emitted at all)?

**Findings:**

CloudWatch alarm `TreatMissingData` has four modes:
- `NOT_BREACHING` — missing data treated as good; alarm stays in OK state
- `BREACHING` — missing data treated as bad; alarm fires
- `IGNORE` — missing data ignored; alarm state unchanged
- `MISSING` (default) — alarm goes to INSUFFICIENT_DATA state

**Decision per CONTEXT.md D-03:** `BREACHING` is correct for Phase 15. Rationale:
- "scheduler died entirely" case → no log lines → no metric data → BREACHING ensures alarm fires
- "CloudWatch agent dead / log group disconnected" case → same outcome → BREACHING fires
- false-positive risk during deploys (App Runner instance bounce → brief no-data window) is mitigated by the 25hr evaluation period (deploy bounce is seconds; alarm window is hours)

**Implementation in CDK** (`aws-cdk-lib/aws-cloudwatch`):
```typescript
import * as cw from 'aws-cdk-lib/aws-cloudwatch';

const alarm = new cw.Alarm(this, 'SchedulerNoFireAlarm', {
  metric: schedulerFiringMetric,
  threshold: 1,
  evaluationPeriods: 1,
  datapointsToAlarm: 1,
  comparisonOperator: cw.ComparisonOperator.LESS_THAN_THRESHOLD,
  treatMissingData: cw.TreatMissingData.BREACHING,  // ← critical
  alarmName: 'TeamSync-Scheduler-NoFire-25hr',
  alarmDescription: 'Fires when [scheduler] Firing log line is absent for ≥25hr',
});
```

The metric itself (`Metric` construct) wraps the metric filter with a `period: Duration.hours(25)` and `statistic: 'Sum'` to aggregate the metric-filter count over the 25hr window.

**References:**
- AWS docs: https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/AlarmThatSendsEmail.html#alarms-and-missing-data

---

## Q3. SNS email subscription confirmation flow

**Question:** Does CDK auto-confirm email subscriptions, or does the operator need to click a verification link?

**Findings:**

Email subscriptions to SNS topics require **manual confirmation** — AWS sends a verification email to the subscription endpoint; the recipient must click the confirmation link before the subscription becomes active.

**CDK behavior:** `topic.addSubscription(new subs.EmailSubscription('alerts@example.com'))` creates the subscription resource, but it remains in `PendingConfirmation` state until manual click.

**Operational implication:** Phase 15's `cdk deploy` of the app-stack extensions will provision the SNS topic + email subscription, but the alarm-to-email pipeline is NOT live until the operator clicks the confirmation link in the email AWS sends to the subscription endpoint.

**Runbook step required:** After `cdk deploy TeamSync-app` (Phase 15 wave deploys), the runbook must include:
1. Operator checks the subscription endpoint inbox (`david@example.com` for v2.0 fallback per email-alias status check below)
2. Operator clicks the "Confirm subscription" link in the AWS email
3. Operator verifies in the SNS console that the subscription status is `Confirmed`
4. Optional: operator triggers a test alarm (e.g., via `aws cloudwatch set-alarm-state --alarm-name TeamSync-Scheduler-NoFire-25hr --state-value ALARM --state-reason 'subscription test'`) to confirm an email arrives → resets via `--state-value OK`

This is a one-time manual step per subscription endpoint. CDK does NOT re-trigger confirmation on subsequent deploys.

**References:**
- AWS docs: https://docs.aws.amazon.com/sns/latest/dg/sns-email-notifications.html

---

## Q4. Mongoose TTL index syntax for SchedulerLease

**Question:** Does Mongoose support `expireAfterSeconds: 0` on a Date field for "expire when expires_at < now" semantics?

**Findings:**

Yes — this is the canonical Mongoose TTL pattern, and it's already used in v1 for RevokedToken:

```typescript
// code/src/models/RevokedToken.ts (current v1)
RevokedTokenSchema.index({ expires_at: 1 }, { expireAfterSeconds: 0 });
```

MongoDB's TTL monitor runs every 60s and deletes documents where `<indexed-Date-field> + expireAfterSeconds < now`. With `expireAfterSeconds: 0`, this means "delete when the Date field is in the past" — exactly what Phase 15 needs.

**Phase 15's SchedulerLease.ts:**
```typescript
SchedulerLeaseSchema.index({ expires_at: 1 }, { expireAfterSeconds: 0 });
```

**Trade-off acknowledged:** MongoDB's TTL monitor has a polling interval of ~60s, so stale leases may persist for up to 60s past `expires_at`. Phase 15's `acquireLease` logic compensates by checking `expires_at < now` in the query filter (not relying solely on TTL deletion). The TTL deletion is a backstop, not the primary stale-lease guard.

**Atomic acquire query:**
```typescript
await SchedulerLease.findOneAndUpdate(
  {
    lease_key: 'global',
    $or: [
      { expires_at: { $lt: new Date() } },           // stale lease — take over
      { expires_at: { $exists: false } },             // no lease doc yet — claim
    ],
  },
  {
    $set: {
      holder_id: instanceId,
      acquired_at: new Date(),
      expires_at: new Date(Date.now() + 5 * 60 * 1000),  // 5min lease
    },
  },
  { upsert: true, new: true },
);
```

The `upsert: true` handles the first-ever lease (no doc exists). The `$or` clause is the stale-lease takeover gate. The `lease_key: 'global'` + unique index combination enforces single-doc-only semantics.

**References:**
- MongoDB TTL docs: https://www.mongodb.com/docs/manual/core/index-ttl/
- Mongoose schema indexes: https://mongoosejs.com/docs/guide.html#indexes

---

## Q5. Next.js 16 error boundary contract — `error.tsx` props and `reset()` semantics

**Question:** What's the exact contract for Next.js 16's `app/error.tsx` and `app/global-error.tsx`?

**Findings (Next.js 16 stable):**

**`app/error.tsx`** (per-segment error boundary):
- File MUST be a Client Component → `'use client'` directive at top
- Default export receives `{error: Error & {digest?: string}, reset: () => void}` props
- `error.digest` is a hash of the error (added by Next.js); useful for log correlation
- `reset()` re-renders the error boundary's children — useful for transient errors
- The boundary catches errors thrown in Server or Client Components within the same segment

**`app/global-error.tsx`** (root error boundary):
- File MUST be a Client Component → `'use client'` directive at top
- REPLACES the root layout on error — must render `<html><body>...</body></html>` itself (does NOT inherit from root layout)
- Only active in production (`next dev` shows the Next.js error overlay instead)
- Same props contract as `error.tsx` (`{error, reset}`)
- Catches errors that escape per-segment `error.tsx` boundaries (rare)

**Phase 15's plan:**
- `code/src/app/error.tsx` — per-segment fallback; styled minimally; "Try again" button calls `reset()`; logs error via `useEffect` + `console.error` so CloudWatch captures the message
- `code/src/app/global-error.tsx` — root fallback with full HTML structure; same behavior

**Key gotcha:** `global-error.tsx` does NOT fire in development mode. Testing requires `npm run build && npm start` OR App Runner deploy. Plan task acceptance criteria account for this.

**References:**
- Next.js docs: https://nextjs.org/docs/app/building-your-application/routing/error-handling
- Next.js error.tsx API: https://nextjs.org/docs/app/api-reference/file-conventions/error

---

## Q6. GoDaddy DNS TTL change workflow + propagation timing

**Question:** What's the UI workflow for lowering the GoDaddy CNAME TTL pre-cutover, and how long does the change take to propagate?

**Findings:**

**GoDaddy DNS UI workflow:**
1. Sign in to GoDaddy account (using account that owns `example.com` per HANDOFF.json)
2. Navigate to: My Products → Domains → `example.com` → DNS
3. Find the `teamsync` CNAME record (subdomain `teamsync`, type CNAME, value `xxxx.awsapprunner.com` per Phase 13 D-12 setup)
4. Click pencil icon → edit
5. Change TTL dropdown from default (typically 1 hour) to 5 minutes (300 seconds)
6. Save

**Propagation behavior:**
- The TTL change takes effect at the AUTHORITATIVE name server immediately (within seconds)
- Downstream resolvers (ISPs, public DNS) continue to honor the OLD TTL for the remainder of their cached lookups
- This means: if old TTL was 1 hour and you lowered it 24hr before cutover, by cutover time the new 5-min TTL is fully propagated
- **Phase 15 pre-cutover step:** lower TTL ≥1× the OLD TTL value before cutover (24hr is generously safe)

**Verification:** `dig +short teamsync.example.com TTL` from a non-GoDaddy resolver (e.g., Cloudflare 1.1.1.1) shows the live TTL value being served. Compare against expected to confirm propagation.

**Post-cutover:** Phase 15's runbook step 5 (post-cutover, ~24-48hr after cutover) raises the TTL back to the default. This step is non-critical (5-min TTL doesn't break anything; just slightly increases DNS query volume to the authoritative server).

**References:**
- GoDaddy support: https://www.godaddy.com/help/edit-a-cname-record-19238 (UI procedure)
- DNS propagation theory: https://en.wikipedia.org/wiki/Time_to_live (DNS TTL semantics)

---

## Q7. App Runner deployment rollback mechanics

**Question:** Does App Runner's auto-rollback (per Phase 13 D-13 health-check config) cover post-deploy crashes, or only startup-time health-check failures?

**Findings:**

App Runner's auto-rollback behavior depends on which phase of the deployment lifecycle the failure occurs in:

**Startup-time** (new revision booting, health checks not yet passing):
- ✅ App Runner waits for `HealthyThreshold` consecutive successful `/api/health` probes
- ✅ If `UnhealthyThreshold` (3 consecutive failures per Phase 13 D-13) is reached first, App Runner marks the deploy as FAILED and reverts to the previous revision
- ✅ Auto-rollback is automatic; no manual intervention required

**Post-deploy** (new revision live, serving traffic, then crashes):
- App Runner detects crashes via the same health-check probe (running continuously every 10s per D-13)
- If 3 consecutive probes fail, App Runner **restarts the instance** (not roll back) — the same image is reloaded
- The instance restart loop continues; App Runner does NOT automatically revert to the prior revision in this case
- Operator must manually deploy the prior `commit_sha` image (re-tag as `:latest` in ECR; App Runner picks it up via auto-deploy) for a rollback

**Phase 15 implication:**
- D-12 health check overhaul (200 = bootstrap OK + DB OK, 503 otherwise) preserves the auto-rollback behavior for startup failures
- Post-deploy bootstrap failures (D-13) write `SystemConfig.bootstrap_failed` flag → health check returns 503 with `bootstrap_failed` reason → App Runner restarts the instance → restart loop continues → operator-visible signal via `/api/health` queries
- Phase 15's `/api/admin/rebootstrap` endpoint is the manual-recovery path; auto-rollback is NOT the primary recovery for bootstrap failures (because the failure state may persist across instances if it's data-related)

**References:**
- App Runner deployment lifecycle: https://docs.aws.amazon.com/apprunner/latest/dg/deploy.html
- App Runner health checks: https://docs.aws.amazon.com/apprunner/latest/dg/manage-configure.html#manage-configure.console.health

---

## Q8. Pre-cutover SES production access verification

**Question:** Per CONTEXT.md D-16 cutover go/no-go criterion 3, how does Phase 15 verify SES production access is approved before cutover?

**Findings:**

SES production access status is queryable via the SES API (`SES:GetAccountSendingEnabled` + `SESv2:GetAccount`):

**CLI verification:**
```bash
aws sesv2 get-account --profile <aws-profile> --region us-east-1
```

Returns a JSON document with:
- `ProductionAccessEnabled: true | false` — the critical field
- `SendingEnabled: true | false` — separate flag; should also be `true`

**Phase 15 runbook command (capture in deploy runbook):**
```bash
aws sesv2 get-account \
  --profile <aws-profile> \
  --region us-east-1 \
  --query 'ProductionAccessEnabled' \
  --output text
```

Returns the string `True` or `False`. The pre-cutover step is:
```bash
if [ "$(aws sesv2 get-account --profile ... --query ProductionAccessEnabled --output text)" = "True" ]; then
  echo "✓ SES production access approved"
else
  echo "✗ SES production access still pending — defer cutover"
  exit 1
fi
```

**Phase 14 dependency:** SES production access ticket is filed during Phase 14 deploy runbook (per Phase 14 D-11). Lead time: 24-48hr. Phase 15 plan-phase researcher CANNOT verify the actual current state from CONTEXT.md alone — the verification is a RUNTIME runbook step, performed by the operator before initiating cutover.

**Documented in Phase 15 plan:** the cutover runbook (Plan 15-09 — runbook extension) includes the exact CLI command + expected output above.

**References:**
- SES v2 GetAccount API: https://docs.aws.amazon.com/ses/latest/APIReference-V2/API_GetAccount.html
- AWS CLI sesv2 reference: https://docs.aws.amazon.com/cli/latest/reference/sesv2/get-account.html

---

## Q9. Anthropic verification reference path (D-15 satisfied-by-reference)

**Question:** Where does Phase 14 D-18's Anthropic-fallback verification evidence land, and how does Phase 15's verification reference it?

**Findings:**

Per GSD workflow convention (and per Phase 13/14 plan-phase outputs):
- Each phase's verification artifacts land in `.planning/phases/{NN}-*/VERIFICATION.md` (created at phase-execute time, NOT at plan-phase time)
- Phase 14 D-18's verification methodology is OWNED by Phase 14 — it ships the Anthropic-fallback verification as a `autonomous: false` task in Phase 14 (Plan 14-07 likely)
- The verification evidence (deploy logs, AuditLog query, UI screenshot) goes into `14-VERIFICATION.md`

**Phase 15's reference pattern** (per D-15):
- Phase 15 OPS-02 verification task does NOT re-execute the Anthropic verification
- Phase 15's verification checkpoint (final wave) includes a task: "Reference Phase 14 D-18 verification evidence at `.planning/phases/14-ses-email-migration-secrets-wiring/14-VERIFICATION.md` — confirm OPS-02 was satisfied during Phase 14 execute"
- If Phase 14's verification did NOT pass (or wasn't run yet), Phase 15 cannot ship — cutover is blocked

**Operational sequencing:**
1. Phase 14 plan-phase complete (✓ as of 2026-05-21 per existing plans)
2. Phase 14 execute runs → produces `14-VERIFICATION.md` with Anthropic-fallback evidence
3. Phase 15 execute reads `14-VERIFICATION.md` during its verification checkpoint
4. Phase 15 cutover wave proceeds OR blocks based on Phase 14 verification status

**Plan 15-FINAL task (verification checkpoint):**
```
Task: Reference Phase 14 D-18 Anthropic-fallback verification.
  read_first: .planning/phases/14-ses-email-migration-secrets-wiring/14-VERIFICATION.md
  acceptance_criteria:
    - File 14-VERIFICATION.md exists at the expected path
    - File contains a "## OPS-02" section OR "## D-18" section with "PASSED" or "verified" marker
    - If not present, Phase 15 verification fails with "Phase 14 D-18 evidence missing — cannot ship Phase 15"
```

---

## Q10. Email-alias status check (D-02 SNS subscription endpoint decision)

**Question:** Per CONTEXT.md D-02, what's the current status of the email-alias todo (`2026-05-20-migrate-teamsync-aws-root-email-from-david-to-dedicated-alias.md`), and which email address should Phase 15 wire as the SNS subscription endpoint?

**Findings:**

**Inspected file:** `.planning/todos/pending/2026-05-20-migrate-teamsync-aws-root-email-from-david-to-dedicated-alias.md`

**Current status field** (frontmatter): `triggered — fires when dedicated email alias is set up`. Todo is in `todos/pending/` (NOT `todos/done/`). Trigger condition: "User creates a dedicated role-based email alias for the team-sync AWS account" — has NOT happened yet as of 2026-05-21.

**Decision (locked in Phase 15 plans):**

> **SNS subscription endpoint for `TeamSync-SchedulerAlerts` topic = `david@example.com`** for v2.0 cutover.
>
> A runbook note + a triggered TODO update step is appended: when `alerts@example.com` (or whichever role-based alias the user chooses per the email-migration todo) is provisioned at the email host, the operator updates the SNS subscription endpoint via `aws sns subscribe --topic-arn ... --protocol email --notification-endpoint alerts@example.com` + manual confirmation click; the OLD subscription is deleted via `aws sns unsubscribe`.

**Plan 15-05 task** (CDK extension): the email subscription endpoint string is centralized in `infra/lib/config/environments.ts` as `schedulerAlertsEmail: 'david@example.com'` — single-source-of-truth. The triggered TODO (when fired) updates this ONE line + `cdk deploy` re-creates the subscription. CDK auto-replaces the subscription resource if the endpoint changes, requiring a fresh confirmation click.

**Plan 15-09 (runbook extension)** documents:
- The current `david@example.com` endpoint
- The forward-flag for `alerts@example.com` migration
- Reference to the triggered TODO file for the full migration procedure

---

## Q11. Template engine choice — irrelevant for Phase 15

**Note for plan-checker:** Phase 14 D-02 (template engine for emails) is Phase 14 territory. Phase 15 does NOT touch email templates. The Handlebars decision lives in Phase 14 plans 14-02 + 14-03; Phase 15 only references `digest.hbs` indirectly through the `sendDigestToGit` call path (Phase 12 territory) during the dry-run plumbing audit. No Phase 15 research needed.

---

## Q12. node-diff3 — irrelevant for Phase 15

**Note for plan-checker:** Phase 12's git-merge work uses `node-diff3` (or similar). Phase 15 does NOT touch the merge/conflict path. Mentioned here only for plan-checker comprehensiveness — Phase 15's app-wide try/catch audit (D-14) covers Phase 12's `sendDigestToGit` call SHAPE (verify try/catch in the cron-job-firing path), NOT the diff logic itself.

---

## Validation Architecture (Nyquist Dimension 8)

> Required when nyquist_validation_enabled and research has happened (per workflow §5.5).

### Acceptance Layer (UAT — human-verifiable scenarios)

**Verification checkpoint** (Phase 15 final wave, `autonomous: false`) — 8 explicit scenarios per CONTEXT.md D-16 scope list:

1. **Scheduler alarms fire-and-clear** — manually stop cron firing for 25hr (test environment) → CloudWatch alarm transitions to ALARM state + SNS email arrives; resume cron firing → alarm transitions to OK state automatically
2. **All 3 crons fire from App Runner** — observe CloudWatch Logs in real-time + admin Cron Status panel shows last-fired timestamp updated within seconds of expected cron tick
3. **AuditLog entries present** — query MongoDB AuditLog for `action: 'cron_fired_*'` entries with timestamps matching expected firings
4. **Dry-run button** — admin Cron Status panel → Dry Run button on each of 3 crons → AuditLog entry written with `dry_run: true` + no external side effects observed (no email sent, no git commit, no working_on_today reset)
5. **Fire Now button** — admin Cron Status panel → Fire Now button → cron function runs immediately + AuditLog `cron_manually_triggered` entry written
6. **/api/health 503 on DB disconnect** — temporarily disconnect Mongoose (e.g., revoke Atlas user OR stop MongoDB) → curl /api/health → returns 503 with `error: 'db_disconnected'`; restore connection → /api/health returns 200
7. **Bootstrap recovery** — simulate bootstrap failure (e.g., set HOST_EMAIL to invalid + restart App Runner) → /api/health returns 503 with `error: 'bootstrap_failed'` → admin Settings shows the failure → click "Re-run bootstrap" (POST /api/admin/rebootstrap with valid env vars) → AuditLog `bootstrap_failed` then `bootstrap_recovered` entries
8. **DR fallback** — exercise rollback procedure in non-production timing window: GoDaddy CNAME swap to local-Docker tunnel → 5-min DNS propagation wait → confirm team-sync still reachable via `teamsync.example.com`; swap back → resume App Runner traffic

### Functional Layer (automated tests)

- `code/src/jobs/lease.test.ts` — acquire / heartbeat / release / takeover-stale-lease unit tests against in-memory MongoDB
- `code/src/jobs/auto-detect.test.ts`, `digest.test.ts`, `reset-today-status.test.ts` — dry-run path tests (verify `if (!dryRun)` skips called branches)
- `code/src/app/api/health/route.test.ts` — health-check matrix (200 / 503 with each reason)
- `code/src/app/api/admin/cron-fire/route.test.ts` — host-only auth + dry-run pass-through
- `code/src/app/api/admin/rebootstrap/route.test.ts` — idempotency + auth gate
- `code/src/models/SchedulerLease.test.ts` — schema + TTL index assertion
- `code/src/components/repo/EditorErrorBoundary.test.tsx` — error-throwing child triggers fallback UI

### Resilience Layer (operational scenarios)

- **Parallel-run (D-07):** both local Docker + App Runner instances run; lease ensures only ONE fires crons. Verified in cutover dry-run.
- **CloudWatch agent dead:** alarm `TreatMissingData: BREACHING` covers this — verified by manually deleting log group + waiting 25hr (or simulating in CDK synth tests).
- **App Runner instance restart loop:** post-deploy bootstrap failure → instance restarts in loop → admin gets observable signal via /api/health 503 + AuditLog `bootstrap_failed` → manual /api/admin/rebootstrap recovery.

### Performance Layer (out of scope for Phase 15)

Per CONTEXT.md "Out of scope": performance optimization / load testing is a separate v2.X concern. Phase 15 does NOT measure cron throughput, alarm latency, or admin panel render performance.

---

## Open Questions for User (none blocking)

All research questions resolved against authoritative sources (CONTEXT.md, AWS docs, Next.js docs, v1 code scout, prior phase plans). No blockers for planning.

---

*Research artifact: 15-RESEARCH.md*
*Phase: 15-Observability + Operational Cutover*
*Researched: 2026-05-21*
