---
created: 2026-07-06T14:40:00.000Z
title: Human-readable project slug URLs (/projects/23-street instead of the raw id)
area: ux
files:
  - code/src/models/Project.ts
  - code/src/lib/slugify.ts
  - code/src/app/projects/[id]/page.tsx
  - code/src/app/api/projects/[id]/route.ts
---

## Problem

Project detail URLs use the raw MongoDB `_id`
(`/projects/6640…`), which is opaque and ugly. The user wants clean URLs like
`/projects/23-street/...`.

Slugs already exist **for tags** (`Project.ts:36` `tags: { slug, label }`,
`slugify.ts` helper) but there is **no project-level slug field** — that's the
missing piece the user correctly identified ("adding an additional column to
store this slug").

## Solution (staged — needs a data migration)

1. Add a `slug: string` field to the Project schema with a **unique index**;
   derive it from the project name via the existing `lib/slugify.ts`, with
   collision handling (`-2`, `-3`, …).
2. **Backfill** all existing projects with a slug (one-off script; the app talks
   to the same Atlas cluster in dev + prod — coordinate with the operator, and
   note AWS/Atlas gates).
3. Resolve `/projects/[id]` by slug OR id (accept both during transition;
   redirect id → slug for canonical URLs). Update the route param + all internal
   `<Link href>` builders and any API callers.
4. Handle rename → slug change (keep the old slug as a redirect alias, or
   freeze the slug at creation — decide during planning).

## Notes

- Reuse `lib/slugify.ts`; do NOT hand-roll slugging.
- This is a v2.0.4+ feature, not a v2.0.3 blocker. Pairs with the
  `?tab=` persistence item (`2026-07-06-persist-active-project-tab-in-url.md`).
- Consider `/gsd:spec-phase` for this — it touches the data model, a migration,
  routing, and every internal link.

## Origin

Raised during the 2026-07-03 layout-reorg visual sweep (2026-07-06), alongside
the tab-persistence finding.

## Status — 2026-07-06 (v2.0.4 batch)

**Code SHIPPED** (commit `f7f65a6`): `slug` sparse-unique field + freeze-on-create
pre-save hook + `resolveProjectByIdOrSlug` (id-or-slug, backward-compatible) +
canonical id→slug redirect + slug-preferred internal links. `code/scripts/backfill-project-slugs.mjs`
is written (idempotent, `--dry-run`) but **NOT run**.

**Remaining = step 2 only (operator-gated):** run the backfill against the shared
Atlas cluster — `pnpm tsx code/scripts/backfill-project-slugs.mjs` (dry-run first).
Until then, NEW projects get slugs via the hook; existing projects fall back to
`_id` (both resolve). This todo now tracks only that backfill.
