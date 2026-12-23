# Phase 18: PC-04 Module Framework — Pattern Map

**Mapped:** 2026-05-26
**Files analyzed:** ~28 new + 2 modified = ~30 files
**Analogs found:** 28 / 30 strong analogs; 2 genuinely-new primitives (`protocol.ts`, `host.ts`) — native-API + RESEARCH-defined contract.

---

## File Classification

### NEW files — lib gate

| New File | Role | Data Flow | Closest Analog | Match Quality |
|---|---|---|---|---|
| `code/src/lib/modules/manifest.ts` | YAML manifest parse + zod-validate | transform (pure) | `code/src/lib/inbox/frontmatter.ts` (Phase 17) + `code/src/lib/github/team-sync-yml.ts` (Phase 11) | exact (same `yaml` v2.9 `parseDocument` + error-array shape; add zod validation half) |
| `code/src/lib/modules/protocol.ts` | postMessage envelope types + `ModuleHost` interface (CONTRACT) | type-only | — (NEW primitive) | none — native-API contract defined in RESEARCH Pattern 2 |
| `code/src/lib/modules/host.ts` | Dispatcher + scope enforcement (transport) | request-response | `code/src/lib/inbox/search.ts` (per-request factory + error classification) | partial (closest is a request-router with classification; transport seam is new) |
| `code/src/lib/modules/scopes.ts` | Scope registry + classification | pure data + helpers | `code/src/models/AuditLog.ts` `AUDIT_LOG_ACTIONS` (enumerated const + helpers) | role-match (const enumeration + classification helpers) |
| `code/src/lib/modules/registry.ts` | First-party curated registry + paste-URL resolve | lookup + fetch | `code/src/lib/inbox/issues.ts` (Octokit wrapper for fetch path) | role-match (curated const + Octokit-fetched manifest for paste-URL) |
| `code/src/lib/modules/content.ts` | Fetch canonical sub-folder + RepoCache + 304 | request-response w/ TTL cache | `code/src/lib/inbox/notifications.ts` (Phase 17 304-aware cache) + `code/src/lib/github/cache.ts` | exact (same If-Modified-Since 304 short-circuit + TTL row + serve-stale-on-rate-limit) |
| `code/src/lib/modules/install.ts` | `ModuleInstall` CRUD + grant persistence | DB read/write | `code/src/lib/inbox/cache.ts` (Mongoose-backed model CRUD) | role-match (model CRUD + upsert; account-scoped) |
| `code/src/lib/modules/share.ts` | Share-publicly → `createIssue`; accept → `commitAndPush` | composition | `code/src/lib/inbox/issues.ts` `createIssue` (reused) + `code/src/lib/github/write.ts` `commitAndPush` (reused) | exact (thin composition over two reused lib-gate functions) |

### NEW files — models

| New File | Role | Closest Analog | Match Quality |
|---|---|---|---|
| `code/src/models/ModuleInstall.ts` | Account-scoped install + grants collection | `code/src/models/RepoCache.ts` (schema + indexes) + `code/src/models/Project.ts` (account-ref field pattern) | exact (Mongoose schema with `account_id` ref + array field + unique compound index) |

### NEW files — API routes

| New File | Role | Closest Analog | Match Quality |
|---|---|---|---|
| `code/src/app/api/modules/route.ts` | GET list installs / POST install | `code/src/app/api/inbox/search/route.ts` (account-scoped, no project ctx) | exact (`withAuth` + account-scoped lib-gate call; no `validateProjectAndRepo`) |
| `code/src/app/api/modules/[moduleId]/route.ts` | PATCH enable/disable/grant | `code/src/app/api/projects/[id]/inbox/[issueNumber]/route.ts` (multi-method single-resource) | role-match (multi-method on a single resource id; account-scoped not project-scoped) |
| `code/src/app/api/modules/[moduleId]/content/route.ts` | GET fetch+cache canonical subdir | `code/src/app/api/projects/[id]/repo/refresh/route.ts` (cache-peek → lib → return) | exact (peek RepoCache → `withFreshToken` lib call → return; 304 short-circuit) |
| `code/src/app/api/modules/share/route.ts` | POST share-publicly → inbox | `code/src/app/api/projects/[id]/inbox/route.ts` POST (creates Issue via `createIssue`) | exact (same `createIssue` call path; reuses Phase 17 route shape) |
| `code/src/app/api/modules/share/[inboxNumber]/route.ts` | POST admin accept (commit) / deny (close) | `code/src/app/api/projects/[id]/inbox/[issueNumber]/route.ts` PATCH (close) + write/route.ts (commit) | role-match (close-issue + commit composition; App-identity for commit) |

### NEW files — components

| New File | Role | Closest Analog | Match Quality |
|---|---|---|---|
| `code/src/components/modules/ModuleNavEntries.tsx` | Navbar entries from enabled installs | the nav `<Link>` cluster in `code/src/components/AppShell.tsx` (lines 176-221) | exact (same `<Link>` + `pathname` active-state styling; self-contained data fetch) |
| `code/src/components/modules/EnableModulePanel.tsx` | OAuth-consent enable screen | `code/src/components/repo/NewFileModal.tsx` (modal form → POST) + NotificationList chrome | role-match (modal/panel with list of consent rows → POST install) |
| `code/src/components/modules/ScopeConsentRow.tsx` | Per-scope grant row (sensitive click-through) | `code/src/components/ClassificationPicker.tsx` (small controlled input/toggle) | role-match (controlled toggle/checkbox row) |
| `code/src/components/modules/ModuleRenderHost.tsx` | Mounts module behind `ModuleHost` | `code/src/components/repo/ProjectRepoView.tsx` (orchestrator owning a boundary + dispatch) | partial (orchestrator role; the ModuleHost boundary is new) |
| `code/src/components/modules/ContentModuleView.tsx` | Renders content-module markdown | `code/src/components/repo/CodeFileEditor.tsx` (CodeMirror markdown mount) / existing markdown render | role-match (markdown render via Phase 11/12 substrate) |
| `code/src/components/modules/ModuleListPanel.tsx` | Curated registry + paste-URL install UI | `code/src/components/NotificationList.tsx` (list-with-tabs + empty state) | exact (list chrome + paste-URL input) |
| `code/src/components/modules/SharePubliclyButton.tsx` | Triggers share-publicly inbox flow | `code/src/components/repo/NewFileModal.tsx` trigger button → POST | role-match (button → modal → POST → toast) |

### NEW files — page + hook

| New File | Role | Closest Analog | Match Quality |
|---|---|---|---|
| `code/src/app/modules/[moduleId]/page.tsx` | Module render surface (SSR shell) | `code/src/app/inbox/page.tsx` (client-shell page) + `code/src/app/projects/[id]/page.tsx` (SSR + pass-to-client) | role-match (App Router page shell mounting a client orchestrator) |
| `code/src/hooks/useModuleInstalls.ts` | Per-account enabled modules | `code/src/hooks/useRepoRefresh.ts` (fetch + state hook) | role-match (data hook; simpler — no BroadcastChannel needed unless cross-tab sync wanted) |

### NEW files — content seed (committed to canonical repo, NOT code repo)

| New File (in `example-org/teamsync-modules`) | Role | Notes |
|---|---|---|
| `README.md` | Repo intro | Seeded via `commitAndPush` (App-identity); initializes default branch (Pitfall 5) |
| `guides/module.yml` + `guides/index.md` | Guides module manifest + starter content | Minimal placeholder (OD-6) |
| `resources/module.yml` + `resources/index.md` | Resources module manifest + starter content | Minimal placeholder (OD-6) |

### MODIFIED files

| Modified File | Modification Type | Current Extension Point |
|---|---|---|
| `code/src/components/AppShell.tsx` | Insert `<ModuleNavEntries />` into nav link cluster | Link cluster lines 176-221 (after Digest `<Link>` line 220, before `showInstallBanner` block line 223). Insert ONE self-contained element; touch nothing else (LM5, Pitfall 3). |
| `code/src/models/AuditLog.ts` | Append +8 module actions to union + array (additive-only) | Phase 17 took union to its terminator + array to its end. Append `// --- Phase 18 additions (Plan 18-01) ---` block in both (LM9 pattern; Pitfall 7). |

---

## Pattern Assignments

### `code/src/lib/modules/manifest.ts` (YAML manifest parse + validate)

**Analog:** `code/src/lib/inbox/frontmatter.ts` (Phase 17) + `code/src/lib/github/team-sync-yml.ts` (Phase 11)

**Why:** Identical parse substrate — `import YAML from 'yaml'`, `YAML.parseDocument`, `Document.errors[]` → JS object. Phase 17's `frontmatter.ts` is the freshest in-repo example of this exact pattern. Phase 18 adds a zod validation half + path-traversal guard (Pitfall 6).

**Return shape** mirrors Phase 17 parse: `{ manifest: ModuleManifest | null, errors: string[] }`. See RESEARCH Code Example 1 for the zod schema.

**`yaml` version:** `^2.9.0` (`code/package.json:56`). NOT `gray-matter`, NOT `js-yaml`.

---

### `code/src/lib/modules/protocol.ts` (postMessage envelope + ModuleHost interface)

**Analog:** None (NEW primitive).

**Why no analog:** team-sync has no prior plugin/sandbox boundary. The contract is native-API (`MessageChannel`/`postMessage`) + a TypeScript interface. Defined fully in RESEARCH Pattern 2. This is the C-27 day-1 lock — pure types, no transport, no library.

**Convention to maintain:** Single `ModuleMessage<P>` envelope; single `ModuleHost.request()` entry point. Keep transport-free so `host.ts` (and the future Worker) implement against it.

---

### `code/src/lib/modules/host.ts` (dispatcher + scope enforcement)

**Analog:** `code/src/lib/inbox/search.ts` (per-request factory + error classification) — partial.

**Why partial:** The request-routing + error-classification shape matches `search.ts` (classify, route, return-or-throw). The transport seam (MessageChannel port handling) is new. The SECURITY-critical part — validate `envelope.scope` against `grantedScopes` BEFORE executing — has no prior analog but is ~5 lines (RESEARCH Pattern 2 `handleEnvelope`).

**Convention:** Scope check on EVERY envelope (Pitfall 4). Unit-test grant-vs-deny.

---

### `code/src/lib/modules/scopes.ts` (scope registry)

**Analog:** `code/src/models/AuditLog.ts` `AUDIT_LOG_ACTIONS` (enumerated const + derived helpers).

**Why:** Same shape — a frozen const enumerating valid strings + helper predicates (`isSensitive`, `autoGrantable`). See RESEARCH Code Example 2 for the six-scope registry.

---

### `code/src/lib/modules/content.ts` (canonical sub-folder fetch + cache)

**Analog:** `code/src/lib/inbox/notifications.ts` (Phase 17 304-aware cache) + `code/src/lib/github/cache.ts` (`getOrFetchTree`).

**Why:** Exact reuse — peek RepoCache row → if hit + within TTL return → else `withFreshToken` Octokit `GET /repos/{owner}/{repo}/contents/{path}` with stored `If-Modified-Since` → 304 refreshes `expires_at` → fresh upserts. TTL ~5-10 min (C-31). LM8: `withFreshToken` wrap.

**Octokit endpoint:** `GET /repos/{owner}/{repo}/contents/{path}` for `example-org/teamsync-modules/guides` (and `/resources`).

---

### `code/src/lib/modules/install.ts` (ModuleInstall CRUD + grants)

**Analog:** `code/src/lib/inbox/cache.ts` (Mongoose model CRUD + upsert).

**Why:** Same `findOneAndUpdate({...key}, {$set}, {upsert:true})` single-trip pattern. Account-scoped (`account_id` + `module_id` compound key). Functions: `getInstalls(account)`, `install(account, manifest, grantedScopes)`, `setEnabled(account, moduleId, bool)`, `updateGrants(account, moduleId, scopes)`.

---

### `code/src/lib/modules/share.ts` (share-publicly + admin accept)

**Analog:** `code/src/lib/inbox/issues.ts` `createIssue` (reused) + `code/src/lib/github/write.ts` `commitAndPush` (reused).

**Why:** Thin composition. `shareContentPublicly()` calls `createIssue` (RESEARCH Code Example 3). `acceptShareRequest()` calls `commitAndPush` (App-identity via `getInstallationOctokit`, OD-5) + `updateIssue(state:'closed')`. `denyShareRequest()` calls `updateIssue(state:'closed')` with a reason comment.

**Admin resolution:** `Account.find({ role: 'host' })` → assignee logins (OD-4; Pitfall 8 tiebreak).

---

### `code/src/models/ModuleInstall.ts`

**Analog:** `code/src/models/RepoCache.ts` (schema + TTL/unique indexes) + `Project.ts` (account-ref).

**Schema (RepoCache-shaped):**
```typescript
const ModuleInstallSchema = new Schema<ModuleInstallDocument>({
  account_id: { type: Schema.Types.ObjectId, ref: 'Account', required: true },
  module_id: { type: String, required: true },        // 'org.example.guides'
  version: { type: String, required: true },
  granted_scopes: { type: [String], default: [] },
  source_url: { type: String, required: false },      // null for first-party curated
  first_party: { type: Boolean, default: false },
  enabled: { type: Boolean, default: true },
  installed_at: { type: Date, required: true },
});
ModuleInstallSchema.index({ account_id: 1, module_id: 1 }, { unique: true });
```

---

### `code/src/app/api/modules/route.ts` (list + install)

**Analog:** `code/src/app/api/inbox/search/route.ts` (account-scoped, no project context).

**Why:** Account-scoped (no `validateProjectAndRepo`). `withAuth` outer wrap → lib-gate (`getInstalls` / `install`) → return. For paste-URL install, fetch the manifest via `withFreshToken` (Pattern S2) then `parseManifest` then persist.

---

### `code/src/app/api/modules/[moduleId]/content/route.ts` (content fetch)

**Analog:** `code/src/app/api/projects/[id]/repo/refresh/route.ts`.

**Why:** Same cache-peek → lib → return shape. Peek RepoCache for the module's canonical subdir → call `content.ts` fetch (304-aware) → return content + `source: 'cache_hit' | 'fresh' | 'cache_304'`.

---

### `code/src/app/api/modules/share/route.ts` + `[inboxNumber]/route.ts`

**Analog:** `code/src/app/api/projects/[id]/inbox/route.ts` POST (share request) + `[issueNumber]/route.ts` PATCH (accept/deny close).

**Why:** Share request reuses the exact `createIssue` route shape. Accept route composes `commitAndPush` (App-identity) + issue close. `withAuth`; accept/deny gated to `host`-role accounts (check `user.role === 'host'`).

---

### `code/src/components/modules/ModuleNavEntries.tsx` + `AppShell.tsx` augmentation (LM5)

**Analog:** the `<Link>` cluster in `code/src/components/AppShell.tsx` lines 176-221.

**Why:** Module entries are MORE `<Link>` elements with identical active-state styling (`pathname === '/modules/...' ? 'text-[#EFECE7]' : 'text-[#A39C8F] hover:text-[#EFECE7]'`). `ModuleNavEntries` is self-contained (its own `useModuleInstalls` fetch) so inserting it into `AppShell` is a SINGLE JSX line — no disturbance to the 7 existing effects (Pitfall 3).

**Current nav links to PRESERVE (LM5 grep guard):** `Projects` (line 186), `Team` (line 197), `Inbox` (line 208), `Digest` (line 219). Insertion point: after the Digest `<Link>` closes (line 220), before the `showInstallBanner` block (line 223).

**Style (matches existing):**
```typescript
<Link href={`/modules/${m.module_id}`}
  className={`text-xs font-medium uppercase tracking-widest transition-colors ${
    pathname === `/modules/${m.module_id}` ? 'text-[#EFECE7]' : 'text-[#A39C8F] hover:text-[#EFECE7]'
  }`}>
  {m.navbar_label}
</Link>
```

---

### `code/src/components/modules/EnableModulePanel.tsx` + `ScopeConsentRow.tsx`

**Analog:** `code/src/components/repo/NewFileModal.tsx` (modal → POST) + `ClassificationPicker.tsx` (controlled toggle row).

**Why:** Consent panel = modal listing one `ScopeConsentRow` per requested scope. Auto-granted (read-only first-party) rows render pre-checked + disabled; sensitive rows require an explicit click. "Enable" POSTs to `/api/modules` with the granted scope list. Visual chrome = the dark palette + uppercase tracking-widest convention (S10 below).

---

### `code/src/components/modules/ModuleRenderHost.tsx` + `ContentModuleView.tsx`

**Analog:** `code/src/components/repo/ProjectRepoView.tsx` (orchestrator) + `CodeFileEditor.tsx` (markdown render).

**Why:** `ModuleRenderHost` instantiates the `ModuleHost` (MessageChannel), passes ONLY the `ModuleHost` reference to the module-side `ContentModuleView` (Pitfall 2 — no `@/lib` imports inside `ContentModuleView`). `ContentModuleView` fetches its content via `host.request('content.fetch', 'read.repos', …)` and renders markdown via the existing Phase 11/12 substrate.

**Critical convention (Pitfall 2):** `ContentModuleView.tsx` must NOT `import` from `@/lib/*`. Plans grep-assert this.

---

### `code/src/app/modules/[moduleId]/page.tsx`

**Analog:** `code/src/app/inbox/page.tsx` (client-shell) + `code/src/app/projects/[id]/page.tsx` (SSR shell pattern).

**Why:** App Router page that mounts `ModuleRenderHost` for the given `moduleId`. May SSR-prefetch the install record + manifest.

---

## Shared Patterns (cross-cutting)

### Pattern S1: lib-gate (every API route → `code/src/lib/modules/*`; never raw Octokit)

**Source:** `code/src/lib/github/write.ts` header contract; enforced across all Phase 17 inbox routes.
**Apply to:** every Phase 18 route. Routes call `code/src/lib/modules/*` (or reused `lib/inbox`/`lib/github`); lib calls Octokit. Grep-assert no bare `new Octokit(` / raw `octokit.request(` in `code/src/app/api/modules/**`.

### Pattern S2: withFreshToken wrap on every user-OAuth GitHub call (LM8)

**Source:** `code/src/lib/github-app.ts:338`.
**Apply to:** content fetch (`content.ts`), paste-URL manifest fetch (`registry.ts`), share-publicly `createIssue` (already wraps internally). App-identity commits use `getInstallationOctokit` (`:417`) instead.

### Pattern S3: withAuth on every API route

**Source:** `code/src/lib/auth.ts`.
**Apply to:** every Phase 18 route handler. Accept/deny share routes additionally gate on `user.role === 'host'`.

### Pattern S4: recordAudit on every state-changing operation

**Source:** `code/src/lib/audit.ts`; Phase 17 `issues.ts` emits inline.
**Apply to:** install / enable / disable / scope-grant / content-fetch / share-request / share-accept / share-deny. Never throws.

### Pattern S5: TTL read-through RepoCache with If-Modified-Since 304

**Source:** `code/src/lib/github/cache.ts` + `code/src/lib/inbox/notifications.ts` (Phase 17).
**Apply to:** `code/src/lib/modules/content.ts`. TTL ~5-10 min (C-31); 304 refreshes `expires_at`; serve-stale on rate-limit.

### Pattern S6: Custom error classes + classified 4xx mapping

**Source:** `code/src/lib/github/client.ts` error classes + `write/route.ts` `mapWriteError`.
**Apply to:** module routes — `ManifestInvalidError` → 422, `ScopeDeniedError` → 403, `ModuleNotFoundError` → 404, `RemoteDivergedError` → 409 (commit), reuse `session_expired` 401.

### Pattern S7: App-identity commit via getInstallationOctokit + commitAndPush

**Source:** `code/src/lib/github-app.ts:417` + `code/src/lib/github/write.ts:164`.
**Apply to:** `share.ts` accept-commit + `18-05` canonical-repo seed. Handle empty-repo first-commit (Pitfall 5).

### Pattern S8: Visual chrome (dark palette + uppercase tracking-widest + inline-style hybrid)

**Source:** throughout `code/src/components/**` + `AppShell.tsx`. Colors: `#EFECE7` (fg), `#A39C8F` (muted), `#121212` (bg), `#232323`/`#2E2E2E`/`#383838` (borders).
**Apply to:** all Phase 18 components — consistent with the existing nav + Phase 17 surfaces.

### Pattern S9: Module-side code never imports team-sync runtime (C-27 / Pitfall 2)

**Source:** NEW discipline (no analog; the C-27 lock).
**Apply to:** `ContentModuleView.tsx` (and any future code module). Module-side code holds only a `ModuleHost` reference; all data via `host.request(...)`. Grep-assert no `from '@/lib/` in module-side render components.

---

## No Analog Found

| File | Role | Notes |
|---|---|---|
| `code/src/lib/modules/protocol.ts` | postMessage envelope + ModuleHost interface | NEW primitive; native-API contract per RESEARCH Pattern 2. Pure types — low risk. |
| `code/src/lib/modules/host.ts` | transport + scope-enforcement seam | Request-routing analog exists (`inbox/search.ts`); the MessageChannel transport + scope-check seam are new but ~150 lines, RESEARCH-specified. |

Both new primitives are small, native-API-based, and fully specified in RESEARCH. Everything else derives scaffolding from the listed analogs.

---

## Metadata

**Analog search scope:**
- `code/src/lib/inbox/**` (Phase 17 — freshest pattern source)
- `code/src/lib/github/**` (Phase 10/11/12 substrates)
- `code/src/app/api/**` (route shapes)
- `code/src/components/**` (`AppShell.tsx`, `repo/**`, `NotificationList.tsx`)
- `code/src/models/**` (`RepoCache.ts`, `Project.ts`, `Account.ts`, `AuditLog.ts`)
- `code/src/hooks/**`

**Files confirmed (read/grep):**
- `code/src/components/AppShell.tsx` (363 lines — nav cluster + effects)
- `code/src/lib/inbox/issues.ts` (`createIssue` signature line 176)
- `code/src/lib/github-app.ts` (`withFreshToken` 338, `getInstallationOctokit` 417)
- `code/src/lib/github/write.ts` (`commitAndPush` 164)
- `code/src/models/Account.ts` (`role` 28), `Project.ts` (interface/schema), `AuditLog.ts` (enum pattern)
- `code/package.json` (`yaml` 2.9, `@octokit/rest` 22, no `"type": "module"`, no `gray-matter`)
- Phase 17 plans + PATTERNS as format reference

**Pattern extraction date:** 2026-05-26
