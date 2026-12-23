---
created: 2026-05-21T00:00:00.000Z
updated: 2026-05-24
title: Run independent gsd-plan-checker review on Phases 10, 11, 12, 13, 14 plans
area: quality
priority: medium
status: out-of-lane-for-tier3-hygiene — requires gsd-plan-checker subagent spawns (orchestrator/parent task)
target_milestone: v2.1
discrepancy_source: 5 background plan-phase agent reports (Phases 10, 11, 12, 13, 14)
triage_log:
  - date: 2026-05-24
    by: v2.1 hygiene wave
    finding: |
      This is a GSD-tooling quality-process item, not a team-sync runtime task. It requires
      spawning 5 parallel gsd-plan-checker subagents — orchestrator-level work that belongs
      to the parent /gsd:autonomous v2.0 invocation, not a lane-restricted tier-3 hygiene agent.
      Correctly remains pending; should be picked up by the user / orchestrator before
      /gsd:execute-phase 10 fires, OR after a future v2.1 plan-phase wave.
files:
  - .planning/phases/10-github-auth-storage-hybrid-foundation/10-*-PLAN.md
  - .planning/phases/11-repo-read-path-conventions/11-*-PLAN.md
  - .planning/phases/12-repo-write-path-markdown-editor/12-*-PLAN.md
  - .planning/phases/13-app-runner-cdk-hosting-surface/13-*-PLAN.md
  - .planning/phases/14-ses-email-migration-secrets-wiring/14-*-PLAN.md
---

## Problem

All 5 background plan-phase agents (Phases 10, 11, 12, 13, 14) reported the same caveat:

> "Tool environment caveat: The Task/Agent tool for spawning gsd-pattern-mapper, gsd-phase-researcher, gsd-planner, gsd-plan-checker subagents was not available in this environment. I performed the pattern-mapper, researcher, planner, and plan-checker roles inline as the orchestrator. This produced the same artifact set but in a single context rather than 4 isolated subagent runs."

The workflow's design assumes 4 isolated subagent roles for independence. Inline execution still produces working artifacts (each agent self-checked against the workflow's `<quality_gate>` rules) but **loses the independent-review signal** that the plan-checker would provide as a separate context.

## Why deferred

Self-checks PASSED on all 5 phases. No known plan defects. Quality bar held via discipline. But the independence-of-review is a quality-process signal worth restoring before phases ship to production.

## v2.1 Solution

For each of the 5 phases, spawn a standalone `gsd-plan-checker` agent against the existing PLAN.md files (the agents now have access to the Task tool, assuming a non-restricted runtime):

```
Agent(
  description="Independent plan-check Phase 10",
  subagent_type="gsd-plan-checker",
  prompt="Review the plans at .planning/phases/10-*/10-*-PLAN.md against the workflow's <quality_gate> + <downstream_consumer> contracts. Flag any defects the original inline plan-checker pass might have missed."
)
```

Repeat for Phases 11, 12, 13, 14. Each spawn is independent; can run in parallel.

If a checker flags defects: route to gsd-planner for revision (one-iteration loop, same pattern as the original plan-phase workflow).

## Verification

Each phase has either:
- A clean plan-checker PASS verdict from a separate-context run, OR
- A revision commit applying the checker's feedback

Captured in `.planning/phases/{N}-*/PLAN-CHECK-{date}.md` for audit.

## Scope

5 parallel agent spawns; ~10-15 min each = ~15-30 min wall-clock if parallel. Suitable as a v2.1 pre-execute quality gate, or BEFORE `/gsd:execute-phase 10` fires if cautious.

## Alternative

If v2.1 is too late: spawn the 5 checker agents BEFORE the first /gsd:execute-phase invocation. The 5 phases haven't executed yet (only CONTEXT + plans are committed). Running independent checkers now is the safest path.
