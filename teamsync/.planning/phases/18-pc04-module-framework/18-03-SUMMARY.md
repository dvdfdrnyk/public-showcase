---
phase: 18-pc04-module-framework
plan: 03
subsystem: api
tags: [modules, install, grants, lifecycle, content-fetch, scope-enforcement, lib-gate, audit-log]

# Dependency graph
requires:
  - phase: 18-pc04-module-framework
    plan: 01
    provides: "SCOPE_REGISTRY + ScopeString + isSensitive/autoGrantable (scopes.ts); ModuleManifest type (manifest.ts); module-lifecycle AuditLog actions"
  - phase: 18-pc04-module-framework
    plan: 02
    provides: "getInstalls/install/setEnabled/updateGrants (install.ts); FIRST_PARTY_MODULES + resolvePasteUrlManifest (registry.ts); fetchModuleContent (content.ts); audit.ts +module_id/module_scope"
  - phase: 17-pc03-inbox-foundation
    provides: "withAuth account-scoped route pattern (lib/auth.ts); thin-proxy-over-lib-gate route shape (inbox/search + projects/[id]/inbox/[issueNumber])"
provides:
  - "GET/POST /api/modules — account-scoped install list + install (first-party id OR paste-URL), with server-side scope-grant integrity"
  - "PATCH /api/modules/[moduleId] — enable/disable + replace-grants (unknown-scope rejection)"
  - "GET /api/modules/[moduleId]/content — 304-aware content fetch, grant-gated on read.repos"
affects: [18-04-ui-render-host, 18-05-canonical-seed-share]

# Tech tracking
tech-stack:
  added: []  # zero new packages (LM4); reused next/server, zod, the 18-02 lib-gate, audit.ts
  patterns:
    - "Route is the trust boundary: POST persists only (manifest-declared) intersect (auto-grantable union request-granted) scopes — manifest-undeclared never granted, sensitive never auto-granted"
    - "Content route is the server-side mirror of the host.ts scope-check seam — content read 403s without the read.repos grant"
    - "ModuleInstall stores no content_source; the content route resolves it from FIRST_PARTY_MODULES (first-party) or by re-resolving the stored source_url manifest (paste-URL)"

key-files:
  created:
    - code/src/app/api/modules/route.ts
    - code/src/app/api/modules/[moduleId]/route.ts
    - code/src/app/api/modules/[moduleId]/content/route.ts
  modified: []

key-decisions:
  - "OD-7 scope enforcement implemented server-side: POST walks ONLY manifest.permissions; grants a scope iff autoGrantable(scope, firstParty) OR the request granted_scopes explicitly lists it. A manifest-undeclared scope is unreachable (T-18-10); a sensitive scope is never auto-grantable (T-18-09 — autoGrantable returns false for every sensitive scope)."
  - "Content route resolves content_source dynamically — ModuleInstall has no content_source column, so first-party installs read it from FIRST_PARTY_MODULES and paste-URL installs re-resolve their manifest via resolvePasteUrlManifest using the stored source_url (lib-gate; no direct Octokit)."
  - "Audit on module_content_fetched is emitted ONLY on source==='fresh' — cache_hit / cache_304 cost no rate-limit budget and would be audit noise (plan-permitted simplification)."

requirements-completed: [MODULE-04, MODULE-05, MODULE-06]

# Metrics
duration: 18min
completed: 2026-05-27
---

# Phase 18 Plan 03: PC-04 Module API Routes — Install / Lifecycle / Content Summary

**Three account-scoped `withAuth` routes over the 18-02 lib-gate: `GET/POST /api/modules` (list + first-party/paste-URL install with server-side scope-grant integrity), `PATCH /api/modules/[moduleId]` (enable/disable + replace-grants), and `GET /api/modules/[moduleId]/content` (304-aware fetch gated on the read.repos grant) — the trust boundary that enforces the sensitive-scope click-through invariant and the content-read grant gate that 18-04's UI calls.**

## Performance

- **Duration:** ~18 min
- **Started:** 2026-05-27T00:30:00Z (2026-05-26, 8:30 PM EDT)
- **Completed:** 2026-05-27T00:48:00Z (2026-05-26, 8:48 PM EDT)
- **Tasks:** 2
- **Files modified:** 3 (all created)

## Accomplishments
- **`api/modules/route.ts`** — `GET` returns `{ modules: getInstalls(user) }` (account-scoped). `POST` zod-validates `{ module_id?, source_url?, granted_scopes? }`, resolves the manifest (first-party from `FIRST_PARTY_MODULES`, else paste-URL via `resolvePasteUrlManifest` after parsing owner/name/path from a github.com URL or bare `owner/name`), computes the persisted grant set, calls `install(...)`, and emits `module_installed` + one `module_scope_granted` per granted sensitive scope.
- **`api/modules/[moduleId]/route.ts`** — `PATCH` zod-validates `{ enabled?, granted_scopes? }`, confirms the install exists for the calling account (404 `module_not_found`), toggles `setEnabled` (emitting `module_enabled`/`module_disabled`) and/or replaces grants via `updateGrants` after rejecting any unknown scope (422 `unknown_scope`), emitting `module_scope_granted`.
- **`api/modules/[moduleId]/content/route.ts`** — `GET` enforces installed+enabled (403 `module_not_enabled`) then the `read.repos` grant (403 `scope_denied`, T-18-11), resolves `content_source` (registry for first-party; re-resolved manifest for paste-URL), fetches via `fetchModuleContent` (304-aware, `?refresh=1` forces re-validation), returns `{ source, items, rate_limit }`, and audits `module_content_fetched` only on a `fresh` fetch.
- **`tsc --noEmit` exits 0**; all grep guards pass; zero new packages; `code/package.json` untouched; zero bare Octokit across the entire `api/modules` tree (LM8).

## Task Commits

1. **Task 1: list/install + lifecycle routes** — `6841112` (feat)
2. **Task 2: content fetch route (304-aware, grant-gated)** — `a914498` (feat)
3. **Plan metadata:** committed with this SUMMARY (docs: 18-03 SUMMARY)

## Files Created/Modified
- `code/src/app/api/modules/route.ts` — Created: GET list (`getInstalls`) + POST install (first-party + paste-URL); server-side scope-grant intersection logic; `module_installed`/`module_scope_granted` audit.
- `code/src/app/api/modules/[moduleId]/route.ts` — Created: PATCH enable/disable (`setEnabled`) + replace-grants (`updateGrants`) with unknown-scope 422; `module_enabled`/`module_disabled`/`module_scope_granted` audit.
- `code/src/app/api/modules/[moduleId]/content/route.ts` — Created: GET content fetch via `fetchModuleContent`; enabled-gate + read-scope grant-gate; content_source resolution (registry / re-resolved paste-URL manifest); `module_content_fetched` audit on fresh.

## Scope-grant enforcement logic (the trust boundary)

POST `/api/modules` computes the persisted grant set as:

```
granted = { s in manifest.permissions :
              autoGrantable(s, firstParty)  // non-sensitive AND first-party
              OR request.granted_scopes includes s }
```

Consequences:
- **T-18-10 (undeclared-scope injection):** the loop iterates ONLY `manifest.permissions`, so a scope the manifest never declared is unreachable — it can never be persisted regardless of what the request body sends.
- **T-18-09 (sensitive auto-grant):** `autoGrantable` returns `false` for every sensitive scope (per `scopes.ts`), so a sensitive scope is persisted ONLY when the request explicitly lists it — the click-through invariant the 18-04 consent UI surfaces is enforced as data here.
- **PATCH grants** are likewise validated: every entry in `granted_scopes` must be a known `ScopeString` or the whole request is rejected 422 `unknown_scope`.

## Lib-gate + audit confirmation (LM8 / T-18-12)

- No route handler constructs Octokit. `grep -rE 'new Octokit\(' code/src/app/api/modules/` returns 0 across all three files; the paste-URL manifest fetch and the content fetch both go through the 18-02 lib-gate (`resolvePasteUrlManifest` / `fetchModuleContent`), which wrap `withFreshToken` + `makeGitHubClient`.
- Every state change audits: `module_installed` + per-sensitive `module_scope_granted` (install), `module_enabled`/`module_disabled` + `module_scope_granted` (PATCH), `module_content_fetched` on fresh content fetch. All via the centralized `recordAudit` (never a direct `AuditLog.create`).

## Threat surface
All five Plan-18-03 threats in the register are mitigated as specified:
- **T-18-09** (sensitive-scope auto-grant) — `autoGrantable` is false for sensitive scopes; sensitive grants require explicit request inclusion.
- **T-18-10** (undeclared-scope injection) — grant loop iterates only `manifest.permissions`; undeclared scopes unreachable.
- **T-18-11** (content read without grant) — content route 403 `scope_denied` when `read.repos` not in `granted_scopes`.
- **T-18-12** (direct Octokit in route) — grep-asserted zero bare Octokit; all GitHub access via the content/registry lib-gate.
- **T-18-SC** (npm installs) — zero new packages; package.json untouched.

No new security surface introduced beyond the plan's threat register.

## Known Stubs
None. All three routes return live data: `getInstalls` reads real rows, `install`/`setEnabled`/`updateGrants` persist real state, and `fetchModuleContent` returns live GitHub Contents listings (or cached/304). No hardcoded empty/placeholder data flows to a consumer.

## Deviations from Plan
None — plan executed as written. Notes on plan-permitted choices:
- The content route resolves `content_source` from `FIRST_PARTY_MODULES` (first-party) or by re-resolving the stored `source_url` manifest (paste-URL), because `ModuleInstall` (18-02) intentionally persists no `content_source` column. The plan anticipated this ("resolve content_source from the install's stored manifest data OR from FIRST_PARTY_MODULES").
- `module_content_fetched` is audited only on `source==='fresh'` (the plan explicitly permitted "keep it simple: emit on fresh").

No route-level test files were specified by the plan; verification is `tsc --noEmit` (exit 0) plus the grep guards, all passing.

## Issues Encountered
- **No `node_modules` in the worktree** (same as 18-01 / 18-02) — Claude Code linked worktrees do not copy gitignored `node_modules`. Resolved by a `code/node_modules` directory junction to the main checkout's identical-lockfile deps; `tsc` run via `node node_modules/typescript/bin/tsc --noEmit`. No packages installed; no package.json/lockfile change.

## No package.json modification
`code/package.json` was not touched. `grep -v '^#' code/package.json | grep -c '"type": "module"'` returns `0` (LM1). Zero new packages (LM4).

## Next Phase Readiness
- **18-04 (UI render/host):** can call `GET /api/modules` for the installed list, `POST /api/modules` for the consent-screen install (passing `granted_scopes` for sensitive scopes), `PATCH /api/modules/[moduleId]` for enable/disable + re-consent, and `GET /api/modules/[moduleId]/content` for the render surface (branch on `source`).
- No blockers.

## Self-Check: PASSED

All three created route files exist in the worktree; both task commits (`6841112`, `a914498`) present in `git log`. `tsc --noEmit` exits 0. Grep guards: withAuth in route.ts = 4 (>=2), bare Octokit across all three files = 0, autoGrantable in route.ts = 3 (>=1), recordAudit in route.ts = 4 (>=1), fetchModuleContent in content route = 3 (>=1), scope_denied in content route = 2 (>=1), `"type": "module"` count = 0. STATE.md / ROADMAP.md / REQUIREMENTS.md were NOT modified (per parallel-execution constraint).

---
*Phase: 18-pc04-module-framework*
*Completed: 2026-05-27*
