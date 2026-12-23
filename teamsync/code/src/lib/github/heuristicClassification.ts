/**
 * Heuristic classification picker — inspects a repo's top-level tree to
 * suggest a default `classification` for the import sub-modal's dropdown
 * (Phase 16 CONTEXT D-13).
 *
 * Pure function: input is the depth-1 tree entries already fetched by the
 * `/api/github/import/preview` route. No I/O.
 *
 * Decision tree (D-13):
 *   - Repo contains any of `contacts`, `interactions`, `outreach`, `crm` →
 *     return `'outreach'` (precedence over coding markers).
 *   - Repo contains any of `src`, `tests`, `package.json`, `pyproject.toml`,
 *     `cargo.toml`, `go.mod`, `gemfile` → return `'coding'`.
 *   - Otherwise → return `'coding'` (default).
 *
 * The picker only seeds the dropdown's initial value; the user can override
 * with any free-form string per D-12.
 *
 * Module-scope constants mirror the conventions.ts §142 `expectedRootFiles`
 * pattern: hoisted Sets for O(1) lookups, no re-allocation per call.
 */

/** Outreach markers (D-13) — case-insensitive folder/file name matches at repo root. */
const OUTREACH_MARKERS = new Set([
  'contacts',
  'interactions',
  'outreach',
  'crm',
]);

/** Coding markers (D-13) — case-insensitive folder/file name matches at repo root. */
const CODING_MARKERS = new Set([
  'src',
  'tests',
  'package.json',
  'pyproject.toml',
  'cargo.toml',
  'go.mod',
  'gemfile',
]);

/**
 * Returns the heuristic classification for a repo based on its depth-1
 * tree entries. Outreach takes precedence when both classes of markers
 * are present.
 */
export function heuristicClassification(args: {
  tree_entries: Array<{ path: string; type: 'blob' | 'tree' }>;
}): 'coding' | 'outreach' {
  const paths = new Set<string>();
  for (const entry of args.tree_entries) {
    paths.add(entry.path.toLowerCase());
  }

  for (const marker of OUTREACH_MARKERS) {
    if (paths.has(marker)) return 'outreach';
  }
  for (const marker of CODING_MARKERS) {
    if (paths.has(marker)) return 'coding';
  }
  return 'coding'; // D-13 default
}
