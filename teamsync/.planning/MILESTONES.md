# Milestones

## v1.0 — milestone (Shipped: 2026-05-21)

**Phases:** 9 | **Plans:** 78 (77 summarized, 1 deferred per C-04) | **Tasks:** 114
**Timeline:** 2026-03-12 → 2026-05-21 (~70 days)
**Code:** ~20,354 LOC TypeScript across 170 files (199 files changed, 32,526 insertions)
**Requirements:** 60/61 v1 requirements shipped (ACTV-05 deferred — see Known Gaps)
**Archives:** [v1.0-ROADMAP.md](milestones/v1.0-ROADMAP.md) · [v1.0-REQUIREMENTS.md](milestones/v1.0-REQUIREMENTS.md)

### Delivered

A self-hostable team productivity tool: every team member sees what everyone else shipped yesterday, across all projects, without anyone writing a status update. CRON nightly auto-detects code changes, AI generates progress synopses, heartbeat graphs and notification inbox surface activity, manual threads/replies/markdown/images keep non-code projects visible alongside filesystem ones, all running in a single docker-compose against MongoDB Atlas M0.

### Key Accomplishments

1. **Multi-user team productivity app** — Next.js 16 App Router + MongoDB Atlas M0 + 5 Mongoose models, JWT auth with self-registration/host-approval, status gating, token denylist
2. **Project directory + tag system** — Browse/search/filter, manual + auto + hybrid tracking modes, embedded tags with label lock-in, today-status, four-tier activity sort
3. **Threads + replies + markdown** — Manual progress threads, reply system with inline GridFS images, GFM rendering with `rehype-sanitize`, edit/soft-delete/pin, image lightbox with zoom+drag
4. **90-day heartbeat graph** — Composite intensity score (file changes + manual threads + replies), pure-SVG heatmap, per-card window-aware sparkline
5. **Notifications inbox** — 12 event types, mute lists, preference controls, partial TTL indexes, morning digest, `@username` mentions
6. **CRON automation + AI synopsis** — Nightly auto-detect (GitHub API or local diff), Anthropic-generated synopsis with graceful fallback when API unavailable, morning digest, reset-today
7. **Markdown project import** — Upload markdown context file → parser maps heading hierarchy to project fields → auto-fill modal
8. **Production self-hosting** — Multi-stage Docker build with standalone Next.js, first-run bootstrap endpoint, PWA service worker with offline fallback, install prompt, full SETUP.md

### Known Gaps (at close)

| Gap | Detail | Disposition |
|-----|--------|-------------|
| **ACTV-05** | "Auto-thread creation upserts `activity_logs` with file change data" — only requirement unchecked at close | Functionality landed in CRON auto-detect path; requirement-tracking marker not retroactively flipped. Verify wiring during v2.X QA wave. |
| `07-09-PLAN.md` no SUMMARY | Final cron-jobs sub-plan | C-04 deferral; revisit in v2.X QA wave |
| `08-04-PLAN.md` no SUMMARY | Final markdown-import sub-plan | C-04 deferral; revisit in v2.X QA wave |

### Deferred at Close

**24 items acknowledged and deferred** at v1.0 close on 2026-05-21 — full table in [STATE.md `## Deferred Items`](STATE.md). Categories: 3 stale debug sessions (fixes likely shipped), 1 stale UAT (0-pending), 2 verify-deferred (resolved in subsequent gap closure), 5 v2.X feature todos, 5 v2.X verify-deferrals (all C-04 locked), 4 v2.X polish todos, 1 v2.X misc, 3 triggered infra TODOs (Anthropic v2.1 dual-org, AWS root-email migrate, Route 53 cutover).

### Per-Plan One-Liners (Reference)

<details>
<summary>Click to expand all 77 plan summaries (raw extract from gsd-tools)</summary>

- Next.js 16 App Router scaffolded in code/ with mongoose, vitest configured with @/ alias, and three test scaffold files ready for Plans 02 and 03
- MongoDB connection singleton and all 5 Mongoose models (Account, Project, Update, ActivityLog, Notification) with complete production schemas, TypeScript Document types, and all 12 inline index declarations including 90-day TTL on Notification
- Bearer token withAuth HOF using Account.findOne().lean(), protected /api/health smoke-test, and seed script for team account provisioning
- MongoDB Project schema extended with contributors field, tags.ts and projects.ts lib layer implemented with full TDD, and 8 Wave 0 stub test files scaffolded for all Phase 2 API routes
- 5 Next.js route.ts files implementing full project CRUD + tag management, with 20 integration tests using MongoMemoryServer
- 3 Next.js route.ts files implementing GET all accounts, PATCH profile update, and PUT working_on_today, with 10 integration tests using MongoMemoryServer
- AppShell nav, project list with 3 view modes + filter panel, sparkline, and shareable project detail page using Next.js server components and Tailwind v4
- 5 client components: reusable TagChip pill, TagCombobox with create-new option, ConfirmDialog with focus trap, ProjectForm with tracking-mode auto-derivation, ProjectModal with archive confirmation
- Avatar component, /team page with today toggles and inline profile edit form, and ProjectsPageClient extracted client wrapper with New Project button, edit button, today toggle, and ?edit= deep-link support
- All 5 Phase 2 success criteria presented to human reviewer — 50/50 automated tests green, dev server running at http://localhost:3000 for end-to-end UI verification
- Three isolated one-file bug fixes: localStorage flash eliminated via lazy useState initializer, ?edit= URL cleaned up on modal close via router.replace, and active worker avatars fixed by reading account.working_on_today instead of project.active_workers
- Three-part bug fix making archived project filter work end-to-end: API no longer defaults to active-only, isEmpty uses total project count, and polling fetch carries no hardcoded status param.
- Deferred tag API strategy in ProjectForm (state-only handleAddTag/handleRemoveTag, diff-and-apply on submit) with onTagCreated callback chain propagating new tags to ProjectsPageClient immediately
- Tag filtering now supports AND/OR toggle — users can match projects with ANY selected tag (OR, default) or ALL selected tags (AND), with a visible match mode indicator in the active filters row
- Three Tailwind/JSX UX polish changes to TeamPage.tsx: current user row ring outline, enlarged color picker swatch with hint text, and today section redesigned as two distinct labeled rows (working on / available)
- Two-phase SSR localStorage pattern eliminates React hydration mismatch in view mode state; TeamPage now shows "All projects active today" placeholder when no available projects remain
- Replace inline worker avatar spans in ProjectCard/ProjectRow with the reusable Avatar component supporting both image and initials display, and document the TagCombobox session-scoped tag artifact
- ProjectForm edit branch now calls onSuccess with merged selectedTags so project cards reflect tag changes immediately without page refresh
- ProjectDetailClient client wrapper replaces static detail layout so Edit Project opens ProjectModal in-place on /projects/[id] without navigation
- Hard-delete API endpoint, DeleteProjectModal with contributor list, and delete buttons wired into all three project views (grid card, table row, detail page)
- Three UAT gaps closed in TeamPage: ring-2 white outline on current-user row, 40x40 site-styled color swatch replacing tiny native input, and today/available section labels with dimmed inline action annotations
- ActivityLog upsert extracted into recordManualActivity() shared lib, plus 6 it.todo() Wave 0 test scaffold files covering all Phase 3 API routes
- GET/POST thread list+create route and PATCH pin/unpin toggle, covering THRD-01/02/07/10 with withAuth, sort order, and recordManualActivity integration
- PATCH synopsis route with read-then-archive pattern, dot-notation authorship updates, and manual immutability enforcement for `authorship.origin`
- Reply add/edit/soft-delete routes and GridFS image upload/serve using stream pipeline safety, author-only guards, and positional operator with dual filter conditions
- GFM rendering with rehype-sanitize XSS protection and attachment: protocol resolver, plus thread creation modal following exact ProjectModal structural pattern
- ReplyComposer with paste-to-preview image handling and ReplyItem with author-only hover edit/delete using inline edit mode and ConfirmDialog dirty-state guard
- Human verification of 10 THRD requirements returned 6 approved and 5 gaps — markdown rendering, toast feedback on thread creation, paste-image rendering, pin sort-order/icon/feedback, and missing thread body display/edit all need gap-closure fixes
- Optional onShowToast prop threaded from ProjectDetailClient through ThreadList into ThreadModal — fires "Thread created" toast after successful POST
- Custom rehype-sanitize schema extends defaultSchema to allow `attachment:` in img src, enabling GFM markdown and inline attachment images to render correctly in reply and thread bodies
- Mongoose query-level `timestamps: false` on the pin PATCH route prevents `updated_at` mutation when toggling `is_pinned`, restoring correct sort-order after unpin (THRD-07 sub-issue 3)
- Pin toast feedback, outline/fill pin icon, thread body preview in collapsed card header, and inline body editing with dirty-state guard — all in ThreadCard and PATCH route
- Fixed three markdown pipeline gaps — h1-h6 Tailwind override rendering, `![](attachment:id)` syntax for pasted images, and Ctrl+B/Ctrl+U textarea keyboard shortcuts
- Thumbtack pin icon (circular head + diagonal shaft) and guaranteed body preview line-clamp via inline WebkitLineClamp style replacing purge-vulnerable Tailwind class
- DELETE route restricted to thread author + trash icon with ConfirmDialog guard that removes thread from ThreadList state via onDelete callback
- Always-rendered grid wrapper with grid-template-rows 0fr→1fr transition for thread expand/collapse (250ms ease-in-out), with overflow-hidden clipping; ConfirmDialog portaled modals remain outside
- Named test.todo() stubs for recalculateIntensity() and GET /api/projects/:id/activity created as Wave 0 baseline before any Phase 4 implementation
- Percentile-bucket intensity algorithm (0-4 scale) wired into both thread-create and reply-create paths via recalculateIntensity() + split reply_count counter in recordManualActivity()
- Account pinned_projects field, GET /api/projects/:id/activity with padded date array, and POST/DELETE pins toggle endpoints providing the data surface for heartbeat and sparkline UI
- MongoDB aggregation augmented with four-tier sort (new/active/dormant) and sparkline intensity array, eliminating N+1 activity fetches from the projects list
- Pure SVG heatmap HeartbeatGraph (week-column rect grid, 5-level intensity scale, window toggle) and replacement Sparkline (polyline line chart replacing bar chart) — both using inline style hex colors, no dynamic Tailwind
- Wired real activity data into ProjectCard (sparkline, banners, pin, today highlight), ProjectsPageClient (window toggle, sort selector, tier sort), and ProjectDetailClient (HeartbeatGraph with 90-day SSR activity fetch)
- thread_reply, thread_mention, and manual_thread_created notifications wired into their respective POST routes with fire-and-forget try/catch blocks
- project_added/project_removed notifications wired into PATCH /api/projects/:id with auto-follow, plus GET inbox and GET count routes backed by Notification model and denormalized unread_count
- Soft-dismiss TTL index + 4 notification mutation routes (mark-read, dismiss, mark-all-read, preferences PATCH with unfollow auto-dismiss) completing the full notification CRUD surface
- useNotifications hook for client-side polling and unread badge
- Phase 5 verification completed with six confirmed functional gaps; bell, profile dropdown, /inbox, /settings, and @mention autocomplete all require gap-closure work before phase can be marked done
- All five Phase 5 verification gaps resolved in two targeted file changes — root cause was a circular auth dependency in /api/health
- Five test files with 27 it.todo() stubs covering all Phase 6 auth routes and new JWT withAuth before any implementation ships
- JWT cookie auth with jose library, RevokedToken denylist, RequestLog TTL, and one-time DB migration script replacing the old shared-token approach
- Six httpOnly-cookie JWT auth routes — register/login/logout/me/host-info plus host-only account status PATCH — completing the full auth API surface
- Next.js edge middleware with jose JWT verification plus three standalone auth pages (login/register/pending) in an (auth) route group that suppresses the AppShell nav
- AppShell and settings page migrated from env-token /api/health pattern to cookie-based /api/auth/me, with logout button added and health route simplified to a ping
- Host-only Team Management section added to /settings — three-tab admin panel (Pending/Active/Suspended) with Approve, Deny, Suspend, and Reactivate actions calling PATCH /api/auth/accounts/:id/status
- Human-verified end-to-end auth flow — register, approve, login, logout, suspension, denial, and role gating across 10 test scenarios
- node-cron, @anthropic-ai/sdk, nodemailer installed; 7 Wave 0 it.todo test stubs created covering all CRON and digest requirements
- Extended Update schema with synopsis_fallback/last_synopsis_attempt_at fields and created Snapshot model with compound unique index for per-path per-day filesystem state persistence
- Three auto-detect job utilities: git log parser with Account email mapping, local filesystem snapshot diff, and Anthropic synopsis generation with graceful null fallback
- Nightly runAutoDetect() job with synopsis fallback + 30-second rate-limited POST /api/updates/[threadId]/regenerate-synopsis retry endpoint
- Morning digest (in-app + optional Nodemailer email), midnight working_on_today reset, and node-cron scheduler wiring all three jobs with validated env-var time configuration
- Custom Next.js server.ts that registers cron jobs at startup via tsx server.ts replacing next dev/start, with all 7 CRON+SMTP env vars documented in .env.example
- GET /api/digest route + real digest page showing yesterday's threads grouped by project with last-delivered and next-run-time metadata
- ThreadCard gains a visible "Retry synopsis generation" button for synopsis_fallback threads, with spinner, disabled state, and toast-based 429/503 error handling
- Pure markdown-to-project-fields parser with shared slugify utility, 38 Vitest tests all passing, zero regressions across full suite
- Static team documentation for the .md project-import format: canonical section aliases, tag/path formats, positional fallback, and full worked example
- Multi-stage Dockerfile with esbuild-compiled server.ts entrypoint, docker-compose.yml for single-command Atlas-connected self-hosting, and three-tiered .env.example replacing deprecated AUTH_TOKEN/SEED_ACCOUNTS
- First-boot host account creation via `runBootstrapIfNeeded()` using system_config flag guard — replicates migrate-auth.ts without process.exit, wired into server.ts startup chain
- @serwist/next service worker with offline fallback, App Router manifest, dark-themed offline.html, and valid 192/512px PNG icons enabling Chrome PWA installability
- Subtle nav install link via beforeinstallprompt with localStorage dismissal, plus a three-state Install App section on the Settings page
- User-facing SETUP.md at project root covering DB host first-time setup, team member join flow, daily docker-compose usage, PWA desktop install, offline behavior, and updating

</details>

---
