[Showcase](../../README.md) › [TeamSync](../README.md) › **Planning**

# TeamSync planning

TeamSync was its own repository, so its planning records live here, next to its code, rather than in
the showcase's shared [Planning](../../.planning/README.md) folder. I ran each phase through an
agentic, AI-assisted workflow (built on GSD): it gathers decisions, researches, writes executable
plans, has agents carry them out with atomic commits, then reviews and verifies the result against
the phase's goal. These folders are that workflow's real output, scrubbed like the code. Session
logs and the workflow's own configuration are left out.

See [how to read a phase](../../.planning/README.md#how-to-read-a-phase) for what each file type
records. Every phase folder has its own README with a table of its plans and documents. Good places
to start: [ROADMAP.md](ROADMAP.md), [MILESTONES.md](MILESTONES.md) and
[phase 21](phases/21-machine-access-service-auth/), the machine-access work with its threat register.

## v1.0: the self-hostable team tracker

| Phase | Goal |
|---|---|
| [01 Foundation](milestones/v1.0-phases/01-foundation/) | Next.js and MongoDB scaffolding, the data models and indexes, and the auth middleware |
| [02 Projects and tags](milestones/v1.0-phases/02-projects-tags/) | The project directory with browsing, filters, search, editing and tags |
| [03 Threads and replies](milestones/v1.0-phases/03-threads-and-replies/) | Update threads and replies with inline images, markdown rendering, edit, delete and pin |
| [04 Activity and heartbeat](milestones/v1.0-phases/04-activity-and-heartbeat/) | Activity logging, a composite intensity score and the 90-day heartbeat graph |
| [05 Notifications and inbox](milestones/v1.0-phases/05-notifications-inbox/) | The notification inbox with 12 event types and preference controls |
| [06 Auth overhaul](milestones/v1.0-phases/06-auth-overhaul/) | Multi-user sign-in with host approval, JWT cookies, status gating and a token denylist |
| [07 Cron jobs and automation](milestones/v1.0-phases/07-cron-jobs-and-automation/) | Nightly change detection, AI summaries, the morning digest and the daily reset |
| [08 Markdown project import](milestones/v1.0-phases/08-markdown-project-import/) | New projects filled in from an uploaded markdown file |
| [09 Self-hosting: Docker Compose and PWA](milestones/v1.0-phases/09-self-hosting-docker-compose-pwa/) | A multi-stage Docker build, first-run bootstrap and an installable app with an offline fallback |

The v1.0 roadmap and requirements as they stood at release: [v1.0-ROADMAP.md](milestones/v1.0-ROADMAP.md),
[v1.0-REQUIREMENTS.md](milestones/v1.0-REQUIREMENTS.md).

## v2.0: GitHub-backed projects and AWS hosting

| Phase | Goal |
|---|---|
| [10 GitHub auth and storage hybrid foundation](phases/10-github-auth-storage-hybrid-foundation/) | GitHub App sign-in, and storage split between GitHub and MongoDB |
| [11 Repo read path and conventions](phases/11-repo-read-path-conventions/) | Repository content on the project page through folder conventions or a config file, with caching |
| [12 Repo write path and markdown editor](phases/12-repo-write-path-markdown-editor/) | A CodeMirror editor that commits back to GitHub, with merge handling when the remote has moved |
| [13 App Runner CDK and hosting surface](phases/13-app-runner-cdk-hosting-surface/) | The AWS CDK stacks for App Runner, ECR, certificates and DNS |
| [14 SES email migration and secrets wiring](phases/14-ses-email-migration-secrets-wiring/) | Email moved to Amazon SES with bounce handling, and Secrets Manager wiring |
| [15 Observability and operational cutover](phases/15-observability-operational-cutover/) | The health check, scheduler alarms and the production cutover runbook |
| [16 Import an existing GitHub repo](phases/16-import-from-github/) | Creating a project from an existing GitHub repository |

## v2.1: inbox, modules, wikilinks and timeline

| Phase | Goal |
|---|---|
| [17 Inbox foundation](phases/17-pc03-inbox-foundation/) | A per-project task inbox on GitHub Issues, with a cross-project My Inbox |
| [18 Module framework, guides and resources](phases/18-pc04-module-framework/) | A module framework with the Guides and Resources content modules |
| [19 Wikilinks and backlinks](phases/19-pc06-wikilinks-backlinks/) | Obsidian-style wikilinks with a backlinks index |
| [20 Timeline list view](phases/20-pc05-timeline-list-view/) | A timeline list view with estimates and subtask rollups |

## Machine access

| Phase | Goal |
|---|---|
| [21 Machine access: delegated service auth](phases/21-machine-access-service-auth/) | A read-only machine API with delegated credentials, a deny-by-default route list, audit logging and rate limits |

## Other records

| File or folder | What it is |
|---|---|
| [PROJECT.md](PROJECT.md) | What TeamSync is, its core value, constraints and key decisions |
| [REQUIREMENTS.md](REQUIREMENTS.md) | The requirements, with the phase that delivers each |
| [ROADMAP.md](ROADMAP.md) | Every phase, its goal and its status |
| [MILESTONES.md](MILESTONES.md) | What the v1.0 release shipped |
| [RETROSPECTIVE.md](RETROSPECTIVE.md) | What went well and what didn't, for the v1.0 milestone |
| [V2-FEATURE-BRIEF.md](V2-FEATURE-BRIEF.md), [V2-STATUS.md](V2-STATUS.md) | The v2 feature brief and its status dashboard |
| [E-10-memory-picker-SPEC.md](E-10-memory-picker-SPEC.md), [E-11-teamsync-cli-integration-SPEC.md](E-11-teamsync-cli-integration-SPEC.md), [GITHUB-APP-DEVICE-FLOW-SPEC.md](GITHUB-APP-DEVICE-FLOW-SPEC.md) | Scoping specs for the memory picker, the TeamSync CLI and the GitHub App device flow |
| [HOSTING-TIERS.md](HOSTING-TIERS.md), [SELF-HOSTING-PLAN.md](SELF-HOSTING-PLAN.md), [DEPLOY-CHECKLIST.md](DEPLOY-CHECKLIST.md) | The hosting options, the Docker Compose and PWA plan, and the pre-deploy checklist |
| [NAV-LATENCY-INVESTIGATION.md](NAV-LATENCY-INVESTIGATION.md), [WIKILINK-INVESTIGATION-2026-07-06.md](WIKILINK-INVESTIGATION-2026-07-06.md), [UAT-BUG-LOG-2026-05-22.md](UAT-BUG-LOG-2026-05-22.md) | Investigations into slow navigation and wikilinks, and a bug log from a user-acceptance session |
| [codebase/](codebase/) | Maps of the codebase: architecture, code quality and tech stack |
| [research/](research/) | The v2 scoping registry |
| [debug/](debug/) | Resolved debugging sessions: the symptoms, the hypotheses ruled out, the root cause and the fix |
| [todos/](todos/) | Captured follow-up work, pending and done |

---

[Showcase](../../README.md) › [TeamSync](../README.md) › **Planning**
