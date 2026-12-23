# Phase 18: PC-04 Module Framework + Guides + Resources — Context

**Drafted:** 2026-05-26
**Status:** PRE-FILL from V2-SCOPING-REGISTRY.md (C-26..C-31, OQ-08/09/10). Locked decisions sourced from the scoping registry; OPEN DECISIONS surfaced to operator at the plan-phase review checkpoint.
**Depends on:** Phase 17 (PC-03 Inbox — CODE-COMPLETE on `main`). Reuses `code/src/lib/inbox/issues.ts` `createIssue` + `code/src/app/api/projects/[id]/inbox/` routes for the C-28 "share publicly" admin-review flow. Also leans on Phase 10 (OAuth + `withFreshToken` + `getInstallationOctokit`), Phase 11 (RepoCache TTL + If-Modified-Since 304), Phase 12 (`commitAndPush` for canonical-repo commits).

---

<domain>

## Phase Boundary

Phase 18 lands the **first PC-04 layer**: a plugin/module framework whose first cut is **content-only modules**, plus two default content modules — **Guides** and **Resources** — sourced from a single admin-controlled canonical repo. The framework is the long-lived primitive; Guides + Resources are the proof-of-concept consumers that exercise every part of it.

The phase's hard architectural commitment (C-27) is that the **team-sync ↔ module API is a typed `postMessage` protocol from day 1**, even though v2.1.2 modules render in-context (not yet in a Web Worker). The protocol shape is locked now so the future Web Worker sandbox (v2.2.X) is a transparent transport swap, not a re-architecture. Direct runtime `import()` of module code is PROHIBITED.

Modules declare themselves via a **YAML manifest** (`module.yml`) whose style is consistent with `.team-sync.yml` (Phase 11) and inbox-item frontmatter (Phase 17), parsed with the existing `yaml` v2.9 lib (NO `gray-matter`, NO new packages per LM4). The manifest declares identity, version, requested permission scopes, navbar entry metadata, content source, entry point, and update channel.

Enabling a module follows an **OAuth-consent-screen UX** (C-30): the manifest's declared scopes surface in an "Enable Module" panel; read-only scopes auto-grant for first-party modules, while sensitive scopes (`write.*`, `ai.invoke`, `notifications.send`) require explicit click-through. Granted scopes persist per-account; the enabled module's navbar entry then renders in the global app shell (AUGMENTING the existing nav per LM5 — never replacing it).

The **"share publicly"** flow (C-28) lets a user with local Guides/Resources content request that 23 Street fold it into the canonical repo. The request becomes a PC-03 inbox item (via Phase 17's `createIssue` lib-gate) assigned to the admin (`host`-role account); admin accept commits the content to the canonical `example-org/teamsync-modules` repo via the Phase 12 `commitAndPush` substrate; admin deny closes the item with a reason.

**In scope (Phase 18 specifically):**

- **Module manifest spec + parser** (`module.yml`, YAML): `id` (namespaced slug), `version` (semver), `name`, `description`, `icon`, `module_type` (`content` only in v2.1.2), `content_source` (canonical repo + sub-path), `entry_point` (content modules: the sub-folder render root), `permissions` (scope-string array), `navbar` (label / icon / position hint `top`|`bottom` / group), `update_channel` (`stable`|`beta`|`manual`), `signature` (reserved/optional, unused in v2.1.2). Parsed + schema-validated via `yaml` v2.9 (mirrors `team-sync-yml.ts` + Phase 17 `frontmatter.ts`).
- **postMessage protocol contract** (C-27): typed request/response message envelopes (`{ v, id, type, scope, payload }`) defining the module↔host API. v2.1.2 transport = in-process `MessageChannel` / direct dispatch behind a `ModuleHost` interface; the SAME message shapes will route through `Worker.postMessage` when the sandbox lands. Contract file is the day-1 lock; transport is swappable.
- **Permission scope registry + grant model** (C-30): enumerated scope strings (`read.projects`, `read.repos`, `read.settings`, `write.repos`, `ai.invoke`, `notifications.send`), classification of sensitive-vs-auto-grant, per-account grant persistence (`ModuleInstall` collection), OAuth-consent-screen enable UX with sensitive-scope click-through.
- **Module install + registry model**: `ModuleInstall` Mongoose collection (account-scoped: `account_id`, `module_id`, `version`, `granted_scopes[]`, `source_url`, `enabled`, `installed_at`). Curated/first-party registry + paste-URL install path (marketplace discovery UI deferred per OQ-09).
- **Module content fetch + cache** (C-31): content modules lazy-fetch their canonical sub-folder via `withFreshToken` Octokit (LM8) + reuse the Phase 11 RepoCache TTL + If-Modified-Since 304 pattern (~5-10 min). Auto-flow updates (no prompt for content modules).
- **Left-navbar module entries** (LM5): enabled modules render navbar entries in the global `AppShell` (`code/src/components/AppShell.tsx`) — AUGMENTING the existing Projects / Team / Inbox / Digest entries, never replacing them. Entry routes to a module render surface.
- **Module render surface**: a host-controlled page (`/modules/[moduleId]`) that mounts the module behind the `ModuleHost` boundary and renders content-module markdown (reusing the Phase 11/12 markdown render + CodeMirror substrate where the module is content).
- **Two default content modules — Guides + Resources**: registered as first-party curated modules; content sourced from `example-org/teamsync-modules` sub-folders `guides/` and `resources/`. "Upload a new subfolder = new default module" extensibility (C-29).
- **Canonical repo first commit**: `example-org/teamsync-modules` exists but is EMPTY — Phase 18 seeds it with a `README.md`, `guides/` + `resources/` sub-folders, and a starter `module.yml` per default module (committed via the App-identity `commitAndPush` substrate).
- **"Share publicly" → PC-03 inbox flow** (C-28): user clicks "Share publicly" on local content → creates a PC-03 inbox item (Phase 17 `createIssue`) assigned to the `host` admin → admin reviews via standard inbox → accept commits to canonical repo (Phase 12 `commitAndPush`) → deny closes with reason.
- **AuditLog enum extension**: new actions for module install / enable / disable / scope-grant / content-fetch / share-publicly-request / share-publicly-accept / share-publicly-deny (additive-only, per Phase 17 LM9 pattern).
- **Manual UAT runbook** (`18-VERIFICATION.md`, `autonomous: false`): scenarios cover manifest parse, enable-with-consent, sensitive-scope click-through, navbar augmentation (LM5), content fetch + cache, Guides + Resources render, canonical-repo first commit, share-publicly round-trip (request → admin accept → canonical commit), postMessage-contract compliance.

**Out of scope (Phase 18 specifically) — deferred:**

- **Code modules** (`module_type: code`, `entry_point` bundle execution) — v2.2.X (C-26/C-31). v2.1.2 ships `content` modules only; manifest schema reserves `module_type` so code modules land without migration.
- **Web Worker sandbox runtime** — v2.2.X (C-27). The postMessage protocol is locked day-1; the actual Worker transport is the future swap. Direct runtime `import()` stays PROHIBITED.
- **Marketplace discovery UI** — v2.2.X (OQ-09). v2.1.2 = curated/first-party registry + paste-URL only.
- **Module signature verification** (`signature` field) — future (C-26). Field reserved in manifest; unused in v2.1.2.
- **Code-module semver update prompts** (notification-based, auto-allow-patch / prompt-minor-major) — v2.2.X (C-31). v2.1.2 content modules auto-flow only.
- **Third-party (non-first-party) module trust model** beyond scope-consent — v2.2.X. v2.1.2 first-party modules auto-grant read scopes; paste-URL third-party modules require explicit consent on ALL scopes.
- **Content governance specifics** (PR-only vs direct-commit policy, review SLA, content versioning, license) — deferred to 23 Street operational policy (C-29 "governance specifics deferred to plan-phase"); v2.1.2 ships the technical pipeline, not the policy.
- **Module settings / config UI per module** — v2.2.X polish; v2.1.2 modules are config-less content renderers.
- **Module uninstall data cleanup beyond disable** — v2.1.2 = disable toggle hides navbar entry + revokes scopes; full uninstall/purge is a v2.2.X polish trigger.

</domain>

<decisions>

## Implementation Decisions

### Module manifest format (Area #1 — C-26)

**🔒 LOCKED — YAML `module.yml`, schema-validated via `yaml` v2.9:**

```yaml
id: org.example.guides          # namespaced unique slug
version: 0.1.0                   # semver
name: Guides                     # display label
description: Curated how-to guides maintained by 23 Street.
icon: guides/icon.svg            # path relative to content_source root (or remote URL)
module_type: content             # 'content' only in v2.1.2; 'code' reserved for v2.2.X
content_source:
  repo: example-org/teamsync-modules
  path: guides                   # sub-folder = the module's content root
entry_point: index.md            # content modules: render-root file within path
permissions:
  - read.projects                # read-only → auto-grant for first-party
update_channel: stable           # stable | beta | manual
signature: null                  # reserved; unused in v2.1.2
navbar:
  label: Guides
  icon: guides/icon.svg
  position: top                  # top | bottom
  group: content
```

**Rationale:** Consistent with `.team-sync.yml` (Phase 11) + inbox-item frontmatter (Phase 17). Parser mirrors `code/src/lib/github/team-sync-yml.ts` + `code/src/lib/inbox/frontmatter.ts` (reuse `yaml` v2.9 `parseDocument` + `Document.errors[]`). NO `gray-matter`, NO new packages (LM4).

### Sandbox-ready postMessage protocol (Area #2 — C-27)

**🔒 LOCKED — Typed postMessage protocol contract from day 1; in-process transport now, Worker swap later:**

- Message envelope: `{ v: 1, id: string, type: 'request' | 'response' | 'event', scope: ScopeString, action: string, payload: unknown, error?: { code, message } }`.
- The host exposes a `ModuleHost` interface (`request(action, scope, payload) → Promise<response>`); the module calls it ONLY via the message protocol — never imports team-sync runtime objects directly.
- v2.1.2 transport = `MessageChannel` (`postMessage` over a same-origin port) OR a direct in-process dispatcher implementing the same envelope contract. Either way, the call site is `port.postMessage(envelope)` shaped so the future `new Worker(...).postMessage(envelope)` is a transparent swap.
- Every host-side handler validates the message `scope` against the module's granted scopes BEFORE executing (defense at the protocol boundary).

**Anti-pattern PROHIBITED:** `import { getProjects } from 'team-sync'` inside module code (same-context coupling that blocks future sandboxing). Lint/review gate enforces.

### Permission-grant UX (Area #3 — C-30)

**🔒 LOCKED — OAuth-consent-screen pattern with sensitive-scope click-through:**

- Manifest declares `permissions: [scope strings]`.
- "Enable Module" panel lists every requested scope with a human-readable description.
- **Auto-grant (first-party modules only):** read-only scopes — `read.projects`, `read.repos`, `read.settings`.
- **Explicit click-through (always):** sensitive scopes — `write.repos`, `ai.invoke`, `notifications.send`. User must individually acknowledge each.
- **Third-party / paste-URL modules:** ALL scopes require explicit consent (no auto-grant).
- Granted scopes persist per-account (`ModuleInstall.granted_scopes`). Module update that requests NEW scopes re-prompts before applying the update.
- Disable = revoke grants + hide navbar entry (data purge deferred to v2.2.X).

### Canonical repo model (Area #4 — C-29) — DISCREPANCY RESOLVED

**🔒 LOCKED (per registry C-29, more recent than ROADMAP prose) — single combined repo `example-org/teamsync-modules` with sub-folders:**

- One repo: `example-org/teamsync-modules`. Sub-folders: `guides/`, `resources/`, … (extensible).
- "Upload a new sub-folder = new default module."
- Repo EXISTS but is EMPTY (per HANDOFF.json pre-flight: "✅ `example-org/teamsync-modules` empty repo created"). Phase 18 seeds the first commit (README + sub-folders + starter `module.yml` per default module).

**⚠ DISCREPANCY (surfaced to operator below):** ROADMAP.md Phase 18 prose (lines 209, 239) still references separate `example-org/teamsync-guides` + `example-org/teamsync-resources` repos. Registry C-29 (line 128, resolved 2026-05-20) + HANDOFF.json supersede with the single-combined-repo model. Treated as canonical here; operator confirms (see OPEN DECISIONS #1).

### Update cadence (Area #5 — C-31)

**🔒 LOCKED — Mixed by module type; v2.1.2 ships content-module path only:**

- **Content modules (v2.1.2):** lazy-fetch the canonical sub-folder via `withFreshToken` Octokit (LM8) + RepoCache TTL ~5-10 min + If-Modified-Since 304 (Phase 11 pattern). Updates auto-flow (no prompt) — content is curated/trusted.
- **Code modules (v2.2.X, deferred):** notification-based + semver-aware (auto-allow patch; prompt minor/major). Manifest `update_channel` field reserved.

### Marketplace discovery (Area #6 — OQ-09)

**🔒 LOCKED — Deferred to v2.2.X; v2.1.2 = curated/first-party + paste-URL:**

- v2.1.2 install paths: (a) curated first-party registry (Guides + Resources pre-registered), (b) paste-a-repo-URL manual install.
- Discovery/browse marketplace UI deferred to v2.2.X.

### Module install scope — workspace-global, account-scoped (Area #7 — planner decision)

**🔒 LOCKED (planner discretion, per C-26 "left navbar architecture") — modules are workspace-global, enabled per-account:**

- Module navbar entries are GLOBAL (app-shell level, like Projects/Team/Inbox/Digest), NOT per-project. C-26 says "left navbar architecture" — modules live at the workspace chrome level.
- Grant persistence is per-ACCOUNT (`ModuleInstall` collection keyed by `account_id` + `module_id`), NOT per-project. A user enables Guides once; it appears in their navbar everywhere.
- Rationale: Guides/Resources are reference content, not project-scoped data. Per-account install matches the OAuth-consent mental model (you grant an app access to YOUR account).

### Admin role for share-publicly review (Area #8 — C-28)

**🔒 LOCKED — `host`-role account is the admin reviewer:**

- The Account model already has `role: 'host' | 'member'` (`code/src/models/Account.ts:28`). `host` = admin.
- "Share publicly" creates a PC-03 inbox item assigned to the `host` account via Phase 17 `createIssue`.
- The canonical repo (`example-org/teamsync-modules`) commit on accept uses the App-identity `commitAndPush` (Phase 12) — bot-attributed commit is acceptable here (system-emitted content fold-in, NOT user-authored inbox content).

</decisions>

<requirements>

## Phase Requirements — MODULE-01..MODULE-12

Defined here for the orchestrator to merge into REQUIREMENTS.md at the checkpoint. Each PLAN's `requirements:` frontmatter references these IDs.

| ID | Description |
|----|-------------|
| **MODULE-01** | Module manifest spec (`module.yml`, YAML) parsed + schema-validated via `yaml` v2.9 (reuse, NO `gray-matter`); fields: `id`, `version`, `name`, `description`, `icon`, `module_type`, `content_source`, `entry_point`, `permissions`, `update_channel`, `signature` (reserved), `navbar`. |
| **MODULE-02** | Typed postMessage protocol contract (envelope `{ v, id, type, scope, action, payload, error }`) + `ModuleHost` interface designed sandbox-ready (C-27); in-process transport in v2.1.2, Worker-swappable; direct module `import()` of team-sync runtime PROHIBITED. |
| **MODULE-03** | Permission scope registry (`read.*` auto-grant first-party; `write.*` / `ai.invoke` / `notifications.send` sensitive click-through) + per-account grant persistence. |
| **MODULE-04** | `ModuleInstall` Mongoose collection (account-scoped: `account_id`, `module_id`, `version`, `granted_scopes`, `source_url`, `enabled`, `installed_at`) + curated registry + paste-URL install path (marketplace deferred). |
| **MODULE-05** | OAuth-consent-screen Enable-Module UX: lists scopes, auto-grants read-only for first-party, requires explicit click-through for sensitive scopes, re-prompts on scope changes (C-30). |
| **MODULE-06** | Content-module fetch + cache: lazy-fetch canonical sub-folder via `withFreshToken` Octokit (LM8) + RepoCache TTL ~5-10 min + If-Modified-Since 304 (Phase 11); auto-flow updates (C-31). |
| **MODULE-07** | Left-navbar module entries rendered in global `AppShell`, AUGMENTING existing nav (LM5) — never replacing Projects/Team/Inbox/Digest. |
| **MODULE-08** | Module render surface (`/modules/[moduleId]`) mounting the module behind the `ModuleHost` boundary; content modules render markdown via the Phase 11/12 substrate. |
| **MODULE-09** | Two default content modules (Guides + Resources) registered as first-party curated; content sourced from `example-org/teamsync-modules` sub-folders `guides/` + `resources/`. |
| **MODULE-10** | Canonical repo first commit: seed empty `example-org/teamsync-modules` with README + `guides/` + `resources/` sub-folders + starter `module.yml` per default module via App-identity `commitAndPush`. |
| **MODULE-11** | "Share publicly" flow: user content → PC-03 inbox item (Phase 17 `createIssue`) assigned to `host` admin → accept commits to canonical repo (Phase 12 `commitAndPush`) → deny closes with reason (C-28). |
| **MODULE-12** | AuditLog enum extended (additive-only) with module lifecycle actions: install / enable / disable / scope-grant / content-fetch / share-publicly request / accept / deny. |

</requirements>

<carry_forward_landmines>

## Carry-Forward Landmines (verified guarded in plans)

- **LM1** — NEVER reintroduce `"type": "module"` in `code/package.json` (Phase 12 ESM revert; breaks the esbuild CJS prod bundle). Every code-touching plan asserts `grep -v '^#' code/package.json | grep -c '"type": "module"'` returns `0`.
- **LM4** — Prefer NO new npm packages. Phase 18 introduces ZERO new packages (manifest parsing reuses `yaml` v2.9; postMessage uses native browser/Node APIs; Octokit + RepoCache already present). If a planner-execute step ever feels it needs one, it STOPS and surfaces to operator (see OPEN DECISIONS).
- **LM5** — Left-navbar / app-shell additions must AUGMENT existing chrome, not replace it (Phase 11 bug #16 + Phase 17 TabBar pattern). Module navbar entries are inserted into `code/src/components/AppShell.tsx` alongside the existing Projects / Team / Inbox / Digest links; plans grep-assert those four strings still present.
- **LM8** — Every Octokit call wraps `withFreshToken` (`code/src/lib/github-app.ts`); the App-identity path uses `getInstallationOctokit`. Module content fetch + canonical-repo commit both follow this. Plans assert zero bare `new Octokit(` in route handlers (lib-gate per Phase 17 §S1).
- **Build gate** — every code plan keeps `npm run build:server` (esbuild CJS) + `npx tsc --noEmit` green.

</carry_forward_landmines>

<open_decisions_for_operator>

## OPEN DECISIONS FOR OPERATOR (surface at plan-phase review checkpoint)

The planner made the following assumptions to keep planning moving. Each is a gray area where the source artifacts were silent or contradictory. Operator confirms or overrides before execution.

### OD-1 — Canonical repo model: single combined repo (RESOLVING A DISCREPANCY)

**Assumption taken:** Single combined repo `example-org/teamsync-modules` with `guides/` + `resources/` sub-folders, per registry C-29 (line 128, resolved 2026-05-20) + HANDOFF.json pre-flight ("empty repo created").

**Conflict:** ROADMAP.md Phase 18 prose (lines 209, 239) still names separate `example-org/teamsync-guides` + `example-org/teamsync-resources` repos. Registry C-29 is more recent and explicitly supersedes. Planner treated single-repo as canonical.

**Operator action:** Confirm single-combined-repo (recommended) OR direct planner to separate repos (would require creating two new repos + re-pathing `content_source`).

### OD-2 — postMessage transport for v2.1.2 (MessageChannel vs direct dispatcher)

**Assumption taken:** v2.1.2 uses a same-origin `MessageChannel` port (`port.postMessage(envelope)`) so the call site is byte-identical to the future `Worker.postMessage`. A simpler synchronous in-process dispatcher implementing the same envelope contract is the fallback if `MessageChannel` async-round-trips complicate SSR.

**Why open:** C-27 locks the protocol SHAPE but leaves the v2.1.2 transport to plan-phase. Both satisfy "transparent Worker swap later." MessageChannel is the higher-fidelity rehearsal; the dispatcher is lower-risk for SSR.

**Operator action:** Accept planner's "MessageChannel preferred, dispatcher fallback" (recommended) OR mandate one.

### OD-3 — Module install scope: workspace-global, per-account (vs per-project)

**Assumption taken:** Modules are workspace-global (navbar at app-shell level) and enabled per-ACCOUNT (`ModuleInstall` keyed by `account_id`). A user enables Guides once; it shows in their navbar everywhere.

**Why open:** C-26 says "left navbar architecture" (implies global chrome). Phase 17's per-project inbox precedent could suggest per-project, but Guides/Resources are reference content, not project data. Planner chose account-global.

**Operator action:** Confirm account-global (recommended) OR direct per-project module enablement (changes the model + navbar location).

### OD-4 — Admin reviewer identity for share-publicly

**Assumption taken:** The `host`-role Account (`code/src/models/Account.ts:28` `role: 'host' | 'member'`) is the admin reviewer. Share-publicly inbox items are assigned to the `host` account.

**Why open:** C-28 says "assigned to admin role" but team-sync has no explicit "admin" — `host` is the closest existing role. If there are multiple `host` accounts, the assignment target needs a tiebreak (planner assumes: assign to all `host` accounts, or the project's `created_by` if `host`).

**Operator action:** Confirm `host` = admin (recommended) AND specify multi-host tiebreak (assume: first/all hosts).

### OD-5 — Canonical-repo commit identity (App-bot vs user OAuth)

**Assumption taken:** The accept-and-commit-to-canonical-repo step uses the App-identity (`getInstallationOctokit` / bot-attributed `commitAndPush`), since it's a system-mediated content fold-in (the admin approved; team-sync commits on the org's behalf). Contrast Phase 17, where user-authored Issues use user OAuth.

**Why open:** C-28 says "team-sync commits the content" without specifying identity. App-bot keeps the canonical repo's history clean + works even if the reviewing admin lacks direct write to `teamsync-modules`.

**Operator action:** Confirm App-bot commit (recommended) OR require the admin's user OAuth.

### OD-6 — Seeding the empty canonical repo: scope of the first commit

**Assumption taken:** Phase 18 seeds `example-org/teamsync-modules` with: `README.md`, `guides/` (with `module.yml` + `index.md` starter), `resources/` (with `module.yml` + `index.md` starter). This is enough for the two default modules to render real content in UAT.

**Why open:** "Repo created but empty" — the actual starter CONTENT (real guides/resources prose) is a 23 Street content-authoring task, not a code task. Planner seeds minimal placeholder content so the framework is demonstrably functional; real content fill-in is a 23 Street operational follow-up.

**Operator action:** Confirm minimal-placeholder seed (recommended) OR provide real starter content to commit.

### OD-7 — Scope string vocabulary (final enumeration)

**Assumption taken:** v2.1.2 scope registry = `read.projects`, `read.repos`, `read.settings` (auto-grant first-party) + `write.repos`, `ai.invoke`, `notifications.send` (sensitive). `ai.invoke` + `notifications.send` are reserved-but-unconsumed in v2.1.2 (no content module needs them yet) — declared so the registry is complete day-1.

**Why open:** C-30 lists examples, not a closed set. Planner enumerated a minimal-but-complete set. `ai.invoke` ties to the deferred Anthropic API (C-25/C-36).

**Operator action:** Confirm the six-scope vocabulary OR amend the enumeration.

</open_decisions_for_operator>

<deferred_for_followup>

## Deferred for v2.2.X follow-up todos

To be filed as triggered todos after Phase 18 ships:

- Code modules (`module_type: code`) + bundle execution + Web Worker sandbox runtime (C-26/C-27)
- Marketplace discovery / browse UI (OQ-09)
- Module signature verification (C-26 `signature` field)
- Code-module semver update prompts (C-31)
- Third-party module trust model beyond scope-consent
- Content governance policy: PR-only vs direct-commit, review SLA, content versioning, license (C-29)
- Per-module settings/config UI
- Full module uninstall + data purge (beyond disable)
- Real Guides + Resources content authoring (23 Street operational task, not code)

</deferred_for_followup>

---

## References

- V2-SCOPING-REGISTRY.md: C-26 (manifest), C-27 (sandbox-ready postMessage), C-28 (share-publicly cross-PC), C-29 (single canonical repo), C-30 (permission UX), C-31 (update cadence); OQ-08 (manifest schema), OQ-09 (marketplace deferred), OQ-10 (update cadence → C-31)
- ROADMAP.md: Phase 18 entry (v2.1.2, depends on Phase 17) — NOTE prose-vs-registry repo discrepancy (OD-1)
- HANDOFF.json: `example-org/teamsync-modules` empty repo pre-created
- Phase 17 reuse: `code/src/lib/inbox/issues.ts` `createIssue`, `code/src/app/api/projects/[id]/inbox/` routes
- Phase 11 patterns: RepoCache TTL, If-Modified-Since 304
- Phase 12 patterns: `commitAndPush` (App-identity), markdown render substrate
- Phase 10 patterns: `withFreshToken`, `getInstallationOctokit`, AuditLog enum extension
