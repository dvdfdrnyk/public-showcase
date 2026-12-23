---
phase: 18-pc04-module-framework
plan: 01
subsystem: api
tags: [modules, yaml, zod, postmessage, scopes, audit-log, sandbox, plugin-framework]

# Dependency graph
requires:
  - phase: 17-pc03-inbox-foundation
    provides: "yaml v2.9 frontmatter parse pattern (lib/inbox/frontmatter.ts); AuditLog enum at 42 actions; createIssue lib-gate (reused by 18-05)"
  - phase: 11-repo-structure
    provides: "yaml parseDocument + errors[] precedent (lib/github/team-sync-yml.ts)"
provides:
  - "AuditLog enum extended +8 module-lifecycle actions (additive, 42 -> 50)"
  - "module manifest parser (lib/modules/manifest.ts) — yaml v2.9 + zod, path-traversal guarded, content-type only"
  - "6-scope registry + classification (lib/modules/scopes.ts) — isSensitive / autoGrantable"
  - "transport-free postMessage protocol contract (lib/modules/protocol.ts) — ModuleMessage + ModuleHost"
  - "scope-enforcing in-process ModuleHost dispatcher (lib/modules/host.ts) — createModuleHost"
affects: [18-02-install-model, 18-03-api-routes, 18-04-ui-render-host, 18-05-canonical-seed-share, 19-pc06-wikilinks, 20-pc05-timeline]

# Tech tracking
tech-stack:
  added: []  # zero new packages (LM4) — reused yaml v2.9 + zod, native postMessage
  patterns:
    - "Transport-free protocol contract + swappable transport (protocol.ts pure types; host.ts implements; Worker swap re-implements host.ts only)"
    - "Scope-check security seam: every ModuleHost envelope validated against grants BEFORE handler dispatch"
    - "Manifest parse-result shape { manifest|null, errors[] } mirroring Phase 17 frontmatter parser"

key-files:
  created:
    - code/src/lib/modules/manifest.ts
    - code/src/lib/modules/manifest.test.ts
    - code/src/lib/modules/scopes.ts
    - code/src/lib/modules/scopes.test.ts
    - code/src/lib/modules/protocol.ts
    - code/src/lib/modules/host.ts
    - code/src/lib/modules/host.test.ts
  modified:
    - code/src/models/AuditLog.ts

key-decisions:
  - "OD-2 resolved: v2.1.2 transport is an in-process dispatcher shaped like a MessageChannel round-trip; the future Worker swap re-implements only host.ts behind the identical ModuleMessage + ModuleHost contract"
  - "OD-7 resolved: 6-scope vocabulary locked — read.projects/read.repos/read.settings (non-sensitive, first-party auto-grant) + write.repos/ai.invoke/notifications.send (sensitive, always click-through); ai.invoke + notifications.send reserved-unconsumed in v2.1.2"
  - "Scope check is the security seam — runs on EVERY envelope before dispatch (host.ts), module receives only a ModuleHost reference (no direct API handle)"
  - "module_type accepts 'content' ONLY in v2.1.2; 'code' rejected (no code-execution path exists yet)"

patterns-established:
  - "Pattern 1: transport-free contract (protocol.ts type-only) + swappable transport (host.ts) — sandbox-ready day-1 without a Worker"
  - "Pattern 2: ModuleHostError carries a stable .code (scope_denied / unknown_action) so callers branch without string-matching messages"
  - "Pattern 3: path-traversal guard via zod .refine rejecting '..' or leading '/' on manifest path fields"

requirements-completed: [MODULE-01, MODULE-02, MODULE-03, MODULE-12]

# Metrics
duration: 14min
completed: 2026-05-26
---

# Phase 18 Plan 01: PC-04 Module Framework Schema + Protocol Layer Summary

**AuditLog enum +8 module actions, a yaml-v2.9/zod module.yml parser with path-traversal guards, a 6-scope registry with sensitive/auto-grant classification, and a transport-free postMessage contract + scope-enforcing ModuleHost dispatcher — the day-1 contracts every downstream Phase 18 plan builds against.**

## Performance

- **Duration:** ~14 min
- **Started:** 2026-05-26T23:38:00Z (2026-05-26, 7:38 PM EDT)
- **Completed:** 2026-05-26T23:52:00Z (2026-05-26, 7:52 PM EDT)
- **Tasks:** 3
- **Files modified:** 8 (1 modified, 7 created)

## Accomplishments
- Extended `AuditLog.ts` additively with 8 module-lifecycle actions in both the `AuditLogAction` union and the `AUDIT_LOG_ACTIONS` runtime array (Phase 18 marker block; all prior actions untouched).
- Shipped `manifest.ts` — `parseManifest` over `yaml` v2.9 `parseDocument` + zod validation, with a path-traversal guard (`..` / leading `/` rejected on `entry_point` + `icon`) and `module_type: content`-only enforcement.
- Shipped `scopes.ts` — frozen 6-scope `SCOPE_REGISTRY`, `ScopeString` literal union, `isSensitive`, `autoGrantable` (sensitive scopes never auto-grant; only non-sensitive first-party scopes do).
- Shipped `protocol.ts` (transport-free C-27 contract: `ModuleMessage` envelope + `ModuleHost` interface) and `host.ts` (`createModuleHost` in-process dispatcher with the scope-check security seam running on every envelope before dispatch).
- 22 unit tests across the three test files all pass; `tsc --noEmit` exits 0; zero new packages; no `"type": "module"`.

## Task Commits

Each task was committed atomically:

1. **Task 1: Extend AuditLog enum with 8 module actions** - `11f8c2f` (feat)
2. **Task 2: Manifest parser + scope registry + tests** - `960300c` (feat, TDD feature commit)
3. **Task 3: postMessage protocol contract + scope-enforcing host + tests** - `ec338e7` (feat, TDD feature commit)

**Plan metadata:** committed with this SUMMARY (docs: 18-01 SUMMARY)

_Note: TDD tasks 2 + 3 land tests and implementation together in a single feature commit (the contract + its tests are one unit)._

## Files Created/Modified
- `code/src/models/AuditLog.ts` - Modified: +8 module actions in union + array (additive, LM9).
- `code/src/lib/modules/manifest.ts` - Created: `parseManifest` + `ModuleManifest` type (yaml v2.9 + zod + path-traversal guard).
- `code/src/lib/modules/manifest.test.ts` - Created: 7 manifest behaviors (valid, malformed, bad id/version, path traversal x2, code-type rejected).
- `code/src/lib/modules/scopes.ts` - Created: `SCOPE_REGISTRY`, `ScopeString`, `isSensitive`, `autoGrantable`.
- `code/src/lib/modules/scopes.test.ts` - Created: 8 scope assertions (registry size, sensitivity, auto-grant matrix).
- `code/src/lib/modules/protocol.ts` - Created: `ModuleMessage` envelope + `ModuleHost` interface (transport/runtime-free).
- `code/src/lib/modules/host.ts` - Created: `createModuleHost` + `ModuleHostError` (scope check before dispatch).
- `code/src/lib/modules/host.test.ts` - Created: 7 dispatcher tests (grant/deny, unknown action, envelope dispatch, denied-never-reaches-handler, async).

## Decisions Made
- **OD-2 (postMessage transport):** v2.1.2 uses an in-process dispatcher shaped like a MessageChannel round-trip (build envelope → scope-check → dispatch). `protocol.ts` is type-only so the Worker swap re-implements `host.ts` alone behind the identical contract.
- **OD-7 (scope vocabulary):** 6 scopes locked. `ai.invoke` + `notifications.send` declared but reserved-unconsumed so the consent UX + scope-check seam are complete day-1.
- **Error contract:** `ModuleHostError.code` (`scope_denied` / `unknown_action`) lets callers/tests branch on a stable code, not message text.
- **Test runner access:** the worktree had no `node_modules` (gitignored, not copied into linked worktrees). Resolved by junctioning `code/node_modules` to the main checkout's already-installed identical-lockfile deps — no `npm install`, no new packages, no committed artifact (junction is gitignored). This is environment setup, not a code deviation.

## Deviations from Plan

### Documentation discrepancy (not a code change)

**1. [Doc note] AuditLog action count was 42 -> 50, not the plan's stated 41 -> 49**
- **Found during:** Task 1 (AuditLog extension)
- **Issue:** The plan `<output>` and 18-RESEARCH both state the pre-Phase-18 count as 41 (so 41 -> 49 after +8). The actual base (`bf3b8f6`) `AUDIT_LOG_ACTIONS` array had **42** entries — the RESEARCH figure was stale by one (Phase 17 landed 42, not 41).
- **Fix:** None needed. I appended **exactly the 8 required actions** (verified: each new string appears exactly twice — union + array; `'context_file_detached'` still appears exactly twice, confirming Phase 17 actions are untouched). The real transition is **42 -> 50**.
- **Files modified:** `code/src/models/AuditLog.ts`
- **Verification:** `grep -c "'module_installed'"` = 2; array entry count 42 (base `bf3b8f6`) -> 50 (HEAD); `tsc --noEmit` exits 0.
- **Committed in:** `11f8c2f` (Task 1 commit)

---

**Total deviations:** 0 code deviations; 1 documentation discrepancy noted (off-by-one in plan/research stated count, no impact — the +8 addition is exactly as specified).
**Impact on plan:** None. Additive-only enum widening honored (LM9); LM1 + LM4 clean; all success criteria met.

## Issues Encountered
- **No `node_modules` in the worktree** — Claude Code linked worktrees do not copy gitignored `node_modules`. The toolchain (`tsc`, `vitest`, `yaml`, `zod`) was unreachable. Resolved by creating a directory junction from the worktree's `code/node_modules` to the main checkout's `node_modules` (identical lockfile + base, so deps are byte-identical). Verification ran via `node node_modules/typescript/bin/tsc` and `node node_modules/vitest/vitest.mjs` directly (the local-package-shim blocks bare `npx tsc`). No packages installed, no package.json/lockfile change.

## User Setup Required
None - no external service configuration required.

## Next Phase Readiness
- **18-02** can build `ModuleInstall` + install/content-fetch lib against `ModuleManifest`, `SCOPE_REGISTRY`, `parseManifest`, and the new AuditLog actions.
- **18-03/18-04** can route module calls through `createModuleHost` (scope-check seam ready) and surface the consent UX from `isSensitive` / `autoGrantable`.
- **18-05** reuses the `module_share_*` audit actions for share-publicly.
- **Phases 19/20** can append their own AuditLog action blocks below the Phase 18 block (merge-conflict risk minimized per Pitfall 7 — 18-01 landed the enum extension first in Wave 1).
- No blockers.

## Self-Check: PASSED

All 8 created/modified source files exist on disk; all 3 task commits (`11f8c2f`, `960300c`, `ec338e7`) present in git history. 22/22 unit tests pass; `tsc --noEmit` exits 0; LM1 (`"type": "module"` count = 0) and LM4 (zero new packages, `package.json` untouched) clean.

---
*Phase: 18-pc04-module-framework*
*Completed: 2026-05-26*
