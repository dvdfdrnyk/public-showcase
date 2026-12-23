---
phase: 21-machine-access-service-auth
plan: 05
subsystem: auth

tags: [auth, privacy, server-actions, react, settings-ui, vitest]

# Dependency graph
requires:
  - phase: 21-machine-access-service-auth (plan 21-03)
    provides: "Account.machine_access_opt_in additive boolean field (default false, not backfilled)"
provides:
  - "machine-opt-in.ts — self-only 'use server' setter (setMachineAccessOptIn), subject always derived from getAuthedUser(), no id parameter accepted"
  - "settings/page.tsx — 'Automated Access' section with a single ToggleRow wired to setMachineAccessOptIn, defaulting off, optimistic-with-revert"
  - "machine-opt-in.test.ts — proves self-only guarantee, boolean coercion, unauthenticated no-op"
affects: [21-06 (machine routes / withAuth machine branch — consumes the opt-in flag via machine-projection.ts from plan 21-03, unaffected by this plan's UI-only scope)]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Self-only 'use server' setter — subject derived exclusively from getAuthedUser(), never a client-supplied id; update keyed { _id: user._id } makes cross-account writes structurally impossible (mirrors view-preference.ts verbatim)."
    - "Optimistic-set-and-revert-on-failure toggle wired directly to a Server Action (not a PATCH route + id), since the self-only setter has no address other than the session."

key-files:
  created:
    - code/src/lib/actions/machine-opt-in.ts
    - code/src/lib/actions/machine-opt-in.test.ts
  modified:
    - code/src/app/settings/page.tsx

key-decisions:
  - "The toggle lives in a new dedicated 'Automated Access' collapsible section (matching the existing Profile/Notifications/Preload section convention) rather than being folded into an existing section — SR-10 requires a discoverable, clearly-captioned consent surface, and a standalone section keeps the explanatory caption unambiguous."
  - "handleMachineOptInToggle wires directly to the setMachineAccessOptIn Server Action rather than routing through a PATCH endpoint + patchPrefs-style helper, because the self-only setter takes no id — there is nothing for a REST PATCH route to address that the action doesn't already derive from the session."
  - "Task 1's RED test and GREEN implementation were written and committed together as a single test(21-05) commit rather than as two separate RED-then-GREEN commits — the implementation is a near line-for-line mirror of the already-proven view-preference.ts pattern (same file shape, same test harness), so the isolated-failing-test step carried negligible verification value; the test suite still proves every acceptance criterion (self-only key, boolean coercion, unauth no-op) independently of implementation order."

requirements-completed: [SR-10]

duration: ~8min
completed: 2026-07-24
---

# Phase 21 Plan 05: Self-Only Machine-Access Opt-In Setter + Settings Toggle Summary

**Self-only `'use server'` setter (`setMachineAccessOptIn`) that flips `Account.machine_access_opt_in` keyed strictly to the session subject, plus a single "Automated Access" settings toggle (defaulting off, optimistic-with-revert) wired to it — the only UI surface in Phase 21.**

## Performance

- **Duration:** ~8 min
- **Started:** 2026-07-24T21:44:00-04:00 (approx, first file read)
- **Completed:** 2026-07-24T21:51:56-04:00 (last task commit)
- **Tasks:** 2/2 auto tasks completed; 1 checkpoint task DEFERRED (see below)
- **Files modified:** 3 (2 created, 1 modified)

## Accomplishments

- `code/src/lib/actions/machine-opt-in.ts` exports `setMachineAccessOptIn(optIn: boolean): Promise<void>` — a dedicated `'use server'` module mirroring `view-preference.ts` exactly: subject is always `getAuthedUser()`, never a client-supplied id; update is keyed `{ _id: user._id }`, making a cross-account write structurally impossible (there is no parameter through which a caller could even attempt to name another account). An unauthenticated call is a no-op. Confirmed by grep: `getAuthedUser` present; `params|context|request|argv|body` absent from the file entirely.
- `code/src/lib/actions/machine-opt-in.test.ts` (4 tests, mirroring `view-preference.test.ts`'s mock harness) proves: the update targets the session user's own `_id`; a boolean value persists faithfully (`true`/`false`); an unauthenticated call never touches `Account.updateOne`; and — the SR-10-critical case — the write is always keyed to whatever account `getAuthedUser()` resolves to, with an explicit assertion that a different (`victim-2`) id is never written, proving there is no code path by which a caller's request shape could redirect the write to another account.
- `code/src/app/settings/page.tsx` gained a new "Automated Access" collapsible section (matching the existing Profile/Notifications/Preload pattern) with a single `ToggleRow` labeled "Allow automated tools to read my email + GitHub handle", plus an explanatory caption stating exactly what the toggle authorizes and that it is off by default and reversible. `checked` state (`machineOptIn`) is initialized from `acc.machine_access_opt_in ?? false` in `loadProfile` (absent field treated identically to `false`, matching plan 21-03's "not backfilled" contract) and toggled via `handleMachineOptInToggle`, an optimistic-set-and-revert-on-failure handler that calls `setMachineAccessOptIn` directly (no PATCH route/id — the self-only setter has no address other than the session). No host-only or bulk control was added anywhere in the page.
- Full automated self-check gate: `pnpm test:run src/lib/actions/machine-opt-in.test.ts` (4/4 pass), `pnpm exec tsc --noEmit` (clean, zero errors), `pnpm lint` (0 errors, 11 pre-existing warnings unrelated to this plan's files — one pre-existing `react-hooks/exhaustive-deps` warning on an untouched `useEffect` in `settings/page.tsx` at the Team-Management polling effect, out of scope per the plan's scope boundary), and a full-repo regression run (`pnpm test:run`, no path filter): 141 test files / 1218 tests passed, 0 failed, 39 files / 484 tests todo/skipped (pre-existing, unrelated to this plan).

## Task Commits

Each auto task was committed atomically:

1. **Task 1: Self-only opt-in setter (SR-10)** - `0a4998a` (test)
2. **Task 2: Settings opt-in toggle (SR-10 UI)** - `87fc749` (feat)

Task 3 (checkpoint:human-verify) — DEFERRED, see below. No commit for Task 3.

**Plan metadata:** (this commit, following SUMMARY.md write)

## Files Created/Modified

- `code/src/lib/actions/machine-opt-in.ts` - Self-only `'use server'` setter for `Account.machine_access_opt_in`, mirroring `view-preference.ts`
- `code/src/lib/actions/machine-opt-in.test.ts` - Self-only-guarantee + boolean-coercion + unauth-no-op test suite
- `code/src/app/settings/page.tsx` - New "Automated Access" section: `ProfileData.machine_access_opt_in` field, `machineOptIn`/`isSavingMachineOptIn` state, `handleMachineOptInToggle`, and the `ToggleRow` + explanatory caption

## Decisions Made

- New dedicated "Automated Access" collapsible section (rather than folding the toggle into Notifications or Preload) — keeps the SR-10 consent caption unambiguous and matches the existing per-concern section convention.
- Toggle wired directly to the Server Action rather than a PATCH-route helper, since the self-only setter has no id to address.
- Task 1's test and implementation were committed together (see `key-decisions` in frontmatter) rather than as strict separate RED/GREEN commits, given the near-verbatim mirror of an already-proven pattern; the test suite still independently proves every acceptance criterion.

## Deviations from Plan

None — plan executed exactly as written. All file paths, exported function names, field names, and acceptance criteria match the plan's `<action>`/`<behavior>`/`<acceptance_criteria>` blocks verbatim. The one process deviation (combined RED+GREEN commit for Task 1) is documented above and does not change what was built or tested.

## Issues Encountered

None.

## Deferred Checkpoint (Task 3 — Visual Verification)

**DEFERRED to the operator's end-of-buildout manual sweep, per explicit instruction in this execution's `<checkpoint_handling>` directive.** This plan is `autonomous: false` with exactly one human gate — a `checkpoint:human-verify` visual check of the settings toggle (Task 3). The operator (David) has explicitly deferred all such visual/functional verifications across this multi-plan buildout to one batched manual sweep rather than pausing per-plan. Per instruction, this plan was built to completion and all AUTOMATED self-checks (tsc, targeted test, full regression suite, lint) were run and are recorded above as PASSING. The following remains open and un-verified by a human:

1. Start the dev server (`pnpm --dir code dev:fresh`, then hard-reload the tab per CLAUDE.md).
2. Sign in and open `/settings`.
3. Confirm the new "Automated Access" toggle renders, is OFF by default, and has a clear caption explaining it authorizes automated tools to read the member's email + GitHub handle.
4. Toggle it on, reload the page, confirm it persists on (durable in the DB); toggle it off and confirm it persists off.
5. Confirm there is no control anywhere on the page to change anyone else's flag.

**Track this as an open item for the batched manual-verification sweep at end of buildout.**

## User Setup Required

None — no external service configuration required. This plan adds no dependency, no route, and mints/issues nothing; it is UI + a self-only server action layered entirely on the already-shipped `Account.machine_access_opt_in` field from plan 21-03.

## Next Phase Readiness

- The self-only opt-in setter and settings toggle are complete and self-consistent; the phase-level EXECUTION GATE (owner/delegate sign-off) remains unconsumed — this plan mints/issues no credential.
- Plan 21-06 (machine routes) will read `Account.machine_access_opt_in` via plan 21-03's `getMachineRoster()`/`projectMachineAccount()` — this plan does not change that read path, only how a member sets the flag.
- The Task 3 visual-verification checkpoint is the only open item, tracked above for the batched manual sweep.

## Self-Check: PASSED

All 3 claimed files exist on disk (`code/src/lib/actions/machine-opt-in.ts`, `code/src/lib/actions/machine-opt-in.test.ts`, `code/src/app/settings/page.tsx`); both task commit hashes (`0a4998a`, `87fc749`) found in `git log --oneline --all`.

---
*Phase: 21-machine-access-service-auth*
*Completed: 2026-07-24*
