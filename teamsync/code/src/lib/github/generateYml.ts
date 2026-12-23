/**
 * `.team-sync.yml` generator for the import flow (Phase 16 CONTEXT D-09 +
 * RESEARCH Q3). Pure function — no I/O. Output is fed to
 * `putRepoFileContents` by the `/api/projects/import` route.
 *
 * Output shape (D-09):
 *   ```yaml
 *   schema_version: 2
 *   classification: <user's pick>
 *   sections:
 *     - name: Notes
 *       path: notes/
 *       render: list
 *   ignore:
 *     - <every PROFILES default section path NOT in detected_sections>
 *     - <the Task-E build-artifact defaults: node_modules, dist, .next, .turbo,
 *        .cache, coverage, build — v2.0.5 E-07>
 *   ```
 *
 * **Critical: exhaustive `ignore:` list (D-09 + Pitfall 2).** The runtime
 * `buildSectionsFromProfile()` returns default sections for known
 * classifications (`coding`/`outreach`) — `ignore:` must list EVERY default
 * path not covered by `detected_sections` so the yml's `sections:` carries
 * the full render load. Otherwise the user sees ghost sections with empty
 * file lists.
 *
 * **Critical: render names are SHORT** (`list`/`grid`/`timeline`/`file_tree`)
 * per RESEARCH A7 — matches the parser's `VALID_RENDER_VALUES` (team-sync-yml.ts
 * line 119). The long-name `RenderKind` lives in `profile-schemas.ts` and is
 * the UI-side type, not the wire format.
 *
 * **Plan deviation (Rule 1 — bug fix):** The Plan 16-02 Task 1 action block
 * specifies `import { PROFILES } from '@/lib/profile-presets'`, but that
 * module's `PROFILES` exposes `files[]` (file-content scaffolds), not
 * `sections[]` with `path`. Iterating `section.path` requires the
 * `profile-schemas.ts` `PROFILES` registry — the same module
 * `conventions.ts::buildSectionsFromProfile` already uses. Importing from
 * `@/lib/github/profile-schemas` here is the only way to produce a
 * structurally-correct exhaustive `ignore:` list per D-09. Documented in
 * SUMMARY.md.
 */

import YAML from 'yaml';
import { PROFILES } from './profile-schemas';
import { isGsdRepo } from './conventions';
import type { DetectedRenderKind } from './detectSections';
import type { TreeEntry } from '@/models/RepoCache';

/**
 * Task-E default build-artifact ignore paths (v2.0.5 E-07). Every freshly
 * generated `.team-sync.yml` seeds `ignore:` with these so a repo's build /
 * cache output never renders as content — regardless of the chosen
 * classification. Stored WITHOUT trailing slash to match the rest of the
 * emitted (and parser-normalized) `ignore[]`; the classifier
 * (`matchesAnyIgnorePattern`) treats `dist` and `dist/` identically.
 *
 * NOT backfilled into already-generated ymls — only new imports pick these up.
 */
export const DEFAULT_ARTIFACT_IGNORE = [
  'node_modules',
  'dist',
  '.next',
  '.turbo',
  '.cache',
  'coverage',
  'build',
] as const;

/**
 * Static header comment block prepended to every generated yml. Mirrors the
 * profile-presets.ts header style — directs users to SETUP.md for override
 * docs.
 */
const HEADER = `# .team-sync.yml — auto-generated on TeamSync import.
#
# This repo was imported as a TeamSync project. The 'sections:' block below
# was detected from your repo's top-level folders (CONTEXT D-09 + D-09a). The
# 'ignore:' list nullifies the default profile templates so runtime sections
# come exclusively from this yml — edit either to customize.
#
# Render values:   list, grid, timeline, file_tree (parser-validated)
# Classification:  free-form string; aggregated across projects for analytics
#
# See SETUP.md "Per-repo .team-sync.yml override" section for the full schema.
`;

/**
 * Builds the union of all profile-default section paths across every
 * PROFILES entry. Empty paths (e.g., the Overview section at `path: ''`) are
 * excluded — `ignore: ['']` is meaningless to the renderer.
 */
function buildDefaultPathUnion(): Set<string> {
  const all = new Set<string>();
  for (const profile of Object.values(PROFILES)) {
    for (const section of profile.sections) {
      if (section.path !== '') all.add(section.path);
    }
  }
  return all;
}

/**
 * Generates a yml string from the import probe's chosen classification +
 * detected sections.
 *
 * Section path normalization: STRIPS trailing `/` from every section.path so
 * the emitted format matches the in-codebase PROFILES convention
 * (profile-schemas.ts) — which `applyTeamSyncYmlOverrides` (conventions.ts
 * line 244) appends `/` to before doing prefix-match against tree entries.
 *
 * Earlier (pre-2026-05-26) this function APPENDED `/`, but that produced
 * `e.path.startsWith('foo/' + '/')` → `startsWith('foo//')` → always-empty
 * file lists on the read side. Surfaced during the first example-org/23-street
 * live-deploy import (see .planning/PHASE-16-EMPTY-FOLDERS-BUG-2026-05-26.md).
 *
 * Returns the yml as `HEADER + '\n' + YAML.stringify(obj)`.
 */
export function generateYml(args: {
  classification: string;
  detected_sections: Array<{ name: string; path: string; render: string }>;
  /**
   * E-07 GSD+yml merge: the repo's recursive tree at import time. When
   * supplied AND the repo is GSD-shaped (`isGsdRepo` — a `.planning/` tree with
   * canonical artifacts), the generated yml emits `gsd: true` so GSD
   * `.planning/` rendering becomes PERSISTED, editable config rather than a
   * runtime-only detection. Omitted (or a non-GSD tree) → no `gsd` key, so
   * imports of ordinary repos are byte-identical to before. Optional so
   * existing call sites that don't (yet) thread the tree keep compiling and
   * emit no `gsd` field — existing ymls are never backfilled.
   */
  tree_entries?: TreeEntry[];
}): string {
  // Normalize detected paths (strip trailing slash for set lookup AND for the
  // emitted sections; both must match the no-trailing-slash PROFILES format).
  const detectedPaths = new Set(
    args.detected_sections.map((s) => s.path.replace(/\/$/, '')),
  );
  const defaultPaths = buildDefaultPathUnion();

  // Exhaustive ignore list: every PROFILES default not present in detected,
  // UNIONED with the Task-E build-artifact defaults (E-07). De-duped via Set
  // (a profile default that is also an artifact path appears once) and, as a
  // guard, artifact paths that somehow ARE a detected section are dropped so
  // we never ignore real content.
  const ignore = [
    ...new Set([
      ...[...defaultPaths].filter((p) => !detectedPaths.has(p)),
      ...DEFAULT_ARTIFACT_IGNORE.filter((p) => !detectedPaths.has(p)),
    ]),
  ].sort();

  // E-07 GSD+yml merge: persist GSD rendering as `gsd: true` when the imported
  // repo is GSD-shaped. Emitted right after classification (before sections) so
  // the flag reads at the top of the generated file. Only added for a detected
  // GSD tree — a non-GSD import (or a caller that doesn't pass the tree) emits
  // no `gsd` key, keeping ordinary-repo output unchanged.
  const gsd = args.tree_entries ? isGsdRepo(args.tree_entries) : false;

  const obj = {
    schema_version: 2,
    classification: args.classification,
    ...(gsd ? { gsd: true } : {}),
    sections: args.detected_sections.map((s) => ({
      name: s.name,
      path: s.path.replace(/\/$/, ''),
      // Render is passed through verbatim — caller (detectSections) supplies
      // SHORT names per RESEARCH A7. Type narrowing handled at the boundary.
      render: s.render as DetectedRenderKind,
    })),
    ignore,
  };

  return HEADER + '\n' + YAML.stringify(obj, { lineWidth: 0 });
}
