/**
 * Section auto-detection — scans a repo's depth-1 tree and emits a section
 * list ready for `.team-sync.yml` `sections:` (Phase 16 CONTEXT D-09 + D-09a).
 *
 * Pure function: input is already-fetched tree entries (no I/O). The probe
 * route fetches via Octokit, the create route uses the same already-validated
 * data — keeps this module trivially testable.
 *
 * Build-artifact exclusion list (RESEARCH Q1 + 16-PLAN extended list):
 *   `.git`, `.github`, `.vscode`, `.idea`, `node_modules`, `dist`, `.next`,
 *   `coverage`, `.cache`, `target`, `__pycache__`, `.venv`, `venv`, `.tox`,
 *   `build`, `out`, `.vercel`, `.turbo`, `.husky`, `vendor`, `tmp`,
 *   `.serverless`, `.parcel-cache`
 *
 * [CITED: github.com/github/gitignore] — these match the standard `.gitignore`
 * templates GitHub publishes for Node, Python, Rust, Go, JVM, and tooling
 * ecosystems. The CONTEXT D-09 list is the subset; the additions close
 * ecosystem gaps without false positives.
 *
 * Render-kind heuristics (D-09a) — folder-name match (case-insensitive,
 * exact match on the folder's basename):
 *   - `notes | journal | log | diary` → `list`
 *   - `contacts | people | members | team | customers` → `grid`
 *   - `interactions | events | meetings | calls | history | timeline` → `timeline`
 *   - `docs | documentation | guides | references` → `file_tree`
 *   - any other folder → `file_tree` (default fallback)
 *
 * **Render names are SHORT** (`list` / `grid` / `timeline` / `file_tree`) per
 * RESEARCH A7 to match the yml parser's `VALID_RENDER_VALUES` line 119 of
 * `team-sync-yml.ts`. The TypeScript `RenderKind` (`profile-schemas.ts` line
 * 25-31) uses LONG names — that is the UI-side type, not the wire format.
 * `generateYml.ts` consumes this module's output directly and emits short
 * names verbatim.
 */

/**
 * Short-name render kind emitted by this module. Matches the yml parser's
 * `VALID_RENDER_VALUES` (team-sync-yml.ts line 119). Distinct from the
 * UI-side `RenderKind` long-name union in `profile-schemas.ts`.
 */
export type DetectedRenderKind = 'list' | 'grid' | 'timeline' | 'file_tree';

/**
 * Heuristic render mapping per D-09a. Folder basenames are lowercased before
 * lookup. Unmapped folders fall through to `'file_tree'`.
 */
const RENDER_HEURISTICS: Record<string, DetectedRenderKind> = {
  // list (notes / journal / log / diary)
  notes: 'list',
  journal: 'list',
  log: 'list',
  diary: 'list',
  // grid (contacts / people / members / team / customers)
  contacts: 'grid',
  people: 'grid',
  members: 'grid',
  team: 'grid',
  customers: 'grid',
  // timeline (interactions / events / meetings / calls / history / timeline)
  interactions: 'timeline',
  events: 'timeline',
  meetings: 'timeline',
  calls: 'timeline',
  history: 'timeline',
  timeline: 'timeline',
  // file_tree (docs / documentation / guides / references)
  docs: 'file_tree',
  documentation: 'file_tree',
  guides: 'file_tree',
  references: 'file_tree',
};

/**
 * Build-artifact / cache / editor folder exclusions (RESEARCH Q1 extended
 * beyond the CONTEXT D-09 baseline). Folders matching one of these names
 * at the repo root are never emitted as sections. Exactly 23 entries —
 * Plan 16-02 Task 1 acceptance gate checks this list.
 */
export const BUILD_ARTIFACT_FOLDERS = new Set([
  '.git',
  '.github',
  '.vscode',
  '.idea',
  'node_modules',
  'dist',
  '.next',
  'coverage',
  '.cache',
  'target',
  '__pycache__',
  '.venv',
  'venv',
  '.tox',
  'build',
  'out',
  '.vercel',
  '.turbo',
  '.husky',
  'vendor',
  'tmp',
  '.serverless',
  '.parcel-cache',
]);

/**
 * Dot-folders that ARE meaningful content and must survive the
 * "drop everything starting with `.`" filter (v2.0.5 E-07). A default GSD
 * repo keeps its planning artifacts in `.planning/`; without this allowlist
 * that folder was silently dropped and could never become a section. Kept
 * deliberately tiny — only folders we know carry renderable content belong
 * here (build-artifact / editor dot-folders stay in BUILD_ARTIFACT_FOLDERS).
 */
export const RENDERABLE_DOT_FOLDERS = new Set(['.planning']);

/**
 * Title-cases a folder name for use as a section's display `name`.
 *
 * Replaces hyphens and underscores with spaces, then capitalizes each
 * word's first letter. Examples:
 *   - `notes` → `Notes`
 *   - `team_members` → `Team Members`
 *   - `outreach-history` → `Outreach History`
 */
function titleCase(s: string): string {
  return s
    .replace(/[-_]/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

/**
 * Detects content sections from a repo's depth-1 tree entries.
 *
 * Filters in this order:
 *   1. Only `type === 'tree'` (folders, not blobs).
 *   2. Not in `BUILD_ARTIFACT_FOLDERS`.
 *   3. Not starting with `.` UNLESS in `RENDERABLE_DOT_FOLDERS` (hides other
 *      hidden dirs — `.husky` etc. are already in the build-artifact list;
 *      this catches everything else — but lets `.planning/` (GSD) through so
 *      it can become a section).
 *
 * For each remaining folder, maps:
 *   - `name`: Title-cased folder name.
 *   - `path`: the folder name verbatim (no trailing slash; `generateYml.ts`
 *     normalizes to `path/` on yml emit).
 *   - `render`: looked up case-insensitively in `RENDER_HEURISTICS`; defaults
 *     to `'file_tree'`.
 */
export function detectSections(args: {
  tree_entries: Array<{ path: string; type: 'blob' | 'tree' }>;
}): Array<{ name: string; path: string; render: DetectedRenderKind }> {
  return args.tree_entries
    .filter((e) => e.type === 'tree')
    .filter((e) => !BUILD_ARTIFACT_FOLDERS.has(e.path))
    .filter((e) => !e.path.startsWith('.') || RENDERABLE_DOT_FOLDERS.has(e.path))
    .map((e) => ({
      name: titleCase(e.path),
      path: e.path,
      render: RENDER_HEURISTICS[e.path.toLowerCase()] ?? 'file_tree',
    }));
}
