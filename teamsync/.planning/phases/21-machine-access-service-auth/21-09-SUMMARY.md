---
phase: 21-machine-access-service-auth
plan: 09
subsystem: auth

tags: [auth, governance, adversarial-testing, audit, ciso, vitest]

# Dependency graph
requires:
  - phase: 21-machine-access-service-auth (plans 21-01..21-08)
    provides: "The complete opaque-credential machine-access read path — MachineCredential model + resolveMachineCaller (21-01), deny-by-default allowlist (21-02), positive-projection + opt-in gate (21-03), audit fidelity + rate limiting (21-04), opt-in settings UI (21-05), the 7 /api/machine/** routes (21-06), the withAuth machine branch (21-07), and the device-flow enrollment CLI + refresh-exchange endpoint (21-08)."
provides:
  - "service-account-inventory.md — checked-in SR-16 registry (owner, scope, consuming service, approval reference, issue date per credential) + per-service registration section"
  - "machine-credential-revocation-runbook.md — SR-15 revocation procedure, scope-impact assessment via RequestLog, out-of-hours actor, anchored from incident_response.md Checklist A (external CISO toolkit)"
  - "verify-service-account-inventory.ts — read-only script reconciling the inventory doc 1:1 against the live MachineCredential collection + surfacing non-active-owner credentials (reassign-or-revoke)"
  - "machine-access.acceptance.test.ts — the 12-scenario §5.4 adversarial acceptance suite (13 tests), synthetic data only, driving the REAL withAuth machine branch + REAL /api/machine/** routes"
  - "uat-machine-host-escalation.ts + uat-machine-cookie-replay.ts — live HTTP probes against a running dev server using synthetic machine credentials"
  - "machine_rate_anomaly_detected AuditLog action — durable leg of the confirmed anomaly channel (AuditLog + CloudWatch), wired into machine-rate-limit.ts's existing anomaly-flip point"
affects: []

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Markdown-table-as-reconciliation-input — the SR-16 inventory doc's per-credential table is both the human-readable governance record AND the machine-parseable input to the reconciliation script (regex-extracted 24-hex-ObjectId cells), so one artifact serves both audiences without a second source of truth."
    - "Consolidated adversarial acceptance suite — one test file re-asserting every §5.4 scenario end-to-end against the REAL security seam (withAuth + real routes), rather than trusting the sum of per-plan unit tests to imply the whole; the file that should never regress silently."
    - "Optional-second-parameter backward-compatible signature widening — overRateLimit(credentialId, ownerAccountId?) keeps every pre-existing 1-arg call site (plan 21-04's own tests) compiling and behaving identically while adding the attribution the AuditLog write needs."

key-files:
  created:
    - service-account-inventory.md
    - machine-credential-revocation-runbook.md
    - code/scripts/verify-service-account-inventory.ts
    - code/src/lib/machine-access.acceptance.test.ts
    - code/scripts/uat-machine-host-escalation.ts
    - code/scripts/uat-machine-cookie-replay.ts
  modified:
    - code/src/models/AuditLog.ts
    - code/src/lib/machine-rate-limit.ts
    - code/src/lib/machine-rate-limit.test.ts
    - code/src/lib/auth.ts

key-decisions:
  - "The inventory doc's §1 table is parsed by regex (24-hex ObjectId in the first cell) rather than a structured format (YAML/JSON) — keeps the artifact a normal, human-editable markdown table (the operator hand-adds a row after every real `mint`) while still being machine-reconcilable; any non-ObjectId placeholder row (the '(none minted yet)' state) is silently skipped rather than special-cased."
  - "The live UAT host-escalation probe maps each HOST_ADMIN_ROUTES pattern to the HTTP method its own route file actually implements (several are POST/PATCH/DELETE-only, no GET) rather than blanket-GET — a GET probe against a POST-only route would 405 at Next's own routing layer before ever reaching withAuth's machine branch, proving nothing. For GET-capable routes the observed 403 comes from the deny-by-default + host-admin-exclusion guards; for write-only routes it comes from the write-denial guard (GATE-4) — both are a correct, live proof the credential can never reach that capability."
  - "The acceptance suite's blob-exfiltration (§5.4 #4) and prompt-injection (§5.4 #5) scenarios drive the 3 GitHub-backed routes (inbox list/detail, cross-project search) through the SAME lib-gate mock boundary plan 21-06's route tests already established (@/lib/inbox/issues, @/lib/inbox/search, @/lib/github-app, @/lib/github/access-cache) — but via a REAL Bearer machine credential through the now-wired withAuth machine branch, rather than the cookie-auth stand-in those earlier tests used before 21-07 existed."
  - "Directed addition (anomaly→AuditLog channel): implemented via the codebase's existing centralized `recordAudit()` (lib/audit.ts), never a bare `AuditLog.create()` — that module's own header comment states it is the SOLE sanctioned writer, and violating that for a new emitter would be inconsistent with every other audit emission in the codebase. No new AuditLog schema fields were added; the new action reuses the existing account_id/success/error_message shape, with the anomaly detail (credential id, count, threshold, window) encoded as a descriptive error_message string rather than new structured fields."
  - "overRateLimit's new ownerAccountId parameter is optional (not required) specifically so plan 21-04's own existing test suite and any other 1-arg caller keep compiling/behaving unchanged — the fallback to SYSTEM_ACTOR_ID when omitted mirrors the exact existing repo convention for 'no specific human account to attribute to' AuditLog rows."

requirements-completed: [SR-15, SR-16]

duration: ~8min (task-commit span; longer including the full plan/8-prior-summary/spec/model context review this capstone plan required)
completed: 2026-07-25
---

# Phase 21 Plan 09: Governance Closeout + §5.4 Adversarial Acceptance Suite Summary

**SR-15/SR-16 service-account inventory + revocation runbook + a read-only reconciliation script; the 12-scenario §5.4 adversarial acceptance suite (13 tests, synthetic data, driving the real withAuth machine branch end-to-end); two live UAT probes; and the directed wiring of the confirmed anomaly→AuditLog channel that plan 21-04 had deliberately deferred — phase capstone, full 1275-test suite green.**

## Performance

- **Duration:** ~8 min (task-commit span: 2026-07-25T03:34:32 → 03:42:41 -04:00)
- **Started:** 2026-07-25T03:34:32-04:00 (Task 1 commit)
- **Completed:** 2026-07-25T03:42:41-04:00 (directed-addition commit)
- **Tasks:** 3/3 plan tasks completed + 1 directed addition
- **Files modified:** 10 (6 created, 4 modified)

## Accomplishments

- **SR-16 service-account inventory** (`service-account-inventory.md`): a checked-in per-credential registry (owner, token type, scope, consuming service, approval reference, issue date) plus a per-service registration section for the `m365-mcp` MCP. Correctly documents zero minted rows as of this writing (the real device-flow enrollment remains deferred to the operator's own batched sweep, per plan 21-08's SUMMARY) — the table's format is ready to receive the first real row.
- **SR-15 revocation runbook** (`machine-credential-revocation-runbook.md`): explains the revoke procedure (CLI `revoke <id>` → row delete → instant, no `jti`/`RevokedToken` involvement since credentials are opaque, not JWTs), how to reconstruct a compromised credential's activity via `RequestLog.acting_credential_id` (SR-12 fields), owner-offboarding-is-automatic (SR-04 live revalidation) as a non-manual revocation trigger, and names David as the out-of-hours actor per `03-Sign-Off-Review.md`. Explicitly anchored to "`incident_response.md` Checklist A (Credential Compromise / Account Takeover)" — the external, org-wide CISO toolkit, not an in-repo file (confirmed via `21-PATTERNS.md` "No Analog Found"); the forward-link from that external document is a follow-up action for the operator, not something this repo can create.
- **`verify-service-account-inventory.ts`**: a read-only script (dotenv → connectDB, mirroring `promote-to-host.ts`'s scaffold) that parses the inventory doc's table (regex-extracted 24-hex ObjectId cells) and reconciles it 1:1 against the live `MachineCredential` collection in both directions (live-with-no-inventory-row, inventory-row-with-no-live-credential), then separately flags any live credential whose owner Account is not `status: 'active'` for a reassign-or-revoke decision (SR-15). Verified zero mutating calls (`grep -nE "updateOne|save\(|\$set|deleteOne"` returns nothing) and `tsc --noEmit` clean.
- **The §5.4 12-scenario acceptance suite** (`machine-access.acceptance.test.ts`, 13 tests — scenario #8 splits into two `it` blocks for the audit-fidelity + induced-failure-surfacing halves): drives the REAL `withAuth` machine branch and REAL `/api/machine/**` route handlers against a `MongoMemoryServer`, using only `mintSyntheticCredential` (never a real mint path — confirmed by grep, no HTTP mint call anywhere in the file). All 12 scenarios present as named `describe` blocks matching the spec's own numbering: cookie replay (API route + SSR page via a mocked `next/headers`), deactivated caller (pending→suspended→denied, same credential), host escalation (every `HOST_ADMIN_ROUTES` pattern, a host-owned credential), blob exfiltration (walks all 7 allowlisted routes — including the 3 GitHub-backed ones via the plan-21-06 mock boundary — and asserts the combined JSON never contains the OAuth blobs or `password_hash`), prompt injection (a seeded issue body with an embedded instruction returned inside the `fenceUntrusted` envelope, never a bare string), consent gate (opted-in vs. opted-out roster PII), deny-by-default (fabricated route), audit fidelity (machine-vs-cookie distinguishability + credential id/on-behalf-of/source-IP + an induced `RequestLog.create` failure proven to surface via `dual_write_failed` rather than throw or silently drop), GitHub boundary (a no-repo-access caller denied before any Issue data or the installation token is reached), revocation (delete the refresh row, reissue blocked, prior access token provably untouched), no-persistence (asserts a machine read causes no new Mongo collection beyond the audit/rate-limit substrate — MCP-side filesystem inspection is explicitly out of TeamSync's scope), and write denial (every `MACHINE_ALLOWLIST` pattern plus a fabricated route, all 4 write methods, all 403).
- **Live UAT probes**: `uat-machine-host-escalation.ts` mints a synthetic `role: 'host'`-owned credential and probes every `HOST_ADMIN_ROUTES` pattern against a running server (via `Authorization: Bearer`), using each route's own implemented HTTP method (several host-admin routes are POST/PATCH/DELETE-only — a blanket GET probe would 405 at Next's routing layer before ever reaching `withAuth`, proving nothing). `uat-machine-cookie-replay.ts` mints a synthetic credential, confirms it authenticates via Bearer (sanity check against a false-negative "PASS"), then replays it as a `token` cookie against both an API route (expects 401) and the `/projects` SSR page (expects a redirect to `/login`). Both scripts mint only via `mintSecret`/`hashVerifier` directly (the same primitives the real operator CLI uses — never the CLI itself) and clean up their synthetic Account/credential rows on exit. `tsc --noEmit` and `eslint` both clean; live execution against a fresh dev server is documented as the phase gate, deferred to the operator's batched manual sweep per established project convention ("batch manual verifies global sweep").
- **Directed addition — wired the deferred anomaly→AuditLog channel** (confirmed v1 requirement, `03-Sign-Off-Review.md` Appendix: "AuditLog + CloudWatch for v1... The AuditLog write lands with the 21-07 integration" — which plan 21-07 did not actually do; `machine-rate-limit.ts`'s own header comment confirmed this was still an open gap as of this plan). Added one append-only `AuditLog` action (`machine_rate_anomaly_detected`, no new schema fields — the anomaly detail rides the existing `error_message` string field). `overRateLimit()` gained an optional `ownerAccountId` parameter and now calls the codebase's existing centralized `recordAudit()` (never a bare `AuditLog.create()` — `lib/audit.ts`'s header comment names it the sole sanctioned writer) at the same atomic anomaly-flip point, alongside the pre-existing, unchanged `console.log`. `withAuth`'s one call site now passes the already-resolved live owner Account id. Extended `machine-rate-limit.test.ts` with two new tests proving the `AuditLog` row is written exactly once per window on a synthetic 8-call spike — once attributed to an explicit owner, once via the `SYSTEM_ACTOR_ID` fallback for the pre-existing 1-arg call shape.
- **Full-suite phase gate**: `pnpm exec tsc --noEmit` clean; `pnpm lint` 0 errors (same 11 pre-existing, out-of-scope warnings noted by every prior plan in this phase); full repo suite **147 test files / 1275 tests pass, 0 failed** (up from 146/1260 at the start of this plan — 13 new acceptance-suite tests + 2 new rate-limit tests).

## Task Commits

Each task was committed atomically:

1. **Task 1: Service-account inventory + revocation runbook + reconciliation/owner-lifecycle script (SR-15, SR-16)** - `76cce68` (docs)
2. **Task 2: §5.4 12-scenario adversarial acceptance suite (synthetic data)** - `5ef3337` (test)
3. **Task 3: Live UAT probes (host-escalation, cookie-replay) + full-suite phase gate** - `e191e04` (feat)
4. **Directed addition: wire the deferred anomaly→AuditLog channel leg (SR-13)** - `848ddb1` (feat)

**Plan metadata:** (this commit, following SUMMARY.md write)

## Files Created/Modified

- `service-account-inventory.md` - SR-16 per-credential registry + per-service registration section
- `machine-credential-revocation-runbook.md` - SR-15 revoke procedure + scope-impact assessment + out-of-hours actor, anchored to the external `incident_response.md` Checklist A
- `code/scripts/verify-service-account-inventory.ts` - Read-only inventory↔live-collection reconciliation + owner-lifecycle surfacing
- `code/src/lib/machine-access.acceptance.test.ts` - The 12-scenario §5.4 adversarial acceptance suite (13 tests)
- `code/scripts/uat-machine-host-escalation.ts` - Live host-escalation probe against a running dev server
- `code/scripts/uat-machine-cookie-replay.ts` - Live cookie-replay probe (API route + SSR page) against a running dev server
- `code/src/models/AuditLog.ts` - Append-only `machine_rate_anomaly_detected` action (directed addition)
- `code/src/lib/machine-rate-limit.ts` - `overRateLimit()` now writes a durable `AuditLog` row via `recordAudit()` alongside the existing anomaly `console.log` (directed addition)
- `code/src/lib/machine-rate-limit.test.ts` - Extended with 2 tests proving the AuditLog row is written exactly once per window on a synthetic spike (directed addition)
- `code/src/lib/auth.ts` - The one production call site now passes the live resolved owner Account id to `overRateLimit` (directed addition)

## Decisions Made

See `key-decisions` in frontmatter for full rationale on: the markdown-table-as-reconciliation-input design, the per-route HTTP-method mapping in the live host-escalation probe, reusing the plan-21-06 GitHub lib-gate mock boundary for the acceptance suite's GitHub-backed scenarios (now via a real Bearer credential through the wired machine branch), and the directed addition's `recordAudit()`-not-`AuditLog.create()` + optional-parameter-widening choices.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Reworded a doc-comment false-positive in `verify-service-account-inventory.ts`**
- **Found during:** Task 1, running the acceptance-criteria grep before committing
- **Issue:** The script's own header comment quoted the literal acceptance-criteria grep command (`grep -nE "updateOne|save\(|\$set|deleteOne" ...`) as documentation of what the script must NOT contain — which made the grep match its own doc-comment text, the same doc-comment-vs-grep gotcha every prior plan in this phase (21-01, 21-03, 21-06, 21-08) documented and fixed.
- **Fix:** Reworded the comment to describe the same "no mutating call" property without spelling the literal grep target substrings. No functional code change.
- **Files modified:** `code/scripts/verify-service-account-inventory.ts`
- **Verification:** `grep -nE "updateOne|save\(|\$set|deleteOne" code/scripts/verify-service-account-inventory.ts` — 0 matches, confirmed before the Task 1 commit.
- **Committed in:** `76cce68` (Task 1 commit)

**2. [Directed by orchestrator prompt, Rule 2 - Missing Critical] Wired the deferred anomaly→AuditLog channel leg**
- **Directed by:** This execution's explicit `<directed_addition>` instruction (a confirmed v1 requirement per `03-Sign-Off-Review.md` Appendix, not yet implemented — plan 21-04 deliberately deferred it, and plan 21-07 did not actually wire it despite its own SUMMARY listing "rate limit (SR-13)" as wired).
- **Not part of the plan's own 3-task file list** — tracked here as a distinct, fully-documented addition rather than silently folded into Task 3.
- **Files modified:** `code/src/models/AuditLog.ts`, `code/src/lib/machine-rate-limit.ts`, `code/src/lib/machine-rate-limit.test.ts`, `code/src/lib/auth.ts`
- **Verification:** `tsc --noEmit` clean; 2 new tests pass proving exactly-once-per-window AuditLog writes; full 147-file/1275-test suite green after the change.
- **Committed in:** `848ddb1` (separate commit, not folded into any plan task's commit)

---

**Total deviations:** 1 auto-fixed (Rule 1, cosmetic doc-comment fix) + 1 directed addition (explicitly instructed by the orchestrator, not a self-initiated scope expansion).
**Impact on plan:** Neither touches any file outside this plan's governance/testing scope or the one small, explicitly-directed cross-cutting fix. No scope creep beyond what was asked.

## Issues Encountered

None beyond the doc-comment grep false-positive above (caught and fixed before its own commit, no separate fix-up commit needed).

## User Setup Required

**Deferred, per this plan's own `<verify>` block and established project convention — not a build blocker:**

1. **Live execution of the two UAT probes against a fresh dev server** (`pnpm --dir code dev:fresh`, then `pnpm tsx scripts/uat-machine-host-escalation.ts` and `pnpm tsx scripts/uat-machine-cookie-replay.ts` from `code/`) is this plan's own documented phase gate before `/gsd:verify-work`, alongside `pnpm --dir code test:run` (already confirmed green in this execution). This execution ran the full automated suite (tsc + lint + `test:run`) but could not itself start and probe a live dev server within this harness — deferred to the operator's batched manual sweep ("batch manual verifies global sweep" convention), consistent with how plans 21-05/21-07/21-08 handled their own live/manual steps.
2. **The first real device-flow enrollment** (plan 21-08's own deferred item) remains open — `service-account-inventory.md` §1 correctly has zero rows until that happens; the operator should add a row immediately after the first real `mint` run, per the doc's own instructions.
3. **`incident_response.md`'s own Checklist A** (the external, org-wide CISO toolkit) should be updated to forward-link to `machine-credential-revocation-runbook.md` — this repo cannot create that link itself since the target file lives outside this repository.

No environment variables were added by this plan.

## Next Phase Readiness

- Phase 21 (machine-access-service-auth) is now feature-complete on the TeamSync side: the full opaque-credential machine-access read path (21-01…21-08), governance artifacts (21-09 Task 1), the phase's standing adversarial gate (21-09 Task 2), live UAT probes (21-09 Task 3), and the confirmed anomaly→AuditLog channel (directed addition) all exist, are tested, and are green.
- The `m365-mcp` MCP-side effort (device-flow client, DPAPI store, in-memory handling, untrusted-content fencing enforcement) remains a separate effort in that repo, per `21-CONTEXT.md`'s phase boundary — nothing in this plan changes that scope line.
- Three deferred operational items carry forward (see "User Setup Required" above): the live dev-server UAT run, the first real device-flow enrollment + inventory row, and the external `incident_response.md` forward-link. None are code blockers.
- No blockers identified for phase closeout. This plan mints no real credential — every credential used anywhere in this plan's tests/scripts is synthetic (`mintSyntheticCredential` in tests; `mintSecret`/`hashVerifier` directly in the two live-probe scripts, never the operator CLI).

## Self-Check: PASSED

All 6 created files exist on disk; all 4 modified files carry the expected changes; all 4 commit hashes found in `git log --oneline --all`.

- `[ -f service-account-inventory.md ]` → FOUND
- `[ -f machine-credential-revocation-runbook.md ]` → FOUND
- `[ -f code/scripts/verify-service-account-inventory.ts ]` → FOUND
- `[ -f code/src/lib/machine-access.acceptance.test.ts ]` → FOUND
- `[ -f code/scripts/uat-machine-host-escalation.ts ]` → FOUND
- `[ -f code/scripts/uat-machine-cookie-replay.ts ]` → FOUND
- `git log --oneline --all | grep 76cce68` → FOUND
- `git log --oneline --all | grep 5ef3337` → FOUND
- `git log --oneline --all | grep e191e04` → FOUND
- `git log --oneline --all | grep 848ddb1` → FOUND

---
*Phase: 21-machine-access-service-auth*
*Completed: 2026-07-25*
