---
title: "Investigate C-20 (multi-project-per-repo + path_prefix) for monorepo support — target v2.1.x"
created: 2026-07-07
target_milestone: "v2.1.x"
priority: medium
trigger: "After the v2.0.5 buildout completes. Surfaced by E-11 changelog scoping (2026-07-07): 23-street is a monorepo with independently-versioned sub-projects (website v3, mca-parser v1, risk-engine v2) sharing infra. Git can tag these via prefixed tags (website/v3.0.0 etc.), but TeamSync's 1:1 repo↔project model can't split one repo into per-sub-project views."
related:
  - .planning/E-11-teamsync-cli-integration-SPEC.md (§4.1 monorepo note)
  - C-20 (multi-repo/multi-project-per-repo, deferred from v2.0)
  - v2.1 accepted debt: subfolder mapping (path_prefix, multi-project-per-repo)
---

# Investigate C-20 for monorepo support (v2.1.x)

The user wants to investigate, **after the v2.0.5 buildout**, how difficult it would be to add **C-20** (multi-project-per-repo + `path_prefix` subfolder mapping) into a v2.1.x release.

**Why:** 23-street is a monorepo containing multiple sub-projects that share infrastructure and version independently (e.g. website v3, mca-parser v1, risk-engine v2). Git handles this fine via prefixed tags (`website/v3.0.0`, `mca-parser/v1.2.0`, …), but TeamSync v2.0 is **1:1 repo↔project**, so it can't present one repo as several independently-versioned project views. v2.0.5's E-11 changelog therefore treats a monorepo as **one date-bucketed stream** (entries tag the sub-project) as the interim.

**Scope to investigate:** how hard is it to (a) map `path_prefix` subfolders of one repo to distinct TeamSync projects, (b) key each project's changelog + activity off its sub-path and prefixed tags, (c) render them as separate project pages. Output: a difficulty/effort estimate + a go/no-go for scheduling C-20 into v2.1.x.
