---
created: 2026-05-21
updated: 2026-05-24
target_milestone: v2.1
source: post-plan-check 2026-05-21 H-2 (gsd-plan-checker independent review of Phase 13)
priority: low
status: out-of-lane-for-tier3-hygiene — user/orchestrator decision; touches 41 plan files + GSD config
type: cross-phase-convention-audit
triage_log:
  - date: 2026-05-24
    by: v2.1 hygiene wave
    finding: |
      This is a GSD-tooling convention question (option 1: alias execute=auto; option 2: sed
      across 196 task declarations in 41 plans; option 3: extend GSD planner schema). The
      decision belongs to the user / GSD framework maintainer, not a lane-restricted hygiene
      agent. Correctly remains pending; should be resolved before the first v2.1 plan-phase
      wave so future plans follow it consistently.
---

# v2.1 Audit: Task type="execute" — confirm or migrate

## Background

The independent plan-checker run on Phase 13 (2026-05-21) flagged 30 task definitions using
`<task ... type="execute">` as non-standard. The GSD reference enum (per the planner role
config) lists allowed values as `auto`, `checkpoint:*`, `tdd`.

A repo-wide grep at the time of Phase 13 revision confirmed the same `type="execute"` is
used across ALL v2.0 plans:

- **196 occurrences across 41 plan files**
- All 6 v2.0 phases (10, 11, 12, 13, 14, 15) use this uniformly

This is the project's de-facto convention. Renaming only Phase 13 in response to
plan-check H-2 would create cross-phase inconsistency right before `/gsd:autonomous v2.0`
fires. Decision: **keep `type="execute"` in Phase 13**; defer the cross-phase audit to
v2.1.

## The v2.1 question

Decide one of:

1. **Confirm `execute` is a project alias for `auto`** — document this in the project's
   gsd config / planner role guidance. No file changes needed in v2.0 plans.

2. **Migrate all 196 task declarations** from `type="execute"` to `type="auto"` (with
   `checkpoint:cdk-diff` for AWS-touching tasks like Phase 13 plans 04-7 and 02-10). This
   would be a mechanical sed across 41 files.

3. **Adopt `execute` formally** as a project-specific extension and update the planner
   role to accept it. Requires updating the GSD reference docs.

## Resolution trigger

Before the first v2.1 phase planning round runs. Whichever direction is chosen, future
plans should follow it consistently.

## What was NOT changed

Phase 13's 30 task declarations were left as `type="execute"` during the 2026-05-21
post-plan-check revision pass. The narrow IAM grant fix (D-NEW-13-A) and M-1/M-2/L-3
runbook fixes landed in commits `0623d6b` (13-02) and `f7caad4` (13-05). Task-type
question was scoped out per "keep cross-phase consistency" rule.
