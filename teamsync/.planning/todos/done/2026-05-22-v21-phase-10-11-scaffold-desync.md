---
resolution_commit: 6f9e82e
title: "Reconcile Phase 10 profile-presets and Phase 11 profile-schemas scaffold lists"
created: 2026-05-22
target_milestone: v2.1
priority: medium
source: "Phase 11 UAT bug #16 in .planning/UAT-BUG-LOG-2026-05-22.md (HIGH — desync flagged by Phase 11 PATTERNS §6; not surfaced via user-visible regression)"
related:
  - code/src/lib/profile-presets.ts (Phase 10 scaffold templates)
  - code/src/lib/github/profile-schemas.ts (Phase 11 default section spec)
  - .planning/phases/10-github-auth-storage-hybrid-foundation/10-04-PLAN.md (T1 scaffold list)
  - .planning/phases/11-repo-read-path-conventions/11-CONTEXT.md (D-05 default sections)
  - .planning/phases/11-repo-read-path-conventions/PATTERNS.md (§6 — flagged at plan time, no follow-up filed)
---

# Reconcile Phase 10 scaffold list with Phase 11 default sections

## Context

Phase 10 (`code/src/lib/profile-presets.ts`) scaffolds the `coding` profile with:

- `README.md`
- `docs/.gitkeep`
- `src/.gitkeep`
- `.team-sync.yml`

Phase 11 (`code/src/lib/github/profile-schemas.ts` D-05 default sections) expects the coding repo to contain:

- `README.md` (Overview)
- `docs/architecture.md` + `docs/development.md` (Docs)
- `src/.gitkeep` (Code)
- `tests/.gitkeep` (Tests)

The result: a fresh migration leaves the repo with `docs/.gitkeep` (no `architecture.md` / `development.md`) and no `tests/` folder at all. Phase 11's `buildSectionsFromProfile` then emits convention deviations on every fresh-scaffolded repo: missing `tests/`, missing docs files, extra `docs/.gitkeep`. Banner appears but is non-blocking for v2.0 functionality.

Phase 11 PATTERNS.md §6 flagged the divergence at plan time but no remediation plan was filed.

## v2.1 work

Pick ONE direction and apply across both modules so the scaffold + the default expectations agree:

### Option A — Phase 11 default sections are authoritative

- Update `profile-presets.ts` coding scaffold to:
  - `README.md`
  - `docs/architecture.md` (with placeholder template content)
  - `docs/development.md` (with placeholder template content)
  - `src/.gitkeep`
  - `tests/.gitkeep`
  - `.team-sync.yml`
- Add the two new docs entries to `MigrateRepoWizard` step 3 preview.
- Update Plan 10-04 T3 (preview route) to enumerate the new scaffold list.
- Drop `docs/.gitkeep` (replaced by the two real docs files).

### Option B — Phase 10 scaffold is authoritative

- Update `profile-schemas.ts` D-05 default coding sections to expect:
  - Overview = README.md
  - Code = `src/`
  - (Drop the Docs and Tests defaults; sections only appear when user populates them.)
- Update deviation detection so the missing `tests/` no longer surfaces as a deviation on fresh-migrated repos.

### Option C — Move both to a shared registry (preferred)

Create `code/src/lib/profile-registry.ts` as the single source of truth for: scaffolded files, default sections, deviation rules. Both Phase 10 + Phase 11 consume it. Eliminates structural divergence at the source.

## Acceptance for closure

- A fresh-migrated coding repo produces zero convention deviations after UAT-1a flow.
- `profile-presets.ts` and `profile-schemas.ts` share a single source of truth OR each file documents which other file it must stay in sync with + tests assert the agreement.
- This todo is moved to `.planning/todos/done/`.

## Tags

`v2.1` `phase-10` `phase-11` `scaffold-desync` `tech-debt`
