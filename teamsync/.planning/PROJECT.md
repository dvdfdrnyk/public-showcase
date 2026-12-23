# team-sync

## What This Is

**team-sync** is an internal team productivity tool that gives a small team a shared, real-time view of every project they are working on. It tracks daily progress automatically via a nightly CRON job that detects file changes and generates AI-written summaries (Anthropic), surfaces activity through a notification inbox and GitHub-style heartbeat graphs, keeps all progress reports — auto-generated and human-written — in one place, and self-hosts via single-command Docker Compose against MongoDB Atlas (free M0 tier).

**Shipped:** v1.0 on 2026-05-21 (9 phases, 78 plans, ~20k LOC TypeScript). See [`MILESTONES.md`](MILESTONES.md) for full delivery.

**Current milestone:** v2.0 v2-buildout (defined 2026-05-21). See `## Current Milestone` below + [`research/V2-SCOPING-REGISTRY.md`](research/V2-SCOPING-REGISTRY.md) for the 1922-line locked-scope registry (PC-01..PC-06; v2.0 = PC-01 + PC-02 only).

## Current Milestone: v2.0 v2-buildout

**Goal:** Establish v2.0 foundation — GitHub becomes canonical store for `.md` and code files (PC-01); team-sync moves from local Docker to AWS App Runner hosting (PC-02). Both tracks run in parallel.

**Effort estimate:** ~6–10 weeks combined (PC-02 ~1.5–3 days mostly pre-flighted; PC-01 dominated by GitHub auth integration + initial git-client UI primitives + CISO-review-deferred mitigations).

**Target features (PC-01 — GitHub-backed storage + git-client UI):**
- Read-only repo rendering (markdown files surface as project content via folder conventions or `.team-sync.yml` override)
- Basic read-write (commit + push from team-sync UI; auto-pull + merge-commit on conflict)
- Auth: OAuth-per-user for read + single GitHub App for write (diverges from C-15/C-19 two-entity model; user-confirmed)
- Refresh: on-page-view + manual button; ~5min cache; If-Modified-Since (304 free)
- Repo mapping: 1:1 only for v2.0 (multi-repo / multi-project deferred to v2.1 — C-20)
- Storage hybrid: Git canonical for project content; MongoDB cache/index + canonical for non-project data (image uploads, user profiles, session state) — C-13
- Cron handling: digest commits to `digests/` folder in git; reset-today + auto-detect stay in DB cache — C-14
- Markdown editor: CodeMirror 6 — C-22

**Target features (PC-02 — AWS hosting migration):**
- App Runner deployment in account `<aws-account-name>` (<aws-account-id>) in Tools OU
- CDK stack in team-sync repo; resource naming `TeamSync-*` prefix — C-08
- ECR + Route 53 + ACM for `teamsync.example.com` (GoDaddy DNS for v2.0; Route 53 cutover deferred)
- SES SDK swap for email — C-03
- Secrets Manager wiring for all secrets (pre-staged)
- Cron concurrency: pin App Runner to min=max=1 — C-01
- Observability: CloudWatch Logs metric filter on scheduler firing pattern + SNS alarm — C-09
- Atlas networking: 0.0.0.0/0 + strong auth + TLS (PrivateLink deferred — C-02)
- Cutover: 1-2 day parallel-run window with local Docker (DR fallback)

**Key context:**
- Sequencing: Option 2 autonomy — PC-01 + PC-02 parallel; orchestrator pauses for go/no-go after each PC verify
- Pre-flight COMPLETE (2026-05-20) — see [HANDOFF.json](HANDOFF.json) for AWS account, GitHub App, MongoDB Atlas, Secrets Manager identifiers
- v2.0 cuts deferred to v2.1+: multi-repo per project (C-20), GitHub webhooks (C-19/C-23), PC-03..PC-06 features, MS Suite binary tracking (C-17), Anthropic API setup (dual-org investigation)
- v2.X deferrals: Phase 9 Docker verify (C-04), PC-04 modules content governance (C-29)

**Risk flags carrying forward:**
- C-15 CISO review of single-GitHub-App auth model — formal review during v2.X verification wave; mitigations captured during PC-01 plan-phase
- C-13 MongoDB role decision (cache/index hybrid locked; verify at PC-01 plan-phase)
- Phase 9 Docker self-hosting verification (deferred to v2.X QA wave per C-04)

## Core Value

Every team member can see what everyone else shipped yesterday, across all projects, without anyone having to write a status update.

## Requirements

### Validated

- ✓ Team members can browse all projects with tag filtering and search — v1.0
- ✓ Each member can mark which projects they're working on today (visible to the whole team) — v1.0
- ✓ Nightly CRON auto-detects file changes per project and creates AI-summarized progress threads — v1.0 (with graceful fallback when Anthropic unavailable)
- ✓ Team members can create manual progress threads on any project (including non-filesystem projects) — v1.0
- ✓ All threads support markdown replies with inline images — v1.0 (GridFS storage, `attachment:<file_id>` protocol, lightbox)
- ✓ Each project shows a heartbeat graph (90-day activity heatmap, 0–4 intensity scale) — v1.0 (pure-SVG)
- ✓ Projects are sorted by recent activity (manual + auto combined) — v1.0 (four-tier sort: new/active/dormant)
- ✓ Each user has a notification inbox with unread badge — v1.0 (12 event types)
- ✓ Users receive a morning daily digest of yesterday's activity across their projects — v1.0 (in-app + optional Nodemailer email)
- ✓ Notifications respect per-user preferences (granular event types, mute per project) — v1.0
- ✓ Users are notified of replies, @mentions, auto-threads, and project membership changes — v1.0
- ✓ @username mentions in replies trigger targeted notifications — v1.0
- ✓ Thread synopses are editable with full edit history preserved — v1.0
- ✓ Replies are author-editable with soft-delete support — v1.0
- ✓ Tags are normalized (slug-based) with label consistency enforced across projects — v1.0
- ✓ Multi-user authentication with self-registration + host approval — v1.0 (JWT + httpOnly cookies, status gating, token denylist; replaced the v1-planned "simple shared token" approach during Phase 06)
- ✓ MongoDB indexes created for all primary query patterns at setup — v1.0
- ✓ Self-hostable via Docker Compose with PWA install + offline fallback — v1.0 (added as Phase 9 mid-milestone)

### Active

_v2.0 Active requirements will be defined during `/gsd:new-milestone v2.0`. The locked scope lives in [`research/V2-SCOPING-REGISTRY.md`](research/V2-SCOPING-REGISTRY.md). Sketch:_

- [ ] **PC-01:** GitHub-backed project storage + git-client UI for the markdown vault
- [ ] **PC-02:** AWS App Runner production hosting (separate workload account `<aws-account-name>` <aws-account-id>)
- [ ] **ACTV-05 (carryover):** Auto-thread creation upserts `activity_logs` with file change data — verify wiring; tick when confirmed
- [ ] Phase 9 verification (Docker self-hosting + PWA end-to-end) — deferred per C-04 to v2.X QA wave

### Out of Scope

- Mobile app — web-first; native deferred to v3.0+
- Real-time WebSocket updates — polling acceptable through v2.X (Change Streams optional upgrade)
- Video attachments — images only via GridFS
- Global tag registry with rename/merge — embedded tags with label lock sufficient
- Per-user roles/permissions — single role tier (`host` vs `member`) sufficient for v2.X
- Public-facing project pages — internal tool only
- Anthropic API setup as separate team-sync key — deferred to v2.1 (dual-org investigation in progress; v2.0 must ship with graceful fallback when API key missing)
- Webhooks (GitHub App webhooks disabled) — deferred to v2.2.X

## Context

- **v1.0 shipped 2026-05-21:** ~20,354 LOC TypeScript across 170 files; 199 files changed across 78 plans / 114 tasks over ~70 days.
- **Tech stack:** Next.js 16 App Router, MongoDB Atlas M0, JWT + httpOnly cookies, Mongoose, Vitest + MongoMemoryServer, Tailwind v4, react-markdown + rehype-sanitize, GridFS, node-cron, Anthropic SDK, Nodemailer, esbuild (server.ts), Serwist (PWA).
- **v2.0 prep complete (2026-05-20):** AWS account `<aws-account-name>` <aws-account-id> + CDKToolkit + Tools OU; GitHub App `teamsync-app` (App ID <github-app-id>, Install <installation-id>) org-owned by example-org; MongoDB Atlas project `team-sync` + M0 cluster `<atlas-cluster>`; Secrets Manager pre-staged (jwt-secret, mongodb-uri, github-app); GoDaddy DNS access confirmed for `teamsync.example.com`. Full identifier set in [`HANDOFF.json`](HANDOFF.json).
- **Authoritative implementation reference:** `TEAM-SYNC.md` (v1 schemas/API/CRON/code patterns) + `.planning/codebase/` (stack/architecture/structure maps).
- **Sister project:** Standard Card (23-street repo) — shares the same AWS org root + IdC permission set, but is a separate workload. Standard Card workload stacks were torn down 2026-05-19; this teardown is NOT a team-sync blocker.

## Constraints

- **Database:** MongoDB Atlas M0 (512 MB free tier) — finalized; sufficient for internal team scale through v2.X
- **AI:** Anthropic API for auto-synopsis — graceful fallback required when key missing (verified in v1.0; must re-verify in v2.0 PC-02 deploy)
- **Storage:** GridFS for images — monitor usage against 512MB shared limit
- **Production deployment:** AWS App Runner in account `<aws-account-name>` <aws-account-id>, region `us-east-1`, profile `<aws-profile>`
- **Domain:** `teamsync.example.com` (GoDaddy DNS through v2.0; Route 53 cutover triggered TODO fires on AWS CloudFront approval)
- **GitHub:** Single org-owned GitHub App (`teamsync-app`) for both user-auth (OAuth login) and server-to-server (write to `example-org/teamsync-modules`) — diverges from V2-SCOPING-REGISTRY C-15/C-19 two-entity model; user-confirmed
- **Auth:** JWT + httpOnly cookies + GitHub OAuth (v2.0) replacing v1's username/password self-register + JWT
- **Code directory:** All application source lives in `code/` subdirectory; **pnpm** commands must run from `code/` (migrated from npm 2026-05-27 for supply-chain hardening — pnpm pinned via corepack; never use npm/npx; see `SUPPLY-CHAIN-HARDENING.md`)

## Key Decisions

| Decision                                                              | Rationale                                                                                               | Outcome   |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | --------- |
| MongoDB Atlas M0                                                      | Native JSON, free tier, Atlas Triggers / node-cron flexibility, GridFS for images                       | ✓ Good — shipped v1.0 with no scale issues; carrying into v2.0 |
| GridFS for image storage                                              | Zero additional infrastructure for v1; counts against 512MB limit                                       | ✓ Good — usage well under limit at v1.0 ship |
| Simple shared token → multi-user JWT cookies (mid-milestone pivot)    | Shared token discovered insufficient when serving multiple team members on the same network; Phase 06 added JWT + self-registration + host approval | ✓ Good — clean migration; v2.0 will add GitHub OAuth on top |
| Tags embedded in projects (not separate collection)                   | Fast reads, no joins; slug normalization + `$addToSet` prevents duplicates                              | ✓ Good — label lock-in worked; no rename/merge friction encountered |
| `authorship.origin` immutable on threads                              | Always know whether a thread was auto-generated or human-created, even after edits                      | ✓ Good — manually enforced via dot-notation $set in synopsis route |
| Intensity score = composite (file changes + manual threads + replies) | Ensures non-filesystem projects (design, research) sort fairly alongside code projects                  | ✓ Good — percentile-bucket algorithm wired into all activity-emitting paths |
| Manual threads + replies both upsert `activity_logs`                  | Non-filesystem projects remain visible on heartbeat graph                                               | ✓ Good — recordManualActivity() shared lib pattern held up |
| Code in `code/` subdirectory (not project root)                       | create-next-app blocked at root by `.claude/` + `.planning/` dirs                                       | ✓ Good — clean separation; `.planning/` lives outside the deployable surface |
| Anthropic API optional, graceful fallback when missing                | Avoid hard dependency on third-party API for daily operations                                           | ✓ Good — synopsis_fallback field + retry endpoint pattern works; carry into v2.0 |
| Self-hosting via Docker Compose + PWA + first-run bootstrap           | Single-command setup for internal teams without ops overhead                                            | ✓ Good — Phase 9 added mid-milestone; SETUP.md user-facing |
| **v2.0 will keep MongoDB Atlas (not migrate to GitHub-backed)**       | PC-01 adds GitHub as additional storage layer for vault, but MongoDB stays as the operational DB         | — Pending v2.0 verification |
| **v2.0 production hosting: AWS App Runner in separate account**       | Team-sync workload isolated from Standard Card workloads; same org, separate OU                          | — Pending v2.0 PC-02 deploy |
| **Single GitHub App for user-auth + server-to-server (v2.0)**         | Diverges from C-15/C-19 two-entity model in scoping registry; user-confirmed after example-org policy investigation | — Pending v2.0 PC-01 implementation |
| **Anthropic API key deferred to v2.1 (dual-org investigation)**       | Existing org's API key has cross-team-access concerns; investigating Anthropic Teams unification        | — Pending v2.1 |

---

## Evolution

This document evolves at phase transitions and milestone boundaries.

**After each phase transition** (via `/gsd:execute-phase` or `/gsd:progress`):
1. Requirements invalidated? → Move to Out of Scope with reason
2. Requirements validated? → Move to Validated with phase reference
3. New requirements emerged? → Add to Active
4. Decisions to log? → Add to Key Decisions with Outcome
5. "What This Is" still accurate? → Update if drifted

**After each milestone** (via `/gsd:complete-milestone`):
1. Full review of all sections
2. Core Value check — still the right priority?
3. Audit Out of Scope — reasons still valid?
4. Update Context with current state (LOC, tech stack, shipped features)
5. Update Constraints if production deployment / architecture has changed
6. Append milestone narrative + key decisions to MILESTONES.md
7. Snapshot lessons learned into RETROSPECTIVE.md

---

_Last updated: 2026-05-21 after defining v2.0 milestone scope (/gsd:new-milestone v2.0)_
_v1.0 close: 2026-05-21_
