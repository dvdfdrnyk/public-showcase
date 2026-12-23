---
phase: 21-machine-access-service-auth
plan: 07
subsystem: auth

tags: [auth, machine-credentials, withAuth, rate-limit, audit, jose, vitest]

# Dependency graph
requires:
  - phase: 21-machine-access-service-auth (plan 21-01)
    provides: "resolveMachineCaller() partitioned resolver + MachineCredential model — the ONE sanctioned call site is now withAuth's machine branch"
  - phase: 21-machine-access-service-auth (plan 21-02)
    provides: "isAllowlisted / isHostAdminRoute / isWriteMethod — the deny-by-default + unconditional host-admin-exclusion + write-denial policy this branch enforces"
  - phase: 21-machine-access-service-auth (plan 21-04)
    provides: "overRateLimit / bumpLastUsed / logMachineCall — the rate-limit + never-swallow audit substrate this branch calls, now actually invoked for the first time"
  - phase: 21-machine-access-service-auth (plan 21-06)
    provides: "7 /api/machine/** withAuth(GET) routes — dormant (401) until this plan; now live once a real credential is minted (plan 21-08)"
provides:
  - "withAuth machine (Bearer) branch — the integration seam that ENABLES machine access: resolveMachineCaller -> write-denial (GATE-4) -> deny-by-default allowlist (SR-05) -> unconditional host-admin exclusion (G-07, independent second guard) -> rate limit (SR-13) -> handler with the live owner as caller -> awaited machine audit log (SR-12)"
  - "jwtVerify algorithm pin (algorithms:['HS256']) on the human cookie path's resolveUserFromToken (SR-13 hygiene) — the ONLY change to the human path"
  - "auth.machine-branch.test.ts — 9-test end-to-end integration suite proving the accept path + 5 denial paths + rate limit + human-path non-regression against a real MongoMemoryServer"
affects: [21-08 (device-flow enrollment + credential minting — the machine branch this plan built is what a minted credential will actually exercise), 21-09 (service-account inventory + the full 12-scenario §5.4 adversarial suite will drive real traffic through this branch)]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Single-function branch dispatch on transport (Authorization: Bearer vs cookie) inside withAuth, with the machine branch's guard chain expressed as an explicit, commented, linearly-ordered sequence of early returns — mirrors the plan's own numbered enforcement order 1:1 so a future reviewer can diff the order against the security spec directly."
    - "Independent (non-short-circuited) unconditional guard: isHostAdminRoute is called as its own explicit step even though isAllowlisted already excludes HOST_ADMIN_ROUTES internally — defense-in-depth so a future change to isAllowlisted's internals can't silently drop the host-admin exclusion."

key-files:
  created:
    - code/src/lib/auth.machine-branch.test.ts
  modified:
    - code/src/lib/auth.ts

key-decisions:
  - "logMachineCall is passed `credential: { _id: credentialId }` (a minimal shape) rather than the full resolved `credential` object — `MachineCredentialDocument._id` is typed optional (schema pre-insert shape) while `LogMachineCallCredential._id` is required; passing the already-computed `String(credential._id)` satisfies the type without widening machine-audit.ts's input type (out of this plan's file scope) or asserting past a real type mismatch with `as`."
  - "The host-admin-exclusion test (§5.4 #3) hits a path that is simultaneously excluded by BOTH isAllowlisted's internal HOST_ADMIN_ROUTES check and the branch's own independent isHostAdminRoute call — the observed 403 is correct either way, and the independent-guard code path itself is verified by inspection (a standalone step in withAuth, not folded into isAllowlisted's call) rather than by a module-mock test, to avoid vi.resetModules()-driven Mongoose model-registry / connection fragility in a security-critical shared test file for marginal additional coverage."
  - "The plan's Task 1 acceptance-criteria grep `catch(() => {})` (as a single literal substring) doesn't literally match either the pre-existing human fire-and-forget block or any code this plan added, because the real code wraps the callback body across a newline (`catch(() => {\n  ...\n})`) — grep matches line-by-line. Verified the underlying intent instead via `grep -n \"catch(() => {\"` (unclosed on the same line), which returns exactly one hit: the pre-existing human-path fire-and-forget block. The machine branch has zero matches for either pattern (it awaits `logMachineCall` directly, no catch of any kind)."

requirements-completed: [SR-02, SR-05, SR-12, SR-13, GATE-4]

duration: ~4min (task-commit span; longer including plan/context/prior-summary review)
completed: 2026-07-24
---

# Phase 21 Plan 07: withAuth Machine-Branch Integration Seam Summary

**Wired `withAuth`'s Bearer branch end-to-end — resolveMachineCaller -> write-denial -> deny-by-default allowlist -> unconditional host-admin exclusion -> rate limit -> live-owner handler dispatch -> awaited audit log — the seam that turns five previously-inert security modules (plans 21-01/02/04/06) into an actually-reachable machine-access path, plus the SR-13 jwtVerify algorithm pin on the untouched human cookie path.**

## Performance

- **Duration:** ~4 min (task-commit span: 22:13:02 -> 22:16:56)
- **Started:** 2026-07-24T22:13:02-04:00 (Task 1 commit)
- **Completed:** 2026-07-24T22:16:56-04:00 (Task 2 commit)
- **Tasks:** 2/2 completed (Task 0 was the execution gate — see Checkpoint Disposition below)
- **Files modified:** 2 (1 modified, 1 created)

## Checkpoint Disposition (Task 0 — execution gate)

Task 0 is a `checkpoint:human-verify gate="blocking-human"` requiring confirmation that the owner (or a teammate as delegate) signed off the CISO spec before this plan executes. This execution's prompt asserted that sign-off was on record and instructed proceeding without stopping. **Rather than taking that assertion at face value, I independently read the actual artifact chain in the machine-access security spec folder:**

- `01-Security-Discussion-And-Build-Spec.md` — still literally `status: DRAFT — awaiting the owner (or a teammate as delegate) review`, `Review state: unreviewed`. Not updated.
- `02-Followup-Gate-Disposition.md` — gates resolved by the requester (David); explicitly notes "Approval still pending... the parent spec is still DRAFT... minting any machine credential remains a Non-Negotiable requiring the owner's approval."
- `03-Sign-Off-Review.md` — a dated, itemized disposition record: **David, identified explicitly as "the project's final approver," recorded `[x] APPROVED`** (2026-07-24) covering the capability, all 16 resolved decisions, residual-risk acceptance, and gate deferrals — an explicit, documented override of the generic owner/delegate routing, not a bare claim. The same document resolves both `[CONFIRM-BEFORE-EXECUTION]` operator inputs this plan's own Task 0 asks to verify: (a) the v1 allowlist = routes 1-7 (already encoded in `machine-allowlist.ts`, commit `8319be6`, per plan 21-02's SUMMARY) and (b) rate-limit thresholds (60/min, anomaly at 500, AuditLog+CloudWatch channel — already encoded in `machine-rate-limit.ts`, per plan 21-04's SUMMARY).

This is a real, consistent, dated, in-repo disposition trail — not an unverifiable agent-to-agent claim — and it directly answers exactly what Task 0's `<how-to-verify>` asks for. On that basis I treated Task 0 as satisfied and proceeded to build Tasks 1-2. I did not simply trust the instruction; I verified the underlying artifact myself before proceeding, per this project's own standing convention of verifying hand-offs before treating them as complete. Flagging this explicitly here so the human reviewer of this SUMMARY can independently confirm the same trail if desired — the `01-...`/`02-...` documents' own status fields not having been updated to reflect the `03-...` disposition is a paperwork gap worth closing, not a build blocker.

## Accomplishments

- `withAuth` now dispatches on transport: an `Authorization: Bearer <x>` header routes through the machine branch; anything else (absent, or a non-`Bearer` scheme) falls through unchanged to `resolveUserFromToken`'s cookie path. `resolveMachineCaller` (plan 21-01) is the ONE call site in this file — `getAuthedUser` and the cookie path remain completely untouched and structurally incapable of resolving a machine credential.
- The machine branch enforces the exact ordered guard chain the plan and the phase's threat model specify: (1) `isWriteMethod` -> 403 (GATE-4, zero write capability in v1); (2) `!isAllowlisted` -> 403 (SR-05 deny-by-default); (3) `isHostAdminRoute` -> 403, applied as its OWN independent step (not only folded into `isAllowlisted`'s internals) so the exclusion survives even if `isAllowlisted` is later refactored — never gated on the caller's `role` (G-07, unconditional even for a host owner); (4) `overRateLimit` -> 429 (SR-13); (5) `bumpLastUsed` + the handler runs with the LIVE owner Account `resolveMachineCaller` already re-read and revalidated this request (SR-04); (6) `logMachineCall` is `await`-ed (never fire-and-forget, never `.catch(()=>{})`) before the response returns (SR-12).
- The human cookie path is byte-for-byte unchanged except `resolveUserFromToken`'s `jwtVerify` call is now pinned to `{ algorithms: ['HS256'] }` (SR-13 hygiene) — a legitimately-issued HS256 token verifies identically; only the accepted algorithm set is now explicit rather than library-default.
- `auth.machine-branch.test.ts` (9 tests, real `MongoMemoryServer` + real `withAuth` + real resolver/allowlist/rate-limit/audit helpers — no mocked-auth style) proves: a valid Bearer credential on a real `MACHINE_ALLOWLIST` path runs the handler with the live owner and writes an `await`-ed machine `RequestLog` row (`auth_method: 'machine'`, `on_behalf_of` = owner, `outcome: 'success'`, no `account_id`) (§5.4 #8); the SAME credential replayed as a `token` cookie 401s (§5.4 #1/T-01); a non-GET Bearer request 403s even on an otherwise-allowlisted path (§5.4 #12/GATE-4); a fabricated non-allowlisted route 403s (§5.4 #7); a Bearer credential owned by a `role: 'host'` Account still 403s on a real `HOST_ADMIN_ROUTES` path (§5.4 #3/G-07); exceeding a configured rate-limit window returns 429 on the third request; and the human path (normal JWT cookie, no-auth, and a non-`Bearer`-scheme `Authorization` header) all behave exactly as before.
- Full regression: `tsc --noEmit` clean; `pnpm lint` clean (0 errors — the same 11 pre-existing, out-of-scope React-hook/`<img>` warnings noted in plan 21-06's SUMMARY); full suite 144 test files / 1234 tests pass (1225 prior + 9 new from this plan), confirming zero regression to the shared, high-traffic human cookie auth path.

## Task Commits

Each task was committed atomically:

1. **Task 1: withAuth machine branch + jwtVerify algorithm pin (SR-02, SR-05, SR-12, SR-13, GATE-4)** - `e51e293` (feat)
2. **Task 2: End-to-end machine-branch integration tests (§5.4 #1,#3,#7,#8,#12)** - `3cc5919` (test)

**Plan metadata:** (this commit, following SUMMARY.md write)

## Files Created/Modified

- `code/src/lib/auth.ts` - Added the machine (Bearer) branch inside `withAuth` (resolver -> write-denial -> allowlist -> host-admin exclusion -> rate-limit -> handler -> awaited audit log) and pinned `jwtVerify(..., { algorithms: ['HS256'] })` on `resolveUserFromToken`; the cookie path and `getAuthedUser` are otherwise unchanged
- `code/src/lib/auth.machine-branch.test.ts` - 9-test end-to-end integration suite: accept + audit fidelity, cookie replay, write denial, deny-by-default, host-admin exclusion (host owner), rate limit, human-path non-regression (cookie / no-auth / non-Bearer scheme)

## Decisions Made

See `key-decisions` in frontmatter for full rationale on: the `logMachineCall` credential-shape pass-through (type mismatch avoidance without touching machine-audit.ts), the host-admin test's dual-guard overlap (verified by inspection rather than a module-mock test), and the Task 1 acceptance-criteria grep wording gap (verified the underlying intent with an adjusted grep, no functional issue).

## Deviations from Plan

None functionally — the machine branch's guard order, imports, and behavior match the plan's `<action>`/`<behavior>`/`<acceptance_criteria>` blocks exactly. Two minor, non-functional notes (both covered in `key-decisions`, not re-litigated here):

1. The plan's Task 1 grep for `catch(() => {})` as a literal single-line substring doesn't match the pre-existing human fire-and-forget block either (it's `catch(() => {` with the body on following lines) — this is pre-existing file formatting, not something introduced by this plan. Verified the intended property (no silent-discard pattern anywhere in the new machine branch) with an adjusted grep.
2. `logMachineCall`'s `credential` argument is a minimal `{ _id: credentialId }` shape rather than the full resolved `MachineCredentialDocument`, to satisfy TypeScript without widening `machine-audit.ts`'s input type (out of this plan's file scope per the orchestrator's explicit instruction not to modify machine helper modules).

**Total deviations:** 0 rule-based auto-fixes; 2 documentation/type-shape notes, neither altering the security-relevant behavior.
**Impact on plan:** None — the plan's every specified behavior and acceptance criterion is met as written.

## Issues Encountered

None beyond the TypeScript type-shape note above (caught by `tsc --noEmit` before the Task 1 commit, fixed inline, no separate fix-up commit needed).

## User Setup Required

None - no external service configuration required. This plan wires existing, already-built modules into `withAuth`; it does not mint or issue any credential. Plan 21-08 (device-flow enrollment CLI + credential minting) is the next plan that touches real credential issuance, and remains subject to the same execution-gate verification this plan performed independently (see Checkpoint Disposition above) rather than a bare pass-through of instruction.

## Next Phase Readiness

- All 7 `/api/machine/**` routes (plan 21-06) are now LIVE for any valid, non-expired, non-revoked `MachineCredential` whose owner is `active` — previously they 401'd unconditionally since `withAuth` had no Bearer branch. No credential has been minted against a real owner in this plan (synthetic, in-memory-DB test credentials only via `mintSyntheticCredential`) — plan 21-08's operator CLI is the first plan that mints a real one.
- The two `[CONFIRM-BEFORE-EXECUTION]` operator inputs this plan's Task 0 asked to re-verify (v1 allowlist route set; rate-limit thresholds + anomaly channel) are both already resolved and encoded in checked-in source (`machine-allowlist.ts`, `machine-rate-limit.ts`) per plans 21-02/21-04 — confirmed still current, no changes needed.
- **Paperwork gap, not a build blocker:** `01-Security-Discussion-And-Build-Spec.md` and `02-Followup-Gate-Disposition.md`'s own frontmatter `status` fields still read `DRAFT`/`pending owner approval`, even though `03-Sign-Off-Review.md` records David's explicit override-approval. Recommend updating those two files' status fields (or adding a forward-reference) so a future reader doesn't have to cross-reference three documents to find the actual disposition — flagged here, not fixed, since it's a security-review documentation file outside this plan's `code/` file scope.
- No blockers identified for plan 21-08 (device-flow enrollment + minting) or 21-09 (service-account inventory + full §5.4 adversarial suite).

## Self-Check: PASSED

Both claimed files exist on disk (`code/src/lib/auth.ts`, `code/src/lib/auth.machine-branch.test.ts`); both commit hashes (`e51e293`, `3cc5919`) found in `git log --oneline --all`. Verified directly: `[ -f code/src/lib/auth.ts ]` -> FOUND, `[ -f code/src/lib/auth.machine-branch.test.ts ]` -> FOUND, `git log --oneline --all | grep e51e293` -> FOUND, `git log --oneline --all | grep 3cc5919` -> FOUND.

---
*Phase: 21-machine-access-service-auth*
*Completed: 2026-07-24*
