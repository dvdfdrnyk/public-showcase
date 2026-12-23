# E-11 SPEC — TeamSync CLI Integration (GitHub-as-Bus)

**Status:** Scoped 2026-07-07 via extended Socratic discussion. v2.0.5 milestone, **top priority**. This is the design contract; the build proceeds in phases (§6). Locked decisions are marked **LOCKED**.

## 1. Goal & principle
Package TeamSync's AI/workflow operations as `/teamsync:*` commands the developer runs on their **own** Claude, making TeamSync a **frictionless background layer over the Claude Code workflow**: git commits already tell the story; TeamSync packages that story into a human-readable view for the whole team (technical or not), and surfaces the team's tasks back into the dev's session. v2.0.5 focuses the **code-centric / coder-use** side (heavy GitHub/VSCode users) so it's usable now; the less-technical side (outreach/binary/non-code narrative) is a later track.

## 2. Architecture — GitHub is the integration bus (LOCKED)
- The whole loop routes through **GitHub** (the canonical store) using the **developer's own git/GitHub credentials**. TeamSync mirrors GitHub for the human view.
- **No new TeamSync API and no new programmatic credential in v2.0.5.** Revisit → B-03 / a thin scoped API only if GitHub-routing proves insufficient (e.g. the Mongo-only "working today"/heartbeat that `status` can't reach).
- **Auth (DECIDED via CISO review, 2026-07-07 — Option B, hardened):** no `gh` CLI here (memory "no gh cli pr via api"). Scripts touching GitHub **Issues** call the **REST API** using a **dedicated fine-grained PAT** — owner = example-org; **only the relevant repos**; permissions = **Issues: Read and write** + **Metadata: read**, nothing else — **stored in Windows Credential Manager / GCM** (never an env var or dotfile) under a **distinct credential key namespaced by username** (e.g. `teamsync-bot`). Retrieve **just-in-time** via `git credential fill` (`protocol=https\nhost=github.com\nusername=teamsync-bot`) so it never clobbers or reuses the git-push credential; hold in a local var only, never persist. Send as `Authorization: Bearer` + `X-GitHub-Api-Version: 2022-11-28` + a `User-Agent` — **never in argv/URL, never logged** (on error log status + `x-ratelimit`/`x-github-request-id` only). PAT expiry ≤ 90 days; revocable independent of git push; every comment/close stays confirmation-gated.
  - **Rationale:** least-privilege (the push credential is structurally ≥ `Contents: write` — org-wide code access — and over-broad for an Issues-only task) **+** at-rest security (GCM/DPAPI beats env/dotfile).
  - **One-time setup (user, before live test):** mint the fine-grained PAT, then `printf "protocol=https\nhost=github.com\nusername=teamsync-bot\npassword=<PAT>\n\n" | git credential approve`; org enables fine-grained PATs with required approval.
  - **Future (ZT, deferred):** a TeamSync **GitHub App + OAuth device flow** (Issues-only, org-installed, short-lived user-to-server tokens, no long-lived secret at rest, centralized revocation) → todo `2026-07-07-teamsync-github-app-device-flow-zt-auth.md`.
  - Scripts touching only the **repo** use plain `git` (works via GCM), mirroring the memory-sync scripts.
- **Command surface (LOCKED):** Claude Code `/teamsync:*` slash-commands (the TeamSync CLI's command docs) over dep-free `.cjs` scripts (the TeamSync CLI's scripts) — the exact memory-sync pattern. A standalone CLI binary / shared-core extraction are noted **future cross-device upgrades**, revisited after install/use testing.

## 3. The two families + the loop
- **Outbound (your work → team view):** commits + a per-project changelog artifact → TeamSync renders + (via CRON) ingests into the activity feed.
- **Inbound (team view → your session):** repo GitHub Issues → `teamsync-tasks.md` at session start → you work → `/teamsync:session-handoff` reconciles completed tasks and closes them.

## 4. Components

### 4.1 Changelog convention
- **Location (standardized, all presets):** `.teamsync/changelog/`.
- **Naming — per-project, set on the project detail page (§4.7):**
  - **Version mode** (opt-in; for tag-using projects like TeamSync + CISO, both vX.Y.Z): one md per version — `v2.0.5.md`.
  - **Default — date-bucketed:** per-week (configurable to per-N-days), consolidating a period's work into one md; named by date + optional label — `2026-07-08-v1.md`, `2026-07-01-mvp.md`.
- **Cadence:** entries appended per meaningful change into the current bucket; a new bucket opens on version bump (version mode) or the time boundary (default mode). Avoids sparse one-shot files.
- **Content:** human-readable **Added / Fixed / Changed** bullets, understandable by non-technical readers.
- **Monorepo (23-street):** v2.0.5 = **ONE stream** (repo = one TeamSync project); each entry tags the sub-project (`[mca-parser] …`). True per-sub-project versioning needs **C-20** (multi-project-per-repo) → deferred; investigate for v2.1.x (see todo).

### 4.2 `/teamsync:changelog` — [Phase 1]
Reads local git (staged/recent diffs + commit messages since the last entry), has Claude write human-readable changelog bullets, appends them to the current bucket md under `.teamsync/changelog/`, commits (local `git`; memory-sync pattern; **no GitHub API**). Determines mode/bucket from project config (§4.7) with a sane default (date-bucketed, weekly) when unconfigured.

### 4.3 `teamsync-tasks.md` + SessionStart hook — [Phase 2]
A SessionStart hook (mirroring the memory-sync drift-poll hook) runs a tasks-pull script that reads the linked repo's **open GitHub Issues** (REST API + stored credential), sorts by priority/due-date (uses the E-08 `due_date` frontmatter; surfaces overdue/time-sensitive first), and writes `teamsync-tasks.md`, **referenced from `STATE.md`**. Read-only inbound — Claude sees tasks, does not mutate here.

### 4.4 `/teamsync:session-handoff` — [Phase 3] (LOCKED: handoff-anchored close)
A teamsync-namespaced handoff: normal session close-out **plus** the task-closing loop — diff what was completed this session (commits + session summary) vs open tasks in `teamsync-tasks.md`, propose "close #X, #Y?" via AskUserQuestion, and on confirmation comment a summary + close those issues (REST API). **Confirmation-gated; no mid-session mutation.** Replaces the need for a standalone `/teamsync:done`.

### 4.5 `/teamsync:status` — [Phase 6, lightest]
Claude-facing context tool: parses a compact **committed state file** (`.teamsync/status.json` or similar — format TBD by density) pulled from GitHub, injects a "what's shipping" summary into Claude's context. **Not** the primary team UI (that stays in the app). Bypasses the API. If a dedicated state file proves unwarranted, fall back to summarizing recent commits/changelogs.

### 4.6 Server-side ingestion — [Phase 4, `code/`]
Extend the nightly auto-detect CRON (`code/src/jobs/auto-detect.ts`) to read commit messages / the current changelog bucket and package them into the Update thread + heartbeat — **replacing the dead `generateSynopsis` no-op** (no prod ANTHROPIC key) with the Claude-authored git narrative. Tests updated in the same change.

### 4.7 Project-detail versioning setting — [Phase 5, `code/`]
Add a Project-model field + a project-detail-page UI control for the changelog **mode** (version / date-bucketed), **cadence** (per-week default / per-N-days), and optional **label**. Mirrors existing settings UI patterns. This is the small TeamSync app change E-11 requires.

## 5. Deferred / out of scope
- `/teamsync:report` (non-code narrative) → todo `2026-07-07-teamsync-report-narrative-update-command.md` (v2.0.6+/less-technical track).
- Standalone CLI binary / shared-core → future cross-device upgrade.
- Sub-project (monorepo) versioning → needs **C-20**; investigate for v2.1.x (todo).
- Native TeamSync API/credential → **B-03**, only if the GitHub bus proves insufficient.
- `/teamsync:done` → dropped (redundant with §4.4).

## 6. Build phases
1. **Changelog outbound** (`/teamsync:changelog` + `.teamsync/changelog/` convention) — pure local git, no GitHub API, no `code/`. ← **first background build**.
2. **Inbound tasks** (tasks-pull + SessionStart hook + `teamsync-tasks.md`) — GitHub REST API (resolve credential).
3. **`/teamsync:session-handoff`** close loop — REST API, confirmation-gated.
4. **Server ingestion** — extend auto-detect (`code/`), replace dead synopsis.
5. **Project-detail versioning UI** (`code/`).
6. **`/teamsync:status`** — committed state file.

## 7. Constraints (all phases)
- **pnpm only** (never npm/npx/yarn/bun); app commands from `code/`. 7-day supply-chain cooldown; scripts are dep-free `.cjs` (no new deps).
- **No `gh` CLI** — GitHub Issues via REST API + stored credential; repo ops via `git`.
- **Tests updated in the same change**; gates: `tsc` 0, `lint` 0, tests pass.
- **Never push** (user-reserved). v2.0.5 uses a global manual-verify sweep → the user tags/pushes.
