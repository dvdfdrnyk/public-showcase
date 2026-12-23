---
title: "Subfolder mapping — let multiple team-sync Projects share one GitHub repo via path_prefix"
created: 2026-05-21
target_milestone: v2.1
priority: medium
source: "User design discussion during Phase 11 UAT setup (2026-05-21) — `teamsync-modules` repo intended as canonical content hub with presets/{coding,outreach} + guides/ + resources/ subfolders"
related:
  - .planning/phases/11-repo-read-path-conventions/11-CONTEXT.md (D-01 Hybrid Trees+Contents; D-02 RepoCache schema)
  - .planning/phases/11-repo-read-path-conventions/11-02-PLAN.md (cache.ts getOrFetchTree + buildSectionsFromProfile)
  - .planning/phases/11-repo-read-path-conventions/11-03-PLAN.md (/structure route)
  - .planning/phases/10-github-auth-storage-hybrid-foundation/10-CONTEXT.md (D-12 wizard repo picker)
  - code/src/models/Project.ts (github_repos schema — current shape)
  - .planning/research/V2-SCOPING-REGISTRY.md (PC-04 modules/Guides/Resources scope)
---

# Subfolder mapping — multi-project-per-repo via path_prefix

## Context

Phase 11 v2.0 ships a **strictly 1:1 mapping between team-sync Project and GitHub repo root**:

- `Project.github_repos: Array<{ owner, name, default_branch }>` — no `path_prefix`.
- `getOrFetchTree({owner, name, ref})` fetches the **entire repo tree** from the root via the GitHub Trees API with `recursive=1`.
- `buildSectionsFromProfile` filters paths like `'docs'`, `'src'`, `'contacts'` **relative to the repo root**.
- The `coding` profile's Overview section explicitly requires `README.md` at the repo root.

The locked PC-01 constraint that drove this is "1 repo = 1 project" — a deliberate v2.0 simplification.

## The user-surfaced design concern

During Phase 11 UAT setup (2026-05-21), the user pushed back on creating dedicated test repos per profile and proposed instead a content-hub model:

```
example-org/teamsync-modules/
├── presets/
│   ├── coding/        ← coding-profile project root
│   └── outreach/      ← outreach-profile project root
├── guides/            ← PC-04 Guides modules (future)
└── resources/         ← PC-04 Resources modules (future)
```

The vision: **one canonical repo** (`teamsync-modules`) holds all shared org content categories — presets, guides, resources, possibly more. Multiple team-sync Projects each link to a different subfolder.

This collapses the "every team-sync project needs a dedicated GitHub repo" friction, which becomes acute as teams scale (a 50-project team would need 50 repos under v2.0's model).

## Why this is out of scope for v2.0

Making subfolder mapping work requires layered changes:

1. **Schema migration:** add optional `github_repos[].path_prefix: string` (default `''` = repo root). Backward-compatible (existing rows default to repo-rooted).
2. **Cache key change:** RepoCache `{owner, name, path, ref}` → `{owner, name, path, ref, path_prefix}` — to prevent collision when one repo serves multiple Projects. Compound unique index needs rebuild.
3. **Lib change:** `getOrFetchTree` continues fetching the full tree (Trees API doesn't filter by subpath), but `buildSectionsFromProfile` must prepend `path_prefix` to every section's `path` filter, AND must strip the prefix from rendered paths so the section list shows clean labels.
4. **`detectDeviations` change:** scaffold_files like `'README.md'` must be checked against `${path_prefix}/README.md` in the tree, not against repo root.
5. **Wizard UI change:** Phase 10's migrate-repo wizard needs a subfolder picker after repo selection. UX consideration: pre-populate the picker by detecting existing subfolders that look like profile scaffolds (e.g., contain a `README.md` + matching profile structure).
6. **`.team-sync.yml` placement:** does the yml live at the repo root or per-subfolder? Per-subfolder is more aligned with the model but requires re-thinking D-10's "schema_version is global" assumption.
7. **Cross-tab BroadcastChannel naming:** current channel `project_repo:${owner}/${name}` collides when two projects share a repo. Bump to `project_repo:${owner}/${name}/${path_prefix}` or similar.
8. **Convention deviation throttle key:** currently `${owner}/${name}:${type}:${actual}:${hourBucket}` — same collision issue; add `path_prefix` to the dedupe key.
9. **Audit log:** convention_deviation_observed + team_sync_yml_* + github_rate_limit_reached entries should include `path_prefix` so the operator can disambiguate per-project audits within a shared repo.

That's a non-trivial change set — multi-day effort touching 5+ files across Phase 11's lib layer + wizard UI + schema migration.

## Decision context

- v2.0 already shipped with the 1:1 constraint; we don't want to retrofit Phase 11 mid-cycle.
- v2.1's planned scope (PC-03 inbox, PC-04 modules + Guides + Resources, PC-06 wikilinks, PC-05 timeline) is naturally where `teamsync-modules` becomes load-bearing. Subfolder mapping is a co-requisite for PC-04 if it's going to share the same repo.
- An alternative simpler design — **branch mapping** (same repo, different default_branch per project) — was considered and rejected: it requires rebasing branches to share commits, doesn't match the natural "presets vs guides vs resources" mental model, and pollutes the repo's branch list.

## Suggested v2.1 work-shape

- **Spec phase first** — formalize the model (path_prefix vs branch vs separate repos), pick the canonical layout for `teamsync-modules`, decide how `.team-sync.yml` placement works.
- **Schema migration** as wave 1.
- **Lib + cache + audit changes** as wave 2.
- **Wizard UI subfolder picker** as wave 3.
- **Re-UAT** against the same 9 Phase 11 UAT scenarios, plus a new "two projects share one repo" scenario.

## Triggered todos this unblocks

- PC-04 modules+Guides+Resources can proceed naturally — they all live as subfolders of `teamsync-modules` rather than each needing their own repo.
- The `.uat-fixtures/` two-repo workaround used in 2026-05-21 Phase 11 UAT can be consolidated back to one repo once subfolder mapping ships.
