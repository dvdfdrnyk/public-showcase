---
title: "Verify 13 implemented + 3 deferred + 1 follow-up bug fixes from 2026-05-22 session"
created: 2026-05-22
target_milestone: v2.0
priority: high
source: ".planning/UAT-BUG-LOG-2026-05-22.md — 13 🟡 IMPLEMENTED + 3 🟢 DEFERRED + 1 follow-up (Last fetched move). All committed; awaiting operator visual verification before UAT walkthrough resumes."
related:
  - .planning/UAT-BUG-LOG-2026-05-22.md (canonical bug log with per-bug SHA + Status column)
  - .planning/phases/11-repo-read-path-conventions/.continue-here.md (next-session entry point)
  - .planning/HANDOFF-PAUSE-2026-05-22.json (machine-readable pause state)
---

# Bug walkthrough verification — 2026-05-22 fix batch

## Why this todo exists

Sixteen items landed across nine commits during the 2026-05-22 continuation session. None of them have been operator-verified in the dev environment yet. The UAT walkthrough cannot resume cleanly until these are confirmed, because:

- Bug #16 (P0) restructured how v2 project pages render — a regression here would break every v2-mode project.
- Bug B changed `.team-sync.yml` semantics from REPLACE-ALL to merge-by-path — a regression would either lose user overrides (worst case) or silently double-render sections.
- Bug #11's `theme="dark"` addition is the simplest fix but the most user-visible (every code file viewer).
- The migration-wizard polish bundle (#1, #2, #3, #4, #5, #7, #14) is high-volume by line count and warrants visual confirmation.

Each row in `.planning/UAT-BUG-LOG-2026-05-22.md` is currently tagged `🟡 IMPLEMENTED`. After verification, flip to `✅ FIXED` (or `❌ REGRESSED` with a note describing what broke).

## Prerequisites

1. Dev server running: `cd code && npm run dev` (separate terminal). Wait for `▲ Server ready on http://localhost:3000`. Ignore Windows "Failed to benchmark file I/O" warning.
2. Re-auth via incognito at http://localhost:3000/login (24h JWT likely expired).
3. v2 project `<project-id>` ("UAT-8 coding test v2") still linked to `example-org/teamsync-uat-coding`.

## Verification checklist (operator)

Walk these in order. Each maps to one or more bug rows in the log.

### Step 1 — Login page surface (Bug A)
- [ ] Open `/login`. Confirm a secondary "Sign in with a different GitHub account →" link appears below the primary CTA.
- [ ] Click the secondary link. Confirm it bounces through github.com/logout (briefly visible) then lands on the GitHub authorize page with a fresh login screen (no auto-skip to callback).
- [ ] Sign in normally as `dvdfdrnyk` to return.

### Step 2 — P0 #16 chrome + Bug B yml merge
- [ ] Navigate to `/projects/<project-id>`.
- [ ] Confirm the v1 chrome is intact: BACK breadcrumb · title · `1 contributor` · `GITHUB-BACKED` badge · `EDIT PROJECT` / `DELETE` / `FOLLOW` / `TODAY` buttons right column · `ACTIVE` `HYBRID` tag chips.
- [ ] Confirm repo sections render in body slot: **Overview** (README), **Custom Docs** (replacing default Docs at `path: docs`), **Code** (`src/`), **Tests** (`tests/`) — if all four show, Bug B's merge-by-path is working. If only "Custom Docs" shows, Bug B regressed.
- [ ] Scroll down: `ACTIVITY` heartbeat, `TASKS` (TodoSection), `THREADS` (ThreadList) all render below repo sections — confirms #16 doesn't strip them.

### Step 3 — Last-fetched placement
- [ ] In the repo section header row, confirm layout reads: `example-org/teamsync-uat-coding ............ Last fetched: just now [Refresh]`.
- [ ] Hover over "Last fetched: just now" — tooltip should show full ISO timestamp + `sha:` + `source: cache_hit|...` + (optional) `TRUNCATED`.
- [ ] Confirm there is NO horizontal-rule footer between Custom Docs and the ACTIVITY heartbeat (the seam that used to live there is gone).

### Step 4 — #11 CodeFileTree readability
- [ ] Click into the **Code** section → click any `.ts` / `.js` / `.py` file (e.g., `docs/architecture.md` shows markdown — pick a code file).
- [ ] Confirm syntax-highlighted tokens are visible against the dark `#1C1C1C` background. Keywords/strings/numbers should have distinct colors (not all white-on-white).

### Step 5 — Migration wizard polish (#1, #2, #14, #7, #3, #4, #5)
Open the wizard from a v1 project (any project without `github_repos.length === 1`).

- [ ] **#1 scroll lock** — Background page should not scroll while the modal is open.
- [ ] **#2 URL validation** — Step 1: paste a URL with spaces; whitespace strips inline. Type a clearly-invalid string (e.g., `not-a-url`); input gets a red border + inline alert "Enter a valid GitHub repo URL (https://github.com/owner/name)". Next stays disabled until valid.
- [ ] **#14 backdrop guard** — Step 1: paste a valid URL but don't click Next. Click the modal backdrop. Confirm DiscardConfirmDialog appears (instead of silently losing input).
- [ ] **#4 accordion animation** — Step 3: per-file rows should be collapsible with a chevron that rotates 90° in lockstep with a ~300ms open/close height animation.
- [ ] **#3 full-width picker + subtext** — Step 3 merge file: picker buttons fill a 4-column grid. Click each (mine/theirs/both/custom); confirm a subtext line below the buttons updates per choice with a specific explanation.
- [ ] **#5 result preview** — Step 3 merge file: under the picker, "Result · what will be committed" preview pane shows the resolved content. Click BOTH — confirm the preview UPDATES (was the original bug: clicking BOTH did nothing visible).
- [ ] **#7 friendly forbidden** — If you can simulate a non-contributor non-creator non-host user clicking Migrate (or just trigger the link route directly with a non-contributor JWT cookie), confirm the wizard surfaces: "You're not a contributor on this project. Ask the project owner to migrate, or to add you as a contributor first." Not the bare word "forbidden".

### Step 6 — #19 scaffolded yml docs
- [ ] Fresh-migrate a v1 project to a new test repo (or inspect the wizard's Step 3 preview for `.team-sync.yml`).
- [ ] Confirm the scaffolded yml starts with `schema_version: 1` (not `version: 1`) and has comment block explaining `sections:` is merge-by-path + `render_overrides:` + `ignore:`.
- [ ] Optional: visit the new v2 project page; the scaffolded yml should validate cleanly (no InvalidYmlBanner appearing on first load).

### Step 7 — #18 /structure server-side dedup
- [ ] Set the fixture yml `schema_version: 2` (invalid) and push:
  ```cmd
  cd "<repo>\.uat-fixtures\teamsync-uat-coding"
  node -e "require('fs').writeFileSync('.team-sync.yml', 'schema_version: 2\nprofile: coding\n')"
  git add .team-sync.yml && git commit -m "test: trigger #18 dedup check" && git push
  ```
- [ ] Navigate to v2 project, click Refresh to force a fresh /structure call.
- [ ] Run `cd code && npx tsx scripts/check-audit-log.ts team_sync_yml_invalid` — confirm exactly ONE row per nav (not two within ~360ms).
- [ ] Restore valid yml: `node -e "require('fs').writeFileSync('.team-sync.yml', 'schema_version: 1\nprofile: coding\nsections:\n  - name: Custom Docs\n    path: docs\n    render: file_tree\n')"` then commit + push.

### Step 8 — Update the bug log
After each Step 1-7 visual confirmation, flip the row in `.planning/UAT-BUG-LOG-2026-05-22.md`:
- `🟡 IMPLEMENTED` → `✅ FIXED` if working as described.
- `🟡 IMPLEMENTED` → `❌ REGRESSED` with a `Notes:` cell explaining what broke (commit SHA to revert + repro steps).

The three `🟢 DEFERRED` rows (#6, #10, #13) don't need verification — they're v2.1 todo files, the implementation artifact is the todo doc itself.

## Acceptance for closure

- All 13 implemented rows + 1 follow-up flipped to either ✅ FIXED or ❌ REGRESSED.
- Any ❌ REGRESSED rows have a follow-up todo or planned re-fix.
- This todo file moves to `.planning/todos/done/`.
- Phase 11 UAT walkthrough resumes from UAT-7 per `.planning/phases/11-repo-read-path-conventions/.continue-here.md`.

## Tags

`v2.0` `phase-10` `phase-11` `uat` `verification` `bug-walkthrough`
