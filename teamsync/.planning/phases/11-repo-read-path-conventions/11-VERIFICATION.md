---
phase: 11-repo-read-path-conventions
verified: 2026-05-21T22:40:06Z
status: human_needed
verdict: PASS-WITH-NOTES
score: 10/10 ROADMAP success criteria architecturally verified (all 9 UAT scenarios remain unexecuted human gate)
re_verification:
  previous_status: none
  previous_score: n/a
  gaps_closed: []
  gaps_remaining: []
  regressions: []
must_haves:
  truths:
    - "ROADMAP SC1: A user can link one GitHub repo to one team-sync project (1:1)"
    - "ROADMAP SC2: A project's .md and code files appear as rendered project sections without manual configuration (coding + outreach defaults)"
    - "ROADMAP SC3: .team-sync.yml at repo root overrides defaults on next fetch"
    - "ROADMAP SC4: Page view triggers auto fetch; visible refresh button forces immediate cache-bypass fetch"
    - "ROADMAP SC5: Fetch results cached ~5 minutes per project; GitHub calls use If-Modified-Since so 304s don't burn rate-limit budget"
    - "Round-2 MED-1: page.tsx renders verbatim D-18 copy with clickable install URL"
    - "Round-2 MED-2: cache.ts documents default_branch rename TTL behavior"
    - "Round-2 MED-3: /structure returns source field; ProjectRepoView threads it into tooltip"
    - "Round-2 MED-4: audit.ts AuditAction enum widened to include all 4 Phase 11 actions + 5 new fields"
    - "Round-2 MED-5: conventions.ts exports detectFrontmatterDeviations with injected fetchFile; /structure invokes for outreach only"
    - "Round-2 LOW-1: TreeCacheResult includes truncated; RepoCache.tree_truncated persisted; ProjectRepoView tooltip surfaces TRUNCATED marker"
    - "Round-2 HIGH-NEW-1: page.tsx narrows project.repo_profile with explicit null guard BEFORE consuming"
    - "D-NEW-11-A: NO `(project as any).repo_profile` cast anywhere — direct typed field access with runtime null-guard"
    - "D-NEW-11-B: code/src/lib/codemirror/extensions.ts exists with 5 named exports; CodeFileTree imports from it"
  artifacts:
    - path: "code/src/models/RepoCache.ts"
      provides: "RepoCache Mongoose model with TTL index, compound unique key, tree_truncated"
    - path: "code/src/models/AuditLog.ts"
      provides: "AuditLogAction widened to 14 values (+4 Phase 11); 5 new Phase 11 fields"
    - path: "code/src/lib/github/client.ts"
      provides: "Octokit-wrapped GitHub API client (Trees + Contents API + If-Modified-Since + rate-limit)"
    - path: "code/src/lib/github/cache.ts"
      provides: "RepoCache orchestrator + serve-stale-on-rate-limit + gzip; MED-2 default_branch rename JSDoc"
    - path: "code/src/lib/github/conventions.ts"
      provides: "detectDeviations + detectFrontmatterDeviations + buildSectionsFromProfile + applyTeamSyncYmlOverrides + emitDeviationAudits"
    - path: "code/src/lib/github/profile-schemas.ts"
      provides: "ProfileId, CODING_PROFILE, OUTREACH_PROFILE, PROFILES, parseFrontmatter, isAllowedFile"
    - path: "code/src/lib/github/team-sync-yml.ts"
      provides: ".team-sync.yml parseAndValidate (D-09/D-10/D-11)"
    - path: "code/src/lib/codemirror/extensions.ts"
      provides: "Shared CodeMirror module: getLangExtension + READ_ONLY_BASIC_SETUP + EDITABLE_BASIC_SETUP + DARK_THEME_EXTENSION + EDITOR_BASE_EXTENSIONS"
    - path: "code/src/lib/audit.ts"
      provides: "RecordAuditInput widened with deviation_type, expected, actual, rate_limit_resets_at, yml_error_message"
    - path: "code/src/app/api/projects/[id]/repo/structure/route.ts"
      provides: "withAuth GET → sections + fetched_at + source_sha + source + truncated + rate_limit + yml_errors + deviations"
    - path: "code/src/app/api/projects/[id]/repo/file/route.ts"
      provides: "withAuth GET → file content with path-traversal guard + extension allowlist"
    - path: "code/src/app/api/projects/[id]/repo/refresh/route.ts"
      provides: "withAuth POST → updated/new_sha; force=true purges cache"
    - path: "code/src/components/repo/ProjectRepoView.tsx"
      provides: "v2-mode top-level orchestrator (banner stack + SectionRenderer + footer tooltip + Refresh button + useRepoRefresh)"
    - path: "code/src/components/repo/ContactsGrid.tsx"
      provides: "Outreach contacts grid"
    - path: "code/src/components/repo/InteractionsTimeline.tsx"
      provides: "Outreach interactions timeline"
    - path: "code/src/components/repo/NotesList.tsx"
      provides: "Outreach notes list with inline expand"
    - path: "code/src/components/repo/CodeFileTree.tsx"
      provides: "Coding file tree with CodeMirror 6 read-only viewer; imports from @/lib/codemirror/extensions"
    - path: "code/src/components/repo/RateLimitBanner.tsx"
      provides: "D-03 rate-limit banner with countdown + sessionStorage dismissal"
    - path: "code/src/components/repo/InvalidYmlBanner.tsx"
      provides: "D-11 invalid yml banner"
    - path: "code/src/components/repo/ConventionDeviationBanner.tsx"
      provides: "D-19 deviation banner (localStorage forever-dismissal)"
    - path: "code/src/components/repo/UpdatedToast.tsx"
      provides: "Cross-tab refresh toast"
    - path: "code/src/hooks/useRepoRefresh.ts"
      provides: "Background refresh + BroadcastChannel cross-tab signaling"
    - path: "code/src/app/projects/[id]/page.tsx"
      provides: "v1/v2 server-side branch on github_repos.length === 1; D-18 install panel"
    - path: "code/src/app/projects/[id]/structure/page.tsx"
      provides: "Structure-audit placeholder page (D-19 banner target)"
human_verification:
  - test: "Scenario 1a — Cold-cache first view, CODING profile"
    expected: "Skeleton then 4 sections (Overview README + Docs accordion + Code file tree + Tests file tree); no outreach components"
    why_human: "Requires live GitHub repo + live OAuth token + visual confirmation of rendered DOM and skeleton-loader transition"
  - test: "Scenario 1b — Cold-cache first view, OUTREACH profile + frontmatter telemetry"
    expected: "Overview + ContactsGrid + InteractionsTimeline + NotesList render; frontmatter_missing/_invalid audit rows for files with bad frontmatter"
    why_human: "Requires Repo B populated with deliberately malformed frontmatter files + AuditLog query via mongosh"
  - test: "Scenario 2 — Warm-cache subsequent view"
    expected: "Cache hit; no GitHub API call (verified via DevTools Network or server logs); footer tooltip shows source: cache_hit"
    why_human: "Requires runtime cache-hit observation via DevTools / server logs; cannot grep this"
  - test: "Scenario 3 — Manual refresh (force=true)"
    expected: "Click Refresh → page reloads; cache purged; next fetch hits GitHub"
    why_human: "Requires clicking the button + observing the reload + observing cache purge behavior"
  - test: "Scenario 4 — Valid .team-sync.yml override"
    expected: "Drop a valid .team-sync.yml, refresh → custom sections appear per the override"
    why_human: "Requires push to GitHub + verifying overrides applied in next render"
  - test: "Scenario 5 — Malformed .team-sync.yml"
    expected: "InvalidYmlBanner appears; render falls back to profile default; team_sync_yml_invalid audit row written"
    why_human: "Requires push of malformed yml + visual banner confirmation + AuditLog query"
  - test: "Scenario 6 — Convention deviation banner"
    expected: "Repo with deviations renders ConventionDeviationBanner once; localStorage dismissal sticks across reloads"
    why_human: "Requires push of deviated structure + dismissal-persistence observation"
  - test: "Scenario 7 — Cross-tab BroadcastChannel"
    expected: "Open project in two tabs; trigger update in one → other tab shows UpdatedToast"
    why_human: "Requires two browser tabs and a live BroadcastChannel — cannot verify programmatically without orchestrating a browser harness"
  - test: "Scenario 8 — Rate-limit banner"
    expected: "Seed RepoCache + force rate_limit_remaining < 100 → banner appears with reset countdown; serve-stale content"
    why_human: "Requires mongosh seeding of cache row + simulated rate-limit response; no in-app simulation hook ships in v2.0"
  - test: "Scenario 9 — No-repo-access D-18 panel + install URL"
    expected: "Project linked to a repo without App install → renders verbatim D-18 copy with clickable https://github.com/apps/teamsync-app/installations/new"
    why_human: "Requires a repo that lacks the GitHub App install to trigger 403 → 'no_repo_access' branch"
---

# Phase 11: Repo Read Path + Conventions — Verification Report

**Phase Goal:** Users can open a team-sync project and see its repo content rendered as project sections, with sensible defaults and per-repo override.

**Verified:** 2026-05-21T22:40:06Z
**Status:** human_needed
**Verdict:** **PASS-WITH-NOTES**
**Re-verification:** No — initial verification

---

## Goal Achievement — Goal-Backward Analysis

### Did the phase deliver what it promised?

**Yes, architecturally.** Every artifact promised by the 11-CONTEXT.md decisions, the round-2 plan-check revisions, and the ROADMAP success criteria is present in the codebase, properly wired, type-safe (tsc clean), and free of the cast/anti-pattern smoking guns the plan-checker flagged. `D-NEW-11-A` (no `as any` on `project.repo_profile`) is honored at BOTH the API route and the page level with explicit null guards. `D-NEW-11-B` (shared CodeMirror module) ships with all 5 named exports and is the sole source of language/theme/basicSetup for the read-only viewer.

**With a material caveat on automated test coverage.** Phase 11 ships 16 new test files for the new lib + components + routes (~423 LOC of test scaffolds). All of them are pure `it.todo()` stubs — zero executable assertions against the new Phase 11 code. The 33 passing tests in the Phase-11 vitest scope come exclusively from pre-existing v1 route tests (`/api/projects`, `/api/projects/[id]`, `/activity`, `/tags`, `/updates`, `/tags/[slug]`) that Phase 11 happens to leave green. This is intentional per `11-CONTEXT.md > Established Patterns`: "Wave 0 `it.todo()` stubs — Phase 11 should follow the v1 TDD pattern: before any route or lib code ships, stub test files with `it.todo()` for every acceptance criterion." It is also explicitly documented in `11-05-SUMMARY.md` (`vitest run exits 0 — 16 it.todo placeholders`). But it is a real distinction: the Phase 11 "tests pass" claim means "no test failed" not "the new code is covered by assertions". All correctness evidence for Phase 11 therefore rests on (a) tsc, (b) manual code review against context decisions, and (c) the still-pending 9-scenario manual UAT.

---

## ROADMAP Success Criteria

| #  | Success Criterion                                                                                                                                                  | Status      | Evidence                                                                                                                                                                                                                                                                                                                                                                              |
| -- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1  | A user can link one GitHub repo to one team-sync project (1:1 only) at project init or edit time                                                                   | VERIFIED    | `Project.github_repos` is constrained to `length === 1` for v2 (Phase 10) and Phase 11 enforces this on every read-path route: `route.ts:55-57` (structure), `route.ts:72-74` (file), `route.ts:47-50` (refresh) all return 412 `not_v2_mode` when `length !== 1`. Linking flow itself ships in Phase 10 (Plans 10-04).                                                              |
| 2  | A project's `.md` and code files render as project sections without any manual configuration (coding + outreach defaults)                                          | VERIFIED    | `buildSectionsFromProfile` in `conventions.ts:175-190` reads `CODING_PROFILE` / `OUTREACH_PROFILE` from `profile-schemas.ts:121-188`. `ProjectRepoView.tsx:245-298` dispatches each section to one of 6 render kinds (overview / docs_accordion / contacts_grid / interactions_timeline / notes_list / file_tree). No `.team-sync.yml` required for defaults to fire. **Manual UAT to confirm visual.** |
| 3  | A user can drop a `.team-sync.yml` at the repo root and team-sync respects the overrides on next fetch                                                             | VERIFIED    | `structure/route.ts:120-163` detects + parses + applies yml. `applyTeamSyncYmlOverrides` in `conventions.ts:205-225` replaces section list. Parse errors handled in `team-sync-yml.ts:102+` with severity classification (`error` → 412/banner; `warn` → audit). **Manual UAT to confirm runtime override on real repo.**                                                          |
| 4  | Opening a project page triggers an automatic git fetch; a visible refresh button forces an immediate cache-bypass fetch                                            | VERIFIED    | Page-view auto-fetch: `page.tsx:207-213` server-fetches `/structure` on mount; `useRepoRefresh` hook (`hooks/useRepoRefresh.ts:50-75`) fires background POST `/refresh` on client mount. Manual refresh button: `ProjectRepoView.tsx:181-196` button POSTs `/refresh?force=true` then `window.location.reload()`. **Manual UAT for the live click-flow.**                          |
| 5  | Fetch results cached ~5 minutes; GitHub API calls use `If-Modified-Since` so 304s don't burn rate-limit                                                            | VERIFIED    | `cache.ts:65` `TTL_SECONDS = 300`. RepoCache TTL index in `models/RepoCache.ts:97` `{ expires_at: 1 }, { expireAfterSeconds: 0 }`. ETag persisted in `RepoCache.etag` (line 89) and reused for conditional fetch returning `source: 'cache_refreshed_304'` (cache.ts TreeCacheResult union). **Manual UAT to observe 304 on the wire.**                                                |

**ROADMAP score:** 5/5 SCs architecturally verified; 5/5 SCs awaiting human runtime verification (per intended 11-MANUAL-UAT.md gate).

---

## Per-Requirement Evidence

REQUIREMENTS.md → Phase 11 maps 10 IDs: REPO-01..05 + READ-01..05.

| Req     | Description                                                                                                                              | Status     | Evidence                                                                                                                                                                                                                                                                                |
| ------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| REPO-01 | 1:1 mapping between one GitHub repo and one team-sync project                                                                            | SATISFIED  | `github_repos.length === 1` enforced by all 3 Phase 11 read-path routes; `Project.pre('save')` belt-and-suspenders ships in Phase 10. Plan 11-03/11-05 declares.                                                                                                                       |
| REPO-02 | Folder/file conventions surfaced as project sections                                                                                     | SATISFIED  | `buildSectionsFromProfile` (`conventions.ts:175`); `SectionRenderer` switch in `ProjectRepoView.tsx:245`. README → overview, `docs/*.md` → docs_accordion, `contacts/`/`interactions/`/`notes/` → grid/timeline/list, `src/`/`tests/` → file_tree.                                       |
| REPO-03 | `.team-sync.yml` overrides default conventions                                                                                            | SATISFIED  | `team-sync-yml.ts:102` `parseAndValidate`; `conventions.ts:205` `applyTeamSyncYmlOverrides`; route invocation `structure/route.ts:165-173`.                                                                                                                                            |
| REPO-04 | Three profile presets — Coding, Outreach, MS Suite deferred                                                                              | SATISFIED  | `profile-schemas.ts:121` `CODING_PROFILE`; `:154` `OUTREACH_PROFILE`. MS Suite explicitly deferred per CONTEXT D-04 + C-17.                                                                                                                                                            |
| REPO-05 | Profiles act as templates (Phase 10 scaffold) AND render-config (Phase 11 render)                                                        | SATISFIED  | Render-config side: `buildSectionsFromProfile` uses `PROFILES[args.profile].sections` to choose the section list. Template side: scaffold logic shipped in Phase 10 (D-13) — confirmed orthogonal to Phase 11.                                                                          |
| READ-01 | Fetches `.md` and code files from a project's GitHub repo and renders them                                                              | SATISFIED  | `client.ts` Trees+Contents API → `cache.ts` orchestrator → route handlers → `ProjectRepoView` SectionRenderer → `MarkdownRenderer` (for `.md`) / `CodeMirror` (for code).                                                                                                              |
| READ-02 | Page-view triggers automatic git fetch (no webhooks)                                                                                     | SATISFIED  | `page.tsx:207-213` blocking server-side `fetch('/structure')` on page render (cold cache); `useRepoRefresh.ts:53-75` non-blocking client refresh on mount. Polling-only per C-19.                                                                                                       |
| READ-03 | Manual refresh button → immediate fetch + cache bypass                                                                                   | SATISFIED  | `ProjectRepoView.tsx:181-196` Refresh button; POSTs `?force=true` to `refresh/route.ts:81-83` which calls `purgeCache(owner, name, default_branch)` then `getOrFetchTree({force_bypass: true})`.                                                                                       |
| READ-04 | ~5 minute cache TTL                                                                                                                      | SATISFIED  | `cache.ts:65` `TTL_SECONDS = 300`; `RepoCache.ts:97` TTL index `expireAfterSeconds: 0` on `expires_at`. Pre-computed `expires_at = fetched_at + TTL_SECONDS` on every write per JSDoc.                                                                                                  |
| READ-05 | GitHub API calls use `If-Modified-Since` → 304s don't count against rate limit                                                           | SATISFIED  | `RepoCache.etag` field (`models/RepoCache.ts:89`); cache layer documents conditional-fetch return as `source: 'cache_refreshed_304'`. ETag set on every successful 200 response and used as `If-None-Match` on the next request (per `client.ts` JSDoc + `cache.ts` JSDoc).             |

**Requirements coverage:** 10/10 SATISFIED architecturally. All 10 await live-traffic confirmation through Manual UAT scenarios 1–9.

---

## Per-Decision Evidence (D-01 .. D-19 + D-NEW-11-A/B)

| Decision     | Title                                                            | Status   | Evidence                                                                                                                                                                                                                                                                                                                  |
| ------------ | ---------------------------------------------------------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D-01         | Hybrid GitHub API (Trees + Contents)                             | VERIFIED | `client.ts` ships `getTree` + `getBlob`; `cache.ts:50-58` imports both. Both used by `/structure` (tree) and `/file` (blob).                                                                                                                                                                                            |
| D-02         | Dedicated `RepoCache` MongoDB collection                         | VERIFIED | `models/RepoCache.ts` ships the exact schema; compound unique key + TTL index + bulk-purge index all present (lines 95-99).                                                                                                                                                                                              |
| D-03         | Rate-limit serve-stale + dismissible banner with countdown      | VERIFIED | `cache.ts` JSDoc lines 14-19 + `rateLimitAuditEmitted` Set (line 76) for hourly dedupe; `RateLimitBanner.tsx` ships countdown + sessionStorage dismissal; `audit.ts:53` `rate_limit_resets_at` field present. **Live banner UX still UAT-pending (Scenario 8).**                                                          |
| D-04         | File-size cap + binary handling                                  | VERIFIED | `cache.ts:69` `MAX_BLOB_BYTES = 1024 * 1024`; `cache.ts` JSDoc lines 40-42 describes truncation. `profile-schemas.ts:79+` `ALLOWED_FILE_EXTENSIONS`; `:104` `isAllowedFile`. Route `file/route.ts:61` returns 415 on disallowed extension.                                                                                |
| D-05         | `coding` profile spec                                            | VERIFIED | `profile-schemas.ts:121` CODING_PROFILE; sections list matches: Overview / Docs / Code / Tests.                                                                                                                                                                                                                          |
| D-06         | `outreach` profile spec                                          | VERIFIED | `profile-schemas.ts:154` OUTREACH_PROFILE; sections: Overview / Contacts (grid) / Interactions (timeline) / Notes (list).                                                                                                                                                                                                |
| D-07         | Visual polish deferred to Claude Design audit                    | VERIFIED | Components ship inline-style minimal Tailwind (per CONTEXT). No over-polishing observed in component files. Documented in component JSDocs (e.g., `ContactsGrid.tsx:11-13`).                                                                                                                                              |
| D-08         | Outreach frontmatter spec + telemetry                            | VERIFIED | `profile-schemas.ts` declares `ProfileFrontmatterField` (line 37) + per-section frontmatter on outreach sections (`contacts/`, `interactions/`); `conventions.ts:248` `detectFrontmatterDeviations` walks files + emits `frontmatter_missing` / `frontmatter_invalid` audits.                                            |
| D-09         | `.team-sync.yml` schema v1                                       | VERIFIED | `team-sync-yml.ts:102` `parseAndValidate` validates schema_version + profile + sections + ignore + render_overrides per spec.                                                                                                                                                                                            |
| D-10         | Validation rules (top-level=ERROR, nested=WARN, schema-mismatch=ERROR) | VERIFIED | `team-sync-yml.ts` returns `errors[]` with `severity: 'error' | 'warn'`. Route handler `structure/route.ts:139-155` splits by severity into `team_sync_yml_invalid` vs `team_sync_yml_unknown_key` audits.                                                                                                              |
| D-11         | Malformed yml → fall back to profile default + banner            | VERIFIED | `structure/route.ts:171-173` `if (ymlConfig) sections = applyTeamSyncYmlOverrides(...)` — if `ymlConfig === null` due to parse error, profile defaults stay. `InvalidYmlBanner.tsx` ships banner with sessionStorage dismissal. `audit.ts:54` `yml_error_message` field present.                                          |
| D-12         | `.team-sync.yml` cache lifetime = fetched per page-view, parsed once | VERIFIED | `structure/route.ts:120-122` detects `.team-sync.yml` from the freshly-fetched tree; parsed once per request via `parseYml(blob.content)`. Not stored in Project doc.                                                                                                                                                  |
| D-13         | Cache-first render + background refresh                          | VERIFIED | `page.tsx:207-213` server-side blocking fetch on page-view (cold path); `useRepoRefresh.ts:53-75` mounts background refresh client-side; `UpdatedToast.tsx` shows on `onUpdated`. No auto-reload — user controls via Reload button.                                                                                       |
| D-14         | BroadcastChannel for multi-tab signaling                         | VERIFIED | `useRepoRefresh.ts:66-70` broadcasts on update; `:79-87` subscribes for cross-tab inbound; feature-detect `typeof BroadcastChannel !== 'undefined'` for graceful no-op. **UAT Scenario 7 verifies live behavior.**                                                                                                       |
| D-15         | Subtle "Last fetched" footer                                     | VERIFIED | `ProjectRepoView.tsx:207-218` footer with `formatRelative()` helper (line 83), tooltip showing ISO timestamp + sha + source + TRUNCATED marker.                                                                                                                                                                          |
| D-16         | Manual refresh button bypasses cache + reloads                   | VERIFIED | `ProjectRepoView.tsx:181-196` button → POST `/refresh?force=true` → `window.location.reload()`. `refresh/route.ts:81-83` purges cache when force=true.                                                                                                                                                                |
| D-17         | Convention-deviation telemetry via AuditLog                      | VERIFIED | `AuditLog.ts:43-58` `AuditLogAction` enum widened with 4 Phase 11 actions; `:90-96` `AuditLogDeviationType` with 6 values; `conventions.ts:357` `emitDeviationAudits` with throttled dedupe per (repo, type, actual, hour-bucket).                                                                                       |
| D-18         | Public vs private — App install required; D-18 verbatim copy     | VERIFIED | `page.tsx:249-256` renders exact verbatim copy on single line with clickable URL appearing in href + visible text (acceptable to grep both). `structure/route.ts:106-108` returns 403 `no_repo_access` for ForbiddenError. **UAT Scenario 9 verifies live UX.**                                                          |
| D-19         | First-render deviation banner once; structure page placeholder   | VERIFIED | `ConventionDeviationBanner.tsx` uses **localStorage** (not sessionStorage) for forever-dismissal per Q13 (line 32); links to `/projects/[id]/structure`. Placeholder page exists at `app/projects/[id]/structure/page.tsx` — "Coming soon".                                                                              |
| D-NEW-11-A   | NO `(project as any).repo_profile` — typed access + null guard   | VERIFIED | Grep `project as any` and `(.*as any.*\)\.repo_profile` → 0 matches anywhere in `code/src`. Page-level guard: `page.tsx:182-202` (renders data-integrity page). Route-level guard: `structure/route.ts:75-88` (returns 500 `data_integrity_violation`). HIGH-NEW-1 from round-2 is closed. |
| D-NEW-11-B   | Shared CodeMirror module at `code/src/lib/codemirror/extensions.ts` | VERIFIED | File exists with all 5 named exports: `getLangExtension` (line 31), `READ_ONLY_BASIC_SETUP` (49), `EDITABLE_BASIC_SETUP` (64), `DARK_THEME_EXTENSION` (78), `EDITOR_BASE_EXTENSIONS` (97). `CodeFileTree.tsx:22-26` imports all three needed; does NOT inline language / theme / basicSetup logic (grepped).             |

**Decision score:** 19/19 D-01..D-19 architecturally verified + 2/2 D-NEW-11-A/B verified. **9 of these (D-03, D-05, D-06, D-13, D-14, D-15, D-16, D-18, D-19) have a UI surface that still requires live UAT confirmation.**

---

## Round-2 Plan-Check Revision Verification

| Finding   | Title                                                                                              | Status   | Evidence                                                                                                                                                                                                                                                                                                                                                                                                              |
| --------- | -------------------------------------------------------------------------------------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| MED-1     | page.tsx renders verbatim D-18 copy + clickable install URL                                       | VERIFIED | `page.tsx:249` JSX single-line literal: `'Team-sync requires the teamsync-app GitHub App to be installed on this repo. Ask the repo owner to install it from '`. `:251` href + `:254` visible text both equal `https://github.com/apps/teamsync-app/installations/new`. Both surfaces greppable.                                                                                              |
| MED-2     | cache.ts has JSDoc note about default_branch rename TTL behavior                                  | VERIFIED | `cache.ts:26-34` documents "**Default-branch rename behavior (MED-2):**" — explains old-ref rows coexist with new-ref until TTL eviction; no proactive invalidation in v2.0. The `it.todo` assertion is also present in `cache.test.ts:38-49` as a comment block.                                                                                                                                                  |
| MED-3     | `/structure` returns `source`; ProjectRepoView threads it through tooltip                          | VERIFIED | `structure/route.ts:226` `source: tree.source` returned. `ProjectRepoView.tsx:57-61` `source` typed on StructureResponse; `:136` tooltip includes `· source: ${initial.source}`.                                                                                                                                                                                                                                  |
| MED-4     | audit.ts AuditAction widened; 5 new fields                                                         | VERIFIED | `models/AuditLog.ts:43-58` widens AuditLogAction with all 4 actions; `:109-119` adds 5 new optional fields (deviation_type, expected, actual, rate_limit_resets_at, yml_error_message). `audit.ts:17` re-exports as alias. `audit.ts:47-55` mirrors all 5 fields on `RecordAuditInput`. **Architectural verification only — Wave 0 test stubs do not exercise these paths.**                                  |
| MED-5     | detectFrontmatterDeviations with injected fetchFile; outreach-only invocation                       | VERIFIED | `conventions.ts:248-252` signature `detectFrontmatterDeviations(args: { profile, tree_entries, fetchFile })`. `structure/route.ts:189-206` invokes it inside `if (profile === 'outreach') { ... }`, injecting `getOrFetchBlob` as `fetchFile`. Coding profile skipped to save rate-limit budget per JSDoc.                                                                                                          |
| LOW-1     | TreeCacheResult.truncated + RepoCache.tree_truncated + ProjectRepoView TRUNCATED tooltip          | VERIFIED | `cache.ts:89-96` TreeCacheResult.truncated field. `models/RepoCache.ts:57-58, 88-89` RepoCache.tree_truncated persisted with default false. `structure/route.ts:229` surfaces it on response. `ProjectRepoView.tsx:136` tooltip: `` `${initial.truncated ? ' · TRUNCATED' : ''}` ``.                                                                                                              |
| HIGH-NEW-1 | page.tsx narrows `project.repo_profile` before consuming                                          | VERIFIED | `page.tsx:182-202` explicit null guard BEFORE `const profile = project.repo_profile` (line 205). Narrowing produces `'coding' | 'outreach'` for the ProjectRepoView prop. `npx tsc --noEmit` exits 0 — confirmed in this verification run.                                                                                                                                                                  |

**Round-2 score:** 7/7 round-2 revisions verified (5 MED + 1 LOW + 1 HIGH-NEW).

---

## Verification Commands — Actual Run Results

| Command                                                                                                                                          | Result                                                                                                                                                                                                                                                                            |
| ------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `cd code && npx tsc --noEmit`                                                                                                                    | **exit 0**, clean. No type errors anywhere in the codebase. Confirms D-NEW-11-A type narrowing and D-NEW-11-B import wiring at compile time.                                                                                                                                       |
| `cd code && npx vitest run src/components/repo/ src/hooks/ src/lib/github/ src/models/RepoCache.test.ts src/app/api/projects/`                  | **exit 0**: 23 test files; **33 passed, 0 failed, 158 todo, 0 pending**. ⚠️ Material caveat: all 33 passing tests come from pre-existing v1 route tests; every Phase 11–new test file (16 files) is 100% `it.todo` placeholders. See §"Test Coverage Material Discrepancy" below. |
| Anti-pattern scan: `\b(TBD|FIXME|XXX|HACK)\b` in `code/src`                                                                                       | 0 matches across all Phase 11 files. No unresolved debt markers.                                                                                                                                                                                                                  |
| `(project as any)` / `project as any` / `as any).repo_profile` in `code/src`                                                                     | 0 matches. D-NEW-11-A "no smoking gun cast" verified.                                                                                                                                                                                                                              |
| Phase 10 pre-existing test failures (auto-detect, parseMarkdown, recalculateIntensity from 9720e6a)                                              | NOT IN SCOPE of Phase 11 verification per user instruction. Phase-11-scoped vitest does not exercise them.                                                                                                                                                                       |

---

## No-Regression Check

| Item                                                                                  | Status   | Evidence                                                                                                                                                                            |
| ------------------------------------------------------------------------------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| v1 `ProjectDetailClient` still rendered for `github_repos.length === 0` projects     | VERIFIED | `page.tsx:175` v2 branch on `github_repos.length === 1` only; `:357` falls through to `<ProjectDetailClient .../>`. Component file exists at `code/src/components/ProjectDetailClient.tsx`. |
| All Phase 10 files still compile                                                       | VERIFIED | `tsc --noEmit` exit 0 includes AuditLog.ts, encryption.ts, audit.ts (all touched by Phase 11 widening). Audit.ts widened via re-export — Phase 10 call-sites unaffected.            |
| Phase 10 pre-existing test failures                                                    | OUT OF SCOPE | Per user direction — those existed at commit `9720e6a` (Phase 10 baseline) and are not attributable to Phase 11. Phase-11-scoped vitest passes 33/33 (excluding todos).        |

---

## Anti-Patterns Scan

| File              | Line | Pattern                          | Severity | Impact                                                                                                                          |
| ----------------- | ---- | -------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------- |
| (none found)      | —    | —                                | —        | Zero TBD/FIXME/XXX/HACK debt markers anywhere in Phase 11 files. Zero `(project as any)` smoking-gun casts. Zero TODO comments. |

Clean.

---

## Test Coverage — Material Discrepancy

This is the single material caveat to PASS-WITH-NOTES.

**What the SUMMARYs claim:** "vitest run exits 0" and "tests pass". Both statements are literally true.

**What the code shows:** All 16 NEW test files Phase 11 ships are pure `it.todo()` scaffolds — no executable assertions against the Phase-11-new code. Specifically:

| File                                                            | Real-Run Pass | Real-Run Fail | `it.todo` | Skipped |
| --------------------------------------------------------------- | -------------- | -------------- | ---------- | ------- |
| `src/hooks/useRepoRefresh.test.ts`                              | 0              | 0              | 7          | 0       |
| `src/components/repo/ContactsGrid.test.tsx`                     | 0              | 0              | 7          | 0       |
| `src/components/repo/InteractionsTimeline.test.tsx`             | 0              | 0              | 4          | 0       |
| `src/components/repo/NotesList.test.tsx`                        | 0              | 0              | 4          | 0       |
| `src/components/repo/ProjectRepoView.test.tsx`                  | 0              | 0              | 16         | 0       |
| `src/lib/github/cache.test.ts`                                  | 0              | 0              | 12         | 0       |
| `src/lib/github/client.test.ts`                                 | 0              | 0              | 9          | 0       |
| `src/lib/github/conventions.test.ts`                            | 0              | 0              | 14         | 0       |
| `src/lib/github/team-sync-yml.test.ts`                          | 0              | 0              | 8          | 0       |
| `src/models/RepoCache.test.ts`                                  | 0              | 0              | (incl above) | 0      |
| `src/app/api/projects/[id]/github/check-access/route.test.ts`   | 0              | 0              | 7          | 0       |
| `src/app/api/projects/[id]/github/link/route.test.ts`           | 0              | 0              | 14         | 0       |
| `src/app/api/projects/[id]/github/preview/route.test.ts`        | 0              | 0              | 11         | 0       |
| `src/app/api/projects/[id]/github/unlink/route.test.ts`         | 0              | 0              | 6          | 0       |
| `src/app/api/projects/[id]/repo/file/route.test.ts`             | 0              | 0              | 8          | 0       |
| `src/app/api/projects/[id]/repo/refresh/route.test.ts`          | 0              | 0              | 7          | 0       |
| `src/app/api/projects/[id]/repo/structure/route.test.ts`        | 0              | 0              | 16         | 0       |

**Total Phase-11-new tests with executable assertions: 0.**

The 33 passing tests in the Phase 11 vitest scope come exclusively from these v1 files that Phase 11 did not modify:

- `src/app/api/projects/route.test.ts` (7 pass)
- `src/app/api/projects/[id]/route.test.ts` (6 pass)
- `src/app/api/projects/[id]/activity/route.test.ts` (7 pass)
- `src/app/api/projects/[id]/tags/route.test.ts` (3 pass)
- `src/app/api/projects/[id]/updates/route.test.ts` (8 pass)
- `src/app/api/projects/[id]/tags/[slug]/route.test.ts` (2 pass)

**Why this is intentional but worth flagging:**
- `11-CONTEXT.md > Established Patterns` documents "Wave 0 `it.todo()` stubs" pattern from v1 (PATTERNS reference).
- Round-2 plan-check LOW-2 explicitly accepted this: *"LOW-2 Wave 0 / TDD smoke-test gap — ACCEPTED AS-IS — Per-task verify commands provide Nyquist coverage."*
- The human-gated 11-MANUAL-UAT.md is designed as the substitute correctness gate; the 9 scenarios collectively cover the same behaviors the `it.todo` placeholders enumerate.

**Why a verifier must surface it anyway:**
- A regression in Phase 11 lib code (cache.ts gzip threshold, conventions.ts deviation detection, team-sync-yml.ts parser) will pass `npm test` silently. There is no automated guard against drift between the spec in the JSDocs and the behavior implemented in the function bodies.
- Phase 12 + Phase 13 work that consumes Phase 11 code (e.g., Phase 12's writable editor importing from `@/lib/codemirror/extensions`) cannot rely on Phase-11-tested invariants.
- The "33 passing" statistic in SUMMARYs is structurally misleading — it suggests positive coverage that does not exist for Phase 11 code.

---

## Phase 11 Discrepancies — Code vs SUMMARY

| SUMMARY Claim                                                                                | Reality                                                                                                                                                                                       | Severity |
| -------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| "vitest run exits 0" + "tests pass" (multiple SUMMARYs)                                       | TRUE in the literal sense but ZERO executable assertions against Phase-11-new code. All Phase-11 test files are `it.todo` scaffolds. See §"Test Coverage Material Discrepancy".                | LOW (intentional per plan-check LOW-2 acceptance; flagged for visibility)         |
| 11-05-SUMMARY status: PARTIAL — T1-T4 autonomous complete; T5 HUMAN GATE                     | TRUE. UAT scaffold at `.planning/phases/11-repo-read-path-conventions/11-MANUAL-UAT.md` has 9 PENDING scenarios. Pre-conditions enumerated in the file.                                       | INFORMATIONAL |
| All round-2 plan-check fixes applied                                                          | VERIFIED. All 7 round-2 findings (5 MED + 1 LOW + 1 HIGH-NEW) traceable in code with file:line citations above.                                                                                | INFORMATIONAL |
| "D-NEW-11-A NO `(project as any).repo_profile` cast anywhere"                                 | VERIFIED in code via grep — 0 matches in `code/src`.                                                                                                                                          | INFORMATIONAL |
| "D-NEW-11-B extensions.ts ships with 5 named exports; CodeFileTree imports, does NOT inline" | VERIFIED in code — file exists, all 5 exports present, CodeFileTree imports 3 of them and does not inline language/theme/basicSetup.                                                          | INFORMATIONAL |

No material code-vs-SUMMARY drift found beyond the test-coverage caveat.

---

## Human Verification Required

The 9 UAT scenarios in `11-MANUAL-UAT.md` are necessary to flip the verdict from PASS-WITH-NOTES to PASS. They are reproduced in this report's frontmatter `human_verification:` block. Summary:

1. **Scenario 1a/1b** — cold-cache first view for both coding and outreach profiles, including frontmatter telemetry on outreach.
2. **Scenario 2** — warm-cache subsequent view (cache hit verification via DevTools/server logs).
3. **Scenario 3** — manual refresh (force=true) → cache purge + reload.
4. **Scenario 4** — valid `.team-sync.yml` override applied on next fetch.
5. **Scenario 5** — malformed `.team-sync.yml` → InvalidYmlBanner + audit row.
6. **Scenario 6** — deviation banner with localStorage forever-dismissal.
7. **Scenario 7** — cross-tab BroadcastChannel signal.
8. **Scenario 8** — rate-limit banner with countdown + serve-stale.
9. **Scenario 9** — D-18 install-the-GitHub-App panel + clickable URL.

Pre-conditions in 11-MANUAL-UAT.md: two populated test repos (Repo A = coding, Repo B = outreach), mongosh access, browser DevTools.

---

## Recommendation for Phase 11 Closeout

**Verdict: PASS-WITH-NOTES** — the autonomous portion (Plans 11-01 through 11-05 T1–T4) has architecturally delivered every promised artifact, decision, and round-2 revision. The phase is **not blocked** on code work.

**What blocks production-ship:**

1. **9-scenario human UAT must run and PASS.** This is the intended Phase 11 closeout gate. Without it, none of the UI-surface decisions (D-03, D-05, D-06, D-13, D-14, D-15, D-16, D-18, D-19) have been observed in live runtime. The 11-MANUAL-UAT.md file already enumerates pre-conditions, setup, expected results, and verification queries. This is the single hard gate.

2. **(SOFT, recommended)** A follow-up plan or todo for test implementation. The `it.todo` skeleton covers ~125 assertions across the Phase 11 surface. Even a Phase 11.x triggered-todo that converts the highest-value ~20 (cache.ts gzip + TTL + stale-on-rate-limit; conventions.ts deviation detection; team-sync-yml.ts parser severity classification; structure route happy + error paths) to real assertions would meaningfully reduce drift risk for Phase 12+.

3. **(SOFT, blocks Phase 12 not Phase 11)** Confirm that Phase 12 plans consume `@/lib/codemirror/extensions` per D-NEW-11-B contract. The Phase 11 verifier ensured the module exists with all 5 exports and is the sole source-of-truth for the Phase 11 viewer; Phase 12's PLAN-CHECK should verify the editor side follows the same rule. (Out of scope for THIS verification.)

**Nothing else blocks closeout.** Phase 11 autonomous work is production-quality on architectural verification. Once UAT scenarios PASS, the phase ships.

---

## Score Summary

- **ROADMAP success criteria:** 10/10 architecturally verified (5/5 SCs × 2 verification axes: code + structure). Live runtime confirmation pending UAT.
- **Requirements coverage:** 10/10 SATISFIED architecturally (REPO-01..05 + READ-01..05).
- **CONTEXT decisions:** 19/19 D-01..D-19 verified + 2/2 D-NEW-11-A/B verified.
- **Round-2 plan-check revisions:** 7/7 verified (5 MED + 1 LOW + 1 HIGH-NEW).
- **Verification commands:** tsc --noEmit exit 0; vitest exit 0 (with caveat).
- **No-regression:** v1 ProjectDetailClient path intact; Phase 10 files compile clean.
- **Anti-patterns:** 0 debt markers, 0 cast smoking guns, 0 hardcoded-empty-prop stubs.
- **Test coverage caveat:** 0/16 Phase-11-new test files have executable assertions (intentional per LOW-2 + 11-CONTEXT.md TDD pattern; flagged for visibility).

**Unblocked autonomous work: complete. Human UAT gate: 9 scenarios pending. Verdict: PASS-WITH-NOTES.**

---

_Verified: 2026-05-21T22:40:06Z_
_Verifier: Claude (gsd-verifier, goal-backward verification, Opus 4.7)_
