---
doc_type: v2-scoping-registry
project: team-sync
related_milestone: v2.0 (planned)
status: feasibility-scoping
created: 2026-05-19
last_updated: 2026-05-20
authors: David, Claude
purpose: |
  Single source of truth for every constraint, phase candidate, design
  tension, and open question affecting team-sync v2. Append-only by
  intent — entries are added as discovered, dispositions update in
  place, but entries are never deleted (resolved ones flip status with
  a resolution-note). New concepts/ideas from the user accumulate at
  the bottom and get re-classified into the structured registry as
  they sharpen.

  Three structured registries:
    - Constraints (C-NN) — implementation constraints, design tensions
    - v2 Phase Candidates (PC-NN) — features/changes proposed for v2
    - Open Questions / Decisions (OQ-NN) — explicit pending decisions

  Programmatically structured: each row has a stable id, category,
  severity/priority, status, and disposition. Greppable + machine-
  parseable. Resolution is the explicit endgame for each row — every
  entry either ships a solution, gets deferred to a triggered todo, or
  gets an explicit user decision to accept/reject.

  Originally created during AWS hosting feasibility scoping (single
  feature). Expanded into full v2 scoping registry on 2026-05-19 when
  user surfaced GitHub-as-source-of-truth project storage rewrite (PC-01)
  as a parallel/competing v2 candidate. The registry now scopes the
  entire v2 milestone, not just AWS hosting.
schema_version: 1.1
---

# team-sync v2 Scoping Registry — Constraints + Phase Candidates + Open Questions

**This file is the canonical scoping registry for team-sync v2.** It accumulates every constraint, phase candidate, design tension, and open question the user surfaces during v2 planning. Each entry gets a stable ID, severity/priority, and disposition. The endgame is that every row resolves — either via in-phase implementation, a triggered-deferred todo, or an explicit user decision to accept/reject.

Originally scoped to AWS hosting (PC-02). Expanded to the full v2 milestone on 2026-05-19 when GitHub-as-source-of-truth project storage rewrite (PC-01) surfaced. Additional phase candidates accumulate below.

---

## How to use this file

- **Adding a constraint:** append a new row to `## Constraints Summary` + a new section under `## Constraint Detail`. Assign next C-NN id. Set `status: open` and `disposition: tbd` until resolved.
- **Adding a v2 phase candidate:** append a new row to `## v2 Phase Candidates Summary` + a new section under `## Phase Candidate Detail`. Assign next PC-NN id. Capture: scope, locked decisions, open questions, constraints touched, estimated effort.
- **Adding an open question:** append to `## Open Questions Summary` with next OQ-NN id. Move to "resolved" with a decision note when answered.
- **Updating any entry:** edit in place. If status flips to `resolved`, fill in resolution note + commit hash if applicable + date. Do NOT delete rows.
- **Adding a concept/idea:** drop it at the bottom under `## Concepts + Ideas (raw)`. Claude or the user re-classifies into structured rows as the idea sharpens.
- **Linking:** entries can reference each other via id. Plans + todos backlink to specific ids.

---

## v2 Phase Candidates Summary

Sorted by entry order (final sequencing TBD per user direction: "completed / recontextualized in order of importance once the entire project and these new phases are scoped out").

| ID | Title | Scope size | Touches | Status | Open questions |
|---|---|---|---|---|---|
| PC-01 | GitHub-backed project storage + git-client UI | 🔴 LARGE (storage rewrite + new UI paradigm) | All v1 surfaces; possibly eliminates MongoDB; reshapes deployment story | scoping | OQ-01, OQ-02, OQ-03, OQ-04, OQ-05 |
| PC-02 | AWS hosting migration | 🟡 MEDIUM (~1.5-3 days) | New AWS account, App Runner CDK, Standard Card mgmt-org additions | scoping (was original purpose of this file) | OQ-06 |
| PC-03 | Per-project structured Inbox (AI-ingestible tasks via GitHub Issues + git-tracked context) | 🟡 MEDIUM (depends on PC-01 foundation) | New inbox UI; GitHub Issues integration; markdown editor in team-sync; cross-project aggregation; ties to v1 Phase 5 (parallel, not replacement) | scoping | OQ-07 |
| PC-04 | Plugin/module framework + 2 default modules (Guides, Resources) | 🟡 MEDIUM (framework v2 first cut; runtime marketplace v2.x) | Left navbar architecture; module manifest spec; permission-grant UX; admin-controlled default-content repos; community contribution pipeline | scoping | OQ-08, OQ-09, OQ-10 |
| PC-05 | Timeline + project-scope visualization (consumes PC-03 estimates) | 🟡 MEDIUM (list view v2.0; Gantt + calendar v2.x; AI auto-estimation v2.x trigger) | Timeline UI (list / Gantt / calendar); estimate input UX (nested dropdowns); subtask rollup logic; "Time Saved with Claude" derived metric (v2.x AI-dependent) | scoping | OQ-11, OQ-12, OQ-13 |
| PC-06 | Obsidian-interop + feature parity (wikilinks, backlinks, graph view) | 🟡 MEDIUM (wikilinks + backlinks v2.0; graph view + full Obsidian-markdown extensions v2.x) | Markdown rendering (PC-01 surface); backlinks index; graph-view UI; `.obsidian/` directory tolerance; PC-03 `context_files` syntax interop | scoping | OQ-14, OQ-15, OQ-16 |

---

## Open Questions Summary

| ID | Question | Touches PC | Status |
|---|---|---|---|
| OQ-01 | What's the cron-jobs interaction with git when team-sync writes back? Do `runMorningDigest` / `runResetToday` / `runAutoDetect` commit to git, or stay DB-only? | PC-01 | **resolved 2026-05-20** — Split: digest commits to `digests/` folder; reset+auto-detect stay in DB cache (see C-14) |
| OQ-02 | v1 → v2 migration: existing MongoDB projects export to git, coexist, or get deprecated? | PC-01 | **resolved 2026-05-20** — coexistence during v2.X; v1 project records stay in DB until each migrates to a repo. NON-project v1 data (image uploads, user profiles) stays in MongoDB canonically. |
| OQ-03 | Profile picker semantics: profile scaffolds folders in the repo (mutates GitHub), OR profile is purely render-config (no repo mutation), OR both? | PC-01 | **resolved 2026-05-20** — both. Profile = template (opt-in scaffold for empty repos) + render-config (always applies). |
| OQ-04 | Conflict-resolution UX when user pushes via team-sync and remote has diverged (rebase prompt? auto-pull? manual resolve?) | PC-01 | **resolved 2026-05-20** — auto-pull + retry with merge commit for v2.0; in-app resolve UI v2.2+ (see C-18) |
| OQ-05 | MS Suite binary file storage + version-control story — explicitly DEFERRED for v2 first cut, but where does it live in roadmap? v2.x sub-phase or v3 milestone? | PC-01 | **deferred 2026-05-20** — v2.x sub-phase trigger (lean). MS Suite was an early-surfaced profile idea; momentum suggests it'll come back as a real need. |
| OQ-06 | SOC 2 audit boundary for team-sync account — `Tools` OU placement requires auditor confirmation when SOC 2 audit begins | PC-02 | **deferred 2026-05-20** — confirm at SOC 2 kickoff; Tools OU placement is the lean. See C-06. |
| OQ-07 | Inbox permission model — who can create inbox items for whom? Anyone with repo access (GitHub default), or richer team-sync layer (project leads only, role-based, etc.)? | PC-03 | **resolved 2026-05-20** — Hybrid: GitHub default permissions with per-project override toggle to stricter modes (project-lead-only / RBAC) if a project needs it. |
| OQ-08 | Module manifest schema specification — exact YAML/JSON fields a module declares (id, version, scopes, entry points, sourcing). Deferred to plan-phase. | PC-04 | **deferred 2026-05-20** — defined at PC-04 plan-phase (v2.1.2). Proposed fields locked in C-26 detail. |
| OQ-09 | Module discovery UX for the future marketplace — how do users find available modules? GitHub search, hosted marketplace UI, curated index? | PC-04 | **deferred 2026-05-20** — v2.X marketplace trigger; likely paste-URL day-1 + curated marketplace UI later. |
| OQ-10 | Module update cadence — auto-update, manual, or notification-based? When 23 Street pushes new Guides content, how does each install pick it up? | PC-04 | **resolved 2026-05-20** — mixed by type (content auto-fetch+cache; code notification-based + semver-aware). See C-31. |
| OQ-11 | Estimate time-unit granularity — does PC-03 schema include `minutes` and `years` as valid units, or stop at `hours` ↔ `months`? User flagged "maybe minutes?" and "maybe years?" as uncertain. | PC-03, PC-05 | **resolved 2026-05-20** — v2.0: hours+days+weeks+months only (no minutes, no years). v2.1 trigger: add minutes and/or years if demand surfaces. |
| OQ-12 | Timeline-view default for v2.0 — which view (list, Gantt, calendar) ships as the v2.0 default? Other views deferred to v2.x. | PC-05 | **resolved 2026-05-20** — list view ships in v2.1.4; Gantt + calendar deferred to v2.2.2. See C-35. |
| OQ-13 | Actual-time-vs-estimated calibration — does PC-03 capture `actual_time` on close? Calibration data enables future estimate-accuracy metrics + AI training signal. | PC-03, PC-05 | **resolved 2026-05-20** — Optional + soft default (pre-fill with time-since-creation as suggestion; user adjusts or accepts). Doesn't block closure. |
| OQ-14 | `.obsidian/` directory handling — gitignore by default (per-user local settings), commit as team-shared config, or per-repo override? Affects whether Obsidian config travels with the repo. | PC-06 | **resolved 2026-05-20** — default-gitignore + per-repo opt-in commit toggle in project settings. See C-39. |
| OQ-15 | Wikilink resolution semantics — when `[[note-name]]` is bare, how does team-sync resolve it? Across whole vault by filename match? Scoped to current folder? With explicit path required? Obsidian's behavior is "first match by filename" — replicate or differ? | PC-06 | **resolved 2026-05-20** — v2.1.3: filename-match (Obsidian behavior) + disambiguation UI picker on collision. v2.1+ trigger: add frontmatter aliases support. |
| OQ-16 | Graph view performance ceiling — at what note-count does naive D3 rendering break down? Need lazy/virtualized rendering or different graph viz tech? | PC-06 | **resolved 2026-05-20** — benchmark at v2.2.X PC-06 plan-phase; tech-choice deferred to that time. See C-41. |

---

## Constraints Summary

Sorted by current severity. Statuses: `open` / `mitigated` / `resolved` / `accepted` (accepted = constraint exists but explicit user decision to live with it).

| ID | Category | Severity | Constraint | Status | Disposition |
|---|---|---|---|---|---|
| C-01 | Architecture | 🔴 HIGH | Cron jobs (`scheduler.ts:18-46`) have no concurrency guard. Multi-instance host = double-fire. | **mitigated 2026-05-20** | v2.0: pin App Runner to min=max=1 (no code change). v2.3.X trigger: choose between MongoDB lease lock OR EventBridge refactor — defer until traffic exceeds single-instance capacity. |
| C-02 | Network | 🟡 MEDIUM | App Runner has no static egress IP without VPC connector (~$5-15/mo); MongoDB Atlas IP allowlist becomes `0.0.0.0/0` with auth-only OR PrivateLink (~$60/mo floor) | **resolved 2026-05-20** | v2.0: 0.0.0.0/0 + strong Atlas auth + TLS + scoped DB user. v2.3+ trigger (security upgrade): App Runner VPC connector + NAT gateway for static egress IP when audit/compliance posture requires. |
| C-03 | Email | 🟡 MEDIUM | New AWS accounts have port 25 blocked outbound by default. nodemailer's default SMTP transport fails. | **resolved 2026-05-20** | Swap nodemailer transport to AWS SES SDK (~1 hr). AWS-native, ~$0.10/1000 emails, bounce/complaint metrics included. Implement at PC-02 plan-phase (v2.0). |
| C-04 | Workflow | 🟡 MEDIUM | Phase 9 (Docker self-host) verification is dangling (`todos/pending/2026-03-25-verify-phase-9-docker-self-hosting-and-pwa-end-to-end.md`). Local-Docker path is untested-since-2026-03-24 if AWS path hits issues. | **deferred 2026-05-20** | System will be largely rebuilt in v2; v1 tasks may or may not still apply. Phase 9 verification (and other v1-era todos) revisited during v2 QA/audit wave once v2.0 ships and applicability is confirmed. |
| C-05 | Org structure | 🟢 LOW | Standard Card AWS Organization's 3 enforce-mode SCPs auto-apply to any new member account. team-sync inherits us-east-1-only, no-IAM-users, no-root-except-billing. | mitigated | All 3 SCPs are net-positive for team-sync; no carve-outs needed |
| C-06 | Org structure | 🟢 LOW | SOC 2 Type 2 audit boundary for Standard Card may or may not extend to team-sync account. Auditor scoping is the actual gate. | **deferred 2026-05-20** | Tools OU lean for boundary placement; final scope confirmation at SOC 2 kickoff with auditor. Captured as flagged item for that conversation. Resolves OQ-06. |
| C-07 | Operational | 🟢 LOW | `<legacy-iam-user>` legacy IAM user is the `[default]` AWS profile in `~/.aws/credentials`. Any AWS CLI command missing `--profile` silently falls back to wrong account. Hit during 2026-05-19 destroy script. | mitigated | Explicit `--profile` on every command; permanent cleanup tracked in Standard Card `.planning/todos/pending/2026-05-19-replace-<legacy-iam-user>-iam-user.md` |
| C-08 | Naming | 🟢 LOW | Standard Card convention (memory "aws resource naming") says AWS-visible identifiers use `Standard*`. team-sync is a separate project — should its resources be `Standard-teamsync-*`, `TeamSync-*`, or `IntTool-teamsync-*`? | **resolved 2026-05-20 (auto-ratified)** | `TeamSync-*` for resource names (project-scoped, distinct from Standard Card resources). Org-level umbrella stays "Standard" (AWS Org name). |
| C-09 | Observability | 🟡 MEDIUM | node-cron crashes in-process leave no AWS-side signal. CloudWatch can capture logs but won't alert on missed runs without explicit heartbeat or schedule comparison. | **resolved 2026-05-20** | v2.0: CloudWatch Logs metric filter on `[scheduler] Firing X` pattern + alarm if absent for 25hrs + SNS notification. v2.3/v2.4 trigger: combine with C-01 EventBridge migration for native AWS scheduler observability. |
| C-10 | Cost | 🟢 LOW | App Runner steady-state: ~$25-50/mo (0.25 vCPU + 0.5 GB always-on min). Fargate+ALB: ~$30-80/mo with NAT. EC2 docker-compose: ~$10/mo (t4g.small) but stateful + manual. | accepted | App Runner is the cost-minimum reasonable path for an internal tool |
| C-11 | Migration | 🟡 MEDIUM | Cutover from local Docker to hosted AWS involves: DNS change, env-var migration to Secrets Manager, MongoDB Atlas connection switch, team-comms about new URL. Each team-sync user installs PWA at new URL. | **resolved 2026-05-20** | Parallel-run window 1-2 days. Stand up AWS hosting alongside local Docker; smoke-test internally; team picks cutover date + migrates PWA installs. Local Docker retired but not removed (DR fallback). |
| C-12 | Future-state | 🟢 LOW | SELF-HOSTING-PLAN.md explicitly notes Electron as future upgrade path for non-technical users. AWS hosting is the OTHER end of the deployment spectrum (centralized vs local). Both should remain viable. | **resolved 2026-05-20 (auto-ratified)** | AWS hosting (PC-02) does NOT preclude future Electron — standalone Next.js output ships in either context. Electron stays available as post-v2 milestone trigger. |
| C-13 | Architecture | 🔴 HIGH | v1 storage model (MongoDB collections for projects/tags/threads/activity) becomes vestigial under PC-01. Either every v1 surface gets rewritten against git-backed storage, OR DB stays as cache/index, OR DB becomes per-user/per-session ephemera only. | **resolved 2026-05-20** | Cache/index hybrid. Git = canonical for project data; MongoDB = fast-lookup cache + search index for project data + CANONICAL for non-project v1 surfaces (image uploads, user profiles, session state). Cron mutations stay in DB cache (ephemeral, no git clutter per C-14). v1→v2 migration = coexistence; v1 project records stay in DB until each project migrates to a repo. |
| C-14 | Architecture | 🟡 MEDIUM | Existing cron jobs (`runMorningDigest`, `runResetToday`, `runAutoDetect`) currently mutate MongoDB. Under PC-01, do they commit to git? Bot-attributed commits at midnight/9am/11pm would clutter git history significantly. | **resolved 2026-05-20** | Split: digest output commits to `digests/` folder in git (artifact worth preserving for team audit trail; one bot-attributed commit per day). Reset-today + auto-detect stay in DB cache (ephemeral, no commit). Resolves OQ-01. |
| C-15 | Security | 🔴 HIGH | OAuth-per-user (read) + GitHub App (write) auth model (PC-01) needs CISO-agent review. Concern: broad push permissions = single-user-compromise blast radius. Mitigations: scoped install permissions, branch protection, required PR for sensitive paths, signed commits, audit log of all write operations. | **mitigated 2026-05-20** | Parallel-track spike approach. Build a basic auth model + 6-mitigation implementation to enable v2.0/v2.1 buildout testing. Formal CISO-agent review scheduled for v2.X "verification wave" (one of the routine bug-fix/changes waves expected during v2 lifecycle). Self-ratify design now; CISO confirms or requests changes later. Rework risk accepted. |
| C-16 | Dependency | 🟡 MEDIUM | PC-01 assumes every team-sync user has GitHub access to every repo backing a project they view. Doesn't degrade gracefully for users without GitHub access (e.g., contractors, executives). | **resolved 2026-05-20** | v2.0: hard requirement. All 23 Street employees already have GitHub accounts in org. v2.1 trigger: add read-cache fallback for non-GitHub users (DB-cached content view-only mode). |
| C-17 | Scope | 🟢 LOW | MS Suite binary file tracking (one of three preset profiles surfaced) explicitly DEFERRED for v2 first cut per user direction. Captured as OQ-05 for later milestone planning. | deferred | Triggered todo when binary-file workflow design begins |
| C-18 | UX | 🟡 MEDIUM | Git push conflicts (remote diverged) need a UX. Options: auto-rebase + retry, prompt user with conflict markers, queue retry, surface as error. Each has different complexity + user-mental-model implications. | **resolved 2026-05-20** | v2.0: auto-pull + retry with merge commit (lowest friction; minor history clutter accepted). v2.2+ trigger: in-app conflict resolution UI with diff + manual resolve (Option 3). Resolves OQ-04. |
| C-19 | Performance | 🟡 MEDIUM | On-page-view refresh model (no webhooks for v2 first cut) means every project page load triggers a git fetch. For 5+ users opening the same project simultaneously, this multiplies GitHub API calls + clone bandwidth. | **resolved 2026-05-20** | Cache git-fetch results ~5 min default (configurable per project); refresh button bypasses cache; use If-Modified-Since headers (304 doesn't count against rate limit). |
| C-20 | UX | 🟡 MEDIUM | Multi-repo-per-project + multi-project-per-repo support (PC-01) means "project sources" becomes a structured config concept. UI must let users add/remove sources, see which content comes from which repo, handle conflicting content across sources. | **resolved 2026-05-20** | v2.0: 1:1 only (one repo = one project). v2.1 trigger: add multi-repo-per-project + multi-project-per-repo patterns (full PC-01 vision). |
| C-21 | Dependency | 🟡 MEDIUM | PC-03 (inbox) hard-depends on GitHub Issues for task state + GitHub for @-mentions/notifications. Inherits PC-01's GitHub-access prerequisite (C-16) and CISO-gated auth (C-15). Without GitHub access, no inbox. | **resolved 2026-05-20** | Mitigated by sequencing. PC-03 plan-phase blocked on PC-01 auth (resolved via C-15 parallel-spike). Cross-references added to PC-03 detail. |
| C-22 | Scope | 🟡 MEDIUM | PC-03 includes inline markdown editing for context files (Option 3 chosen). team-sync becomes a markdown editor (in addition to git-client UI from PC-01). Editor surface includes: syntax highlighting, file naming, commit/push UX, conflict handling. | **resolved 2026-05-20** | v2.0: CodeMirror 6 (mature, lightweight, used by Obsidian). v2.1 trigger: swap to Monaco if CodeMirror found too simple, not intuitive enough, or poorly received. |
| C-23 | Performance | 🟡 MEDIUM | Polling GitHub's notifications API to mirror notifications in team-sync UI adds API calls (~30/hr per user). Combined with C-19 (per-page-view git fetches), aggregate GitHub API consumption grows linearly with user count. | **resolved 2026-05-20** | v2.0: poll `GET /notifications` ~5-10 min cache + If-Modified-Since (304 free). v2.1 webhook migration eliminates polling. Same pattern as C-19. |
| C-24 | Performance | 🟡 MEDIUM | Cross-project "My Inbox" view aggregates Issues across all repos the user has access to. Naive implementation = N×repo API calls per page load. | **resolved 2026-05-20** | Use GitHub Search API `GET /search/issues?q=is:open+is:issue+assignee:@me` — single call, cache ~5 min default. Separate rate limit (30/min). Re-evaluate at 50+ repos. |
| C-25 | Future-state | 🟢 LOW | AI-assisted context generation (Option 4, deferred) ties feature to ANTHROPIC_API_KEY + cost tracking + token usage. v2 first cut ships without this. | deferred | Triggered when users request "auto-primer-from-prompt" workflow; revisits AI-direct-API decision (was deferred under PC-03's AI-integration question) |
| C-26 | Spec | 🟡 MEDIUM | Module manifest format needs definition. Machine-readable file declaring: id, version, requested permission scopes, navbar entry metadata (label, icon, position), content source (repo URL for content-modules), entry point (build path or main.js for code-modules), update channel, signature (future). | **resolved 2026-05-20 (auto-ratified)** | Define at PC-04 plan-phase (v2.1.2). YAML format; consistent with PC-01 `.team-sync.yml` + PC-03 inbox-item frontmatter style. Proposed fields locked (see C-26 detail). |
| C-27 | Architecture | 🟡 MEDIUM | Web Worker sandbox tech is deferred (v2.x trigger) but the FRAMEWORK must be designed today to accommodate sandboxed loading later without re-architecture. Module API surface (postMessage protocol shape) must be sandbox-compatible from day 1. | **resolved 2026-05-20 (auto-ratified)** | Lock postMessage protocol pattern at PC-04 plan-phase (v2.1.2) even for first-cut content-only modules. Anti-pattern (direct runtime import) prohibited. Future Web Worker sandbox is then a transparent swap. |
| C-28 | Cross-PC dependency | 🟢 LOW | PC-04's user-contribution-to-admin-repo flow ("share publicly" button) ties into PC-03's notification system (admin receives task/notification to review submission). Cross-PC integration point. | **resolved 2026-05-20 (auto-ratified)** | Implement as PC-03 inbox item created via team-sync → admin gets standard inbox notification → admin runs accept/deny workflow → on accept, team-sync commits content to canonical repo. |
| C-29 | Operational | 🟡 MEDIUM | Default module content sourcing requires 23 Street to maintain canonical upstream repo(s). Content quality + update cadence + governance becomes 23 Street's ongoing responsibility. | **resolved 2026-05-20** | Single combined repo `example-org/teamsync-modules` with sub-folders (`guides/`, `resources/`, …). Architecture supports "upload a new subfolder = new default module" extensibility. Repo created at PC-04 plan-phase (v2.1.2). Governance specifics deferred to plan-phase. |
| C-30 | UX | 🟡 MEDIUM | Module permission-grant UX (OAuth-consent-screen pattern) is a new product surface. Module manifest declares scopes → enable button shows scope list → user grants all → module activates. Needs design (which scopes are "sensitive" and require explicit consent? Which can be auto-granted for first-party modules?). | **resolved 2026-05-20** | Pattern locked: OAuth-consent-screen style. Sensitive scopes (`write.*`, `ai.invoke`) require explicit click-through; read-only scopes auto-grant for first-party modules. Reference Google/GitHub/Slack patterns. Design specifics finalized at PC-04 plan-phase (v2.1.2). |
| C-31 | Operational | 🟡 MEDIUM | Module versioning + updates: when 23 Street pushes new Guides content (or a third-party module ships a new version), how does each team-sync install detect + apply the update? Refresh-model overlap with C-19 (page-view refresh) — same caching considerations apply. | **resolved 2026-05-20** | Mixed by module type. Content modules: lazy-fetch + ~5-10 min cache; auto-flow updates. Code modules (v2.X future): notification-based prompt + semver-aware (auto-allow patch, prompt minor/major). Resolves OQ-10. |
| C-32 | UX | 🟡 MEDIUM | Estimate input UX: two-field nested dropdown pattern. Left = number; right = time-unit (hours/days/weeks/months; minutes + years deferred per OQ-11). Range upgrade: clicking a second dropdown auto-fills value+1 in same unit (e.g., 4h → 5h). Realistic-range validation per unit (1-24h, 1-31d, 1-12mo). | **resolved 2026-05-20 (locked-via-scoping)** | UX design fully locked by user direction during PC-05 scoping. Implement as reusable component at PC-05 plan-phase (v2.1.4); reuse across PC-03 task creation. |
| C-33 | Schema | 🟡 MEDIUM | PC-03 inbox-item schema accommodates three-tier estimates from day 1 to avoid migration when AI auto-estimation lands (v2.x). v2.0 only populates `manual`; `claude_assistant` + `claude_centric` stay null until AI ships. | **resolved 2026-05-20 (locked-via-scoping)** | Schema design fully locked. Implement at PC-03 plan-phase (v2.1.1). AI-tier fields stay null; auto-populate in v2.2.1 AI auto-estimation feature. |
| C-34 | Logic | 🟢 LOW | Subtask estimate rollup: parent task's `estimated_time` defaults to sum of subtask estimates. User can manually pin parent (override sum). UI surfaces override state visibly so users know whether parent is auto-summed or manually set. | **resolved 2026-05-20 (auto-ratified)** | Auto-sum-with-override locked via PC-05 scoping. Range arithmetic: low-sum + high-sum. Implement at PC-05 plan-phase (v2.1.4). |
| C-35 | Scope | 🟡 MEDIUM | Multi-view rendering complexity (list / Gantt / calendar). Gantt + calendar are significantly more UI work than list. Discipline: v2.0 ships LIST only; Gantt + calendar are v2.x triggers. User picked "multiple views" as the target end-state. | **resolved 2026-05-20** | v2.1.4 ships list view only + view-toggle UI hooks. Gantt + calendar = v2.2.2 trigger. |
| C-36 | Future-state | 🟢 LOW — deferred | "Time Saved with Claude" derived metric depends on AI auto-estimation populating `claude_assistant` + `claude_centric` fields. Metric = `manual` - `actual_time` for tasks where Claude was used. Requires: (a) AI auto-estimation shipped, (b) actual-time tracking shipped (OQ-13), (c) Claude API integration shipped (PC-03 Option 2 deferred + PC-04 `ai.invoke` permission scope deferred). | deferred | v2.x trigger after AI auto-estimation ships |
| C-37 | UX | 🟢 LOW | Time-unit edge cases: should `minutes` be a valid unit (for <1h tasks)? Should `years` be valid (for very-long-range planning)? User flagged both as "maybe" — undecided. Affects validation rules + dropdown options. | **resolved 2026-05-20** | v2.0 excludes both `minutes` and `years`. v2.1 trigger: add minutes and/or years on demand. Resolves OQ-11. |
| C-38 | Architecture | 🟡 MEDIUM | Wikilink parser + backlink index — team-sync needs to parse `[[note-name]]` across all .md files in a project's repos, build a reverse-link index (which files link TO this file), and keep it fresh as content changes. Incremental update on git fetch; full rebuild on demand. | **resolved 2026-05-20** | Build at PC-06 plan-phase (v2.1.3); pair with Backlinks panel rendering in PC-03 task detail + file detail views. Incremental update on git fetch. |
| C-39 | Convention | 🟢 LOW | `.obsidian/` directory contains user-local Obsidian settings (themes, plugin configs, hotkeys). Per-user, not team-shared by default. team-sync should tolerate the directory's presence without rendering it as a "section" + decide on default gitignore behavior. | **resolved 2026-05-20** | team-sync project-init adds `.obsidian/` to `.gitignore` by default. Per-repo toggle in project settings can flip to team-shared (commit). Resolves OQ-14. |
| C-40 | Scope | 🟡 MEDIUM | Obsidian markdown extensions beyond wikilinks: block references `^block-id`, highlights `==text==`, embeds `![[file]]`, callouts `> [!note]`. Each is a parser + renderer addition. Full parity = nontrivial UI work. | **resolved 2026-05-20** | v2.1.3 ships wikilinks only. Full extension support (block refs, highlights, embeds, callouts) = v2.2.X trigger. |
| C-41 | Performance | 🟡 MEDIUM | Graph view rendering: D3-force-directed at N nodes degrades visibly around N=200-500 depending on edge density. Larger vaults need virtualization, clustering, or WebGL-backed rendering. Scope at PC-06 plan-phase. | **resolved 2026-05-20** | Graph view deferred to v2.2.X. Performance tech choice (D3 / sigma.js / cytoscape.js / WebGL) decided at that plan-phase based on benchmarks against actual vault sizes. |
| C-42 | Positioning | 🟢 LOW | "Standalone alternative" framing (user direction: "should be a stand-alone product/alternative rather than a plugin/layer for Obsidian") shifts team-sync's product narrative. Affects: marketing copy, onboarding docs, feature parity rigor, "switch from Obsidian" migration UX. | **resolved 2026-05-20 (auto-ratified)** | Captured in v2 thesis + PC-06 detail. Marketing/onboarding copy updates at v2.0 launch. Migration UX (import-from-vault flow) = post-v2 trigger. |
| C-43 | Schema interop | 🟢 LOW | PC-03's `context_files` field today is a path list (`task-a-primer.md, task-a-context.md`). With PC-06 wikilinks landing, this could become `[[task-a-primer]], [[task-a-context]]` for consistency with Obsidian. Affects schema diffability + AI ingest format. | **resolved 2026-05-20 (auto-ratified)** | PC-06 plan-phase: support BOTH syntaxes (path or wikilink), resolve at render time. Adds parser complexity; gains user flexibility. |

---

## C-01 — Cron concurrency (in-process node-cron, no guard)

**Severity:** 🔴 HIGH — load-bearing for hosting choice

**Evidence:** `code/src/jobs/scheduler.ts:18-46` registers three `cron.schedule(...)` calls (auto-detect 23:00, morning digest 09:00, midnight reset 00:00). Each handler runs in-process. There is no distributed lock, no idempotency token, no "is another instance handling this" check.

**Implication:** If the hosting service runs 2+ instances simultaneously, every cron tick fires on every instance. Effects:
- Morning digest emails sent N times to every user.
- Midnight reset DB-mutation runs N times — may corrupt state depending on idempotency of `runResetToday()` (not yet verified).
- Auto-detect runs N times — likely idempotent but wastes compute.

**Resolution paths (ranked by simplicity):**
1. **Pin hosting to min=max=1 instance.** Zero code change. Loses autoscale. Acceptable for low-traffic internal tool (single-digit concurrent users).
2. **Distributed MongoDB-backed lease lock.** Each cron handler attempts `findOneAndUpdate` on a `cron_leases` collection with TTL=run-duration. Only the holder runs. ~2-3 hrs refactor.
3. **Extract cron to EventBridge schedules → authenticated HTTP triggers.** Rip `startScheduler()` from `server.ts`; create 3 EventBridge rules each targeting a new `/api/internal/cron/{job}` route with HMAC auth. App can scale freely. ~3-4 hrs refactor + ops setup.

**Disposition (current):** Path 1 (pin to 1) for Phase 10 ship. Capture Path 3 as triggered-deferred todo for when concurrent users exceed what one instance handles.

**Resolution status:** open

---

## C-02 — App Runner egress IP + MongoDB Atlas allowlist

**Severity:** 🟡 MEDIUM

**Evidence:** App Runner instances do not have static egress IPs by default. Atlas IP allowlist (a free security feature) requires either static IPs or `0.0.0.0/0` (any-source).

**Resolution paths:**
1. **`0.0.0.0/0` + strong Atlas auth + TLS.** Connection-string auth becomes the only network gate. Acceptable if Atlas user has scoped DB permissions + strong password + TLS-only.
2. **App Runner VPC connector + NAT gateway.** Static egress IP via NAT EIP. Atlas allowlists the EIP. ~$32/mo NAT + ~$5/mo VPC connector overhead.
3. **MongoDB Atlas PrivateLink.** Atlas dedicated cluster (M10+, ~$60/mo floor) + AWS PrivateLink endpoint. Kills the M0/M2 free-tier story.

**Disposition (current):** Path 1 default. Re-evaluate if a security audit flags it.

**Resolution status:** open

---

## C-03 — AWS port-25 outbound block + SMTP path

**Severity:** 🟡 MEDIUM

**Evidence:** AWS blocks port 25 outbound on all new accounts by default to prevent spam abuse. nodemailer's default transport is SMTP on port 25/465/587. Email sending will silently fail or hang on port 25.

**Resolution paths:**
1. **Swap nodemailer transport to AWS SES SDK.** ~1 hr code change. Native AWS, ~$0.10/1000 emails, bounce/complaint metrics included.
2. **Request port 25 unblock from AWS Support.** 24-48 hr ticket. Same class as the CloudFront verification gate currently blocking Phase 1.5 Wave 2.
3. **Use external SMTP relay (SendGrid, Mailgun, Resend) on port 587.** Port 587 is not blocked by default. Adds a third-party vendor.

**Disposition (current):** Path 1 (SES). AWS-native + cheap + observable.

**Resolution status:** open

---

## C-04 — Phase 9 verification is dangling

**Severity:** 🟡 MEDIUM

**Evidence:** `.planning/todos/pending/2026-03-25-verify-phase-9-docker-self-hosting-and-pwa-end-to-end.md` has been open since 2026-03-25. STATE.md `stopped_at` says "09-05 Task 1 complete — awaiting human verify for Phase 9 Docker build, offline fallback, PWA install."

**Implication:** Local Docker is the documented DR fallback if AWS hosting hits issues. An unverified DR path = no DR path.

**Resolution paths:**
1. **Verify-close Phase 9 before Phase 10 begins.** ~1 hr — boot docker-compose, install PWA, exercise offline fallback. Move todo to completed/.
2. **Skip verification; accept AWS hosting supersedes Docker self-host.** Mark Phase 9 as deprecated-but-not-removed.

**Disposition (current):** Path 1. Cheap insurance.

**Resolution status:** open

---

## C-05 — Standard Card AWS Org SCP inheritance

**Severity:** 🟢 LOW — mitigated

**Evidence:** Standard Card AWS Organization root has 3 enforce-mode SCPs: `StandardDenyNonUsEast1`, `StandardDenyIamUserCreation`, `StandardDenyRootExceptBilling`. Any new member account inherits these.

**Resolution:** All 3 SCPs are net-positive for team-sync (us-east-1 is fine; team-sync should use SSO not IAM users; no root usage needed). No carve-outs.

**Resolution status:** mitigated — no action needed at Phase 10 time.

---

## C-06 — SOC 2 audit boundary

**Severity:** 🟢 LOW — needs auditor confirmation when SOC 2 work begins

**Evidence:** Standard Card is being positioned for SOC 2 Type 2 (fintech regulatory baseline). team-sync is an internal team-management tool, not in the customer-data path of Standard Card.

**Implication:** Mixing them in the same AWS Organization is fine IF the SOC 2 audit boundary scopes ONLY the workload OU + mgmt OU, NOT a new `Tools` OU. Auditor confirmation required.

**Resolution paths:**
1. **Tools OU outside SOC 2 scope.** team-sync lives there. SOC 2 boundary = Standard Card mgmt + workload OUs only.
2. **Separate AWS Organization for team-sync.** Hardest separation; loses every reuse benefit. Overkill.
3. **Include team-sync in SOC 2 scope.** Forces team-sync to meet fintech control baseline. Overkill for an internal tool.

**Disposition (current):** Path 1.

**Resolution status:** open — confirm with auditor at SOC 2 kickoff.

---

## C-07 — `<legacy-iam-user>` legacy default-profile hazard

**Severity:** 🟢 LOW — mitigated via discipline

**Evidence:** Standard Card memory "aws profile always explicit" + "aws profile names". Hit during 2026-05-19 destroy script when line-wrap broke `--profile` flag.

**Resolution:** Explicit `--profile` on every AWS CLI command during team-sync account bootstrap. Permanent fix tracked in Standard Card `.planning/todos/pending/2026-05-19-replace-<legacy-iam-user>-iam-user.md`.

**Resolution status:** mitigated.

---

## C-08 — Resource naming convention

**Severity:** 🟢 LOW

**Evidence:** Memory "aws resource naming" says Standard Card resources use `Standard*` prefix.

**Resolution paths:**
1. **`TeamSync-*`** — project-scoped, distinct from Standard Card resources. Easier to grep.
2. **`Standard-teamsync-*`** — umbrella-scoped under the "Standard" project name. Misrepresents team-sync as a Standard subsystem.
3. **`IntTool-teamsync-*`** — explicit "internal tool" prefix. More verbose; clearer intent.

**Disposition (current):** Path 1. Org-level name stays "Standard" (it's the AWS Org name itself).

**Resolution status:** open — finalize before first CDK stack lands.

---

## C-09 — Scheduler observability

**Severity:** 🟡 MEDIUM

**Evidence:** node-cron runs in-process. If the container crashes or the cron handler throws unhandled (which currently `.catch()` swallows to `console.error`), the next scheduled run silently doesn't happen until next 24-hour cycle.

**Resolution paths:**
1. **CloudWatch Logs metric filter on `[scheduler] Firing X`** + alarm if absent for >25 hrs. SNS notification.
2. **EventBridge scheduled lambda that hits a `/api/health/scheduler/last-run` endpoint** which returns the last-run timestamp per job. Alarm if stale.
3. **Migrate scheduler to EventBridge** (combines with C-01 Path 3). Native AWS schedule = native AWS observability.

**Disposition (current):** Path 1 for Phase 10 ship. Path 3 captured as combined refactor when concurrency triggers fire.

**Resolution status:** open

---

## C-10 — Run cost

**Severity:** 🟢 LOW — accepted

**Cost matrix:**
| Service | Min instance | Mo cost (approx) | Notes |
|---|---|---|---|
| App Runner (0.25 vCPU + 0.5 GB, min=max=1) | 1 | $25-30 | Includes auto-HTTPS + scale capacity |
| App Runner (0.5 vCPU + 1 GB, min=max=1) | 1 | $50-60 | If 0.25/0.5 is tight for Next.js standalone |
| Fargate (0.25 vCPU + 0.5 GB) + ALB + NAT | 1 | $50-80 | NAT $32 + ALB $16 + Fargate ~$10 |
| EC2 t4g.small + docker-compose | 1 | $10-15 | Manual updates; stateful |
| Amplify SSR | N/A (serverless) | $0-5 | **Does NOT support node-cron** — incompatible per C-01 |

**Disposition:** App Runner $25-50/mo accepted.

**Resolution status:** accepted

---

## C-11 — Cutover from local Docker to hosted AWS

**Severity:** 🟡 MEDIUM

**Evidence:** Existing team-sync users have docker-compose stacks on their machines + PWA installs pointing at `localhost:3000`. Hosted version has different URL (`team-sync.example.com` or similar) + different env-var management (Secrets Manager not `.env.local`).

**Cutover steps (to be expanded in Phase 10 plan):**
1. Stand up AWS hosting in parallel; smoke test internally.
2. Migrate MongoDB Atlas connection — same DB or new DB? (Same DB = instant cutover but tight coupling; new DB = cleaner separation but requires migration script.)
3. PWA cache invalidation — service worker keyed to localhost; switching URL means each user uninstalls + reinstalls PWA at new URL.
4. Comm window — announce date, give team 1 week notice.
5. Retire local docker-compose path (mark Phase 9 as deprecated, NOT removed).

**Disposition (current):** Document fully in Phase 10 plan; do not finalize until Phase 10 spec-phase runs.

**Resolution status:** open

---

## C-12 — Compatibility with future Electron path

**Severity:** 🟢 LOW

**Evidence:** `SELF-HOSTING-PLAN.md` decision-log row: "Electron noted as future upgrade — Non-technical users need a double-click experience; Docker is a barrier for them. Electron + Next.js standalone output is the correct future path."

**Implication:** AWS hosting (centralized) is the OPPOSITE direction from Electron (per-user installed). Both could coexist as different deployment targets for different user segments — but does the user want both, or is one superseding the other?

**Disposition (current):** Pending user confirmation. AWS hosting does NOT technically preclude Electron — the standalone Next.js output ships fine in either context.

**Resolution status:** open — needs user decision on whether Electron path stays alive or gets shelved.

---

## C-13 — v1 storage model becomes vestigial under PC-01

**Severity:** 🔴 HIGH

**Evidence:** team-sync v1 is built on 7 phases of MongoDB-collection-backed surfaces (projects, tags, threads, activity, notifications, auth, cron-jobs). PC-01 proposes git-backed storage as the new source of truth. Every v1 surface is potentially affected.

**Three migration paths:**
1. **Full rewrite.** Every v1 surface re-implemented against git-backed storage. MongoDB removed. Highest scope, cleanest architecture.
2. **Cache/index hybrid.** Git is source of truth; MongoDB stays as a fast-lookup cache + search index. Edits write to git; cache invalidates on push. Lower migration risk, retains DB query power.
3. **Per-user/per-session ephemera only.** MongoDB stores transient state (preferences, draft edits, session tokens). All persistent project data in git. Middle ground.

**Disposition (current):** Pending OQ-02 resolution.

**Resolution status:** open

---

## C-14 — Cron jobs interaction with git mutations

**Severity:** 🟡 MEDIUM

**Evidence:** `runMorningDigest`, `runResetToday`, `runAutoDetect` currently mutate MongoDB state (e.g., `runResetToday` zeroes "today status" fields). Under PC-01, if those state changes need to persist across sessions, they must commit to git — which clutters history with 3 daily auto-commits per project per day.

**Likely answer:** Keep cron mutations in DB cache only (ephemeral); only direct user actions commit to git. This means OQ-02 leans toward Path 2 (cache/index hybrid).

**Disposition:** Pending OQ-01 resolution.

**Resolution status:** open

---

## C-15 — GitHub auth model needs CISO review

**Severity:** 🔴 HIGH

**Evidence:** User direction 2026-05-19: "broad push permissions seems like a very easy path for code to be compromised if one user is compromised." Selected OAuth-per-user (read) + GitHub App (write) as the lean direction, but flagged for CISO-agent review before commit.

**Concerns to address in review:**
- Token scope minimization — write scope only when needed, never for read operations
- Per-user attribution + audit log of every write
- Branch protection on main: require team-sync writes to go to PR-targeted branches, not direct main pushes
- Required signed commits or DCO sign-off for traceability
- Token rotation policy + revocation UX
- Blast-radius limits: rate-limit writes per user per hour, alert on anomalies
- Repository access scoping: GitHub App installation restricted to specific repos, not org-wide

**Disposition:** Block PC-01 plan-phase until CISO review completes. CISO review can run in parallel with other v2 candidate scoping.

**Resolution status:** open — blocking for PC-01

---

## C-16 — GitHub access as user prerequisite

**Severity:** 🟡 MEDIUM

**Evidence:** PC-01 assumes every team-sync user has GitHub access to every repo backing a project they view. Doesn't degrade gracefully for users without GitHub (e.g., contractors, executives, business stakeholders, future trial users).

**Three resolution paths:**
1. **Hard requirement** — all team-sync users must have GitHub accounts + repo access. Simplifies architecture; narrows user base.
2. **Read-cache fallback** — team-sync caches read content in DB for non-GitHub users to view; writes still require GitHub. Two-tier user model.
3. **Per-project access control** — some projects expose to non-GitHub users (with read-only DB cache); others are GitHub-gated. Maximum flexibility, maximum config surface.

**Disposition:** Pending product decision. Depends on intended v2 user base.

**Resolution status:** open

---

## C-17 — MS Suite binary file tracking deferred

**Severity:** 🟢 LOW — explicitly deferred

**Evidence:** User direction 2026-05-19: "for now, assume basic md/code files are stored, so github will be the true source of truth." MS Suite was one of three preset profiles initially surfaced.

**Future-state options when triggered:**
- S3 storage + manual versioning (upload new version, retain prior versions, diff via metadata)
- OneDrive / SharePoint integration (Microsoft's native version control)
- Git LFS (Large File Storage) for binary files — works but loses semantic diff
- Office Online API integration (real-time co-editing + version history)
- Pandoc-style text extraction + version-control the extracted text (loses formatting fidelity)

**Disposition:** Captured as OQ-05 for later milestone planning. Not in v2 first cut scope.

**Resolution status:** deferred — triggered todo when binary-file workflow design begins

---

## C-18 — Git push conflict UX

**Severity:** 🟡 MEDIUM

**Evidence:** Read-write GitHub access (PC-01) means team-sync will encounter push rejections when remote has diverged. This is a UX surface, not just an error.

**Resolution paths:**
1. **Auto-rebase + retry** — silent fast-path; surfaces error only if rebase has conflicts. Risk: user doesn't realize their commit was rebased on top of incoming changes.
2. **Auto-pull + retry with merge commit** — preserves both histories; clutters git log with merge commits.
3. **Prompt user with conflict markers** — show diff, let user resolve in-app. Highest fidelity, highest UX complexity.
4. **Queue for retry** — store edit locally, attempt push on schedule; show "pending" badge. Decouples write attempt from save UX.
5. **Surface as error + manual recovery** — simplest; user sees "push rejected, pull and retry" and handles via git CLI. Punts the UX problem.

**Disposition:** Pending OQ-04. Likely needs design prototype before plan-phase.

**Resolution status:** open

---

## C-19 — On-page-view refresh API cost

**Severity:** 🟡 MEDIUM

**Evidence:** PC-01 refresh model is on-page-view + manual button (webhooks deferred to v2.1). Every project page load triggers a git fetch. For N users opening the same project simultaneously, that's N fetches against GitHub API.

**Math:** GitHub API rate limit for authenticated requests = 5,000/hour. If team-sync has 10 users, each opening 5 projects per session, that's 50 fetches/session. Within limits at internal-tool scale, but watch under any traffic growth.

**Resolution:**
- Cache git-fetch results for N minutes (configurable per project; default 5 min).
- Refresh button bypasses cache.
- Use GitHub conditional requests (ETag / If-Modified-Since) — these don't count against rate limit if returning 304.

**Disposition:** Easy to implement, low complexity. Land with PC-01 first cut.

**Resolution status:** open — addressed in PC-01 design

---

## C-20 — Multi-source project UX

**Severity:** 🟡 MEDIUM

**Evidence:** PC-01 supports all three repo mappings (1:1, multi-repo-per-project, multi-project-per-repo). "Project sources" becomes a structured config concept.

**UX surfaces affected:**
- Project settings page: list of sources with add/remove
- Per-section content attribution: when Activity Logs pulls from 2 repos, which repo did each entry come from?
- Conflict handling: if both repos have a file at same path, which wins?
- Sync indicators: which repos are currently up-to-date, which have pending changes
- Push targeting: when user adds a todo via UI, which repo gets the write?

**Disposition:** Consider deferring multi-repo / multi-project to v2.x sub-phase if it explodes first-cut scope. 1:1 should ship first; expand once that proves out.

**Resolution status:** open

---

## C-21 — PC-03 inherits PC-01's GitHub dependencies

**Severity:** 🟡 MEDIUM

**Evidence:** PC-03 (Inbox) uses GitHub Issues as the primary task-state store and GitHub-native @-mentions for assignment. This inherits every constraint PC-01 has on GitHub:
- C-15 (CISO-gated auth) — inbox can't ship until auth model is reviewed
- C-16 (GitHub access prerequisite) — users without GitHub can't see Issues, therefore can't see their inbox
- C-19 (per-page-view API cost) — inbox views compound the API call pattern

**Disposition:** Acknowledge as dependency chain. PC-03 plan-phase BLOCKED by PC-01 auth resolution (C-15). PC-03 ship order MUST follow PC-01.

**Resolution status:** open

---

## C-22 — Markdown editor surface in team-sync

**Severity:** 🟡 MEDIUM

**Evidence:** PC-03 includes inline markdown editing for context files (Option 3 chosen in authoring round). team-sync becomes a markdown editor (in addition to git-client UI from PC-01). Editor surface needs:
- Syntax highlighting
- File naming/path UX
- Commit/push UX (mirrors C-18 conflict-handling)
- Save state ("unsaved changes" indicator)
- Optional preview pane

**Resolution paths:**
1. **Embed mature editor library** — CodeMirror 6, Monaco (VS Code's editor), Lexical. Battle-tested. Lowest risk.
2. **Embed lightweight markdown editor** — react-md-editor, Toast UI Editor. Markdown-specific; smaller bundle.
3. **Build from scratch** — full control. Not justified for v2 first cut.

**Disposition:** Path 1 or 2; decide at plan-phase based on bundle size targets + extensibility needs. Aligns with PC-01's git-client framing — same editor can edit any repo file, not just inbox context files.

**Resolution status:** open

---

## C-23 — GitHub notifications API polling cost

**Severity:** 🟡 MEDIUM

**Evidence:** Notification routing (PC-03 Option 1) mirrors GitHub-side notifications into team-sync's in-app UI by polling GitHub's `GET /notifications` endpoint. Per-user polling at, say, 5-minute intervals = 12 calls/hour/user. Combined with C-19 (per-page-view git fetches) the aggregate GitHub API consumption grows linearly with user count.

**Math at 10 users:**
- Notification polling: ~120 calls/hour
- Page-view git fetches (estimated 5 page-loads/user/hour): ~50 calls/hour
- Issue rendering: variable
- Total: ~200-300/hour vs 5,000/hour limit → fine at 10 users, watch at 100+

**Resolution:**
- Cache GitHub notifications API responses (~5-10 min TTL)
- Use If-Modified-Since headers (304 doesn't count against rate limit)
- v2.1 webhook migration eliminates polling for this entirely

**Disposition:** Land with polling + caching in v2 first cut. Webhook migration in v2.1 (per PC-01 refresh-model decision).

**Resolution status:** open

---

## C-24 — Cross-project "My Inbox" performance

**Severity:** 🟡 MEDIUM

**Evidence:** Cross-project view (PC-03 Option 3: per-project primary + cross-project secondary) aggregates Issues assigned to current user across ALL team-sync-connected repos. Naive implementation: N×repo API calls per page load.

**Resolution:** Use GitHub's search API (`GET /search/issues?q=is:open+is:issue+assignee:@me`) — single call returns all assignee-matching Issues across user's accessible repos. Cache for N minutes (~5 min default).

**Note:** GitHub search API has separate rate limit (30/min authenticated) vs the main rate limit. Search caching is doubly important.

**Disposition:** Search-API + cache. Re-evaluate if user has access to 50+ repos (pagination concerns).

**Resolution status:** open

---

## C-25 — AI-assisted context generation deferred

**Severity:** 🟢 LOW — deferred

**Evidence:** PC-03 authoring Option 4 (AI-generated primer/context from task prompt) deferred at user direction. Ties feature to:
- ANTHROPIC_API_KEY availability
- API cost per-generation
- Token usage tracking + per-user limits
- Trust calibration (generated context may be wrong; users need to review)

**Disposition:** Triggered todo. When users request "auto-primer-from-prompt" workflow, this revisits the AI-direct-API decision (which was deferred in PC-03's AI-integration question).

**Resolution status:** deferred

---

## C-26 — Module manifest format

**Severity:** 🟡 MEDIUM

**Evidence:** PC-04 modules need a machine-readable declaration of: identity, requested permissions, navbar entry, content/code source. Without a manifest spec, no module can be installed.

**Minimum manifest fields (proposed; finalize at plan-phase):**
- `id` (unique slug, namespaced — e.g., `org.example.guides`)
- `version` (semver)
- `name` (display label)
- `description` (one-liner)
- `icon` (path/URL)
- `module_type` (`content` | `code`)
- `entry_point` (for code modules: bundle path; for content modules: repo URL + sub-path)
- `permissions` (array of scope strings — `read.projects`, etc.)
- `navbar` (position hint: `top` | `bottom`; group)
- `signature` (future: signed module verification)
- `update_channel` (`stable` | `beta` | `manual`)

**Disposition:** Define at PC-04 plan-phase. Match style of PC-01 `.team-sync.yml` + PC-03 inbox-item frontmatter (YAML, schema-validated).

**Resolution status:** open

---

## C-27 — Sandbox-compatible API design from day 1

**Severity:** 🟡 MEDIUM

**Evidence:** Web Worker sandbox tech is deferred to v2.x trigger (per user direction). But the framework must be designed today to accommodate sandboxed loading later without re-architecture. The team-sync↔module API shape determines whether a future sandbox is bolt-on or a rewrite.

**Implication:** Design the team-sync↔module API as a **postMessage protocol** from day 1, even for first-cut content-only modules. Module reads/writes go through a typed message protocol. When Web Worker sandbox lands later, the protocol is already what modules use.

**Anti-pattern to avoid:** Modules import team-sync runtime objects directly (e.g., `import { getProjects } from 'team-sync'`). This requires same-context execution and prevents future sandboxing.

**Disposition:** Document the postMessage protocol pattern in PC-04 plan-phase. Lint module manifests for compliance.

**Resolution status:** open

---

## C-28 — User-contribution-to-admin-repo cross-PC dependency

**Severity:** 🟢 LOW

**Evidence:** PC-04 "share publicly" flow (user uploads local Guides/Resources content + requests admin add it to canonical repos) ties into PC-03 notification system.

**Implementation pattern:**
1. User has local content in their Guides module (uploaded directly, not from upstream repo)
2. User clicks "Share publicly" button on a piece of content
3. team-sync creates a PC-03 inbox item assigned to admin role, body = "Review and add to teamsync-guides repo: <content>"
4. Admin reviews via standard PC-03 inbox flow
5. Admin accepts → team-sync commits the content to canonical repo (write.repos scope)
6. Admin denies → inbox item closed with reason; user notified

**Disposition:** Clean integration. Confirms PC-03 inbox is the right primitive for cross-team workflow requests (not just task assignment).

**Resolution status:** open — implemented as part of PC-04 plan-phase

---

## C-29 — 23 Street upstream content governance

**Severity:** 🟡 MEDIUM

**Evidence:** Hybrid content sourcing (PC-04) requires 23 Street to maintain canonical Guides + Resources repos. Content quality, update cadence, contribution governance become ongoing 23 Street responsibility.

**Decisions needed (PC-04 plan-phase):**
- Repo location: `example-org/teamsync-guides` + `example-org/teamsync-resources` (or single combined repo?)
- Who can commit directly vs. who must PR? (Probably PR-only, even for 23 Street internal devs)
- Content review SLA — how fast does a "share publicly" request get reviewed? (Recommend: 1 week target)
- Versioning — is content versioned (releases) or rolling-latest? Affects C-31 update cadence
- License — clarify content license (Creative Commons? MIT? Proprietary?) since it's shared to all installs

**Disposition:** Address at PC-04 plan-phase before v2.0 ship.

**Resolution status:** open

---

## C-30 — Permission-grant UX

**Severity:** 🟡 MEDIUM

**Evidence:** PC-04 tiered-permission model needs an OAuth-consent-screen-style UX:
- Module manifest declares scopes
- "Enable Module" button shows scope list
- User must grant all to activate
- User can revoke later (disables module)

**Design questions for plan-phase:**
- Which scopes are "sensitive" requiring explicit click-through? Probably: `write.*`, `ai.invoke`, `notifications.send`
- Which can be auto-granted for first-party modules? Probably: `read.*`, `settings.read`
- How are scope changes (module updates with new scopes) handled? Re-prompt user.
- Revocation UX — single button per module? Bulk "revoke all third-party"?

**Reference patterns:** Google OAuth consent screens, GitHub App installation flows, Slack app permission requests.

**Disposition:** Design pass at PC-04 plan-phase.

**Resolution status:** open

---

## C-32 — Estimate input UX (nested-dropdown pattern)

**Severity:** 🟡 MEDIUM

**Evidence:** PC-05 estimate-entry needs a fast, low-friction input pattern. User-directed UX (2026-05-20):

**Pattern:**
1. **Left field:** numeric input
2. **Right field:** time-unit dropdown (`hours` | `days` | `weeks` | `months`; `minutes`/`years` per OQ-11)
3. **Range upgrade:** clicking a third dropdown turns single-value into range. Auto-fills the second value as `first_value + 1` in same unit (4h → 5h).
4. **Validation:**
   - hours: 1-24
   - days: 1-31
   - weeks: 1-52
   - months: 1-12
   - (years bound TBD if included)
5. **Single-value display:** `4h` or `2d`
6. **Range display:** `4h..5h` or `2d..3d`

**Disposition:** Build as reusable component; consumed by PC-03 (task creation) + PC-05 (timeline edits).

**Resolution status:** open

---

## C-33 — Three-tier estimate schema (forward-compatible)

**Severity:** 🟡 MEDIUM

**Evidence:** v2.0 ships with manual estimates only. v2.x adds AI auto-estimation populating `claude_assistant` + `claude_centric` tiers. Schema accommodates all three from day 1 to avoid YAML migration when AI ships.

**Schema example (in PC-03 frontmatter):**
```yaml
estimated_time:
  manual: 4h..5h           # v2.0: user-entered (string format from C-32 component)
  claude_assistant: null   # v2.x: AI auto-populated
  claude_centric: null     # v2.x: AI auto-populated
actual_time: null          # v2.0+: optionally populated on close (OQ-13)
```

**Disposition:** Schema locked in PC-03 + PC-05 plan-phases. Document field semantics clearly so users (and AI) interpret consistently.

**Resolution status:** open

---

## C-34 — Subtask estimate rollup (auto-sum with override)

**Severity:** 🟢 LOW

**Evidence:** PC-03 supports sub-Issues (GitHub native) for hierarchical tasks. Estimate rollup needs explicit behavior.

**Logic:**
- Default: parent task's `estimated_time` auto-computes as sum of subtask `estimated_time` values
- Override: user manually sets parent estimate (UI surfaces "manually pinned" state visibly)
- Edit handling: if parent is pinned, subtask edits do NOT change parent. If parent is auto-sum, edits propagate.
- Range arithmetic: low-sum + high-sum (so range parents propagate correctly)

**Disposition:** Minor logic + UI state. Implement at PC-03 or PC-05 plan-phase (whichever ships first).

**Resolution status:** open

---

## C-35 — Multi-view timeline rendering (list / Gantt / calendar)

**Severity:** 🟡 MEDIUM

**Evidence:** User picked "multiple views" as the PC-05 target. Discipline lean: ship LIST in v2.0; Gantt + calendar are v2.x triggers (significantly more UI work + layout complexity).

**v2.0 default (list view):**
- Tasks sorted by due date
- Each row: task name, project, assigned-to, due date, estimate, progress bar
- Filterable by project/assignee/status
- Aggregations: total estimated time per project (the "scope at a glance" metric)

**v2.x Gantt view triggers:**
- Horizontal time axis (zoom: days/weeks/months)
- Bars positioned at start..due, sized by estimate
- Optional dependency arrows (if task-dependency tracking ships)
- Critical-path highlighting (stretch)

**v2.x Calendar view triggers:**
- Month/week grid
- Tasks render as events at due date
- Event-length reflects estimate

**Disposition:** PC-05 v2.0 = list only. Gantt + calendar deferred. View-toggle UI hooks added in v2.0 so future views drop in without rewriting.

**Resolution status:** open

---

## C-36 — "Time Saved with Claude" metric (deferred)

**Severity:** 🟢 LOW — deferred

**Evidence:** The "fun metric" from user direction. Requires multiple prerequisites:
1. AI auto-estimation populates `claude_assistant` + `claude_centric` per task
2. `actual_time` captured on close (OQ-13)
3. Claude API integration (PC-03 Option 2 deferred + PC-04 `ai.invoke` scope deferred)

**Possible metric formulations:**
- Per-task: `manual_estimate - actual_time` (when Claude used)
- Per-project: sum of per-task savings
- Per-user (across projects): cumulative savings
- Per-time-period: e.g., "Time Saved this month: 47 hours"
- Theoretical max: `manual_estimate - claude_centric_estimate`

**Disposition:** v2.x trigger after AI auto-estimation ships. Display surface TBD (dashboard widget? Project header? Standalone "stats" module per PC-04?).

**Resolution status:** deferred

---

## C-37 — Time-unit edge cases (minutes / years)

**Severity:** 🟢 LOW

**Evidence:** User flagged "maybe minutes?" + "maybe years?" — uncertain whether to include these units in the dropdown.

**Tradeoffs:**
- **`minutes`:** useful for fine-grained tasks (5-minute fixes, 30-minute reviews). Risk: encourages over-granular estimation.
- **`years`:** useful for long-horizon planning. Risk: rare in practice; clutters dropdown.

**Recommended for plan-phase decision:**
- v2.0 default: include `minutes` (lowest cost, real use cases) + exclude `years` (rare; user can express as months).
- Re-evaluate when first long-horizon use case surfaces.

**Disposition:** Captured as OQ-11.

**Resolution status:** open

---

## C-31 — Module versioning + update cadence

**Severity:** 🟡 MEDIUM

**Evidence:** Modules update over time. team-sync must handle: detecting available updates, notifying users, applying updates without breaking active sessions.

**Update model by module type:**
- **Default content modules (Guides, Resources from 23 Street upstream):** lazy-fetch on view + cache (~5-10 min TTL). New 23 Street commit visible within ~10 min. Overlaps with C-19 page-view refresh model.
- **User-installed code modules (future, v2.x):** explicit "Update available" notification in module UI. User reviews changelog + scope diff + confirms. Semver-aware (auto-allow patch, prompt minor/major).
- **First-party defaults:** ship with team-sync release. Update when team-sync updates.

**Disposition:** Tied to OQ-10. Default content cadence: easy (matches C-19). Code-module cadence: design at v2.x trigger.

**Resolution status:** open

---

## v2 Phase Candidate Detail

---

### PC-01 — GitHub-backed project storage + git-client UI

**Status:** scoping
**Scope size:** 🔴 LARGE
**Estimated effort:** TBD — depends on OQ-02 (full rewrite vs hybrid) — range 2-8 weeks
**Touches:** all v1 surfaces; possibly eliminates MongoDB; reshapes deployment story; new git-client UI primitives

#### Goal
Switch team-sync's project storage from MongoDB-as-source-of-truth to GitHub-repo-as-source-of-truth for .md and code files. Team-sync becomes a GUI git client + dashboard — UI buttons mirror git verbs (fetch / pull / push / branch / commit) as single-click operations. Repo folder structure (conventions + optional `.team-sync.yml` overrides) drives UI section rendering.

#### Locked decisions (2026-05-19)
1. **Source of truth:** GitHub (for .md + code). MS Suite binary files deferred — see C-17.
2. **Edit direction:** read-write. team-sync writes back to git on user actions.
3. **Refresh model:** on-page-view + manual button (v2 first cut). Webhooks deferred to v2.1.
4. **Repo mapping:** all three patterns supported initially (1:1 / multi-repo-per-project / multi-project-per-repo). Restrict later if one dominates — see C-20.
5. **Auth model:** OAuth-per-user (read) + GitHub App (write). CISO review required — see C-15.
6. **Structure declaration:** hybrid — conventions default, optional `.team-sync.yml` overrides.
7. **Profile presets:** Coding project, Outreach (CRM-style), MS Suite (deferred per #1).

#### Open questions (must resolve before plan-phase)
- OQ-01: cron mutations in git or DB cache?
- OQ-02: v1 → v2 storage migration path (full rewrite / hybrid / ephemeral DB only)?
- OQ-03: profile = scaffold OR render-config OR both?
- OQ-04: push-conflict UX (per C-18)?

#### Constraints touched
- C-01 (cron concurrency — interacts with C-14)
- C-13 (v1 storage vestige)
- C-14 (cron + git)
- C-15 (auth security — BLOCKING)
- C-16 (GitHub access as prerequisite)
- C-18 (push conflict UX)
- C-19 (API cost on page-view)
- C-20 (multi-source UX)

#### Risk
- 🔴 Largest v2 candidate by scope; could become its own milestone
- 🔴 CISO review (C-15) gates plan-phase
- 🟡 v1 surface compatibility — every existing feature must be re-validated under new storage
- 🟡 Multi-user write conflict surface is new vs v1 (DB handled it; git doesn't natively)

#### Successor work / forward triggers
- v2.1: GitHub webhooks for real-time refresh (deprecates C-19)
- v2.x: MS Suite binary tracking (resolves OQ-05, C-17)
- v2.x: Multi-repo / multi-project pattern review (resolves C-20)

---

### PC-02 — AWS hosting migration

**Status:** scoping
**Scope size:** 🟡 MEDIUM
**Estimated effort:** ~1.5-3 days engineering + ~$25-50/mo run cost
**Touches:** new AWS account in Standard Card org, App Runner CDK in team-sync repo, Standard Card mgmt-org additions (new Tools OU + IdC permission-set assignment)

#### Goal
Move team-sync from local docker-compose to AWS-hosted deployment. Eliminates "start Docker + open localhost" friction. Single URL the team accesses. Reuses Standard Card's AWS Organization (SCPs, IAM Identity Center, CloudTrail).

#### Locked decisions (2026-05-19)
1. **Hosting service:** App Runner (lowest complexity; container-friendly; auto-HTTPS).
2. **Org placement:** New AWS account in new `Tools` OU under Standard Card org root.
3. **Account compartmentalization:** Yes — new account isolates team-sync's blast radius from Standard Card workloads.
4. **MongoDB:** Stays on Atlas (external). Path 1 (0.0.0.0/0 + auth-only) for first cut — see C-02.
5. **Email:** Swap nodemailer → SES SDK — see C-03.
6. **Cron concurrency:** Pin App Runner to min=max=1 — see C-01.
7. **Resource naming:** `TeamSync-*` prefix — see C-08.

#### Open questions
- OQ-06: SOC 2 audit boundary (auditor confirmation at SOC 2 kickoff)

#### Constraints touched
- C-01 (cron concurrency — resolved by pin-to-1)
- C-02 (Atlas networking — accept path 1)
- C-03 (SMTP — swap to SES)
- C-04 (Phase 9 verification — close first)
- C-05 (SCP inheritance — mitigated)
- C-06 (SOC 2 boundary — OQ-06)
- C-07 (default-profile hazard — mitigated)
- C-08 (naming convention)
- C-09 (scheduler observability)
- C-10 (cost — accepted)
- C-11 (cutover from local Docker)
- C-12 (Electron future compatibility)

#### Risk
- 🟢 Lower scope than PC-01
- 🟡 Couples team-sync deployment to Standard Card org-mgmt code (cross-repo coordination on account-ID handoff)
- 🟢 No blocking dependencies

#### Relationship to PC-01
- If PC-01 ships first: PC-02 deploys the new git-backed storage architecture. MongoDB Atlas may not be needed if PC-01 goes pure-git (changes C-02 to N/A).
- If PC-02 ships first: deployment surface is established; PC-01 then re-architects what runs on that surface.
- If parallel: risk of conflicting decisions (e.g., PC-01 eliminates MongoDB; PC-02 spec'd MongoDB-Atlas-compatibility).

---

### PC-03 — Per-project structured Inbox (AI-ingestible tasks)

**Status:** scoping
**Scope size:** 🟡 MEDIUM (depends on PC-01 foundation being in place)
**Estimated effort:** TBD — likely 1-2 weeks once PC-01 GitHub auth is in place
**Touches:** new inbox UI; GitHub Issues integration (API + webhooks-deferred); markdown editor surface (C-22); cross-project aggregation; v1 Phase 5 parallel coexistence

#### Goal
A per-project Inbox surface where each item is structured for AI-assisted workflows — drop an inbox item into Claude (or any AI) and the full context is pre-loaded. Architecturally: GitHub Issues store the **mutable runtime state** (assignment, threading, due date, @-mentions, comments, status); git-tracked `.md` files store the **durable context payload** (primers, context docs). team-sync renders both layers as a unified inbox-item view.

#### Locked decisions (2026-05-19/20)
1. **Storage architecture:** Hybrid — GitHub Issues for task state + `.md` files in repo for context.
2. **v1 Phase 5 relationship:** Parallel coexistence. Phase 5 notifications stay for all non-GitHub events (digests, replies, ephemeral pings). PC-03 inbox is net-new for actionable structured tasks.
3. **AI integration:** Options 1 (export bundle for copy/paste) + 3 (export folder for Claude Code/CLI). Option 2 (direct API invocation) deferred to v2.x. Option 4 (AI-generated context) deferred — see C-25.
4. **Canonical schema:** YAML frontmatter + markdown body (matches existing GSD/team-sync planning-doc patterns). Option 4 (hybrid with JSON-LD) deferred.
5. **Status lifecycle:** Native GitHub states (open/closed) for v2 first cut. Richer state model (labels or Projects v2 custom fields) deferred to v2.x trigger if users need nuance.
6. **Authoring:** Both — team-sync UI is primary (inline, easy) + GitHub direct supported. team-sync UI calls GitHub API to create/edit Issues with structured body template.
7. **Cross-project view:** Both — "My Inbox" top-level aggregates Issues across all accessible repos; clicking into a project drills down to that project's inbox only.
8. **Sub-tasks:** Both — GitHub native sub-Issues (Option 2, full hierarchy: assignable/dueable) + markdown task-list checkboxes in body (Option 3, lightweight checklists). Users pick based on whether sub-work needs independent assignment.
9. **Edit-from-team-sync:** YES. All inbox edits go through team-sync UI calling GitHub API. Users are NOT required to switch to GitHub web for any operation.
10. **Context file authoring:** Option 3 — file picker for existing `.md` files + inline editor (C-22) to create new context files in one creation flow. Option 4 (AI-assisted generation) deferred.
11. **Notification routing:** GitHub handles all GitHub-related events (Issue assignment, @-mention, comments) via GitHub's native notification system (email + GitHub mobile push). team-sync's in-app UI mirrors via polling (v2 first cut) / webhooks (v2.1). team-sync notifications continue to handle non-GitHub events (replies in TS thread system, digests, ephemeral pings) — extending v1 Phase 5 functionality.

#### Inbox item schema (canonical)

```yaml
---
# Identification
issue_number: 42  # GitHub Issue number (assigned on creation)
issue_url: https://github.com/owner/repo/issues/42

# Assignment
assigned_by: davidf
assigned_to: employee1
@-mentions: [employee2]  # additional CCs

# Lifecycle
status: open  # native: open | closed (PC-03 v2 first cut)
priority: high  # high | medium | low (optional)
created_at: 2026-05-20T14:00:00-04:00
due_date: 2026-05-21T16:00:00-04:00  # optional
completed_at: null  # populated on close

# Routing
location: "Project XYZ"  # auto-derived from repo/project mapping
labels: [backend, urgent]

# Hierarchy
parent_issue: null  # null = top-level; otherwise sub-Issue parent number
sub_issues: [43, 44]  # child Issue numbers (if any)
related: [40, 41]  # cross-references to other Issues

# Context payload
context_files:
  - path: context/task-a-primer.md
  - path: context/task-a-context.md
work_path: path/to/projectXYZ/  # where the work happens

# AI export hints
ai_export_modes: [copy_paste, claude_code_folder]  # which export modes are enabled
success_criteria: |
  Task A is complete when:
  - X is true
  - Y is verified
estimated_effort: 4h  # optional
---

# Body markdown

@Employee1, please work on Task A. See context files for primer + background.

## Checklist (lightweight sub-work; markdown task list)
- [ ] Step 1
- [ ] Step 2
- [x] Step 3 (done)
```

#### Open questions (must resolve before plan-phase)
- OQ-07: permission model (anyone-with-repo-access vs role-based)

#### Constraints touched
- C-15 (auth — BLOCKING via C-21)
- C-16 (GitHub access prereq — applies to inbox visibility)
- C-19 (API rate-limit cost — compounds via C-23)
- C-21 (PC-01 dependency chain — BLOCKING)
- C-22 (markdown editor surface)
- C-23 (notifications polling cost)
- C-24 (cross-project search performance)
- C-25 (AI-generated context — deferred)

#### Risk
- 🔴 BLOCKED on PC-01 (auth model + git architecture must land first)
- 🟡 Markdown editor (C-22) is a meaningful new UI surface; pick library carefully
- 🟡 GitHub API rate limits become a real concern if user count grows past ~50

#### Relationship to PC-01 + PC-02
- **PC-01:** PC-03 hard-depends on PC-01 — uses GitHub auth, git-tracked context files, and the git-client UI primitives PC-01 establishes.
- **PC-02:** PC-03 is deployment-agnostic. Can run on AWS App Runner or local Docker. Doesn't gate PC-02.
- **v1 Phase 5:** Coexists — Phase 5 stays operational for non-GitHub notifications. PC-03 adds GitHub-mirrored notifications via the same in-app surface.

#### Successor work / forward triggers
- v2.x: Richer status states (labels or Projects v2) if open/closed proves too coarse
- v2.x: Direct Claude API invocation from inbox (Option 2 deferred)
- v2.x: AI-generated context primer (Option 4 deferred — C-25)
- v2.x: AI auto-estimation of `claude_assistant` + `claude_centric` tiers (enables PC-05's "Time Saved with Claude" metric — C-36)
- v2.1: Webhook-driven inbox state updates (replaces polling — resolves C-23)

#### Update 2026-05-20 — schema extension for time estimates (feature idea #4)
PC-03's inbox-item schema gains the `estimated_time` + `actual_time` fields per C-33:
```yaml
estimated_time:
  manual: 4h..5h           # v2.0: user-entered via C-32 nested-dropdown UX
  claude_assistant: null   # v2.x: AI auto-populated (deferred)
  claude_centric: null     # v2.x: AI auto-populated (deferred)
actual_time: null          # v2.0+: optionally populated on close (OQ-13)
```
Estimates roll up across subtask hierarchy (parent = sum of children; user can pin parent — see C-34). PC-05 consumes these fields for timeline + scope-at-a-glance rendering.

---

### PC-04 — Plugin/module framework + default modules

**Status:** scoping
**Scope size:** 🟡 MEDIUM (framework + 2 default modules in v2 first cut; runtime marketplace + code-modules in v2.x)
**Estimated effort:** TBD — framework + Guides + Resources content modules likely 1-2 weeks; runtime marketplace + Web Worker sandbox 2-3 weeks (v2.x trigger)
**Touches:** new left navbar; module manifest spec; permission-grant UX; admin-controlled default content repos (`example-org/teamsync-guides` + `teamsync-resources`); community contribution pipeline (cross-PC integration with PC-03 inbox)

#### Goal
Extend team-sync UI with a left navbar that hosts pluggable modules/tabs. Core surfaces (project list, task tracker, library) stay anchored; extra modules personalize each install. v2 first cut ships the framework + 2 default modules (Guides, Resources) as content-modules. Marketplace + code-modules (custom user-built) deferred to v2.x.

#### Locked decisions (2026-05-20)
1. **Architecture:** Hybrid — defaults baked-in for v2 first cut; runtime marketplace v2.x. Popular custom modules can graduate to defaults (governance pattern).
2. **Module API:** Tiered permissions (OAuth-consent-screen pattern). User grants ALL declared scopes via single-click enable flow.
3. **Visibility:** Per-team-and-per-user two-tier. Admin gates availability (security/policy); each user pins to their navbar.
4. **Content vs code:** Framework supports BOTH. v2 first cut ships content-modules only. Code-modules are v2.x trigger.
5. **Default module content sourcing:** Hybrid — upstream `example-org/teamsync-guides` + `example-org/teamsync-resources` repos as canonical baseline. Each install can extend with local content. "Share publicly" button creates a PC-03 inbox item for admin review → admin commits accepted content to canonical repos. Community-contribution pipeline.
6. **Code-module sandbox (deferred):** Web Worker (Option 1) is long-term direction. Picked-but-not-built until v2.x trigger. Framework API design must be sandbox-compatible from day 1 (postMessage protocol — see C-27).
7. **Permission scopes v2.0:** Read-only — `read.projects`, `read.tasks`, `read.repos`, `settings.read`.
8. **Permission scopes v2.x (future upgrades, planned soon after v2.0 ship):** `ai.invoke`, `write.tasks`, `write.repos`, `notifications.send`.

#### Module categories
- **Default modules (v2 first cut, build-time):**
  - **Guides** — installation, setup, usage guides for Claude Skills + other tools (content from `example-org/teamsync-guides`)
  - **Resources** — master `.claude` folder + memory folder + CLAUDE.md downloads (content from `example-org/teamsync-resources`)
- **Community-contributable defaults (v2.x):** custom user modules that gain traction → admin promotes to default set
- **Custom user modules (v2.x):** code-modules built by team-sync users; sandboxed (Web Worker); distributed via marketplace
- **Hypothetical future modules surfaced as examples:** Claude token tracker, data parser/visualizer, project stats, AI summarizer, calendar/time tracking

#### Open questions
- OQ-08: Module manifest schema specification (plan-phase)
- OQ-09: Module discovery UX (v2.x marketplace)
- OQ-10: Module update cadence

#### Constraints touched
- C-26 (manifest format)
- C-27 (sandbox-compatible API design — applies even pre-sandbox)
- C-28 (cross-PC integration with PC-03 inbox for share-publicly flow)
- C-29 (23 Street upstream content governance)
- C-30 (permission-grant UX)
- C-31 (module versioning + updates)

#### Risk
- 🟡 Framework over-engineering — designing for v2.x code-modules in v2.0 framework could bloat scope. Discipline: ship content-modules + permission model only; defer code-module loading machinery
- 🟡 Content governance — 23 Street commits to maintaining canonical upstream repos (Guides + Resources content review + curation)
- 🟢 No security blocker for v2.0 (read-only scopes only; no external code execution)

#### Relationship to PC-01 + PC-02 + PC-03
- **PC-01:** Content modules ARE PC-01-style content (git-backed) + a custom renderer. PC-04 reuses PC-01's git fetching + caching + rendering primitives. Tight integration.
- **PC-02:** Deployment-agnostic.
- **PC-03:** "Share publicly" flow uses PC-03 inbox as the admin-review workflow primitive (cross-PC integration point — C-28).

#### Successor work / forward triggers
- v2.x: Runtime marketplace + module discovery UI (resolves OQ-09)
- v2.x: Code-module sandbox implementation (Web Worker, resolves C-27 deferred portion)
- v2.x: Additional permission scopes (`ai.invoke`, `write.*`, `notifications.send`)
- v2.x+: Module signing/verification (manifest `signature` field)
- v3?: Hosted marketplace (centralized vetting, akin to VS Code marketplace)

---

### PC-05 — Timeline + project-scope visualization

**Status:** scoping
**Scope size:** 🟡 MEDIUM (list view v2.0; Gantt + calendar v2.x; AI auto-estimation v2.x trigger)
**Estimated effort:** TBD — list-view PC-05 v2.0 ~1 week post-PC-03; Gantt + calendar each ~1-2 weeks v2.x
**Touches:** new timeline UI (list / Gantt / calendar); estimate input UX component (nested dropdowns — C-32); subtask rollup logic (C-34); project-scope-at-a-glance aggregations; "Time Saved with Claude" derived metric (v2.x AI-dependent — C-36)

#### Goal
Derive a visual timeline + project-scope metric from PC-03's structured task data + estimate fields. At-a-glance answers: "How long will this project take?" "Which tasks are slipping?" "What's on my plate this week?" Long-term: surface "Time Saved with Claude" as a fun metric showing AI-assistance value.

#### Locked decisions (2026-05-20)
1. **Estimate format:** Single value with optional range upgrade. Two-field nested dropdown UX (number + time-unit). Range = click to upgrade single → range; auto-fills second value as `first + 1` in same unit. Validation per unit (1-24h, 1-31d, 1-12mo). See C-32.
2. **Schema:** Three-tier estimates from day 1 (`manual` + `claude_assistant` + `claude_centric`). v2.0 only populates `manual`; AI tiers null until v2.x AI ships. See C-33.
3. **Subtask rollup:** Auto-sum with override. Parent estimate defaults to sum of subtasks; user can pin manually. UI surfaces override state visibly. See C-34.
4. **Timeline views:** Multiple views (list / Gantt / calendar) is the END-STATE target. v2.0 ships LIST only; Gantt + calendar are v2.x triggers. View-toggle UI hooks added in v2.0 so future views drop in cleanly. See C-35.
5. **AI auto-estimation:** v2.x trigger after PC-03 + PC-05 ship. "Time Saved with Claude" metric blocked on AI auto-estimation + actual-time tracking. See C-36.

#### Project-scope-at-a-glance metric
List view aggregates total estimated time per project as a header field:
- "Standard Card: ~3 months (47 tasks, 12 in progress)"
- "team-sync v2: ~6 weeks (28 tasks, 4 in progress)"

Aggregation handles range estimates by surfacing both bounds:
- "team-sync v2: 4-7 weeks (28 tasks)"

#### Open questions
- OQ-11: time-unit granularity (include minutes? years?)
- OQ-12: timeline-view default for v2.0 (probably list)
- OQ-13: actual-time tracking on close (calibration data)

#### Constraints touched
- C-32 (estimate input UX)
- C-33 (three-tier schema)
- C-34 (subtask rollup)
- C-35 (multi-view rendering — Gantt + calendar deferred)
- C-36 ("Time Saved with Claude" deferred)
- C-37 (time-unit edge cases)

#### Risk
- 🟢 List view v2.0 is straightforward UI on top of PC-03 data
- 🟡 Multi-view ambition (Gantt + calendar) creates UI-complexity hazard if pulled in too early; v2.0 must discipline to list-only
- 🟢 AI auto-estimation deferred — no v2.0 dependency on AI API

#### Relationship to PC-01 + PC-02 + PC-03 + PC-04
- **PC-01:** No direct integration.
- **PC-02:** Deployment-agnostic.
- **PC-03:** Hard dependency. PC-05 consumes PC-03 estimate fields. PC-05 plan-phase BLOCKED on PC-03 ship (need real data shape to render against).
- **PC-04:** PC-05's timeline + "Time Saved" metric could be rendered as a module (built-in by default) — fits PC-04's framework. Decide at PC-05 plan-phase whether timeline is built-in core feature or built-in default module.

#### Successor work / forward triggers
- v2.x: Gantt view (resolves C-35 partially)
- v2.x: Calendar view (resolves C-35 partially)
- v2.x: AI auto-estimation of `claude_assistant` + `claude_centric` (resolves C-36 prerequisite; ties to PC-03 Option 2 deferred + PC-04 `ai.invoke` scope deferred)
- v2.x: Actual-time tracking on task close (resolves OQ-13; enables real "Time Saved" math)
- v2.x: "Time Saved with Claude" metric surface (C-36)
- v3?: Task dependencies + critical-path analysis (unlocks Gantt's full value)

---

### PC-06 — Obsidian-interop + feature parity

**Status:** scoping
**Scope size:** 🟡 MEDIUM (wikilinks + backlinks panel v2.0; graph view + full Obsidian-markdown extensions v2.x)
**Estimated effort:** v2.0 wikilinks+backlinks ~3-5 days; v2.x graph view ~1-2 weeks; v2.x markdown extensions ~1 week
**Touches:** markdown rendering across all PC-01 surfaces; backlinks index (build + maintenance); graph-view UI primitive (new); `.obsidian/` directory tolerance; PC-03 `context_files` syntax extension

#### Goal
team-sync interoperates seamlessly with Obsidian (users can edit team-sync repos as Obsidian vaults locally) AND functions as a **standalone alternative** — by end of v2, no Obsidian-exclusive feature is required to get full value from team-sync. New users who don't use Obsidian should still get the full vault-like experience inside team-sync.

#### Locked decisions (2026-05-20)
1. **Strategy:** Interoperate via shared git substrate (free interop today via `obsidian-git` plugin) + clone the most-valuable Obsidian features natively in team-sync. By end of v2, no features are Obsidian-exclusive.
2. **Positioning:** team-sync is a standalone product/alternative, NOT a plugin/layer for Obsidian. Marketing, onboarding, feature parity all reflect this.
3. **Wikilinks v2.0:** Ship `[[wikilink]]` rendering + Backlinks panel. ~3-5 days work. Big-bang interop win.
4. **Markdown extensions v2.x:** Full Obsidian-markdown extension support (block refs `^id`, highlights `==text==`, embeds `![[file]]`, callouts `> [!note]`) deferred to v2.x sub-phase.
5. **Mobile + offline:** Deferred entirely to post-v2 (separate milestone). v2 stays web/PWA. Mobile + offline are part of the "graduate from internal tool to official product" milestone.
6. **AWS hosting (PC-02) is the v2 fix** for v1's localhost friction; mobile/offline are separate.

#### Features for parity (by phase)

**v2.0 (PC-06 first cut):**
- `[[wikilink]]` parser + renderer (clickable internal links)
- Backlinks panel in task/file detail views
- `.obsidian/` directory tolerance (no rendering as a section; default gitignore — see OQ-14)
- Link-graph index (built/maintained as files change)

**v2.x (PC-06 continuation):**
- Graph view UI (D3-force-directed; lazy-load past N nodes — C-41)
- Block references `^block-id` + render
- Highlights `==text==`
- Embeds `![[file]]` (embed file content inline)
- Callouts `> [!note] / > [!warning]` etc.
- Templates (via PC-04 module)
- Daily notes (via PC-04 module)
- Canvas / whiteboarding (via PC-04 module)
- Dataview-style queries (via PC-04 module — defer if scope explodes)

**Post-v2 (mobile/offline milestone):**
- Mobile native apps (or hardened PWA)
- Local-first / offline editing (ties to C-12 Electron future trigger)

#### Open questions
- OQ-14: `.obsidian/` gitignore-by-default vs commit
- OQ-15: wikilink resolution semantics (filename-match like Obsidian, or stricter)
- OQ-16: graph view performance ceiling

#### Constraints touched
- C-38 (wikilink parser + backlinks index)
- C-39 (`.obsidian/` directory tolerance)
- C-40 (full Obsidian markdown extensions — v2.x)
- C-41 (graph view performance — v2.x)
- C-42 (positioning shift — standalone alternative)
- C-43 (PC-03 `context_files` syntax interop with wikilinks)

#### Risk
- 🟢 v2.0 wikilinks + backlinks is small, well-understood work
- 🟡 v2.x graph view is the biggest unknown (performance ceiling)
- 🟡 "Standalone alternative" framing creates feature-parity pressure — users may continually request "what about [obscure Obsidian feature X]?" Need to scope hard.
- 🟢 No security/legal risk — interop layer (markdown rendering), not Obsidian code embedding

#### Relationship to PC-01 + PC-02 + PC-03 + PC-04 + PC-05
- **PC-01:** PC-06 extends PC-01's markdown rendering. Wikilink parsing slots into the same content pipeline.
- **PC-02:** Deployment-agnostic.
- **PC-03:** `context_files` field syntax can extend to support wikilinks (C-43). Backlinks panel renders in PC-03 task detail views.
- **PC-04:** Several PC-06 features ship as PC-04 modules (Templates, Daily Notes, Canvas, Dataview). Confirms PC-04 framework's value.
- **PC-05:** No direct overlap.

#### Successor work / forward triggers
- v2.x: Full Obsidian markdown extensions (C-40)
- v2.x: Graph view (C-41)
- v2.x: Templates/Daily Notes/Canvas/Dataview as PC-04 modules
- Post-v2: Mobile native + offline (ties to C-12 Electron future)
- Post-v2: Migration UX — "Import from Obsidian vault" flow for users switching to team-sync

---

## Open Question Detail

---

### OQ-01 — Cron jobs in git or DB?

**Touches:** PC-01, C-14

**Question:** Under PC-01, the three cron jobs (`runMorningDigest`, `runResetToday`, `runAutoDetect`) currently mutate MongoDB. Do they:
- (a) Commit to git? Pros: persistent; everyone sees same state. Cons: 3 daily bot-commits per project clutters history.
- (b) Stay in DB cache only? Pros: no history clutter. Cons: state lost on cache wipe.
- (c) Split — some commit (digests = artifacts worth keeping), some stay ephemeral (auto-detect = ephemeral state)?

**Current lean:** (c) — digest output commits to a `digests/` folder as artifacts; reset-today + auto-detect stay in DB cache.

**Status:** open

---

### OQ-02 — v1 storage migration path

**Touches:** PC-01, C-13

**Question:** How do existing v1 MongoDB-stored projects move to PC-01?

**Options:**
1. **Full migration script** — write all v1 projects out to git repos (one repo per project), retire DB.
2. **Coexistence period** — v1 projects stay in DB; new projects use git. Eventually deprecate v1 storage.
3. **One-way export only** — v1 projects exportable to git folders for archival; users re-create in v2 fresh.

**Current lean:** (2) coexistence during v2.0; deprecate v1 path in v2.1 or later.

**Status:** open

---

### OQ-03 — Profile semantics

**Touches:** PC-01

**Question:** When user picks "Coding project" profile, does the profile:
- (a) Scaffold folders + starter files in the GitHub repo (mutates GitHub on profile select)
- (b) Configure how team-sync RENDERS the existing repo (no GitHub mutation)
- (c) Both — provide scaffold templates AND render-config

**Current lean:** (c) — profile = template + render-config. Scaffold is opt-in for empty repos; render-config applies regardless.

**Status:** open

---

### OQ-04 — Push conflict UX

**Touches:** PC-01, C-18

**Question:** What happens when team-sync attempts to push and remote has diverged?

See C-18 for 5 options. Needs design prototype.

**Status:** open — design pass required

---

### OQ-05 — MS Suite binary tracking roadmap placement

**Touches:** PC-01, C-17

**Question:** When does MS Suite binary file tracking get scoped?

**Options:**
- (a) v2.x sub-phase after v2.0 PC-01 ships
- (b) v3 milestone — separate from v2
- (c) Stays deferred indefinitely until concrete user demand

**Current lean:** (a) — v2.x sub-phase. MS Suite was an early-surfaced profile idea; momentum suggests it'll come back as a real need.

**Status:** deferred

---

### OQ-06 — SOC 2 audit boundary for team-sync

**Touches:** PC-02, C-06

**Question:** Does the Standard Card SOC 2 Type 2 audit scope include the team-sync AWS account?

**Resolution path:** Confirm with auditor at SOC 2 kickoff. Default lean: team-sync `Tools` OU is OUTSIDE audit scope.

**Status:** open

---

### OQ-07 — Inbox permission model

**Touches:** PC-03

**Question:** Who can create inbox items, assign them, and to whom?

**Options:**
1. **GitHub default** — anyone with repo write access can create Issues + assign anyone with repo access. team-sync adds no additional layer. Simplest; relies entirely on GitHub permissions.
2. **Project-lead-only creation** — team-sync layer restricts task creation to designated project leads (role configured in team-sync). Assignees can update status, comment. Restrictive but predictable.
3. **Role-based (RBAC)** — team-sync has roles (admin / lead / contributor / viewer). Each role has defined creation/assignment/editing permissions. Most flexible, most setup.
4. **Hybrid** — default to GitHub permissions (Option 1); allow per-project override to Option 2 or 3 if a project needs stricter controls.

**Current lean:** TBD — likely (1) or (4) for v2 first cut.

**Status:** open

---

### OQ-08 — Module manifest schema

**Touches:** PC-04, C-26

**Question:** Exact YAML/JSON schema for module manifests. Field names, validation rules, required vs optional.

**Disposition:** Defer to PC-04 plan-phase. C-26 lists proposed fields.

**Status:** open

---

### OQ-09 — Module discovery UX (marketplace v2.x)

**Touches:** PC-04

**Question:** When v2.x runtime marketplace ships, how do users discover modules to install?

**Options:**
- (a) GitHub search via team-sync UI (search github.com for `topic:team-sync-module`)
- (b) Hosted marketplace UI (23 Street-curated index of approved modules)
- (c) Module URL paste (user pastes GitHub repo URL; team-sync fetches manifest)
- (d) All three

**Disposition:** Defer to v2.x marketplace plan-phase. Likely (d) — paste URL works day-1; search + curated marketplace follow.

**Status:** open

---

### OQ-10 — Module update cadence

**Touches:** PC-04, C-31

**Question:** How does each team-sync install detect and apply module updates?

**Options:**
- (a) Auto-update — patches/minor versions auto-applied; major requires confirmation
- (b) Notification-based — "Update available" prompt; user clicks to apply
- (c) Manual-only — user explicitly checks for updates
- (d) Mixed by module type — default content modules auto-update via lazy-fetch; code modules require user confirmation

**Current lean:** (d). Default content modules: lazy-fetch on view (~5-10 min cache TTL). Code modules: notification-based with semver-aware auto-allow for patches.

**Status:** open

---

### OQ-11 — Time-unit granularity

**Touches:** PC-03, PC-05, C-37

**Question:** Does the time-unit dropdown include `minutes` and/or `years`?

**Options:**
- (a) `minutes` + `hours` + `days` + `weeks` + `months` (no years)
- (b) `hours` + `days` + `weeks` + `months` (no minutes, no years — most common middle)
- (c) Include all five units (`minutes` through `years`)
- (d) Defer — start with (b); add `minutes`/`years` if real use cases surface

**Recommended (per C-37):** (a) for v2.0 — include `minutes` (real use cases for 5-30 minute tasks), exclude `years` (rare; expressible as months).

**Status:** open

---

### OQ-12 — Timeline-view default for v2.0

**Touches:** PC-05, C-35

**Question:** Which timeline view (list / Gantt / calendar) ships as the v2.0 default? Others deferred to v2.x.

**Current lean:** list. Simplest data-on-screen pattern; no complex layout work; consumes PC-03 data directly.

**Status:** open

---

### OQ-13 — Actual-time tracking on task close

**Touches:** PC-03, PC-05

**Question:** Does PC-03 capture `actual_time` when a task closes? Calibration data enables:
- Estimate-accuracy metrics (how good are your estimates?)
- AI training signal for v2.x auto-estimation (real data > prior)
- "Time Saved with Claude" math (requires actual_time)

**Options:**
- (a) Always required — task can't close without `actual_time` filled in
- (b) Optional — surface a prompt on close, user can skip
- (c) Optional + soft default — pre-fill with current-time-since-creation as suggestion; user adjusts
- (d) Not tracked — defer entirely; estimates only

**Current lean:** (c) — pre-filled optional. Lowest friction; captures data when user provides; doesn't block closure.

**Status:** open

---

### OQ-14 — `.obsidian/` directory handling

**Touches:** PC-06, C-39

**Question:** When team-sync renders a repo that contains an `.obsidian/` directory (user-local Obsidian settings), what's the default behavior?

**Options:**
- (a) Default-gitignore — team-sync adds `.obsidian/` to a project's `.gitignore` on init. User-local settings stay local. Cleanest separation.
- (b) Commit-as-team-shared — `.obsidian/` directory commits to git; everyone shares themes, hotkeys, plugin configs. Team consistency at cost of personal customization.
- (c) Per-repo override — opt-in toggle in project settings. Default-gitignore, but can flip to team-shared for repos where consistency matters.

**Current lean:** (c) — default-gitignore with per-repo opt-in commit.

**Status:** open

---

### OQ-15 — Wikilink resolution semantics

**Touches:** PC-06

**Question:** When `[[note-name]]` is bare (no path), how does team-sync resolve it to a specific file?

**Options:**
- (a) Filename-match (Obsidian behavior) — search whole repo for `note-name.md`. If multiple matches, pick the most recently modified or alphabetically first. Tradeoff: collisions on common names.
- (b) Strict path — `[[notes/note-name]]` required; bare `[[note-name]]` only works if in same folder.
- (c) Frontmatter aliases — files declare `aliases: [note-name, alt-name]` in frontmatter; bare wikilinks match against aliases first, then filenames.
- (d) Filename-match with disambiguation UI — Obsidian-style by default, but team-sync surfaces a picker when multiple matches exist.

**Current lean:** (a) for Obsidian compatibility. Reconsider if collision becomes a real pain.

**Status:** open

---

### OQ-16 — Graph view performance ceiling

**Touches:** PC-06, C-41

**Question:** At what note-count does naive D3-force-directed graph rendering break? What's the fallback?

**Resolution path:**
- v2.x PC-06 plan-phase benchmarks D3 on team-sync's actual vault sizes
- If naive D3 hits a wall: lazy-load (render only N nodes around current focus), clustering (collapse groups), or WebGL-backed rendering (sigma.js, cytoscape.js)

**Status:** open (revisit at v2.x plan-phase)

---

## v2 Milestone Synthesis (2026-05-20)

> Synthesis pass after all 5 feature ideas scoped + 6 PCs captured. Establishes wave-based versioning, v2.0 contents, v2.1/v2.2 feature ordering. Locked at the end of the 2026-05-19/20 scoping arc.

### Versioning convention

**MAJOR.WAVE.FEATURE** — a refined semver where:
- **MAJOR** = milestone (v1, v2, v3)
- **WAVE** = batch of related work (v2.0 = foundation; v2.1 = first features; v2.2 = deferred-triggers cluster)
- **FEATURE** = individual feature within a wave (sub-indexed .1, .2, .3, etc.)

Examples:
- `v2.0.0` = foundation wave, no sub-features (PC-01 + PC-02 ship together)
- `v2.1.1` = first wave, first feature (PC-03)
- `v2.2.1` = second wave, first feature (AI auto-estimation across PC-03 + PC-05)

### Importance ranking (final)

Ranked by **blast radius** (does this unblock other work?) × **user pain solved** × **inverse scope**.

| Rank | PC | Critical-path role | Blocking constraint |
|---|---|---|---|
| 1 | PC-02 (AWS hosting) | Independent — can run parallel to anything | None |
| 2 | PC-01 (GitHub-backed storage) | Foundational — blocks PC-03, PC-04, PC-05, PC-06 | C-15 (CISO review of auth) — BLOCKING |
| 3 | PC-06 wikilinks portion | Extends PC-01 markdown rendering; small + valuable | Requires PC-01 |
| 4 | PC-03 (inbox + estimates) | Unblocks PC-05; high user value | Requires PC-01 auth |
| 5 | PC-04 (modules framework + defaults) | Uses PC-03 inbox for share-publicly flow (C-28) | Requires PC-01 + PC-03 |
| 6 | PC-05 (timeline) | Consumes PC-03 estimate data | Requires PC-03 |

### v2.0 manifest (foundation wave)

**Scope:** PC-01 (read-only first cut + basic read-write) + PC-02 (AWS hosting). Parallel tracks.

**Effort:** ~6-10 weeks combined. PC-02 ~1.5-3 days; PC-01 ~6-10 weeks dominated by CISO auth review + GitHub auth integration + initial git-client UI primitives.

**Blocking:** C-15 CISO review must complete before PC-01 plan-phase commits to the auth model. CISO review can run in parallel with PC-02.

**Cuts within PC-01 (proposed sub-sequencing):**
- v2.0 includes: read-only repo rendering, basic read-write (commit + push), conventions + `.team-sync.yml` hybrid config, on-page-view + manual refresh, 1:1 repo mapping
- Defers to v2.2 or later: multi-repo + multi-project mapping (C-20), webhooks (C-19/C-23)

**Cuts within PC-02:**
- v2.0 includes: new AWS account, App Runner CDK, ECR + Route 53 + ACM, SES email, Secrets Manager, cutover from local Docker
- Defers post-v2: any additional environment tiers, multi-region

### v2.1 manifest (first feature wave)

| Sub-version | PC | First-cut scope | Deferred to v2.2 |
|---|---|---|---|
| **v2.1.1** | PC-03 (inbox + estimates) | GitHub Issues + `.md` context files schema with `estimated_time` (3-tier, only `manual` populated). Per-project + cross-project views. Edit-from-team-sync. AI export modes 1 + 3 (copy/paste, claude-code folder). Native open/closed states. Notification polling. | AI export mode 2 (direct API). Richer status states (labels / Projects v2). AI-generated context. |
| **v2.1.2** | PC-04 (modules framework + Guides + Resources) | Module manifest spec, two-tier visibility, read-only permission scopes (`read.*`), OAuth-consent-screen UX, Guides + Resources content modules from 23 Street upstream + per-install overrides + local uploads + share-publicly request flow. | Code-modules + Web Worker sandbox. Marketplace UI. Write/AI/Notifications permission scopes. Module signing. |
| **v2.1.3** | PC-06 (wikilinks + backlinks) | `[[wikilink]]` parser + renderer, Backlinks panel in detail views, `.obsidian/` directory tolerance, link-graph index. | Graph view UI. Full Obsidian markdown extensions (block refs, highlights, embeds, callouts). |
| **v2.1.4** | PC-05 (timeline + scope metric) | List view (tasks by due date + project), estimate input UX (nested dropdowns + range upgrade), subtask rollup (auto-sum with override), project-scope-at-a-glance aggregations. | Gantt view. Calendar view. AI auto-estimation. Actual-time tracking. "Time Saved with Claude" metric. |

### v2.2 manifest (deferred-triggers wave — sub-feature order TBD)

Examples surfaced during scoping:
- **v2.2.1** AI auto-estimation (populates `claude_assistant` + `claude_centric`; enables "Time Saved with Claude" metric via C-36)
- **v2.2.2** Calendar + Gantt views (delivers PC-05's multi-view ambition)
- **v2.2.X** Webhooks (PC-01 + PC-03 — replaces polling, resolves C-19 + C-23)
- **v2.2.X** Code-modules + Web Worker sandbox (PC-04 — resolves C-27 deferred portion)
- **v2.2.X** Marketplace UI + module discovery (PC-04 — resolves OQ-09)
- **v2.2.X** Additional permission scopes — `ai.invoke`, `write.tasks`, `write.repos`, `notifications.send` (PC-04)
- **v2.2.X** Full Obsidian markdown extensions — block refs `^id`, highlights `==text==`, embeds `![[file]]`, callouts `> [!note]` (PC-06 — resolves C-40)
- **v2.2.X** Graph view (PC-06 — resolves C-41)
- **v2.2.X** Templates / Daily Notes / Canvas / Dataview modules (PC-04 modules using PC-06 extensions)
- **v2.2.X** Richer inbox status states — labels or Projects v2 custom fields (PC-03)

### v3.0 / post-v2 milestone

- Mobile native app (or hardened PWA)
- Local-first / offline editing
- Electron desktop app (resolves C-12)
- "Graduate from internal tool to official product" positioning
- Migration UX: import-from-Obsidian-vault flow

### Blockers + risks before v2.0 commit

1. **C-15 (CISO auth review)** — BLOCKING for PC-01 plan-phase. Schedule review in parallel with PC-02 work.
2. **C-29 (23 Street upstream content governance)** — Need to set up canonical Guides + Resources repos and decide governance before v2.1.2 ships.
3. **OQ-02 (v1 → v2 storage migration)** — Affects PC-01 scope significantly. Resolve before PC-01 plan-phase commits.
4. **C-13 (v1 storage vestige)** — Decide MongoDB role (cache vs eliminate vs ephemeral) at PC-01 plan-phase.
5. **Phase 9 verification (C-04)** — Close the dangling todo before v2.0 work begins. Preserves local-Docker DR fallback.

### Cross-PC integration points (named explicitly for plan-phase)

- PC-01 ↔ PC-03 — inbox items reference git-tracked `.md` context files (PC-01 fetches them)
- PC-01 ↔ PC-04 — content modules ARE PC-01-style content + custom renderer
- PC-01 ↔ PC-06 — wikilinks extend PC-01 markdown rendering pipeline
- PC-03 ↔ PC-04 — share-publicly flow uses PC-03 inbox as admin-review primitive (C-28)
- PC-03 ↔ PC-05 — PC-05 consumes PC-03 `estimated_time` field for timeline rendering
- PC-03 ↔ PC-06 — `context_files` syntax interop with `[[wikilinks]]` (C-43)

### Standard Card cross-project integration (PC-02 only)

- Standard Card mgmt-org adds new `Tools` OU + invites team-sync AWS account
- Standard Card-side new phase (e.g., 02.5-tools-ou-and-teamsync-account) tracks this work
- IdC permission set assignment for `<idc-user>` user → new account
- Cross-repo coordination via account-ID handoff once new account created

### Forward triggers / future scope decisions

- MS Suite binary file tracking (OQ-05, C-17) — v2.x or v3?
- Mobile + offline + Electron — separate post-v2 milestone
- Task dependencies + critical-path analysis — v3?
- Public marketplace + community module ecosystem — v3?

---

## Resume Protocol — for next session (2026-05-20 close)

> Captured at session-pause when full v2 scoping + resolution arc completed. Next session resumes here.

### 🚀 Fresh session orientation (read first)

If you're a fresh Claude instance reading this for the first time: **welcome to team-sync v2 buildout.** You're picking up after a full scoping session completed 2026-05-20. Read this orientation section FIRST, then the rest of this Resume Protocol section, before doing anything.

**What team-sync is:**
- Internal team dashboard for tracking active projects, daily focus, and team status
- Built with Next.js + custom server.ts (cron scheduler in-process) + MongoDB + Tailwind
- Currently runs in Docker locally; PWA-installable
- v1 reached 97% complete (Phase 9 Docker self-host verification dangling)

**What v2 is (the thesis):**
team-sync v2 = **central hub for Claude-Code-style AI-assisted development workflows + standalone vault-grade markdown environment (no Obsidian dependency required)**

**Six Phase Candidates locked for v2:**
- **PC-01** GitHub-backed project storage + git-client UI (foundational)
- **PC-02** AWS hosting migration via App Runner (independent track)
- **PC-03** Per-project structured Inbox (GitHub Issues + git-tracked context, AI-ingestible)
- **PC-04** Plugin/module framework + Guides + Resources default content modules
- **PC-05** Timeline + project-scope visualization (consumes PC-03 estimates)
- **PC-06** Obsidian-interop + feature parity (wikilinks, backlinks; standalone alternative)

**Wave versioning (MAJOR.WAVE.FEATURE):**
- **v2.0.0** = PC-01 + PC-02 (parallel foundation tracks, ~6-10 weeks)
- **v2.1.1** = PC-03 (inbox)
- **v2.1.2** = PC-04 (modules + Guides + Resources)
- **v2.1.3** = PC-06 (wikilinks + backlinks)
- **v2.1.4** = PC-05 (timeline list view)
- **v2.2.X** = deferred-triggers cluster (AI auto-estimation, Gantt, calendar, code-modules + sandbox, marketplace UI, full Obsidian extensions, graph view, webhooks, additional permission scopes)
- **v3.0+** = mobile + offline + Electron (post-v2 milestone)

**All scoping decisions are LOCKED.** This file's tables (constraints C-01..C-43, open questions OQ-01..OQ-16, phase candidates PC-01..PC-06) record every decision made during scoping. The Resolution log at the bottom is the audit trail. **Do not re-debate locked decisions; reference them by ID and proceed.**

**What's NOT locked yet (needs user input during pre-flight):**
- Exact team-sync domain choice (lean: `team-sync.example.com`)
- GoDaddy DNS approach (Route 53 delegated zone vs manage at GoDaddy)
- MongoDB Atlas tier (M0 free vs M2 vs M10)
- Anthropic API key source (reuse Standard Card's vs separate team-sync key)
- Autonomy-shape question (user leaned Option 1 but wanted re-confirmation — see "Question to re-ask on resume" below)

**Repo state at session close:**
- Three commits land the scoping arc: `b5fee89` (initial registry), `0a49f3e` (resolution pass), `d010caf` (resume protocol). Plus the commit that lands this orientation section.
- team-sync repo has many unrelated modifications + untracked files from prior GSD framework updates — leave those alone unless explicitly instructed.
- `.planning/STATE.md` has a new top-of-stack frontmatter block pointing here.
- `.planning/HANDOFF.json` exists as machine-readable resumption hint.

**Cross-project context:**
- team-sync's AWS hosting (PC-02) folds under Standard Card's AWS Organization. Standard Card's mgmt account is `<mgmt-account-id>`. New AWS account for team-sync goes in a new `Tools` OU under the org root.
- Standard Card-side work (new phase to add Tools OU + IdC + team-sync account invitation) happens in the Standard Card repo at `23-street`, NOT in team-sync's repo. Coordination via account-ID handoff.
- Per Standard Card session memory: AWS workload stacks destroyed 2026-05-19 (cost teardown); mgmt-org intact. team-sync infra is a separate workload from Standard Card workloads — restoration playbook for Standard Card workloads is NOT a team-sync blocker.

**User's preferred workflow patterns observed this scoping session:**
- Single accumulating registry file (this one) over scattered docs
- Severity-first resolution passes (HIGH → MEDIUM → LOW)
- Wave-based semver (MAJOR.WAVE.FEATURE)
- PushNotification alerts for blocking input during autonomous execution
- Auto mode + broad agent settings allowlist for autonomous tool execution
- Pre-flight all human gates in one focused session, then run hands-off

**Now read the rest of this Resume Protocol section. Then re-ask the user the autonomy-shape question. Then proceed.**

---

### What ships immediately on resume

Run `/gsd:resume-work` from the team-sync repo root. The resume flow should detect this registry + the existing scoping commits (`b5fee89` + `0a49f3e`) and route to v2.0 buildout kick-off.

### User direction from session close

User explicitly requested:

1. **Re-ask the autonomous-execution-shape question.** User leaned Option 1 (pre-flight session + full autonomous v2.0; PC-boundary checkpoints optional) but wanted to re-confirm at resume time. Question text below for reference.

2. **PushNotification alerts locked.** When human input is genuinely needed during autonomous execution (true deviation cases, blocking errors, permission boundaries), surface via PushNotification to user's device. Agent pauses + alerts; user responds when convenient; agent resumes.

3. **Auto mode + permission allowlist clarification.** User asked about "auto mode" vs `--dangerously-skip-permissions`:
   - **Auto mode** = no clarifying-question pauses; I make reasonable calls and keep going
   - **`--dangerously-skip-permissions`** OR **agent settings allowlist** = no tool-permission prompts
   - For autonomous v2 buildout, BOTH are needed. Recommended: auto mode + broad agent settings allowlist (safer than CLI flag).

### Question to re-ask on resume

```
Autonomous execution shape?
  [Option 1, Recommended] Pre-flight session + full autonomous
  [Option 2] Pre-flight + autonomous with PC-boundary checkpoints
  [Option 3] PC-02 autonomous (independent); PC-01 manual walk-through
  [Option 4] Schedule remote agents (/schedule cron)
```

### Pre-flight checklist (one-time human gates, ~1 hour focused session)

If user picks Option 1 or 2, walk through these in order before kicking off autonomous mode:

| # | Item | Time | Manual or scriptable |
|---|---|---|---|
| 1 | Create new AWS account via mgmt-org (`aws organizations create-account`) | 5 min API + email verify | API call + 1 manual email click |
| 2 | Accept invitation email + verify new account root email | 2 min | Manual click |
| 3 | Bootstrap CDK in new account (cross-account role) | 5 min | Scriptable |
| 4 | Set up IdC permission set assignment for `<idc-user>` user → new team-sync account | 10 min | Scriptable via CDK |
| 5 | Configure new AWS profile: `<aws-profile>` | 2 min | Manual `~/.aws/credentials` edit |
| 6 | Register GitHub OAuth App for read permissions | 10 min | Manual github.com web UI |
| 7 | Create + install GitHub App for write permissions on `example-org/*` repos | 15 min | Manual github.com web UI + permission grants |
| 8 | Generate + securely store GitHub App private key | 2 min | Manual download |
| 9 | Provision MongoDB Atlas API key (for IP-allowlist automation) | 5 min | Manual Atlas web UI |
| 10 | Choose + reserve team-sync domain (e.g., `team-sync.example.com`) — DNS records at GoDaddy | 5 min | Manual GoDaddy web UI |
| 11 | Pre-stage Secrets Manager values (JWT secret via `openssl rand -hex 32`; MongoDB connection string; Anthropic API key; GitHub App private key + ID) | 10 min | Scriptable via `aws secretsmanager` |
| 12 | Create `example-org/teamsync-modules` GitHub repo (empty; gets populated by PC-04 v2.1.2) | 2 min | `gh repo create` |
| 13 | Agent settings: Add broad permission allowlist (`Bash(aws:*)`, `Bash(gh:*)`, `Bash(cdk:*)`, `Bash(git:*)`, `Bash(npm:*)`, `Bash(node:*)`, `Edit(*)`, `Write(*)`, `Read(*)`) | 5 min | Manual agent settings edit |

**Total: ~75-90 min focused setup.** After this, autonomous execution can run for v2.0 hands-off.

### Autonomous execution post-pre-flight

Once pre-flight is done:

```
/gsd:autonomous --start-phase v2.0
```

This (per the GSD autonomous workflow definition) executes:
- For each PC in v2.0 (PC-01 + PC-02 in parallel via background agents):
  - `discuss-phase` with `--auto` flag (no interactive questions; pick defaults)
  - `plan-phase` (generate PLAN.md autonomously)
  - `execute-phase` (atomic-commit each task; deviation handling per GSD protocol)
  - `verify-phase` (goal-backward verification)
- Checkpoints at PC boundaries (only if Option 2 chosen)
- PushNotification alerts on true deviation cases or permission boundaries

When v2.0 verifies green, user is alerted; user confirms kick-off of v2.1 (or declines + reviews).

### Risk flags carrying into next session

- **C-15 CISO review parallel-spike:** auth model self-ratified; formal CISO review during v2.X verification wave. Document the 6 mitigations + audit log during PC-01 plan-phase so the deferred review has artifacts to read.
- **Phase 9 verification (C-04):** revisit at v2.X QA pass; not blocking now.
- **SOC 2 audit boundary (C-06 / OQ-06):** Tools OU placement assumed; confirm with auditor at SOC 2 kickoff.
- **GoDaddy DNS (item 10):** user uses GoDaddy as registrar for Standard Card's domain. Decide at resume: use Route 53 hosted zone delegated from GoDaddy, OR manage DNS records at GoDaddy directly.

### Standard Card cross-project work (parallel track)

PC-02 requires a new phase in **Standard Card's `.planning/`** (e.g., `02.5-tools-ou-and-teamsync-account`) to:
- Add `Tools` OU to mgmt-org-stack.ts
- Invite the new team-sync AWS account into that OU
- Add IdC permission-set assignment for `<idc-user>` → new account
- STATE.md + ROADMAP.md updates

This work happens in Standard Card's repo, NOT team-sync's repo. Cross-repo coordination via the new account ID. Could be done before or during the team-sync pre-flight.

---

## Concepts + Ideas (raw)

> User-supplied freeform concepts. Each gets classified into a constraint or becomes its own constraint when sharpened. Append below as captured.

### 2026-05-19 — Initial scoping conversation (AWS hosting → PC-02)

- **Fold team-sync's AWS stack under Standard Card's AWS Organization for reuse of pre-built infrastructure** → resolved via C-05 (SCP inheritance) + C-06 (SOC 2 scope) + Standard Card-side new phase for org-mgmt changes
- **New AWS account in the Organization for compartmentalization** → resolved via the Tools OU placement plan (cross-references C-06)
- **Eliminate the "start Docker + open localhost" connection friction** → primary motivation; not a constraint per se, but the success criterion for PC-02

### 2026-05-19/20 — Feature idea #1: folder-based project storage → PC-01

Raw idea as stated by user:
- Switch how projects are stored — based on contents of a single main folder
- Single upload (or repo connection) can easily shape the project page
- Folder + sub-folder names allow custom structures per project
- Include preset profiles of standardized folders/features:
  - **Coding project:** tech stack, vendors, update logs, README, etc.
  - **Outreach:** effectively a CRM for people/VCs/Leads to contact
  - **MS Suite:** note changes in .pptx, .xlsx, .docx files (binary, can't be git-version-controlled)
- Example folder structure (user-provided):
  ```
  Project Name (root)
   ├── Stack
   │   ├── Vendors
   │   │   └── Plaid.md
   │   └── Tech
   │       └── AWS.md
   ├── Activity Logs
   │   ├── standard-card-update-2026-05-19.md
   │   └── ... further update logs ...
   └── Todo Tasks
       ├── standard-card-todo-1-2026-05-19.md
       └── ... additional todo tasks ...
  ```
- Later feature: progress bar / project completion metrics at a glance

Pivots during conversation:
- Original framing was "folder upload" → pivoted to "GitHub-as-source-of-truth" (user direction). GitHub becomes canonical for .md + code; MS Suite deferred for separate storage path.
- Read-only vs read-write → user chose read-write + git-verb UI (team-sync becomes a GUI git client).
- Refresh → on-page-view + manual button first; webhooks deferred to v2.1.
- Repo mapping → start with all three (1:1, multi-repo, multi-project) supported.
- Auth → OAuth-per-user (read) + GitHub App (write), CISO review required.
- Structure declaration → hybrid (conventions + optional `.team-sync.yml` override).
- v2 milestone position → undecided; will rank importance once full v2 scope is known.

Captured as **PC-01**. Six new open questions (OQ-01..OQ-06) and 8 new constraints (C-13..C-20) surfaced this round.

### 2026-05-20 — Feature idea #2: per-project structured Inbox → PC-03

Raw idea as stated by user:
- Inbox feature per each project
- Contains briefs, context, due dates, tasks, etc.
- Information necessary for someone to look at, import into Claude, and immediately be able to work on the task with full context preloaded
- Ties into existing notification + work-group system; can @-users and assign tasks
- Example fields (non-exhaustive, "other necessary fields can be here"):
  - location: "Project XYZ"
  - message: "@Employee1, please work on Task A."
  - due date (optional): 2026-05-21 16:00:00 EST
  - body: "path: `path/to/projectXYZ/`"
  - context: "task-a-primer.md, task-a-context.md, ..."

Key architectural insight from the conversation: **GitHub Issues for task state + git-tracked .md files for context payload**. This hybrid resolves a lot — GitHub gets us assignment/threading/@-mention/notification/status/audit-log for free, while context-as-markdown-files gives us AI-ingestibility + version control + offline readability.

Pivots during conversation:
- Storage → hybrid (GitHub Issues + .md context files), not pure-git or pure-DB
- v1 Phase 5 relationship → parallel coexistence (Phase 5 stays for all notifications; PC-03 is net-new for structured tasks)
- AI integration → start with copy/paste prompt export + Claude-Code folder export; defer direct API
- Schema → YAML frontmatter + markdown body
- Status lifecycle → native GitHub (open/closed) first, richer states deferred
- Authoring → both (team-sync UI primary inline, GitHub direct supported)
- Cross-project view → both (My Inbox aggregates; per-project drills down)
- Sub-tasks → both (GitHub sub-Issues + markdown task-list checkboxes)
- Editing → all edits possible from team-sync UI (calls GitHub API under the hood)
- Context authoring → file picker + inline markdown editor for new context files
- Notifications → GitHub handles GH-related events; team-sync notifications handle non-GH events (replies, digests, ephemeral pings)

Captured as **PC-03**. One new open question (OQ-07) and 5 new constraints (C-21..C-25) surfaced this round.

### 2026-05-20 — Feature idea #3: plugin/module framework → PC-04

Raw idea as stated by user:
- Ability/structure to plug in extra modules/tabs into the TeamSync UI
- Probably a small navbar on the left
- Main purpose stays: "library" and task tracker
- Extra modules add personalization
- Examples (to be fleshed out later):
  - **Guides:** installation, setup, usage guides for Claude Skills or other tools
  - **Resources:** master `.claude` folder + memory folder + CLAUDE.md downloads

Emerging v2 thesis: **team-sync is positioning as the central hub for Claude-Code-style AI-assisted development workflows.** All three v2 candidates so far (PC-01 project storage, PC-03 inbox, PC-04 modules) reinforce this — projects become AI-ingestible, tasks become AI-ingestible, AI configurations are distributable. The plugin framework completes the picture: the place where teams share their `.claude` configs, memory templates, skill installations, and tooling guides.

Decisions during conversation:
- Architecture → hybrid: defaults baked-in for v2 first cut + runtime marketplace deferred to v2.x. Custom-modules-to-defaults promotion pipeline noted.
- Module API → tiered permissions with OAuth-consent-screen UX. Start render-only.
- Visibility → per-team-and-per-user (two-tier): admin gates availability + user pins to navbar.
- Content vs code → framework supports both; v2 first cut ships content-modules only.
- Default content sourcing → hybrid: 23 Street upstream repos + per-install overrides + local uploads.
- Community contribution → "share publicly" button creates a PC-03 inbox item assigned to admin for review (cross-PC integration).
- Code-module sandbox → Web Worker direction; deferred to v2.x trigger.
- Permission scopes v2.0 → read-only (`read.projects`, `read.tasks`, `read.repos`, `settings.read`).
- Permission scopes v2.x → adds `ai.invoke`, `write.tasks`, `write.repos`, `notifications.send` "soon after initial v2.0 buildout."

Captured as **PC-04**. Three new open questions (OQ-08..OQ-10) and 6 new constraints (C-26..C-31) surfaced this round. PC-04 has a clean cross-PC integration with PC-03 (share-publicly flow uses PC-03 inbox primitive) and PC-01 (content modules ARE git-backed content + custom renderers).

### 2026-05-20 — Feature idea #4: time estimates + timeline → PC-03 schema extension + new PC-05

Raw idea as stated by user:
- Add a new field for expected time of completion per task/subtask
- Enables timeline generation from this data + due dates
- Easy metric for project scope at-a-glance (1 day vs 1 month projects)
- Later: AI auto-generates the value with different parameters:
  - **manual** (without AI) → enables "Time Saved with Claude" fun metric
  - **claude-assistant** (AI-assisted human work)
  - **claude-centric** (mostly AI-driven)

Split into two artifacts:
- **PC-03 extension:** `estimated_time` (3-tier from day 1; only `manual` populated v2.0) + `actual_time` schema fields. Subtask rollup via auto-sum-with-override.
- **PC-05 (new candidate):** Timeline + project-scope-at-a-glance visualization on top of PC-03 estimates. Multi-view target (list / Gantt / calendar). v2.0 ships list only.
- **AI auto-estimation:** deferred to v2.x trigger after PC-03 + PC-05 ship.
- **"Time Saved with Claude" metric:** deferred to v2.x; depends on AI auto-estimation + actual-time tracking.

Decisions during conversation:
- Format → single value with optional range upgrade. Nested-dropdown UX (number + time-unit). Range = click to upgrade; auto-fills `first + 1`. Realistic-range validation per unit.
- Subtask rollup → auto-sum with override (parent defaults to sum; can be pinned manually).
- Timeline views → multiple (list / Gantt / calendar) is end-state. v2.0 = list; Gantt + calendar = v2.x.
- AI auto-estimation timing → v2.x trigger after PC-03 + PC-05 ship.

Captured as **PC-03 schema extension** + **new PC-05**. Three new open questions (OQ-11, OQ-12, OQ-13) and 6 new constraints (C-32..C-37) surfaced this round.

**v2 picture so far:**
- PC-01 — GitHub-backed project storage + git-client UI (foundational)
- PC-02 — AWS hosting migration (deployment)
- PC-03 — structured Inbox via GitHub Issues + git-tracked context (tasks; now with estimates)
- PC-04 — plugin/module framework + 2 default modules (extensibility)
- PC-05 — Timeline + scope visualization (derived from PC-03 estimates)

All five are coherent under the v2 thesis: **team-sync v2 = central hub for Claude-Code-style AI-assisted development workflows.**

### 2026-05-20 — Feature idea #5 (final): Obsidian interop + standalone alternative → PC-06

Raw idea as stated by user:
- Obsidian has very good file structure + built-in markdown viewer; user currently uses it
- Is there any way to fold Obsidian into the current v2 structure?
- Would it be difficult to push version-controlled git files down into an Obsidian vault?
- Alternatively, what does Obsidian provide that v2 spec doesn't + how long to clone/embed?

Key insight surfaced: **Obsidian vault = folder of .md files.** PC-01 (GitHub-as-source-of-truth) is ALREADY Obsidian-compatible at the data level. The `obsidian-git` community plugin handles round-trip sync today, no team-sync changes needed.

Strategic question crystallized: **does v2 try to BE Obsidian, or INTEROPERATE with Obsidian?** User direction landed on: **both interop AND clone — by end of v2, team-sync is a standalone alternative, with no Obsidian-exclusive features required to get full value.** Significant product-positioning statement.

Decisions during conversation:
- Strategy → interoperate + standalone alternative (no Obsidian-exclusive features by end of v2)
- Positioning → team-sync is a standalone product, NOT a plugin/layer for Obsidian
- Wikilinks → v2.0 ship (rendering + Backlinks panel; ~3-5 days)
- Full Obsidian markdown extensions (block refs, highlights, embeds, callouts) → v2.x trigger
- Mobile + offline → deferred to post-v2 milestone (when team-sync graduates from internal-tool to official product)
- AWS hosting (PC-02) handles v1's localhost friction; mobile/offline is the separate "graduation" milestone

Captured as **PC-06**. Three new open questions (OQ-14, OQ-15, OQ-16) and 6 new constraints (C-38..C-43) surfaced this round.

**v2 picture (final, after all 5 ideas):**
- PC-01 — GitHub-backed project storage + git-client UI (foundational)
- PC-02 — AWS hosting migration (deployment)
- PC-03 — structured Inbox via GitHub Issues + git-tracked context (tasks + estimates)
- PC-04 — plugin/module framework + 2 default modules (extensibility)
- PC-05 — Timeline + scope visualization (derived from PC-03 estimates)
- PC-06 — Obsidian interop + standalone-alternative feature parity (wikilinks/backlinks/graph view)

**v2 thesis refined:** team-sync v2 = central hub for Claude-Code-style AI-assisted development workflows, AND a standalone vault-grade markdown environment in its own right (no Obsidian dependency).

### [next idea here]

<!-- Append new user concepts below this line. Format:
### YYYY-MM-DD — short label
- bullet
- bullet
-->

---

## Cross-references

- Standard Card: `.planning/todos/pending/2026-05-19-replace-<legacy-iam-user>-iam-user.md` (C-07)
- Standard Card: `.planning/todos/pending/2026-05-19-restore-aws-workload-stacks.md` (adjacent — separate workload concern)
- Standard Card: `infra/lib/stacks/mgmt-org-stack.ts` (Standard Card-side phase will modify this for Tools OU)
- Standard Card: `infra/lib/config/environments.ts` (pattern source for team-sync's environments config)
- team-sync: `.planning/SELF-HOSTING-PLAN.md` (C-12 — Electron future path)
- team-sync: `.planning/todos/pending/2026-03-25-verify-phase-9-docker-self-hosting-and-pwa-end-to-end.md` (C-04)
- team-sync: `code/src/jobs/scheduler.ts:18-46` (C-01 — cron registration)
- team-sync: `code/server.ts:1-32` (custom server with `startScheduler()` invocation)
- team-sync: `code/next.config.ts` (output=standalone — container-friendly)
- team-sync: `.planning/todos/pending/2026-03-16-support-github-urls-as-project-sources.md` (PC-01 — prior thinking on GitHub-as-source)
- team-sync: `.planning/phases/08-markdown-project-import/` (PC-01 — existing markdown-import pattern is a precursor)
- team-sync: `.planning/phases/06-auth-overhaul/` (PC-01 — existing auth phase; OAuth+App auth must build on this)

---

## Resolution log (append-only)

> When a constraint moves to `resolved` or `mitigated`, add a row here with date, commit hash if applicable, and one-line note.

| Date | Constraint | Old status | New status | Resolution note |
|---|---|---|---|---|
| 2026-05-19 | C-05 | open | mitigated | All 3 Standard Card SCPs are net-positive for team-sync; no carve-outs needed |
| 2026-05-19 | C-07 | open | mitigated | Discipline mitigation; permanent cleanup tracked in Standard Card todo |
| 2026-05-19 | C-10 | open | accepted | App Runner $25-50/mo accepted as cost-minimum reasonable path |
| 2026-05-20 | C-01 | open | mitigated | v2.0: pin App Runner to min=max=1. v2.3.X trigger: MongoDB lease lock OR EventBridge refactor (defer choice until triggered) |
| 2026-05-20 | C-13 | open | resolved | Cache/index hybrid. MongoDB stays — cache for project data + canonical for non-project v1 surfaces (image uploads, user profiles, session state) |
| 2026-05-20 | OQ-02 | open | resolved | Coexistence during v2.X; v1 project records stay in DB until each migrates to a repo. Non-project v1 data stays canonically in MongoDB |
| 2026-05-20 | C-15 | open | mitigated | Parallel-track spike: basic auth model + 6 mitigations implemented to enable v2.0/v2.1 testing; formal CISO-agent review scheduled for v2.X verification wave |
| 2026-05-20 | C-04 | open | deferred | Phase 9 verification + other v1-era todos revisited during v2.X QA/audit wave (alongside C-15 CISO review); v2 system is largely rebuilt so applicability needs re-confirmation first |
| 2026-05-20 | C-29 | open | resolved | Single combined repo `example-org/teamsync-modules` with sub-folders (`guides/`, `resources/`, …); architecture supports new-default-module = new-subfolder pattern |
| 2026-05-20 | C-16 | open | resolved | v2.0 hard requirement (all 23 Street employees have GitHub accounts in org); v2.1 trigger adds read-cache fallback for non-GitHub users |
| 2026-05-20 | C-22 | open | resolved | v2.0 CodeMirror 6 (mature, lightweight, Obsidian uses it); v2.1 trigger swap to Monaco if CodeMirror insufficient |
| 2026-05-20 | C-32 | open | resolved (locked-via-scoping) | Nested-dropdown UX fully locked during PC-05 scoping; implement at PC-05 plan-phase as reusable component |
| 2026-05-20 | C-33 | open | resolved (locked-via-scoping) | Three-tier estimate schema locked during PC-05 scoping; AI-tier fields populate in v2.2.1 |
| 2026-05-20 | C-02 | open | resolved | v2.0 0.0.0.0/0+Atlas-auth+TLS; v2.3+ trigger VPC connector + NAT for static egress (security upgrade) |
| 2026-05-20 | C-03 | open | resolved | Swap nodemailer transport to AWS SES SDK at PC-02 plan-phase |
| 2026-05-20 | C-09 | open | resolved | v2.0 CloudWatch Logs metric filter + 25hr-absence SNS alarm; v2.3/v2.4 trigger EventBridge migration (combines with C-01) |
| 2026-05-20 | C-14 | open | resolved | Split: digest output commits to `digests/` folder; reset+auto-detect stay in DB cache (ephemeral) — resolves OQ-01 |
| 2026-05-20 | OQ-01 | open | resolved | See C-14 split resolution |
| 2026-05-20 | C-18 | open | resolved | v2.0 auto-pull + retry w/ merge commit; v2.2+ trigger in-app conflict-marker UI — resolves OQ-04 |
| 2026-05-20 | C-19 | open | resolved | Cache git-fetch ~5 min + If-Modified-Since 304 (doesn't count against rate limit); refresh button bypasses cache |
| 2026-05-20 | C-20 | open | resolved | v2.0 1:1 only; v2.1 trigger adds multi-repo-per-project + multi-project-per-repo |
| 2026-05-20 | C-21 | open | resolved | Mitigated by sequencing (PC-01 auth resolved via C-15); explicit cross-refs added to PC-03 detail |
| 2026-05-20 | OQ-04 | open | resolved | See C-18 push-conflict UX resolution |
| 2026-05-20 | C-23 | open | resolved | v2.0 poll+cache+If-Modified-Since; v2.1 webhook migration eliminates polling |
| 2026-05-20 | C-24 | open | resolved | GitHub Search API single-call + ~5min cache; re-evaluate at 50+ repos |
| 2026-05-20 | C-30 | open | resolved | OAuth-consent-screen pattern; sensitive scopes explicit; read-only auto-grant; design at PC-04 plan-phase |
| 2026-05-20 | C-31 | open | resolved | Mixed by module type — content lazy-fetch+cache; code notification+semver — resolves OQ-10 |
| 2026-05-20 | OQ-10 | open | resolved | See C-31 mixed-by-type cadence |
| 2026-05-20 | C-34 | open | resolved (auto-ratified) | Auto-sum-with-override; range arithmetic low-sum+high-sum; implement at PC-05 plan-phase (v2.1.4) |
| 2026-05-20 | C-35 | open | resolved | v2.1.4 ships list view only + view-toggle hooks; Gantt + calendar = v2.2.2 trigger |
| 2026-05-20 | C-38 | open | resolved | Wikilink parser + backlinks index at PC-06 plan-phase (v2.1.3); incremental update on git fetch |
| 2026-05-20 | C-40 | open | resolved | v2.1.3 wikilinks only; full Obsidian extensions (block refs/highlights/embeds/callouts) = v2.2.X trigger |
| 2026-05-20 | C-41 | open | resolved | Graph view deferred to v2.2.X; tech choice benchmarked at that plan-phase |
| 2026-05-20 | OQ-16 | open | resolved | See C-41 tech-choice deferral |
| 2026-05-20 | C-06 | open | deferred | Tools OU lean; final scope confirmation at SOC 2 kickoff with auditor — resolves OQ-06 |
| 2026-05-20 | OQ-06 | open | deferred | See C-06 SOC 2 kickoff confirmation |
| 2026-05-20 | C-39 | open | resolved | `.obsidian/` default-gitignore + per-repo opt-in commit toggle — resolves OQ-14 |
| 2026-05-20 | OQ-14 | open | resolved | See C-39 default-gitignore resolution |
| 2026-05-20 | OQ-15 | open | resolved | v2.1.3 filename-match (Obsidian) + disambiguation UI picker; v2.1+ trigger adds frontmatter aliases |
| 2026-05-20 | OQ-11 | open | resolved | v2.0 hours+days+weeks+months only; v2.1 trigger adds minutes/years on demand |
| 2026-05-20 | C-11 | open | resolved | Parallel-run window 1-2 days; team picks cutover date; local Docker retired but not removed (DR fallback) |
| 2026-05-20 | OQ-03 | open | resolved | Both — profile = template (opt-in scaffold for empty repos) + render-config (always applies) |
| 2026-05-20 | OQ-07 | open | resolved | Hybrid GitHub default + per-project override toggle to stricter modes (project-lead-only / RBAC) |
| 2026-05-20 | OQ-13 | open | resolved | Optional + soft default (pre-fill with time-since-creation); user adjusts or accepts; doesn't block closure |
| 2026-05-20 | C-08 | open | resolved (auto-ratified) | `TeamSync-*` for resource names; Org-level umbrella stays "Standard" |
| 2026-05-20 | C-12 | open | resolved (auto-ratified) | AWS hosting does not preclude Electron; standalone Next.js output works in both contexts |
| 2026-05-20 | C-17 | open | deferred (formal-log) | MS Suite binary tracking — v2.X sub-phase trigger when binary-file workflow design begins |
| 2026-05-20 | C-25 | open | deferred (formal-log) | AI-assisted context generation — v2.X trigger when "auto-primer-from-prompt" workflow surfaces |
| 2026-05-20 | C-36 | open | deferred (formal-log) | "Time Saved with Claude" metric — v2.X trigger after AI auto-estimation ships (v2.2.1) |
| 2026-05-20 | C-26 | open | resolved (auto-ratified) | Module manifest YAML defined at PC-04 plan-phase (v2.1.2); proposed fields locked in C-26 detail |
| 2026-05-20 | C-27 | open | resolved (auto-ratified) | postMessage protocol pattern locked at PC-04 plan-phase even for content-only modules (sandbox-compatible from day 1) |
| 2026-05-20 | C-28 | open | resolved (auto-ratified) | Share-publicly = PC-03 inbox item → admin review → on accept, team-sync commits content to canonical repo |
| 2026-05-20 | C-37 | open | resolved | v2.0 excludes minutes/years; v2.1 trigger adds on demand — resolves OQ-11 |
| 2026-05-20 | C-42 | open | resolved (auto-ratified) | "Standalone alternative" positioning in v2 thesis + PC-06; marketing/onboarding updates at v2.0 launch; migration UX post-v2 |
| 2026-05-20 | C-43 | open | resolved (auto-ratified) | PC-03 `context_files` supports both path + wikilink syntaxes; resolve at render time |
| 2026-05-20 | OQ-05 | open | deferred | MS Suite roadmap placement — v2.x sub-phase trigger (lean) |
| 2026-05-20 | OQ-08 | open | deferred | Module manifest schema specifics — defined at PC-04 plan-phase (v2.1.2) |
| 2026-05-20 | OQ-09 | open | deferred | Module discovery UX — v2.X marketplace trigger |
| 2026-05-20 | OQ-12 | open | resolved | List view ships in v2.1.4; Gantt + calendar deferred to v2.2.2 |
