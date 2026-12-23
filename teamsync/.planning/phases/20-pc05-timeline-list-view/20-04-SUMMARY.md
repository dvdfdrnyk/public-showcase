---
phase: 20-pc05-timeline-list-view
plan: 04
subsystem: phase-acceptance/manual-uat-runbook
tags: [uat, verification, runbook, docs-only, autonomous-false, acceptance-gate]
dependency_graph:
  requires:
    - "Plan 20-01: ?include=frontmatter data branch + EstimatePicker C-32 auto-fill/validation (AS-BUILT format references)"
    - "Plan 20-02: TimelineView/ViewToggle/useTimelineItems (date-bucket order, formatEstimate 4h..5h form, scope aggregate, rollup-badge reuse)"
    - "Plan 20-03: TIMELINE tab augment + D-PP-20-05 in-app deep-link + SSR-seed-reuse path"
    - "Phase 17: 17-VERIFICATION.md (format analog — header table, deploy note, verdict table, sign-off, completion gate)"
  provides:
    - "20-VERIFICATION.md — operator-executable Phase 20 acceptance runbook (11 scenarios, all TIMELINE-01..07 covered)"
  affects:
    - "Phase 20 ship gate — /gsd:verify-work 20 cannot complete until this runbook is walked and set status: passed"
tech_stack:
  added: []   # docs-only; LM4 zero packages
  patterns:
    - "Runbook mirrors 17-VERIFICATION.md: header table -> LM2 Tier-0 deploy note -> pre-conditions+seed -> verdict table -> per-scenario (Preconditions/Steps/Expected/coverage) -> sign-off coverage map -> completion gate"
key_files:
  created:
    - .planning/phases/20-pc05-timeline-list-view/20-VERIFICATION.md
  modified: []
decisions:
  - "Authored 11 scenarios (plan minimum) — each maps to >=1 TIMELINE-XX; all 7 IDs covered (grep unique = 7)"
  - "Steps reference AS-BUILT behavior from 20-0X-SUMMARY: created_at newest-first buckets (D-PP-20-01), formatEstimate 4h..5h double-dot, UNIT_TO_HOURS scope aggregate low-sum..high-sum + unestimated footnote (D-PP-20-02), 23h..24h ceiling clamp (D-PP-20-04), in-app deep-link switch-to-INBOX (D-PP-20-05), SSR seed reuses initialInbox + include=frontmatter hydrate-on-mount"
  - "Estimate-picker scenarios (5,6) run from the INBOX NEW ISSUE form since the timeline is read-only for estimates — the shared EstimatePicker is the C-32 surface"
metrics:
  duration: ~15m
  completed: 2026-05-26
  tasks: 1
  files: 1
requirements: [TIMELINE-01, TIMELINE-02, TIMELINE-03, TIMELINE-04, TIMELINE-05, TIMELINE-06, TIMELINE-07]
---

# Phase 20 Plan 04: PC-05 Timeline — Manual UAT Runbook (20-VERIFICATION.md) Summary

Authored `20-VERIFICATION.md`, the human-driven acceptance gate for Phase 20 — an operator-executable runbook of **11 numbered scenarios** walking the live App Runner deploy through every Phase 20 deliverable. Docs-only, zero code, zero packages; `autonomous: false` because the runbook itself is walked by a human. Each scenario carries Preconditions / numbered Steps / a concrete observable Expected outcome / Requirement coverage, grounded in the AS-BUILT behavior documented across 20-01..20-03's summaries. All seven TIMELINE-01..TIMELINE-07 requirements are covered (grep unique = 7), the LM2 Tier-0 `docker push` deploy path and LM5 6-tab/chrome non-regression are explicit, and the build gate (`npm run build:server` + `npx tsc --noEmit` + empty `code/package.json` diff) is a dedicated scenario.

## What Was Built

### Task 1 — Author 20-VERIFICATION.md (11 operator scenarios)

Structured on the Phase 17 analog: **header table** (operator fills phase/date/operator/deploy-digest/test-repo) → **LM2 Tier-0 deploy note** (manual rebuild + ECR push before any scenario; `<mgmt-aws-profile>` profile, always explicit `--profile`) → **pre-conditions checklist + seed-data recipe** (4 seed Issues P/R/N/D for estimate + aggregate + day-normalization coverage) → **verdict table** → **11 per-scenario sections** → **sign-off requirement-coverage map** → **completion gate**.

The 11 scenarios:

| # | Scenario | Covers |
|---|----------|--------|
| 1 | TIMELINE tab renders + chronological order (created_at newest-first, date-bucketed; LM8 browser hits only the team-sync route) | TIMELINE-01 |
| 2 | Per-row estimate display — `4h` point / `4h..5h` range / `—` no-estimate / `1d` day-abbrev | TIMELINE-02 |
| 3 | Scope aggregate — UNIT_TO_HOURS normalization, low-sum..high-sum (`16h..17h`), `~Nd` rollup, `1 unestimated` footnote | TIMELINE-02 |
| 4 | Status (re-fetch) + assignee (client-side) filters; URL + tab unchanged, no full reload | TIMELINE-03 |
| 5 | Range auto-fill `high=low+1` (`4h..5h`) + `low===max` ceiling clamp (`23h..24h`, D-PP-20-04) | TIMELINE-05 |
| 6 | Per-unit clamp (hours 1-24, days 1-31) + exactly-4-unit allowlist (no minutes/years) + on-GitHub bounds check | TIMELINE-05 |
| 7 | Sub-issue rollup badge in timeline — AUTO-SUMMED → MANUALLY PINNED, reused RollupBadge + sumChildren | TIMELINE-06 |
| 8 | View-toggle — LIST active, GANTT/CALENDAR disabled `v2.2.2` placeholders, inert on click | TIMELINE-04 |
| 9 | Non-v2 project empty state — `Link a GitHub repo to enable Timeline`, no crash | TIMELINE-07 |
| 10 | LM5 chrome/tab non-regression — 6 tabs in order, all chrome above + TASKS below preserved, ProjectTOC lockstep | TIMELINE-01 |
| 11 | Row deep-link (in-app switch-to-INBOX, D-PP-20-05) + build gate (build:server + tsc + empty package.json diff, LM1/LM4) | TIMELINE-07 |

## AS-BUILT Grounding (from 20-0X-SUMMARY)

- **Order/bucketing** — `created_at` newest-first, date-bucketed (D-PP-20-01, 20-02-SUMMARY).
- **Estimate format** — `formatEstimate`: point `4h`, range `4h..5h` (double-dot), undefined `—`; abbreviations h/d/w/mo (20-02-SUMMARY).
- **Scope aggregate** — UNIT_TO_HOURS normalization, lows + highs summed separately → `low..high` when any range present, else single `Nh`; `~Nd` at 8h/day; `{n} unestimated` footnote (D-PP-20-02).
- **Clamp** — `low===max` → `(max-1)..max` i.e. `23h..24h` (D-PP-20-04, 20-01-SUMMARY).
- **Deep-link** — preferred in-app path: row click → `handleTimelineSelect` → switch to INBOX + `InboxPanel.initialSelectedIssue`; no html_url fallback shipped (D-PP-20-05, 20-03-SUMMARY).
- **SSR seed** — reuses `initialInbox`; estimates hydrate via `include=frontmatter` refresh on mount (20-03-SUMMARY).
- **Rollup badge** — reused `RollupBadge` (state auto/manual) wrapped in stopPropagation div so badge interaction doesn't trigger row deep-link (20-02-SUMMARY).

## Verification Results

- `test -f 20-VERIFICATION.md` → present in the worktree phase dir.
- `grep -oE 'TIMELINE-0[1-7]' | sort -u | wc -l` → **7** (all requirements covered).
- `grep -c 'TIMELINE-0'` → **33** matches.
- `grep -cE '^### Scenario [0-9]+:'` → **11** scenarios (plan minimum met).
- Build-gate scenario references `build:server` (3×) + `tsc --noEmit` (3×) + empty `code/package.json` diff.
- LM5 scenario enumerates all 6 tabs (`OVERVIEW, REPO, THREADS, INBOX, TIMELINE, ACTIVITY`) + chrome + TASKS.
- LM2 Tier-0 manual `docker push` deploy note present (2×).
- Non-v2 empty-state string `Link a GitHub repo to enable Timeline` present.

## Deviations from Plan

### Path-safety recovery (worktree absolute-path drift — #3099)

**1. [Rule 3 - Blocking] Initial Write landed in the main checkout, not the worktree**
- **Found during:** Task 1, immediately after the first Write.
- **Issue:** The first Write used the absolute path `<repo>/.planning/...` which resolved to the **main repo checkout**, not the worktree (an agent worktree). This is the documented absolute-path drift hazard — an absolute `.planning` path resolves to the main repo, silently writing outside the worktree.
- **Fix:** Copied the file into the worktree phase dir via its worktree-absolute path and removed the main-checkout stray (`rm` of the misplaced copy). Verified the file now lives only at the worktree path and shows as untracked (`??`) under the worktree's git status. The SUMMARY Write used the full worktree-absolute path to avoid a repeat.
- **Files modified:** `.planning/phases/20-pc05-timeline-list-view/20-VERIFICATION.md` (now correctly in the worktree).
- **Commit:** this plan's commit (below).

No Rule 1/2/4 deviations. No code touched. STATE/ROADMAP/REQUIREMENTS untouched per plan.

## Known Stubs

None in this plan (docs-only). The runbook documents the **inherited Phase 17 stubs** the operator may observe — Scenario 7 notes that the AUTO-SUMMED → MANUALLY PINNED **pin write-back persistence** carries the same Phase-17 display-only caveat (badge transition + summed display are the deliverable; non-persistence across a github.com reload is the documented Phase 17 follow-up, not a Scenario-7 FAIL). This is documentation of an upstream stub, not a new stub introduced here.

## Self-Check: PASSED
- `20-VERIFICATION.md` present on disk in the worktree phase dir (verified).
- `20-04-SUMMARY.md` present on disk in the worktree phase dir (this file).
- No STATE.md / ROADMAP.md / REQUIREMENTS.md modifications (git status scoped to `.planning/phases/20-.../` shows only the two new docs).
- Task commit recorded below.
