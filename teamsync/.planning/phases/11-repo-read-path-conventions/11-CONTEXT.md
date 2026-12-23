# Phase 11: Repo Read Path + Conventions - Context

**Gathered:** 2026-05-21
**Status:** Plans drafted; **revised post-plan-check on 2026-05-21** — see revision block below.
**Depends on:** Phase 10 (GitHub Auth + Storage Hybrid Foundation — currently being planned in parallel)

---

<post_plan_check_revision>

## POST-PLAN-CHECK REVISION (2026-05-21)

Independent plan-check (`11-PLAN-CHECK-2026-05-21.md`) verdict: PASS-WITH-NOTES (2 HIGH / 5 MED / 4 LOW). User walkthrough locked 2 decisions affecting Phase 11. Phase 10's revision (which already shipped to origin/main) covers the cross-phase prerequisites.

### D-NEW-11-A: `project.repo_profile` is now persisted upstream by Phase 10 (resolves HIGH-1)

Phase 10's revised plans (D-NEW-9, shipped) add `repo_profile: 'coding' | 'outreach'` to the Project schema and the wizard Step 4 persists it. Phase 11 plans must drop the smoking-gun `(project as any).repo_profile ?? 'coding'` cast.

**Plan 11-03 T1 update:** Replace `(project as any).repo_profile ?? 'coding'` with `project.repo_profile` (type-safe; reads `'coding' | 'outreach'` directly from the updated Project Mongoose document). Add a runtime guard: if `project.repo_profile === null && project.github_repos?.length > 0`, log a structured error `[11-03] v2 project missing repo_profile` and return 500 (this is a data-integrity violation — v2 projects MUST have a non-null repo_profile per the Phase 10 schema delta).

**Plan 11-05 T3 update:** Same cast drop. UI renders the correct profile branch (ContactsGrid/InteractionsTimeline/NotesList for outreach; Code section for coding) based on `project.repo_profile`.

**Plan 11-05 T5 (UAT scenarios) update:** Scenario 1 explicitly covers BOTH branches:
- Scenario 1a (coding): Migrate v1 project → choose `coding` profile in wizard → page renders Code section + CodeFileTree.
- Scenario 1b (outreach): Migrate v1 project → choose `outreach` profile in wizard → page renders ContactsGrid + InteractionsTimeline + NotesList. Coding section absent.
- Original Scenario 1 (which assumed only coding) is split into 1a and 1b.

### D-NEW-11-B: Extract CodeMirror extensions into shared module (resolves HIGH-2)

**Plan 11-04 T5 update:** Extract `getLangExtension` + theme tokens + any CodeMirror config that Phase 12 will reuse into a new file `code/src/lib/codemirror/extensions.ts`. The Phase 11 read-only CodeMirror viewer imports from this module instead of inlining the logic. Plan 11-04 T5 acceptance verifies the file exists + exports the function/config.

Phase 12 will import the same module for its editor (no refactor needed, no duplication).

### Medium findings to fold

- **MED-1 (D-18 install-the-GitHub-App copy):** Plan 11-05 T3 "No repo access" panel includes the exact CONTEXT copy: *"Team-sync requires the teamsync-app GitHub App to be installed on this repo. Ask the repo owner to install it from https://github.com/apps/teamsync-app/installations/new."* + the install URL as a clickable link.
- **MED-2 (default_branch rename invalidation):** Plan 11-02 T7 cache test adds an assertion + documentation note: when a Project's `default_branch` changes upstream, stale rows under the old `ref` sit until TTL eviction (5 min); acceptable behavior, no proactive invalidation needed for v2.0.
- **MED-3 (`source` field dead data):** Plan 11-03 T1 either drops `source` from the response OR Plan 11-05 T2 threads it into `ProjectRepoView` props and uses it to drive banner state. Pick one consistent path; current state (returned but not consumed) is dead data.
- **MED-4 (`recordAudit` signature drift):** Plan 11-02 T1 acceptance is expanded to read `audit.ts` source and verify the input type accepts all new action variants + fields used by Phase 11 (`rate_limit_resets_at`, `deviation_type`, `expected`, `actual`, `yml_error_message`). If `recordAudit` is typed as discriminated union, add the new variants.
- **MED-5 (D-08 frontmatter telemetry):** Plan 11-04 T2 (or new lib function called from 11-03 T1 after fetching contact files) walks frontmatter per outreach section spec and emits `frontmatter_missing` / `frontmatter_invalid` AuditLog deviations when violations occur. Required to close D-17 telemetry coverage for outreach profile.

### Open question — no operator decision required

LOW findings (`truncated` flag propagation, Wave 0 TDD gap, warning `success: true`, UAT rate-limit simulation) are fold-during-execution items. No revision-time decision needed.

</post_plan_check_revision>

---

<domain>
## Phase Boundary

Phase 11 delivers the **read path** for PC-01: a user opens a team-sync project linked to a GitHub repo, and the project's `.md` files and code files render as project sections. Page-view triggers auto-fetch; manual refresh button bypasses cache; 5-minute MongoDB cache + `If-Modified-Since` 304 responses keep GitHub API usage well under rate limit. Folder/file conventions from the chosen profile preset drive default section rendering; optional `.team-sync.yml` at repo root overrides defaults.

**In scope:**
- Hybrid GitHub API integration: Git Trees API for repo listings + Contents API for individual file content
- Dedicated `RepoCache` MongoDB collection with `{repo_owner, repo_name, path, ref}` key + `{sha, content_b64, fetched_at, etag}` value
- 5-min cache TTL + If-Modified-Since 304 responses for free cache validation
- Rate-limit handling: serve-stale-cache + dismissible banner with reset countdown
- `coding` and `outreach` profile preset implementations (scaffolding behavior was Phase 10 D-13; this phase implements the RENDERING)
- Custom view components: `ContactsGrid` (for outreach `/contacts`), `InteractionsTimeline` (for outreach `/interactions`), `NotesList` (for outreach `/notes`)
- `.team-sync.yml` parser + schema validator + error fallback (banner + AuditLog entry)
- Page-view auto-fetch + manual refresh button + cache-first render + background-refresh + "Updated" toast with reload button
- BroadcastChannel API for cross-tab refresh signaling
- Convention-deviation telemetry — `convention_deviation_observed` AuditLog action when rendered repo deviates from canonical profile structure

**Out of scope (Phase 11 specifically):**
- Write path (commit + push from team-sync UI) → Phase 12
- CodeMirror inline editor → Phase 12
- Multi-repo per project → C-20 v2.1 trigger (Phase 11 enforces `github_repos.length === 1`)
- GitHub webhooks for real-time refresh → C-19/C-23 v2.1 trigger (polling-only in v2.0)
- Public repo support → v2.1 trigger (Phase 11 requires GitHub App install access; public repos without install fail closed)
- Visual design polish on the custom view components → deferred to Claude Design audit wave

</domain>

<decisions>
## Implementation Decisions

### Fetching Mechanism + Cache Schema (Area #1)

- **D-01: Hybrid GitHub API strategy.**
  - **Git Trees API** (`GET /repos/{owner}/{repo}/git/trees/{tree_sha}?recursive=1`) → one call returns the full file tree per branch. Used at: initial project view (build sections list), `.team-sync.yml` discovery, file-listing for the editor (Phase 12).
  - **GitHub Contents API** (`GET /repos/{owner}/{repo}/contents/{path}?ref={ref}`) with `If-Modified-Since` header → individual file content. Used at: rendering any markdown body or code blob.
  - Both calls authenticate via the user's stored OAuth token (Phase 10 D-02 encrypted-at-rest token on Account doc).

- **D-02: Dedicated `RepoCache` MongoDB collection** (NOT a field on Project doc, NOT in-memory only). Schema:
  ```typescript
  {
    _id: ObjectId,
    repo_owner: string,             // 'owner'
    repo_name: string,              // 'repo'
    path: string,                   // 'docs/architecture.md' or '' for tree
    ref: string,                    // branch/tag/sha
    kind: 'tree' | 'blob',          // tree = file listing; blob = file content
    sha: string,                    // git sha for cache-validation
    content_b64?: string,           // base64-encoded file content (blobs only; gzip-compressed if >10KB)
    tree_entries?: Array<{          // for kind:'tree'
      path: string,
      sha: string,
      type: 'blob' | 'tree',
      size?: number,
    }>,
    etag?: string,                  // for If-Modified-Since/None-Match next request
    fetched_at: Date,
    expires_at: Date,               // fetched_at + 5min for TTL index
  }
  ```
  Indexes: `{ repo_owner: 1, repo_name: 1, path: 1, ref: 1 }` (unique compound), `{ expires_at: 1 }` (TTL index, `expireAfterSeconds: 0`).

- **D-03: Rate-limit handling = serve-stale + dismissible banner with reset countdown.** When GitHub API returns `403 rate-limit-exceeded` OR app detects `<100` requests remaining in the hourly bucket (via `x-ratelimit-remaining` response header):
  - All subsequent read-path API calls fall back to MongoDB cache regardless of `expires_at` (stale-while-rate-limited)
  - Persistent dismissible banner appears at the top of every project page: `"GitHub rate limit reached. Showing cached content. Resets in 23m."` with live countdown
  - A background scheduler retries pending fetches after rate-limit reset; banner auto-dismisses when fresh fetches succeed again
  - Logged to AuditLog with action `github_rate_limit_reached` for forensics
  - Trade-off accepted: users see stale content during incident; UX continuity preferred over hard errors.

- **D-04: File-size cap + handling.**
  - `.md` files >1MB are rendered with a truncation warning: top 1MB displayed + "File truncated. View on GitHub →" link
  - Code files >1MB show a placeholder card with "Large file. View on GitHub →" (no inline render attempt)
  - Binary files (detected via Contents API `type: 'file'` + null `content` field OR file extension allowlist for v2.0: `.md`, `.txt`, `.json`, `.yml`, `.yaml`, `.js`, `.ts`, `.tsx`, `.jsx`, `.py`, `.go`, `.rs`, `.rb`, `.css`, `.scss`, `.html`) are skipped entirely — MS Suite binary files explicitly deferred per C-17/OQ-05

### Profile Preset Concrete Definitions (Area #2)

- **D-05: `coding` profile spec.**
  - **Scaffolded structure (Phase 10 D-13 wizard scaffolds these):**
    ```
    README.md
    docs/
      architecture.md
      development.md
    src/
      .gitkeep
    tests/
      .gitkeep
    .team-sync.yml  (only if user opts into customization at scaffold time)
    ```
  - **Rendered sections (Phase 11 read path):**
    - **Overview** — renders `README.md` at top of project page (MarkdownRenderer reused from v1)
    - **Docs** — lists `docs/*.md` rendered fully inline (one per accordion item; first one expanded by default)
    - **Code** — file-tree view of `src/` (folder expansion + syntax-highlighted file viewer for individual files; uses CodeMirror 6 read-only mode from Phase 12 dep)
    - **Tests** — file-tree view of `tests/` (same render component as Code)

- **D-06: `outreach` profile spec.**
  - **Scaffolded structure:**
    ```
    README.md
    contacts/
      .gitkeep
    interactions/
      .gitkeep
    notes/
      .gitkeep
    .team-sync.yml  (only if user opts in)
    ```
  - **Rendered sections (Phase 11 ships these custom view components):**
    - **Overview** — `README.md` rendered (same as coding)
    - **Contacts (grid)** — `ContactsGrid` component: CSS grid (3 cols desktop / 1 col mobile) of contact cards. Each card derived from a single `.md` file in `contacts/` with YAML frontmatter (`name`, `email`, `phone`, `org`, `last_contacted`, `avatar?`). Body below frontmatter renders as the card's notes (MarkdownRenderer).
    - **Interactions (timeline)** — `InteractionsTimeline` component: vertical chronological scroll of `.md` files in `interactions/`. Each interaction's frontmatter (`date`, `contact_ref`, `kind: 'call' | 'email' | 'meeting' | 'note'`) drives a timeline-card header; body renders as the interaction notes. Sorted by `date` DESC.
    - **Notes (list)** — `NotesList` component: compact bulleted list of all `.md` files in `notes/`; clicking a note expands inline with full markdown render.

- **D-07: Visual design polish deferred to Claude Design audit wave.** v2.0 implementations prioritize functional correctness over visual refinement. `ContactsGrid` / `InteractionsTimeline` / `NotesList` components ship with minimal styling (default Tailwind utilities matching existing v1 component aesthetic — borders, padding, shadow). A future `/gsd:ui-phase 11` invocation will produce UI-SPEC.md with detailed visual contracts; design iteration happens there. Plan-phase MUST NOT pre-emptively over-polish; the goal is "looks reasonable, behaves correctly, audit refines."

- **D-08: Profile-section frontmatter spec for `outreach`.** Both `contacts/*.md` and `interactions/*.md` files use YAML frontmatter that drives custom view rendering. Schema documented in `code/src/lib/profile-schemas.ts` (new file). Validation: missing required frontmatter fields render the file in a fallback "raw markdown" mode within its section + log to AuditLog as `convention_deviation_observed` (per Claude's discretion default #5).

### `.team-sync.yml` Schema + Validation (Area #3)

- **D-09: Schema (v1).** YAML file at repo root:
  ```yaml
  schema_version: 1                # required; allows future migration
  profile: 'coding' | 'outreach'   # required if file exists; must match Project doc's chosen preset (mismatch logs warning)
  sections:                        # optional: override default section list
    - name: string                 # display heading
      path: string                 # repo-relative folder path
      render: 'list' | 'grid' | 'timeline' | 'file_tree'  # which custom view
  ignore:                          # optional: glob patterns to exclude from rendering
    - 'node_modules/**'
    - '*.log'
  render_overrides:                # optional: section-specific render-prop tweaks
    Overview:
      collapsed: false
    Code:
      default_branch_only: true
  ```

- **D-10: Validation rules.**
  - **Top-level unknown keys** → ERROR. Render fails over to profile default + banner.
  - **Nested unknown keys** (e.g., a key under `render_overrides` that doesn't match a known render-prop) → WARN. Render proceeds with the override applied; warning logged to AuditLog as `team_sync_yml_unknown_key`.
  - **Schema version mismatch** (file declares `schema_version: 2` but parser knows only v1) → ERROR. Fail over to profile default + banner with message "This .team-sync.yml uses a newer schema version. Update team-sync to apply." Forward-compat path locked.
  - **Missing required `profile` key** → ERROR. Banner says "Profile not specified in .team-sync.yml."
  - **Section `render` value invalid** (not in enum) → WARN. Render uses `file_tree` fallback; logs `team_sync_yml_invalid_render` action.

- **D-11: Malformed yml behavior = fall back to profile default + persistent error banner.** When `.team-sync.yml` exists but fails YAML parse OR fails schema validation:
  - Project renders using the profile preset specified by the Project doc's chosen preset (NOT the broken yml's claim)
  - Persistent dismissible banner at the top: `"Project's .team-sync.yml has errors: {specific message}. Showing default {profile} rendering. Fix the file in your repo to apply overrides."`
  - AuditLog entry with action `team_sync_yml_invalid`, includes specific error message
  - Project continues to work; user is informed; cleanest UX continuity

- **D-12: `.team-sync.yml` cache lifetime.** Fetched on every page-view via Trees API listing (cheap — one entry in the tree response). Parsed once per render. NOT stored in Project doc per Phase 10 D-07. If the file is deleted between fetches, project falls back to profile defaults silently (no banner — file absence is normal).

### Page-View Refresh Blocking Behavior (Area #4)

- **D-13: Cache-first render + background refresh.**
  - On page view: server reads from RepoCache (cache may be expired); renders project page immediately (no blocking on GitHub fetch). Cold cache (first view ever) → server-side blocking fetch with skeleton loaders; subsequent views non-blocking.
  - Client mounts a `useRepoRefresh()` hook that POSTs to `/api/projects/[id]/repo/refresh` in the background; the endpoint re-fetches via GitHub API (using If-Modified-Since), updates RepoCache, returns `{ updated: boolean, new_sha?: string }`.
  - If `updated: true`, client shows subtle "Updated" toast (top-right, 8s timeout) with "Reload" button → user clicks → page reloads with fresh content. NO auto-reload (user-controlled).

- **D-14: BroadcastChannel for multi-tab signaling.**
  - Each project page subscribes to a BroadcastChannel keyed by `project_repo:${owner}/${name}`
  - When any tab's background refresh detects an update (`updated: true`), it posts `{ kind: 'updated', new_sha }` to the channel
  - Other tabs viewing the same project receive the message and show the same "Updated" toast — each tab independently controls when to reload
  - Browser-native API (no library needed); gracefully no-ops on browsers that don't support it (mobile Safari pre-iOS 15 etc.)

- **D-15: Subtle "last fetched" footer.** Every project page renders a small dimmed footer line below the section list: `"Last fetched: 2m ago"` (computed client-side from `fetched_at` in RepoCache response). Tooltip on hover shows the full ISO timestamp + the source SHA. Updates whenever the page is reloaded after a successful background refresh.

- **D-16: Manual refresh button.** Section header has a refresh icon button. Click triggers POST `/api/projects/[id]/repo/refresh?force=true` which BYPASSES cache (always hits GitHub API) and on success reloads the page. Different from the background-refresh hook in two ways: (1) it forces a fetch even if cache is fresh; (2) it reloads the page on success rather than showing a toast.

### Claude's Discretion (defaults locked without discussion)

- **D-17: Convention-deviation telemetry mechanism.** Reuse Phase 10's AuditLog collection with a new action: `convention_deviation_observed`. Schema additions when action is this type:
  ```typescript
  {
    action: 'convention_deviation_observed',
    repo: { owner, name },
    deviation_type: 'unexpected_file' | 'missing_required_file' | 'unknown_section_path' | 'frontmatter_missing' | 'frontmatter_invalid',
    expected: string,  // e.g. 'contacts/' folder expected for outreach profile
    actual: string,    // e.g. 'contact-list.md' file at repo root
    timestamp: Date,
  }
  ```
  No new collection. Telemetry queryable via AuditLog with `action: 'convention_deviation_observed'` filter. Future "phase out `.team-sync.yml` overrides" work mines this data to identify common deviations worth absorbing into profile templates.

- **D-18: Public vs private repo handling.** v2.0 supports private repos with GitHub App install access + user OAuth read scope, AND private-via-App-install only. Public repos without the App installed are NOT supported in v2.0 — attempted view returns 404 with "Team-sync requires the teamsync-app GitHub App to be installed on this repo. Ask the repo owner to install it from https://github.com/apps/teamsync-app/installations/new." Public repo support flagged as v2.1 trigger (would require unauthenticated GitHub API access path + separate cache scoping for public vs private content).

- **D-19: Convention deviations on first render of newly-linked repo.** When a user completes the Phase 10 migration wizard and links a populated repo (Phase 10 D-13 scaffolding may have skipped some files), the first page-view fetch in Phase 11 evaluates structure against the profile preset. Any deviations log to AuditLog as `convention_deviation_observed`. UI shows a subtle info banner ONCE (dismissed forever once clicked): "This project deviates from the canonical {profile} structure in N place(s). View structure analysis →" linking to a per-project structure-audit page (also new — `/projects/[id]/structure`). The structure audit page is deferred to a triggered-todo if it's substantial work; the BANNER + telemetry log are in-scope for Phase 11. Decision: structure audit page = NOT in Phase 11 scope; banner + telemetry = IN Phase 11 scope.

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### v2 Scope + Locked Decisions (Phase 11-specific)
- `.planning/research/V2-SCOPING-REGISTRY.md` § "PC-01 — GitHub-backed project storage" (lines 846-891) — locked decisions 4 (refresh model) + 6 (structure declaration) + 7 (profile presets)
- `.planning/research/V2-SCOPING-REGISTRY.md` § "Constraints" — C-13 (storage vestige), C-16 (GitHub access hard requirement), C-17 (MS Suite deferred), C-19 (per-page-view fetch cost), C-20 (multi-source UX 1:1 only for v2.0)
- `.planning/phases/10-github-auth-storage-hybrid-foundation/10-CONTEXT.md` — Phase 10 decisions D-05 (github_repos array), D-06 (presence-based v1/v2 detection), D-07 (.team-sync.yml fetched on render not stored), D-13/D-14 (profile presets are standardization anchor; .team-sync.yml is transitional)

### v2.0 Requirements
- `.planning/REQUIREMENTS.md` § "PC-01 — Repo Mapping & Conventions" → REPO-01..05
- `.planning/REQUIREMENTS.md` § "PC-01 — Read Path" → READ-01..05
- `.planning/REQUIREMENTS.md` Traceability table (REPO-01..05 + READ-01..05 → Phase 11)

### v1 Assets Phase 11 Builds On (reused unchanged)
- `code/src/components/MarkdownRenderer.tsx` — GFM + rehype-sanitize + `attachment:` protocol resolver. Phase 11 wraps this; does NOT modify it. The `attachment:` protocol stays MongoDB/GridFS-backed for v1-era image attachments (per STOR-02); new repo-backed images use GitHub raw URLs.
- `code/src/lib/auth.ts` — `withAuth` HOF. Every Phase 11 API route is `withAuth`-wrapped.
- `code/src/models/Account.ts` — `github_oauth_token_enc` field (Phase 10 D-02). Phase 11 decrypts this for each repo fetch.
- `code/src/models/Project.ts` — `github_repos: []` array (Phase 10 D-05). Phase 11 enforces `length === 1` per route validation.

### New Files Phase 11 Creates
- `code/src/lib/github/client.ts` — Octokit-wrapped GitHub API client; per-user instance cached for request duration
- `code/src/lib/github/cache.ts` — RepoCache MongoDB read/write helpers
- `code/src/lib/github/conventions.ts` — Profile-spec parsers + deviation detection
- `code/src/lib/github/profile-schemas.ts` — `coding` + `outreach` profile schemas + scaffold templates
- `code/src/lib/github/team-sync-yml.ts` — `.team-sync.yml` parser + validator
- `code/src/lib/encryption.ts` — AES-256-GCM helpers for decrypting `github_oauth_token_enc` (created in Phase 10; Phase 11 imports)
- `code/src/models/RepoCache.ts` — Mongoose model
- `code/src/app/api/projects/[id]/repo/structure/route.ts` — section listing endpoint (uses Trees API + .team-sync.yml override)
- `code/src/app/api/projects/[id]/repo/file/route.ts` — file content endpoint (uses Contents API)
- `code/src/app/api/projects/[id]/repo/refresh/route.ts` — manual + background refresh trigger
- `code/src/components/repo/ContactsGrid.tsx` — outreach profile contacts section
- `code/src/components/repo/InteractionsTimeline.tsx` — outreach profile interactions section
- `code/src/components/repo/NotesList.tsx` — outreach profile notes section
- `code/src/components/repo/CodeFileTree.tsx` — coding profile code/tests section (with CodeMirror read-only viewer dependency from Phase 12)
- `code/src/components/repo/RateLimitBanner.tsx` — top-of-page banner for D-03
- `code/src/components/repo/InvalidYmlBanner.tsx` — top-of-page banner for D-11
- `code/src/components/repo/ConventionDeviationBanner.tsx` — one-time-dismissible banner for D-19
- `code/src/hooks/useRepoRefresh.ts` — client-side background-refresh hook + BroadcastChannel subscriber

### Codebase Maps
- `.planning/codebase/tech.md`, `arch.md`, `quality.md`

### GitHub API + Octokit Reference (for researcher)
- Octokit.js: `https://github.com/octokit/octokit.js` (recommended client lib)
- GitHub Apps OAuth user token format: `https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-user-access-token-for-a-github-app`
- Git Trees API: `https://docs.github.com/en/rest/git/trees#get-a-tree`
- Repository contents API: `https://docs.github.com/en/rest/repos/contents#get-repository-content`
- Conditional requests (If-Modified-Since / ETag): `https://docs.github.com/en/rest/overview/resources-in-the-rest-api#conditional-requests`
- Rate-limiting + headers: `https://docs.github.com/en/rest/overview/resources-in-the-rest-api#rate-limiting`

### Browser API Reference
- BroadcastChannel API: `https://developer.mozilla.org/en-US/docs/Web/API/BroadcastChannel`

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets

- **`MarkdownRenderer` (`code/src/components/MarkdownRenderer.tsx`)** — full GFM + rehype-sanitize + custom `attachment:` protocol resolver from v1. Phase 11's rendered file content uses this verbatim. Image references in repo-backed markdown use GitHub raw URLs OR `attachment:` for v1-era GridFS-backed images (during the coexistence period per STOR-02).
- **`withAuth` HOF (`code/src/lib/auth.ts`)** — protects every Phase 11 API route. Already returns AccountDocument with the Phase-10-extended fields (`github_id`, `github_oauth_token_enc`).
- **MongoMemoryServer + Vitest pattern** (v1 testing pattern from Phases 1-9) — Phase 11 follows for testing the new GitHub client + cache.

### Established Patterns

- **`recordManualActivity`-style shared lib gate**: Phase 11 should NOT call GitHub API directly from route handlers. All GitHub access flows through `code/src/lib/github/client.ts` — same pattern as `addTagToProject`, `recordManualActivity`, `createNotification` (Phase 1-7 era). Single point of OAuth-token decryption, rate-limit detection, and AuditLog emission.
- **Wave 0 `it.todo()` stubs** — Phase 11 should follow the v1 TDD pattern: before any route or lib code ships, stub test files with `it.todo()` for every acceptance criterion.
- **Tailwind v4 inline-style for runtime CSS** — applies to dynamic banners (rate-limit banner countdown timer); use inline `style={{}}` not dynamic class strings.

### Integration Points

- **Phase 10 dependency**: Phase 11 cannot start API integration until Phase 10's `github_oauth_token_enc` field + encryption helpers + auth callback ship. PLAN.md files must declare this dependency explicitly. Phase 11's `code/src/lib/github/client.ts` imports decryption from `code/src/lib/encryption.ts` (Phase 10's responsibility).

- **Phase 12 dependency (forward)**: `CodeFileTree.tsx` uses CodeMirror 6 read-only mode. CodeMirror 6 is introduced in Phase 12 (write path's inline editor). Phase 11 plan can SCAFFOLD `CodeFileTree.tsx` with a placeholder ("Code viewer landing in Phase 12") and Phase 12 fills in the actual CodeMirror integration. OR Phase 11 imports CodeMirror 6 directly (it's read-only here; the editor surface comes in Phase 12). Researcher should make the call based on CodeMirror 6 install footprint.

- **`/projects/[id]` page route handlers** — existing v1 route now needs to branch on `project.github_repos.length === 0` (v1 mode, current rendering) vs `length === 1` (v2 mode, Phase 11 rendering via the new repo sections). The route should call a new function `renderProjectByMode(project)` that switches on the array length.

- **AuditLog write path** — Phase 11 emits 4 new audit-action types: `convention_deviation_observed`, `team_sync_yml_invalid`, `team_sync_yml_unknown_key`, `github_rate_limit_reached`. Add these to the action enum in `code/src/models/AuditLog.ts` (created in Phase 10).

</code_context>

<specifics>
## Specific Ideas

- **User-stated direction on visual polish (D-07):** "a visual audit with Claude Design will be completed later to avoid unnecessary work on UI details." Phase 11 ships functionally-correct components with minimal styling. A future `/gsd:ui-phase 11` run produces UI-SPEC.md with detailed visual contracts. Plan-phase researcher and planner should NOT pre-emptively over-polish — that's audit-wave work.

- **The Coding vs Outreach profile presets are concrete in D-05 + D-06** with specific folder names and section rendering rules. Plan-phase planner should NOT debate alternative folder schemes — these are locked.

- **`.team-sync.yml` is forward-compat from day 1 via `schema_version: 1` required field** (D-10). Future v2.X schema changes are non-breaking; older clients show "newer schema" banner. Locked.

- **Visual design quotes for downstream UI-phase:**
  - "Looks reasonable, behaves correctly; audit refines"
  - "Functional correctness over visual refinement for v2.0"
  - `ContactsGrid` = CSS grid 3-col-desktop / 1-col-mobile
  - `InteractionsTimeline` = vertical chronological scroll, frontmatter-driven cards
  - `NotesList` = compact list with inline expand

</specifics>

<deferred>
## Deferred Ideas

### v2.1+ upgrade triggers
- **Public repo support** (D-18 alternative) — unauthenticated GitHub API access path + separate cache scoping. v2.1 trigger.
- **Multi-repo per project** (C-20) — relaxes Phase 11's `length === 1` enforcement. v2.1 trigger.
- **GitHub webhooks for real-time refresh** (C-19/C-23) — eliminates polling. v2.1 trigger.
- **Read-cache fallback for non-GitHub users** (C-16) — view-only mode using last-cached content for users without GitHub access. v2.1 trigger.

### v2.X CISO review wave items
- **Convention-deviation telemetry-driven `.team-sync.yml` phase-out / absorption** (Phase 10 D-14 strategic direction) — mine AuditLog `convention_deviation_observed` entries; identify common deviation patterns; absorb best practices into canonical profile templates; offer "promote to canonical" admin tooling.
- **Per-project structure audit page** (`/projects/[id]/structure`) referenced in D-19 banner — full deviation analysis + suggested fixes. Triggered todo to add once Phase 11 telemetry shows it would be useful.

### Visual / UX polish (deferred to Claude Design audit wave)
- `ContactsGrid` / `InteractionsTimeline` / `NotesList` detailed visual specs (colors, typography, spacing, responsive behavior, interaction states) — captured in a future `/gsd:ui-phase 11` UI-SPEC.md
- "Updated" toast styling refinement
- "Last fetched: 2m ago" footer styling

### Cross-phase prereqs (for downstream phases)
- **Phase 12 prereq from Phase 11:** `CodeFileTree.tsx` may scaffold a "Code viewer landing in Phase 12" placeholder OR Phase 11 introduces CodeMirror 6 directly. Plan-phase researcher decides based on CodeMirror 6 install footprint.

### Reviewed Todos (not folded)
- `2026-03-16-support-github-urls-as-project-sources.md` — already linked to Phase 11 via `resolves_phase: 11` frontmatter (during /gsd:new-milestone). This todo IS Phase 11's main thrust; technically folded by virtue of the resolves_phase link. No separate fold action needed.

</deferred>

---

*Phase: 11-Repo Read Path + Conventions*
*Context gathered: 2026-05-21*
