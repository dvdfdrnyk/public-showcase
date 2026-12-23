/**
 * Profile preset registry — canonical base repo structures for v2 projects.
 *
 * Per D-13 + D-14 in Phase 10 CONTEXT.md, every team-sync v2 project is migrated to
 * GitHub with one of two **profile presets** that define its standardized base
 * folder + file layout. The user-stated strategic direction (locked during D-14)
 * is to make the profile presets the canonical structures and treat per-repo
 * `.team-sync.yml` overrides as transitional. PC-01 Phase 11 emits telemetry on
 * deviations from canonical structure so we know what to absorb into profile
 * templates over time.
 *
 * Two profiles ship in v2.0 (MS Suite is intentionally deferred per OQ-05 / D-13):
 *   - `coding`   — README + docs/architecture.md + docs/development.md + src/ + tests/ + .team-sync.yml
 *   - `outreach` — README + contacts/ + conversations/ + notes/ + pipelines/ + .team-sync.yml
 *
 * **v2.1 desync resolution (Option A: Phase 11 section spec is authoritative).**
 * The `coding` profile scaffold was previously [README, docs/.gitkeep,
 * src/.gitkeep, .team-sync.yml] but Phase 11's `profile-schemas.ts` D-05
 * default sections expect [docs/architecture.md, docs/development.md,
 * src/.gitkeep, tests/.gitkeep]. A fresh migration produced a repo that
 * tripped `missing_required_file` + extra-`docs/.gitkeep` deviations on
 * every render. The scaffold below is now aligned with Phase 11's expected
 * structure so a fresh-migrated coding repo produces zero deviations.
 * Closes 2026-05-22-v21-phase-10-11-scaffold-desync.md.
 *
 * **Outreach desync (deferred).** Phase 11's `profile-schemas.ts` outreach
 * sections are [contacts, interactions, notes] (no `conversations/`, no
 * `pipelines/`). The scaffold below still includes all four legacy
 * directories. Aligning them is a separate v2.1 wave because the rename
 * `conversations → interactions` would orphan existing user data — needs a
 * migration story, not just a constant edit. Tracked separately if/when a
 * production outreach repo surfaces the friction.
 *
 * Templates may contain `{{varname}}` placeholders that are interpolated at
 * scaffold-time via `renderTemplate(content, { ... })`. Currently supported vars:
 *   - {{title}}        — project title
 *   - {{description}}  — project description
 *
 * Consumed by:
 *   - `code/src/app/api/projects/[id]/github/preview/route.ts` (Plan 10-04 T3) —
 *     iterates `PROFILES[profile].files` to build the per-file 3-way merge entries.
 *   - `code/src/app/api/projects/[id]/github/link/route.ts` (Plan 10-04 T4) —
 *     validates `scaffold_files` count against `PROFILES[profile].files.length`.
 *   - `code/src/components/MigrateRepoWizard.tsx` (Plan 10-04 T7) — renders
 *     profile-pick radio cards in step 2 and resolves Customize textarea defaults
 *     via `renderTemplate`.
 *
 * Pattern anchor: `code/src/lib/upload-constants.ts` (static-data module — safe
 * to import in both client and server code; no runtime side effects).
 */

export interface ProfileFile {
  path: string;
  content: string;
  description: string;
}

export interface Profile {
  id: 'coding' | 'outreach';
  name: string;
  description: string;
  files: ProfileFile[];
}

export const CODING_PROFILE: Profile = {
  id: 'coding',
  name: 'Coding Project',
  description:
    'Standard structure for a code project: README, docs/architecture.md, docs/development.md, src/, tests/, .team-sync.yml.',
  files: [
    {
      path: 'README.md',
      content: '# {{title}}\n\n{{description}}\n\n## Getting Started\n\n_TODO_\n',
      description: 'Project intro and entry point.',
    },
    {
      path: 'docs/architecture.md',
      content:
        '# Architecture\n\n_How {{title}} is structured. Replace this template with real content._\n\n## Components\n\n- _TODO_\n\n## Data flow\n\n- _TODO_\n',
      description:
        'Architecture overview. Phase 11 renders docs/*.md as an accordion under the Docs section.',
    },
    {
      path: 'docs/development.md',
      content:
        '# Development\n\n_How to work on {{title}} locally. Replace this template with real content._\n\n## Setup\n\n- _TODO_\n\n## Common tasks\n\n- _TODO_\n',
      description:
        'Local dev setup + common tasks. Phase 11 renders alongside architecture.md in the Docs accordion.',
    },
    {
      path: 'src/.gitkeep',
      content: '',
      description: 'src/ folder placeholder. Phase 11 renders as the Code file-tree section.',
    },
    {
      path: 'tests/.gitkeep',
      content: '',
      description: 'tests/ folder placeholder. Phase 11 renders as the Tests file-tree section.',
    },
    {
      path: '.team-sync.yml',
      content: `schema_version: 1
profile: coding

# Override defaults below. Two things to know:
#
#   sections:           merges into the default 'coding' section list by
#                       matching 'path'. An entry with 'path: docs' REPLACES
#                       the default Docs section; an entry with a path that's
#                       not in defaults is APPENDED at the end. The Overview /
#                       Code / Tests defaults stay visible unless you override
#                       them by path (or list their paths under 'ignore:').
#
#   render_overrides:   patches default sections in place. Safe to use for one
#                       override at a time without losing the other defaults.
#
#   ignore:             hides default sections you don't want shown. List the
#                       paths to hide.
#
# See SETUP.md for the full schema.
`,
      description:
        "Optional per-repo override file (D-14 — transitional). sections: merges into defaults by path match; render_overrides: patches in place; ignore: hides defaults.",
    },
  ],
};

export const OUTREACH_PROFILE: Profile = {
  id: 'outreach',
  name: 'Outreach (CRM-style)',
  description:
    'Standard structure for an outreach project: contacts/, conversations/, notes/, pipelines/.',
  files: [
    {
      path: 'README.md',
      content: '# {{title}}\n\n{{description}}\n\n## Active Pipelines\n\n_TODO_\n',
      description: 'Outreach project intro.',
    },
    {
      path: 'contacts/.gitkeep',
      content: '',
      description: 'Per-contact markdown files.',
    },
    {
      path: 'conversations/.gitkeep',
      content: '',
      description: 'Conversation logs.',
    },
    {
      path: 'notes/.gitkeep',
      content: '',
      description: 'Free-form notes.',
    },
    {
      path: 'pipelines/.gitkeep',
      content: '',
      description: 'Pipeline definitions.',
    },
    {
      path: '.team-sync.yml',
      content: `schema_version: 1
profile: outreach

# Override defaults below. Two things to know:
#
#   sections:           merges into the default 'outreach' section list by
#                       matching 'path'. An entry with 'path: contacts'
#                       REPLACES the default Contacts section; an entry with
#                       a path that's not in defaults is APPENDED at the end.
#                       The Contacts / Conversations / Notes / Pipelines
#                       defaults stay visible unless you override them by path
#                       (or list their paths under 'ignore:').
#
#   render_overrides:   patches default sections in place. Safe to use for one
#                       override at a time without losing the other defaults.
#
#   ignore:             hides default sections you don't want shown. List the
#                       paths to hide.
#
# See SETUP.md for the full schema.
`,
      description:
        "Optional per-repo override. sections: merges into defaults by path match; render_overrides: patches in place; ignore: hides defaults.",
    },
  ],
};

export const PROFILES = {
  coding: CODING_PROFILE,
  outreach: OUTREACH_PROFILE,
} as const;

/**
 * Interpolates `{{varname}}` placeholders in `content` using values from `vars`.
 * Unknown variables are replaced with the empty string (matches Mustache-lite
 * semantics; intentional — keeps templates forgiving when a project lacks a
 * description, etc.).
 *
 * @example
 *   renderTemplate('Hi {{name}}', { name: 'Dave' }) === 'Hi Dave'
 *   renderTemplate('Hi {{name}}', {})               === 'Hi '
 */
export function renderTemplate(
  content: string,
  vars: Record<string, string>,
): string {
  return content.replace(/\{\{(\w+)\}\}/g, (_, k) => vars[k] ?? '');
}
