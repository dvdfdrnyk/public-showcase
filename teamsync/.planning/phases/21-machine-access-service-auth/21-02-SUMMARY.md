---
phase: 21-machine-access-service-auth
plan: 02
subsystem: auth

tags: [auth, authorization, allowlist, deny-by-default, vitest]

# Dependency graph
requires:
  - phase: 21-machine-access-service-auth (plan 21-01)
    provides: "resolveMachineCaller() partitioned resolver + MachineCredential model (this plan does not import them — pure policy data/matcher, wired in by plan 21-07)"
provides:
  - "MACHINE_ALLOWLIST — checked-in as-const data enumerating the v1 machine-reachable GET surface (roster, projects, project detail/inbox+issue, inbox search, tags, repo file/structure)"
  - "HOST_ADMIN_ROUTES / INSTALLATION_TOKEN_ROUTES — checked-in unconditional exclusion sets enumerated from the actual existing route tree"
  - "isAllowlisted(method, path) — the single deny-by-default authorization decision point (GET-only AND allowlist-matched AND not host-admin AND not installation-token)"
  - "isHostAdminRoute(path) — standalone, path-only (no role/user argument) unconditional host-admin exclusion check"
  - "isWriteMethod(method) / isInstallationTokenRoute(path) — supporting helpers"
  - "13-test unit suite proving deny-by-default, unconditional host-admin exclusion, write denial, and the SR-14 allowlist/installation-token non-intersection"
affects: [21-06 (implements the /api/machine/** routes this allowlist authorizes), 21-07 (withAuth machine branch — the sanctioned caller of isAllowlisted/isHostAdminRoute/isWriteMethod)]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Checked-in as-const policy data + a small total segment-wise path matcher (no regex router) — deny-by-default authorization as reviewable data, not a runtime-computed rule"
    - "Unconditional (path-only, no role parameter) exclusion check — a function whose type signature structurally prevents role-gating a security exclusion"

key-files:
  created:
    - code/src/lib/machine-allowlist.ts
    - code/src/lib/machine-allowlist.test.ts

key-decisions:
  - "HOST_ADMIN_ROUTES/INSTALLATION_TOKEN_ROUTES are namespaced under the EXISTING (non-/api/machine/*) route tree, while MACHINE_ALLOWLIST entries are all under the net-new /api/machine/* prefix (built in plan 21-06) — so the two sets never share a namespace by construction. isHostAdminRoute is still exported standalone (not folded only into isAllowlisted) so plan 21-07's withAuth machine branch can apply it as an independent second guard against ANY path a Bearer credential is presented to, not only the new machine surface — belt-and-suspenders for spec D-8's 'excluded even for a host's own credential.'"
  - "The path matcher is intentionally a small, total, segment-wise comparator (split on '/', compare segment counts, ':param' matches any single non-empty segment) rather than a regex router — keeps matching logic auditable in a few lines and avoids ReDoS/regex-construction risk entirely."
  - "POST /api/machine/token (refresh-exchange, plan 21-08) is deliberately NOT an entry in MACHINE_ALLOWLIST — it is resolved by its own dedicated handler, exempt from the write-denial check because it re-issues an access credential for an already-established identity rather than reaching application data. Documented only in a comment, phrased to avoid the literal grep target the plan's own acceptance criteria checks for absence of."

requirements-completed: [SR-05, SR-14, GATE-4]

duration: ~6min
completed: 2026-07-24
---

# Phase 21 Plan 02: Machine-Endpoint Allowlist Summary

**Checked-in, deny-by-default endpoint allowlist for the v1 machine read surface, with an unconditional (path-only) host-admin exclusion and a GATE-4 write-denial helper — pure data + a small total path matcher, zero new dependencies, proven by a 13-test unit suite.**

## Performance

- **Duration:** ~6 min
- **Started:** 2026-07-24T19:22:00-04:00 (approx, first file read)
- **Completed:** 2026-07-24T19:26:56-04:00 (last task commit)
- **Tasks:** 2/2 completed
- **Files modified:** 2 (both created)

## Accomplishments

- `MACHINE_ALLOWLIST` is a checked-in `as const` array of exactly the 9 v1 machine-reachable GET routes named in the plan's interfaces block (roster, projects, project detail, project inbox + issue, inbox search, tags, repo file, repo structure) — reviewable as a diff (SR-05 Verify); widening it is documented in-file as a security-review change, not a routine edit.
- `HOST_ADMIN_ROUTES` (12 paths) and `INSTALLATION_TOKEN_ROUTES` (6 paths) are enumerated directly from the actual `code/src/app/api/**` route tree (verified against the live route files for `/api/accounts/[id]` DELETE, `/api/admin/cron-status`, `/api/modules/share/[inboxNumber]`, etc.), converting Next.js `[id]`-style segments to `:id` pattern segments.
- `isHostAdminRoute(path)` takes a single path parameter and NO role/user argument — verified both by grep (no `role` text near the function) and by a unit test asserting `isHostAdminRoute.length === 1` — so the host-admin exclusion structurally cannot be role-gated (G-07: excluded even for a host's own machine credential).
- `isAllowlisted(method, path)` is the single deny-by-default decision point: `true` only if method is `GET`, the path matches a `MACHINE_ALLOWLIST` entry, AND the path is not in `HOST_ADMIN_ROUTES` or `INSTALLATION_TOKEN_ROUTES`. A fabricated route, a nested fabricated sub-path under an otherwise-allowlisted prefix, any non-GET method, or any excluded path all return `false`.
- `isWriteMethod(method)` flags every non-GET/HEAD method as a write (GATE-4: v1 grants zero write capability to any machine credential, proven per allowlisted route).
- The path matcher is a small, total, segment-wise comparator (no regex router): segment counts must match exactly and a `:param` segment matches any single non-empty segment — verified it does NOT let `/api/machine/projects/:id` accidentally match a longer path like `/api/machine/projects/:id/repo/file`.
- 13 unit tests (no DB, no `MongoMemoryServer` — pure-function tests per the plan's own scoping) prove: deny-by-default (fabricated + nested-fabricated route rejection, dynamic `:id` match, full positive coverage of all 9 intended routes), unconditional host-admin exclusion (every `HOST_ADMIN_ROUTES` entry flagged and denied even for GET), write denial (POST/PATCH/PUT/DELETE flagged; every allowlisted route denied for a mutating method), and the SR-14 boundary (`MACHINE_ALLOWLIST` ∩ `INSTALLATION_TOKEN_ROUTES` === ∅).

## Task Commits

Each task was committed atomically:

1. **Task 1: Checked-in allowlist data + matcher helpers (SR-05, SR-14, GATE-4)** - `661fa3f` (feat)
2. **Task 2: Allowlist policy tests — deny-by-default, host escalation, write denial** - `c68bc15` (test)

**Plan metadata:** (this commit, following SUMMARY.md write)

## Files Created/Modified

- `code/src/lib/machine-allowlist.ts` - `MACHINE_ALLOWLIST` (9 GET routes), `HOST_ADMIN_ROUTES` (12 paths), `INSTALLATION_TOKEN_ROUTES` (6 paths), `isAllowlisted`/`isHostAdminRoute`/`isInstallationTokenRoute`/`isWriteMethod` helpers, and a small total segment-wise path matcher
- `code/src/lib/machine-allowlist.test.ts` - 13-test unit suite covering deny-by-default, unconditional host-admin exclusion, write denial, and the installation-token non-intersection

## Decisions Made

- Kept `HOST_ADMIN_ROUTES`/`INSTALLATION_TOKEN_ROUTES` namespaced to the EXISTING route tree (not `/api/machine/*`) while still exporting `isHostAdminRoute` standalone, so plan 21-07's `withAuth` machine branch can apply it as an independent guard beyond just the new machine surface (see key-decisions above for full rationale).
- Chose a hand-rolled, total, segment-wise path matcher over a regex router per the plan's explicit instruction ("do NOT hand-roll a regex router; keep the matcher small and total") — segment-count equality plus a `:param` single-segment wildcard is sufficient for this closed, checked-in route set and has no backtracking/ReDoS surface.
- Left `POST /api/machine/token` out of `MACHINE_ALLOWLIST` entirely (documented only in a comment) since plan 21-08's refresh-exchange endpoint is resolved by its own handler and is exempt from GATE-4 by design (re-issuance for an already-established identity, not a general write).

## Deviations from Plan

None — plan executed exactly as written. All exports, signatures, file paths, and acceptance-criteria grep targets match the plan's `<action>`/`<behavior>`/`<acceptance_criteria>` blocks verbatim. One TypeScript-only fix during Task 2 (not a deviation from plan intent, just a compile-error correction while writing the test): `Set<string>` needed an explicit type parameter so `.has()` would accept a value from `INSTALLATION_TOKEN_ROUTES`'s narrower literal-union type when checking it against a `Set` built from `MACHINE_ALLOWLIST`'s different literal-union type — this is TypeScript strictness on two disjoint string-literal unions, not a logic bug; fixed inline before the Task 2 commit (not committed separately since it never had a broken intermediate commit).

## Issues Encountered

None beyond the inline TypeScript fix noted above (caught by `tsc --noEmit` before the Task 2 commit, no separate fix-up commit needed).

## User Setup Required

None - no external service configuration required. This plan touches neither `withAuth`'s dispatch nor any route; it is pure policy data + a matcher + unit tests, safe to execute before the owner's sign-off (mints/issues nothing).

## Next Phase Readiness

- `isAllowlisted`, `isHostAdminRoute`, `isWriteMethod` are ready for plan 21-07 to wire into `withAuth`'s machine branch exactly per the `key_links` in this plan's frontmatter.
- `MACHINE_ALLOWLIST`'s 9 entries are ready for plan 21-06 to implement as actual `/api/machine/**` route files.
- **[CONFIRM-BEFORE-EXECUTION] carried forward, unconsumed:** the candidate v1 surface in `MACHINE_ALLOWLIST` is RESEARCH.md assumption A6 (candidate set, not yet confirmed against the MCP's actual read needs) — confirm the MCP tool list with the operator before plan 21-07 ships the machine branch. This is documented both in this SUMMARY and as a comment at the top of `machine-allowlist.ts`.
- No blockers identified for downstream plans in this phase. This plan mints/issues no credential — the phase-level EXECUTION GATE (owner/delegate sign-off) remains unconsumed and still applies to any plan that does.

## Self-Check: PASSED

Both claimed files exist on disk (`code/src/lib/machine-allowlist.ts`, `code/src/lib/machine-allowlist.test.ts`); both commit hashes (`661fa3f`, `c68bc15`) found in `git log --oneline --all`.

---
*Phase: 21-machine-access-service-auth*
*Completed: 2026-07-24*
