---
phase: 18-pc04-module-framework
verified: 2026-05-26T21:00:00Z
status: human_needed
score: 12/12 must-haves verified (code-level); 5 runtime behaviors require live-deploy UAT
re_verification:
  previous_status: none
  note: "18-VERIFICATION.md is the operator UAT runbook, not a prior auto-verification. This is the initial goal-backward auto-verification, written to 18-AUTO-VERIFICATION.md to avoid overwriting the runbook."
human_verification:
  - test: "Install + enable Guides and Resources on the live App Runner deploy"
    expected: "Both appear in the module list; enabling adds a navbar entry; /modules/org.example.guides renders the canonical guides/ sub-folder listing"
    why_human: "Requires a live deploy + the canonical example-org/teamsync-modules repo; the GitHub Contents fetch (withFreshToken Octokit) cannot be exercised in static analysis"
  - test: "Content fetch + cache 304 round-trip"
    expected: "First fetch returns source:fresh; a within-TTL re-fetch returns cache_hit; a forced re-validate after TTL against an unchanged folder returns cache_304 without re-storing payload"
    why_human: "Requires live GitHub conditional-request behavior (If-Modified-Since → 304); cannot be observed without the real API"
  - test: "Canonical-repo seed first commit"
    expected: "POST /api/modules/seed (host account) on the EMPTY teamsync-modules repo materializes main via README first, then commits guides/+resources/ module.yml+index.md; re-run is idempotent (no duplicate-create failure)"
    why_human: "Empty-repo first-commit branch materialization (Pitfall 5) only manifests against a real empty GitHub repo"
  - test: "Share-publicly round-trip: request -> inbox item -> admin accept (canonical commit) / deny"
    expected: "Member POST /api/modules/share opens a real host-assigned GitHub Issue on teamsync-modules; host accept commits the content to the sub-folder (App-bot attributed) + closes the issue; host deny closes with reason and does NOT commit; member-role accept/deny -> 403 admin_only"
    why_human: "Creates real GitHub Issues + commits via App identity; the full PC-03 inbox round-trip (C-28) needs the live integration"
  - test: "LM5 navbar chrome preservation in the live browser"
    expected: "After enabling modules, the four existing links (Projects/Team/Inbox/Digest), the notification bell + badge, and the profile dropdown all remain present and functional; module entries appear AFTER Digest"
    why_human: "Visual + interactive chrome preservation in a real rendered navbar"
---

# Phase 18: PC-04 Module Framework + Guides + Resources — Auto-Verification Report

**Phase Goal:** Plugin/module framework — left navbar architecture, YAML module manifest spec, permission-grant UX, admin-controlled default-content repos. Ships with two default content modules (Guides + Resources). Depends on Phase 17 (PC-03 inbox) for the "share publicly" admin-review flow (C-28).

**Verified:** 2026-05-26T21:00:00Z (HEAD 7e5ec4a)
**Status:** human_needed
**Re-verification:** No — initial auto-verification. (`18-VERIFICATION.md` is the operator UAT runbook, intentionally not overwritten; this report lives at `18-AUTO-VERIFICATION.md`.)

## Goal Achievement

Every MODULE-01..12 requirement maps to substantive, wired, data-flowing code in the repo. All 12 are VERIFIED at the code level. Five behaviors that depend on a live deploy + the canonical GitHub repo are routed to human verification (and the operator runbook `18-VERIFICATION.md` already exists to cover them). Per the gate decision tree, the presence of human-verification items makes the overall status `human_needed`, not `passed` — even though no code-level gap was found.

### Requirements Coverage (Observable Truths)

| Req | Truth | Status | Evidence |
| --- | ----- | ------ | -------- |
| MODULE-01 | Manifest spec — YAML parse + typed `ModuleManifest`, all required fields, path-traversal guard, `code` type rejected | ✓ VERIFIED | `lib/modules/manifest.ts`: `YAML.parseDocument`→`doc.errors`→zod `safeParse`; `isSafeRelPath` rejects `..`/leading `/` on `entry_point`+`icon`; `module_type: z.enum(['content'])` rejects `code`; returns `{manifest,errors}`, never throws |
| MODULE-02 | postMessage protocol envelope + `ModuleHost` interface, sandbox-ready, no direct module import | ✓ VERIFIED | `protocol.ts` is types-only (single `import type ScopeString`); `ModuleMessage` envelope + `ModuleHost.request()` single entry point; `host.ts createModuleHost` enforces scope on every envelope BEFORE dispatch (`scope_denied`); module-side `ContentModuleView.tsx` imports ONLY `import type {ModuleHost}` + the `MarkdownRenderer` UI component — zero `@/lib` runtime symbol |
| MODULE-03 | Scope registry (6 scopes), read.* auto-grant first-party, write/ai/notifications sensitive, per-account grant persistence | ✓ VERIFIED | `scopes.ts`: exactly 6 frozen registry entries; `isSensitive` true for write.repos/ai.invoke/notifications.send, false for 3 read.*; `autoGrantable = firstParty && !isSensitive`; grant persistence in `ModuleInstall.granted_scopes` |
| MODULE-04 | `ModuleInstall` collection (account-scoped) + curated registry + paste-URL install | ✓ VERIFIED | `models/ModuleInstall.ts`: `account_id` ref Account, unique `(account_id, module_id)` index, `enabled` defaults true; `install.ts`: getInstalls/install/setEnabled/updateGrants all account-filtered; `registry.ts FIRST_PARTY_MODULES` + `resolvePasteUrlManifest` |
| MODULE-05 | OAuth-consent Enable-Module UX (C-30); re-prompts on scope changes | ✓ VERIFIED | `EnableModulePanel.tsx`: one `ScopeConsentRow` per declared scope; auto-grantable pre-included + locked; sensitive default-off with explicit "I understand" acknowledgment; Enable disabled until all granted-sensitive acknowledged; PATCH `granted_scopes` path re-prompts via `updateGrants` |
| MODULE-06 | Content fetch + cache via withFreshToken + RepoCache TTL + If-Modified-Since 304 | ✓ VERIFIED | `content.ts fetchModuleContent`: `withFreshToken`+`makeGitHubClient` (no bare Octokit), RepoCache TTL 300s, conditional `if-modified-since`, both status-304 and thrown-304 paths refresh expires_at only without re-storing payload (T-18-08); returns `source: fresh|cache_hit|cache_304` |
| MODULE-07 | Left-navbar module entries in AppShell, AUGMENTING existing nav (LM5) | ✓ VERIFIED | `AppShell.tsx` line 225 `<ModuleNavEntries />` inserted AFTER Digest (line 212-220); 4 existing links (Projects/Team/Inbox/Digest) + bell (line 237+) preserved; `ModuleNavEntries.tsx` is self-contained (own fetch + own pathname), renders enabled installs only |
| MODULE-08 | Module render surface `/modules/[moduleId]` behind ModuleHost boundary | ✓ VERIFIED | `app/modules/[moduleId]/page.tsx` → `ModuleRenderHost` (`createModuleHost` with handler map) → `ContentModuleView` which talks ONLY via `host.request('content.fetch','read.repos')`; not-installed/disabled falls back to enable prompt |
| MODULE-09 | Two default content modules (Guides + Resources) from teamsync-modules sub-folders | ✓ VERIFIED | `registry.ts FIRST_PARTY_MODULES`: org.example.guides → guides/, org.example.resources → resources/, both `read.repos` only, both point at `CANONICAL_MODULE_REPO = 'example-org/teamsync-modules'` |
| MODULE-10 | Canonical repo first commit — seed teamsync-modules (README + guides/+resources/ + starter module.yml) via App identity | ✓ VERIFIED | `seed.ts seedModulesRepo`: README first (Pitfall 5 default-branch), then guides/+resources/ module.yml+index.md; `getInstallationOctokit` App identity; idempotent via `isAlreadyExists` 422 skip; route host-gated (`role !== 'host'` → 403) |
| MODULE-11 | "Share publicly" → PC-03 inbox item → host accept commits / deny closes (C-28) | ✓ VERIFIED | `share.ts`: shareContentPublicly→`createIssue` (Phase 17 lib-gate) host-assigned; acceptShareRequest→`commitAndPush`+`getInstallationOctokit`+close; denyShareRequest→close-with-reason no commit; `share/[inboxNumber]/route.ts` host-gated 403 `admin_only`; `NoAdminConfiguredError`→412 |
| MODULE-12 | AuditLog enum extended additively with module lifecycle actions | ✓ VERIFIED | `models/AuditLog.ts`: exactly 8 module actions in BOTH the union (lines 93-100) and `AUDIT_LOG_ACTIONS` array (163-170); union and array both total 59 (51 prior + 8 — additive, existing unchanged); `audit.ts` extended with `module_id`/`module_scope`/`target_path`/`inbox_issue_number` fields |

**Score:** 12/12 requirements verified at code level.

### Required Artifacts

| Artifact | Expected | Status | Details |
| -------- | -------- | ------ | ------- |
| `lib/modules/manifest.ts` | parseManifest + ModuleManifest + path guard | ✓ VERIFIED | 87 lines, `from 'yaml'`, zod schema, traversal refine |
| `lib/modules/scopes.ts` | SCOPE_REGISTRY + isSensitive + autoGrantable | ✓ VERIFIED | 6 scopes, frozen const, helpers correct |
| `lib/modules/protocol.ts` | ModuleMessage + ModuleHost (transport-free) | ✓ VERIFIED | types-only, single `import type` |
| `lib/modules/host.ts` | createModuleHost + scope_denied | ✓ VERIFIED | scope check before dispatch |
| `lib/modules/install.ts` | getInstalls/install/setEnabled/updateGrants | ✓ VERIFIED | account-scoped CRUD |
| `lib/modules/registry.ts` | FIRST_PARTY_MODULES + resolvePasteUrlManifest | ✓ VERIFIED | Guides+Resources, paste-URL via parseManifest |
| `lib/modules/content.ts` | fetchModuleContent (withFreshToken+304) | ✓ VERIFIED | TTL + conditional + 304 |
| `lib/modules/share.ts` | share/accept/deny + resolveHostAssignees | ✓ VERIFIED | createIssue+commitAndPush+close |
| `lib/modules/seed.ts` | seedModulesRepo (empty-repo-safe) | ✓ VERIFIED | README-first + idempotent |
| `models/ModuleInstall.ts` | account-scoped + unique index | ✓ VERIFIED | ref Account, unique (account_id, module_id) |
| `models/AuditLog.ts` | +8 module actions (additive) | ✓ VERIFIED | union + array both extended |
| `app/api/modules/route.ts` | GET list + POST install | ✓ VERIFIED | withAuth, scope-intersection invariant, audit |
| `app/api/modules/[moduleId]/route.ts` | PATCH enable/disable/grants | ✓ VERIFIED | withAuth, unknown-scope 422 |
| `app/api/modules/[moduleId]/content/route.ts` | GET content (304-aware) | ✓ VERIFIED | scope gate + fetchModuleContent + source field |
| `app/api/modules/share/route.ts` | POST share → inbox | ✓ VERIFIED | withAuth, module_share_requested audit |
| `app/api/modules/share/[inboxNumber]/route.ts` | POST accept/deny host-gated | ✓ VERIFIED | role gate, path confinement |
| `app/api/modules/seed/route.ts` | POST seed host-gated | ✓ VERIFIED | role gate |
| `components/modules/ModuleNavEntries.tsx` | navbar entries (self-contained) | ✓ VERIFIED | own fetch + pathname |
| `components/modules/EnableModulePanel.tsx` | consent UX | ✓ VERIFIED | sensitive click-through gate |
| `components/modules/ScopeConsentRow.tsx` | per-scope row | ✓ VERIFIED | present, used by panel |
| `components/modules/ModuleListPanel.tsx` | install/list UI | ✓ VERIFIED | present, used by page fallback |
| `components/modules/ModuleRenderHost.tsx` | createModuleHost boundary | ✓ VERIFIED | handler map → API; passes host only |
| `components/modules/ContentModuleView.tsx` | module-side render (no @/lib runtime) | ✓ VERIFIED | host.request only, type-only import |
| `components/modules/SharePubliclyButton.tsx` | share UI | ✓ VERIFIED | POST /api/modules/share |
| `app/modules/[moduleId]/page.tsx` | render surface route | ✓ VERIFIED | mounts ModuleRenderHost |
| `hooks/useModuleInstalls.ts` | account install fetch | ✓ VERIFIED | GET /api/modules, 401-tolerant |
| `components/AppShell.tsx` | augmented nav | ✓ VERIFIED | ModuleNavEntries after Digest; chrome preserved |

### Key Link Verification

| From | To | Via | Status |
| ---- | -- | --- | ------ |
| manifest.ts | yaml dep | `from 'yaml'` parseDocument | ✓ WIRED |
| host.ts | protocol.ts | implements ModuleHost/ModuleMessage | ✓ WIRED |
| content.ts | github-app.ts | withFreshToken wrap | ✓ WIRED |
| registry.ts | manifest.ts | parseManifest on paste-URL | ✓ WIRED |
| ModuleInstall.ts | Account.ts | `ref: 'Account'` | ✓ WIRED |
| api/modules/route.ts | install.ts | getInstalls/install lib-gate | ✓ WIRED |
| api/modules/.../content | content.ts | fetchModuleContent | ✓ WIRED |
| api/modules/route.ts | audit.ts | recordAudit on install/grant | ✓ WIRED |
| AppShell.tsx | ModuleNavEntries.tsx | single JSX after Digest (LM5) | ✓ WIRED |
| ModuleRenderHost.tsx | host.ts | createModuleHost | ✓ WIRED |
| EnableModulePanel.tsx | api/modules/route.ts | POST install with grants | ✓ WIRED |
| share.ts | inbox/issues.ts | createIssue reuse (C-28) | ✓ WIRED |
| share.ts | github/write.ts | commitAndPush reuse | ✓ WIRED |
| seed.ts | github-app.ts | getInstallationOctokit (OD-5) | ✓ WIRED |
| ContentModuleView.tsx | host.ts (runtime) | NONE — type-only protocol import (sandbox-ready) | ✓ CORRECT (intentional decoupling) |

### Data-Flow Trace (Level 4)

| Artifact | Data | Source | Flows | Status |
| -------- | ---- | ------ | ----- | ------ |
| ModuleNavEntries | `modules` | useModuleInstalls → GET /api/modules → getInstalls(ModuleInstall) | DB query | ✓ FLOWING |
| ContentModuleView | `entries` | host.request → /api/modules/[id]/content → fetchModuleContent → GitHub Contents API | live GitHub (runtime) | ⚠ requires live deploy (see human verification) |
| page.tsx | `install.granted_scopes` | useModuleInstalls → ModuleInstall.granted_scopes | DB query | ✓ FLOWING |
| EnableModulePanel | `granted` set | derived from manifest.permissions + autoGrantable | typed/computed | ✓ FLOWING |

Note: content data flow is structurally complete and correct; the only unverifiable segment is the live GitHub fetch, which is by design routed to human UAT.

### Behavioral Spot-Checks

| Behavior | Command | Result | Status |
| -------- | ------- | ------ | ------ |
| Phase 18 module unit tests | `npx vitest run src/lib/modules/` | 6 files, 39 tests passed | ✓ PASS |
| Type check | `npx tsc --noEmit` | exit 0 | ✓ PASS |
| Routes construct no bare Octokit (lib-gate) | grep `new Octokit` in api/modules | 0 matches | ✓ PASS |
| Module-side has no @/lib runtime import | imports in ContentModuleView | only `import type {ModuleHost}` + MarkdownRenderer UI | ✓ PASS |
| Phase 18 commit hashes resolve | git cat-file 11f8c2f 960300c d8478c9 6841112 9dbe882 943c263 | all = commit | ✓ PASS |

Live runtime behaviors (real install, content fetch, share round-trip, seed) → SKIP (routed to human verification; require live deploy).

### Requirements Coverage Summary

All MODULE-01..12 are declared across PLAN frontmatter (18-01: 01/02/03/12; 18-02: 04/06/09; 18-03: 04/05/06; 18-04: 05/07/08/09; 18-05: 10/11; 18-06: all) and cross-referenced against REQUIREMENTS.md lines 137-148. No orphaned requirements: every MODULE-XX mapped to Phase 18 appears in at least one plan's `requirements` field. All 12 SATISFIED at code level.

### Anti-Patterns Found

| File | Line | Pattern | Severity | Impact |
| ---- | ---- | ------- | -------- | ------ |
| (none) | — | No TODO/FIXME/XXX/HACK/TBD/PLACEHOLDER in any Phase 18 module/component/route file | — | Clean |

No debt markers, no stub returns, no console-only handlers, no hardcoded-empty render data. The empty-list initial states in `useModuleInstalls`/`ContentModuleView` are overwritten by real fetches (not stubs).

### Notable Observations (Info — not gaps)

1. **ROADMAP vs registry repo-name discrepancy (documented, resolved):** ROADMAP.md lines 209/239 still name separate `teamsync-guides`+`teamsync-resources` repos, but registry C-29 (resolved 2026-05-20) + HANDOFF.json supersede with the single-combined-repo model `example-org/teamsync-modules` (sub-folders guides/+resources/). The CODE correctly implements the LOCKED single-repo model (CONTEXT OD-1, explicitly operator-surfaced). This is a deliberate supersession, NOT a code gap. Operator should confirm during UAT (already flagged in CONTEXT OD-1 / 18-VERIFICATION runbook).

2. **`registry.test.ts` referenced but absent:** `registry.ts` comments cite "registry.test.ts Test 2" but no such file exists. Registry correctness is still enforced (a) at compile time — the embedded manifests are typed `ModuleManifest` and tsc validates them, and (b) indirectly via install.test/content.test. Low-value gap; not blocking. Could be logged as a v2.1.x test-coverage follow-up.

3. **Code-module sandbox deferral (C-27, intentional):** `module_type` accepts `content` only; `code` is rejected by the manifest schema. The postMessage protocol + ModuleHost boundary are built sandbox-ready now (Worker-swappable), but no code-execution path exists yet. This is the deliberate v2.2.X deferral named in the brief — correctly implemented.

4. **Pre-existing full-suite failures NOT attributable to Phase 18:** git diff over the Phase 18 commit range touches none of accounts/auto-detect/parseMarkdown/recalculateIntensity. Confirmed unrelated, per brief.

### Human Verification Required

The following 5 behaviors are code-complete and correctly wired but can only be confirmed on a live App Runner deploy against the canonical `example-org/teamsync-modules` repo. The operator runbook `18-VERIFICATION.md` (13 scenarios) is the acceptance gate that covers all of these.

1. **Install + enable Guides/Resources (live)** — module list shows both; enabling adds navbar entry; `/modules/org.example.guides` renders the canonical `guides/` listing.
2. **Content fetch + cache 304 round-trip** — fresh → cache_hit → cache_304 (no payload re-store) against real GitHub conditional requests.
3. **Canonical-repo seed first commit** — POST /api/modules/seed (host) materializes `main` via README-first then sub-folders; re-run idempotent.
4. **Share-publicly round-trip** — member request → real host-assigned GitHub Issue → host accept (App-bot commit to sub-folder + close) / host deny (close, no commit); member accept/deny → 403.
5. **LM5 navbar chrome preservation (live browser)** — Projects/Team/Inbox/Digest + bell + profile dropdown all intact; module entries appear after Digest.

### Gaps Summary

No code-level gaps. All 12 MODULE requirements are substantively implemented, wired end to end, and pass their unit tests + type check. The framework correctly enforces the security seams that matter (scope check before dispatch, route-level scope-intersection invariant, host-role gating on accept/deny/seed, path-traversal guards on manifest + commit, sandbox-ready module-side decoupling). Status is `human_needed` solely because 5 behaviors require a live deploy to observe — there is no failing or missing code. The phase goal is achieved at the code level; final acceptance awaits the operator UAT runbook (`18-VERIFICATION.md`).

---

_Verified: 2026-05-26T21:00:00Z_
_Verifier: Claude (gsd-verifier) — goal-backward auto-verification_
