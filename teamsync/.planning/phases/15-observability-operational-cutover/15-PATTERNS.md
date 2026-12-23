# Phase 15: Observability + Operational Cutover - Pattern Map

**Mapped:** 2026-05-21
**Status:** Ready to plan
**Method:** Inline pattern-mapper (orchestrator role, Task tool unavailable per v2.0 quality-process gap — see `v21-plan-checker-independent-review.md` todo)

This document inventories the closest existing analogs in the v1 + Phase 13/14 codebase for every file Phase 15 creates or modifies. Each entry pairs a "what I am doing" with a "look at this exact file for the pattern".

---

## File Inventory (Phase 15 Creates / Modifies)

### Mongoose Models (Phase 15 creates / extends)

| File | Op | Closest Analog | Why |
|------|-----|----------------|-----|
| `code/src/models/SchedulerLease.ts` | CREATE | `code/src/models/RevokedToken.ts` | TTL index pattern + single-doc collection idiom |
| `code/src/models/SystemConfig.ts` | CREATE (new model wrapper) | `code/src/models/Account.ts` | Standard Mongoose schema + named exports; pre-existing `system_config` raw collection (from v1 Phase 9 `bootstrap.ts`) gets a typed model wrapper |
| `code/src/models/AuditLog.ts` (Phase 10 created) | MODIFY (extend action enum) | `.planning/phases/11-*/11-01-PLAN.md` Task 01-2 (Phase 11's enum extension) | Append-only enum widening pattern |

### Lease + Cron Lib Layer (Phase 15 creates)

| File | Op | Closest Analog | Why |
|------|-----|----------------|-----|
| `code/src/jobs/lease.ts` | CREATE | `code/src/lib/recordManualActivity.ts` + `code/src/lib/notifications.ts` | Centralized-gate pattern: SOLE writer to the lease collection (mirrors `recordManualActivity` as SOLE writer to ActivityLog from app code; `createNotification` as SOLE writer to Notification) |
| `code/src/jobs/scheduler.ts` | MODIFY (lease-check gate + AuditLog write before firing) | `code/src/jobs/scheduler.ts` (current v1) | The existing scheduler emits `[scheduler] Firing ...` log lines; Phase 15 wraps each tick with a `lease.canFire(instanceId)` check + `recordAudit({action: 'cron_fired_*', ...})` write |
| `code/src/jobs/auto-detect.ts` | MODIFY (add `{dryRun?: boolean}` arg) | `code/src/jobs/digest.ts` (Phase 14's post-migration shape — adds `account.email_suppressed` skip; same "guard side effects" pattern) | Add `if (!dryRun) { ... }` wrappers around external side effects: git commits, Anthropic API call, Update insertion, notification creation |
| `code/src/jobs/digest.ts` | MODIFY (add `{dryRun?: boolean}` arg) | `code/src/jobs/digest.ts` (Phase 14's post-migration shape, also includes Phase 12's `sendDigestToGit` call) | Skip `sendEmail`, skip `sendDigestToGit`, skip notification creation when dryRun=true |
| `code/src/jobs/reset-today-status.ts` | MODIFY (add `{dryRun?: boolean}` arg) | `code/src/jobs/reset-today-status.ts` (current v1 — 8-line minimal function) | Skip `Account.updateMany($set: {working_on_today: []})` when dryRun=true |

### API Routes (Phase 15 creates / refactors)

| File | Op | Closest Analog | Why |
|------|-----|----------------|-----|
| `code/src/app/api/admin/cron-fire/route.ts` | CREATE | `code/src/app/api/auth/accounts/[id]/status/route.ts` | Host-only admin POST endpoint pattern (`withAuth` HOF + `user.role !== 'host'` guard returning 403) |
| `code/src/app/api/admin/rebootstrap/route.ts` | CREATE | Same as above (host-only admin POST) | Idempotent recovery operation — checks SystemConfig.bootstrap_failed flag + re-runs runBootstrapIfNeeded() |
| `code/src/app/api/admin/cron-status/route.ts` | CREATE | `code/src/app/api/digest/route.ts` | Read-only GET that aggregates AuditLog query results (last 7 firings per cron via `AuditLog.find({action: 'cron_fired_*'}).sort({timestamp:-1}).limit(7)` pattern, matching digest route's data-shape construction) |
| `code/src/app/api/health/route.ts` | REFACTOR (full overhaul per D-12) | `code/src/lib/db.ts` (connectDB + mongoose.connection.readyState pattern) | Connect → check readyState → query SystemConfig.bootstrap_failed → return 200/503 with reason. Code snippet is in 15-CONTEXT.md D-12. |

### Server Bootstrap (Phase 15 wraps)

| File | Op | Closest Analog | Why |
|------|-----|----------------|-----|
| `code/server.ts` | MODIFY (wrap `runBootstrapIfNeeded()` in try/catch + persistent failure flag) | `code/src/lib/bootstrap.ts` (current v1 — already throws; just doesn't persist failure) | The current bootstrap.ts throws on failure; server.ts currently `process.exit(1)` on caught error. Phase 15 changes server.ts to: catch → write SystemConfig.bootstrap_failed doc → emit AuditLog `bootstrap_failed` action → CONTINUE starting server (so health-check signals the failure rather than crashing the App Runner instance) |

### Next.js Error Boundaries (Phase 15 creates)

| File | Op | Closest Analog | Why |
|------|-----|----------------|-----|
| `code/src/app/error.tsx` | CREATE | No direct v1 analog — Next.js 16 framework file. Modeled on official Next.js 16 docs (https://nextjs.org/docs/app/building-your-application/routing/error-handling) | Per-segment React error boundary; receives `{error, reset}` props from Next.js routing layer. Must be `'use client'`. Render a friendly fallback with "Try again" button → calls `reset()` |
| `code/src/app/global-error.tsx` | CREATE | Same Next.js 16 docs reference | Root-level error boundary catching errors outside the React tree. Replaces the root HTML structure on error (must wrap content in `<html><body>` itself). Logs to console (CloudWatch) before render |
| `code/src/components/repo/EditorErrorBoundary.tsx` | CREATE | `code/src/components/repo/CodeFileEditor.tsx` (Phase 12 creates) is the component wrapped; React error boundary class component pattern from React docs (https://react.dev/reference/react/Component#catching-rendering-errors-with-an-error-boundary) | React 18 doesn't ship a functional error boundary — must be a class component with `componentDidCatch` + `getDerivedStateFromError`. Phase 11/12's CodeFileTree + CodeFileEditor are the consumers |

### Admin Settings UI (Phase 15 creates)

| File | Op | Closest Analog | Why |
|------|-----|----------------|-----|
| `code/src/components/admin/CronStatusPanel.tsx` | CREATE | `code/src/components/admin/EmailFailuresPanel.tsx` (Phase 14 D-16 creates) | Sibling admin Settings tab in the same admin Settings tab strip; shares the host-only Settings layout + table-of-rows visual idiom; both call admin GET endpoints for read-only data + POST endpoints for actions ("Remove suppression" in EmailFailuresPanel ↔ "Dry Run" + "Fire Now" in CronStatusPanel) |

### Infrastructure (Phase 15 EXTENDS Phase 13's stacks — NO new CDK stacks)

| File | Op | Closest Analog | Why |
|------|-----|----------------|-----|
| `infra/lib/stacks/app-stack.ts` | MODIFY (add log group + 4 metric filters + 1 alarm + SNS topic + email subscription) | Phase 14's `infra/lib/stacks/email-events-stack.ts` (or fold-into-foundation per Phase 14 Plan 14-06) — establishes the SNS topic + Lambda subscriber CDK pattern | Phase 14 D-12 already created an SNS topic (`TeamSync-EmailEvents`) with email subscription for the email-events flow. Phase 15's `TeamSync-SchedulerAlerts` topic mirrors that shape but is INDEPENDENT (different escalation audiences per Phase 13 D-09 forward-flag) |
| `infra/lib/stacks/app-stack.ts` (also) | MODIFY (cron-status log retention) | Phase 13 D-13 health-check probe configuration (existing) | App Runner auto-creates a CloudWatch Log Group for the service's stdout/stderr; Phase 15 explicitly references this Log Group as the metric-filter target |
| `infra/RUNBOOK.md` | MODIFY (extend with `## Cutover from local Docker to App Runner (HOST-05)` section + `## Rollback procedure` section) | Phase 13's `infra/RUNBOOK.md` (created in Phase 13 Plan 13-05 — operator-facing manual deploy + DNS steps) | Phase 13's runbook structure (sections per operator-task) is the template; Phase 15 appends two new sections without restructuring existing ones |

---

## Pattern Catalog (Closest Analogs)

### Pattern 1 — TTL-Indexed Single-Doc Collection (lease.ts target)

**Closest analog:** `code/src/models/RevokedToken.ts` (created by v1 Phase 6 Auth Overhaul)

**Why:** RevokedToken is a Mongoose model with a TTL index that auto-expires documents. Phase 15's SchedulerLease has the same shape but with a single global lease document (one record total, not many) and a 5-min TTL.

**Pattern excerpt** (`RevokedToken.ts` schema):
```typescript
const RevokedTokenSchema = new mongoose.Schema({
  jti: { type: String, required: true, unique: true, index: true },
  expires_at: { type: Date, required: true },
});
// TTL index: docs auto-expire when expires_at < now
RevokedTokenSchema.index({ expires_at: 1 }, { expireAfterSeconds: 0 });
```

**Phase 15's SchedulerLease.ts will be:**
```typescript
const SchedulerLeaseSchema = new mongoose.Schema({
  lease_key: { type: String, required: true, unique: true, default: 'global' },
  holder_id: { type: String, required: true },
  acquired_at: { type: Date, required: true, default: Date.now },
  expires_at: { type: Date, required: true },
});
SchedulerLeaseSchema.index({ expires_at: 1 }, { expireAfterSeconds: 0 });
```

**Key difference:** `unique: true` on `lease_key` enforces "single global lease doc"; RevokedToken has many docs (one per revoked JWT).

---

### Pattern 2 — Centralized Lib-Gate (lease.ts as SOLE writer)

**Closest analog:** `code/src/lib/recordManualActivity.ts` (v1 Phase 4)

**Why:** `recordManualActivity` is the SOLE writer to ActivityLog. API routes and cron jobs call `recordManualActivity({...})` rather than `ActivityLog.create({...})` directly. The same pattern applies to `code/src/lib/notifications.ts` (`createNotification` as SOLE writer to Notification model) and Phase 10 D-09's `code/src/lib/audit.ts` (`recordAudit` as SOLE writer to AuditLog).

**Pattern excerpt** (`recordManualActivity.ts`):
```typescript
export async function recordManualActivity(input: { ... }): Promise<void> {
  await connectDB();
  await ActivityLog.create({ ...input, timestamp: new Date() });
}
```

**Phase 15's lease.ts exports:**
- `acquireLease(holderId: string): Promise<boolean>` — atomic acquire-or-renew via `findOneAndUpdate` upsert with stale-lease guard
- `heartbeatLease(holderId: string): Promise<boolean>` — periodic renewal (every 60s) by current holder
- `releaseLease(holderId: string): Promise<void>` — graceful release on shutdown (sets expires_at = now)
- `isLeaseHolder(holderId: string): Promise<boolean>` — read-only check used by scheduler cron-firing gate
- `getLeaseStatus(): Promise<{holder_id, acquired_at, expires_at} | null>` — diagnostic read for admin panel

Direct Mongoose `SchedulerLease.findOneAndUpdate(...)` calls from `scheduler.ts` are an anti-pattern (linted via "fence" if needed).

---

### Pattern 3 — Dry-Run Plumbing (3 cron functions)

**Closest analog:** Phase 14's post-migration `code/src/jobs/digest.ts` (per Plan 14-05) — the email-suppression skip pattern (`if (account.email_suppressed === true) { continue; }`) demonstrates how to guard external side effects without changing the function's overall shape.

**Why:** The pattern is: function takes an optional flag → branch on the flag → skip external mutations → still emit logs + AuditLog entries.

**Phase 15's pattern** (applied to all 3 cron functions):
```typescript
export async function runAutoDetect(options?: { dryRun?: boolean }): Promise<void> {
  const dryRun = options?.dryRun ?? false;
  await connectDB();
  // ... existing logic ...
  for (const project of projects) {
    // ... computation ...
    if (!dryRun) {
      // External side effects: git commit, Anthropic call, Update.insertOne, createNotification
      await Update.create({ ... });
      await createNotification({ ... });
    } else {
      console.log(`[auto-detect] DRY_RUN: would create Update for project ${project._id}`);
    }
  }
  // AuditLog entry written regardless (with dry_run: boolean field)
  await recordAudit({ action: 'cron_fired_auto_detect', dry_run: dryRun, ... });
}
```

---

### Pattern 4 — Host-Only Admin Route (cron-fire, rebootstrap, cron-status)

**Closest analog:** `code/src/app/api/auth/accounts/[id]/status/route.ts` (v1 Phase 6 Auth Overhaul)

**Why:** The existing pattern combines `withAuth` HOF (authentication) + a host-role check inside the handler body (authorization). Returns 403 on non-host.

**Pattern excerpt:**
```typescript
import { withAuth } from '@/lib/auth';

export const POST = withAuth(async (req, _ctx, user) => {
  if (user.role !== 'host') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }
  // ... admin logic ...
});
```

**Phase 15's admin endpoints** (`/api/admin/cron-fire`, `/api/admin/rebootstrap`, `/api/admin/cron-status`) all use this identical wrapper. Phase 14's `/api/admin/email-events` route (created in Plan 14-07) uses the same pattern — Phase 15 conforms.

---

### Pattern 5 — CDK CloudWatch Metric Filter + Alarm + SNS

**Closest analog:** Phase 14's `infra/lib/stacks/email-events-stack.ts` (or fold into foundation per Plan 14-06) — establishes the SNS topic + email subscription CDK pattern using `aws-cdk-lib/aws-sns`.

**Phase 15's app-stack.ts extension** will add (in order):
1. `LogGroup` reference: import the App Runner service's auto-created log group (via the service's `logGroupArn` output, OR via `cdk.aws_logs.LogGroup.fromLogGroupName(...)` if the name is deterministic from the service ARN per AWS docs)
2. Four `MetricFilter` resources:
   - `SchedulerFiringTotal` matching pattern `"[scheduler] Firing "` (note trailing space — matches all 3 cron firing lines)
   - `SchedulerFiringAutoDetect` matching `"[scheduler] Firing auto-detect"`
   - `SchedulerFiringMorningDigest` matching `"[scheduler] Firing morning digest"`
   - `SchedulerFiringMidnightReset` matching `"[scheduler] Firing midnight reset"` (NOTE: actual v1 log line is `midnight reset`, NOT `reset-today` — see CONTEXT.md D-01 verify directive and scheduler.ts line 39)
3. One `Alarm` on `SchedulerFiringTotal`:
   - Threshold: sum < 1 over 25h evaluation period
   - DatapointsToAlarm: 1
   - TreatMissingData: BREACHING (covers "CloudWatch agent dead" case per D-03)
   - Alarm action → SNS publish
4. One `Topic` (`TeamSync-SchedulerAlerts`) — INDEPENDENT from Phase 13's billing topics (different escalation audiences per Phase 13 D-09 forward-flag)
5. One `EmailSubscription` on the topic (endpoint resolved per email-alias status check — see RESEARCH.md)
6. Subscription confirmation runbook step (manual click; pre-cutover task)

**Pattern excerpt** (Phase 14 SNS topic pattern, simplified):
```typescript
import * as sns from 'aws-cdk-lib/aws-sns';
import * as subs from 'aws-cdk-lib/aws-sns-subscriptions';

const topic = new sns.Topic(this, 'TeamSyncSchedulerAlerts', {
  topicName: 'TeamSync-SchedulerAlerts',
  displayName: 'team-sync scheduler alerts',
});
topic.addSubscription(new subs.EmailSubscription('alerts@example.com'));
```

The alarm-to-topic wiring uses `cloudwatch.Alarm.addAlarmAction(new cloudwatchActions.SnsAction(topic))` pattern.

---

### Pattern 6 — Next.js 16 Error Boundary (app/error.tsx + app/global-error.tsx)

**Closest analog:** None in v1 codebase (Phase 15 is the first to add Next.js error boundaries). Pattern is taken from Next.js 16 official docs.

**Important contract differences:**
- `error.tsx` (per-segment) — receives `{error: Error & {digest?: string}, reset: () => void}` props; must be `'use client'`; can return JSX that fits inside the parent layout
- `global-error.tsx` (root) — same props; must render a complete HTML document (`<html><body>...</body></html>`) because it REPLACES the root layout on root-level errors; must be `'use client'`

**Phase 15's error.tsx:**
```tsx
'use client';

export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  // CloudWatch logging happens via console.error (App Runner stdout → CloudWatch Logs)
  console.error('[error.tsx]', error);
  return (
    <div style={{ padding: '2rem' }}>
      <h2>Something went wrong</h2>
      <p>{error.message}</p>
      <button onClick={reset}>Try again</button>
    </div>
  );
}
```

**Phase 15's global-error.tsx** wraps the same content in `<html><body>` tags as required by Next.js 16.

---

### Pattern 7 — React Class-Component Error Boundary (EditorErrorBoundary.tsx)

**Closest analog:** None in v1 codebase (Phase 15 introduces). Pattern from React docs.

**Why class component:** React 18 still does NOT support functional error boundaries; `componentDidCatch` and `getDerivedStateFromError` are class-only lifecycle methods.

**Pattern excerpt:**
```tsx
'use client';

import React, { Component, ReactNode } from 'react';

interface State { hasError: boolean }

export class EditorErrorBoundary extends Component<{ children: ReactNode }, State> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }
  static getDerivedStateFromError(): State { return { hasError: true }; }
  componentDidCatch(error: Error) { console.error('[EditorErrorBoundary]', error); }
  render() {
    if (this.state.hasError) {
      return (
        <div style={{ padding: '1rem', border: '1px solid red' }}>
          <p>Editor crashed; reload to recover.</p>
          <button onClick={() => window.location.reload()}>Reload</button>
        </div>
      );
    }
    return this.props.children;
  }
}
```

**Consumers:** Phase 12's `CodeFileEditor.tsx` (or the parent project page component that hosts both `CodeFileTree.tsx` from Phase 11 + `CodeFileEditor.tsx`) wraps the editor surface like:
```tsx
<EditorErrorBoundary><CodeFileEditor {...props} /></EditorErrorBoundary>
```

---

### Pattern 8 — Admin Settings Tab Layout (CronStatusPanel.tsx)

**Closest analog:** Phase 14's `code/src/components/admin/EmailFailuresPanel.tsx` (Plan 14-07)

**Why:** EmailFailuresPanel is the sibling admin tab created one phase earlier in the same Settings tab strip. CronStatusPanel adopts the same:
- Server-side fetch via SWR or React Query against `/api/admin/cron-status` (read-only data)
- Table rows representing per-cron status (one row per cron job)
- Per-row action buttons → POST against `/api/admin/cron-fire` with `{cron, dry_run}` body
- Host-only access enforced at API level; UI doesn't need to gate (the API returns 403 for non-host members)
- Loading/error states match EmailFailuresPanel's idiom

---

### Pattern 9 — AuditLog Action Enum Cumulative State

**Pattern:** Append-only enum widening (mirrors Phase 11 → 12 → 14 chain).

**Cumulative state by phase:**

| Phase | Actions Added | Cumulative Count |
|-------|---------------|------------------|
| 10 | `oauth_signin`, `oauth_token_refresh`, `oauth_link`, `oauth_unlink`, `git_commit`, `git_push`, `repo_link`, `repo_unlink` | 8 |
| 11 | `convention_deviation_observed`, `team_sync_yml_invalid`, `team_sync_yml_unknown_key`, `github_rate_limit_reached` | 12 |
| 12 | `git_commit_pushed`, `merge_resolved_via_autopull`, `text_conflict_unresolved`, `digest_committed`, `digest_skipped_no_activity`, `digest_commit_failed`, `git_file_deleted` | 19 |
| 14 | `email_suppressed_added`, `email_suppression_removed`, `anthropic_unavailable_fallback` | 22 |
| **15** | **`cron_fired_auto_detect`, `cron_fired_morning_digest`, `cron_fired_reset_today`, `cron_manually_triggered`, `bootstrap_failed`, `bootstrap_recovered`, `health_check_failed`** | **29** |

**Phase 15 cumulative declaration** (in Plan 15-01): the schema enum literal must list ALL 29 values in the same order. The TypeScript `AuditAction` type union must also list all 29. Tests verify the enum length didn't regress.

---

### Pattern 10 — SystemConfig Model Wrapper (Bootstrap Failure Persistence)

**Closest analog:** `code/src/lib/bootstrap.ts` (v1 Phase 9) — uses raw `db.collection('system_config')` for the `bootstrapped: true` flag. No Mongoose model wrapper exists in v1.

**Why Phase 15 creates a model wrapper:** D-13's `SystemConfig.bootstrap_failed` sub-document needs typed reads from multiple call sites (`/api/health`, `/api/admin/rebootstrap`, bootstrap recovery flow). A Mongoose model gives compile-time guarantees against typo'd field names.

**Phase 15's SystemConfig.ts schema:**
```typescript
const SystemConfigSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true },         // 'bootstrap' for the bootstrap-state doc; matches v1's 'bootstrapped' key
  value: { type: mongoose.Schema.Types.Mixed },                 // free-form per-key value
  bootstrap_failed: {                                            // present on the 'bootstrap' key doc only
    at: { type: Date },
    error_message: { type: String },
  },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now },
}, { collection: 'system_config' });  // pin collection name to match v1 raw collection
```

**Backward compatibility:** the existing v1 doc `{ key: 'bootstrapped', value: true, createdAt: ... }` validates against this schema (extra fields ignored; required fields present). Phase 15's bootstrap-failure flow writes a SEPARATE doc with `key: 'bootstrap'` (note: singular vs. plural — `bootstrap` vs. `bootstrapped`). This way the v1 doc's semantics are unchanged. **Plan 15-04 must clarify the key naming.**

---

### Pattern 11 — Cutover Runbook Extension

**Closest analog:** Phase 13's `infra/RUNBOOK.md` (Plan 13-05) — the operator-facing manual-deploy runbook with section-per-task structure.

**Why Phase 15 extends rather than creates:** D-16 explicitly states "Cutover runbook = extension to Phase 13's `infra/RUNBOOK.md`" to avoid parallel-runbook drift.

**Phase 15 appends two new sections:**
- `## Cutover from local Docker to App Runner (HOST-05)` — pre-cutover, go/no-go criteria, execution, post-cutover (per CONTEXT.md D-16 step-by-step)
- `## Rollback procedure` (per CONTEXT.md D-17)

No code in this plan — pure markdown content. The plan task verifies file content via `grep` checks on header markers + specific runbook step language.

---

### Pattern 12 — useRepoRefresh + BroadcastChannel (Phase 11/12) — Irrelevant Here

**Note for plan-checker:** Phase 11's `useRepoRefresh` hook and Phase 12's `BroadcastChannel('project_repo:owner/name')` pattern are NOT applicable to Phase 15's admin Cron Status panel. CronStatusPanel reads from `/api/admin/cron-status` on mount + manual refresh; no cross-tab live-update needed (admin operations are infrequent + single-operator-at-a-time in practice). Explicitly NOT subscribing to a BroadcastChannel keeps the panel simple.

---

## Code Excerpts (Quick Reference)

### Excerpt A — `scheduler.ts` current state (Phase 15 will wrap)

```typescript
// File: code/src/jobs/scheduler.ts (current v1)
cron.schedule(autoDetectCron, () => {
  console.log('[scheduler] Firing auto-detect');
  import('./auto-detect')
    .then(({ runAutoDetect }) => runAutoDetect().catch((err) => console.error('[scheduler] auto-detect error:', err)))
    .catch((err) => console.error('[scheduler] auto-detect import error:', err));
});
```

**Phase 15 wraps each cron tick with:**
```typescript
cron.schedule(autoDetectCron, async () => {
  if (!(await isLeaseHolder(INSTANCE_ID))) {
    console.log('[scheduler] Skipped auto-detect — not lease holder');
    return;
  }
  console.log('[scheduler] Firing auto-detect');
  try {
    const { runAutoDetect } = await import('./auto-detect');
    await runAutoDetect();
    await recordAudit({ action: 'cron_fired_auto_detect', dry_run: false, success: true, account_id: SYSTEM_ACTOR_ID });
  } catch (err) {
    console.error('[scheduler] auto-detect error:', err);
    await recordAudit({ action: 'cron_fired_auto_detect', dry_run: false, success: false, error_message: String(err), account_id: SYSTEM_ACTOR_ID });
  }
});
```

### Excerpt B — `bootstrap.ts` current state (Phase 15 wraps caller, not this file)

`code/src/lib/bootstrap.ts` already wraps its own try/catch and re-throws. Phase 15 modifies `server.ts` (the caller) to catch the re-thrown error and persist the failure flag.

### Excerpt C — v1 `system_config` collection write site

```typescript
// File: code/src/lib/bootstrap.ts line 91 (current)
await systemConfig.insertOne({ key: 'bootstrapped', value: true, createdAt: new Date() });
```

Phase 15's SystemConfig model wraps this collection without changing the existing doc's semantics — v1's `bootstrapped` doc keeps working unchanged.

---

## Cross-Phase Pattern Compliance Checklist

For plan-checker:

- [ ] AuditLog enum extension follows Phase 11 → 12 → 14 append-only widening pattern
- [ ] Centralized lib-gate (`lease.ts`, `audit.ts`) is the SOLE writer to its corresponding model
- [ ] Host-only admin routes use `withAuth` + `user.role !== 'host'` 403 gate (matches Phase 6 / Phase 14 D-16 pattern)
- [ ] CDK extensions to TeamSync-app stack (NOT a new stack) — matches Phase 13 D-02 two-stack-only architecture decision
- [ ] SchedulerLease TTL index uses `expireAfterSeconds: 0` on `expires_at` Date field (matches RevokedToken pattern)
- [ ] Dry-run plumbing branches `if (!dryRun) { ... }` around external side effects (NOT around computation or logging)
- [ ] EditorErrorBoundary is a React class component (functional error boundaries don't exist in React 18)
- [ ] Next.js error boundaries are `'use client'`; global-error.tsx renders `<html><body>` tags
- [ ] Runbook extension appends sections to `infra/RUNBOOK.md` — NO new runbook file

---

*Pattern map: 15-PATTERNS.md*
*Phase: 15-Observability + Operational Cutover*
*Mapped: 2026-05-21*
