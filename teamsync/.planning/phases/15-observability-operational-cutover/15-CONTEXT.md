# Phase 15: Observability + Operational Cutover - Context

**Gathered:** 2026-05-21
**Status:** Ready for planning
**Depends on:** Phase 13 (App Runner stacks live) + Phase 14 (SES + Secrets + email framework live)

<domain>
## Phase Boundary

Phase 15 is the **terminal phase of the PC-02 track** — proves the App Runner deployment is observable, that cron jobs fire reliably, that `/api/health` is wired, and that the cutover from local Docker to App Runner happens safely with a parallel-run safety net. The v2.0 release gate.

Phase 15 owns 8 requirements:
- **OBS-01..04:** CloudWatch logs ingestion, scheduler metric filter, 25hr-absent SNS alarm, `/api/health` probe
- **OPS-01..03:** Cron jobs preserved on App Runner; Anthropic graceful fallback verified; first-run bootstrap idempotent
- **HOST-05** (carried forward from Phase 13): Docker → App Runner cutover with 1-2 day parallel-run window; local Docker retained as DR fallback

**In scope:**
- CloudWatch Logs metric filter on `[scheduler] Firing ` log-pattern prefix + 25hr-absent CloudWatch alarm → new SNS topic `TeamSync-SchedulerAlerts` with email subscription to `alerts@example.com` (or `david@example.com` fallback during v2.0; alias creation deferred to email-migration triggered TODO already logged)
- 3 separate CloudWatch Logs Insights queryable per-job firing metrics (`SchedulerFiring/AutoDetect`, `SchedulerFiring/MorningDigest`, `SchedulerFiring/ResetToday`) for forensic depth
- MongoDB `scheduler_lease` collection — 5-min TTL document held by the firing instance; only the lease holder fires crons. Permanent steady-state guarantee (supersedes C-01 pin=1 as the safety floor).
- Cron-status admin Settings tab (host-only) with: passive view of last 7 firings per cron + **Dry Run** + **Fire Now** buttons per cron
- Dry-run plumbing in `code/src/jobs/auto-detect.ts`, `digest.ts`, `reset-today-status.ts` — `DRY_RUN=true` env or function arg flag skips external side effects (no emails sent, no git commits made, no DB upserts) but emits the same logs + AuditLog entries with `dry_run: true` field
- `/api/admin/cron-fire?dry_run=true|false&cron={auto-detect|digest|reset-today}` host-only endpoint
- **Full `/api/health` overhaul** — closes the v2.1 `v21-health-endpoint-db-aware.md` todo early. New behavior: 200 = bootstrap done AND DB connected; 503 with reason otherwise (`bootstrap_failed`, `db_disconnected`, `db_connect_failed`)
- `runBootstrapIfNeeded()` wrapped in try/catch in `server.ts`; on failure → persists `system_config.bootstrap_failed: { at, error_message }` flag; `/api/admin/rebootstrap` host-only endpoint to manually re-trigger (idempotent — checks flag + safety-checks before re-running)
- **App-wide try/catch resilience audit** (user-direction scope addition):
  - Add Next.js `code/src/app/error.tsx` (per-segment error boundary) if not present
  - Add Next.js `code/src/app/global-error.tsx` (root error boundary for crashes outside React tree)
  - Audit all API routes under `code/src/app/api/` — every `withAuth`-wrapped handler must catch unhandled errors + return 500 with sanitized message
  - Audit all cron jobs — already have try/catch per v1 (scouted in scheduler.ts); verify completeness for new Phase 12 `sendDigestToGit` call
  - Audit Phase 11 + Phase 12 CodeMirror editor surfaces — add error boundary around CodeFileTree.tsx + CodeFileEditor.tsx so editor crashes don't take down the project page
  - Scope guardrail: **NOT a full app rewrite**. Bounded "visible-crash-prevention" remediation only; no preemptive refactoring; no architectural changes.
- Cutover runbook (extends Phase 13's `infra/RUNBOOK.md`) — pre-cutover DNS TTL lowering, parallel-run go/no-go criteria, cutover execution checklist, post-cutover verification, rollback steps (DNS revert + GoDaddy CNAME swap)
- Phase 15 verification checkpoint (`autonomous: false`) — full v2.0 release gate validation:
  - All scheduler alarms confirmed firing-and-clearing correctly
  - All 3 crons fire from App Runner; admin panel reflects timestamps; AuditLog entries present
  - Dry-run + Fire-now buttons exercised manually
  - `/api/health` returns 503 when DB temporarily disconnected (manual test) + 200 when restored
  - First-run bootstrap succeeded on first deploy; second deploy = no-op; `/api/admin/rebootstrap` flow exercised
  - Anthropic graceful-fallback satisfied **by reference** to Phase 14 D-18 evidence (no re-execution; same code path runs in same container per Phase 14)
  - Cutover dry-run: DNS revert procedure exercised in a non-production timing window (e.g., team-comms about brief teamsync.example.com flicker)
  - SES production access ticket confirmed approved (gates cutover per Phase 14 D-11)

**Out of scope (Phase 15 specifically):**
- Auto-rotation Lambdas for secrets (Phase 14 D-17 deferred to v2.X CISO trigger)
- Per-message email tracking, click tracking, advanced bounce-handling beyond Phase 14 D-12..D-16
- App-wide refactoring or architectural changes (only crash-prevention patterns)
- EventBridge cron migration (C-01/C-09 v2.3+ trigger)
- PrivateLink for Atlas (C-02 v2.3+ trigger)
- Real-time push notifications (web push, SMS) — v2.X polish
- Performance optimization / load testing — separate v2.X concern
- Multi-region deployment — explicit v2.0 cut

</domain>

<decisions>
## Implementation Decisions

### Scheduler Alarm Granularity + SNS Routing (Area #1)

- **D-01: Hybrid alarm strategy** — one critical alarm + three forensic metrics.
  - **Critical alarm:** CloudWatch metric filter pattern `[scheduler] Firing ` (any-job-firing detector). Single CloudWatch alarm on this metric: if sum < 1 over 25h period → ALARM state → publishes to SNS topic `TeamSync-SchedulerAlerts`. Covers the "scheduler died entirely" case which is the highest-severity scenario.
  - **Forensic metrics (no alarms):** 3 separate metric filters on per-job firing patterns:
    - `SchedulerFiring/AutoDetect` matches `[scheduler] Firing auto-detect`
    - `SchedulerFiring/MorningDigest` matches `[scheduler] Firing morning digest`
    - `SchedulerFiring/ResetToday` matches `[scheduler] Firing reset-today` (verify exact log line in scheduler.ts when planning — adjust to match actual text)
  - Forensic metrics are queryable via CloudWatch Logs Insights for "did digest fire on N consecutive days?" investigations during incidents. No alarms = no SNS noise on partial outages.
  - Implementation: 4 CDK `CfnMetricFilter` resources + 1 CDK `CfnAlarm` resource, added to Phase 13's `TeamSync-app` stack (Phase 15 EXTENDS Phase 13's stacks; does NOT introduce a new stack).

- **D-02: SNS topic `TeamSync-SchedulerAlerts` independent from Phase 13's billing topics.** Per Phase 13 D-09 forward-flag (different escalation audiences). Email subscription to:
  - **Primary:** `alerts@example.com` (role-based; preferred long-term)
  - **Fallback for v2.0:** `david@example.com` if role-based alias not yet provisioned by cutover
  - **Triggered TODO update:** Phase 15 plan-phase researcher checks status of email-alias work in the existing `2026-05-20-migrate-teamsync-aws-root-email-from-david-to-dedicated-alias.md` todo. If alias is live → wire `alerts@example.com`. Otherwise → wire `david@example.com` + note in deploy runbook to flip subscription endpoint once alias lands.
  - PagerDuty / Slack integration flagged as v2.X trigger when response-time SLA tightens (current expectation: daily cron + 25hr alarm window = email-acceptable).

- **D-03: Alarm threshold + sensitivity.** Threshold 25h (per Phase 13 D-09 / C-09 lock). Datapoints-to-alarm: 1 (so a single 25h-evaluation-period miss alarms; no smoothing). Treat-missing-data: `breaching` (if no metric data at all, alarm fires — covers the "CloudWatch agent dead" case too). Alarm state cleared automatically when next firing arrives.

### Scheduler Lease (Cron Concurrency Safety) (Area #2)

- **D-04: MongoDB `SchedulerLease` collection, lease-holder pattern.**
  - Schema:
    ```typescript
    {
      _id: ObjectId,
      lease_key: 'global',          // single global lease; one document
      holder_id: string,            // instance identifier (e.g., container hostname or random UUID at startup)
      acquired_at: Date,
      expires_at: Date,             // acquired_at + 5min; TTL index for auto-expiry
    }
    ```
  - Unique index on `lease_key` (only one global lease doc ever exists)
  - TTL index on `expires_at` (`expireAfterSeconds: 0`) so stale leases auto-clear if holder dies without releasing
  - Lease acquire: `findOneAndUpdate({ lease_key: 'global', $or: [{ expires_at: { $lt: now } }, { expires_at: { $exists: false } }] }, { $set: { holder_id, acquired_at, expires_at } }, { upsert: true })` — atomic acquire-or-renew
  - Lease heartbeat: every 60s, holder updates `expires_at = now + 5min` (keeps the lease alive)
  - Lease release: on graceful shutdown, holder sets `expires_at = now` (next attempt acquires immediately)
  - Cron-firing gate: each scheduled tick checks `holder_id === this_instance_id`; if not the holder, log `[scheduler] Skipped — not lease holder` and exit (NO firing)

- **D-05: Lease stays permanently as canonical concurrency guarantee.**
  - Supersedes C-01's `min=max=1` pin as the SAFETY FLOOR. Pin=1 remains in v2.0 (per Phase 13 D-07) but its purpose downgrades from "cron-concurrency mitigation" to "cost mitigation + simpler scaling model".
  - Future horizontal scale-out (v2.3+ EventBridge migration per C-01/C-09 trigger) doesn't need to revisit concurrency safety — the lease already handles N-instance scenarios.
  - Cost: ~$0.01/mo for the MongoDB ops (~720 lease heartbeats/day; well within free-tier).

- **D-06: Lease instance-identifier.** Each App Runner container generates a random UUID at startup (`crypto.randomUUID()`) and uses it as `holder_id`. Stored in module-level constant in `code/src/jobs/scheduler.ts`. Surviving across cron ticks within a single container's lifetime. On container restart, fresh UUID + lease re-acquire on next scheduled tick.

- **D-07: Lease + cutover interaction.** During the 1-2 day Docker→App Runner parallel-run window:
  - Both instances independently attempt lease acquisition
  - WHICHEVER instance acquires first holds the lease; the other waits its turn
  - Effectively: only ONE instance fires crons per 5-min window. No double-fires.
  - This is the canonical solution to the parallel-run race condition (alternative: manually disabling local Docker crons via env var; option-2 in the gray-area discussion). Lease approach is permanent + automatic.

### Cron Status Admin Panel + Dry-Run Buttons (Area #3)

- **D-08: Admin Settings tab — "Cron Status" (host-only).**
  - New tab in admin Settings (reuse v1 Phase 6 host-only access gating per existing `auth.ts` pattern)
  - For each of 3 crons (auto-detect, morning digest, reset-today):
    - Row label + last-fired timestamp (computed via AuditLog query: most recent entry with action `cron_fired_{name}` per cron)
    - Sparkline / table of last 7 firings (timestamp + duration + success/failure status)
    - Three buttons: **View History** (expandable view; passive) + **Dry Run** + **Fire Now**

- **D-09: Dry-run plumbing per cron.**
  - Each cron function (`runAutoDetect`, `runMorningDigest`, `runResetToday`) accepts an optional `{ dryRun?: boolean }` arg
  - Inside the function, every external side-effect is wrapped in `if (!dryRun) { ... }`:
    - `runAutoDetect`: skip git commits, skip Anthropic API call, skip Update doc insertion, skip notification creation. Still emits log lines describing what WOULD have happened.
    - `runMorningDigest`: skip `sendEmail` invocation, skip `sendDigestToGit` invocation. Still computes threadSummaries + logs what WOULD have been emailed/committed.
    - `runResetToday`: skip the `working_on_today: []` $set. Still queries which accounts WOULD be reset.
  - AuditLog entry written regardless of dryRun, with new `dry_run: boolean` field

- **D-10: `/api/admin/cron-fire` endpoint.**
  - Method: POST
  - Body: `{ cron: 'auto-detect' | 'morning-digest' | 'reset-today', dry_run: boolean }`
  - Auth: `withAuth` HOF + host-only role check
  - Behavior:
    1. Validates `cron` enum
    2. Attempts to acquire scheduler lease (5s timeout); fails fast with 503 if can't acquire (avoid blocking other crons)
    3. Invokes the cron function with `{ dryRun }`
    4. Returns the function result (logs, AuditLog entry id, duration)
    5. AuditLog entry: action `cron_manually_triggered` with fields `{ cron_name, dry_run, account_id, success, error_message? }`

- **D-11: 7 new AuditLog action types added.** Phase 15 contribution to the cumulative enum:
  - `cron_fired_auto_detect` (emitted by scheduler.ts on auto-detect firing)
  - `cron_fired_morning_digest` (same, for digest)
  - `cron_fired_reset_today` (same, for reset)
  - `cron_manually_triggered` (D-10 endpoint)
  - `bootstrap_failed` (D-13 below)
  - `bootstrap_recovered` (D-14 below)
  - `health_check_failed` (D-12 below)

### Health-Check Full Overhaul + Bootstrap Failure Handling (Area #4)

- **D-12: `/api/health` overhaul — closes v2.1 `v21-health-endpoint-db-aware.md` todo early.**
  ```ts
  // code/src/app/api/health/route.ts
  import { NextResponse } from 'next/server';
  import mongoose from 'mongoose';
  import { connectDB } from '@/lib/db';
  import SystemConfig from '@/models/SystemConfig';

  export async function GET() {
    try {
      await connectDB();
      if (mongoose.connection.readyState !== 1) {
        return NextResponse.json({ ok: false, error: 'db_disconnected' }, { status: 503 });
      }
      const cfg = await SystemConfig.findOne({ key: 'bootstrap' }).lean();
      if (cfg?.bootstrap_failed) {
        return NextResponse.json({ ok: false, error: 'bootstrap_failed', detail: cfg.bootstrap_failed }, { status: 503 });
      }
      return NextResponse.json({ ok: true });
    } catch (err) {
      // log + return 503 + AuditLog entry `health_check_failed`
      return NextResponse.json({ ok: false, error: 'db_connect_failed' }, { status: 503 });
    }
  }
  ```
  - **Closes `v21-health-endpoint-db-aware.md`** — Phase 15 ships the same full overhaul that todo proposed. Mark todo COMPLETE during Phase 15 execute with reference to Phase 15 commit.

- **D-13: Bootstrap failure persistence + admin recovery flow.**
  - `server.ts` startup wraps `runBootstrapIfNeeded()` in try/catch
  - On exception: write `SystemConfig` doc `{ key: 'bootstrap', bootstrap_failed: { at: new Date(), error_message: String(err) } }`; emit AuditLog `bootstrap_failed` action; continue with App Runner instance startup (don't crash — health-check signals the failure state instead)
  - On success: clear `SystemConfig.bootstrap_failed` field if present; emit AuditLog `bootstrap_recovered` action (only if a prior failed state existed)
  - `/api/admin/rebootstrap` POST endpoint (host-only): clears `bootstrap_failed` flag → calls `runBootstrapIfNeeded()` directly → returns success/failure
  - Recovery flow: operator notices `/api/health` returns 503 with `bootstrap_failed` → admin Settings shows the failure detail → clicks "Re-run bootstrap" button → POST to `/api/admin/rebootstrap` → AuditLog entries trail the sequence

- **D-14: App-wide try/catch resilience audit (user-direction scope addition).**
  - User direction: "ensure try-catch is also used across the app as a whole to prevent out-right app crashes"
  - **Bounded scope guardrail:** crash-prevention patterns ONLY. No architectural refactoring; no premature abstraction; no full audit-and-rewrite pass.
  - **Concrete additions:**
    1. **Next.js per-segment error boundary** — add `code/src/app/error.tsx` if not present. Catches React render errors in any page; shows a friendly fallback UI; does NOT crash the App Runner instance.
    2. **Next.js root error boundary** — add `code/src/app/global-error.tsx`. Catches errors outside the React tree (rare; React 18 + Next.js 16 spec requirement).
    3. **API route try/catch coverage audit.** Researcher pulls the list of all `code/src/app/api/**/route.ts` files; for each, verify either (a) `withAuth` HOF already wraps in try/catch (yes — confirmed in v1 code scout), OR (b) the route handler has its own try/catch returning `NextResponse.json({error: ...}, { status: 500 })`. Add try/catch to any route lacking it. Avoid over-catching (don't swallow errors that should propagate to logging).
    4. **Cron job try/catch verification.** Researcher confirms each of `auto-detect.ts`, `digest.ts`, `reset-today-status.ts` has try/catch in scheduler.ts firing paths AND in the function bodies. v1 scheduler.ts already has `.catch((err) => console.error(...))` wrappers (confirmed during scout); extend for Phase 12's `sendDigestToGit` addition.
    5. **CodeMirror editor surface protection.** Phase 11's `CodeFileTree.tsx` + Phase 12's `CodeFileEditor.tsx` get an error-boundary wrapper component (`code/src/components/repo/EditorErrorBoundary.tsx`). On editor crash: show "Editor crashed; reload to recover" with a reload button. Doesn't take down the project page.
  - **NOT in scope:** error reporting/aggregation service (Sentry-like) — v2.X polish trigger. Currently errors flow to CloudWatch Logs.

### Anthropic Graceful-Fallback Satisfied by Reference (Claude's Discretion — #6)

- **D-15: OPS-02 satisfied by reference to Phase 14 D-18.**
  - Phase 14 D-18 owns the verification methodology (deploy without API key → trigger runAutoDetect → confirm no-throw + `synopsis_fallback: true` Update doc + AuditLog `anthropic_unavailable_fallback` action)
  - Phase 15 OPS-02 does NOT re-execute the verification in production. Rationale: fallback behavior is deterministic; same code path runs in same container as Phase 14's staging verify; re-running in production adds no signal but adds risk (writes a "no synopsis" thread to prod data).
  - Phase 15 verification artifact references Phase 14's evidence path explicitly: `Phase 14 D-18 verification PASSED (see .planning/phases/14-*/14-VERIFICATION.md when written)`.
  - If Phase 14 verification did NOT pass: Phase 15 cannot ship; cutover blocked until Phase 14 OPS-02 evidence lands.

### Cutover Runbook + Rollback Procedure (Claude's Discretion — #5)

- **D-16: Cutover runbook = extension to Phase 13's `infra/RUNBOOK.md`.**
  - New section: `## Cutover from local Docker to App Runner (HOST-05)`
  - Pre-cutover (~24h before):
    1. Lower GoDaddy DNS TTL for `teamsync.example.com` CNAME from default (~1h) to **300s (5min)** — enables fast rollback
    2. Wait for old TTL to expire (effectively wait the old TTL window before proceeding)
    3. Confirm SES production access approved (per Phase 14 D-11 lead time)
    4. Confirm Phase 14 D-18 Anthropic-fallback verification passed
    5. Confirm Phase 15 cron-status panel showing healthy firings from local Docker
  - Cutover go/no-go criteria:
    - GREEN to proceed: all 5 pre-cutover items satisfied
    - YELLOW (defer cutover): any pre-cutover step shows yellow signal
    - RED (abort cutover): SES production access still pending OR Anthropic fallback failed OR cron-status showing missed firings in last 48h
  - Cutover execution:
    1. Deploy `v2.0.0` tag (triggers GitHub Actions → ECR push → App Runner auto-deploy per Phase 13 D-03..D-06)
    2. Verify `/api/health` returns 200 from App Runner directly (via App Runner's auto-assigned URL `xxxx.awsapprunner.com`, not the custom domain yet)
    3. Update GoDaddy CNAME: `teamsync.example.com → xxxx.awsapprunner.com` (per Phase 13 D-12 DNS validation flow)
    4. Wait 5min for DNS propagation
    5. Verify `/api/health` returns 200 via `https://teamsync.example.com`
    6. Notify team via Slack/email: "team-sync now hosted at teamsync.example.com on AWS App Runner. PWA re-install recommended (Settings → Install app) so service worker picks up new origin."
    7. Monitor for 1-2 days (parallel-run window) — both local Docker AND App Runner pointed at same Atlas; lease (D-04) prevents double-fires
  - Post-cutover (~24-48h after):
    1. Confirm all team members can access; no error reports
    2. Confirm crons fire successfully from App Runner (cron-status admin panel)
    3. Shut down local Docker (`docker-compose down` on the host machine)
    4. Update SETUP.md noting local Docker is DR fallback (restart procedure documented)
    5. Raise GoDaddy DNS TTL back to default (~1h)

- **D-17: Rollback procedure.**
  - Triggered when: any team-member-facing issue (auth failures, page errors, missing crons) reported in first 1-2 days post-cutover that can't be patched live
  - Rollback steps:
    1. Update GoDaddy CNAME: `teamsync.example.com → {local-Docker-tunnel-URL}` (operator maintains a tunnel solution for DR; details captured in SETUP.md per existing v1 Phase 9 patterns)
    2. Wait 5min for DNS propagation (this is why we lowered TTL pre-cutover)
    3. Verify team can access via `teamsync.example.com` again
    4. Local Docker is still running (per parallel-run); no restart needed
    5. App Runner instance can be left running (continues to work; just not getting traffic) or paused via App Runner console
    6. Notify team: "Reverted to local Docker temporarily. Investigating App Runner issues."
    7. Triage the issue via CloudWatch Logs + admin Cron Status panel; fix; redeploy; re-cutover (DNS swap back)
  - **No PWA re-install needed during rollback** — same `teamsync.example.com` hostname; service worker keeps working
  - **DR fallback document** — separately captured in `infra/RUNBOOK.md` as "DR — local Docker fallback procedure" with operator-maintained tunnel/local-IP details (left abstract here since the user knows their home networking setup)

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### v2 Scope + Locked Decisions (Phase 15-specific)
- `.planning/research/V2-SCOPING-REGISTRY.md` § "C-01 — Cron concurrency" — pin=max=1 v2.0 mitigation; v2.3+ EventBridge trigger
- `.planning/research/V2-SCOPING-REGISTRY.md` § "C-04 — Phase 9 verification is dangling" — verify-phase-9-docker todo already linked to Phase 15
- `.planning/research/V2-SCOPING-REGISTRY.md` § "C-09 — Scheduler observability" — CloudWatch metric filter + 25hr SNS alarm
- `.planning/research/V2-SCOPING-REGISTRY.md` § "C-11 — Cutover from local Docker to hosted AWS" — parallel-run pattern
- `.planning/research/V2-SCOPING-REGISTRY.md` § "PC-02 — AWS hosting migration" (lines 894-940) — locked decision 6 (cron concurrency pin)

### Prior Phase CONTEXTs (Hard Dependencies)
- `.planning/phases/13-app-runner-cdk-hosting-surface/13-CONTEXT.md` — D-02 (TeamSync-foundation + TeamSync-app stacks; Phase 15 EXTENDS), D-07 (min=max=1 still in v2.0), D-09 (8-tier billing alarms; Phase 15's SNS topic is INDEPENDENT), D-13 (App Runner health-check config: /api/health probe at port 3000, 10s interval — Phase 15 overhauls /api/health behavior)
- `.planning/phases/14-ses-email-migration-secrets-wiring/14-CONTEXT.md` — D-12..D-16 (EmailEvent + bounce/complaint handling; reference only — Phase 15 doesn't touch), D-18 (Anthropic graceful-fallback verification methodology; Phase 15 OPS-02 references this), D-11 (SES production access lead time gates HOST-05 cutover)

### v2.0 Requirements
- `.planning/REQUIREMENTS.md` § "PC-02 — Observability" → OBS-01..04
- `.planning/REQUIREMENTS.md` § "PC-02 — Operational" → OPS-01..03 + HOST-05 (cutover, carried from Phase 13 per Phase 13 D-02 design choice)
- `.planning/REQUIREMENTS.md` Traceability table

### v2.1 Discrepancy Todos to Reference
- `.planning/todos/pending/2026-05-21-v21-health-endpoint-db-aware.md` — **closed early by Phase 15 D-12**; Phase 15 execute must mark this todo COMPLETE
- `.planning/todos/pending/2026-05-21-v21-plan-checker-independent-review.md` — Phase 15 plans should be reviewed alongside Phases 10/11/12/13/14 plans (NOT closed by Phase 15 itself)

### Existing v1 Assets Phase 15 Builds On
- `code/src/jobs/scheduler.ts` — node-cron scheduler; emits `[scheduler] Firing ...` log lines; Phase 15 adds lease check before firing + AuditLog write
- `code/src/jobs/auto-detect.ts`, `digest.ts`, `reset-today-status.ts` — cron functions; Phase 15 adds optional `{ dryRun?: boolean }` arg + skips external side effects when true
- `code/src/app/api/health/route.ts` — Phase 15 D-12 full overhaul (closes the v2.1 todo)
- `code/src/server.ts` — Phase 15 wraps `runBootstrapIfNeeded()` in try/catch with persistent failure flag
- `code/src/lib/auth.ts` — host-only access gate for `/api/admin/cron-fire` + `/api/admin/rebootstrap`
- `code/src/models/AuditLog.ts` — Phase 15 extends with 7 new action enums (cumulative: Phase 10 + 11 + 12 + 14 + 15 = ~25 actions total)

### New Files Phase 15 Creates
- `code/src/models/SchedulerLease.ts` — Mongoose model for D-04
- `code/src/models/SystemConfig.ts` — likely exists from v1 Phase 9 bootstrap; Phase 15 adds `bootstrap_failed` subdoc shape
- `code/src/jobs/lease.ts` — acquire/heartbeat/release helpers (single point of lease logic)
- `code/src/app/api/admin/cron-fire/route.ts` — D-10 endpoint
- `code/src/app/api/admin/rebootstrap/route.ts` — D-13 endpoint
- `code/src/app/error.tsx` — Next.js per-segment error boundary (D-14)
- `code/src/app/global-error.tsx` — Next.js root error boundary (D-14)
- `code/src/components/admin/CronStatusPanel.tsx` — D-08 admin Settings tab
- `code/src/components/repo/EditorErrorBoundary.tsx` — D-14 CodeMirror crash protection
- Extensions to `infra/lib/stacks/app-stack.ts` (Phase 13's app stack) — 4 metric filters + 1 alarm + SNS topic + email subscription (Phase 15 EXTENDS; no new stack)
- Extensions to `infra/RUNBOOK.md` (Phase 13's runbook) — cutover + rollback sections

### Codebase Maps
- `.planning/codebase/tech.md`, `arch.md`, `quality.md`

### AWS CloudWatch + SNS Reference (for researcher)
- CloudWatch Logs Metric Filter syntax: `https://docs.aws.amazon.com/AmazonCloudWatch/latest/logs/CreateMetricFilterProcedure.html`
- CloudWatch Alarms: `https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/AlarmThatSendsEmail.html`
- SNS topic subscription via CDK: `https://docs.aws.amazon.com/cdk/api/v2/docs/aws-cdk-lib.aws_sns-readme.html`
- Next.js error boundaries: `https://nextjs.org/docs/app/building-your-application/routing/error-handling`
- React error boundary pattern: `https://react.dev/reference/react/Component#catching-rendering-errors-with-an-error-boundary`

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets

- **`code/src/jobs/scheduler.ts`** — node-cron v4 setup with 3 jobs already firing distinct log lines. Phase 15 wraps each firing in lease-check + AuditLog write. Existing `.catch()` error logging preserved.

- **`code/src/lib/auth.ts`** — `withAuth` HOF + host-only role check pattern; reused for `/api/admin/cron-fire` and `/api/admin/rebootstrap`.

- **AuditLog model** — Phase 15 adds 7 new action types to the cumulative enum (D-11).

- **MongoDB connection singleton (`code/src/lib/db.ts`)** — used by lease acquire + health check + cron functions.

- **Phase 13's `TeamSync-foundation` + `TeamSync-app` stacks** — Phase 15 EXTENDS (4 metric filters + 1 alarm + SNS topic added to app-stack). NO new CDK stacks.

### Established Patterns

- **Centralized lib-gate pattern** — `code/src/jobs/lease.ts` is the SOLE writer to the SchedulerLease collection. Direct Mongoose calls from scheduler.ts are anti-pattern.

- **Mongoose TTL index pattern** (from Phase 14's EmailEvent + Phase 10's AuditLog) — Phase 15's SchedulerLease + bootstrap_failed both use TTL behavior (lease auto-expires; bootstrap retry uses time-based logic).

- **Optimistic-UI explicitly rejected** for destructive ops (per Phase 12 D-17). Phase 15's "Fire Now" button shows in-flight state ("Firing...") until server response; on failure, toast error with action `[Retry]`.

### Integration Points

- **Phase 13 dependency**: Phase 15 cannot deploy CDK changes until Phase 13's foundation + app stacks ship. Plan must declare hard dependency.

- **Phase 14 dependency**: Phase 15 OPS-02 references Phase 14 D-18's verification evidence. Phase 14 must complete + verify-pass before Phase 15 ships.

- **Phase 12 dependency (forward)**: Phase 15's app-wide try/catch audit (D-14) covers Phase 12's `sendDigestToGit` call in `digest.ts`. Phase 12 must complete its modifications first (so Phase 15's audit sees the final state of cron functions).

- **Cron Status admin panel + EmailEvent admin panel coexistence**: Phase 14 D-16 adds an "Recent email failures" tab; Phase 15 D-08 adds a "Cron Status" tab. Both live in admin Settings (host-only); panel structure shared.

</code_context>

<specifics>
## Specific Ideas

- **User-stated direction on resilience scope (D-14):** "ensure try-catch is also used across the app as a whole to prevent out-right app crashes". Phase 15 scope ALSO includes app-wide crash-prevention audit. Bounded by guardrail: visible-crash-prevention only, not full audit-and-rewrite.

- **Lease as canonical concurrency guarantee** (D-05): future scale-out work doesn't need to re-litigate concurrency safety. Locked permanently into the steady-state architecture.

- **Cron status panel = passive view + Dry Run + Fire Now** (D-08 / D-09 / D-10): user explicitly chose to support manual cron testing in production for incident triage. Dry-run plumbing required in each cron function — non-trivial code change to support `DRY_RUN=true` flag that skips side effects but emits same logs + AuditLog entries.

- **Health-check full overhaul closes v2.1 todo early** (D-12): the v2.1 `v21-health-endpoint-db-aware.md` todo is OBSOLETE after Phase 15 ships. Phase 15 plan must include marking that todo COMPLETE during execute (move to `todos/resolved/` or similar; commit `chore(todos): close v21-health-endpoint-db-aware — superseded by Phase 15 D-12`).

- **Cutover runbook is extension, not new file** (D-16/D-17): adds sections to Phase 13's `infra/RUNBOOK.md`. Avoid creating parallel runbooks.

- **Anthropic-fallback satisfied by reference, not re-execution** (D-15): production re-execution adds risk without signal. Phase 14 D-18 evidence is canonical.

</specifics>

<deferred>
## Deferred Ideas

### v2.X upgrade triggers
- **PagerDuty / Slack alarm escalation** (D-02 alternative) — current model = email-only. v2.X when response-time SLA tightens.
- **EventBridge cron migration** (C-01/C-09 v2.3+ trigger) — replaces node-cron entirely; lease (D-04) becomes obsolete (or becomes lease-on-EventBridge-target).
- **PrivateLink for Atlas** (C-02 v2.3+ trigger) — replaces 0.0.0.0/0 allowlist.
- **Sentry / Datadog error aggregation** (D-14 alternative) — currently errors flow to CloudWatch Logs only. v2.X polish.
- **Live cron-testing dry-run plumbing maturation** — current cron dry-run skips all side effects. v2.X may want finer-grained controls (e.g., dry-run with email send to test address; dry-run with git commit but no push).

### Visual polish (deferred to Claude Design audit wave)
- Cron Status admin panel layout + buttons styling
- Sparkline / history table visual treatment
- Error boundary fallback UI design
- "Reload" button on editor error boundary

### Cross-phase carry-forwards CONFIRMED CLOSED
- Phase 13 D-09 SES per-service cost alarm — fires when Phase 14 ships SES (no Phase 15 action needed)
- Phase 14 D-18 Anthropic graceful-fallback verification — Phase 15 OPS-02 satisfied by reference (D-15)
- Phase 13 D-13 health-check probe config — Phase 15 D-12 overhauls behavior; probe config unchanged

### v2.1 Discrepancy Todos affected
- **`v21-health-endpoint-db-aware.md` CLOSES EARLY** in Phase 15 D-12. Phase 15 execute must mark this todo COMPLETE (move + commit).
- All other v2.1 discrepancy todos remain open and on track for v2.1 wave.

### Reviewed Todos (folded)
- `2026-03-18-verify-phase-7-cron-jobs-and-automation-end-to-end.md` — already linked to Phase 15 via `resolves_phase: 15` (from /gsd:new-milestone). Phase 15's full observability + Cron Status panel + verification checkpoint COVERS this todo end-to-end; Phase 15 execute marks COMPLETE.
- `2026-03-25-verify-phase-9-docker-self-hosting-and-pwa-end-to-end.md` — already linked to Phase 15 via `resolves_phase: 15`. Phase 15's cutover dry-run + rollback procedure validates the Docker fallback path; the PWA install path is exercised during cutover team-comms step. Phase 15 execute marks COMPLETE.

</deferred>

---

*Phase: 15-Observability + Operational Cutover*
*Context gathered: 2026-05-21*
