# TeamSync — v2 Feature Brief (Consolidated Ideas + Full Roadmap Context)

**Created:** 2026-07-03 · **Last updated:** 2026-07-10 · **Owner:** David
**Purpose:** the single master document consolidating every intended TeamSync feature/idea, classified against what is actually shipped, in flight, deferred, or explicitly cut — to aid the long-term addition of everything slated for v2.
**2026-07-07 update:** reconciled against the v2.0.3 + v2.0.4 ships (both now LIVE). Shipped E-items checked off (E-01/E-02/E-03/E-08/E-09); new deliverables added as A-07; new follow-ups logged (E-12/E-13/E-14); E-06 cache-warming Phase 1 in progress. Appendix live-tag bumped `v2.0.2`→`v2.0.4` and the old §B "v2.0.3 pipeline" collapsed into shipped.
**2026-07-10 update:** v2.0.5 SHIPPED LIVE 2026-07-09 — the locked milestone scope (ALL remaining §2 easy wins) is complete; E-04/E-06/E-07/E-10/E-11/E-12/E-13/E-14 checked off, E-05 now a partial (infra shipped, content authoring open). v2.0.6 refinement tranche built + pushed to `main` 2026-07-10 (NOT yet tagged — live app is still v2.0.5); new I-## rows added for its genuinely-new deliverables. Appendix live-tag bumped `v2.0.4`→`v2.0.5`.
**2026-07-10 (finalization) update:** v2.0.6 is now **code-complete + fully pushed to `main`**, awaiting only the user's visual-verify + the `v2.0.6` tag (the live app stays v2.0.5 until then). The finalization pass added memory-sync **automation** (export-nudge on a memory write + auto-pull at session start + background-registry auto-push) and configured + **user-authorized** the TeamSync CLI **GitHub App** device-flow login (I-41 broadened accordingly). Two **new in-progress** inbox/issue-creation refinements were scoped into this pass → **I-43/I-44** (homed as **E-15/E-16**).
**Sources:** user idea consolidation (2026-07-03) + full `.planning/` corpus sweep (PROJECT.md, ROADMAP.md, V2-STATUS.md, V2-SCOPING-REGISTRY.md, MILESTONES.md, all `.state/threads/`, all 39 pending todos, `TEAM-SYNC.md`).

**How to use this document**
- §1 — ideas that are already delivered (live in prod); nothing to build, sometimes a small residual.
- §2 — quick wins: small/medium lifts on existing foundations. Each is a checkbox; pick freely.
- §3 — buildout clusters that need their own phase (`/gsd:spec-phase` → `/gsd:discuss-phase` → `/gsd:plan-phase`). Grouped so related ideas ship together.
- §4 — ideas too thin to classify; each has the specific questions that unlock it.
- Appendix — the complete current-state inventory (all phases + in-flight + deferred + cut), so this document stands alone.
- Maintenance: when an item is promoted into a milestone, mark it here with the phase number. New ideas get an `I-##` row in §0 and a home in §1–§4.

**Decision log**
- **2026-07-03 — User-side Claude is the primary AI pathway for v2.** All AI interaction with TeamSync runs on each user's own Claude (packaged as `/teamsync:*` commands / CLI), treated as the lighter-weight solution to the Claude Console org-import issue — in force at least until that issue is resolved another way. Server-side Anthropic calls (Phase 7 synopsis, already a graceful no-op with no prod key) stay as legacy fallback; the dual-org unification todo drops to a watch item. → E-11 (now primary), B-03.
- **2026-07-03 — Binary tracking (OneDrive / MS Suite) stays out of v2; slated for v3.** The C-17 cut is affirmed; the idea is noted and scoped in B-05 for v3 planning. → B-05, F-05.
- **2026-07-06 — v2.0.3 + v2.0.4 shipped LIVE.** The entire former §B "v2.0.3 pipeline" (login first-click fix, repo-workbench reorg, nav-latency P0–P2) went live via the tag-push path, then a v2.0.4 quick-wins batch tagged live on App Runner (verified `/settings` = `VERSION v2.0.4`, health 200). Shipped E-items: **E-01, E-02, E-03, E-08, E-09** (see §2 checkboxes). New non-E deliverables → **A-07**. New follow-ups logged: **E-12** (CI lint+typecheck — `next lint` had silently never run, 103 latent issues → 0), **E-13** (inbox due-date inline-edit), **E-14** (card-level completion bars). **E-06** cache-warming Phase 1 in progress (2026-07-07).
- **2026-07-07 — v2.0.5 milestone scope LOCKED (user).** v2.0.5 = **complete ALL remaining §2 easy wins**. Priority order: **E-11 → E-10 → E-06**, then E-12 (recommended first as a foundation) / E-04 / E-07 / E-13 / E-14. **E-05 = infrastructure only** for v2.0.5 (the flow-chart/mermaid rendering capability + wiring) — the actual documents are a separate content track, NOT gating the tag. **E-11 and E-10 get a scope-first pass** (Socratic + ambiguity scoring → plan → execute) because both have undefined surface / open design decisions. **v2.0.6+ is reserved for bug fixes + feature refinement** (no new features). E-06 Phase 1 (staged) rides the batch and is perf-verified in one global manual sweep before the v2.0.5 tag.
- **2026-07-09 — v2.0.5 SHIPPED LIVE.** The locked milestone scope landed in full: tag `v2.0.5` deployed to App Runner and health-verified. **ALL remaining §2 easy wins are done** — **E-04, E-06, E-07, E-10, E-11, E-12, E-13, E-14** checked off (see §2). **E-05** ships as a partial: the rendering/module-content infrastructure landed per the scope lock; document authoring stays a separate open content track. E-10 provisioned the `example-org/claude-memory-registry` (GitHub App granted); E-11 packaged the `/teamsync:*` command suite (P1–P6 incl. server-side changelog ingestion + `/teamsync:setup`/`/teamsync:install` CLI bundle) as the PRIMARY v2 AI path, PAT live-verified and dogfooded. The MCP-functional global sweep fixed 2 bugs (P5 GitHub-import dropped changelog settings; an E-10 registry 404 was returning 500 instead of the designed 502). **The milestone's easy-win scope is now closed.**
- **2026-07-10 — v2.0.6 refinement tranche BUILT + pushed to `main`** (NOT yet tagged — live app is still v2.0.5). This is the reserved **"bug fixes + refinement only"** bucket (no new features). Built this tranche (code-complete, pushed, awaiting visual verify + tag): 5 visual refinements from the v2.0.5 sweep (completion-bar neutral-until-100%/green-at-100%, 100%-confetti burst, avatar/em-dash alignment + reverse exit-morph on un-mark, current-changelog-version in the detail header), an SW update-progress gauge, **ID-based memory sub-tags** (`subtags.json` manifest + 47-memory backfill — closes the deferred E-10 tags-schema backfill), an offline **GitHub-App device-flow auth** module for the `/teamsync:*` CLI (SPEC: `.planning/GITHUB-APP-DEVICE-FLOW-SPEC.md`), `/teamsync:session-handoff` memory-publish, a project **Changelogs tab**, and 2 bug fixes (changelog derivation now reads `'local'` project paths too; MarkdownRenderer nested lists fixed to `list-outside pl-5`). New deliverables logged as **I-38–I-42**.
- **2026-07-10 — v2.0.6 FINALIZATION pass (code-complete + fully pushed; awaiting visual-verify + tag).** Still the **"bug fixes + refinement only"** bucket. Landed: memory-sync **automation** (PostToolUse export-nudge on a memory-file write + SessionStart auto-pull of newer registry memories + a background-registry auto-push hook — import stays a manual choice), configured + **user-authorized** the TeamSync CLI **GitHub App** device-flow login (registered `client_id` slotted in; `setup.cjs authorize`/`verify` green), a live-DB **local-path cleanup** on the team-sync project (dead `type:'local'` paths that can't resolve on App Runner), and `/teamsync:*` command-name namespacing across the registry + vendored docs. This **broadens I-41** to the full memory-automation suite. Two **new in-progress** inbox/issue-creation refinements were scoped into this pass — **I-43** (Create-Issue assignee selector sourced from the team roster) and **I-44** (readable time-estimate + unit in the generated issue body) — homed as **E-15/E-16** (§2). v2.0.6 is now fully pushed; the only remaining gates are the user's visual verify + the `v2.0.6` tag.

---

## §0 Idea index (traceability)

Every idea from the 2026-07-03 consolidation, in paste order. Verdict points to the section that owns it.

| ID | Idea (short) | Origin | Verdict |
|----|--------------|--------|---------|
| I-01 | AI calls run on user's Claude via `/teamsync:*` commands (not Console API) | AI | ✅ E-11 (v2.0.5) — **primary v2 AI path** + 🔴 B-03 (full loop) |
| I-02 | `?error=session_expired&return_to=…` — show vs auto-route to /login | FIXES | ✅ E-03 (v2.0.4) |
| I-03 | Table view "active" icon animation (dash fades in user color → opens to circle) | FIXES | ✅ E-04 (v2.0.5) |
| I-04 | View preference (grid/table/list) not persisted on return | FIXES | ✅ E-02 (v2.0.4) |
| I-05 | Guides section: SOPs + org chart / problem-routing flow chart | GUIDES | ✅ A-01 (infra) + ~ E-05 (infra v2.0.5; content open) |
| I-06 | Outreach flesh-out: contact book, action plan, network/last-contacted/stage, auto next-action items | OUTREACH | 🔴 B-01 |
| I-07 | Sales platform (client bdays, contract renewals, etc.) | SALES | 🔴 B-01 + ❓ F-06 |
| I-08 | MEMORY.md builder with a library of memory files | MISC | ✅ E-10 (v2.0.5) |
| I-09 | Version number in settings | MISC | ✅ E-01 (v2.0.4) |
| I-10 | Cache/preload likely-to-open projects; modifiable trigger list | MISC | ✅ E-06 (v2.0.5, Phase 1; Phase 2 trigger-list UI queued) |
| I-11 | Docs viewer: X button to close open file + direct edits | MISC | ✅ A-05 |
| I-12 | Ensure formatting works with default GSD structure (23-street/team-sync reference) | MISC | ✅ E-07 (v2.0.5) |
| I-13 | Live-preview markdown editing (rendered until line is clicked) | MISC | 🔴 B-04 |
| I-14 | Project/subtask creation flow with profiles — "Project Builder" UI | MISC | 🔴 B-02 |
| I-15 | GitHub-app member permission; accounts 1:1 with example-org org; login-only, no signup | MISC | ✅ A-02 (core) + ❓ F-04 (delta) |
| I-16 | More presets/templates (frontend+backend split, CRA-esque clone-and-go stacks) | MISC | 🔴 B-02 |
| I-17 | Claude auto-scaffolds new projects from these presets ("make a website") | MISC | 🔴 B-03 |
| I-18 | TeamSync CLI (CLI-Anything?), preset-repo cloning, Claude Code integration | MISC | 🔴 B-03 |
| I-19 | Module/dashboard addition "like Zoho" | GENERAL | ❓ F-01 |
| I-20 | Markdown file library | GENERAL | ❓ F-03 (likely ✅ via Resources module) |
| I-21 | Obsidian integration | GENERAL | ✅ A-06 (partial) + 🔴 B-06 + ❓ F-07 |
| I-22 | Split uploads to GitHub / OneDrive | GENERAL | 🔴 B-05 — **v3, out of v2** + ❓ F-05 |
| I-23 | Claude MEMORY.md files per user, global download | DAVID | ~ E-05 (infra v2.0.5) + ✅ E-10 (v2.0.5) |
| I-24 | Per-project per-user task inbox: due dates, context ("@teammate, risk models 5/20") | DAVID | ✅ A-03 (core) + ✅ E-08 (v2.0.4) |
| I-25 | Web of all related contacts (look into existing services) | TEAMMATE | 🔴 B-01 + ❓ F-09 (research spike) |
| I-26 | CRM for contacts (VCs/leads) + Customers (past/present/future) | TEAMMATE | 🔴 B-01 |
| I-27 | Advertisement data parser | TEAMMATE | ❓ F-02 |
| I-28 | Keep everything in OneDrive / connect to Obsidian | TEAMMATE | 🔴 B-05 — **v3, out of v2** + ❓ F-05 |
| I-29 | Per-project inbox: briefs/context/due dates; Claude-ready context; @/assign; structured fields | INBOX | ✅ A-03 (core) + ✅ E-08 (v2.0.4) + 🔴 B-03 (Claude loop) |
| I-30 | Pluggable modules/tabs, left navbar; Guides + Resources starter modules | MODULES | ✅ A-01 |
| I-31 | Folder-based project storage; preset profiles (coding/outreach/MS-suite); example tree | STORAGE | ✅ A-04 (core) + ❓ F-08 + 🔴 B-05 (MS-suite → v3) |
| I-32 | Project completion progress bar (at-a-glance metrics) | STORAGE | ✅ E-09 (v2.0.4, detail header) + ✅ E-14 (v2.0.5, cards) |

**New ideas added post-2026-07-03** (per the maintenance rule — I-## row + a home in §1–§4):

| ID | Idea (short) | Origin | Verdict |
|----|--------------|--------|---------|
| I-33 | Slug project URLs (`/projects/23-street`) + `?tab=` deep-link persistence | v2.0.4 batch | ✅ A-07 (v2.0.4) |
| I-34 | Repo workbench tab UX: nested new-file, drag-reorder, right-click menu, '+' picker | v2.0.4 batch | ✅ A-07 (v2.0.4) |
| I-35 | CI that runs lint + typecheck on push/PR (`next lint` had silently never run) | v2.0.4 aftermath | ✅ E-12 (v2.0.5) |
| I-36 | Inbox due-date inline edit | E-08 delta | ✅ E-13 (v2.0.5) |
| I-37 | Card-level completion bars | E-09 delta | ✅ E-14 (v2.0.5) |
| I-38 | SW update-progress gauge (staged service-worker update lifecycle bar) | v2.0.6 tranche | ✅ v2.0.6 (built) |
| I-39 | ID-based memory sub-tag taxonomy (`subtags.json` manifest + backfill + picker resolution + validation hook) | E-10 delta | ✅ v2.0.6 (built) — closes deferred E-10 tags-schema backfill |
| I-40 | Offline GitHub-App device-flow auth for the `/teamsync:*` CLI (dep-free, dual-path with legacy PAT fallback) | E-11 delta | ✅ v2.0.6 (built) — operator-gated on registering the App |
| I-41 | Memory-sync automation — `/teamsync:session-handoff` memory-publish + export-nudge on write + auto-pull at session start + background-registry auto-push (import stays manual) | E-11 delta | ✅ v2.0.6 (built) |
| I-42 | Project Changelogs tab (renders `.teamsync/changelog/` buckets newest-first; local-first + GitHub fallback) | E-11 delta | ✅ v2.0.6 (built) |
| I-43 | Create-Issue **assignee selector** — the modal's Assignees field becomes a roster-sourced dropdown/autofill (not free-text) | v2.0.6 finalization | 🔨 E-15 (in progress — v2.0.6 finalization) |
| I-44 | **Readable time estimate** in the generated issue body — estimate + unit in human-readable form (e.g. "2–3 hours"), not a bare number | v2.0.6 finalization | 🔨 E-16 (in progress — v2.0.6 finalization) |

---

## §1 ✅ Already achieved

These ideas are delivered and live in production (v2.0.5). Several were built almost exactly as described.

### A-01 — Pluggable module tabs + left navbar + Guides/Resources (I-30, I-05 infra)
**Phase 18 shipped exactly this design:** YAML `module.yml` manifests (zod-validated), a permission-scope registry with OAuth-style consent UX (6 scopes), account-scoped installs with lazy fetch+cache, and module entries added to the AppShell **left navbar**. The two starter modules the idea calls for — **Guides** and **Resources** — exist as default modules served from the `example-org/teamsync-modules` repo (`guides/` + `resources/`). A "share publicly" flow (user content → inbox item to host → accept/deny) also shipped.
**Residual:** the module *content* is thin — see E-05. Runtime marketplace/discovery UI is deferred to v2.X (OQ-09, Appendix D).

### A-02 — GitHub-only login, 1:1 with the example-org org (I-15 core)
**Phase 10 is this model:** GitHub OAuth is the *only* sign-in (no password mode, no signup form), an org-gate requires `example-org` membership (outsiders → `/login/denied`), tokens are encrypted at rest, and a single GitHub App handles both user auth and server-to-server.
**Residual (❓ F-04):** first sign-ins still land on `/pending` until the host approves — decide whether org membership should auto-approve. "Additional permission for Members in the GitHub app" needs a concrete permission named before it's actionable.

### A-03 — Per-project task inbox with assignment + context (I-24, I-29 core)
**Phase 17 built the inbox on GitHub Issues:** project-scoped INBOX tab, create-issue from TeamSync, cross-project "My Inbox" (`assignee:@me`), assignees, labels, **`context_files` frontmatter** (the "task-a-primer.md, task-a-context.md" field in the I-29 example — including `[[wikilink]]` syntax via Phase 19), 3-tier time estimates with sub-issue rollup, and notification polling with badge. @mentions + targeted notifications shipped in Phase 5. The I-29 structured-fields example (location/message/body-path/context) maps onto what exists today.
**Residuals:** inbox **due dates** shipped (✅ E-08 create/edit v2.0.4 + ✅ E-13 inline v2.0.5); two **create-issue refinements** are in progress in the v2.0.6 finalization pass — a roster-sourced assignee selector (🔨 E-15) and a readable time-estimate in the generated body (🔨 E-16); the "import into Claude with context preloaded" loop stays 🔴 B-03.

### A-04 — Folder-based project storage with preset profiles (I-31 core)
**Phases 11 + 16 made the linked GitHub repo exactly the "single main folder that shapes the project page":** top-level folders auto-detect into sections, `.team-sync.yml` allows custom structures (sections/classification/ignore), and profile presets exist for **Coding and Outreach** with zero-config rendering. The example tree in the idea (`Stack/`, `Activity Logs/`, `Todo Tasks/`) renders today under these conventions. Import-from-GitHub (Phase 16) is the "single upload."
**Residuals:** a non-GitHub folder/ZIP upload path (❓ F-08 — this was the C-16 "read-cache fallback" cut); the **MS Suite profile** for binary files was explicitly locked out of v2 as C-17 (🔴 B-05); the progress bar is 🟢 E-09.

### A-05 — Docs viewer: closeable files + direct edits (I-11)
The **repo workbench reorg** (`a975952`, shipped live in v2.0.3) rebuilt the viewer as a VSCode-style workbench: left file tree + right content pane, README open by default, and **closeable tabs with an X** — the requested close affordance. Direct edits already exist via the Phase 12 write path (in-app CodeMirror editor, commit+push, auto-merge on conflict, rename/delete/new-file).
**Residual (mostly resolved):** the previously-omitted tab features — drag-reorder, right-click context menu, '+' file picker, per-folder nested new-file (with live subpath/traversal guards) — all **shipped in v2.0.4** (→ A-07). The edit entry-point was verified reachable in the 2026-07-06 visual sweep. Only **tab pinning** remains unshipped (minor).

### A-06 — Obsidian integration, first tranche (I-21 partial)
**Phase 19 shipped** `[[wikilink]]` parsing/rendering (code-fence-safe, alias/heading forms), a backlink index with "Linked from N" panels, dual-syntax `context_files`, and `.obsidian/` handling with a per-project commit-mode toggle. The wikilink index builds non-blocking with a progress bar and a parallelized builder (proven on 23-street's 866 files).
**Residual:** the rest of Obsidian parity (callouts, block refs `^id`, `==highlights==`, `![[embeds]]`, dataview) is already scheduled as the v2.2 C-40 cluster (🔴 B-06); "integration" beyond rendering needs definition (❓ F-07).
**Update 2026-07-06:** wikilink rendering was found totally broken in prod (a pre-existing Phase-19 bug — `remarkWikilink` registered as the transformer instead of a `[plugin, opts]` tuple, so `[[links]]` rendered literal) and **fixed live in v2.0.3** with a real-pipeline regression suite. Explorer expand/collapse-all + in-app wikilink navigation (a v2.2 deep-link) were also **pulled forward and shipped**. → A-07.

---

### A-07 — v2.0.3 + v2.0.4 ships: URL/tab UX + workbench polish + sweep fixes (I-33, I-34)

**Shipped live 2026-07-03 (v2.0.3) and 2026-07-06 (v2.0.4).** Beyond the E-items checked off in §2, these landed:
- **Slug project URLs** (I-33) — `/projects/23-street` via a sparse-unique slug field, freeze-on-create hook, id-or-slug resolver, and canonical redirect; backward-compatible with existing `_id` URLs. **Operator residual:** the slug Atlas **backfill script is staged but NOT run** (it writes shared Atlas — operator gate).
- **`?tab=` deep-link persistence** (I-33) — tab selection survives refresh via `history.replaceState` (no RSC refetch); fixes the REPO-tab refresh bounce-to-TASKS.
- **Repo workbench tab UX** (I-34, resolves the A-05 residual) — per-folder nested new-file with **live** subpath/traversal guards, native tab drag-reorder, right-click context menu, '+' file picker.
- **Sweep/bug fixes:** total wikilink-render breakage fixed (see A-06); heatmap label gap; explorer expand/collapse-all + in-app wikilink nav; inbox list-cache eventual-consistency gap (GitHub list-lag → don't-cache-empty + optimistic insert); a slug-page `CastError` regression (detail-page data fns were handed the slug not the `_id`); view-mode-lost-on-client-nav (cookie reconcile on mount).
- **Lint debt cleared:** `next lint` had silently **never run** (ESLint misconfigured) — 103 latent issues surfaced → **0 errors**. Guard against recurrence with **E-12**.

---

## §2 🟢 Easily achievable

Small-to-medium lifts on existing foundations. Roughly ordered smallest-first.

> **🎯 v2.0.5 milestone — COMPLETE + SHIPPED LIVE 2026-07-09 (tag `v2.0.5`).** The locked scope (finish every open item in this section) landed in full: **E-04, E-06, E-07, E-10, E-11, E-12, E-13, E-14 all shipped**; **E-05** ships as a partial (infrastructure done, document authoring open on a separate content track, per the scope lock). Global manual-verify sweep passed (fixed 2 bugs — see the 2026-07-09 decision-log entry), tag pushed, App Runner health-verified. **v2.0.6+ = bug fixes + refinement only** (v2.0.6 tranche + finalization pass are code-complete + fully pushed 2026-07-10, awaiting visual verify + tag). The v2.0.5 easy-win scope (**E-01–E-14**) is closed; two new inbox/issue-creation refinements (**E-15/E-16**) were scoped into the v2.0.6 finalization pass and are **in progress**.

- [x] **E-01 — Version number in settings** (I-09). ✅ **SHIPPED v2.0.4** (git tag/SHA build-arg → env → `/settings`; wired into `deploy.yml`; verified live = `VERSION v2.0.4`). Surface the deployed tag (e.g. `v2.0.2`) in `/settings`. Inject the git tag/SHA at build time (Docker build arg → env → settings UI). Trivial; also useful for support ("what build are you on?").
- [x] **E-02 — View-preference persistence** (I-04). ✅ **SHIPPED v2.0.4** — grid/table/list persisted on the Account doc; the navigate-away-and-back path fixed via cookie reconcile on mount (the client Router-Cache loss found in the 2026-07-06 sweep). Cookie-based persistence exists (Phase 2, two-phase SSR pattern) but doesn't survive the navigate-away-and-back path the idea describes. Already queued as `todos/pending/todo-view-mode-db-persistence.md` (store grid/table/list on the Account doc). Do the DB persistence and fix the nav path in one pass.
- [x] **E-03 — `session_expired` URL-param UX** (I-02). ✅ **SHIPPED v2.0.4** — explanatory session-expired banner on /login; `return_to` preserved; landed after v2.0.3 as planned. Decide: show an explanatory banner on /login vs auto-route silently. Note `return_to` is load-bearing (post-login redirect target) — keep it functional either way. Touches the nav-latency P1c change (session_expired redirect moved server→client, staged for v2.0.3), so land this *after* v2.0.3.
- [x] **E-04 — Table-view "active" icon animation** (I-03). ✅ **SHIPPED v2.0.5** — dash→circle morph in the user's color (CSS transitions, no framer-motion). Dash fades in using the user's color, then morphs open into the circle. Pure presentation on the existing table view; prefer CSS transitions over framer-motion (the 117KB framer-motion chunk is already on the perf-diet list, todo `2026-07-02-perf-leftovers-small.md`).
- [~] **E-05 — Populate Guides + Resources module content** (I-05, I-23 "global download", I-30 content). ~ **INFRA SHIPPED v2.0.5; content authoring open** — the rendering/module-content capability landed per the scope lock; the actual documents remain a separate content track (not tag-gating). The Phase 18 modules render whatever is in `example-org/teamsync-modules`. Author: SOPs (deck-modification etc.), the org chart / problem-routing flow chart, Claude Skills installation/setup/usage guides, and the master `.claude` + memory folder + CLAUDE.md download pack. Content authoring, not feature work. *Small spike:* flow-chart rendering — check whether a mermaid plugin is wanted for the org chart or whether structured markdown suffices.
  **v2.0.5 = INFRASTRUCTURE ONLY** (per the 2026-07-07 scope lock): build the rendering capability the content will need (resolve the flow-chart/mermaid-vs-structured-markdown decision + any module-content wiring), but do NOT author the actual documents — those ship on a separate content track (v2.0.6+ / parallel), and do not gate the v2.0.5 tag.
- [x] **E-06 — Project preload / cache warming** (I-10). ✅ **SHIPPED v2.0.5** (Phase 1) — warmer lib + login/`/projects` triggers + RepoCache TTL bump. Phase 2 (settings filter UI / modifiable trigger list) still deferred. Already fully spec'd as `todos/pending/2026-07-02-project-preload-cache-warming.md`: server-side `project-warmer.ts` warms RepoCache + InboxCache on login and `/projects` visit (cold detail page ~1.7–1.9s vs 6–15ms warm); its Phase 2 is exactly the requested **modifiable trigger list** (settings filter: contributor / following / active-today). Orthogonal to Tier-2 CloudFront.
- [x] **E-07 — GSD-structure rendering compat** (I-12). ✅ **SHIPPED v2.0.5** — section auto-detect + default `ignore[]` audited against 23-street/team-sync, plus a +GSD/yml merge. Audit how a default GSD `.planning/` tree renders (use 23-street and team-sync as references); fix section auto-detection / default `ignore[]` gaps found. Define acceptance first: "23-street + team-sync repos render cleanly with zero manual yml." Overlaps todo `2026-05-26-v21-file-visibility-feature-tests.md` (default `ignore[]` in `generateYml.ts`).
- [x] **E-08 — Inbox due dates** (I-24/I-29 delta). ✅ **SHIPPED v2.0.4** — `due_date` frontmatter on create/edit + display/overdue badge/sort/filter; Playwright-verified live (Overdue renders). Inline-edit of the due date on a row → **E-13**. Add a `due_date` frontmatter field to inbox items (GitHub Issues have no native due date) + display on inbox rows and the TIMELINE tab + optional sort/filter. Builds directly on the Phase 17 frontmatter + Phase 20 timeline machinery.
- [x] **E-09 — Project completion progress bar** (I-32). ✅ **SHIPPED v2.0.4** on the detail header (leaf-only count — the 2026-07-06 sweep fixed it counting the section header, making 100% unreachable — plus live optimistic updates via `onTodosChange`). **Card-level bars → E-14** (shipped v2.0.5). Derive percent from closed-vs-open inbox items and/or estimate rollups (Phase 17 `sumChildren` + Phase 20 aggregates already compute the inputs). Render on project cards + detail header.
- [x] **E-10 — Memory picker UI / "MEMORY.md builder"** (I-08, I-23). ✅ **SHIPPED v2.0.5** — a `/memory` page lists 39 globals + 23-street/team-sync presets, composes a pack, and emits the `/teamsync:import-memory` command; the `example-org/claude-memory-registry` was provisioned + the GitHub App granted. (The tags-schema backfill deferred here later landed in v2.0.6 — see I-39.) The memory-sync backend is done: central registry, `/teamsync:import-memory|update-memory|export-memory`, per-repo presets, drift-poll hooks; team-sync + 23-street are managed consumers. The remaining piece — and this idea — is **the picker**: a VanillaTweaks-style TeamSync UI to browse the memory library and compose a custom pack per user/repo. SPEC exists; §11 has two open decisions (concurrent-edit conflict UX, provisional-ID scheme). Largest item in this section, but fully designed.
- [x] **E-11 — Package TeamSync AI ops as `/teamsync:*` commands** (I-01, packaging half). ✅ **SHIPPED v2.0.5** — the `/teamsync:*` suite P1–P6 (incl. server-side changelog ingestion + a per-project changelog-versioning setting + `/teamsync:status`), plus the CLI bundle `/teamsync:setup` (guided PAT) + `/teamsync:install` (one-command self-install). PAT live-verified and dogfooded (committed `.teamsync/changelog/v2.0.5.md` + `.teamsync/status.json`). This is the PRIMARY v2 AI path. **DECIDED 2026-07-03: this is the PRIMARY way AI interacts with TeamSync for v2** — the lighter-weight solution to the Anthropic Console org-import blocker (`ANTHROPIC_API_KEY` absent in prod), in force at least until that issue is resolved another way. Precedent exists (the three memory-sync commands). Package e.g. synopsis regeneration, digest drafting, and inbox-task pickup as commands the user runs on *their* Claude; the write-back path uses the existing API/write path. The dual-org investigation todo (`2026-05-20-anthropic-teams-console-unification.md`) drops to a watch item — do not chase a Console key for v2. Full agent-integration surface → B-03.

**New items added 2026-07-06/07:**

- [x] **E-12 — CI lint + typecheck workflow** (I-35). ✅ **SHIPPED v2.0.5** — GitHub Actions: `install --frozen-lockfile` → lint → `tsc` → test. (A pre-existing latent `Account.github_id` sparse-unique bug surfaced in CI and was fixed.) Add a GitHub Actions workflow running `pnpm install --frozen-lockfile` → `pnpm lint` (0 errors) → `tsc --noEmit` → `pnpm test:run` on push/PR. **Why now:** the v2.0.4 batch discovered `next lint` had silently *never run* (ESLint misconfigured; 103 latent issues). A CI gate stops that from recurring. Respect the pnpm/supply-chain rules in the workflow. Small.
- [x] **E-13 — Inbox due-date inline edit** (I-36, E-08 delta). ✅ **SHIPPED v2.0.5** — date picker directly on the inbox row. E-08 shipped `due_date` create/edit via the item editor; this adds editing the due date directly on an inbox row / timeline row (date picker on the row, no full-edit round-trip). Builds on the Phase 17 frontmatter write path. Small.
- [x] **E-14 — Card-level completion bars** (I-37, E-09 delta). ✅ **SHIPPED v2.0.5** — leaf-only percent on the project cards. E-09 shipped the completion bar on the detail header; extend the same leaf-only percent to the project *cards* on `/projects` (grid + list). The inputs are already computed. Watch payload cost on the cards list. Small.

**New items added 2026-07-10 (v2.0.6 finalization pass — IN PROGRESS, not the v2.0.5 easy-win scope):**

- [ ] **E-15 — Create-Issue assignee selector** (I-43, A-03 delta). 🔨 **IN PROGRESS — v2.0.6 finalization.** The Create Issue modal's **Assignees** field becomes a roster-sourced dropdown / autofill selector (pick from the example-org member roster) instead of free-text typing — removing typo'd / unassignable handles. Builds on the Phase 17 create-issue path + the existing org roster. Small.
- [ ] **E-16 — Readable time estimate in the generated issue body** (I-44, A-03 delta). 🔨 **IN PROGRESS — v2.0.6 finalization.** When an issue is created with a time estimate, the generated issue **body** surfaces the estimate with its unit in human-readable form (e.g. "2–3 hours") rather than only a bare number. Builds on the Phase 17 3-tier EstimatePicker / estimate frontmatter. Small.

---

## §3 🔴 Dedicated buildout required

Each cluster deserves its own spec/discuss/plan cycle. Related pasted ideas are grouped to ship together.

### B-01 — CRM / Outreach suite (I-06, I-07, I-25, I-26)
The largest genuinely-new buildout. One coherent product area spanning:
- **Contact book** — connections/network, last-contacted-at, conversation stage (I-06)
- **Pipeline/action plan** — "investor reached out to → …" stage tracking (I-06)
- **Auto next-action items** — parse notes like "person A says: contact person B about XYZ" into todo/inbox tasks (I-06; AI-assisted → depends on B-03 or server-side AI)
- **Customers/sales data** — clients, birthdays, contract renewals (I-07; scope ❓ F-06)
- **Relationship web/graph** — visual web of related contacts (I-25; adjacent to the deferred v2.2 Graph view C-41; research existing services first, ❓ F-09)

**Foundation already in place:** Outreach classification profile with `ContactsGrid`, `InteractionsTimeline`, `NotesList` (Phase 11); outreach frontmatter conventions with deviation detection (parallelized in nav-latency P2); free-form classification (Phase 16). Markdown-files-in-repo remains the storage model unless this phase decides otherwise.
**Stakeholder:** the owner. **Recommend:** `/gsd:spec-phase` with the owner's input; decide module-vs-core early (the Phase 18 module framework is a candidate host).

### B-02 — Project Builder + template library (I-14, I-16)
A creation wizard: pick a preset profile → customize folders/files → TeamSync creates the repo. Today's flow only *imports existing* repos (Phase 16); creation-from-template doesn't exist.
**Foundation:** Phase 18's canonical-repo seed already creates empty-repo first commits via App identity; Phase 16 auto-generates `.team-sync.yml`; conventions presets define structures. Templates (frontend+backend split, CRA-esque stacks) could live in `teamsync-modules` or a dedicated templates repo.
**Note:** template *content* authoring is easy once the builder exists; the buildout is the wizard + repo-scaffolding write path.

### B-03 — Claude integration layer (I-01 full, I-17, I-18, I-29 "import into Claude")
The unifying theme of several ideas: Claude (Code) as a first-class TeamSync client.
- **TeamSync CLI / API for agents** — read/update projects, pull inbox tasks with context (foundation: todo `2026-03-16-backend-query-endpoints-for-mongodb-record-access.md` is exactly the API layer)
- **Task pickup with preloaded context** — inbox item → Claude session with `context_files` ingested (the deferred C-25 "AI-generated context primer" and the v2.2 "direct Claude API invocation from inbox" are the in-app versions of this)
- **Auto-scaffold from presets** — "make a website" → Claude pulls the B-02 template and scaffolds (I-17)
- **Preset-repo cloning to disk** when starting new projects (I-18)

**Architecture decision (I-01) — DECIDED 2026-07-03:** AI runs on the *user's* Claude (commands/CLI), not the server-side Console API. This is the primary v2 AI pathway, at least until the Console org issue is resolved another way; it sidesteps the org-import blocker and shifts cost/auth to each user's own Claude. Server-side Anthropic calls (Phase 7 synopsis, graceful no-op today) stay as legacy fallback only. Todo `2026-05-20-anthropic-teams-console-unification.md` is superseded → watch item. Everything in this cluster should be designed user-side-Claude-first.
**Supply-chain note:** CLI-Anything (github.com/HKUDS/CLI-Anything) is an external dependency — vet it and respect the 7-day `minimumReleaseAge` cooldown before any install; a thin in-house CLI over the REST endpoints may be simpler.

### B-04 — Live-preview markdown editing (I-13)
Obsidian-style: lines render as formatted markdown until clicked, then reveal raw source for editing. This is CodeMirror 6 decoration/widget work (HyperMD-class) — a real editor project, not a tweak.
**Foundation:** CM6 is already the universal substrate (read views, inline editors, write path), so this lands everywhere at once when built. Pairs naturally with B-06 (Obsidian parity) and the existing todo `2026-07-01-redesign-repo-file-viewer.md` (rendered-with-raw-toggle is that todo's cheaper interim answer).

### B-05 — OneDrive / MS Suite / binary-file tracking (I-22, I-28, I-31 MS-suite profile) — **v3, out of v2**
**DECIDED 2026-07-03: stays out of v2 — noted and slated for v3.** This affirms the original C-17 cut (MS Suite binary tracking, with S3/OneDrive/Git-LFS as candidate mechanisms). Scope when v3 planning picks it up: storage-backend abstraction (GitHub stays canonical for text; OneDrive/S3 for binaries), change-noting for `.pptx/.xlsx/.docx` (which can't diff), and the "MS Suite" classification profile from I-31.
**Needs ❓ F-05 answered before v3 planning** (what actually splits where, and for whom).

### B-06 — Obsidian parity, second tranche (I-21 remainder)
Already on the v2.2 deferred list (C-40): callouts `> [!note]`, block refs `^block-id`, highlights `==text==`, embeds `![[file]]`, dataview; plus frontmatter aliases for wikilink resolution (OQ-15) and the Graph view (C-41). This cluster is pre-scoped — it needs scheduling, not re-discovery. Any integration *beyond* rendering parity needs ❓ F-07.

---

## §4 ❓ Needs fleshing out

Too thin to classify. Each lists the questions that unlock it.

- [ ] **F-01 — "Module/dashboard addition like Zoho"** (I-19). Which Zoho capability is the reference — a widget dashboard home page? per-user configurable panels? an app launcher? Name 2–3 concrete widgets/views and it becomes classifiable (likely a B-cluster or an E-item on the module framework).
- [ ] **F-02 — Advertisement data parser** (I-27, the owner). What source (Meta/Google/TikTok exports? CSV? API?), what output (dashboard? markdown reports into a project?), who consumes it, how often? As written it could be anything from a script to a module.
- [ ] **F-03 — "Markdown file library"** (I-20). The Phase 18 Resources module already serves a shared markdown library. Is this idea (a) that — then it's ✅/E-05 content; (b) a personal per-user library; or (c) a cross-project search/browse of all md files? 
- [ ] **F-04 — GitHub App "additional permission for Members"** (I-15 delta). Which GitHub permission, enabling which workflow? Separately: should example-org org membership auto-approve accounts (removing the host-approval `/pending` step)? That's a one-line policy change once decided.
- [ ] **F-05 — "Split uploads to GitHub / OneDrive"** (I-22, I-28). What content goes to OneDrive — binaries only? everything mirrored? Who reads it back, and does TeamSync render from OneDrive or just link out? Gate for B-05 — **not urgent: B-05 is decided out of v2 (→ v3), so answer this when v3 planning starts.**
- [ ] **F-06 — Sales platform scope** (I-07). Standalone module vs extension of the B-01 CRM? What entities (clients, contracts, renewal dates, birthdays) and what's the source of truth — markdown files in an outreach-profile repo (consistent with everything else) or a database?
- [ ] **F-07 — Obsidian "integration" beyond rendering** (I-21). Is the goal (a) render parity (→ B-06, pre-scoped), (b) open-in-Obsidian deep links, (c) vault sync? `.obsidian/` config handling already ships.
- [ ] **F-08 — "Single upload shapes the project page"** (I-31). Is linking a GitHub repo (today's model) sufficient, or is a non-GitHub folder/ZIP upload wanted? The latter reopens the C-16 "read-cache fallback for non-GitHub users" cut and is a real buildout.
- [ ] **F-09 — Relationship-web research spike** (I-25). "Look into existing services" — define candidates (Clay, Affinity, folk, LinkedIn export?) and the decision criteria (buy/integrate/build). Output feeds B-01.

---

## Appendix — Complete current-state inventory (updated 2026-07-10)

### A. Live in production (tag `v2.0.5` on https://teamsync.example.com)

**v1.0 — Phases 1–9 (shipped 2026-05-21):**
- **P1 Foundation** — Next.js 16 App Router in `code/`; 5 Mongoose models (Account, Project, Update, ActivityLog, Notification); Mongo singleton + 12 indexes.
- **P2 Projects & Tags** — directory with browse/search/filter; grid/table/list views (cookie-persisted); project CRUD + delete modal; slug-normalized tag system with AND/OR filtering; tracking modes (manual/auto/hybrid); "working on today"; four-tier activity sort; avatars.
- **P3 Threads & Replies** — manual progress threads; replies (edit/soft-delete); inline images via GridFS + lightbox; GFM markdown with sanitization; synopsis editing; pin/unpin.
- **P4 Activity & Heartbeat** — ActivityLog recording; 0–4 composite intensity score; 90-day SVG heatmap; per-card sparkline; pinned projects.
- **P5 Notifications & Inbox** — 12 event types, unread badge, @mentions with autocomplete, per-user preferences + mute-per-project, polling hook.
- **P6 Auth Overhaul** — JWT (httpOnly) multi-user auth; self-registration + host approval; token revocation denylist; edge middleware; host admin panel.
- **P7 CRON & Automation** — nightly auto-detect → auto-threads; AI synopsis (Anthropic SDK, graceful fallback); morning digest (in-app + email); reset-today; node-cron via custom server.
- **P8 Markdown Import** — upload `.md` → parsed → auto-fill project modal; canonical import format spec.
- **P9 Self-hosting** — multi-stage Docker + docker-compose; first-run bootstrap; PWA (Serwist service worker, offline fallback, install prompt).

**v2.0 — Phases 10–16 (code-complete 2026-05-26, deployed):**
- **P10 GitHub Auth + Hybrid Storage** — GitHub OAuth-only sign-in; example-org org gate; host approval; auto-refreshed tokens, AES-256-GCM encrypted at rest; append-only AuditLog (41 actions); bot identity with signed commits; v1→v2 migrate wizard with 3-way merge.
- **P11 Repo Read Path + Conventions** — linked repo renders as project sections; `.team-sync.yml` overrides; Coding + Outreach profile presets; RepoCache (~5min TTL, 304s, stale-on-rate-limit banner); manual refresh + cross-tab BroadcastChannel; CodeMirror 6 read substrate; outreach surfaces (ContactsGrid / InteractionsTimeline / NotesList).
- **P12 Repo Write Path** — in-app CM6 markdown editor with commit+push; auto-pull-merge (node-diff3) + inline conflict pickers; file rename/delete/create; digest-to-git (one bot commit/day); conflict-marker 422 guard.
- **P13 App Runner CDK** — all-AWS-in-code (`infra/`); FoundationStack (ECR/ACM/IAM/OIDC/alarms) + AppStack; Tier 0→3 ladder; tag-push GHA deploy (OIDC → ECR → App Runner); 722-line RUNBOOK.
- **P14 SES + Secrets** — SES SDK email + templates + event tracking via SNS; 4-secret model, least-privilege IAM; Anthropic-absent no-op.
- **P15 Observability + Cutover** — SchedulerLease; DB-aware `/api/health`; Cron Status admin panel (dry-run/fire-now); error boundaries; scheduler-silence alarm; cutover runbook + rollback.
- **P16 Import GitHub Repo** — paste-URL import with preview; App-install gate; section auto-detection; auto-generated yml; free-form classification; duplicate detection; 3-tier file classifier + "show non-renderable" toggle.

**v2.1 — Phases 17–20 (code-complete 2026-05-26; operator UAT pending):**
- **P17 Inbox** — project INBOX tab (GitHub Issues); create-issue from TeamSync; cross-project My Inbox; 3-tier estimates + EstimatePicker; sub-issue rollup; `context_files`; notification polling + dot; actual-time-on-close; permission scaffold (hidden until v2.2).
- **P18 Module Framework** — module.yml manifests; sandbox-ready postMessage protocol; permission scopes + consent; installs + content fetch; left-navbar entries; **Guides + Resources default modules**; canonical-repo seed; share-publicly flow.
- **P19 Wikilinks** — `[[note]]` tokenizer/resolver/renderer; backlink index + panel; dual-syntax context_files; `.obsidian/` commit-mode toggle.
- **P20 Timeline** — TIMELINE tab (date-bucketed list); per-row + aggregate estimates; status/assignee filters; GANTT/CALENDAR placeholders (v2.2.2).

**Post-milestone (live, current tag v2.0.5):** perf overhaul (code-split detail page 1.3MB→511KB, router-cache staleTimes, SSR GitHub diet); archive/delete/restore semantics with type-to-confirm hard delete; proven tag-push deploy pipeline (~7.5min, exercised 4× v2.0.2/3/4/5); Tier-1 custom domain; SW self-heal + update nudge; de-loopback SSR conversions; parallelized non-blocking wikilink index + progress bar; pnpm supply-chain hardening (7-day cooldown); memory-sync system (registry + `/memory` picker + `/teamsync:*` command suite).
- **v2.0.3 (2026-07-03):** login first-click fix (`043b250`), detail-page/repo-workbench reorg (`a975952`), nav-latency P0–P2 (dev:fresh/watchdog tooling, access-cache TTL 300s, SSR inbox-seed drop, Suspense-streamed repo structure, parallelized outreach fan-out), plus the sweep fixes (wikilink-render fix, heatmap gap, explorer expand/collapse + in-app nav).
- **v2.0.4 (2026-07-06):** E-01/E-02/E-03/E-08/E-09 + A-07 deliverables (slug URLs, `?tab=` persistence, repo tab UX, live subpath guards, inbox list-cache fix) + lint debt cleared (103→0). 14 commits.
- **v2.0.5 (2026-07-09):** the v2.0.5 milestone — **ALL remaining §2 easy wins** (E-04/E-06/E-07/E-10/E-11/E-12/E-13/E-14; E-05 infra-only): table-view active-icon morph, cache-warming Phase 1, GSD-structure rendering compat, the `/memory` picker + `example-org/claude-memory-registry`, the **`/teamsync:*` command suite** (P1–P6 incl. server-side changelog ingestion + `/teamsync:status`, plus the `/teamsync:setup`/`/teamsync:install` CLI bundle — the primary v2 AI path), CI lint+typecheck (with an `Account.github_id` sparse-unique fix), inbox due-date inline edit, and card-level completion bars. Global MCP-functional sweep fixed 2 bugs (P5 GitHub-import dropped changelog settings; E-10 registry 404 → 500 instead of 502). PAT live-verified + dogfooded.
- **v2.0.6 — CODE-COMPLETE + fully pushed to `main` (2026-07-10), NOT yet tagged** (so the live tag stays v2.0.5); awaiting only the user's visual verify + tag. The "bug fixes + refinement only" bucket. **Tranche:** 5 visual refinements from the v2.0.5 sweep (completion-bar neutral-until-100%/green-at-100%, 100%-confetti burst, avatar/em-dash alignment + reverse exit-morph, current-changelog-version in the detail header), SW update-progress gauge, ID-based memory sub-tags (`subtags.json` + 47-memory backfill + validation hook), offline GitHub-App device-flow auth for the CLI, `/teamsync:session-handoff` memory-publish, a project **Changelogs tab**, and 2 bug fixes (changelog derivation now reads `'local'` paths; MarkdownRenderer nested lists → `list-outside pl-5`). **Finalization pass:** memory-sync **automation** (export-nudge on write + auto-pull at session start + background-registry auto-push), configured + **user-authorized** the TeamSync CLI **GitHub App** device-flow login, a live-DB local-path cleanup on the team-sync project, and `/teamsync:*` command namespacing. Two **new in-progress** inbox/issue-creation refinements were scoped in (**E-15/E-16** → I-43/I-44). → I-38–I-44.

### B. In flight / recently shipped
- **v2.0.3 pipeline — SHIPPED LIVE 2026-07-03** (was "in flight" in the 2026-07-03 brief): login first-click fix, repo-workbench reorg, and nav-latency P0–P2 all went live via the tag-push path.
- **v2.0.4 — SHIPPED LIVE 2026-07-06:** quick-wins batch + 4 sweep fixes + inbox list-cache fix (14 commits). → A-07 + §2 checkboxes. Verified live (`/settings` = `VERSION v2.0.4`, health 200).
- **v2.0.5 — SHIPPED LIVE 2026-07-09:** the locked milestone — **ALL remaining §2 easy wins** (E-04/E-06/E-07/E-10/E-11/E-12/E-13/E-14; E-05 infra-only). Includes **E-06 cache-warming Phase 1** (was "in progress" here on 2026-07-07 → now shipped), the `/memory` picker + `example-org/claude-memory-registry`, and the `/teamsync:*` command suite + `/teamsync:setup`/`/teamsync:install` CLI bundle (the primary v2 AI path). Global MCP-functional sweep fixed 2 bugs (P5 changelog-settings drop; E-10 registry 404 → 500-not-502). → §2 checkboxes + Appendix A. Health-verified.
- **v2.0.6 — CODE-COMPLETE + fully pushed to `main` (2026-07-10), PENDING TAG:** the "bug fixes + refinement only" tranche — 5 visual refinements (completion-bar neutral-until-100%/green-at-100%, 100%-confetti, avatar/em-dash alignment + reverse exit-morph, current-changelog-version in the header), SW update-progress gauge, ID-based memory sub-tags (`subtags.json` + 47-memory backfill + validation hook), offline GitHub-App device-flow auth, `/teamsync:session-handoff` memory-publish, project **Changelogs tab**, + 2 bug fixes — **plus** the finalization pass: memory-sync automation (export-nudge / auto-pull-on-start / background-registry auto-push), the TeamSync CLI GitHub App configured + **user-authorized**, a live-DB local-path cleanup, and `/teamsync:*` namespacing. Two **new in-progress** inbox/issue-creation refinements scoped in (**E-15/E-16**). Awaiting only visual verify → `v2.0.6` tag; the live app stays v2.0.5 until then. → I-38–I-44.
- **Tier-2 CloudFront** — code-complete, merged, NOT provisioned (`CDK_TEAMSYNC_DEPLOY_TIER=2` gate; runbook todo; hazard: a manual `cdk deploy` without the env deletes the distribution). Unchanged.
- **Operator gates still pending:** the **slug Atlas backfill** script is staged but NOT run (writes shared Atlas); UAT walks across Phases 10–20 (per-phase VERIFICATION files); classification-rename Atlas backfill ready (`migrate-classification-rename.ts`); TEAM-HANDOFF.md uncommitted (3 operator decisions).

### C. Deferred / backlog (parked with intent)
- **v2.2 pre-scoped cluster:** AI task-effort auto-estimation (C-33/C-36); Gantt + Calendar views (C-35); code modules + Web Worker sandbox (C-27); module marketplace UI (OQ-09); full Obsidian parity (C-40); Graph view (C-41); GitHub App webhooks (C-19/C-23); "Time Saved with Claude" metric (C-36); multi-repo per project (C-20); direct Claude API invocation from inbox (C-25 — redesign user-side-Claude-first per the 2026-07-03 decision); richer inbox states; VPC/PrivateLink; EventBridge cron.
- **v2.1 accepted debt:** 3-way-merge Mine/Both restore; subfolder mapping (`path_prefix`, multi-project-per-repo); AuditLog system-actor account; conflict-marker regex monitor; v1-claim flow removal; contributors field in v1 EDIT modal; toast polish; file-visibility tests + default `ignore[]`; plan-checker review (P10–14); task_type audit; Plan 12-01 API polish (4 items).
- **v1-era todos still queued:** view-mode DB persistence; mobile responsiveness overhaul; toast multi-queue; backend query REST endpoints; notification error catching; admin error visibility; task-row interaction design; TodoSection ownership/import fixes; several phase-verification walks (7/8/9).
- **Perf queue (2026-07):** repo file-viewer redesign; 5 small perf leftovers; project preload/cache warming (**E-06, Phase 1 shipped v2.0.5; Phase 2 settings filter still queued**); Tier-2 runbook; detail-page payload diet (P3).
- **Infra triggered:** AWS root-email alias migration; GoDaddy→Route 53 delegation (trigger: CloudFront quota); Anthropic Teams/Console unification (superseded 2026-07-03 by the user-side-Claude decision → watch item only); SES DKIM + production access.
- **v3.0+ vision:** native mobile app; deeper offline mode; Electron desktop (C-12); **OneDrive / MS Suite binary tracking (C-17 → B-05, decided out of v2 2026-07-03)**.

### D. Explicitly out of scope / cut (reopening = deliberate decision)
Mobile app (v3+); real-time WebSockets (polling suffices through v2.X); video attachments; global tag registry; per-user roles beyond host/member; public project pages; separate team-sync Anthropic key (superseded by the 2026-07-03 user-side-Claude decision → E-11/B-03); GitHub webhooks (v2.2); Atlas PrivateLink; **MS Suite binary tracking (C-17 — affirmed out of v2 on 2026-07-03, slated v3 → B-05)**; **multi-repo per project (C-20)**; in-app conflict-resolution UI (C-18, v2.2+); Monaco swap (C-22); minutes/years estimate units; branch-mapping for multi-project-per-repo (rejected for `path_prefix`); micromatch dep; separate AWS org / SOC 2 inclusion; Amplify hosting.

### E. External gates & operational items
- **AWS account re-verification** (blocks any future `cdk deploy`) — external, critical path.
- **SES production access + DKIM CNAMEs** (zero emails send today) — external + operator.
- **Operator items:** Atlas IP allowlist toggle; GoDaddy TTL prep; runbook walk; Phase 14 D-18 verification artifact; UAT walks (§B); team onboarding (the rest of the team) after cutover; `/gsd:complete-milestone` after UAT.
- **Memory-sync:** picker UI (E-10) **shipped v2.0.5** (`/memory` page + `example-org/claude-memory-registry` provisioned, GitHub App granted); ID-based sub-tag taxonomy + **memory-sync automation** (export-nudge on write + auto-pull at session start + background-registry auto-push; import stays manual) shipped v2.0.6 (I-39, I-41). Remaining: installer `.gitignore` follow-up; export LF-normalize.
- **Risk flags:** C-15 CISO review of single-App auth; C-13 Mongo role verify; Phase 9 Docker verification (C-04).
