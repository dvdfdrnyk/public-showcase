---
phase: 21-machine-access-service-auth
plan: 04
subsystem: auth

tags: [auth, audit, rate-limit, mongoose, observability, vitest]

# Dependency graph
requires:
  - phase: 21-machine-access-service-auth (plan 21-01)
    provides: "MachineCredential model + resolveMachineCaller() (this plan's helpers are consumed by, but do not import, that resolver — they take plain { _id } shapes so they stay decoupled pure helper modules)"
provides:
  - "RequestLog additive fields — auth_method/acting_credential_id/on_behalf_of/source_ip/outcome (all optional), account_id widened to optional, auth_method indexed for machine-vs-cookie queries"
  - "machine-audit.ts — logMachineCall() (awaited, never-swallow: surfaces a structured dual_write_failed record on write failure instead of a bare .catch) + clientIpFromRequest() (first x-forwarded-for hop)"
  - "machine-rate-limit.ts — overRateLimit() (atomic Mongo fixed-window $inc counter, TTL-indexed, env-with-default thresholds read at call time) + bumpLastUsed() + a once-per-window structured anomaly signal"
  - "machine-audit.test.ts + machine-rate-limit.test.ts — audit fidelity (fields + distinguishability + surfaced failure) and rate-limit (window behavior + last_used_at + anomaly) proven by integration tests"
affects: [21-07 (withAuth machine branch — the sanctioned caller of logMachineCall/overRateLimit/bumpLastUsed), 21-09 (adversarial §5.4 suite reuses the audit-fidelity assertions)]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Never-swallow audit write — mirrors lib/audit.ts's recordAudit dual_write_failed escape hatch instead of auth.ts's fire-and-forget silent .catch, for the one code path (machine calls) where a dropped log row is unacceptable."
    - "Mongo fixed-window rate counter — atomic $inc keyed {credential_id, window_start}, TTL-indexed for self-cleanup, with an atomic conditional flip (anomaly_signalled: false -> true) so a volume spike raises its signal exactly once per window even under concurrent requests."

key-files:
  created:
    - code/src/lib/machine-audit.ts
    - code/src/lib/machine-rate-limit.ts
    - code/src/lib/machine-audit.test.ts
    - code/src/lib/machine-rate-limit.test.ts
  modified:
    - code/src/models/RequestLog.ts

key-decisions:
  - "RequestLog.account_id widened from required to optional (not explicitly stated in the plan's schema-field list) — because logMachineCall's create() call (per the plan's own <action> text) never sets account_id, only on_behalf_of; leaving account_id required would make every single successful machine call fail Mongoose validation and spuriously emit a dual_write_failed record for what is actually a schema mismatch, not a real write failure. Documented as a deviation below."
  - "outcome is populated as 'success' | 'error' (response.status < 400 check) rather than the raw numeric status, since no separate status-code field exists on RequestLog and a binary classification is the more directly queryable signal."
  - "machine-audit.ts and machine-rate-limit.ts accept minimal structural shapes ({ _id }) for credential/caller rather than importing MachineCredentialDocument/AccountDocument, keeping both modules decoupled pure helpers per the plan's framing (\"pure helper modules the withAuth machine branch will call\")."
  - "Rate-limit TTL index uses a fixed 1-day constant (independent of the configurable window/limit/anomaly thresholds, which are read from env at call time per the plan's explicit instruction) — a TTL index value is baked into the schema at module load by Mongoose/MongoDB and cannot itself be re-read per call."
  - "Anomaly-signal exactly-once-per-window is enforced via an atomic conditional update (updateOne with anomaly_signalled: false in the filter) rather than a read-then-write check, so the guarantee holds even under concurrent requests within the same window."
  - "machine-rate-limit.test.ts uses real short sleeps (300ms window) rather than vi.useFakeTimers(), since faking Date/timers while awaiting real MongoMemoryServer I/O risks stalling the MongoDB driver's own internal timer usage."

requirements-completed: [SR-12, SR-13]

duration: ~3min (task-commit span; ~20min including research context already loaded)
completed: 2026-07-24
---

# Phase 21 Plan 04: Machine Audit Fidelity + Rate Limiting Summary

**Never-swallow machine-call audit logger (`machine-audit.ts`) plus a Mongo fixed-window per-credential rate limiter with once-per-window anomaly signalling and `last_used_at` maintenance (`machine-rate-limit.ts`) — the sole human-independent oversight/abuse-limiting substrate for a non-human identity, zero new dependencies.**

## Performance

- **Duration:** ~3 min (task-commit span: 19:39:54 -> 19:42:18)
- **Started:** 2026-07-24T19:39:54-04:00 (first task commit)
- **Completed:** 2026-07-24T19:42:18-04:00 (last task commit)
- **Tasks:** 3/3 completed
- **Files modified:** 5 (4 created, 1 modified)

## Accomplishments

- `RequestLog` gained additive, optional machine-fidelity fields (`auth_method`, `acting_credential_id`, `on_behalf_of`, `source_ip`, `outcome`) plus an `auth_method` index, so machine and cookie calls are distinguishable by query; `account_id` was widened to optional so a machine row (attributed via `on_behalf_of` instead) never fails schema validation.
- `machine-audit.ts` exports `logMachineCall()`, which awaits the `RequestLog` write and — on failure — emits a structured `dual_write_failed` console-log record (mirroring `lib/audit.ts`'s `recordAudit` escape hatch) instead of `auth.ts`'s bare fire-and-forget silent discard; proven never to throw even when the underlying write is induced to reject. `clientIpFromRequest()` reads the first hop of `x-forwarded-for` (App Runner sits behind an ALB, so a socket address would record the load balancer, not the caller).
- `machine-rate-limit.ts` exports `overRateLimit()` — an atomic `$inc` Mongo fixed-window counter keyed `{credential_id, window_start}`, TTL-indexed for self-cleanup, HMR-safe-registered — returning `true` once a window's count exceeds a configurable (env-with-default, read-at-call-time) max, plus `bumpLastUsed()` for `MachineCredential.last_used_at`. A volume spike past a configurable anomaly threshold raises a structured signal exactly once per window via an atomic conditional flag flip.
- An 8-test integration suite (`MongoMemoryServer`) proves: a machine `RequestLog` row carries all four machine-fidelity fields and is distinguishable from a human row by query; an induced write failure surfaces via a spied structured `dual_write_failed` log without throwing; `clientIpFromRequest` extracts the correct hop; `overRateLimit` transitions false→false→false→true across a window then resets to false after the window advances; `bumpLastUsed` advances `last_used_at`; a spike of 8 calls against an anomaly threshold of 5 emits exactly one anomaly signal.
- No new dependency — the rate limiter uses only the resident `mongoose` package; full existing test suite (140 files / 1214 tests) re-run clean after the `RequestLog.ts` schema change, confirming no regression to the human request-logging path.

## Task Commits

Each task was committed atomically:

1. **Task 1: RequestLog additive fields + never-swallow machine logger (SR-12)** - `243607a` (feat)
2. **Task 2: Per-credential Mongo fixed-window rate limiter + anomaly + last_used_at (SR-13)** - `7467087` (feat)
3. **Task 3: Audit-fidelity + rate-limit tests (§5.4 #8, SR-13)** - `bdd039c` (test)

**Plan metadata:** (this commit, following SUMMARY.md write)

## Files Created/Modified

- `code/src/models/RequestLog.ts` - Additive optional `auth_method`/`acting_credential_id`/`on_behalf_of`/`source_ip`/`outcome` fields; `account_id` widened to optional; `auth_method` index added (SR-12)
- `code/src/lib/machine-audit.ts` - `logMachineCall()` (awaited, never-swallow `dual_write_failed` surfacing) + `clientIpFromRequest()` (`x-forwarded-for` first hop)
- `code/src/lib/machine-rate-limit.ts` - `overRateLimit()` (atomic Mongo fixed-window counter + once-per-window anomaly signal) + `bumpLastUsed()`
- `code/src/lib/machine-audit.test.ts` - Machine-fidelity fields, machine-vs-cookie distinguishability, induced-failure surfacing, `clientIpFromRequest` tests
- `code/src/lib/machine-rate-limit.test.ts` - Window under/over/reset behavior, `last_used_at` advancement, once-per-window anomaly signal tests

## Decisions Made

See `key-decisions` in frontmatter for full rationale on: `account_id` optionality, `outcome` value semantics, decoupled `{ _id }` input shapes, the fixed TTL constant vs. call-time-read thresholds, the atomic-flip anomaly-once-per-window guarantee, and the real-sleep (vs. fake-timer) test strategy.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Widened `RequestLog.account_id` from required to optional**
- **Found during:** Task 1 (RequestLog additive fields)
- **Issue:** The plan's `<action>` text for `logMachineCall`'s `RequestLog.create()` call does not pass `account_id` (only `auth_method`, `acting_credential_id`, `on_behalf_of`, `source_ip`, `route`, `method`, `timestamp`, `duration_ms`, `outcome`). With `account_id` still `required: true` on the schema, every single machine-call log write would fail Mongoose validation and fall into the `dual_write_failed` catch branch — meaning the "never silently discard" logger would report a failure on every successful machine call, which is itself a correctness bug (a permanently-red oversight signal is as bad as a silent one).
- **Fix:** Changed `account_id: { type: Schema.Types.ObjectId, ref: 'Account', required: true }` to `required: false`. The human/cookie path (`auth.ts`'s existing fire-and-forget write) is completely unaffected — it continues to set `account_id` on every row exactly as before.
- **Files modified:** `code/src/models/RequestLog.ts`
- **Verification:** `machine-audit.test.ts`'s first test creates a real machine row via `logMachineCall` (no induced failure) and asserts it persists with the expected fields — this would fail with a validation error under the un-fixed schema.
- **Committed in:** `243607a` (Task 1 commit)

**2. [Rule 1 - Bug] Replaced deprecated Mongoose `findOneAndUpdate` `new: true` option**
- **Found during:** Task 3 (running the new tests surfaced a Mongoose deprecation warning from Task 2's own new code)
- **Issue:** `overRateLimit`'s `findOneAndUpdate({...}, {...}, { upsert: true, new: true })` triggered a Mongoose 9 deprecation warning (`new` option deprecated in favor of `returnDocument`).
- **Fix:** Changed to `{ upsert: true, returnDocument: 'after' }` (identical runtime behavior, no deprecation warning).
- **Files modified:** `code/src/lib/machine-rate-limit.ts`
- **Verification:** Re-ran `tsc --noEmit` (clean) and both test files (8/8 pass, no warnings in output).
- **Committed in:** `bdd039c` (Task 3 commit, since it was discovered while verifying Task 3's tests)

---

**Total deviations:** 2 auto-fixed (2 Rule 1 bug fixes)
**Impact on plan:** Both fixes are corrections to this plan's own new code (schema requiredness mismatch with the plan's own documented `create()` call shape; a deprecated-but-functional Mongoose option). No scope creep — neither touches any file outside this plan's `<files_modified>` list, and no other consumer of `RequestLog.account_id` assumes it is required (verified by grep — only comment references elsewhere).

## Issues Encountered

None beyond the two auto-fixed deviations above.

## User Setup Required

None - no external service configuration required. This plan adds pure helper modules (`machine-audit.ts`, `machine-rate-limit.ts`) and an additive schema widening; it does not touch `withAuth`'s dispatch or any route, and mints/issues no credential. The phase-level EXECUTION GATE (owner/delegate sign-off) remains unconsumed and still applies to any plan that does.

## Next Phase Readiness

- `logMachineCall`, `clientIpFromRequest`, `overRateLimit`, and `bumpLastUsed` are ready for plan 21-07 to wire into `withAuth`'s machine branch as the audit + rate-limit steps of the request lifecycle (per RESEARCH.md's `withAuth` machine-branch shape: resolve → write-method/allowlist/host-admin checks → `overRateLimit` → handler → `logMachineCall`).
- **`[CONFIRM-BEFORE-EXECUTION]` still open (recorded in `machine-rate-limit.ts`'s module header and required by the plan's own `<verification>` block):** the Mongo fixed-window rate-limit substrate (RESEARCH.md recommendation A3) and this plan's placeholder defaults (`MACHINE_RATE_LIMIT_WINDOW_MS=60000`, `MACHINE_RATE_LIMIT_MAX=60`, `MACHINE_RATE_LIMIT_ANOMALY_THRESHOLD=500`) plus the anomaly-alert channel (currently a structured `console.log`; wiring to the existing SES/AuditLog channel is a documented RESEARCH Open Q2 follow-up) must be confirmed with the operator before plan 21-07 ships live traffic through the branch.
- No credential has been minted against a real owner in this plan (test-only synthetic `MachineCredential`/`Account` docs in `MongoMemoryServer`) — the phase-level EXECUTION GATE remains unconsumed.
- No blockers identified for downstream plans in this phase.

## Self-Check: PASSED

All 5 claimed files exist on disk (`code/src/models/RequestLog.ts`, `code/src/lib/machine-audit.ts`, `code/src/lib/machine-rate-limit.ts`, `code/src/lib/machine-audit.test.ts`, `code/src/lib/machine-rate-limit.test.ts`); all 3 task commit hashes (`243607a`, `7467087`, `bdd039c`) found in `git log --oneline --all`.

---
*Phase: 21-machine-access-service-auth*
*Completed: 2026-07-24*
