# Phase 15: Observability + Operational Cutover - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in `15-CONTEXT.md` — this log preserves the alternatives considered.

**Date:** 2026-05-21
**Phase:** 15-observability-operational-cutover
**Areas discussed:** #1 Scheduler alarm granularity, #2 Cron concurrency during cutover, #3 Operator visibility, #4 First-run bootstrap failure handling

**Areas at Claude's discretion (not discussed):** #5 Cutover rollback procedure, #6 Anthropic verification execution

---

## Area #1 — Scheduler Alarm Granularity

**Initial selection (gray-area pick):** Locked hybrid — 1 alarm on `[scheduler] Firing ` prefix + 3 forensic per-job CW metrics. 25hr threshold per C-09.

**Sub-decision asked:** SNS routing — who is notified when the scheduler alarm fires?

| Option | Description | Selected |
|--------|-------------|----------|
| Email to a dedicated alerts address | `alerts@example.com` (or david@ fallback). Single channel; v2.X PagerDuty trigger. | ✓ |
| Email + Slack via webhook subscription on SNS | Catches faster than email alone (Slack push). Requires new secret + Slack workspace integration. | |
| Email only — to multiple admins | Multi-subscription email list. Redundant; cross-talk on resolution. | |

**User's choice:** Option 1 (dedicated alerts email).

**Notes:** `alerts@example.com` is preferred long-term but role-based alias may not be provisioned by cutover. Phase 15 plan-phase researcher checks status of `2026-05-20-migrate-teamsync-aws-root-email-from-david-to-dedicated-alias.md` triggered TODO; if alias is live → wire alerts@; otherwise → wire david@ + flip during email-migration. Captured in CONTEXT.md D-02.

---

## Area #2 — Cron Concurrency During Cutover

**Initial selection (gray-area pick):** Locked MongoDB-backed scheduler_lease collection — only the lease holder fires crons (5-min TTL).

**Sub-decision asked:** Keep lease as permanent infrastructure or remove post-cutover?

| Option | Description | Selected |
|--------|-------------|----------|
| Keep permanently | Lease stays as steady-state safety; supersedes C-01 pin=1 as canonical concurrency guarantee. Future scale-out unblocks without revisiting. | ✓ |
| Cutover-only — remove after parallel-run | Lease only during 1-2 day overlap; remove via env var or code revert post-cutover. Simpler steady-state. Risk: no safety net for future accidents. | |
| Replace pin=1 mitigation entirely | Lease + remove pin=1 from CDK. Allows horizontal scale for traffic. Only useful if traffic justifies — internal team likely doesn't. | |

**User's choice:** Option 1 (keep permanently).

**Notes:** Lease becomes the canonical safety floor. Pin=1 remains in v2.0 but its purpose downgrades from "cron-concurrency mitigation" to "cost mitigation + simpler scaling model". Captured in CONTEXT.md D-04..D-07.

---

## Area #3 — Operator Visibility (In-App Cron Status Panel)

**Initial selection (gray-area pick):** Locked host-only admin Settings tab; last-fired timestamps + last 7 firings queryable via AuditLog.

**Sub-decision asked:** Scope — passive view only, or active 'Fire now' controls?

| Option | Description | Selected |
|--------|-------------|----------|
| Passive view only | Read-only history. No manual triggers. | |
| Passive + 'Fire now' buttons (host-only) | Adds live-trigger buttons. Side effects real. | |
| Passive + 'Dry-run' buttons | Dry-run skips external side effects; shows what WOULD have happened. | |

**User's choice:** Options 2 AND 3 combined — "passive but allow for admin(s) to test the flow (with both dry run and live tests) to find any potential bugs or bottlenecks".

**Notes:** Three controls per cron row: View History (passive) + Dry Run (no side effects; AuditLog still written with `dry_run: true`) + Fire Now (live; side effects real). Dry-run plumbing added to each cron function (auto-detect, digest, reset-today). `/api/admin/cron-fire?dry_run=true|false` endpoint. Bigger Phase 15 scope accepted — admin testing surface is v2.0 quality safety net. Captured in CONTEXT.md D-08..D-10.

---

## Area #4 — First-Run Bootstrap Failure Handling

**Initial selection (gray-area pick):** Locked bootstrap wrapped in try/catch; on failure → SystemConfig flag + /api/health 503 + /api/admin/rebootstrap recovery endpoint.

**Sub-decision asked:** Health-check change scope — close v2.1 todo early (full overhaul), or narrow (only bootstrap-failed), or defer entirely?

| Option | Description | Selected |
|--------|-------------|----------|
| Full overhaul — close v2.1 todo early | Bootstrap-failed AND DB-aware health-check in Phase 15. Closes `v21-health-endpoint-db-aware.md`. Same file edit; ~+10 LOC; trivial scope addition. | ✓ |
| Narrow — only bootstrap-failed | DB-aware remains in v2.1 todo. Cleanest scope separation. | |
| Defer ALL health-check changes to v2.1 | Bootstrap state surfaced only via admin panel. Lowest scope; weakest deploy-time signal. | |

**User's choice:** Option 1 (full overhaul) with explicit additional direction: "ensure try-catch is also used across the app as a whole to prevent out-right app crashes".

**Notes:** Scope expansion beyond health-check — app-wide try/catch resilience pattern. Phase 15 D-14 captures the bounded version of this work:
- Next.js per-segment error boundary (`code/src/app/error.tsx`)
- Next.js root error boundary (`code/src/app/global-error.tsx`)
- API route try/catch coverage audit
- Cron job try/catch verification (extends for Phase 12's `sendDigestToGit`)
- CodeMirror editor surface error boundary

**Scope guardrail:** crash-prevention patterns ONLY. NOT a full audit-and-rewrite pass. No premature abstraction.

Phase 15 D-12 closes the `v21-health-endpoint-db-aware.md` v2.1 discrepancy todo. Phase 15 execute marks it COMPLETE during runtime. Captured in CONTEXT.md D-12..D-14 + Specifics.

---

## Claude's Discretion (defaults locked without discussion)

### #5 — Cutover rollback procedure
- Documented as extension to Phase 13's `infra/RUNBOOK.md` (NOT a separate runbook)
- Pre-cutover: lower GoDaddy DNS TTL to 5min (enables fast rollback)
- Go/no-go criteria: GREEN if all 5 pre-cutover items satisfied; RED if SES production access pending OR Anthropic fallback unverified OR cron-status showing missed firings in last 48h
- Cutover steps: deploy v2.0.0 tag → verify App Runner URL → swap GoDaddy CNAME → wait 5min → verify via custom domain → team notification → monitor 1-2 days
- Rollback: GoDaddy CNAME revert to local-Docker-tunnel-URL → 5min DNS propagation → team notification. No PWA re-install (same hostname).
- Captured in CONTEXT.md D-16/D-17.

### #6 — Anthropic graceful-fallback verification
- Phase 15 OPS-02 satisfied **by reference** to Phase 14 D-18 evidence (no re-execution in production)
- Rationale: fallback behavior is deterministic; same code path runs in same container; re-running in production adds no signal but adds risk
- If Phase 14 D-18 didn't pass → Phase 15 cutover blocked
- Captured in CONTEXT.md D-15.

---

## Deferred Ideas

### v2.X upgrade triggers
- PagerDuty / Slack alarm escalation (D-02 alternative) — when response-time SLA tightens
- EventBridge cron migration (C-01/C-09 v2.3+) — replaces node-cron; lease becomes obsolete or refactored
- PrivateLink for Atlas (C-02 v2.3+)
- Sentry / Datadog error aggregation (D-14 alternative) — currently CloudWatch only
- Finer-grained dry-run controls (D-09 alternative) — e.g., dry-run with email send to test address

### Visual polish (deferred to Claude Design audit wave)
- Cron Status admin panel layout + buttons styling
- Sparkline / history table visual treatment
- Error boundary fallback UI design

### Cross-phase status
- **Phase 13 D-09 SES per-service cost alarm:** fires when Phase 14 ships SES. No Phase 15 action.
- **Phase 14 D-18 Anthropic graceful-fallback verification:** Phase 15 OPS-02 satisfied by reference. No re-execution.
- **Phase 13 D-13 health-check probe config:** unchanged (port 3000, 10s interval); Phase 15 overhauls health-check BEHAVIOR (200/503 logic).

### v2.1 Discrepancy Todos
- **CLOSES EARLY:** `v21-health-endpoint-db-aware.md` — Phase 15 D-12 ships the full overhaul. Phase 15 execute marks COMPLETE.
- **REMAINS OPEN:** All 5 other v2.1 discrepancy todos (ACTV-05 tick, debug session cleanup, UAT/verify artifacts, plan-checker re-review, conflict-marker regex monitor).

### Folded Todos
- `2026-03-18-verify-phase-7-cron-jobs-and-automation-end-to-end.md` (resolves_phase: 15 from /gsd:new-milestone) — Phase 15's observability + Cron Status panel + verification checkpoint COVERS end-to-end. Mark COMPLETE during execute.
- `2026-03-25-verify-phase-9-docker-self-hosting-and-pwa-end-to-end.md` (resolves_phase: 15) — Phase 15's cutover dry-run + rollback procedure validates Docker fallback; PWA install exercised during team-comms step. Mark COMPLETE during execute.

---

*Phase: 15-observability-operational-cutover*
*Discussion logged: 2026-05-21*
