# TeamSync v2 — Status Dashboard

**Purpose:** Single human-readable view of all v2 work — what's shipped, what's in progress, what's planned but not yet implemented. Optimized for visual scanning so the operator (David) can see at-a-glance where things stand.

**Last updated:** 2026-05-26 (closeout: ENTIRE v2.1 — Phases 17/18/19/20 — code-complete on `main`)

> **Maintenance note (for future Claude sessions):** This file is the canonical at-a-glance v2 progress dashboard. **Update at session closeout — NOT per-change.**
>
> **When to update:** Closeout = either (a) handoff is initiated by the user (`/gsd:pause-work`, "pause," "wrapping up"), OR (b) remaining context drops below ~20% (preemptive closeout). At that moment, do a single batch update that reflects what was **actually completed** this session (not what was planned or in-flight).
>
> **What to update together in the closeout batch:** this file + `.planning/STATE.md` (frontmatter + new handoff block) + `.planning/HANDOFF.json` (status / next_action / timestamps) + any phase-level `*-SUMMARY.md` for newly-completed plans + `.planning/todos/pending/` cleanup (new todos filed, resolved ones moved to `resolved/`).
>
> **Source-of-truth precedence when reconciling:** `git log` > `STATE.md` + `HANDOFF.json` > `PROJECT.md` > `ROADMAP.md` > `todos/pending/`. This dashboard is a derived view — if it disagrees with any of those, update it.
>
> **Do not** update mid-session after small changes (token waste; explicitly called out by user 2026-05-26). See memory entry "v2 status dashboard maintenance" for the long-form rule.

---

## 📊 At-a-glance

| Metric | Value |
|---|---|
| **v2.0 Milestone** | 7 of 7 phases ✅ code-complete (10, 11, 12, 13, 14, 15, 16); 44/44 plans merged on `main`; operational verification + cutover + team onboarding pending |
| **v2.1 Milestone** | 🟢 ALL 4 phases CODE-COMPLETE on `main` 2026-05-26 — 17 PC-03 Inbox + 18 PC-04 Modules + 19 PC-06 Wikilinks + 20 PC-05 Timeline (24 plans) + all 4 wiring follow-ups resolved. 4 verifiers human_needed (no blockers). Only operator UAT (4 runbooks) + 1 Tier-0 rebuild remain |
| **Live deploy** | https://<apprunner-id>.us-east-1.awsapprunner.com |
| **Live image** | ✅ `sha256:3dc7a591` (commit `af39886` = v2.1 + notification-poll 403 fix), deployed 2026-05-27 12:35 EDT; `/api/health` 200; project nav verified clean in fresh incognito. Serves all of v2.1 (Phases 17–20 + 4 wirings). Rollback pointer: `96a071a5`. NOTE: the 12:01 deploy crashed for users on a STALE service worker (transition mismatch — confirmed via incognito working); fixed by SW self-heal on reload. SW-update nudge todo filed to prevent recurrence. |
| **Custom domain (`teamsync.example.com`)** | ⏸ not yet cut over — Tier 0 still on App Runner subdomain |
| **Team onboarded** | ⏸ not yet — the rest of the team awaiting cutover |
| **v2.0 code progress** | ████████████ 100% (all 7 phases) |
| **v2.0 operational progress** | ████░░░░░░░░ ~35% (deploy live + healthy; UAT + SES + domain + team onboarding remain) |
| **v2.1 code progress** | ████████████ 100% — all 4 phases (17/18/19/20) code-complete on `main`; operator UAT + 4 wiring follow-ups remain |
| **v2.1 planning progress** | ████████████ 100% (all 4 phases planned + executed) |

---

## ✅ Shipped (code-complete + on `main`)

### Phase 10 — GitHub Auth + Storage Hybrid Foundation

| Feature | What it does |
|---|---|
| GitHub OAuth-only sign-in | Single `teamsync-app` GitHub App handles user-auth + server-to-server. No password mode. |
| Org-gate | Sign-in requires `example-org` GitHub org membership; outsiders bounced at `/pending`. |
| Host-approval flow | First-time sign-ins land at `/pending` until David approves via host-only endpoint. |
| Auto-refresh OAuth tokens | `withFreshToken` wrapper transparently refreshes expired access tokens. |
| Encrypted token-at-rest | `Account.github_oauth_token_enc` stored AES-256-GCM via `teamsync/github-oauth-enc-key` secret. |
| AuditLog (22 actions) | Append-only audit log; forensic evidence for the CISO review. |
| Branch-protection enforcement | Canonical repos require PR + signed commits on sensitive paths. |
| TEAM_SYNC_BOT identity | All team-sync-originated commits attributed to bot author with signed GPG. |
| v1 → v2 claim flow | Existing v1 users migrate at first sign-in with accept/decline. |
| Per-project migrate wizard | Lazy migration — v1 projects load from MongoDB until opted into a GitHub-backed repo. |
| 3-way merge on migrate (Theirs / Both) | Mine option disabled in v2.0 (see Planned). |

### Phase 11 — Repo Read Path + Conventions

| Feature | What it does |
|---|---|
| Linked repo → rendered project | v2 project's `.md` and code files appear as project sections automatically. |
| `.team-sync.yml` conventions | Repo-root yml overrides defaults (`classification:`, `sections:`, `ignore:`). |
| Default conventions | Coding + Outreach profile presets — useful render with zero yml config. |
| RepoCache (~5min TTL) | `If-Modified-Since` 304s preserve GitHub rate-limit budget. |
| Serve-stale on rate-limit | Stale cache + banner when GitHub limits hit, instead of erroring. |
| Manual refresh button | One-click cache-bypass refetch; `Last fetched` inline. |
| Cross-tab refresh | BroadcastChannel propagates one tab's refresh to all open tabs. |
| Access-check cache | 60s TTL closes bypass on cached structure reads. |
| CodeMirror 6 read substrate | Shared editor primitive with syntax highlighting. |
| Outreach surfaces | ContactsGrid, InteractionsTimeline, NotesList via section conventions. |

### Phase 12 — Repo Write Path + Markdown Editor

| Feature | What it does |
|---|---|
| In-app markdown editor | CodeMirror 6 editor; single button commits + pushes to GitHub. |
| Auto-pull-merge on conflict | Push conflicts auto-resolve via node-diff3 3-way merge with retry. |
| Inline conflict UI | Mine / Theirs / Both pickers when auto-merge can't resolve. |
| File rename + delete | PATCH for rename, DELETE for tombstoning. |
| New-file creation | POST creates files in any section path. |
| Permission caching | 5-min in-process cache on per-user repo write permissions. |
| Digest-to-git | Nightly auto-detect digest → ONE bot-attributed commit per day to `digests/`. |
| Editor error boundary | Save failures + parse errors surfaced inline, no page crash. |

### Phase 13 — App Runner CDK Hosting Surface

| Feature | What it does |
|---|---|
| CDK infra-as-code | All AWS resources in `infra/` (TypeScript). |
| FoundationStack | ECR + ACM + IAM + OIDC + Atlas DB user + SNS + 11 billing alarms. |
| AppStack | App Runner service, min=max=1. |
| Tier 0 → 3 graduation ladder | Cost-tiered config (`deployTier` env knob) — prevents accidental prod-scale dev deploys. |
| GitHub Actions deploy workflow | Tag-push `v2.0.*` → OIDC → ECR → App Runner auto-deploy (Tier 1+). |
| Custom domain wiring | ACM + GoDaddy CNAME → `teamsync.example.com` (cutover pending). |
| Operator RUNBOOK | 722-line, 8-section walkthrough at `infra/RUNBOOK.md`. |

### Phase 14 — SES Email + Secrets Wiring

| Feature | What it does |
|---|---|
| SES SDK integration | Migrated from SMTP/nodemailer; uses `@aws-sdk/client-ses` `SendEmailCommand`. |
| Email template loader | Reusable template system for digests + future transactional mail. |
| ConfigurationSet + SNS events | `TeamSync-DefaultConfigurationSet` forwards BOUNCE/COMPLAINT/DELIVERY/SEND to `TeamSync-EmailEvents` topic. |
| 4-secret model | `teamsync/jwt-secret`, `mongodb-uri`, `github-app`, `github-oauth-enc-key` — zero plaintext credentials in container env. |
| Least-privilege IAM | App Runner instance role grants read on exactly those 4 secret ARNs. |
| Anthropic-absent graceful no-op | Missing `ANTHROPIC_API_KEY` doesn't crash app. |

### Phase 15 — Observability + Operational Cutover

| Feature | What it does |
|---|---|
| MongoDB SchedulerLease | 5-min TTL lease on cron firings — supersedes pin=1 floor. |
| `/api/health` DB-aware | 200 `{ok:true}` only when Mongo connected + bootstrap not failed; 503 with reason otherwise. |
| Cron Status admin panel | Dry Run + Fire Now buttons per cron job (digest, reset-today, auto-detect). |
| App-wide error boundaries | Next.js error boundaries + API route try/catch audit + `app/error.tsx` global. |
| Scheduler silence alarm | CloudWatch alarm fires SNS if firing metric stays at zero ≥25h. |
| 3 forensic CW metrics | First-sign-of-cron-silence detection (firing counts, last-fire-age, dispatch-error rate). |
| Cutover runbook + rollback | DNS-swap + 5-min-TTL + first-hour-monitor procedure. |

### Phase 16 — Import Existing GitHub Repo as TeamSync Project

| Feature | What it does |
|---|---|
| "Import from GitHub" modal | Paste GitHub URL → preview → confirm. Repo content untouched (only auto-writes `.team-sync.yml` if absent). |
| App-install gate | Fires before metadata fetch; clear install deep-link if `teamsync-app` isn't installed on target org. |
| Section auto-detection | Top-level folders detected; render-kind heuristics pick sensible default. |
| Auto-generated yml on import | Generated yml fully nullifies template defaults. |
| Free-form classification | Dropped `'coding' \| 'outreach'` enum. ClassificationPicker autocomplete suggests + accepts novel values. |
| Schema rename + runtime transition | `Project.repo_profile` → `Project.classification`. Transition layer reads both shapes. |
| Cross-project duplicate detection | Blocks importing a repo already linked elsewhere; surfaces existing project link. |
| Migrate wizard kept enum-bound | Existing enum UI unchanged — only import uses free-form picker. |
| 3-tier file classifier (followup) | Categorizes files as renderable / grayed / hidden. |
| "Show non-renderable" toggle (followup) | Project-level toolbar toggle, persisted to localStorage. |
| Empty-folders fix | `applyTeamSyncYmlOverrides` honors `config.ignore[]`; trailing-slash paths normalized. |

### Phase 17 — PC-03 Inbox Foundation (v2.1.1) — code-complete on `main`, operator UAT pending

| Feature | What it does |
|---|---|
| Project-scoped Inbox tab | New INBOX tab on project detail (augments existing chrome, doesn't replace — LM5). Lists open GitHub Issues from the linked repo. |
| Create Issue from team-sync | `CreateIssueForm` → POST `/api/projects/[id]/inbox` writes via App identity; frontmatter serialized into Issue body. |
| Cross-project "My Inbox" | `/inbox` route gains a `CrossProjectInbox` section ABOVE the v1 NotificationList (preserved verbatim — LM6). Search API `q=is:open is:issue assignee:@me`, 5-min cache, truncated-at-100 notice. |
| 3-tier estimate schema | `estimated_time.manual` populated; `.claude_assistant` + `.claude_centric` null day-1 (no v2.2 migration needed). EstimatePicker point/range toggle, units hours/days/weeks/months. |
| Sub-issue rollup | Parent auto-sums child estimates; AUTO-SUMMED / MANUALLY PINNED badge; depth-2 guard rejects depth-3 (422). `sub_issue_id` numeric (LM10). |
| Context files | `context_files` frontmatter (path list); CodeMirror 6 inline editor via shared `@/lib/codemirror/extensions`. |
| Notification polling (server) | `/api/notifications/poll` + lib-gate with If-Modified-Since 304 + 5-min cache + InboxCache TTL model. |
| Actual-time-on-close | Optional soft default — pre-fills `time_since_creation`, clearable, non-blocking. |
| Permission scaffold | `Project.inbox_permission_mode` (default `github_default`); UI hidden until v2.2.X per D-PP-09. |
| TOC navigator | `ProjectTOC` sticky right sidebar ≥1024px / collapsed dropdown <1024px; IntersectionObserver scroll-spy mirroring TabBar values. |
| AuditLog +6 actions | `AUDIT_LOG_ACTIONS` 35→41 for inbox state changes. |

> ✅ **2 follow-ups resolved 2026-05-26:** (1) notification polling hook (`useInboxNotifications` + `NotificationDot`) now mounted in AppShell — INBOX-06 client half fires; (2) sub-issue pin/reset + context-files attach persist round-trips wired.

### Phase 18 — PC-04 Module Framework + Guides + Resources (v2.1.2) — code-complete, operator UAT pending

| Feature | What it does |
|---|---|
| YAML module manifest | `module.yml` parsed + zod-validated via existing `yaml` dep; path-traversal guard; content-module type. |
| Sandbox-ready postMessage protocol | Typed `ModuleMessage` envelope + `ModuleHost` with scope-check-before-dispatch; in-process now, Web-Worker-swappable later (C-27). Direct module `@/lib` import prohibited (grep-verified). |
| Permission scope registry + consent UX | 6 frozen scopes; OAuth-consent-screen Enable panel auto-grants read-only first-party, requires click-through for sensitive (`write.*`/`ai.invoke`). |
| ModuleInstall + content fetch | Account-scoped install model; lazy content fetch+cache via `withFreshToken` + RepoCache TTL + If-Modified-Since 304. |
| Left-navbar augmentation | Module entries added to AppShell, existing nav (Projects/Team/Inbox/Digest + bell + profile) preserved (LM5). |
| Guides + Resources default modules | First-party curated over `example-org/teamsync-modules` `guides/`+`resources/` sub-folders. |
| Canonical-repo seed | Empty-repo-safe first commit (README + sub-folders + starter `module.yml`) via App identity. |
| "Share publicly" flow | User content → PC-03 inbox item assigned to host → accept commits to canonical repo / deny closes with reason (C-28). |

### Phase 19 — PC-06 Wikilinks + Backlinks (v2.1.3) — code-complete, operator UAT pending

| Feature | What it does |
|---|---|
| `[[note]]` tokenizer + resolver | Code-fence-safe parser (target/alias/heading; `![[embed]]` recognized-not-rendered); filename-match resolver (case-insensitive, ext-optional) → resolved/unresolved/ambiguous. |
| Wikilink renderer | Hand-rolled remark transformer over `react-markdown` v10 (zero new packages); resolved→link, unresolved→muted, ambiguous→DisambiguationPicker. ✅ Wired into all repo `.md` views (ProjectRepoView) 2026-05-26 — `[[links]]` resolve live. |
| Backlink index | `WikilinkIndex` per `{repo,ref}`, forward+reverse maps, incremental diff on git fetch (sha-changed only) + oversized guard; best-effort `ensureIndexFresh` hook into `/structure`+`/refresh`. |
| Backlinks panel | "Linked from N" in InboxItemDetail (AUGMENT, LM5). |
| Dual-syntax `context_files` | Accepts path OR `[[wikilink]]`, resolved at render; extends Phase 17 frontmatter (C-43). |
| `.obsidian/` handling | `Project.obsidian_commit_mode` (default gitignored) + lazy opt-in `.gitignore` write route. ✅ ObsidianModeToggle mounted in repo-view header (canPush-gated) 2026-05-26. |

### Phase 20 — PC-05 Timeline List View (v2.1.4) — code-complete, operator UAT pending

| Feature | What it does |
|---|---|
| TIMELINE tab | 6th project-detail tab; chronological inbox-item list (`created_at` newest-first, date-bucketed). Existing 5 tabs + chrome preserved (LM5). |
| Per-row + aggregate estimates | Row shows title/status/assignees/labels/date + `4h`/`4h..5h`; per-project scope-at-a-glance total. |
| Filters + view-toggle | Status + assignee filters (no reload); `LIST` active, `GANTT`/`CALENDAR` disabled v2.2.2 placeholders. |
| EstimatePicker C-32 extension | Phase 17 picker extended in place: point→range auto-fill `high=low+1`, per-unit validation (h1-24/d1-31/w1-52/mo1-12). No duplicate component (reuse mandate verified). |
| Sub-issue rollup reuse | Parent rows show rolled-up estimate via Phase 17 `sumChildren` + AUTO-SUMMED/MANUALLY PINNED badge. |
| Data reuse | `?include=frontmatter` branch on the existing inbox list route (no parallel endpoint); non-v2 empty state. |

### Bug-fix bundles shipped in-band

| Cluster | What it covers |
|---|---|
| Wizard polish (#1-#7, #14) | Scroll lock, URL validation rejecting `http://`, backdrop guard, friendly forbidden state, full-width picker, 200ms accordion, result preview. |
| Cross-tab + session reliability (#21, #28, #36) | Cold-nav skeleton stuck, withFreshToken on `/structure`, redirect-loop on revoked OAuth, global error boundary. |
| Conventions integrity (#19, Bug B, #37) | yml `sections:` merge-by-path (vs replace-all), `version`→`schema_version` rename, `/repo/structure` cache_hit no longer bypasses access check. |
| Cutover safety (#33) | `/login` 410 cutover bypass closed. |

---

## ⏳ In progress — code shipped, awaiting operational verification

These are code-complete but require a human walkthrough on the live deploy before they can be marked fully done. None are blocking; all are operator-gated.

| Item | Gate | Source |
|---|---|---|
| **Phase 10 UAT** (10 scenarios) | Operator walk — OAuth-only flows, claim/decline, refresh-token, org-gate | `10-UAT.md` |
| **Phase 10 UAT-2 + UAT-3** (org-gate rejection with second account) | Need second GitHub account not in `example-org` org | `2026-05-22-triggered-phase-10-uat-2-and-3-with-second-account.md` |
| **Phase 11 UAT-7** (cross-tab BroadcastChannel) | Operator walks 2-tab refresh scenario | `11-MANUAL-UAT.md` |
| **Phase 12 UAT** (8 scenarios) | Operator walk — save / merge / conflict / 422 / new / rename / delete / forbidden | `12-VERIFICATION.md` |
| **Phase 14 D-18 verification artifact** | Operator authors `14-VERIFICATION.md` proving SES + Secrets Manager end-to-end | Phase 15 OPS-02 flagged |
| **Phase 15 — 8 runtime scenarios** | Require live App Runner + Atlas + DNS in cutover state | `15-VERIFICATION.md` |
| **Phase 16 UAT** (7 scenarios) | UAT-0 backfill pre-flight + UAT-1..6 import flow walkthrough | `16-VERIFICATION.md` |
| **SES email actual delivery** | DKIM CNAMEs published + sandbox-vs-production decision | `2026-05-26-ses-email-domain-verification-and-production-access.md` |
| **Production Atlas backfill** (`repo_profile` → `classification`) | One-shot idempotent script run against prod Mongo URI | `code/src/scripts/migrate-classification-rename.ts` |
| **TEAM-HANDOFF.md commit** | 3 flagged items still need operator decision before commit | Working tree |
| **Custom-domain cutover** (`teamsync.example.com`) | Tier 1 graduation runbook walk | `2026-05-25-tier1-cutover-teamsync-app-com.md` |
| **Phase 17 UAT** (13 scenarios) | ✅ live (deployed 2026-05-27) — walk PC-03 inbox on live deploy | `17-VERIFICATION.md` |
| **Phase 18 UAT** (13 scenarios) | Operator walks PC-04 modules (install/consent/navbar/content/share-publicly) on live deploy | `18-VERIFICATION.md` |
| **Phase 19 UAT** (12 scenarios) | Operator walks PC-06 wikilinks/backlinks/`.obsidian` on live deploy | `19-VERIFICATION.md` |
| **Phase 20 UAT** (11 scenarios) | Operator walks PC-05 timeline list/filters/estimates on live deploy | `20-VERIFICATION.md` |

---

## 📋 Planned but not yet implemented

### v2.1 — in-band deferrals (trimmed during v2.0 build)

Small follow-ups that were explicitly punted from v2.0 plans. Each has a captured todo.

| Item | What it adds | Todo |
|---|---|---|
| 3-way merge "Mine" + "Both" restore | Populate `v1_content` from MongoDB so all 4 picker options in migrate wizard actually work | `2026-05-21-v21-3way-merge-mine-both-restore.md` |
| File-visibility regression tests + default `ignore:` | Phase 16 followup Tasks B/C/D shipped without behavioral tests; Task E (default ignore[] in `generateYml`) deferred | `2026-05-26-v21-file-visibility-feature-tests.md` |
| `UpdatedToast` polish + parameterization | Auto-dismiss + visual treatment beyond inline-style minimal | `2026-05-24-v21-toast-autodismiss-and-polish.md` |
| v1 EDIT modal — contributors field | First-class UI for add/remove contributors (today: direct MongoDB or ops script) | `2026-05-22-v21-v1-edit-project-contributors-field.md` |
| Deprecate v1-claim flow | Once all v1 accounts have claimed or been swept, retire `findOrClaimV1Account` + `/login/claim` route + dead code | `2026-05-24-v21-deprecate-v1-claim-flow.md` |
| `AuditLog` system-actor — proper Account doc | Replace sentinel `ObjectId('000…000')` with reserved system Account for cleaner audit queries | `2026-05-21-v21-auditlog-system-actor-account.md` |
| Conflict-marker regex false-positive monitor | Phase 12 D-09 forward-flag — observability on regex false-positives in pulled content | `2026-05-21-v21-conflict-marker-regex-false-positive-monitor.md` |
| Subfolder mapping (multi-project per repo) | Add `path_prefix` to `Project.github_repos` so one repo hosts multiple v2 Projects | `2026-05-21-v21-subfolder-mapping-multi-project-per-repo.md` |
| withFreshToken audit on 5 other GitHub routes | Bug #28's `/structure` fix didn't cover `/repo/refresh`, `/repo/file`, `/github/link`, `/github/check-access`, `/github/preview` | `2026-05-23-v21-audit-github-routes-withfreshtoken-coverage.md` |
| GSD plan-checker independent review on Phases 10-14 | Quality-process gate; requires orchestrator-level subagent spawns | `2026-05-21-v21-plan-checker-independent-review.md` |
| Cross-phase `task_type` convention audit | GSD-tooling hygiene; touches 41 plan files | `2026-05-21-v21-task-type-execute-audit.md` |
| ~~Wire notification polling hook (Phase 17)~~ | ✅ DONE 2026-05-26 — mounted in AppShell (additive to v1 bell) | `completed/2026-05-26-v21-wire-notification-polling-hook.md` |
| ~~Inbox persist stubs (Phase 17)~~ | ✅ DONE 2026-05-26 — pin/reset PATCH + context-file attach POST wired | `completed/2026-05-26-v21-inbox-persist-stubs.md` |
| ~~Wikilink render wiring (Phase 19)~~ | ✅ DONE 2026-05-26 — `[[links]]` resolve in repo views; ObsidianModeToggle mounted | `completed/2026-05-26-v21-wikilink-render-wiring.md` |
| ~~Module registry test coverage (Phase 18)~~ | ✅ DONE 2026-05-26 — registry.test.ts added (6 tests) | `completed/2026-05-26-v21-module-registry-test-coverage.md` |

### v2.1 — major milestone features (PC-03 → PC-06) — not yet planned

The remaining buckets from the locked v2.0 scoping registry. Phase 18-20 wait on Phase 17 landing (dependency chain).

| Phase | Bucket | What it adds | Depends on |
|---|---|---|---|
| ~~Phase 17~~ | ~~PC-03 — Inbox~~ | ~~Foundation~~ | (moved to "Planning complete" above) |
| **Phase 18** | **PC-04 — Modules + Guides + Resources** (v2.1.2) | Module manifest (YAML) + 2 default content modules + postMessage protocol + admin-controlled canonical repos + left navbar entries + permission-grant UX | Phase 17 (uses inbox for share-publicly admin-review flow per C-28) |
| **Phase 19** | **PC-06 — Wikilinks + backlinks** (v2.1.3) | `[[note-name]]` parser/renderer + reverse-link index + incremental update on git fetch + filename-match resolution with disambiguation UI + `.obsidian/` directory tolerance | Phase 11 (read substrate) + Phase 17 (`context_files` schema interop per C-43) |
| **Phase 20** | **PC-05 — Timeline list view** (v2.1.4) | List view only + nested-dropdown estimate input UX + subtask sum-with-override + view-toggle UI hooks (Gantt + calendar deferred to v2.2) | Phase 17 (estimate schema + sub-issue parent/child) |
| — | **Anthropic API setup re-evaluation** | v2.0 ships with `ANTHROPIC_API_KEY` absent (graceful no-op); v2.1 investigates dual-org Anthropic Teams unification and wires auto-synopsis properly | Todo: `2026-05-20-anthropic-teams-console-unification.md` |

### Infra / cutover triggered todos

Fire on specific operator events; not version-locked.

| Trigger | What lands | Todo |
|---|---|---|
| Operator chooses to flip Tier 0 → Tier 1 | Custom-domain cutover, GH Actions tag-push auto-deploy, OIDC role enabled | `2026-05-25-tier1-cutover-teamsync-app-com.md` |
| Cutover OR "email needs to deliver" | DKIM CNAMEs published, sandbox-vs-production decision, end-to-end SES test | `2026-05-26-ses-email-domain-verification-and-production-access.md` |
| Operator creates dedicated email alias for AWS account | Migrate AWS root email from `david@example.com` to role-based alias | `2026-05-20-migrate-teamsync-aws-root-email-from-david-to-dedicated-alias.md` |
| AWS approves pending CloudFront distribution quota | DNS migration from GoDaddy to Route 53 delegated zone | `2026-05-21-migrate-teamsync-dns-from-godaddy-to-route-53-delegated-zone.md` |

### v2.2 — deferred-triggers cluster (longer horizon)

Locked out of v2.0 + v2.1 per the v2-scoping registry.

| Item |
|---|
| AI auto-estimation of task effort |
| Gantt chart view |
| Calendar view |
| Code modules + sandbox (executable snippets inside markdown) |
| Marketplace UI for sharing modules / presets |
| Full Obsidian extension parity (callouts, dataview, embeds beyond wikilinks) |
| Graph view (project + wikilink connections) |
| GitHub App webhooks (currently disabled — cache TTL handles freshness) |

### v3.0+ vision

| Item |
|---|
| Mobile app (web-first today; native deferred) |
| Offline mode beyond the current PWA service-worker fallback |
| Electron desktop app |

### v1-era backlog (pre-v2; status uncertain — may be obsoleted)

These were filed during v1 build (March 2026) and weren't explicitly migrated into v2.x scope. Some may already be covered by v2 work; would need triage.

| Item | Likely status | Todo |
|---|---|---|
| Backend query endpoints for MongoDB record access | Possibly subsumed by v2 GitHub-canonical reads + REST routes | `2026-03-16-backend-query-endpoints-for-mongodb-record-access.md` |
| Mobile responsiveness overhaul | Still open — v2.0 didn't touch mobile | `2026-03-16-mobile-responsiveness-overhaul.md` |
| Upgrade toast system — multi-queue + dedup | Partially addressed by v2.0 toast work + v2.1 toast-polish todo | `2026-03-16-upgrade-toast-system-multi-queue-with-deduplication-and-dismiss.md` |
| Admin error visibility + maintenance system | Partially covered by Phase 15 Cron Status panel; broader "admin error feed" still open | `2026-03-19-admin-error-visibility-and-maintenance-system.md` |
| Notification error catching — full system | Same as above — partial Phase 15 coverage | `2026-03-19-notification-error-catching-full-system.md` |
| Task row controls interaction design | UI-design item; still open | `2026-03-19-task-row-controls-interaction-design.md` |
| TodoSection ownership-check + import-format fixes | Bug-fixes; status unverified | `2026-03-21-fix-todosection-inconsistencies-ownership-checks-and-import-format.md` |
| DB-backed view-mode preference | Cookie-only today; DB persistence still open | `todo-view-mode-db-persistence.md` |
| Fun features + polish backlog | Catch-all (Confetti `origin` prop, etc.); intentionally permanent | `2026-03-19-fun-features-and-polish-backlog.md` |
| GitHub URLs as project sources | Now subsumed by Phase 16 import flow (mostly — verify scope) | `2026-03-16-support-github-urls-as-project-sources.md` |
| Multi-user authentication overhaul | Substantially shipped via Phase 6 + Phase 10 OAuth-only; close-out triage needed | `2026-03-17-multi-user-authentication-overhaul.md` |

---

## 🚫 Not on the v2 roadmap (explicit out-of-scope)

Worth naming so the absence is intentional, not forgotten:

- **GitHub App webhooks** — intentionally disabled in v2.0 + v2.1 (deferred to v2.2 per C-19/C-23). Cache TTL handles freshness.
- **Atlas PrivateLink** — `0.0.0.0/0` allowlist intentional per C-02 Path 1. PrivateLink upgrade is v2.X+, not currently scoped.
- **MS Suite binary tracking** — locked out per C-17.
- **Multi-repo per project** — locked out per C-20; subfolder mapping (v2.1 todo above) covers the team's actual need.
- **Public-facing project pages** — out of scope per `PROJECT.md`.
- **Real-time WebSocket updates** — polling acceptable through v2.X (Change Streams an optional upgrade).
- **Mobile app** — web-first; native deferred to v3.0+.

---

## 🔗 References

- `.planning/STATE.md` — session continuity + latest deploy state
- `.planning/PROJECT.md` — locked decisions, requirements, constraints
- `.planning/ROADMAP.md` — full phase list + success criteria
- `.planning/MILESTONES.md` — milestone archive (v1.0 complete)
- `.planning/HANDOFF.json` — machine-readable session handoff
- `.planning/DEPLOY-CHECKLIST.md` — 12-section operator cutover walkthrough
- `.planning/HOSTING-TIERS.md` — Tier 0 → 3 graduation guide
- `.planning/todos/pending/` — all triggered + deferred work
- `infra/RUNBOOK.md` — operator runbook (722 lines, 8 sections)
- `TEAM-HANDOFF.md` — team onboarding doc (uncommitted; pending 3 flagged items)
