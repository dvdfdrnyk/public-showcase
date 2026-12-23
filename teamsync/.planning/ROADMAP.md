# Roadmap: team-sync

**Created:** 2026-03-13
**Core Value:** Every team member can see what everyone else shipped yesterday, across all projects, without anyone having to write a status update.

---

## Milestones

- ✅ **v1.0 — milestone** — Phases 1–9 (shipped 2026-05-21) — see [milestones/v1.0-ROADMAP.md](milestones/v1.0-ROADMAP.md)
- 📋 **v2.0 — v2-buildout** — Phases 10–16: PC-01 (GitHub-backed storage + git-client UI + import-existing-repo) + PC-02 (AWS App Runner hosting) — parallel tracks per Option 2 autonomy
- 📋 **v2.1 — PC-03..PC-06 buildout** — Phases 17–20 (code-complete 2026-05-26; operator UAT pending)
- ✅ **Machine-Access — Delegated Service Auth** — Phase 21 BUILT 9/9 (2026-07-25; gsd-verifier goal ACHIEVED, all 8 must-haves + §5.4 suite; full suite 1275/0). Headless read-only TeamSync access for the m365-mcp MCP (net-new; out of the locked V2-SCOPING-REGISTRY; release label TBD). CISO spec signed off by David (project's final approver). Pending: operator live sweep (21-05 UI, UAT probes, first device-flow enrollment) + `/gsd:secure-phase 21`.

---

## Phases

<details>
<summary>✅ v1.0 — milestone (Phases 1–9) — SHIPPED 2026-05-21</summary>

- [x] **Phase 1: Foundation** (3/3 plans) — completed 2026-03-14 — Project scaffolding, MongoDB models, indexes, and auth middleware
- [x] **Phase 2: Projects & Tags** (18/18 plans) — completed 2026-03-16 — Full project directory with browsing, filtering, search, CRUD, and tag management
- [x] **Phase 3: Threads & Replies** (16/16 plans) — completed 2026-03-16 — Manual thread creation, reply system, inline images, markdown rendering, edit/delete, pin
- [x] **Phase 4: Activity & Heartbeat** (6/7 plans, 1 deferred) — substantially complete — Activity log recording, composite intensity, heartbeat graph (ACTV-05 verification deferred to v2.X)
- [x] **Phase 5: Notifications & Inbox** (9/9 plans) — substantially complete — In-app notification inbox, preference controls, 12 event types
- [x] **Phase 6: Auth Overhaul** (7/7 plans) — completed 2026-03-18 — Multi-user auth: self-register with host approval, JWT + httpOnly cookies, status gating, token denylist
- [x] **Phase 7: CRON Jobs & Automation** (8/9 plans, 1 deferred) — substantially complete — Nightly auto-detect, AI synopsis, morning digest, today-reset (07-09 deferred to v2.X QA wave per C-04)
- [x] **Phase 8: Markdown Project Import** (3/4 plans, 1 deferred) — substantially complete — Upload markdown context file; backend parser maps heading hierarchy to project fields (08-04 deferred to v2.X QA wave per C-04)
- [x] **Phase 9: Self-hosting: Docker Compose + PWA** (5/5 plans) — completed 2026-03-24 — Multi-stage Docker build, first-run bootstrap, PWA service worker, offline fallback, SETUP.md

Full phase details + plan-by-plan breakdown archived at [milestones/v1.0-ROADMAP.md](milestones/v1.0-ROADMAP.md).

</details>

### 📋 v2.0 — v2-buildout (Planned)

**Locked scope** (from [research/V2-SCOPING-REGISTRY.md](research/V2-SCOPING-REGISTRY.md), 1922 lines, 43 constraints + 16 OQs resolved):

- [ ] **PC-01: GitHub-backed project storage + git-client UI** — Adds GitHub as additional storage layer for the markdown vault; in-app git client UI for reading/writing markdown files alongside MongoDB-backed project records
- [ ] **PC-02: AWS App Runner production hosting** — Deploys team-sync to AWS App Runner in dedicated workload account `<aws-account-name>` (<aws-account-id>), region `us-east-1`. Atlas Network Access switches from `0.0.0.0/0` to App Runner NAT IP via API key.

**Manifest waves** (locked):
- **v2.0.0:** PC-01 + PC-02 in parallel (Option 2 autonomy: pre-flight + PC-boundary checkpoints)
- **v2.1.X:** PC-03 (inbox), PC-04 (modules + Guides + Resources), PC-06 (wikilinks + backlinks), PC-05 (timeline list view); Anthropic API re-evaluation
- **v2.2.X:** Deferred-triggers cluster (AI auto-estimation, Gantt, calendar, code-modules + sandbox, marketplace UI, full Obsidian extensions, graph view, webhooks)
- **v3.0+:** Mobile + offline + Electron

**Pre-flight prerequisites COMPLETE** (2026-05-20 — see [HANDOFF.json](HANDOFF.json)):

- ✅ AWS account `<aws-account-name>` <aws-account-id> in Tools OU `<ou-id>`; CDKToolkit bootstrapped
- ✅ AWS profile `<aws-profile>` configured
- ✅ GitHub App `teamsync-app` (App ID <github-app-id>, Install <installation-id>) org-owned, all-repos
- ✅ MongoDB Atlas M0 cluster `<atlas-cluster>` + Network Access API key
- ✅ GoDaddy DNS edit access verified for `example.com`
- ✅ Secrets Manager pre-staged: `teamsync/jwt-secret`, `teamsync/mongodb-uri`, `teamsync/github-app`
- ✅ `example-org/teamsync-modules` empty repo created

---

#### PC-01 Track — GitHub-Backed Storage + Git Client UI (parallel with PC-02)

- [ ] **Phase 10: GitHub Auth + Storage Hybrid Foundation** — Single org-owned GitHub App provides user-auth + server-to-server write; MongoDB stays canonical for non-project data, becomes cache/index for git-canonical project content
- [◐] **Phase 11: Repo Read Path + Conventions** — 1:1 repo-to-project mapping renders markdown/code via folder conventions or `.team-sync.yml`; page-view + manual-refresh fetch; 5min cache; If-Modified-Since 304s — code complete + verified PASS-WITH-NOTES; 9-scenario manual UAT awaiting human execution (see `11-MANUAL-UAT.md`)
- [ ] **Phase 12: Repo Write Path + Markdown Editor** — Commit + push from team-sync UI with auto-pull-and-merge conflict handling; CodeMirror 6 inline editor; bot-attributed digest commits land in `digests/`
- [ ] **Phase 16: Import Existing GitHub Repo as TeamSync Project** — Second on-ramp for project creation: paste a GitHub URL → App-install gate → auto-detect sections → free-form classification tag → create Project doc without modifying the repo's content (only writes minimal `.team-sync.yml` if absent). Schema rename: `repo_profile` → `classification` (free-form string)

#### PC-02 Track — AWS App Runner Hosting (parallel with PC-01)

- [ ] **Phase 13: App Runner CDK + Hosting Surface** — CDK stack defines App Runner + ECR + ACM + DNS; `min=max=1` instance count pin; Atlas allowlist + scoped DB user wired
- [ ] **Phase 14: SES Email Migration + Secrets Wiring** — nodemailer-SMTP → AWS SES SDK; SES bounce/complaint metrics; IAM-scoped Secrets Manager reads for the 3 staged secrets; Anthropic graceful degradation re-verified
- [ ] **Phase 15: Observability + Operational Cutover** — CloudWatch metric filter + 25h SNS alarm on `[scheduler] Firing` pattern; `/api/health` probe; node-cron jobs preserved on App Runner; first-run bootstrap idempotent; 1-2 day parallel-run cutover from local Docker

---

## Phase Details

### Phase 10: GitHub Auth + Storage Hybrid Foundation
**Goal**: Team members can sign in with GitHub and team-sync knows where project content lives (git canonical, MongoDB cache).
**Depends on**: Nothing (PC-01 track entry point; runs in parallel with Phase 13)
**Requirements**: GHAUTH-01, GHAUTH-02, GHAUTH-03, GHAUTH-04, GHAUTH-05, GHAUTH-06, STOR-01, STOR-02, STOR-03, STOR-04
**Success Criteria** (what must be TRUE):
  1. Any team member can sign in to team-sync via GitHub OAuth using the `teamsync-app` GitHub App (single App handles user-auth + server-to-server)
  2. Sign-in is required for every team member — there is no degraded/non-GitHub access mode in v2.0
  3. Canonical repos used by team-sync enforce branch protection + required-PR for sensitive paths, and team-sync-originated commits are signed
  4. Every team-sync write operation to git is captured in an append-only audit log (so the deferred CISO review has evidence)
  5. Project records from v1.0 continue to load from MongoDB until each project owner explicitly migrates that project to a repo — no forced cutover
**Plans**:
  - [x] 10-01: Schema extensions — Account + Project + AuditLog (OAuth-only revision)
  - [x] 10-02: Crypto + audit + GitHub-App lib primitives
  - [x] 10-03: GitHub OAuth-only routes + v1 claim flow + login 410 cutover
  - [x] 10-04: Per-project migration wizard + 3-way merge (Mine disabled per v2.0 NEW-MED-1)
  - [x] 10-05: Branch-protection audit + SETUP.md + v1 verifier (npm-script alias `audit:v1-projects` deferred — see SUMMARY § Deviations)
  - [◐] 10-06: UI integration + GitHub-backed badge + OAuth-only UAT — code complete; 10 UAT scenarios awaiting human execution (see `10-UAT.md`)
**UI hint**: yes

### Phase 11: Repo Read Path + Conventions
**Goal**: Users can open a team-sync project and see its repo content rendered as project sections, with sensible defaults and per-repo override.
**Depends on**: Phase 10 (auth + storage roles must be established before fetching)
**Requirements**: REPO-01, REPO-02, REPO-03, REPO-04, REPO-05, READ-01, READ-02, READ-03, READ-04, READ-05
**Success Criteria** (what must be TRUE):
  1. A user can link one GitHub repo to one team-sync project (1:1 only) at project init or edit time
  2. A project's `.md` files and code files appear as rendered project sections without any manual configuration (default conventions kick in for Coding and Outreach profile presets)
  3. A user can drop a `.team-sync.yml` at the repo root and team-sync respects the overrides on next fetch
  4. Opening a project page triggers an automatic git fetch; a visible refresh button forces an immediate cache-bypass fetch
  5. Fetch results are cached for ~5 minutes per project, and GitHub API calls use `If-Modified-Since` so 304 responses don't consume rate-limit budget
**Plans**:
  - [x] 11-01: Schema layer — RepoCache + AuditLog enum extension (4 new actions + 5 optional fields)
  - [x] 11-02: GitHub lib layer — client.ts + cache.ts + conventions.ts + profile-schemas.ts + team-sync-yml.ts
  - [x] 11-03: Read-path API routes — /repo/structure + /repo/file + /repo/refresh (withAuth-wrapped, MED-5 frontmatter telemetry)
  - [x] 11-04: Render-side components + hook — 4 section components + 3 banners + useRepoRefresh + shared CodeMirror extensions module (D-NEW-11-B)
  - [◐] 11-05: Page integration + ProjectRepoView orchestrator (T1-T4 complete) + 9-scenario manual UAT (T5 HUMAN GATE pending; see `11-MANUAL-UAT.md`)
**UI hint**: yes

### Phase 12: Repo Write Path + Markdown Editor
**Goal**: Users can edit markdown files inside team-sync and have those edits committed + pushed to GitHub.
**Depends on**: Phase 11 (read path must exist before write path; share the same repo-linkage primitive)
**Requirements**: WRITE-01, WRITE-02, WRITE-03, WRITE-04, WRITE-05, MD-01, MD-02, MD-03
**Success Criteria** (what must be TRUE):
  1. A user can edit a markdown file in the in-app CodeMirror 6 editor and click a single button to commit + push the change to the project's GitHub repo
  2. When a push conflicts with remote, team-sync auto-pulls and retries with a merge commit, transparently to the user
  3. The nightly auto-detect digest writes one bot-attributed commit per day to `digests/` in the repo; reset-today and intra-day auto-detect mutations never appear in git history
  4. The editor supports file naming, basic syntax highlighting, and inline save-conflict handling via the same auto-merge flow
  5. A user can verify in the GitHub UI that their team-sync edit landed on the default branch as a real commit
**Plans**: TBD
**UI hint**: yes

### Phase 13: App Runner CDK + Hosting Surface
**Goal**: team-sync runs in AWS App Runner in account <aws-account-id> at `https://teamsync.example.com` with a single locked-down instance.
**Depends on**: Nothing (PC-02 track entry point; runs in parallel with Phase 10). Pre-flight (AWS account, CDK bootstrap, AWS profile, GoDaddy access, Atlas cluster) is COMPLETE per HANDOFF.json — these are inputs, not phase work.
**Requirements**: HOST-01, HOST-02, HOST-03, HOST-04, NET-01, NET-02, NET-03, NET-04
**Success Criteria** (what must be TRUE):
  1. `cdk deploy` from the team-sync repo (profile `<aws-profile>`) provisions an App Runner service + ECR repo + ACM cert in account <aws-account-id>, with all resources named `TeamSync-*` per C-08
  2. App Runner is pinned to `min=max=1` so node-cron jobs never double-fire across instances
  3. `https://teamsync.example.com` resolves to the App Runner service with a valid, auto-renewing ACM TLS certificate (GoDaddy DNS CNAME points at App Runner)
  4. App Runner can connect to MongoDB Atlas via the `0.0.0.0/0` allowlist using a least-privilege DB user scoped to `<atlas-cluster>` only (not the full project)
  5. A fresh container image rebuilt from `code/` is pushed to ECR repo `TeamSync-app` on every deploy and picked up by App Runner
**Plans**: TBD

### Phase 14: SES Email Migration + Secrets Wiring
**Goal**: team-sync in App Runner can send email via SES and read its 3 pre-staged secrets — no plaintext credentials anywhere in container env.
**Depends on**: Phase 13 (App Runner service + IAM role must exist before granting Secrets Manager reads and SES send permissions)
**Requirements**: MAIL-01, MAIL-02, MAIL-03, SEC-01, SEC-02, SEC-03
**Success Criteria** (what must be TRUE):
  1. Morning digest email + any future transactional email is sent via the AWS SES SDK (port 25 nodemailer code path is removed or behind a build-time flag)
  2. The SES sender identity for `teamsync.example.com` (or a verified `from@` address) is verified in SES; bounce + complaint metrics are visible in CloudWatch
  3. App Runner reads `teamsync/jwt-secret`, `teamsync/mongodb-uri`, and `teamsync/github-app` from Secrets Manager at startup; no JWT/Mongo/GitHub credentials live in env vars or container layers
  4. The App Runner instance IAM role grants read on exactly those 3 secret ARNs — not the broader `teamsync/*` namespace or Secrets Manager wildcard
  5. With `ANTHROPIC_API_KEY` absent from the App Runner config (intentional v2.0 state per Anthropic deferral), auto-synopsis no-ops cleanly and the rest of the app — including digest delivery — keeps working
**Plans**: TBD

### Phase 15: Observability + Operational Cutover
**Goal**: Cron firings are monitored, the health probe is live, and team-sync moves from local Docker to App Runner with a parallel-run safety net.
**Depends on**: Phase 14 (cutover requires secrets + SES wired; observability needs the running service in place)
**Requirements**: OBS-01, OBS-02, OBS-03, OBS-04, OPS-01, OPS-02, OPS-03, HOST-05
**Success Criteria** (what must be TRUE):
  1. All App Runner stdout/stderr lands in CloudWatch Logs, and a metric filter counts every `[scheduler] Firing X` line emitted by node-cron
  2. If the scheduler-firing metric stays at zero for ≥25 hours, a CloudWatch alarm fires an SNS notification (covers the daily-cron cadence per C-09)
  3. `GET /api/health` returns 200 under normal operation and is wired as the App Runner load-balancer health-check probe
  4. The three v1 cron jobs (digest, reset-today, auto-detect) run on the App Runner instance via `tsx server.ts` and emit the same scheduler-firing log line as in local Docker
  5. First-run bootstrap (the Phase 9 mechanism that provisions the host account) runs exactly once on the first App Runner deploy and is a no-op on every subsequent deploy
  6. A 1-2 day parallel-run window keeps local Docker reachable while users migrate their PWA installs to `teamsync.example.com`, after which local Docker is retired (but remains DR-restorable)
**Plans**: TBD

---

### Phase 16: Import Existing GitHub Repo as TeamSync Project
**Goal**: Users can paste a GitHub URL into the New Project modal and import an existing repo as a TeamSync project without modifying the repo's content (except auto-generating a minimal `.team-sync.yml` if absent). Classification becomes a free-form tag rather than a coerced template.
**Depends on**: Phase 10 (auth + migrate-wizard pattern + `checkAppInstalledOnRepo` lib + Project schema), Phase 11 (yml parser + `/structure` route + repo-tree read path + conventions lib)
**Track**: PC-01 (extension; numerically late because requested mid-v2.0)
**Requirements**: IMPORT-01, IMPORT-02, IMPORT-03, IMPORT-04, IMPORT-05, IMPORT-06, IMPORT-07
**Success Criteria** (what must be TRUE):
  1. A signed-in user can paste a full GitHub URL into the New Project modal's new "Import from GitHub" sub-modal and complete the import without modifying the repo's existing content (only `.team-sync.yml` is written if it doesn't already exist)
  2. The import flow's App-install gate fires BEFORE any metadata fetch — if `teamsync-app` isn't installed on the target org, the user sees a clear install deep-link and can retry after installing
  3. If `.team-sync.yml` already exists in the repo and parses cleanly, the import respects its `classification:` and `sections:` verbatim; if it's malformed, import is blocked with an inline error pointing the user to fix the yml in the repo
  4. If `.team-sync.yml` doesn't exist, the import auto-detects the repo's top-level folders, picks render-kind heuristics, and on Create writes a generated yml with `sections:` + `ignore:` that fully nullifies template defaults — runtime sections come exclusively from the yml
  5. Classification is a free-form string tag — schema relaxation drops the `'coding' | 'outreach'` enum on Project + yml; the import dropdown suggests both seeded baseline values + distinct existing classifications from the DB, and accepts user-typed novel values
  6. Cross-project duplicate detection blocks importing a repo already linked to another TeamSync project (with a link to the existing project), preventing write races on digests + audit log
  7. Existing v2 projects (`repo_profile: 'coding'` or `'outreach'`) keep working unchanged after the schema rename — backfill migration runs as part of the phase deployment
  8. Migrate wizard's UX stays enum-bound (radio cards 'coding' / 'outreach') — only the import flow surfaces the free-form classification dropdown
**Plans:** 5 plans
Plans:
- [ ] 16-01-PLAN.md -- Schema rename + yml parser transition + runtime fallback + backfill (Wave 1)
- [ ] 16-02-PLAN.md -- Import preview + atomic create routes + section auto-detection + yml generation libs (Wave 2)
- [ ] 16-03-PLAN.md -- ImportFromGitHubModal sub-modal + ClassificationPicker autocomplete component (Wave 2, parallel with 16-02)
- [ ] 16-04-PLAN.md -- ProjectForm.tsx integration: second import button + submit routing (Wave 3)
- [ ] 16-05-PLAN.md -- Manual UAT runbook (16-VERIFICATION.md, autonomous: false; Wave 4)

---

### Phase 17: PC-03 Inbox Foundation (v2.1.1)
**Goal**: Each project has a structured inbox for tasks (GitHub Issues as state store) with markdown context files committed alongside. A cross-project "My Inbox" aggregates Issues assigned to the current user across all linked repos via the GitHub Search API. Three-tier estimate fields (`manual` / `claude_assistant` / `claude_centric`) shipped schema-day-1 so v2.2.X AI auto-estimation lands without migration.
**Depends on**: Phase 10 (OAuth + withFreshToken), Phase 11 (RepoCache + If-Modified-Since pattern), Phase 12 (CodeMirror 6 write substrate + commitAndPush + conflict UI)
**Track**: PC-01 (v2.1 milestone)
**Requirements**: INBOX-01..INBOX-09 (to be added to REQUIREMENTS.md during plan-phase)
**Success Criteria** (what must be TRUE):
  1. A signed-in user can view a project-scoped inbox panel listing open GitHub Issues from the linked repo, create new issues from inside team-sync (writes via the App identity), and assign / @-mention other team members
  2. Cross-project "My Inbox" route uses the GitHub Search API (`q=is:open+is:issue+assignee:@me`) — one API call, 5-min cache, separate search-API rate limit budgeted (30/min)
  3. Each inbox item supports linked markdown context files (`context_files` frontmatter field — path list); files commit to the linked repo via Phase 12 write substrate; CodeMirror 6 inline editor
  4. Inbox-item schema lands with three-tier estimates from day 1: `manual` populated in v2.1.1; `claude_assistant` + `claude_centric` left null until v2.2.X AI auto-estimation lands (no future migration needed)
  5. Sub-issues supported (GitHub native parent/child); parent estimate auto-sums child estimates with visible "manual override" state when user pins parent value
  6. Inbox notifications: poll `GET /notifications` per user with ~5min cache + `If-Modified-Since` 304s; v2.2.X webhook migration triggered when polling cost becomes meaningful
  7. Permission model: GitHub default permissions (repo write = inbox write) with per-project override toggle to stricter modes (project-lead-only / RBAC) when needed
  8. Actual-time-on-close capture: optional + soft default (pre-fill suggestion = `time_since_creation`; user adjusts or accepts); doesn't block closure
  9. v1 Phase 5 notification surface continues to work in parallel (PC-03 is additive, not a replacement)
**Plans:** TBD (estimated 5-7 plans after `/gsd:plan-phase 17`)

---

### Phase 18: PC-04 Module Framework + Guides + Resources (v2.1.2)
**Goal**: Plugin/module framework — left navbar architecture, YAML module manifest spec, permission-grant UX, admin-controlled default-content repos. Ships with two default content modules (Guides + Resources) sourced from `example-org/teamsync-guides` + `example-org/teamsync-resources` (the empty `teamsync-modules` repo handles framework distribution).
**Depends on**: Phase 17 (uses PC-03 inbox for the "share publicly" admin-review flow per C-28)
**Track**: PC-01 (v2.1 milestone)
**Plans:** TBD

---

### Phase 19: PC-06 Wikilinks + Backlinks (v2.1.3)
**Goal**: `[[note-name]]` parser + renderer across all `.md` files; reverse-link index ("which files link to this file") with incremental update on git fetch; filename-match resolution + disambiguation UI picker on collision. `context_files` field (from Phase 17) accepts both path-list and wikilink syntaxes; `.obsidian/` directory default-gitignored with per-repo opt-in commit toggle.
**Depends on**: Phase 11 (read substrate), Phase 17 (`context_files` schema interop)
**Track**: PC-01 (v2.1 milestone)
**Out of scope (v2.1.3)**: Graph view (v2.2.X), block references `^block-id`, highlights `==text==`, embeds `![[file]]`, callouts `> [!note]` (v2.2.X)
**Plans:** TBD

---

### Phase 20: PC-05 Timeline List View (v2.1.4)
**Goal**: Project-scoped timeline view rendering inbox items as a chronological list. Nested-dropdown estimate input UX (single-control range-or-point picker with `hours|days|weeks|months` units). Subtask rollup logic (auto-sum-with-override). View-toggle UI hooks pre-positioned for v2.2.X Gantt + calendar drop-ins.
**Depends on**: Phase 17 (estimate schema + sub-issue parent/child)
**Track**: PC-01 (v2.1 milestone)
**Out of scope (v2.1.4)**: Gantt view (v2.2.2), calendar view (v2.2.2), AI auto-estimation populating `claude_assistant`/`claude_centric` fields (v2.2.1), "Time Saved with Claude" metric (depends on AI auto-estimation)
**Plans:** TBD

---

### 📋 v2.1 — PC-03..PC-06 Buildout (Planned)

**Locked scope** (from V2-SCOPING-REGISTRY.md C-21..C-43, OQ-07..OQ-16):

- [x] **PC-03: Per-project structured Inbox** (v2.1.1) — GitHub Issues as task state; markdown context files; cross-project "My Inbox" via Search API; CodeMirror 6 editor surface — code-complete 2026-05-26 (operator UAT pending)
- [x] **PC-04: Plugin/module framework + Guides + Resources** (v2.1.2) — Module manifest (YAML); 2 default content modules; postMessage protocol; admin-controlled canonical repos — code-complete 2026-05-26 (operator UAT pending)
- [x] **PC-06: Obsidian-interop (wikilinks + backlinks)** (v2.1.3) — `[[note-name]]` parser; reverse-link index; incremental update on git fetch; filename-match resolution with disambiguation UI — code-complete 2026-05-26 (operator UAT pending; render-wiring follow-up filed)
- [x] **PC-05: Timeline list view** (v2.1.4) — List view only; nested-dropdown estimate input UX; subtask rollup logic (Gantt + calendar deferred to v2.2.X) — code-complete 2026-05-26 (operator UAT pending)

**Strategy:** Sequential execution by dependency chain (PC-03 → PC-04 → PC-06 → PC-05). Once PC-03 lands, downstream PCs can run in parallel BG agents if no further inconsistency risks surface. Single batched manual UAT pass at the end so users test the integrated experience.

**Started:** 2026-05-26 — Phase 17 (PC-03 Inbox) directory + CONTEXT.md pre-fill in progress; compressed `/gsd:discuss-phase 17` to follow.

#### PC-01-Track Continuation — Inbox + Modules + Wikilinks + Timeline

- [x] **Phase 17: PC-03 Inbox Foundation** — GitHub Issues integration + cross-project My Inbox + markdown context files + inbox-item schema with three-tier estimate fields (code-complete 2026-05-26; operator UAT pending)
- [x] **Phase 18: PC-04 Module Framework + Guides + Resources** — Module manifest spec; sandbox-ready postMessage + ModuleHost; default-content fetch/cache; left navbar module entries; OAuth-consent permission-grant UX; share-publicly→inbox flow; canonical-repo seed (code-complete 2026-05-26; operator UAT pending)
- [x] **Phase 19: PC-06 Wikilinks + Backlinks** — `[[note]]` parser/renderer; backlinks index (incremental on fetch); dual-syntax context_files; `.obsidian/` tolerance + toggle; disambiguation picker (code-complete 2026-05-26; operator UAT pending; render-wiring follow-up filed)
- [x] **Phase 20: PC-05 Timeline List View** — chronological list rendering; EstimatePicker C-32 extension; subtask rollup reuse; view-toggle UI hooks for v2.2 Gantt/calendar (code-complete 2026-05-26; operator UAT pending)

---

### 📋 Machine-Access — Delegated Service Auth (Planned)

**Net-new capability** — not in the locked V2-SCOPING-REGISTRY; added 2026-07-24 from a security-review discussion
security spec. Release label (v2.0.8 / v2.2 / standalone) TBD per the packaging decision.

**Authoritative spec:** [`01-Security-Discussion-And-Build-Spec.md`](01-Security-Discussion-And-Build-Spec.md) · gate dispositions in `02-Followup-Gate-Disposition.md`.

### Phase 21: Machine-Access — Delegated Service Auth (TeamSync side)
**Goal**: The m365-mcp MCP can read TeamSync headlessly on behalf of a GitHub-authenticated org member (read-only v1), via opaque machine credentials that structurally cannot be replayed as a human session — no login backdoor.
**Depends on**: Phase 10 (OAuth callback + org/email gates + `withFreshToken` + `withAuth`/`resolveUserFromToken` + AuditLog + `encryptToken`), Phase 11 (RepoCache read path), Phase 17 (inbox surfaces).
**Track**: Machine-Access (net-new)
**Requirements**: SR-01…SR-18 (from the CISO spec; to be added to REQUIREMENTS.md during plan-phase). Threat model T-01…T-12; guardrails G-01…G-12.
**Scope note**: TeamSync side only (ships first). The MCP-repo side (device-flow client, Windows DPAPI store, in-memory handling, content fencing) is a separate effort in `example-org/m365-mcp`. Writes (GATE-4), managed host (GATE-1), model-provider assessment (GATE-5), and counsel (GATE-6) are deferred.
**Execution gate**: DRAFT — plans may be written; no credential-minting plan executes until the owner (or a teammate as delegate) signs off the spec.
**Success Criteria** (what must be TRUE): see `21-CONTEXT.md` §Success Criteria (9 criteria, each mapped to SR/T IDs).
**Plans**: 9 plans in 4 waves (parallelization enabled)
Plans:
- [x] 21-01-PLAN.md — Foundation & partition: opaque MachineCredential model + separate resolver + eslint import guard + cookie-replay/revalidation tests (wave 1, keystone) [SR-01,02,04,17]
- [x] 21-02-PLAN.md — Endpoint allowlist & scope: checked-in allowlist + deny-by-default + unconditional host-admin exclusion + write denial (wave 1) [SR-05,14,GATE-4]
- [x] 21-03-PLAN.md — Data protection: positive projection + subject-consent PII gate + opt-in field + verify script (wave 1) [SR-06,07,10,11]
- [x] 21-04-PLAN.md — Audit fidelity & rate-limit substrate: RequestLog widening + never-swallow logger + Mongo fixed-window limiter (wave 1) [SR-12,13]
- [x] 21-05-PLAN.md — Opt-in settings UI: self-only setter + settings toggle (wave 2) [SR-10] — built; visual verify DEFERRED to sweep
- [x] 21-06-PLAN.md — Machine read routes: /api/machine/** Bearer surfaces (projection + caller-token proxy + content fencing) (wave 2) [SR-06,08,11,14] — 7 allowlisted routes; repo reads (8-9) deferred per operator confirm
- [x] 21-07-PLAN.md — withAuth machine-branch integration + jwtVerify pin (wave 2) [SR-02,05,12,13,GATE-4] — gate CLEARED (David sign-off); 9/9 adversarial tests
- [x] 21-08-PLAN.md — Enrollment & out-of-band minting: device-flow lib + operator CLI + refresh-exchange (wave 3) [SR-03,04,16,17,18] — gate CLEARED (David sign-off); live device-flow enrollment DEFERRED to sweep
- [x] 21-09-PLAN.md — Governance & §5.4 adversarial acceptance suite: inventory + revocation runbook + 12-scenario suite + live probes (wave 4) [SR-15,16] — +anomaly→AuditLog leg; live UAT probes DEFERRED to sweep

**SR-09 (MCP credential binding) is intentionally NOT planned here** — it is entirely MCP-side (example-org/m365-mcp) per 21-RESEARCH.md + 21-CONTEXT.md. §5.4 scenarios 5 (prompt injection agent-enforcement) and 11 (MCP filesystem no-persistence) are likewise MCP-side; TeamSync ships their server-side slices only (content fencing SR-08; pass-through SR-17).
**UI hint**: yes (per-account opt-in toggle on the settings surface)

---

## Progress

| Milestone | Phases  | Plans       | Status              | Completed   |
| --------- | ------- | ----------- | ------------------- | ----------- |
| v1.0      | 1–9     | 77/78 + 1 deferred | ✅ Shipped (with C-04 deferrals) | 2026-05-21 |
| v2.0      | 10–16   | 44/44 | ✅ Code-complete on `main`; operational verification + cutover pending | 2026-05-26 (code) |
| v2.1      | 17–20   | 24/24 | 🟢 ALL 4 phases (17 PC-03 + 18 PC-04 + 19 PC-06 + 20 PC-05) code-complete on `main` + all 4 wiring follow-ups resolved; operator UAT pending (4 runbooks) | 2026-05-26 (code) |

### v2.0 Phase Progress

| Phase | Track | Plans Complete | Status | Completed |
|-------|-------|----------------|--------|-----------|
| 10. GitHub Auth + Storage Hybrid Foundation | PC-01 | 6/6 | ✅ Shipped | 2026-05-22 |
| 11. Repo Read Path + Conventions | PC-01 | 5/5 | ✅ Shipped (UAT-7 pending operator walk) | 2026-05-23 |
| 12. Repo Write Path + Markdown Editor | PC-01 | 6/6 | ✅ Code-complete (UAT pending) | 2026-05-26 |
| 13. App Runner CDK + Hosting Surface | PC-02 | 5/5 | ✅ Deployed (live) | 2026-05-25 |
| 14. SES Email Migration + Secrets Wiring | PC-02 | 7/7 | ✅ Code-complete (DKIM + prod-access pending) | 2026-05-25 |
| 15. Observability + Operational Cutover | PC-02 | 10/10 | ✅ Code-complete (8 runtime scenarios pending) | 2026-05-25 |
| 16. Import Existing GitHub Repo as TeamSync Project | PC-01 | 5/5 | ✅ Code-complete + deployed (UAT pending) | 2026-05-26 |

### v2.1 Phase Progress

| Phase | Track | Plans Complete | Status | Completed |
|-------|-------|----------------|--------|-----------|
| 17. PC-03 Inbox Foundation | PC-01 | 8/8 | 🟢 Code-complete on `main` (84/84 Phase 17 tests pass, tsc+build clean). Operator UAT pending (17-VERIFICATION.md, 13 scenarios). 2 follow-ups: notification-hook wiring + persist stubs | 2026-05-26 (code) |
| 18. PC-04 Module Framework + Guides + Resources | PC-01 | 6/6 | 🟢 Code-complete on `main` (39 module tests, verifier 12/12). Operator UAT pending (18-VERIFICATION.md, 13 scenarios) | 2026-05-26 (code) |
| 19. PC-06 Wikilinks + Backlinks | PC-01 | 6/6 | 🟢 Code-complete on `main` (44 tests, verifier 8/8). Operator UAT pending (19-VERIFICATION.md, 12 scenarios). Wiring follow-up (resolveWikilink + ObsidianModeToggle) RESOLVED 2026-05-26 | 2026-05-26 (code) |
| 20. PC-05 Timeline List View | PC-01 | 4/4 | 🟢 Code-complete on `main` (36 tests, verifier 7/7, reuse mandate confirmed). Operator UAT pending (20-VERIFICATION.md, 11 scenarios) | 2026-05-26 (code) |

---

_Roadmap created: 2026-03-13_
_v1.0 shipped: 2026-05-21 — 9 phases, 78 plans, ~20k LOC TypeScript_
_Reorganized for v2.0 buildout: 2026-05-21_
_v2.0 phases 10–15 derived from REQUIREMENTS.md: 2026-05-21 (50 reqs mapped, 0 orphans)_
_Phase 16 added: 2026-05-25 — import-existing-repo feature; CONTEXT pre-built from interactive context-gather (no `/gsd:discuss-phase` run); ready for `/gsd:plan-phase 16`_
_v2.0 code-complete: 2026-05-26 — all 7 phases (10-16), 44 plans merged on main; operational UAT + cutover + SES delivery pending_
_v2.1 kickoff: 2026-05-26 — Phase 17 PC-03 Inbox started; sequential build per dependency chain (PC-03 → PC-04 → PC-06 → PC-05); compressed `/gsd:discuss-phase` per PC_
