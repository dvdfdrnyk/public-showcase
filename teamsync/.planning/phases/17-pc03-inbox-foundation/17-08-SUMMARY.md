---
phase: 17-pc03-inbox-foundation
plan: 08
subsystem: verification
tags: [uat, runbook, manual-verification, acceptance-gate, docs-only]

# Dependency graph
requires:
  - phase: 17-pc03-inbox-foundation (Plans 17-01..17-07)
    provides: all shipped + merged inbox surface (schema, lib-gate, API routes, project-detail Inbox tab, merged /inbox, TOC navigator)
provides:
  - ".planning/phases/17-pc03-inbox-foundation/17-VERIFICATION.md — operator-executable UAT runbook (13 scenarios) gating Phase 17 ship"
affects: [phase-17-completion-gate, /gsd:verify-work 17]

# Tech tracking
tech-stack:
  added: []  # docs-only; zero packages, zero code
  patterns:
    - "UAT runbook format ported from 16-VERIFICATION.md (header table, verdict table, per-scenario Pre-conditions/Steps/Expected/Pass-Fail, sign-off, completion gate)"
    - "Known-stub call-outs inline in the affected scenarios (5 + 7) so the operator distinguishes documented-follow-up from FAIL"

key-files:
  created:
    - .planning/phases/17-pc03-inbox-foundation/17-VERIFICATION.md
  modified: []

key-decisions:
  - "Shipped 13 scenarios (split reopen out of close as Scenario 4) vs the plan's 12, so the open<->closed round-trip is verified independently."
  - "Authored the FULL runbook now (autonomous: false applies to the human walkthrough, not the authoring); did NOT stop at a checkpoint — the agent's job per the prompt was to produce operator-ready content."
  - "Front-loaded an explicit LM2 Tier-0 manual docker build + ECR push section before the pre-conditions, since the live App Runner endpoint serves the pre-Phase-17 image until the operator rebuilds + pushes."
  - "Inlined the two 17-05 KNOWN STUBS (SubIssueRollup pin/reset write-back PATCH; context-files in-app +ATTACH wiring) into Scenarios 5 and 7 as do-not-FAIL notes with API/github.com fallback paths."

requirements-completed: []  # verification authoring does not COMPLETE requirements; operator walkthrough does

# Metrics
duration: ~12min
completed: 2026-05-26
---

# Phase 17 Plan 08: PC-03 Inbox Foundation — UAT Runbook Summary

**Authored `17-VERIFICATION.md`, the operator-executable acceptance gate for Phase 17: 13 numbered UAT scenarios covering create/list/close/reopen Issues, sub-issue link+rollup+override, depth-3 rejection, context-file attach/detach, cross-project My Inbox, TabBar + TOC chrome non-regression (LM5), v1 NotificationList preservation (LM6), page-view-only notification polling, and the schema-present/UI-hidden permission_mode — every scenario tagged with INBOX-XX coverage and grounded in the actual shipped behavior + UI strings from Plans 17-01..17-07.**

## Performance

- **Duration:** ~12 min (read 9 SUMMARYs + CONTEXT + REQUIREMENTS + format analog, author runbook, grep-verify, summary)
- **Tasks:** 1 (`type="checkpoint:human-verify"` — authored the runbook content; the human walkthrough is the operator's job, deferred)
- **Files created:** 1
- **Files modified:** 0

## Accomplishments

- **`17-VERIFICATION.md`** — full operator runbook:
  - Header table (phase / date / operator / deploy SHA / environment / test repo).
  - **LM2 deploy-path section** — explicit Tier-0 manual `docker build` + ECR push + App Runner redeploy steps, with `--profile` discipline; flags that the live endpoint serves the pre-Phase-17 image until rebuilt.
  - Pre-conditions checklist (App Issues RW permission link, linked v2 project, valid OAuth, second GitHub account, DevTools, Mongo access) + a developer-machine sanity check (`tsc`, vitest, package.json diff).
  - Verdict table (13 rows, PENDING) + 13 per-scenario detail blocks in the analog's exact format.
  - Sign-off section (operator signature line) + final summary + Phase 17 completion gate.
- **Scenario coverage (13):** create-Issue (1), list/filter (2), close-with-actual_time (3), reopen (4), sub-issue link+rollup+override (5), depth-3 rejection (6), context-file attach+detach (7), v1 NotificationList preservation/LM6 (8), cross-project My Inbox/Search API (9), TabBar augment-not-replace/LM5 (10), TOC desktop+mobile (11), notification polling page-view-only (12), permission_mode present-but-hidden (13).
- **Grounded in shipped reality:** scenarios cite the actual UI strings (`NEW ISSUE`, `OPEN`/`CLOSED`/`ASSIGNED TO ME`, `AUTO-SUMMED`/`MANUALLY PINNED`, `Sub-issues changed — rollup may be stale`, `Reset to auto-sum`, `Showing newest 100 of {N}. Filter by repo to refine.`, `Issues assigned to me`), routes (`/api/projects/[id]/inbox`, `/api/inbox/search`, `/api/notifications/poll`, sub-issues 422 `depth_exceeded`), tab order (OVERVIEW/REPO/THREADS/INBOX/ACTIVITY), TOC breakpoint (≥1024px `<aside>` / <1024px `<select>`, palette `#EFECE7`/`#A39C8F`), and the `space-y-6` /inbox DOM order — all extracted from the 17-01..17-07 SUMMARYs.
- **Landmines reflected:** LM2 (Tier-0 docker push), LM5 (Scenario 10 enumerates BACK/EDIT/DELETE/FOLLOW/TODAY/contributors/ACTIVITY + TASKS preserved), LM6 (Scenario 8 verifies NotificationList + ALL/UNREAD/MENTIONS/DISMISSED tab bar unchanged), LM8/LM10 (Scenario 1 user-authorship not bot; Scenario 6 depth-2 cap + numeric `sub_issue_id`).
- **Known-stub honesty:** Scenarios 5 and 7 carry inline KNOWN STUB notes (SubIssueRollup pin/reset write-back PATCH; context-files in-app +ATTACH wiring) with API / github.com fallback verification paths so the operator treats them as documented follow-ups, not failures.

## Task Commits

1. **Task 1: Author 17-VERIFICATION.md UAT runbook** — committed with the SUMMARY (single docs commit; see final-commit note below).

The plan's Task 1 is `type="checkpoint:human-verify"`. Per the execution prompt, the agent's job was to AUTHOR the complete runbook now (not stop at a checkpoint) because `autonomous: false` gates the human *walkthrough*, not the authoring. The runbook is committed; the operator walkthrough + sign-off happens on the live deploy after Phase 17 merges and the image is rebuilt.

## Files Created

- `.planning/phases/17-pc03-inbox-foundation/17-VERIFICATION.md` — 13-scenario operator UAT runbook.

## Decisions Made

1. **13 scenarios, not 12.** Split "reopen" out of "close" into its own Scenario 4 so the open↔closed round-trip (INBOX-01 + INBOX-08) is verified independently of the actual_time pre-fill flow. Still satisfies the plan's "minimum 12" and the success-criteria scenario list.
2. **Authored the full runbook now (no checkpoint stop).** The prompt was explicit: produce the operator-ready content; `autonomous: false` is about the human walkthrough on the live deploy, which cannot run until Phase 17 merges + the Tier-0 image is rebuilt.
3. **LM2 front-loaded.** Added a dedicated deploy-path section before pre-conditions because the operator must manually rebuild + `docker push` the image (no CI/CD) or the live endpoint shows no inbox surface — a silent "everything fails" trap otherwise.
4. **Stubs inlined as do-not-FAIL notes.** Per the prompt's important-context, the two 17-05 stubs are display-functional-but-thin; Scenarios 5 and 7 tell the operator exactly what MUST work (badge/warning UI; attach/detach via API or github.com) vs what is a documented persist-round-trip follow-up.

## Deviations from Plan

None — the plan's `<how-to-verify>` block effectively specified the document, and the runbook follows it (with the +1 reopen scenario noted above). No code, no packages (docs-only). No STATE.md / ROADMAP.md / REQUIREMENTS.md edits (per objective).

## Authentication Gates

None — authoring a markdown runbook required no external service auth. (The runbook itself documents the operator's GitHub OAuth + App-permission pre-conditions for the future live walkthrough.)

## Verification Results

| Check | Result |
|-------|--------|
| `17-VERIFICATION.md` exists | yes |
| `grep -cE "^### Scenario [0-9]+:" 17-VERIFICATION.md` | **13** (≥10 required; plan asked 12) |
| INBOX-01..09 each ≥1 match | 01:10, 02:2, 03:2, 04:2, 05:5, 06:4, 07:3, 08:5, 09:3 — all ≥1 |
| LM5 chrome strings present (EDIT/DELETE/FOLLOW/TODAY/BACK) | EDIT:1, DELETE:3, FOLLOW:1, TODAY:1, BACK:1 — all present |
| LM6 `NotificationList` present | 4 matches (Scenario 8) |
| Sign-off `Operator signature:` line | 1 match |
| STATE.md / ROADMAP.md / REQUIREMENTS.md touched | none (per objective) |

## Known Stubs

None introduced by this plan (docs-only). The runbook *documents* the two pre-existing 17-05 stubs (SubIssueRollup pin/reset write-back PATCH; context-files in-app +ATTACH wiring) inside Scenarios 5 and 7 as do-not-FAIL notes with API/github.com fallback verification — so the operator correctly classifies them as v2.1.x follow-ups rather than acceptance failures.

## Threat Flags

None — no new security-relevant surface (no code, no endpoints). The runbook's threat-relevant scenarios (Scenario 1 user-authorship-not-bot, Scenario 6 depth-2 cap, Scenario 7 path-traversal rejection, Scenario 9 body-never-rendered) verify mitigations already shipped in earlier plans (T-17-24/T-17-25 from the plan's register).

## Next Phase Readiness

- The operator runs all 13 scenarios on the live App Runner deploy (after merging Phase 17 + rebuilding/pushing the Tier-0 image), fills the Verdict table, and signs off.
- All PASS → set `status: passed` → `/gsd:verify-work 17` gate clears → Phase 17 ships.
- Any FAIL → set `status: failed`, log the failing scenario(s), and re-run `/gsd:plan-phase 17 --gaps`.

## Self-Check: PASSED

`17-VERIFICATION.md` exists on disk; all acceptance greps verified (13 scenarios, 9/9 INBOX IDs, LM5 chrome strings, LM6 NotificationList, sign-off line). No STATE.md / ROADMAP.md / REQUIREMENTS.md edits. Commit hash recorded post-commit below.

---
*Phase: 17-pc03-inbox-foundation*
*Plan: 08*
*Completed: 2026-05-26*
