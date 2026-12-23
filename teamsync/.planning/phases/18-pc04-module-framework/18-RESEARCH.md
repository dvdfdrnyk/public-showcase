# Phase 18: PC-04 Module Framework + Guides + Resources — Research

**Researched:** 2026-05-26
**Domain:** Plugin/module framework (manifest spec + sandbox-ready postMessage protocol + permission-grant UX + admin-controlled content repos) on top of the Phase 10/11/12/17 substrates.
**Confidence:** HIGH for shipped substrates (Phase 10 `withFreshToken`/`getInstallationOctokit`, Phase 11 RepoCache, Phase 12 `commitAndPush`, Phase 17 `createIssue` lib-gate + `frontmatter.ts`); HIGH for YAML reuse (`yaml` v2.9 confirmed in `code/package.json:56`, no `gray-matter`); HIGH for the postMessage protocol design (native browser/Node APIs, no library); MEDIUM for some UX details deliberately left to plan-phase per CONTEXT OPEN DECISIONS.

---

## RESEARCH COMPLETE (RESOLVED 2026-05-26 in plans 18-01 / 18-02 / 18-03 / 18-04 / 18-05)

## Summary

Phase 18 sits on top of FOUR shipped substrates and introduces almost no greenfield infrastructure. The module framework is mostly composition:

- **Manifest parsing** reuses the exact pattern Phase 17 just landed (`code/src/lib/inbox/frontmatter.ts` `parseFrontmatter` + the `yaml` v2.9 `parseDocument` approach in `code/src/lib/github/team-sync-yml.ts`). No `gray-matter`, no new package (LM4).
- **postMessage protocol** uses native `MessageChannel` / `postMessage` — zero dependencies. The contract is a TypeScript type file + a thin `ModuleHost` dispatcher.
- **Content fetch + cache** reuses the Phase 11 RepoCache TTL + If-Modified-Since 304 pattern, wrapped in `withFreshToken` (LM8).
- **Canonical-repo commit** reuses Phase 12 `commitAndPush` (App-identity via `getInstallationOctokit`).
- **Share-publicly** reuses Phase 17 `createIssue` (`code/src/lib/inbox/issues.ts:176`) + the existing inbox routes — the inbox IS the cross-team-request primitive (C-28 confirmed).
- **Navbar entries** AUGMENT `code/src/components/AppShell.tsx` (the global top nav with Projects / Team / Inbox / Digest) — LM5 augment-not-replace.

**Primary risk surfaces:** (1) introducing the `ModuleHost` boundary cleanly so the future Worker swap is real, not theater (mitigated by routing ALL module calls through one `port.postMessage` site); (2) keeping the manifest parser additive over the existing `yaml` usage (no new lib); (3) the global navbar augmentation in `AppShell.tsx` (a client component with auth/polling logic — must not disturb existing effects); (4) scope-enforcement at the protocol boundary (every message validated against granted scopes BEFORE execution).

**Primary recommendation:** Build Phase 18 as **6 plans** in 5 waves following the locked Phase 17 plan style:
- **18-01 (Wave 1):** Schema + manifest parser + scope registry + postMessage protocol contract + AuditLog enum extension (the day-1 contracts everything else builds against).
- **18-02 (Wave 2):** `ModuleInstall` model + module registry/install lib-gate + content-fetch-and-cache lib (`withFreshToken` + RepoCache).
- **18-03 (Wave 3):** API routes (install / enable / disable / list / module-content fetch / share-publicly create) — lib-gate enforced, all behind `ModuleHost` scope checks.
- **18-04 (Wave 4):** UI — Enable-Module consent screen, navbar augmentation in `AppShell`, module render surface (`/modules/[moduleId]`), Guides + Resources first-party registration.
- **18-05 (Wave 4, parallel):** Canonical-repo first-commit seeding (App-identity `commitAndPush`) + share-publicly admin accept/deny flow wiring.
- **18-06 (Wave 5):** Manual UAT runbook `18-VERIFICATION.md` (`autonomous: false`).

---

<user_constraints>

## User Constraints (from 18-CONTEXT.md)

### Locked Decisions

8 areas locked from V2-SCOPING-REGISTRY (C-26..C-31) + 2 planner-discretion locks:

- **Area #1 (C-26) — Manifest:** YAML `module.yml`; fields `id`/`version`/`name`/`description`/`icon`/`module_type`/`content_source`/`entry_point`/`permissions`/`update_channel`/`signature`(reserved)/`navbar`. Parsed via `yaml` v2.9 (reuse; NO `gray-matter`).
- **Area #2 (C-27) — postMessage:** Typed envelope `{ v, id, type, scope, action, payload, error }` + `ModuleHost` interface; day-1 sandbox-ready; in-process transport now, Worker swap later; direct `import()` PROHIBITED.
- **Area #3 (C-30) — Permission UX:** OAuth-consent-screen; read.* auto-grant first-party; write.* / ai.invoke / notifications.send sensitive click-through; re-prompt on scope change.
- **Area #4 (C-29) — Canonical repo:** Single combined `example-org/teamsync-modules` with `guides/` + `resources/` sub-folders (DISCREPANCY vs ROADMAP prose — see OD-1; registry canonical).
- **Area #5 (C-31) — Update cadence:** Content modules lazy-fetch + RepoCache TTL ~5-10 min + auto-flow; code modules deferred to v2.2.X.
- **Area #6 (OQ-09) — Marketplace:** Deferred; v2.1.2 = curated first-party + paste-URL.
- **Area #7 (planner) — Install scope:** Workspace-global navbar, per-account grant (`ModuleInstall` keyed by `account_id`).
- **Area #8 (C-28) — Admin reviewer:** `host`-role account; share-publicly → PC-03 inbox item → accept commits to canonical repo.

### Claude's Discretion (resolved in plans, listed in CONTEXT OPEN DECISIONS)

- OD-2 postMessage transport (MessageChannel preferred, dispatcher fallback) — 18-01
- OD-5 canonical-repo commit identity (App-bot) — 18-05
- OD-6 seed scope (minimal placeholder) — 18-05
- OD-7 scope vocabulary (6 scopes) — 18-01

### Deferred Ideas (OUT OF SCOPE)

Code modules, Web Worker runtime, marketplace UI, signature verification, semver update prompts, third-party trust model, content governance policy, per-module config UI, full uninstall purge, real content authoring. (Verbatim in CONTEXT `<deferred_for_followup>`.)

</user_constraints>

---

<phase_requirements>

## Phase Requirements — MODULE-01..12 mapped to research

| ID | Description | Research Support |
|----|-------------|------------------|
| **MODULE-01** | Module manifest YAML parse + validate | Q1 (reuse `yaml` v2.9 + Phase 17 `frontmatter.ts` pattern; NO `gray-matter`) |
| **MODULE-02** | postMessage protocol + `ModuleHost` (sandbox-ready) | Q2 (native `MessageChannel`; envelope contract; transport-swap design) |
| **MODULE-03** | Scope registry + grant model | Q3 (enumerated scopes; sensitive-vs-auto classification) |
| **MODULE-04** | `ModuleInstall` model + registry + paste-URL | Q4 (Mongoose model mirrors `RepoCache`/`Project` patterns; account-scoped) |
| **MODULE-05** | OAuth-consent Enable-Module UX | Q3 + Q7 (consent screen; sensitive click-through; re-prompt on scope delta) |
| **MODULE-06** | Content fetch + cache + auto-flow | Q5 (RepoCache TTL + If-Modified-Since 304 + `withFreshToken` LM8) |
| **MODULE-07** | Navbar entries augment `AppShell` (LM5) | Q6 (`AppShell.tsx` nav insertion point; preserve existing 4 links) |
| **MODULE-08** | Module render surface `/modules/[moduleId]` | Q6 + Q8 (App Router page; markdown render reuse) |
| **MODULE-09** | Guides + Resources first-party modules | Q4 + Q9 (curated registry entries; `content_source` sub-paths) |
| **MODULE-10** | Canonical repo first commit (seed) | Q10 (App-identity `commitAndPush`; `getInstallationOctokit`) |
| **MODULE-11** | Share-publicly → PC-03 inbox → accept/deny | Q11 (reuse Phase 17 `createIssue` + inbox routes; `host` admin) |
| **MODULE-12** | AuditLog enum extension (additive) | Q12 (Phase 17 LM9 append-only pattern) |

</phase_requirements>

---

## Project Constraints (from STATE.md + code state)

1. **No `"type": "module"` in `code/package.json`** — verified 2026-05-26 (`grep "type":` returns only `@octokit` + `yaml` lines, NO module type). Phase 18 MUST NOT introduce it (LM1).
2. **AWS Tier-0 deploy** — manual `docker push` ECR `:latest`; App Runner auto-deploys. UAT runbook references this path (LM2 carries forward as deploy context).
3. **Zero new packages** — `yaml` v2.9 (`code/package.json:56`) + `@octokit/rest` v22 (`:34`) cover manifest + Octokit; postMessage is native. No `gray-matter`, no sandbox lib (LM4).
4. **AuditLog enum is at 41 values** (Phase 17 took it from 35 → 41). Phase 18 appends ~8 → ~49. Append-only (LM9 pattern).
5. **Phase 17 lib-gate is on `main`** — `code/src/lib/inbox/issues.ts` `createIssue` (line 176), `getIssue` (234), `listIssues` (271), `updateIssue` (314) all confirmed. The inbox API routes (`code/src/app/api/projects/[id]/inbox/route.ts` + `[issueNumber]/route.ts` + `context-files/` + `sub-issues/`) all exist.
6. **`AppShell.tsx` is the global nav** — `code/src/components/AppShell.tsx` lines 166-348 render the top nav (`team-sync` brand + Projects / Team / Inbox / Digest links + bell + profile). It's a `'use client'` component with auth/SSE/polling effects. Module navbar entries insert into the link cluster at lines 176-221 (LM5 — augment, don't disturb existing links/effects).
7. **`example-org/teamsync-modules` exists but is empty** (HANDOFF.json pre-flight). Phase 18 seeds the first commit.

---

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| Manifest parse/validate | Lib utility (`code/src/lib/modules/manifest.ts`) | — | Pure function; reuses `yaml` v2.9 + Phase 17 `frontmatter.ts` parse helpers. |
| postMessage protocol + `ModuleHost` | Lib utility (`code/src/lib/modules/protocol.ts` + `host.ts`) | Browser | Contract is a pure type file; `ModuleHost` dispatcher runs browser-side (transport) + validates scopes. |
| Scope registry + classification | Lib utility (`code/src/lib/modules/scopes.ts`) | — | Pure data + helpers (`isSensitive`, `isAutoGrant`). |
| `ModuleInstall` persistence | Database (Mongoose) | — | New collection; account-scoped grants. |
| Module install/enable/disable | API / Backend (route handlers) | Database | `withAuth`-wrapped routes → `code/src/lib/modules/*` lib-gate → Mongo. |
| Content-module fetch + cache | API / Backend | Database (RepoCache) | Server-side Octokit (`withFreshToken`, LM8) + RepoCache TTL; token never leaves server. |
| Canonical-repo commit (seed + accept) | API / Backend | GitHub REST | App-identity `getInstallationOctokit` + `commitAndPush` (Phase 12). |
| Share-publicly request | API / Backend | Phase 17 inbox lib | Reuses `createIssue` (`code/src/lib/inbox/issues.ts`). |
| Enable-Module consent screen | Browser (React) | — | New UI surface; consent UX. |
| Navbar module entries | Browser (React) | — | Augment `AppShell.tsx` global nav (LM5). |
| Module render surface | Frontend Server (App Router page) | Browser | `/modules/[moduleId]` SSR shell + client `ModuleHost` mount. |
| Audit emission | API / Backend (`recordAudit`) | — | Reuses `code/src/lib/audit.ts` lib-gate. |

---

## Standard Stack

### Core (all already installed — zero new packages)

| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| `yaml` | `2.9.0` | `module.yml` parse + validate (`parseDocument` + `Document.errors[]`) | Already in repo (`code/package.json:56`); used by `team-sync-yml.ts` + Phase 17 `frontmatter.ts`. NOT `gray-matter`. [VERIFIED package.json] |
| `@octokit/rest` | `22.0.1` | Canonical repo content fetch + commit | Already in repo (`:34`); centralized via `code/src/lib/github/client.ts` + `write.ts`. [VERIFIED package.json] |
| `mongoose` | `9.3.0` | `ModuleInstall` collection ODM | Already in repo. [VERIFIED 17-RESEARCH] |
| `zod` | `3.23.8` | Route payload + manifest-shape validation | Already in repo; Phase 12/17 routes use it. [VERIFIED 17-RESEARCH] |
| native `MessageChannel` / `postMessage` | — | postMessage protocol transport | Browser + Node native (no dependency). [CITED: MDN MessageChannel] |
| `@uiw/react-codemirror` + `@codemirror/lang-markdown` | 4.25.x / 6.2.0 | Content-module markdown render (where applicable) | Already in repo (Phase 11/12). [VERIFIED 17-RESEARCH] |

### Alternatives Considered

| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| `yaml` v2.9 for manifest | `gray-matter` v4.0.3 | New dependency, violates LM4. Phase 17 already settled on `yaml` v2. **Recommend `yaml` v2.9.** |
| native postMessage | `comlink` / `postmate` | Both wrap postMessage with RPC ergonomics. BUT: new dependency (LM4), and the hand-rolled `ModuleHost` envelope is ~80 lines + gives full control of scope-enforcement at the boundary. `comlink` would actually obscure the scope-check seam. **Recommend native + thin `ModuleHost`.** [CITED: comlink README; LM4] |
| `ModuleInstall` Mongo collection | Field on `Account` doc | Modules are a 0-N relationship per account; a sub-array on Account bloats the hot auth-path doc. Separate collection mirrors `RepoCache` precedent. **Recommend collection.** [ASSUMED] |
| MessageChannel transport | Synchronous in-process dispatcher | MessageChannel is the higher-fidelity Worker rehearsal (async round-trip = what a real Worker does). Dispatcher is lower-risk for SSR. **Recommend MessageChannel preferred, dispatcher fallback (OD-2).** |

**Installation:**
```bash
# NO new packages required. All deps already in code/package.json.
# Verify: grep -E '"yaml"|"@octokit/rest"' code/package.json   # both present
# Verify NO gray-matter: grep '"gray-matter"' code/package.json # empty
```

---

## Package Legitimacy Audit

> Phase 18 installs **zero new external packages**. Manifest parsing reuses `yaml` v2.9; the postMessage protocol uses native browser/Node APIs; Octokit + RepoCache + Mongoose + zod are all already present and production-proven through Phases 10-17. slopcheck is a no-op.

| Package | Registry | Age | Downloads | Source Repo | Disposition |
|---------|----------|-----|-----------|-------------|-------------|
| (none) | — | — | — | — | Phase 18 adds no new packages |

**Packages flagged as suspicious:** none
**Packages removed:** none

---

## Architecture Patterns

### System Architecture Diagram

```
                  ┌─────────────────────────────────────────────────┐
                  │ Browser (React client)                           │
                  │                                                  │
                  │  AppShell nav (AUGMENTED — LM5)                  │
                  │   Projects | Team | Inbox | Digest | [Guides]    │
                  │                              | [Resources]       │
                  │                                                  │
                  │  /modules/[moduleId] render surface              │
                  │     ↓ mounts module behind ModuleHost            │
                  │  ┌──────────────────────────────────────────┐   │
                  │  │ ModuleHost (protocol boundary)            │   │
                  │  │  module → port.postMessage(envelope)      │   │
                  │  │  host validates envelope.scope vs grants  │   │
                  │  │  → routes to /api/modules/* fetch         │   │
                  │  └──────────────────────────────────────────┘   │
                  │                                                  │
                  │  Enable-Module consent screen (OAuth-style)      │
                  └───────────────────────┬──────────────────────────┘
                                          │ fetch
                                          ▼
       ┌──────────────────────────────────────────────────────────────┐
       │ Next.js App Router — API routes (withAuth-protected)          │
       │                                                                │
       │  /api/modules                GET (list installs) POST (install)│
       │  /api/modules/[id]           PATCH (enable/disable/grant)       │
       │  /api/modules/[id]/content   GET (fetch+cache canonical subdir) │
       │  /api/modules/share          POST (share-publicly → inbox)      │
       │  /api/modules/share/[n]/...  POST (admin accept → canonical commit)│
       │                                                                │
       │  All routes → code/src/lib/modules/* lib-gate (scope-checked)  │
       └──────────────┬───────────────────────────────────────────────┘
                      ▼
       ┌──────────────────────────────────────────────────────────────┐
       │ code/src/lib/modules/ (NEW lib gate)                          │
       │  - manifest.ts   (yaml v2.9 parse + validate)                 │
       │  - protocol.ts   (envelope types + ModuleHost interface)      │
       │  - host.ts       (dispatcher + scope enforcement)             │
       │  - scopes.ts     (registry + isSensitive/isAutoGrant)         │
       │  - registry.ts   (first-party curated + paste-URL install)    │
       │  - content.ts    (fetch canonical subdir + RepoCache + 304)   │
       │  - install.ts    (ModuleInstall CRUD + grant persistence)     │
       │  - share.ts      (share-publicly → createIssue; accept commit)│
       │                                                                │
       │  reuses code/src/lib/inbox/issues.ts (createIssue)            │
       │  reuses code/src/lib/github/write.ts (commitAndPush)          │
       │  reuses code/src/lib/github-app.ts (withFreshToken,           │
       │         getInstallationOctokit)                                │
       │  reuses code/src/lib/github/cache.ts (RepoCache pattern)      │
       └──────────────┬───────────────────────────────────────────────┘
              ┌────────┴────────┐
              ▼                 ▼
       ┌──────────────┐  ┌────────────────────────────────┐
       │ MongoDB       │  │ GitHub REST API                  │
       │ - ModuleInstall│ │ - GET /repos/.../contents/{path} │
       │   (per-account)│ │   (Guides/Resources sub-folders) │
       │ - RepoCache    │ │ - PUT /repos/.../contents/{path} │
       │   (content TTL)│ │   (canonical commit via App)     │
       │ - AuditLog     │ │ - POST /repos/.../issues         │
       │   (+8 actions) │ │   (share-publicly via Phase 17)  │
       └──────────────┘  └────────────────────────────────┘
```

### Recommended Project Structure

```
code/src/
├── lib/
│   ├── modules/                       # NEW lib-gate
│   │   ├── manifest.ts                # yaml v2.9 parse + zod validate
│   │   ├── manifest.test.ts
│   │   ├── protocol.ts                # envelope types + ModuleHost interface (CONTRACT)
│   │   ├── host.ts                    # dispatcher + scope enforcement
│   │   ├── host.test.ts
│   │   ├── scopes.ts                  # scope registry + classification
│   │   ├── scopes.test.ts
│   │   ├── registry.ts                # first-party curated + paste-URL resolve
│   │   ├── content.ts                 # fetch canonical subdir + RepoCache + 304
│   │   ├── content.test.ts
│   │   ├── install.ts                 # ModuleInstall CRUD + grant
│   │   ├── install.test.ts
│   │   └── share.ts                   # share-publicly → createIssue; accept → commitAndPush
│   ├── inbox/issues.ts                # (Phase 17 — reused unchanged: createIssue)
│   └── github/write.ts                # (Phase 12 — reused: commitAndPush)
├── models/
│   ├── ModuleInstall.ts               # NEW collection (account-scoped grants)
│   └── AuditLog.ts                    # MODIFY: +8 module actions
├── app/
│   ├── api/modules/
│   │   ├── route.ts                   # GET list / POST install
│   │   ├── [moduleId]/
│   │   │   ├── route.ts               # PATCH enable/disable/grant
│   │   │   └── content/route.ts       # GET fetch+cache canonical subdir
│   │   └── share/
│   │       ├── route.ts               # POST share-publicly → inbox
│   │       └── [inboxNumber]/route.ts # POST admin accept → canonical commit
│   └── modules/
│       └── [moduleId]/page.tsx        # NEW render surface
├── components/
│   ├── AppShell.tsx                   # MODIFY: augment nav with module entries (LM5)
│   └── modules/                       # NEW component family
│       ├── ModuleNavEntries.tsx       # NEW (navbar entries from enabled installs)
│       ├── EnableModulePanel.tsx      # NEW (OAuth-consent screen)
│       ├── ScopeConsentRow.tsx        # NEW (per-scope grant row, sensitive click-through)
│       ├── ModuleRenderHost.tsx       # NEW (mounts module behind ModuleHost)
│       ├── ContentModuleView.tsx      # NEW (renders content-module markdown)
│       ├── ModuleListPanel.tsx        # NEW (curated registry + paste-URL install UI)
│       └── SharePubliclyButton.tsx    # NEW (triggers share-publicly inbox flow)
└── hooks/
    └── useModuleInstalls.ts           # NEW (per-account enabled modules)
```

### Pattern 1: Manifest parsing (mirrors Phase 17 `frontmatter.ts` + `team-sync-yml.ts`)

**What:** `module.yml` parsed via `yaml` v2.9 `parseDocument` → `Document.errors[]` → JS object → zod-validated against the manifest schema. Pure function in `lib/modules/manifest.ts`.

**When:** Module install (paste-URL fetches `module.yml` from the repo root/subdir; first-party registry embeds it).

**Source pattern:** `code/src/lib/inbox/frontmatter.ts` (Phase 17) + `code/src/lib/github/team-sync-yml.ts` (Phase 11). Both use `import YAML from 'yaml'`. The manifest validator returns `{ manifest: ModuleManifest | null, errors: ParseError[] }` (same shape as Phase 17's parse result).

### Pattern 2: postMessage protocol contract (C-27 — the day-1 lock)

**What:** A pure TypeScript contract (`protocol.ts`) + a thin `ModuleHost` dispatcher (`host.ts`). The contract is transport-agnostic; the dispatcher is the swappable transport.

```typescript
// code/src/lib/modules/protocol.ts — the CONTRACT (no transport, no library)
export interface ModuleMessage<P = unknown> {
  v: 1;                                  // protocol version
  id: string;                            // correlation id
  type: 'request' | 'response' | 'event';
  scope: ScopeString;                    // required scope for this action
  action: string;                        // e.g. 'projects.list'
  payload: P;
  error?: { code: string; message: string };
}

export interface ModuleHost {
  // The ONLY way a module talks to team-sync. Future Worker swap reimplements
  // this behind the SAME envelope — module code never changes.
  request<R = unknown>(action: string, scope: ScopeString, payload?: unknown): Promise<R>;
}
```

```typescript
// code/src/lib/modules/host.ts — the v2.1.2 transport (MessageChannel; Worker-swappable)
// Host side validates scope BEFORE executing — the security seam.
function handleEnvelope(env: ModuleMessage, grantedScopes: ScopeString[]): void {
  if (!grantedScopes.includes(env.scope)) {
    port.postMessage({ ...env, type: 'response', error: { code: 'scope_denied', message: env.scope } });
    return;
  }
  // route env.action to the appropriate /api/modules/* call …
}
```

**Anti-pattern PROHIBITED:** module imports a team-sync runtime symbol directly. Review/lint gate: module code must never `import` from `@/lib/*`; it only holds a `ModuleHost` reference.

### Pattern 3: Content fetch + cache (Phase 11 RepoCache + 304 + LM8 `withFreshToken`)

**What:** Content module fetches its canonical sub-folder (`example-org/teamsync-modules/guides`) via `GET /repos/{owner}/{repo}/contents/{path}` wrapped in `withFreshToken`, cached in RepoCache-shaped rows with `expires_at` TTL (~5-10 min) + If-Modified-Since 304 (free against rate limit).

**Source pattern:** `code/src/lib/github/cache.ts` (`getOrFetchTree`) + `code/src/lib/inbox/notifications.ts` (Phase 17's 304-aware cache). LM8: every Octokit call wraps `withFreshToken(account, async (token) => …)`.

### Pattern 4: Canonical-repo commit (Phase 12 `commitAndPush`, App-identity)

**What:** Seeding the empty repo + the share-publicly accept-commit both use `commitAndPush` (`code/src/lib/github/write.ts:164`) with the App-installation Octokit (`getInstallationOctokit`, `code/src/lib/github-app.ts:417`) — bot-attributed (OD-5).

### Pattern 5: Share-publicly → PC-03 inbox (Phase 17 reuse, C-28)

**What:** `SharePubliclyButton` → `POST /api/modules/share` → `lib/modules/share.ts` calls `createIssue` (`code/src/lib/inbox/issues.ts:176`) with title `"Share publicly: <content>"`, body describing the content + target sub-folder, assignee = `host` account. Admin reviews via the standard Phase 17 inbox. On accept → `POST /api/modules/share/[inboxNumber]/accept` → `commitAndPush` to canonical repo + close issue. On deny → close issue with reason.

**Source:** `createIssue` signature (`issues.ts:176`): `BaseArgs & { title, body, frontmatter?, labels?, assignees? } → CreateIssueResult { issue_number, html_url, node_id, id }`. Confirmed reusable as-is.

### Pattern 6: Navbar augmentation (LM5)

**What:** `code/src/components/AppShell.tsx` renders the global nav (lines 166-348). Module entries insert as additional `<Link>` elements in the cluster at lines 176-221, AFTER the existing Projects / Team / Inbox / Digest links, sourced from a new `<ModuleNavEntries />` client component that reads enabled installs via `useModuleInstalls`. The existing four links + bell + profile dropdown + all auth/SSE/polling effects remain UNTOUCHED.

**LM5 guard:** plans grep-assert the strings `Projects`, `Team`, `Inbox`, `Digest` still present in `AppShell.tsx` after modification.

### Anti-Patterns to Avoid

- **Direct module `import()` of team-sync runtime** — C-27 PROHIBITED. All module↔host comms via the `ModuleHost` envelope. (The whole point of sandbox-readiness.)
- **Direct Octokit calls in route handlers** — lib-gate per Phase 17 §S1. All GitHub access via `code/src/lib/modules/*` or reused `lib/inbox` / `lib/github`.
- **Replacing the `AppShell` nav** — LM5. Augment only.
- **Storing canonical content in Mongo as source of truth** — the repo is canonical; Mongo (RepoCache) is read-cache only.
- **Re-introducing `"type": "module"`** — LM1. Breaks esbuild CJS prod build.
- **Adding `gray-matter` / `comlink` / a sandbox lib** — LM4. Reuse `yaml` v2.9 + native postMessage.
- **Skipping scope validation at the protocol boundary** — every envelope checked against granted scopes BEFORE execution (the security seam).
- **User-OAuth for canonical commit** — OD-5: App-identity bot commit keeps history clean + works regardless of reviewer's direct write access.

---

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| YAML manifest parse | Regex frontmatter parser | `yaml` v2.9 `parseDocument` + `Document.errors[]` (reuse Phase 17 `frontmatter.ts`) | Already in repo; structured error API. [VERIFIED package.json:56] |
| Module↔host RPC | Custom event-bus + ad-hoc message shapes | Single typed `ModuleMessage` envelope + `ModuleHost.request()` | One shape = one scope-check seam = transparent Worker swap. |
| Content fetch caching | Fresh Octokit call per render | RepoCache TTL + If-Modified-Since 304 (Phase 11) | 304 doesn't count against rate limit; Phase 11 substrate exists. |
| Canonical commit | Raw `PUT /contents` HTTP | `commitAndPush` (Phase 12) | Handles base64, sha, conflict (RemoteDivergedError), audit. [VERIFIED write.ts:164] |
| Cross-team content request | New notification type | Phase 17 `createIssue` inbox item (C-28) | Inbox IS the request primitive; admin gets native GitHub notification + team-sync surface. [VERIFIED issues.ts:176] |
| OAuth token refresh on Octokit calls | Manual token refresh | `withFreshToken` (Phase 10) | LM8; auto-refreshes expired OAuth. [VERIFIED github-app.ts:338] |
| App-identity for system commits | New App-auth flow | `getInstallationOctokit` (Phase 10) | [VERIFIED github-app.ts:417] |

**Key insight:** Phase 18 is overwhelmingly composition. The ONLY genuinely-new primitive is the postMessage protocol boundary (`protocol.ts` + `host.ts`), and even that is native-API + ~150 lines. Everything else reuses Phase 10/11/12/17 substrates. C-27's "design for sandbox day-1" is satisfied by funneling ALL module comms through one envelope + one scope-check seam.

---

## Common Pitfalls

### Pitfall 1: Re-introducing `"type": "module"` to `code/package.json` (LM1)

**What goes wrong:** esbuild prod build (`npm run build:server`) breaks; App Runner image fails to boot.
**How to avoid:** No package.json `"type"` edits in any Phase 18 plan. Grep-assert `grep -v '^#' code/package.json | grep -c '"type": "module"'` returns `0`.
**Warning signs:** `ERR_REQUIRE_ESM` / `Cannot use import statement outside a module` on `npm run build:server`.

### Pitfall 2: postMessage protocol becomes "theater" (not actually sandbox-ready)

**What goes wrong:** The team builds a `ModuleHost` but module code ALSO imports `@/lib/projects` directly "just for now" — defeating C-27. When the Worker sandbox lands in v2.2.X, those direct imports break and need a rewrite.
**Why it happens:** In-process transport makes direct imports "work," so the discipline slips.
**How to avoid:** Module code (the content-module renderer + any future code module) NEVER imports from `@/lib/*`. It receives a `ModuleHost` and calls `host.request(...)`. Review/lint gate: assert no `@/lib` import inside `components/modules/ContentModuleView.tsx` (the module-side code).
**Warning signs:** Grep finds `from '@/lib/` inside module-side render components.

### Pitfall 3: Disturbing `AppShell` auth/polling effects when augmenting nav (LM5)

**What goes wrong:** Inserting module nav entries inline in `AppShell` accidentally reorders/breaks the existing `useEffect` chain (auth re-verify, SSE invalidate, unread-count poll), causing logout loops or missing notifications.
**Why it happens:** `AppShell` is a 363-line client component with 7+ effects. Naive edits ripple.
**How to avoid:** Extract module entries into a SELF-CONTAINED `<ModuleNavEntries />` component with its OWN data fetch (`useModuleInstalls`); insert it as a single JSX element in the link cluster (after the Digest link, before the bell). Touch NOTHING else in `AppShell`. Grep-assert the four existing nav strings + the existing effect signatures remain.
**Warning signs:** Auth re-verify loop; unread badge stops updating; SSE invalidate stops firing.

### Pitfall 4: Scope check bypassed because the in-process transport is synchronous

**What goes wrong:** Because v2.1.2's transport is in-process, a developer "optimizes" by calling the API directly from the module render component, skipping `host.request()` → skipping the scope check. A module then reads data it wasn't granted.
**How to avoid:** The scope check lives in `host.ts` `handleEnvelope`, executed on EVERY envelope. The render surface gives the module ONLY a `ModuleHost` reference — no direct fetch/API handle. Unit test: `host.request('projects.list', 'read.projects', …)` succeeds with grant, throws `scope_denied` without.
**Warning signs:** Test "ungranted scope is denied" missing or passing trivially.

### Pitfall 5: Canonical-repo first commit fails on empty repo (no base tree / no default branch)

**What goes wrong:** `commitAndPush` (and the underlying `PUT /contents`) expects a branch to exist. A freshly-created EMPTY GitHub repo may have NO commits and NO default branch ref yet → 409 / 404 on the first write.
**Why it happens:** GitHub's `PUT /contents` creates a file on a branch, but if the repo has zero commits the branch ref doesn't exist.
**How to avoid:** The seed plan (18-05) handles the empty-repo case: first create an initial commit (e.g., `PUT /contents/README.md` with no `sha`, on `main`) which initializes the default branch, THEN add the sub-folder files. `commitAndPush` with no `sha` arg performs a create; verify the repo's default branch exists or initialize it. Document this in the seed task.
**Warning signs:** First seed commit returns 404 "Branch not found" or 409.

### Pitfall 6: Manifest `icon` / `entry_point` path traversal

**What goes wrong:** A paste-URL (third-party) manifest declares `entry_point: ../../../etc/passwd` or an absolute path, and the content fetcher resolves it outside the module's `content_source.path`.
**Why it happens:** Manifest fields are untrusted for paste-URL modules.
**How to avoid:** `manifest.ts` validation rejects `entry_point` / `icon` paths containing `..` or leading `/`; resolved paths must stay within `content_source.path`. zod refinement + explicit normalize-and-check.
**Warning signs:** UAT scenario with a malicious manifest is accepted.

### Pitfall 7: AuditLog enum concurrent-extension collision with Phases 19/20

**What goes wrong:** Phases 19 + 20 are being planned concurrently. If all three append to `AuditLog.ts` AUDIT_LOG_ACTIONS in the same region, merge conflicts arise.
**Why it happens:** Three planners, one enum.
**How to avoid:** 18-01 lands the enum extension FIRST in Wave 1 with a clearly-marked `// --- Phase 18 additions (Plan 18-01) ---` block (Phase 17 LM9 pattern). Phases 19/20 append their own blocks below. Additive-only; no rename/removal.
**Warning signs:** Merge conflict in `AuditLog.ts`; existing rows fail validation (shouldn't — additive).

### Pitfall 8: `host` admin ambiguity (multiple hosts or none)

**What goes wrong:** Share-publicly assigns the inbox item to "the admin," but there are 0 or >1 `host`-role accounts.
**How to avoid:** `share.ts` queries `Account.find({ role: 'host' })`. If multiple, assign to all (GitHub assignees array) OR the project's `created_by` if it's a host (OD-4). If none, surface a clear error "no admin configured." Document the tiebreak.
**Warning signs:** Share-publicly silently no-ops or 500s when host count ≠ 1.

---

## Code Examples

### Common Operation 1: Parse + validate `module.yml`

```typescript
// Source: pattern from code/src/lib/inbox/frontmatter.ts (Phase 17) + team-sync-yml.ts (Phase 11)
// code/src/lib/modules/manifest.ts
import YAML from 'yaml';
import { z } from 'zod';

const ManifestSchema = z.object({
  id: z.string().regex(/^[a-z0-9]+(\.[a-z0-9-]+)+$/),  // namespaced slug
  version: z.string().regex(/^\d+\.\d+\.\d+$/),         // semver
  name: z.string().min(1),
  description: z.string().optional(),
  icon: z.string().refine((p) => !p.includes('..') && !p.startsWith('/')).optional(),
  module_type: z.enum(['content']),                     // 'code' reserved for v2.2.X
  content_source: z.object({ repo: z.string(), path: z.string() }),
  entry_point: z.string().refine((p) => !p.includes('..') && !p.startsWith('/')),
  permissions: z.array(z.string()).default([]),
  update_channel: z.enum(['stable', 'beta', 'manual']).default('stable'),
  signature: z.null().optional(),                       // reserved
  navbar: z.object({
    label: z.string(), icon: z.string().optional(),
    position: z.enum(['top', 'bottom']).default('top'), group: z.string().optional(),
  }),
});
export type ModuleManifest = z.infer<typeof ManifestSchema>;

export function parseManifest(raw: string): { manifest: ModuleManifest | null; errors: string[] } {
  const doc = YAML.parseDocument(raw);
  if (doc.errors.length > 0) return { manifest: null, errors: doc.errors.map((e) => e.message) };
  const result = ManifestSchema.safeParse(doc.toJSON());
  if (!result.success) return { manifest: null, errors: result.error.issues.map((i) => i.message) };
  return { manifest: result.data, errors: [] };
}
```

### Common Operation 2: Scope classification

```typescript
// code/src/lib/modules/scopes.ts
export const SCOPE_REGISTRY = {
  'read.projects':        { sensitive: false, label: 'Read your projects' },
  'read.repos':           { sensitive: false, label: 'Read linked repo content' },
  'read.settings':        { sensitive: false, label: 'Read your settings' },
  'write.repos':          { sensitive: true,  label: 'Write to linked repos' },
  'ai.invoke':            { sensitive: true,  label: 'Invoke AI on your behalf' },
  'notifications.send':   { sensitive: true,  label: 'Send you notifications' },
} as const;
export type ScopeString = keyof typeof SCOPE_REGISTRY;

export function isSensitive(s: ScopeString): boolean { return SCOPE_REGISTRY[s].sensitive; }
// First-party modules auto-grant non-sensitive scopes; third-party require consent on all.
export function autoGrantable(s: ScopeString, firstParty: boolean): boolean {
  return firstParty && !isSensitive(s);
}
```

### Common Operation 3: Share-publicly → PC-03 inbox (reuse Phase 17)

```typescript
// Source: code/src/lib/inbox/issues.ts createIssue (line 176) — reused unchanged
// code/src/lib/modules/share.ts
import { createIssue } from '@/lib/inbox/issues';

export async function shareContentPublicly(args: {
  account: AccountDocument;        // submitting user
  hostAssignees: string[];          // host-role GitHub logins (OD-4)
  moduleId: string;                 // e.g. 'org.example.guides'
  contentTitle: string;
  contentBody: string;
  targetSubfolder: string;          // 'guides' | 'resources'
}): Promise<{ issue_number: number; html_url: string }> {
  const res = await createIssue({
    owner: 'example-org', name: 'teamsync-modules',
    account: args.account,
    title: `Share publicly: ${args.contentTitle}`,
    body: `Requested fold-in to \`${args.targetSubfolder}/\` of module \`${args.moduleId}\`.\n\n${args.contentBody}`,
    labels: ['share-publicly', args.moduleId],
    assignees: args.hostAssignees,
  });
  // recordAudit('module_share_requested', …) handled at route level
  return { issue_number: res.issue_number, html_url: res.html_url };
}
```

---

## Open Questions for Planner (RESOLVED 2026-05-26 in plans 18-01 / 18-02 / 18-03 / 18-04 / 18-05)

| # | Question | Resolution | Plan |
|---|----------|------------|------|
| Q1 | Manifest parser lib | Reuse `yaml` v2.9 + Phase 17 `frontmatter.ts` pattern; zod-validate; NO `gray-matter` | 18-01 |
| Q2 | postMessage transport for v2.1.2 | MessageChannel preferred, in-process dispatcher fallback (OD-2); contract in `protocol.ts` | 18-01 |
| Q3 | Scope vocabulary | 6 scopes (3 read auto-grant, 3 sensitive); `ai.invoke`/`notifications.send` reserved-unconsumed (OD-7) | 18-01 |
| Q4 | Install persistence shape | `ModuleInstall` collection, account-scoped (OD-3) | 18-02 |
| Q5 | Content fetch caching | RepoCache TTL ~5-10 min + If-Modified-Since 304 + `withFreshToken` (LM8) | 18-02 |
| Q6 | Navbar insertion point | `AppShell.tsx` link cluster (after Digest, before bell) via self-contained `<ModuleNavEntries />` (LM5) | 18-04 |
| Q7 | Consent re-prompt on scope change | Compare manifest scopes vs `granted_scopes`; re-prompt on delta | 18-04 |
| Q8 | Module render surface | `/modules/[moduleId]` App Router page mounting `ModuleRenderHost` | 18-04 |
| Q9 | Guides/Resources registration | First-party curated registry entries in `registry.ts`; `content_source` sub-paths | 18-04 |
| Q10 | Empty-repo first commit | Init default branch via README create (no sha), then add sub-folders (Pitfall 5) | 18-05 |
| Q11 | Share-publicly + admin accept | Reuse `createIssue`; accept → `commitAndPush` App-identity (OD-5); `host` admin (OD-4) | 18-05 |
| Q12 | AuditLog actions | +8 module actions, additive-only, 18-01 lands first in Wave 1 (LM9) | 18-01 |

---

## Metadata

**Codebase files confirmed (read or grep-verified):**
- `code/src/components/AppShell.tsx` (363 lines — global nav structure, LM5 insertion point lines 176-221)
- `code/src/lib/inbox/issues.ts` (`createIssue` line 176, signature confirmed reusable)
- `code/src/lib/github-app.ts` (`withFreshToken` line 338, `getInstallationOctokit` line 417)
- `code/src/lib/github/write.ts` (`commitAndPush` line 164)
- `code/src/models/Account.ts` (`role: 'host' | 'member'` line 28 — host = admin)
- `code/src/models/Project.ts` (interface + schema structure; `inbox_permission_mode` Phase 17 precedent)
- `code/package.json` (`yaml` ^2.9.0 line 56, `@octokit/rest` ^22.0.1 line 34, NO `"type": "module"`, NO `gray-matter`)
- Phase 17 artifacts (CONTEXT/RESEARCH/PATTERNS + plans 17-01, 17-08) as format + substrate reference

**Library confirmations:**
- ✅ `yaml` v2.9.0 installed — use for manifest, NOT gray-matter
- ✅ `@octokit/rest` v22 installed — content fetch + commit
- ✅ native `MessageChannel` — postMessage transport, no library
- ✅ Phase 17 `createIssue` lib-gate present on `main`
- ✅ `example-org/teamsync-modules` repo exists, empty (needs first commit)

**Research date:** 2026-05-26
