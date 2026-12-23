---
title: "Add contributors field to v1 EDIT PROJECT modal"
created: 2026-05-22
target_milestone: v2.1
priority: low
source: "Phase 10 UAT bug #10 in .planning/UAT-BUG-LOG-2026-05-22.md (POLISH — surface gap exposed by v2 migration auth requirements)"
related:
  - code/src/components/ProjectForm.tsx (v1 EDIT modal)
  - code/src/app/api/projects/[id]/github/link/route.ts (migration auth check; requires isContributor || isCreator || host)
  - .planning/UAT-BUG-LOG-2026-05-22.md (bug #10)
---

# Add contributors field to v1 EDIT PROJECT modal

## Context

The v1 EDIT PROJECT modal (`ProjectForm.tsx`) has no UI for adding or removing project contributors. The only ways to change a project's contributor list today are:

1. Direct MongoDB write
2. The one-shot `add-project-contributor.ts` ops script (added during 2026-05-22 UAT session)
3. Be the creator + use the "add me as contributor" toggle on the migration wizard

Bugs #8 + #9 fixed in 2026-05-22 (`c04a2cd` + `df6d036`) made the migration flow more forgiving (creator can migrate without being a contributor; toggle defaults OFF), but the underlying gap — no first-class UI for managing contributors on an existing v1 project — remains.

This was a non-issue in v1 (contributors were rarely added post-creation) but is exposed by v2 migration auth requirements: a team member who didn't create the project but needs to migrate it must currently ask David or another host to grant them contributor status via the ops script.

## v2.1 work

Add to `ProjectForm.tsx` (visible only in EDIT mode):

- A contributors multi-select field populated from `/api/accounts`.
- Existing contributors pre-populated from `project.contributors`.
- On submit, diff against initial state and PATCH the project with `contributors` field.
- Server-side auth check on PATCH: only `host` role OR the project's `created_by` can modify contributors (rough parity with v2's own auth model — bug #9's `isCreator` branch suggests this is the right rule).

Note: the v2 migration wizard step 4 currently has an "add me as contributor" toggle that handles the inverse case (self-add at migrate time). Once this todo lands, that toggle can either stay (faster path for the most-common case) or be removed (canonicalize all contributor edits through the EDIT modal). v2.1 decision.

## Acceptance for closure

- v1 EDIT PROJECT modal has a contributors multi-select with pre-population + diff-and-submit.
- Server enforces host-OR-creator on contributor changes.
- v2 migration wizard's "add me" toggle is reviewed and either kept (with rationale) or removed.
- This todo is moved to `.planning/todos/done/`.

## Tags

`v2.1` `phase-10` `v1-edit-modal` `contributors` `surface-gap`
