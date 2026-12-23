---
phase: 21-machine-access-service-auth
plan: 03
subsystem: auth

tags: [auth, privacy, mongoose, positive-projection, vitest]

# Dependency graph
requires:
  - phase: 21-machine-access-service-auth (plan 21-01)
    provides: "MachineCredential model + resolveMachineCaller() partitioned resolver (this plan does not import them — pure data-lib + schema field, wired into a route by a later plan)"
  - phase: 21-machine-access-service-auth (plan 21-02)
    provides: "MACHINE_ALLOWLIST endpoint policy (this plan's field lists correspond 1:1 with that allowlist's route set, wired in by plan 21-06)"
provides:
  - "Account.machine_access_opt_in — additive boolean (default false), never backfilled, on both the AccountDocument interface and schema"
  - "machine-projection.ts — MACHINE_ACCOUNT_FIELDS (documented minimum positive field list for the machine roster), getMachineRoster() (positive-projection Account read + per-account SR-10 gate), projectMachineAccount() (reusable single-account gate for future project/inbox member maps)"
  - "scripts/verify-machine-opt-in.ts — read-only dry-run review confirming zero existing accounts are opted in"
  - "machine-projection.test.ts — blob-exclusion, consent-gate (incl. absent-field default-off), and field-list proof (§5.4 #4, #6)"
affects: [21-06 (implements the /api/machine/** routes that consume getMachineRoster/projectMachineAccount and extend the documented per-surface field lists for projects/tags/inbox), 21-07 (withAuth machine branch — the eventual caller of this data lib)]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Opt-in-gated positive projection — a second authorization axis layered on top of field-list minimization: the DB-level projection includes email/github_login for the consent gate to READ, but the object actually returned strips both unless the individual subject account has opted in; absent-field reads (pre-existing documents) are treated identically to explicit false, so 'not backfilled' holds without a migration."

key-files:
  created:
    - code/src/lib/machine-projection.ts
    - code/scripts/verify-machine-opt-in.ts
    - code/src/lib/machine-projection.test.ts
  modified:
    - code/src/models/Account.ts

key-decisions:
  - "Positive-projection module never literally contains 'password_hash', 'github_oauth_token_enc', 'github_oauth_refresh_token_enc', 'encryption' (substring), 'decryptToken', or 'GITHUB_OAUTH_ENC_KEY' anywhere — including doc-comment prose — so the plan's own acceptance-criteria greps for the ABSENCE of these tokens return clean rather than false-positive-matching on documentation describing what the module deliberately does not do (same convention established in plan 21-01's SUMMARY)."
  - "projectMachineAccount() is a generic function over any object shaped like { email?, github_login?, machine_access_opt_in? } rather than a function tied to the full AccountDocument type — this lets it apply the SR-10 consent gate to whatever already-minimized shape a future project/inbox member map produces, without needing to know or import the full Account schema."
  - "The test suite's 'field absent' account is seeded via a raw mongoose.connection.collection('accounts').insertOne() (bypassing Mongoose's create()-time schema-default application) rather than Account.create() with the field simply omitted — Account.create() would apply the schema default (false) at save time, which would NOT reproduce the 'field is genuinely absent in the database' case the plan explicitly calls out as the existing-doc simulation."

requirements-completed: [SR-06, SR-07, SR-10, SR-11]

duration: ~7min
completed: 2026-07-24
---

# Phase 21 Plan 03: Machine Positive-Projection Data Lib + Opt-In Field Summary

**Additive `machine_access_opt_in` field (default off, no backfill) plus a positive-projection machine data lib (`machine-projection.ts`) that structurally excludes the OAuth token blobs and password hash and gates `email`/`github_login` behind per-account consent — proven by a blob-exclusion/consent-gate/field-list test suite, zero new dependencies.**

## Performance

- **Duration:** ~7 min
- **Started:** 2026-07-24T19:29:00-04:00 (approx, first file edit)
- **Completed:** 2026-07-24T19:33:04-04:00 (last task commit)
- **Tasks:** 3/3 completed
- **Files modified:** 4 (3 created, 1 modified)

## Accomplishments

- `Account.machine_access_opt_in` is additive-with-`default: false` on both the `AccountDocument` interface and the schema, mirroring the `view_preference` idiom exactly — because `.lean()` reads skip schema defaults, every pre-existing document reads back `undefined`, which every machine-projection read treats identically to `false`. SR-10/G-10's "default off, never backfilled" holds by construction, with no migration.
- `code/scripts/verify-machine-opt-in.ts` is a read-only dry-run review (dotenv → connectDB → count/report, mirroring `migrate-classification-rename.ts`'s scaffold) that counts total accounts, accounts already `true`, and accounts with the field absent, then exits non-zero only if any account is already `true`. It performs zero writes (`updateOne`/`updateMany`/`save(`/`$set` all grep-clean).
- `machine-projection.ts` provides `MACHINE_ACCOUNT_FIELDS` (documented minimum roster field list), `getMachineRoster()` (a positive-projection `Account.find(...).lean()` read that never selects the OAuth token blobs or password hash — excluded by absence, not a denylist), and `projectMachineAccount()` (a generic single-account SR-10 consent gate reusable by future project/inbox member maps). The module never imports the OAuth token's secret-key module and never calls its reveal function (SR-07) — verified by grep, not just code review.
- A 4-test integration suite (`MongoMemoryServer`) seeds three consent states — opted-in, explicitly opted-out, and field-entirely-absent (via a raw driver insert bypassing Mongoose's create()-time default, genuinely simulating a pre-existing document) — and proves: every roster entry has the three secret fields `undefined` regardless of consent state (§5.4 #4/SR-06/T-04); `email`/`github_login` are present ONLY for the opted-in account, with both the explicit-false and field-absent accounts gated off identically (§5.4 #6/SR-10/T-07); and no returned key falls outside the documented `MACHINE_ACCOUNT_FIELDS` list (SR-11). A separate small suite exercises `projectMachineAccount()` directly against synthetic single-account objects.
- Full regression check: ran the complete existing test suite (1206 tests, 138 files) after the `Account.ts` schema change — all pass, including the human-roster `accounts/route.test.ts` blob-exclusion/field-projection tests, confirming the additive field did not disturb the existing human roster projection. `tsc --noEmit` and `pnpm lint` both clean across the repo.

## Task Commits

Each task was committed atomically:

1. **Task 1: Additive opt-in field + dry-run verification script (SR-10 field)** - `3652ff6` (feat)
2. **Task 2: Machine positive-projection data lib with opt-in PII gate + field lists (SR-06, SR-07, SR-10, SR-11)** - `cea3fdd` (feat)
3. **Task 3: Blob-exclusion + consent-gate + field-list tests (§5.4 #4, #6)** - `e778e60` (test)

**Plan metadata:** (this commit, following SUMMARY.md write)

## Files Created/Modified

- `code/src/models/Account.ts` - Additive `machine_access_opt_in?: boolean` on the interface + `{ type: Boolean, default: false }` on the schema (SR-10/G-10)
- `code/src/lib/machine-projection.ts` - `MACHINE_ACCOUNT_FIELDS`, `getMachineRoster()`, `projectMachineAccount()` — the machine data lib consumed by plan 21-06's routes
- `code/scripts/verify-machine-opt-in.ts` - Read-only dry-run migration-review script (no writes)
- `code/src/lib/machine-projection.test.ts` - Blob-exclusion + consent-gate (incl. absent-field) + field-list integration tests

## Decisions Made

- Doc-comment prose in `machine-projection.ts` deliberately avoids the literal substrings the plan's own acceptance-criteria greps search for the ABSENCE of (`password_hash`, `github_oauth_token_enc`, `github_oauth_refresh_token_enc`, `encryption`, `decryptToken`, `GITHUB_OAUTH_ENC_KEY`) — same convention plan 21-01 established, so the grep commands return clean on the finished module rather than false-positive-matching on descriptive text.
- `projectMachineAccount()` is generic over a minimal shape (`{ email?, github_login?, machine_access_opt_in? }`) rather than tied to `AccountDocument`, so it composes with whatever already-minimized object a future project/inbox member map produces.
- The test suite's "field absent" account is seeded via a raw `mongoose.connection.collection('accounts').insertOne()` rather than `Account.create()` with the field omitted, because `Account.create()` applies the schema default at save time — only a raw driver insert reproduces a genuinely absent field, which is the exact pre-existing-document case SR-10's "not backfilled" guarantee depends on.

## Deviations from Plan

None - plan executed exactly as written. All file paths, exported function/constant names, field names, and acceptance criteria match the plan's `<action>`/`<behavior>`/`<acceptance_criteria>` blocks verbatim.

## Issues Encountered

None.

## User Setup Required

None - no external service configuration required. This plan touches neither `withAuth`'s dispatch nor any route; it is a schema field + a pure data lib + a read-only script + tests, safe to execute before the owner's sign-off (mints/issues nothing).

## Next Phase Readiness

- `getMachineRoster()` and `projectMachineAccount()` are ready for plan 21-06 to consume when implementing the `/api/machine/**` routes (roster route calls `getMachineRoster()` directly; project/inbox routes apply their own positive projection then run embedded account/member data through `projectMachineAccount()`).
- `Account.machine_access_opt_in` is ready for a later plan's self-only settings-surface toggle (mirroring `view_preference`'s `'use server'` action pattern) — this plan only adds the schema field and the read-side gate, not the write-side toggle.
- `scripts/verify-machine-opt-in.ts` is ready for the operator to run against prod Atlas AFTER the reading code (this plan's gate) ships — the deploy-ordering hazard is documented in the script's own header comment.
- The SR-11 per-surface field lists for projects/project-detail/tags/inbox are documented as prose in `machine-projection.ts`'s header comment (not yet implemented as code, since those models/routes don't exist until plan 21-06) — plan 21-06 must implement each as its own positive projection at the read site.
- No blockers identified for downstream plans in this phase. This plan mints/issues no credential — the phase-level EXECUTION GATE (owner/delegate sign-off) remains unconsumed and still applies to any plan that does.

## Self-Check: PASSED

All 4 claimed files exist on disk (`code/src/models/Account.ts`, `code/src/lib/machine-projection.ts`, `code/scripts/verify-machine-opt-in.ts`, `code/src/lib/machine-projection.test.ts`); all 3 task commit hashes (`3652ff6`, `cea3fdd`, `e778e60`) found in `git log --oneline --all`.

---
*Phase: 21-machine-access-service-auth*
*Completed: 2026-07-24*
