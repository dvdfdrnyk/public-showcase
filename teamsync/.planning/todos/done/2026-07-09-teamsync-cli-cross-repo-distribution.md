---
title: "Distribute the /teamsync:* CLI across repos (packaging / shared-core) — not just team-sync"
created: 2026-07-09
resolved: 2026-07-09
status: DONE — resolved in v2.0.5 via `/teamsync:install`
target_milestone: "v2.0.5"
priority: medium
trigger: "When a SECOND repo (e.g. 23-street) needs the /teamsync:* commands. Surfaced 2026-07-09: `setup.cjs store` failed in the 23-street repo because 23-street has no TeamSync CLI folder — the E-11 scripts live only in team-sync (module-not-found). Distinct from auth: the credential store is per-device-once, but the SCRIPTS are per-repo until packaged."
related:
  - .planning/E-11-teamsync-cli-integration-SPEC.md (§2 — "standalone CLI binary / shared-core extraction noted as future cross-device upgrades")
  - .planning/todos/pending/2026-07-07-teamsync-github-app-device-flow-zt-auth.md (the AUTH axis; this was the SCRIPT-DISTRIBUTION axis)
---

# Distribute the /teamsync:* CLI to other repos — RESOLVED (v2.0.5)

**Resolution (2026-07-09):** Chose the **seed-on-demand** option and shipped it as a `setup.cjs install`
verb + the `/teamsync:install` slash command. One command lays down the full bundle into any repo:
- copies the explicit E-11 manifest (the TeamSync CLI's scripts + selfchecks, the TeamSync CLI's command docs,
  `.teamsync/changelog/README.md`) — explicit list so it never ships the memory-sync command docs that
  share the folder;
- **merges** the SessionStart tasks-pull hook into the destination repo's agent settings file (idempotent — matches
  by the tasks-pull.cjs path; never duplicates; preserves existing hooks), writing the node path from
  `process.execPath` (valid on the installing machine) + the portable `$CLAUDE_PROJECT_DIR` script path;
- ensures the `/teamsync-tasks.md` gitignore line;
- `--dry-run` previews; re-runs are idempotent (files "identical", hook not re-added).
Verified: installed into a fresh temp repo and all 5 copied selfchecks pass there (75 checks total);
re-install idempotent. The three onboarding axes are now: credential = per-device-once (`/teamsync:setup`),
PAT repo-grant = per-repo (widen the token's selected repos), scripts = `/teamsync:install` per repo.

**Still deferred (separate tracks, intentionally NOT in v2.0.5):**
- Zero-install options (a shared-core per-user TeamSync CLI folder, or a standalone CLI binary) — revisit only if
  per-repo install friction becomes real. `/teamsync:install` is the right now answer.
- Auth maturity (GitHub App + device flow) → todo `2026-07-07-teamsync-github-app-device-flow-zt-auth.md`.
- Publishing the bundle via the memory-registry so `/teamsync:install` could pull from a canonical remote
  (today it copies from a local source repo) — pairs with the above; do when onboarding scales.
