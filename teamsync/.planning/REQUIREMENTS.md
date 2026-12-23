# Requirements: team-sync

**Defined:** 2026-05-21 (milestone v2.0)
**Core Value:** Every team member can see what everyone else shipped yesterday, across all projects, without anyone having to write a status update.

**Scope:** v2.0 foundation wave — PC-01 (GitHub-backed project storage + git-client UI) + PC-02 (AWS App Runner hosting). Derived from `.planning/research/V2-SCOPING-REGISTRY.md` § "v2 Phase Candidate Detail" and § "v2.0 manifest" with all locked decisions from the 2026-05-19/20 scoping arc.

---

## v2 Requirements

Each requirement maps to exactly one phase via the Traceability table at the bottom (filled by gsd-roadmapper).

### PC-01 — GitHub-Backed Project Storage (Git Client UI)

#### Repo Mapping & Conventions

- [ ] **REPO-01**: Team-sync supports 1:1 mapping between one GitHub repo and one team-sync project (multi-repo deferred to v2.1 per C-20)
- [ ] **REPO-02**: A team-sync project's folder/file conventions are surface-rendered as project sections (markdown files → content blocks; folders → section groupings)
- [ ] **REPO-03**: Repos can override default conventions via an optional `.team-sync.yml` file at repo root (hybrid configuration model per locked decision #6)
- [ ] **REPO-04**: Three profile presets are available at project init: Coding project, Outreach (CRM-style), MS Suite deferred per OQ-05/C-17
- [ ] **REPO-05**: Profiles act as BOTH templates (opt-in scaffold for empty repos) AND render-config (always applies) — per OQ-03 resolution

#### Read Path

- [ ] **READ-01**: Team-sync fetches `.md` and code files from a project's GitHub repo and renders them as project content (read-only first cut)
- [ ] **READ-02**: Page-view triggers an automatic git fetch (lazy refresh model — no webhooks in v2.0 per C-19)
- [ ] **READ-03**: A manual refresh button on every project page triggers immediate fetch + cache bypass
- [ ] **READ-04**: Fetch results are cached for ~5 minutes by default (configurable per project) to reduce GitHub API consumption
- [ ] **READ-05**: GitHub API requests use `If-Modified-Since` headers so 304 responses don't count against rate limit (per C-19 mitigation)

#### Write Path

- [ ] **WRITE-01**: User can commit content changes from team-sync UI; team-sync writes to the underlying GitHub repo
- [ ] **WRITE-02**: User can push commits to remote from team-sync UI (mirrors `git push`)
- [ ] **WRITE-03**: On push-conflict (remote diverged), team-sync auto-pulls and retries with a merge commit (v2.0 default per OQ-04/C-18; in-app conflict resolution UI deferred to v2.2+)
- [ ] **WRITE-04**: Bot-attributed daily digest commits land in a `digests/` folder in git (per C-14 split — one commit per day)
- [ ] **WRITE-05**: Non-digest cron mutations (reset-today, auto-detect) remain in MongoDB cache and never commit to git (avoids git history clutter per C-14)

#### Markdown Editor (In-App)

- [ ] **MD-01**: Inline markdown editor uses CodeMirror 6 (per C-22 locked decision)
- [ ] **MD-02**: Editor supports file naming, basic syntax highlighting, and inline commit + push UX
- [ ] **MD-03**: Editor handles save-conflicts via the same auto-pull-and-merge flow as WRITE-03

#### Import Existing Repo as Project (Phase 16)

- [ ] **IMPORT-01**: Signed-in user can import an existing GitHub repo as a TeamSync project by pasting a full GitHub URL into a new "Import from GitHub" entry point in the New Project modal (sibling to "Import from Markdown") (per CONTEXT D-01, D-02, D-05, D-20, D-21)
- [ ] **IMPORT-02**: Import flow's App-install gate fires at URL submit BEFORE metadata/yml/README fetch; if `teamsync-app` isn't installed on the target org, the user sees a clean install deep-link and can retry after installing (per CONTEXT D-03; reuses Phase 10's `checkAppInstalledOnRepo`)
- [ ] **IMPORT-03**: If `.team-sync.yml` exists and parses cleanly, the import respects its `classification:` and `sections:` verbatim with the repo untouched; if it exists but is malformed, import is blocked with an inline error pointing the user to fix the yml in the repo (per CONTEXT D-06, D-08)
- [ ] **IMPORT-04**: If `.team-sync.yml` doesn't exist, the import auto-detects the repo's top-level folders, picks render-kind heuristics, and on Create writes a generated yml with `sections:` + `ignore:` that fully nullifies template defaults — runtime sections come exclusively from the yml (per CONTEXT D-09, D-09a; uses Phase 10's `putRepoFileContents` per RESEARCH Q4 override)
- [ ] **IMPORT-05**: Classification is a free-form string tag — schema enum on `Project.repo_profile` is relaxed and the field is renamed to `classification`; yml schema_version bumps 1 → 2 with `profile:` → `classification:`; the import dropdown suggests seeded baseline values ('coding', 'outreach') + distinct existing classifications from the DB, and accepts user-typed novel values; migrate wizard's UX stays enum-bound (per CONTEXT D-10, D-10a, D-11, D-12, D-13)
- [ ] **IMPORT-06**: Cross-project duplicate detection blocks importing a repo already linked to another TeamSync project (with a link to the existing project), preventing write races on digests + audit log (per CONTEXT D-07)
- [ ] **IMPORT-07**: Existing v2 projects (`repo_profile: 'coding' | 'outreach'`) keep working unchanged after the schema rename — backfill migration script (`code/scripts/migrate-classification-rename.ts`, dry-run-default + `--execute` gate) renames the field on Project docs as part of Plan 16-01 deployment; AuditLog has no `repo_profile` field so backfill is Project-only (per CONTEXT D-14, D-15, D-16; RESEARCH Q5 + Q6 confirmed scope)

#### Auth (Single GitHub App, User-Confirmed Divergence from C-15/C-19)

- [ ] **GHAUTH-01**: Users authenticate to team-sync via GitHub OAuth (single GitHub App `teamsync-app` provides both user-auth and server-to-server write)
- [ ] **GHAUTH-02**: Team-sync requires GitHub access for every team member; no degraded mode for non-GitHub users in v2.0 (per C-16 — v2.1 trigger for read-cache fallback)
- [ ] **GHAUTH-03**: Branch protection on canonical repos enforced (per C-15 mitigation set)
- [ ] **GHAUTH-04**: Required PR for sensitive paths (per C-15 mitigation set)
- [ ] **GHAUTH-05**: Signed commits supported for team-sync-originated git operations (per C-15 mitigation set)
- [ ] **GHAUTH-06**: Audit log of all team-sync write operations to git (per C-15 mitigation set, for v2.X CISO review evidence)

#### Storage Hybrid (Cache/Index Model — C-13)

- [ ] **STOR-01**: Git is canonical source-of-truth for project content (`.md` + code files)
- [ ] **STOR-02**: MongoDB remains canonical for non-project data: image uploads (GridFS), user profiles, session state
- [ ] **STOR-03**: MongoDB also serves as fast-lookup cache + search index for project content (eliminates per-page-view git scan)
- [ ] **STOR-04**: v1→v2 migration: existing v1 project records stay in MongoDB until each project owner explicitly migrates to a repo (coexistence per OQ-02 resolution)

### PC-02 — AWS App Runner Hosting

#### Hosting Surface (App Runner + CDK)

- [ ] **HOST-01**: Team-sync deploys to AWS App Runner in the `<aws-account-name>` account (<aws-account-id>) in the Tools OU under Standard Card org
- [ ] **HOST-02**: An AWS CDK stack in the team-sync repo defines all App Runner + dependent resources (`TeamSync-*` resource naming per C-08)
- [ ] **HOST-03**: App Runner is pinned to `min=max=1` instance count (cron concurrency mitigation per C-01)
- [ ] **HOST-04**: Container image is built and pushed to ECR (private repo `TeamSync-app`) on every deploy
- [ ] **HOST-05**: Cutover from local Docker to AWS hosting uses a 1-2 day parallel-run window; local Docker is retired (but DR-fallback available) after team-sync users migrate PWA installs to the new URL (per C-11)

#### Networking (DNS + TLS)

- [ ] **NET-01**: Production hostname is `teamsync.example.com` (GoDaddy DNS for v2.0; Route 53 migration is a triggered TODO)
- [ ] **NET-02**: ACM-issued TLS certificate covers the `teamsync.example.com` hostname; auto-renewed
- [ ] **NET-03**: Atlas IP allowlist is set to `0.0.0.0/0` with strong DB-user auth + TLS in transit (Path 1 per C-02; PrivateLink upgrade is a v2.3+ trigger)
- [ ] **NET-04**: A MongoDB Atlas DB user scoped to `<atlas-cluster>` is used for the App Runner connection (least-privilege)

#### Email (SES SDK Swap)

- [ ] **MAIL-01**: Email transport swaps from nodemailer-SMTP to AWS SES SDK (port 25 outbound is blocked by default per C-03)
- [ ] **MAIL-02**: SES bounce + complaint metrics are surfaced in CloudWatch
- [ ] **MAIL-03**: Email "from" address verified in SES; sender identity locked

#### Secrets Management

- [ ] **SEC-01**: All secrets (jwt-secret, mongodb-uri, github-app private key + client secret) live in AWS Secrets Manager (account <aws-account-id>)
- [ ] **SEC-02**: App Runner IAM role grants read-only access to the 3 staged secrets — never the broader Secrets Manager namespace
- [ ] **SEC-03**: Anthropic API key secret intentionally NOT staged in v2.0 (per Anthropic deferral to v2.1); auto-synopsis must degrade gracefully when missing (verified in v1.0, re-verify at PC-02 deploy)

#### Observability

- [ ] **OBS-01**: All App Runner stdout/stderr lands in CloudWatch Logs
- [ ] **OBS-02**: A CloudWatch Logs metric filter matches the `[scheduler] Firing X` pattern emitted by node-cron jobs
- [ ] **OBS-03**: A CloudWatch alarm fires (via SNS topic) if the scheduler-firing metric is absent for ≥25 hours (per C-09 — covers daily cron jobs)
- [ ] **OBS-04**: A health-check endpoint (`/api/health`) is exposed for App Runner load-balancer probes

#### Operational

- [ ] **OPS-01**: Cron jobs (digest, reset-today, auto-detect) run on the App Runner instance via the existing `tsx server.ts` entry path; node-cron scheduler firing pattern is preserved
- [ ] **OPS-02**: Auto-synopsis (Anthropic API) gracefully no-ops when `ANTHROPIC_API_KEY` env var is missing in App Runner config (verifies v1.0 fallback behavior end-to-end)
- [ ] **OPS-03**: First-run bootstrap (Phase 9 mechanism) runs once on first App Runner deploy (creates the host account); subsequent deploys are no-ops

---

## Future Requirements (deferred to v2.1+)

These were considered for v2.0 scope but explicitly deferred per locked decisions. Captured here so they don't get re-litigated.

### v2.1 Wave

- **REPO-A1** (was C-20): Multi-repo per project + multi-project per repo (1:1 only in v2.0)
- **REPO-A2** (PC-06): Wikilinks `[[note-name]]` parser + backlinks index — v2.1.3
- **READ-A1** (C-19/C-23): GitHub webhooks replace page-view polling for real-time refresh — v2.1
- **READ-A2** (C-16): Read-cache fallback for non-GitHub users (DB-cached view-only mode)
- **INBOX-** (PC-03 v2.1.1 / **Phase 17**): Per-project structured Inbox via GitHub Issues + `.md` context files
  - **INBOX-01**: Project-scoped inbox panel lists open GitHub Issues from linked repo; users can create new issues from inside team-sync via the App identity
  - **INBOX-02**: Cross-project "My Inbox" route aggregates Issues assigned to current user across linked repos via GitHub Search API (`q=is:open+is:issue+assignee:@me`); single call; 5-min cache
  - **INBOX-03**: Inbox items support linked markdown context files (`context_files` frontmatter field, path list); files commit to linked repo via Phase 12 write substrate
  - **INBOX-04**: Inbox-item schema includes three-tier estimate fields from schema-day-1 (`estimated_time.manual`, `.claude_assistant`, `.claude_centric`); v2.1 populates `.manual` only
  - **INBOX-05**: Sub-issues (GitHub native parent/child); parent estimate auto-sums children with visible "manual override" state when pinned
  - **INBOX-06**: Inbox notifications poll `GET /notifications` per user (~5min cache + `If-Modified-Since` 304s); webhook migration deferred to v2.2.X
  - **INBOX-07**: Permission model = GitHub default repo permissions + per-project override toggle to stricter modes (project-lead-only / RBAC)
  - **INBOX-08**: Actual-time-on-close capture optional + soft default (pre-fill = `time_since_creation` suggestion); doesn't block closure
  - **INBOX-09**: CodeMirror 6 inline editor surface (same primitive as Phase 12); v2.2.X swap-to-Monaco trigger if CodeMirror found insufficient
- **MODULE-** (PC-04 v2.1.2 / **Phase 18**): Plugin/module framework + Guides + Resources content modules
  - **MODULE-01**: Module manifest spec (`module.yml`, YAML via existing `yaml` dep) — id/version/name/icon/module_type/content_source/entry_point/permissions/update_channel/navbar
  - **MODULE-02**: Typed postMessage protocol envelope + `ModuleHost` interface designed sandbox-ready (C-27); in-process transport now, Worker-swappable; direct module `import()` prohibited
  - **MODULE-03**: Permission scope registry (`read.*` auto-grant first-party; `write.*`/`ai.invoke`/`notifications.send` sensitive click-through) + per-account grant persistence
  - **MODULE-04**: `ModuleInstall` collection (account-scoped) + curated registry + paste-URL install path (marketplace deferred)
  - **MODULE-05**: OAuth-consent-screen Enable-Module UX (C-30); re-prompts on scope changes
  - **MODULE-06**: Content-module fetch + cache via `withFreshToken` + RepoCache TTL + If-Modified-Since 304 (Phase 11); auto-flow updates (C-31)
  - **MODULE-07**: Left-navbar module entries in `AppShell`, AUGMENTING existing nav (LM5)
  - **MODULE-08**: Module render surface (`/modules/[moduleId]`) behind the `ModuleHost` boundary
  - **MODULE-09**: Two default content modules (Guides + Resources) from `example-org/teamsync-modules` sub-folders
  - **MODULE-10**: Canonical repo first commit — seed `teamsync-modules` (README + `guides/`+`resources/` + starter `module.yml`) via App identity
  - **MODULE-11**: "Share publicly" flow → PC-03 inbox item (Phase 17 `createIssue`) → host accept commits to canonical repo / deny closes (C-28)
  - **MODULE-12**: AuditLog enum extended (additive) with module lifecycle actions
- **WIKI-** (PC-06 v2.1.3 / **Phase 19**, supersedes REPO-A2): Obsidian-interop wikilinks + backlinks
  - **WIKI-01**: Wikilink token parser (`[[target]]`, `[[target|alias]]`, `[[target#heading]]`, code-fence-safe; `![[...]]` recognized-not-rendered)
  - **WIKI-02**: Filename-match resolver (case-insensitive basename, extension-optional) → resolved/unresolved/ambiguous (Obsidian semantics, OQ-15)
  - **WIKI-03**: Wikilink renderer in `MarkdownRenderer` — resolved→navigate, unresolved→broken-link, ambiguous→disambiguation picker
  - **WIKI-04**: Reverse-link (backlink) index per `{repo,ref}` — forward+reverse maps; `WikilinkIndex` model; sha-diffable
  - **WIKI-05**: Incremental index update on git fetch (re-scan changed `.md` only); full rebuild on demand
  - **WIKI-06**: Backlinks panel UI ("Linked from N") in Phase 17 `InboxItemDetail` sidebar (AUGMENT, LM5) + file detail view
  - **WIKI-07**: `context_files` dual-syntax (path OR `[[wikilink]]`); Phase 17 write/attach semantics preserved (EXTEND, C-43)
  - **WIKI-08**: `.obsidian/` handling — `Project.obsidian_commit_mode` (default gitignored) + settings toggle + lazy opt-in `.gitignore` write (OQ-14/C-39)
- **TIMELINE-** (PC-05 v2.1.4 / **Phase 20**): Timeline list view + nested-dropdown estimate input UX + subtask rollup
  - **TIMELINE-01**: `TIMELINE` tab renders project inbox items as chronological list (newest-first, date-bucketed)
  - **TIMELINE-02**: Row shows title/status/assignees/labels/date + `estimated_time.manual` (`4h`/`4h..5h`) + per-project scope aggregate
  - **TIMELINE-03**: Filter by status + assignee over the fetched set without full reload
  - **TIMELINE-04**: View-toggle control (`LIST` active; `GANTT`+`CALENDAR` disabled v2.2.2 placeholders)
  - **TIMELINE-05**: Shared estimate picker extended — point→range auto-fill `high=low+1`; per-unit validation (h 1-24, d 1-31, w 1-52, mo 1-12); units h/d/w/mo only (C-32)
  - **TIMELINE-06**: Parent rows show rolled-up estimate via existing `sumChildren` + AUTO-SUMMED/MANUALLY PINNED badge (C-34)
  - **TIMELINE-07**: Reuses inbox list route via `?include=frontmatter` (no parallel endpoint); non-v2 empty state; build gate green; no new packages
- **ANTHROPIC-A1**: Anthropic API key restoration (dual-org investigation per todo `2026-05-20-anthropic-teams-console-unification.md`)

### v2.2 Wave

- AI auto-estimation across PC-03 + PC-05
- Gantt + calendar timeline views
- Code-modules + Web Worker sandbox (PC-04)
- Marketplace UI + module discovery
- Full Obsidian markdown extensions (block refs, highlights, embeds, callouts)
- Graph view (PC-06)
- Richer inbox status states (labels or Projects v2)
- App Runner VPC connector + NAT gateway for static egress IP (audit-compliance upgrade per C-02)
- EventBridge migration for cron observability (per C-01 + C-09)

### v3.0+

- Mobile native app
- Local-first / offline editing
- Electron desktop app (per C-12)
- Import-from-Obsidian-vault migration UX

---

## Out of Scope

Explicit exclusions documented to prevent scope creep within v2.0.

| Feature                                  | Reason                                                                       |
| ---------------------------------------- | ---------------------------------------------------------------------------- |
| Multi-repo per project                   | C-20 — v2.1 trigger; 1:1 mapping ships in v2.0                              |
| GitHub webhooks                          | C-19/C-23 — v2.1 trigger; polling + 5-min cache in v2.0                     |
| MS Suite binary file storage             | C-17/OQ-05 — v2.X trigger; only `.md` + code in v2.0                         |
| In-app conflict resolution UI            | C-18 — v2.2+ trigger; auto-pull + merge-commit in v2.0                       |
| Anthropic API setup                      | Dual-org investigation pending — v2.1 trigger; v2.0 ships with graceful fallback when key missing |
| AWS PrivateLink for MongoDB              | C-02 — v2.3+ trigger; 0.0.0.0/0 + strong auth in v2.0                       |
| App Runner VPC connector / static egress | C-02 — v2.3+ trigger; tied to PrivateLink decision                           |
| Multi-region / multi-env deployment      | v2.0 ships single us-east-1 instance only                                    |
| EventBridge cron migration               | C-01/C-09 — v2.3+ trigger; pin-to-1 mitigation in v2.0                       |
| Webhooks / push notifications            | v2.0 polling-only; webhooks across PC-01 + PC-03 = v2.2.X trigger            |
| Public-facing project pages              | Internal tool only (carries over from v1)                                    |
| OAuth providers other than GitHub        | GitHub is the canonical identity provider for v2 (per PC-01 auth model)      |
| Per-user roles beyond host/member        | Single role tier sufficient for internal team v2.X                           |

---

## Traceability

Mapping requirements to phases. Filled in by `gsd-roadmapper` during roadmap creation.

| Requirement | Phase | Status |
| ----------- | ----- | ------ |
| REPO-01 | Phase 11 | Pending |
| REPO-02 | Phase 11 | Pending |
| REPO-03 | Phase 11 | Pending |
| REPO-04 | Phase 11 | Pending |
| REPO-05 | Phase 11 | Pending |
| READ-01 | Phase 11 | Pending |
| READ-02 | Phase 11 | Pending |
| READ-03 | Phase 11 | Pending |
| READ-04 | Phase 11 | Pending |
| READ-05 | Phase 11 | Pending |
| WRITE-01 | Phase 12 | Pending |
| WRITE-02 | Phase 12 | Pending |
| WRITE-03 | Phase 12 | Pending |
| WRITE-04 | Phase 12 | Pending |
| WRITE-05 | Phase 12 | Pending |
| MD-01 | Phase 12 | Pending |
| MD-02 | Phase 12 | Pending |
| MD-03 | Phase 12 | Pending |
| IMPORT-01 | Phase 16 | Pending |
| IMPORT-02 | Phase 16 | Pending |
| IMPORT-03 | Phase 16 | Pending |
| IMPORT-04 | Phase 16 | Pending |
| IMPORT-05 | Phase 16 | Pending |
| IMPORT-06 | Phase 16 | Pending |
| IMPORT-07 | Phase 16 | Pending |
| GHAUTH-01 | Phase 10 | Pending |
| GHAUTH-02 | Phase 10 | Pending |
| GHAUTH-03 | Phase 10 | Pending |
| GHAUTH-04 | Phase 10 | Pending |
| GHAUTH-05 | Phase 10 | Pending |
| GHAUTH-06 | Phase 10 | Pending |
| STOR-01 | Phase 10 | Pending |
| STOR-02 | Phase 10 | Pending |
| STOR-03 | Phase 10 | Pending |
| STOR-04 | Phase 10 | Pending |
| HOST-01 | Phase 13 | Pending |
| HOST-02 | Phase 13 | Pending |
| HOST-03 | Phase 13 | Pending |
| HOST-04 | Phase 13 | Pending |
| HOST-05 | Phase 15 | Pending |
| NET-01 | Phase 13 | Pending |
| NET-02 | Phase 13 | Pending |
| NET-03 | Phase 13 | Pending |
| NET-04 | Phase 13 | Pending |
| MAIL-01 | Phase 14 | Pending |
| MAIL-02 | Phase 14 | Pending |
| MAIL-03 | Phase 14 | Pending |
| SEC-01 | Phase 14 | Pending |
| SEC-02 | Phase 14 | Pending |
| SEC-03 | Phase 14 | Pending |
| OBS-01 | Phase 15 | Pending |
| OBS-02 | Phase 15 | Pending |
| OBS-03 | Phase 15 | Pending |
| OBS-04 | Phase 15 | Pending |
| OPS-01 | Phase 15 | Pending |
| OPS-02 | Phase 15 | Pending |
| OPS-03 | Phase 15 | Pending |

**Coverage:**
- v2.0 requirements: 57 total (35 PC-01 + 22 PC-02 — IMPORT-01..07 added 2026-05-26 for Phase 16)
- Mapped to phases: 57 / Unmapped: 0 ✓
- PC-01 → Phases 10–12 + 16 (parallel-track with PC-02)
- PC-02 → Phases 13–15 (parallel-track with PC-01)

**Cross-PC dependencies:** None. PC-01 (Phases 10–12 + 16) and PC-02 (Phases 13–15) are independently executable. Within PC-01, phases form a chain (10→11→12) with Phase 16 as a late-added sibling depending on Phase 10 + Phase 11.

---

_Requirements defined: 2026-05-21_
_Traceability filled by gsd-roadmapper: 2026-05-21_
_Source: `.planning/research/V2-SCOPING-REGISTRY.md` (1922 lines, locked 2026-05-20) + `.planning/HANDOFF.json` (pre-flight state)_
_IMPORT-01..07 added: 2026-05-26 — Phase 16 (import-from-github) added mid-v2.0; mapped from 16-CONTEXT.md decisions D-01..D-30_
