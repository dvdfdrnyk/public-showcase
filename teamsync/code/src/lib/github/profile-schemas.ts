/**
 * Profile schemas — canonical render-time specs for the two Phase 11 profile
 * presets (CONTEXT D-05 + D-06 + D-08; RESEARCH Q14).
 *
 * **Authoritative spec for Phase 11 (rendering side).** Phase 10's
 * `code/src/lib/profile-presets.ts` is the SCAFFOLD spec (file contents that
 * the wizard writes at repo-init). These two modules coexist:
 *   - `profile-presets.ts` — file-contents templates used at scaffold time
 *     (Phase 10 wizard, Plan 10-04).
 *   - `profile-schemas.ts` — render-time section structure + frontmatter
 *     validation rules + allowed-file-extension allowlist (Phase 11).
 * Future Phase 11.x can migrate the wizard to import from `profile-schemas.ts`,
 * but that is out of Phase 11 scope.
 *
 * Pattern anchor: `code/src/lib/upload-constants.ts` — pure static module,
 * with one server-side helper (`parseFrontmatter`) that delegates to the
 * `yaml` lib. Safe to import from server components, route handlers, and
 * other server-side libs; the `yaml` import is bundler-stripped from any
 * incidental client-side import chain because it has no React surface.
 */
import YAML from 'yaml';

export type ProfileId = 'coding' | 'outreach';

export type RenderKind =
  | 'overview'
  | 'docs_accordion'
  | 'file_tree'
  | 'contacts_grid'
  | 'interactions_timeline'
  | 'notes_list';

/**
 * A single frontmatter field constraint declared on a profile section.
 * Outreach profile uses these (D-08); coding profile sections declare none.
 */
export interface ProfileFrontmatterField {
  key: string;
  required: boolean;
  type: 'string' | 'number' | 'date' | 'enum';
  /** Allowed values when `type === 'enum'`. */
  enum_values?: string[];
}

/**
 * One section in a profile spec. The `path` is repo-relative — empty string ''
 * means the repo root (used for the README-driven Overview section).
 */
export interface ProfileSection {
  name: string;
  render: RenderKind;
  /** Repo-relative folder path; '' = repo root. */
  path: string;
  /** Files required for this section to render fully (e.g., README.md for Overview). */
  required_files?: string[];
  /** Frontmatter validation rules for `.md` files in this section (outreach only). */
  frontmatter?: ProfileFrontmatterField[];
}

export interface Profile {
  id: ProfileId;
  /**
   * Files the wizard scaffolds at repo init. Phase 11 `detectDeviations`
   * also uses this list to flag `missing_required_file` deviations when an
   * expected scaffold path is absent from the observed tree.
   */
  scaffold_files: string[];
  sections: ProfileSection[];
}

/**
 * RESEARCH Q14 — centralized renderable extensions (originally Phase 11's
 * inline-render allowlist; extended 2026-05-26 by the Phase 16 follow-up
 * "Show non-renderable files" feature). Used by:
 *   - `/api/projects/[id]/repo/file` (Plan 11-03) — returns 415 for files
 *     that are NOT renderable (i.e., `classifyFile(...) !== 'renderable'`).
 *   - `conventions.buildSectionsFromProfile` + `applyTeamSyncYmlOverrides`
 *     — filter `hidden`-tier files out of section lists; pass `renderable`
 *     and `grayed` through so the frontend can decide visibility per toggle.
 *
 * Original 16 extensions PLUS the 9 added by the file-visibility feature
 * (`.mdx`, `.sh`, `.bash`, `.zsh`, `.toml`, `.ini`, `.xml`, `.conf`, `.lock`)
 * PLUS `.jsonl` (v2.0.5 E-07 GSD-render support — JSON-lines state/graph files
 * a default `.planning/` tree ships; without it GSD `.jsonl` files rendered
 * grayed/non-clickable).
 */
export const ALLOWED_FILE_EXTENSIONS = [
  // Original v2.0 Phase 11 set
  '.md',
  '.txt',
  '.json',
  '.yml',
  '.yaml',
  '.js',
  '.ts',
  '.tsx',
  '.jsx',
  '.py',
  '.go',
  '.rs',
  '.rb',
  '.css',
  '.scss',
  '.html',
  // 2026-05-26 file-visibility feature additions
  '.mdx',
  '.sh',
  '.bash',
  '.zsh',
  '.toml',
  '.ini',
  '.xml',
  '.conf',
  '.lock',
  // 2026-07-07 v2.0.5 E-07 GSD-render addition
  '.jsonl',
] as const;

/**
 * Extensionless / dotfile basenames that should be classified as `renderable`.
 * These are common config files worth viewing inline. `.env` is intentionally
 * absent — never inline a secrets file (use `.env.example` instead).
 */
export const RENDERABLE_EXTENSIONLESS_NAMES = new Set([
  'Dockerfile',
  'Makefile',
  'Procfile',
  '.gitignore',
  '.gitattributes',
  '.dockerignore',
  '.editorconfig',
  '.prettierrc',
  '.prettierignore',
  '.eslintrc',
  '.eslintignore',
  '.npmrc',
  '.nvmrc',
  '.env.example',
]);

function isRenderableExtensionlessFile(path: string): boolean {
  const basename = path.split('/').pop() ?? path;
  return RENDERABLE_EXTENSIONLESS_NAMES.has(basename);
}

/**
 * 3-tier file visibility introduced by the 2026-05-26 file-visibility feature
 * (see `.planning/PHASE-16-FILE-VISIBILITY-FEATURE-2026-05-26.md`):
 *
 *   - `renderable`: clickable; the inline viewer opens on click.
 *   - `grayed`:     shown grayed-and-not-clickable when the project's
 *                   "Show non-renderable files" toggle is ON; filtered when OFF.
 *   - `hidden`:     never shown (matches a `.team-sync.yml` `ignore[]` pattern).
 */
export type FileVisibility = 'renderable' | 'grayed' | 'hidden';

/**
 * Literal-prefix match between `path` and a pattern. v1 of the file-visibility
 * feature does NOT support globstar (e.g. patterns like double-star-slash-star-dot-map);
 * spec says "If implementing the glob is non-trivial, ship a literal-prefix-only
 * first pass and file the globstar support as a follow-up."
 *
 * Pattern shapes that match:
 *   - `node_modules/`              → matches `node_modules/foo/bar.js` (any path under the folder)
 *   - `node_modules`               → same (folder-level intent without trailing slash)
 *   - `dist/bundle.js`             → matches the exact file
 */
export function matchesAnyIgnorePattern(path: string, patterns: string[]): boolean {
  if (patterns.length === 0) return false;
  for (const raw of patterns) {
    // Strip trailing slash for folder-vs-prefix consistency.
    const p = raw.replace(/\/$/, '');
    if (p === '') continue;
    // Exact match (file).
    if (path === p) return true;
    // Folder-prefix match: path starts with `${p}/`.
    if (path.startsWith(`${p}/`)) return true;
  }
  return false;
}

/**
 * Classifies a file path into one of three visibility tiers. See `FileVisibility`
 * for the contract.
 *
 * Order of checks matters:
 *   1. Hidden (ignore[] patterns) — earliest exit; never shown regardless of toggle.
 *   2. Renderable (extension allowlist + dotfile / Dockerfile-style basenames).
 *   3. Grayed — everything else (images, fonts, archives, executables, ...).
 */
export function classifyFile(path: string, ignorePatterns: string[]): FileVisibility {
  if (matchesAnyIgnorePattern(path, ignorePatterns)) return 'hidden';
  const ext = path.toLowerCase().match(/\.[a-z0-9]+$/)?.[0];
  if (ext && (ALLOWED_FILE_EXTENSIONS as readonly string[]).includes(ext)) {
    return 'renderable';
  }
  if (isRenderableExtensionlessFile(path)) return 'renderable';
  return 'grayed';
}

/**
 * Back-compat shim — preserves the pre-2026-05-26 binary contract for callers
 * that only need a renderable yes/no. Used by `/api/projects/[id]/repo/file`
 * to 415-gate non-renderable file reads (we never inline-stream a binary).
 *
 * Equivalent to `classifyFile(path, []) === 'renderable'` — no ignore[] patterns,
 * so a file is either renderable or grayed; this returns true only for renderable.
 */
export function isAllowedFile(path: string): boolean {
  return classifyFile(path, []) === 'renderable';
}

/**
 * CONTEXT D-05 — coding profile.
 *
 * Scaffold structure: README.md, docs/architecture.md, docs/development.md,
 * src/.gitkeep, tests/.gitkeep.
 *
 * Rendered sections:
 *   - Overview — README.md at repo root.
 *   - Docs — docs/*.md as an accordion.
 *   - Code — file-tree view of src/.
 *   - Tests — file-tree view of tests/.
 */
export const CODING_PROFILE: Profile = {
  id: 'coding',
  scaffold_files: [
    'README.md',
    'docs/architecture.md',
    'docs/development.md',
    'src/.gitkeep',
    'tests/.gitkeep',
  ],
  sections: [
    { name: 'Overview', render: 'overview', path: '', required_files: ['README.md'] },
    { name: 'Docs', render: 'docs_accordion', path: 'docs' },
    { name: 'Code', render: 'file_tree', path: 'src' },
    { name: 'Tests', render: 'file_tree', path: 'tests' },
  ],
};

/**
 * CONTEXT D-06 + D-08 — outreach profile.
 *
 * Scaffold structure: README.md, contacts/.gitkeep, interactions/.gitkeep,
 * notes/.gitkeep.
 *
 * Rendered sections:
 *   - Overview — README.md.
 *   - Contacts — grid of contact .md files (frontmatter-driven cards).
 *   - Interactions — chronological timeline (frontmatter date drives sort).
 *   - Notes — collapsed-by-default list of notes.
 *
 * Frontmatter specs (D-08):
 *   - Contacts: name (required), email/phone/org/last_contacted/avatar (optional).
 *   - Interactions: date (required), contact_ref (required), kind (required, enum).
 */
export const OUTREACH_PROFILE: Profile = {
  id: 'outreach',
  scaffold_files: ['README.md', 'contacts/.gitkeep', 'interactions/.gitkeep', 'notes/.gitkeep'],
  sections: [
    { name: 'Overview', render: 'overview', path: '', required_files: ['README.md'] },
    {
      name: 'Contacts',
      render: 'contacts_grid',
      path: 'contacts',
      frontmatter: [
        { key: 'name', required: true, type: 'string' },
        { key: 'email', required: false, type: 'string' },
        { key: 'phone', required: false, type: 'string' },
        { key: 'org', required: false, type: 'string' },
        { key: 'last_contacted', required: false, type: 'date' },
        { key: 'avatar', required: false, type: 'string' },
      ],
    },
    {
      name: 'Interactions',
      render: 'interactions_timeline',
      path: 'interactions',
      frontmatter: [
        { key: 'date', required: true, type: 'date' },
        { key: 'contact_ref', required: true, type: 'string' },
        { key: 'kind', required: true, type: 'enum', enum_values: ['call', 'email', 'meeting', 'note'] },
      ],
    },
    { name: 'Notes', render: 'notes_list', path: 'notes' },
  ],
};

/**
 * Profile registry — keyed lookup for `detectDeviations` /
 * `buildSectionsFromProfile` callers in `conventions.ts`.
 */
export const PROFILES: Record<ProfileId, Profile> = {
  coding: CODING_PROFILE,
  outreach: OUTREACH_PROFILE,
};

/**
 * Minimal YAML frontmatter parser — extracts a key/value record from the
 * `---`-delimited YAML preamble at the top of a markdown file.
 *
 * Behavior:
 *   - If the file does NOT start with `---\n`, returns
 *     `{ frontmatter: {}, body: content }`.
 *   - If the opening `---` is present but no closing `---` is found, treats
 *     the whole file as body and returns `{ frontmatter: {}, body: content }`.
 *   - If the YAML between delimiters parses but isn't an object (e.g., a list
 *     or scalar), returns `{ frontmatter: {}, body: <body-after-delim> }`.
 *   - If the YAML throws on parse, returns `{ frontmatter: {}, body: <body> }`
 *     — callers are responsible for emitting `frontmatter_invalid` audits.
 *
 * Uses the `yaml` lib's `parse()` (NOT `parseDocument`) — we only need the
 * data, not structured errors. The team-sync-yml.ts module uses
 * `parseDocument` because it surfaces structured errors to the user; the
 * frontmatter case treats parse failure as "missing frontmatter" since
 * the file body still renders fine.
 */
export function parseFrontmatter(content: string): {
  frontmatter: Record<string, unknown>;
  body: string;
} {
  // Must start with --- on its own line (allow optional leading BOM).
  const normalized = content.startsWith('﻿') ? content.slice(1) : content;
  if (!normalized.startsWith('---\n') && !normalized.startsWith('---\r\n')) {
    return { frontmatter: {}, body: content };
  }
  // Find the closing --- on its own line (after the opening one).
  const afterOpenIdx = normalized.indexOf('\n') + 1;
  const closeMatch = normalized.slice(afterOpenIdx).match(/^---\s*$/m);
  if (!closeMatch || closeMatch.index === undefined) {
    // No closing delimiter — treat as no frontmatter (renderer shows the
    // opening `---` as plain text; same as GitHub's behavior).
    return { frontmatter: {}, body: content };
  }
  const yamlBlock = normalized.slice(afterOpenIdx, afterOpenIdx + closeMatch.index);
  const closeEnd = afterOpenIdx + closeMatch.index + closeMatch[0].length;
  // Skip the newline after the closing delimiter, if present.
  let bodyStart = closeEnd;
  if (normalized[bodyStart] === '\r') bodyStart += 1;
  if (normalized[bodyStart] === '\n') bodyStart += 1;
  const body = normalized.slice(bodyStart);

  try {
    const parsed = YAML.parse(yamlBlock);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return { frontmatter: parsed as Record<string, unknown>, body };
    }
    return { frontmatter: {}, body };
  } catch {
    return { frontmatter: {}, body };
  }
}
