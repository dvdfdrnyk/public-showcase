---
phase: 18-pc04-module-framework
plan: 04
subsystem: ui
tags: [modules, consent-screen, oauth-ux, navbar, appshell, module-host, render-surface, sandbox-ready, client-boundary]

# Dependency graph
requires:
  - phase: 18-pc04-module-framework
    plan: 01
    provides: "ModuleHost + createModuleHost (host.ts); ModuleHost type (protocol.ts); SCOPE_REGISTRY + ScopeString + isSensitive/autoGrantable (scopes.ts)"
  - phase: 18-pc04-module-framework
    plan: 03
    provides: "GET/POST /api/modules; PATCH /api/modules/[moduleId]; GET /api/modules/[moduleId]/content (304-aware, read.repos-gated)"
  - phase: 17-pc03-inbox-foundation
    provides: "useInboxIssues data-hook pattern; AppShell nav cluster (LM5 insertion point)"
provides:
  - "useModuleInstalls — account-scoped GET /api/modules client hook (401-tolerant)"
  - "ModuleNavEntries — self-contained enabled-module navbar entries (AppShell augmentation, LM5)"
  - "EnableModulePanel + ScopeConsentRow — OAuth-consent enable UX with sensitive-scope click-through (C-30)"
  - "ModuleListPanel — curated Guides/Resources cards + paste-URL install + installed enable/disable toggle"
  - "ModuleRenderHost + ContentModuleView — module render surface behind the ModuleHost boundary (C-27, Pitfall 2 decoupled)"
  - "/modules/[moduleId] page — render surface route with enable-prompt fallback"
affects: [18-05-canonical-seed-share]

# Tech tracking
tech-stack:
  added: []  # zero new packages (LM4); reused next/navigation, react, the 18-01 host + scopes, the shared MarkdownRenderer
  patterns:
    - "Self-contained navbar insertion: ModuleNavEntries owns its own fetch + usePathname, so AppShell augmentation is a single JSX line with no new AppShell state/effects (Pitfall 3 / LM5)"
    - "Consent click-through as a UI gate: auto-grantable scopes locked-checked; sensitive scopes require both an explicit toggle AND a per-scope 'I understand' acknowledgment before Enable un-disables"
    - "Host boundary in the component tree: ModuleRenderHost holds the handler map (the only API-touching code) and passes ONLY a ModuleHost down; ContentModuleView (module-side) imports the ModuleHost TYPE only and calls host.request — no runtime @/lib coupling (Pitfall 2)"
    - "Client-boundary mirror: server registry.ts pulls in server-only GitHub helpers, so the navbar labels + curated list use small client-safe descriptors instead of importing it"

key-files:
  created:
    - code/src/hooks/useModuleInstalls.ts
    - code/src/components/modules/ModuleNavEntries.tsx
    - code/src/components/modules/ScopeConsentRow.tsx
    - code/src/components/modules/EnableModulePanel.tsx
    - code/src/components/modules/ModuleListPanel.tsx
    - code/src/components/modules/ModuleRenderHost.tsx
    - code/src/components/modules/ContentModuleView.tsx
    - code/src/app/modules/[moduleId]/page.tsx
  modified:
    - code/src/components/AppShell.tsx

key-decisions:
  - "Client-boundary decoupling: @/lib/modules/registry imports server-only GitHub helpers (withFreshToken, encryptToken), so it cannot be imported into a 'use client' component. ModuleNavEntries uses a tiny FIRST_PARTY_LABELS map and ModuleListPanel a client-safe FIRST_PARTY_MODULES descriptor (id/name/description/permissions only). The server POST route remains the source of truth for what actually installs."
  - "Paste-URL consent: there is no resolve-only manifest endpoint (18-03 POST resolves + installs in one trip), so the paste-URL EnableModulePanel surfaces the full 6-scope vocabulary for the user to grant explicitly; the route intersects the request with the resolved manifest.permissions, so granting an undeclared scope is harmless (never persisted) and a malformed manifest returns 422 manifest_invalid surfaced inline."
  - "Sensitive-scope click-through is enforced twice: an explicit checkbox toggle AND a per-scope 'I understand' acknowledgment; Enable stays disabled until every granted sensitive scope is acknowledged — preventing silent enable (T-18-15)."
  - "Module page is a client component using useParams + useModuleInstalls (rather than a server component) so the render surface, the install resolution, and the enable-prompt fallback share one self-contained data path."

requirements-completed: [MODULE-05, MODULE-07, MODULE-08, MODULE-09]

# Metrics
duration: 22min
completed: 2026-05-27
---

# Phase 18 Plan 04: PC-04 Module UI — Consent Screen + Navbar Augmentation + Render Surface Summary

**Eight UI files landing the module front-end: a 401-tolerant `useModuleInstalls` hook, a self-contained `ModuleNavEntries` augmentation of the AppShell nav (LM5 — the four existing links + bell + profile untouched), the OAuth-consent `EnableModulePanel`/`ScopeConsentRow` with a double sensitive-scope click-through gate (C-30), a curated + paste-URL `ModuleListPanel`, and the `ModuleRenderHost`/`ContentModuleView` render surface that mounts the module behind the `createModuleHost` boundary with the module-side view holding only a type-only `ModuleHost` reference (Pitfall 2 / C-27).**

## Performance
- **Duration:** ~22 min
- **Started:** 2026-05-27T00:55:00Z (2026-05-26, 8:55 PM EDT)
- **Completed:** 2026-05-27T01:17:00Z (2026-05-26, 9:17 PM EDT)
- **Tasks:** 3
- **Files modified:** 9 (8 created, 1 modified)

## Accomplishments
- **`useModuleInstalls`** — client hook over `GET /api/modules`; returns `{ modules, loading, refetch }`; a 401/non-OK resolves to an empty list (auth handled by AppShell's existing effects), never throws.
- **`ModuleNavEntries`** — `'use client'`, fully self-contained (own fetch + own `usePathname`); renders one `<Link href="/modules/{id}">` per ENABLED install using the EXACT AppShell active-state styling; renders nothing while loading or empty.
- **AppShell** — added the `ModuleNavEntries` import + a single `<ModuleNavEntries />` JSX element immediately after the Digest `<Link>` and before the install-banner block. No existing link, the bell, the profile dropdown, or any of the 7 effects were touched (LM5).
- **`ScopeConsentRow`** — auto-grantable (non-sensitive first-party) scopes render LOCKED (checked, disabled, muted "auto-granted" hint); other scopes render a togglable checkbox; sensitive scopes carry a visible "Sensitive" badge.
- **`EnableModulePanel`** — lists one row per manifest scope; granted set pre-includes auto-grantable scopes; sensitive scopes default off and require BOTH a toggle and a per-scope "I understand" acknowledgment; Enable stays disabled until all granted sensitive scopes are acknowledged; on Enable POSTs `/api/modules { module_id|source_url, granted_scopes }` and surfaces errors (e.g. 422 `manifest_invalid`) inline.
- **`ModuleListPanel`** — curated Guides + Resources install cards (client-safe `FIRST_PARTY_MODULES` descriptor) + a paste-a-repo-URL input that opens the consent panel with `firstParty:false`; already-installed modules show an enable/disable toggle that PATCHes `/api/modules/[moduleId]`.
- **`ModuleRenderHost`** — instantiates `createModuleHost({ grantedScopes, handlers })` where `content.fetch` (scope `read.repos`) → `GET /api/modules/{moduleId}/content`; passes ONLY the `ModuleHost` instance to `ContentModuleView`.
- **`ContentModuleView`** — module-side view; type-only `ModuleHost` import; calls `host.request('content.fetch', 'read.repos')` on mount; renders the canonical sub-folder listing (uses the shared `MarkdownRenderer` UI component for the empty/intro case); handles `scope_denied` with a permission message.
- **`/modules/[moduleId]/page.tsx`** — client page; resolves the account's install + granted scopes via `useModuleInstalls`; mounts `<ModuleRenderHost>` when installed+enabled, else renders an enable prompt with `<ModuleListPanel>`.
- `tsc --noEmit` exits 0 after every task; 33/33 existing module lib tests still pass; zero new packages; `code/package.json` untouched.

## Task Commits
1. **Task 1: useModuleInstalls + ModuleNavEntries + AppShell augmentation (LM5)** — `9dbe882` (feat)
2. **Task 2: ScopeConsentRow + EnableModulePanel + ModuleListPanel (consent UX)** — `e66263d` (feat)
3. **Task 3: ModuleRenderHost + ContentModuleView + /modules/[moduleId] page** — `68ca835` (feat)

**Plan metadata:** committed with this SUMMARY.

## AppShell insertion confirmation (LM5)
- `ModuleNavEntries` appears exactly twice in AppShell (import + the single `<ModuleNavEntries />` usage).
- All four existing nav links preserved: `href="/projects"` (×2 — wordmark + nav), `href="/team"`, `href="/inbox"`, `href="/digest"`; label text `Projects`/`Team`/`Inbox`/`Digest` intact on lines 187/198/209/220.
- Bell (`Open notifications`) and profile dropdown (`Open profile menu`) both present; none of the 7 `useEffect` blocks touched.
- (The plan's `>Projects<` literal grep returns 0 because each label sits on its own indented line; chrome preservation was instead verified via the `href=` + label-text greps above — same guarantee, different match shape.)

## Pitfall-2 decoupling confirmation (C-27)
- `createModuleHost` referenced in `ModuleRenderHost.tsx` (the boundary).
- `ContentModuleView.tsx` has ZERO runtime `@/lib/(github|inbox|projects|db|audit)` imports; its only `@/lib` import is `import type { ModuleHost } from '@/lib/modules/protocol'` (type-only — no runtime coupling). It talks to the host via `host.request` (×2).
- The module-side view holds only a `ModuleHost` reference; the API call lives entirely in the host's handler map. A future Web Worker swap re-implements only `createModuleHost` — this UI is untouched.

## No package.json modification
`code/package.json` was not touched. `"type": "module"` count = 0 (LM1). Zero new packages (LM4).

## Threat surface
Register threats mitigated as specified:
- **T-18-13** (module bypasses host boundary) — ContentModuleView holds only a type-only ModuleHost ref; no runtime `@/lib` import (grep-asserted); all data via `host.request` → scope-checked in host.ts.
- **T-18-14** (AppShell chrome regression / LM5) — single self-contained insertion; four links + bell + profile preserved; no effect touched.
- **T-18-15** (silent sensitive-scope grant) — EnableModulePanel requires an explicit toggle AND a per-scope acknowledgment for every granted sensitive scope; auto-grant limited to non-sensitive first-party (`autoGrantable`).
- **T-18-SC** (npm installs) — zero new packages.

No new security surface beyond the plan's threat register.

## Known Stubs
None. `useModuleInstalls` reads the live `GET /api/modules` route; the consent panel POSTs to the live install route; the render surface fetches live content via the host's `content.fetch` handler → the 18-03 content route. The first-party curated descriptors in `ModuleNavEntries` (labels) and `ModuleListPanel` (id/name/description/permissions) are intentional client-safe mirrors of the server registry — they drive UI labels/cards only; the server route remains the install source of truth. No placeholder data flows to a consumer as a substitute for real data.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Client-boundary decoupling from the server registry**
- **Found during:** Task 1 + Task 2.
- **Issue:** `@/lib/modules/registry` (which exports `FIRST_PARTY_MODULES`) imports server-only GitHub helpers (`withFreshToken` from `@/lib/github-app`, `encryptToken` from `@/lib/encryption`, `makeGitHubClient`). Importing it into a `'use client'` component (`ModuleNavEntries`, `ModuleListPanel`) would bundle those server modules client-side — a build/runtime hazard.
- **Fix:** `ModuleNavEntries` derives navbar labels from a tiny `FIRST_PARTY_LABELS` map; `ModuleListPanel` uses a client-safe `FIRST_PARTY_MODULES` descriptor (id/name/description/permissions only). Both mirror `registry.ts`; the server POST route stays the install source of truth. The plan's `grep -c "FIRST_PARTY_MODULES"` guard for ModuleListPanel still passes (the client-safe constant carries the same name).
- **Files modified:** `ModuleNavEntries.tsx`, `ModuleListPanel.tsx`.
- **Commits:** `9dbe882`, `e66263d`.

**2. [Rule 3 - Blocking] Paste-URL consent without a resolve-only endpoint**
- **Found during:** Task 2.
- **Issue:** The plan describes opening `EnableModulePanel` with a "resolved manifest" for a paste-URL, but 18-03's `POST /api/modules` resolves AND installs in a single trip — there is no separate manifest-resolution endpoint to pre-populate the consent rows.
- **Fix:** For paste-URL the panel surfaces the full 6-scope vocabulary for explicit grant; the server route intersects the request with the resolved `manifest.permissions` (so an undeclared scope is never persisted — T-18-10) and returns 422 `manifest_invalid` for a malformed manifest, surfaced inline. The click-through invariant (sensitive scopes require acknowledgment) holds for both first-party and paste-URL paths.
- **Files modified:** `EnableModulePanel.tsx`, `ModuleListPanel.tsx`.
- **Commit:** `e66263d`.

No other deviations. No STATE.md / ROADMAP.md / REQUIREMENTS.md edits (parallel-execution constraint).

## Issues Encountered
- **No `node_modules` in the worktree** (same as 18-01/18-02/18-03) — Claude Code linked worktrees do not copy gitignored `node_modules`. Resolved by a `code/node_modules` directory junction to the main checkout's identical-lockfile deps; `tsc`/`vitest` run via `node node_modules/.../*.{mjs,js}` directly. No packages installed; no package.json/lockfile change.

## Next Phase Readiness
- **18-05 (canonical seed + share-publicly):** the module UI surfaces (list, consent, render) are live; once the canonical repo is seeded, enabling Guides/Resources renders real content through the host boundary.
- No blockers.

## Self-Check: PASSED

All 8 created files + the 1 modified file exist on disk. All 3 task commits (`9dbe882`, `e66263d`, `68ca835`) present in git history. `tsc --noEmit` exits 0; 33/33 module lib tests pass. Guards: `ModuleNavEntries` in AppShell = 2; four nav links + bell + profile preserved; `isSensitive|autoGrantable` in ScopeConsentRow = 4; `/api/modules` in EnableModulePanel = 2; `FIRST_PARTY_MODULES` in ModuleListPanel = 5; `source_url` in ModuleListPanel = 2; `createModuleHost` in ModuleRenderHost = 4; runtime `@/lib/(github|inbox|projects|db|audit)` in ContentModuleView = 0; `host.request` in ContentModuleView = 2; `"type": "module"` count = 0. STATE.md / ROADMAP.md / REQUIREMENTS.md NOT modified.

---
*Phase: 18-pc04-module-framework*
*Completed: 2026-05-27*
