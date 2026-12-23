/**
 * Conventions — deviation detection + section building + throttled deviation
 * audit emission (CONTEXT D-05, D-06, D-08, D-17, D-19; RESEARCH Q16).
 *
 * **Pattern (PATTERNS §5):** pure classifier. `detectDeviations` and
 * `buildSectionsFromProfile` have NO I/O — they take a profile id + already-
 * fetched tree entries and return data structures. `detectFrontmatterDeviations`
 * is async because it needs to fetch contact/interaction file contents, but
 * the fetch dependency is INJECTED (not imported from cache.ts) so this
 * module stays I/O-agnostic — caller (Plan 11-03 T1) wires in
 * `getOrFetchBlob` with the right token/account context.
 *
 * **Audit throttle (RESEARCH Q16):** `emitDeviationAudits` emits at most one
 * `convention_deviation_observed` audit per `(repo, deviation_type, actual,
 * hour-bucket)` via a module-scope `Set`. Same pattern as
 * `cache.rateLimitAuditEmitted` (Q8). Reset on process restart.
 *
 * **MED-5 frontmatter telemetry:** `detectFrontmatterDeviations` walks
 * outreach Contacts + Interactions `.md` files, parses their YAML
 * frontmatter, and emits `frontmatter_missing` (required key absent) or
 * `frontmatter_invalid` (type mismatch / enum violation) deviation entries.
 * Coding profile sections declare no frontmatter — returns `[]` for coding.
 * Closes the D-17 telemetry coverage gap for the outreach profile.
 */

import mongoose from 'mongoose';
import { registerProcessMap } from '@/lib/process-maps';
import { recordAudit } from '@/lib/audit';
import {
  ProfileId,
  PROFILES,
  RenderKind,
  classifyFile,
  parseFrontmatter,
} from './profile-schemas';
import type { TreeEntry } from '@/models/RepoCache';
import type { TeamSyncYmlConfig } from './team-sync-yml';

// ─────────────────────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────────────────────

/**
 * A single deviation between the observed repo and the canonical profile
 * spec. `type` matches the `AuditLogDeviationType` enum in
 * `code/src/models/AuditLog.ts` so direct passthrough into `recordAudit` is
 * type-safe.
 */
export interface DeviationEntry {
  type:
    | 'unexpected_file'
    | 'missing_required_file'
    | 'unknown_section_path'
    | 'frontmatter_missing'
    | 'frontmatter_invalid'
    | 'tree_truncated';
  expected: string;
  actual: string;
}

export interface DeviationReport {
  profile: ProfileId;
  deviations: DeviationEntry[];
}

/**
 * A section spec already paired with its observed file list, ready for the UI
 * to render. The UI dispatches on `render` to pick a component:
 * MarkdownRenderer (overview), accordion (docs_accordion), CodeFileTree
 * (file_tree), ContactsGrid (contacts_grid), InteractionsTimeline
 * (interactions_timeline), or NotesList (notes_list).
 */
export interface RenderedSection {
  name: string;
  render: RenderKind;
  path: string;
  /**
   * Tree entries scoped to the section path, filtered to renderable+grayed
   * (excluding ignored). Frontend computes per-file visibility on render
   * (Phase 16 file-visibility feature — see `CodeFileTree.showNonRenderable`).
   */
  files: TreeEntry[];
}

// ─────────────────────────────────────────────────────────────────────────────
// Structural deviation detection
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Compares the observed tree against the canonical profile spec and returns
 * structural deviations:
 *   - `missing_required_file` — scaffold file (or scaffold folder for
 *     `.gitkeep` paths) absent from the tree.
 *   - `unexpected_file` — top-level blob not in scaffold and not in the
 *     allow-list (`.team-sync.yml`, `.gitignore`).
 *   - `tree_truncated` — emitted once when GitHub returned `truncated: true`
 *     for this tree (RESEARCH Q6 defensive handling).
 *
 * Does NOT inspect frontmatter — that's `detectFrontmatterDeviations` (MED-5).
 */
export function detectDeviations(args: {
  classification: string;
  tree_entries: TreeEntry[];
  truncated: boolean;
}): DeviationReport {
  // D-14 (Phase 16): graceful fallback for unknown classifications. Free-form
  // classification values (introduced by Plan 16-02's import flow) have no
  // PROFILES entry — emit an empty deviation report rather than throwing on
  // `undefined.scaffold_files`. The yml's `sections:` + `ignore:` carry the
  // load for imported projects via `applyTeamSyncYmlOverrides`.
  const profile = PROFILES[args.classification as ProfileId];
  if (!profile) {
    return { profile: args.classification as ProfileId, deviations: [] };
  }
  const deviations: DeviationEntry[] = [];

  if (args.truncated) {
    deviations.push({
      type: 'tree_truncated',
      expected: 'full tree',
      actual: 'truncated by GitHub',
    });
  }

  // Check scaffold_files: each entry is either a file path (e.g. "README.md")
  // or a folder marker via "<folder>/.gitkeep".
  const treePaths = new Set(args.tree_entries.map((e) => e.path));
  for (const scaffoldPath of profile.scaffold_files) {
    const isFolderMarker = scaffoldPath.endsWith('/.gitkeep');
    if (!isFolderMarker) {
      if (!treePaths.has(scaffoldPath)) {
        deviations.push({
          type: 'missing_required_file',
          expected: scaffoldPath,
          actual: '<not present>',
        });
      }
    } else {
      const folder = scaffoldPath.replace(/\/\.gitkeep$/, '');
      const hasFolderEntry = args.tree_entries.some(
        (e) => e.path === folder || e.path.startsWith(folder + '/'),
      );
      if (!hasFolderEntry) {
        deviations.push({
          type: 'missing_required_file',
          expected: folder + '/',
          actual: '<folder missing>',
        });
      }
    }
  }

  // Unexpected top-level blobs. Allowed top-level files: any scaffold file
  // declared at root, plus '.team-sync.yml' and '.gitignore'.
  const expectedRootFiles = new Set(
    profile.scaffold_files.filter((p) => !p.includes('/')),
  );
  expectedRootFiles.add('.team-sync.yml');
  expectedRootFiles.add('.gitignore');
  for (const entry of args.tree_entries) {
    if (entry.type !== 'blob' || entry.path.includes('/')) continue;
    if (!expectedRootFiles.has(entry.path)) {
      deviations.push({
        type: 'unexpected_file',
        expected: 'inside profile folders',
        actual: entry.path,
      });
    }
  }

  return { profile: args.classification as ProfileId, deviations };
}

// ─────────────────────────────────────────────────────────────────────────────
// Section building
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Builds the default render-ready section list for a profile from the
 * observed tree. Per-section file selection rules:
 *   - Overview (path=''): just `README.md` at repo root.
 *   - All other sections: blobs whose path starts with `${section.path}/`
 *     AND whose `classifyFile(path, []) !== 'hidden'` (renderable+grayed
 *     pass through so the frontend can toggle non-renderable visibility
 *     per the Phase 16 file-visibility feature). No `config.ignore` here
 *     because this function doesn't take a yml config; defaults to empty,
 *     so the result is renderable+grayed.
 *
 * Output preserves the order declared in the profile spec so the UI lays
 * sections out in their canonical sequence.
 */
export function buildSectionsFromProfile(args: {
  classification: string;
  tree_entries: TreeEntry[];
}): RenderedSection[] {
  // D-14 (Phase 16): graceful fallback for unknown classifications. Imported
  // projects (Plan 16-02) declare a free-form classification string with no
  // PROFILES preset — return [] so runtime sections come exclusively from the
  // yml's `sections:` overrides (D-15 + applyTeamSyncYmlOverrides handles this).
  const profile = PROFILES[args.classification as ProfileId];
  if (!profile) return [];
  return profile.sections.map((spec) => {
    const files = args.tree_entries.filter((e) => {
      if (e.type !== 'blob') return false;
      if (spec.path === '') {
        return e.path === 'README.md';
      }
      return (
        e.path.startsWith(spec.path + '/') && classifyFile(e.path, []) !== 'hidden'
      );
    });
    return { name: spec.name, render: spec.render, path: spec.path, files };
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// GSD-aware render mode (v2.0.5 E-07)
// ─────────────────────────────────────────────────────────────────────────────

/** Repo-relative root of a GSD planning tree. */
export const GSD_PLANNING_ROOT = '.planning';

/**
 * Preferred display order for the canonical GSD sub-directories. Any sub-dir
 * NOT in this list (e.g. `graphs/`, `codebase/`, `backlog/`) is appended after
 * these, sorted alphabetically — so nothing under `.planning/` is ever dropped.
 */
const GSD_CANONICAL_DIR_ORDER = ['phases', 'todos', '.state'];

/**
 * Derives a section display name from a `.planning/` sub-directory basename:
 * strips a single leading dot (`.state` → `state`) then title-cases
 * (`state` → `State`, `phases` → `Phases`, `my-notes` → `My Notes`).
 */
function gsdSectionName(dirName: string): string {
  return dirName
    .replace(/^\./, '')
    .replace(/[-_]/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

/**
 * Structural GSD-repo detector (v2.0.5 E-07). A repo is "GSD-shaped" when it
 * carries a `.planning/` tree PLUS at least one canonical GSD artifact:
 *   - a top-level planning doc directly under `.planning/`
 *     (`PROJECT.md` / `ROADMAP.md` / `STATE.md`), OR
 *   - a `.planning/phases/` directory.
 *
 * The two-part test (folder present AND a canonical artifact) avoids a false
 * positive on a repo that merely happens to have a `.planning/` folder used
 * for something unrelated. Derived from structural invariants (folder + known
 * artifact), NOT a broad keyword scan.
 */
export function isGsdRepo(tree_entries: TreeEntry[]): boolean {
  const planningPrefix = GSD_PLANNING_ROOT + '/';
  const hasPlanning = tree_entries.some(
    (e) => e.path === GSD_PLANNING_ROOT || e.path.startsWith(planningPrefix),
  );
  if (!hasPlanning) return false;

  const canonicalDocs = new Set([
    `${GSD_PLANNING_ROOT}/PROJECT.md`,
    `${GSD_PLANNING_ROOT}/ROADMAP.md`,
    `${GSD_PLANNING_ROOT}/STATE.md`,
  ]);
  const phasesPrefix = `${GSD_PLANNING_ROOT}/phases`;
  return tree_entries.some(
    (e) =>
      canonicalDocs.has(e.path) ||
      e.path === phasesPrefix ||
      e.path.startsWith(phasesPrefix + '/'),
  );
}

/**
 * Resolve whether GSD `.planning/` rendering applies, given the yml's `gsd`
 * flag (if present) and whether the repo structurally IS a GSD repo
 * (`isGsdRepo`). Option B (2026-07-07): an explicit `gsd` in the yml wins —
 * including `gsd: false` to opt OUT — and when the yml omits `gsd` we fall back
 * to auto-detection. Uses `??` (NOT `||`) precisely so `gsd: false` is honored
 * rather than falling through to auto-detect.
 */
export function resolveWantGsd(gsdFlag: boolean | undefined, isGsd: boolean): boolean {
  return gsdFlag ?? isGsd;
}

/**
 * Builds structured render-ready sections for a GSD `.planning/` tree
 * (v2.0.5 E-07) — the zero-config replacement for `buildSectionsFromProfile`
 * when `isGsdRepo` is true and the repo carries no `.team-sync.yml`. Instead
 * of dropping `.planning/` (a dot-folder) and surfacing ghost profile-default
 * sections, this renders the planning tree the way GSD organizes it:
 *
 *   - Overview  — repo-root `README.md` (only when present; the workbench
 *                 opens it by default). Matches the profile Overview shape
 *                 (`render: 'overview'`, `path: ''`).
 *   - Roadmap   — the top-level planning docs: the direct `.md` children of
 *                 `.planning/` (`PROJECT.md` / `ROADMAP.md` / `STATE.md` /
 *                 handoffs / …), as a flat `docs_accordion` of leaves.
 *   - one `file_tree` per direct sub-DIRECTORY of `.planning/` — `phases/`,
 *                 `todos/`, `.state/` (and any others: `graphs/`, `codebase/`,
 *                 `backlog/`, …). `file_tree` (CodeFileTree) renders a NESTED
 *                 tree scoped to the sub-path, so a phase dir's nested
 *                 `PLAN.md` / `SUMMARY.md` files surface naturally. Canonical
 *                 dirs (Phases / Todos / State) sort first; the rest follow
 *                 alphabetically — so NOTHING under `.planning/` is dropped.
 *
 * Every section is gated on real content — a sub-tree with no renderable files
 * is omitted, so a GSD repo never shows an empty "No files yet" section. File
 * selection mirrors `buildSectionsFromProfile` (prefix match + the
 * renderable/grayed filter via `classifyFile !== 'hidden'`).
 */
export function buildGsdSections(args: {
  tree_entries: TreeEntry[];
}): RenderedSection[] {
  const { tree_entries } = args;
  const out: RenderedSection[] = [];
  const planningPrefix = GSD_PLANNING_ROOT + '/';

  // Overview — repo-root README.md, only when the blob actually exists.
  const hasReadme = tree_entries.some(
    (e) => e.type === 'blob' && e.path === 'README.md',
  );
  if (hasReadme) {
    out.push({ name: 'Overview', render: 'overview', path: '', files: [] });
  }

  // Roadmap — direct `.md` children of `.planning/` (depth exactly 1).
  const rootDocs = tree_entries.filter(
    (e) =>
      e.type === 'blob' &&
      e.path.startsWith(planningPrefix) &&
      !e.path.slice(planningPrefix.length).includes('/') &&
      classifyFile(e.path, []) !== 'hidden',
  );
  if (rootDocs.length > 0) {
    out.push({
      name: 'Roadmap',
      render: 'docs_accordion',
      path: GSD_PLANNING_ROOT,
      files: rootDocs,
    });
  }

  // Discover the direct sub-directories of `.planning/` (the first path segment
  // after the prefix, for any entry that has one). A Set collapses duplicates
  // across the many files under each dir.
  const subDirs = new Set<string>();
  for (const e of tree_entries) {
    if (!e.path.startsWith(planningPrefix)) continue;
    const rest = e.path.slice(planningPrefix.length);
    const slash = rest.indexOf('/');
    if (slash > 0) {
      subDirs.add(rest.slice(0, slash)); // deeper entry → the segment is a dir
    } else if (e.type === 'tree' && rest !== '') {
      subDirs.add(rest); // a directly-listed sub-directory tree entry
    }
  }

  // Deterministic order: canonical dirs first (in their preferred order), then
  // any remaining dirs alphabetically.
  const canonical = GSD_CANONICAL_DIR_ORDER.filter((d) => subDirs.has(d));
  const rest = [...subDirs]
    .filter((d) => !GSD_CANONICAL_DIR_ORDER.includes(d))
    .sort();
  for (const dir of [...canonical, ...rest]) {
    const path = `${GSD_PLANNING_ROOT}/${dir}`;
    const files = tree_entries.filter(
      (e) =>
        e.type === 'blob' &&
        e.path.startsWith(path + '/') &&
        classifyFile(e.path, []) !== 'hidden',
    );
    if (files.length > 0) {
      out.push({ name: gsdSectionName(dir), render: 'file_tree', path, files });
    }
  }

  return out;
}

/**
 * E-07 GSD+yml merge. Appends the structured GSD `.planning/` sections
 * (`buildGsdSections` output) onto an existing yml/profile section list,
 * skipping any GSD section that COLLIDES with a section already present —
 * matched by `path` OR by `name`. The existing (yml/profile) section always
 * wins on conflict, so a repo whose yml already declares an Overview keeps
 * that Overview instead of gaining a duplicate from the GSD builder.
 *
 * Order is preserved: every `base` section first (in its incoming order),
 * then the non-colliding GSD sections in `buildGsdSections` order (Overview,
 * Roadmap, Phases, Todos, State, …). This is the hybrid read-path used when a
 * `.team-sync.yml` carries `gsd: true` — the yml/profile sections describe the
 * code surface and the merged GSD sections render the planning tree.
 *
 * Pure function (no I/O) — mirrors the other section builders in this module.
 */
export function mergeGsdSections(
  base: RenderedSection[],
  gsdSections: RenderedSection[],
): RenderedSection[] {
  const seenPaths = new Set(base.map((s) => s.path));
  const seenNames = new Set(base.map((s) => s.name));
  const merged = [...base];
  for (const section of gsdSections) {
    if (seenPaths.has(section.path) || seenNames.has(section.name)) continue;
    merged.push(section);
    seenPaths.add(section.path);
    seenNames.add(section.name);
  }
  return merged;
}

// ─────────────────────────────────────────────────────────────────────────────
// .team-sync.yml override application
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Merges `.team-sync.yml` `sections:` overrides into the default section list
 * by **path match** (CONTEXT D-09 + D-10; revised 2026-05-22 from REPLACE-ALL
 * to merge-by-path so users adding a single override don't lose the critical
 * defaults — Overview / Code / Tests / etc.).
 *
 * Semantics:
 *   - Override section with `path` matching a default → replaces that default
 *     in place (preserving order). Useful for changing a section's `name` or
 *     `render` kind without retyping the rest of the list.
 *   - Override section with a `path` not in defaults → appended at the end.
 *
 * To hide a default section entirely, add its path to `config.ignore` rather
 * than using `sections:` REPLACE-ALL.
 *
 * Each override section's file list is reselected from the tree using the
 * same scoping rules as `buildSectionsFromProfile` (path prefix + the
 * renderable+grayed filter via `classifyFile !== 'hidden'`). Here we DO
 * thread `config.ignore` into the classifier so user-declared hide
 * patterns (e.g. `node_modules/`, `dist/`) are stripped from section
 * file lists (Phase 16 file-visibility feature, Task B).
 */
export function applyTeamSyncYmlOverrides(
  sections: RenderedSection[],
  config: TeamSyncYmlConfig,
  tree_entries: TreeEntry[],
): RenderedSection[] {
  const sectionOverrides = config.sections ?? [];
  const hasSectionOverrides = sectionOverrides.length > 0;

  function buildOverride(
    override: NonNullable<TeamSyncYmlConfig['sections']>[number],
  ): RenderedSection {
    return {
      name: override.name,
      render: override.render as RenderKind,
      path: override.path,
      files: tree_entries.filter(
        (e) =>
          e.type === 'blob' &&
          e.path.startsWith(override.path + '/') &&
          classifyFile(e.path, config.ignore ?? []) !== 'hidden',
      ),
    };
  }

  // Passes 1+2 only run when the yml actually declares `sections:`. When it
  // doesn't (e.g. a generated yml that carries only `ignore:` to nullify the
  // profile-default ghost sections), `merged` starts as the incoming defaults
  // and flows straight into the Pass-3 ignore-filter below.
  //
  // Bug fix (v2.0.5 E-07): the former early-return
  //   `if (!config.sections || config.sections.length === 0) return sections;`
  // returned the profile DEFAULTS verbatim, skipping Pass 3 entirely — so a
  // sections-less-but-ignore-bearing yml still surfaced every profile-default
  // ghost section ("No files yet"). Pass 3 must run regardless of `sections:`.
  let merged: RenderedSection[];
  if (hasSectionOverrides) {
    // Build a path → override map; last-write-wins on duplicate paths.
    const overrideByPath = new Map<string, NonNullable<TeamSyncYmlConfig['sections']>[number]>();
    for (const ov of sectionOverrides) {
      overrideByPath.set(ov.path, ov);
    }

    // Pass 1: walk defaults in their canonical order, swapping in overrides whose
    // path matches a default section's path.
    merged = [];
    const consumedPaths = new Set<string>();
    for (const section of sections) {
      const ov = overrideByPath.get(section.path);
      if (ov) {
        consumedPaths.add(ov.path);
        merged.push(buildOverride(ov));
      } else {
        merged.push(section);
      }
    }

    // Pass 2: append override sections whose path didn't match any default,
    // preserving their declared order in the yml.
    for (const ov of sectionOverrides) {
      if (consumedPaths.has(ov.path)) continue;
      consumedPaths.add(ov.path);
      merged.push(buildOverride(ov));
    }
  } else {
    merged = sections;
  }

  // Pass 3: honor `config.ignore` — remove any section whose path is listed.
  // Added 2026-05-26 (see PHASE-16-EMPTY-FOLDERS-BUG): the original D-10 spec
  // promised "to hide a default section entirely, add its path to
  // `config.ignore`" but the code never consulted the field. Phase 16's
  // auto-generated yml relies on this to nullify profile-default sections
  // that don't exist in the imported repo (e.g., `src/` / `tests/` / `docs/`
  // when an imported repo's actual folders are `1. Claude Context/` etc.).
  // Without this filter every imported project showed 4 ghost profile-default
  // sections alongside the real ones. Path comparison uses the parser's
  // normalized (trailing-slash-stripped) `ignore[]` entries from team-sync-yml.ts.
  if (config.ignore && config.ignore.length > 0) {
    const ignoredPaths = new Set(config.ignore);
    return merged.filter((s) => !ignoredPaths.has(s.path));
  }

  return merged;
}

// ─────────────────────────────────────────────────────────────────────────────
// MED-5 — frontmatter deviation detection (outreach profile)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Walks outreach sections that declare `frontmatter` specs (Contacts,
 * Interactions per D-08). For each `.md` file in those sections:
 *   1. Fetches content via the injected `fetchFile` dependency.
 *   2. Parses YAML frontmatter via `parseFrontmatter`.
 *   3. Validates each declared field:
 *      - required && missing → `frontmatter_missing`.
 *      - present but wrong type → `frontmatter_invalid`.
 *      - present but enum violation → `frontmatter_invalid`.
 *
 * The `fetchFile` dependency is INJECTED — callers (Plan 11-03 T1) wire in
 * `getOrFetchBlob` with the right encryptedToken/account_id context. This
 * keeps `conventions.ts` a pure-classifier module (PATTERNS §5) — no
 * imports from `cache.ts`, no token handling.
 *
 * Coding profile returns `[]` immediately (no frontmatter specs declared).
 * Files whose `fetchFile` throws are skipped (treated as fetch failure, not
 * a frontmatter violation — the structural `missing_required_file` audit
 * would already cover the unreachable-file case).
 */
/** Bounded-pool concurrency for the outreach frontmatter blob fetches (P2). */
const DEFAULT_FRONTMATTER_CONCURRENCY = 8;

export async function detectFrontmatterDeviations(args: {
  classification: string;
  tree_entries: TreeEntry[];
  fetchFile: (path: string) => Promise<string>;
  /**
   * v2.1 nav-latency P2: max concurrent blob fetches (default 8, clamped >= 1).
   * The former serial per-file await paid one GitHub round-trip at a time on the
   * render path — an outreach repo with N contact/timeline files cost N RTTs in
   * series (10 files ≈ 3-5s cold). The bounded pool fetches up to this many at
   * once; validation still runs in deterministic (section, file, field) order so
   * the DeviationEntry output is byte-identical to the serial version. Mirrors
   * the wikilink index-builder pool. Configurable for tests + rate-limit dialing.
   */
  concurrency?: number;
}): Promise<DeviationEntry[]> {
  // D-14 (Phase 16): graceful fallback for unknown classifications. Frontmatter
  // specs only exist on known profile presets; imported projects with free-form
  // classification have nothing to validate — return [] immediately.
  const profile = PROFILES[args.classification as ProfileId];
  if (!profile) return [];
  const out: DeviationEntry[] = [];

  // 1. Build the ORDERED work list: (section, file) pairs across every
  //    frontmatter-declaring section, in section order then tree-filter order.
  //    Validation walks this list so output order is independent of fetch timing.
  const work: Array<{ section: (typeof profile.sections)[number]; path: string }> = [];
  for (const section of profile.sections) {
    if (!section.frontmatter || section.frontmatter.length === 0) continue;
    if (section.path === '') continue; // belt-and-suspenders; overview never has frontmatter
    for (const e of args.tree_entries) {
      if (
        e.type === 'blob' &&
        e.path.startsWith(section.path + '/') &&
        e.path.endsWith('.md')
      ) {
        work.push({ section, path: e.path });
      }
    }
  }

  // 2. Fetch each UNIQUE file's content through a bounded worker pool (shared-
  //    cursor, same shape as the wikilink builder). A per-file failure is
  //    swapped for "skip" — identical to the serial version's catch→continue
  //    (the structural missing_required_file audit already covers unreachable
  //    files); it just omits the path from contentByPath.
  const uniquePaths = [...new Set(work.map((w) => w.path))];
  const contentByPath = new Map<string, string>();
  const concurrency = Math.max(1, args.concurrency ?? DEFAULT_FRONTMATTER_CONCURRENCY);
  let cursor = 0;
  async function worker(): Promise<void> {
    while (cursor < uniquePaths.length) {
      const path = uniquePaths[cursor++];
      try {
        contentByPath.set(path, await args.fetchFile(path));
      } catch {
        // Fetch failure — skip; not a frontmatter violation.
      }
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(concurrency, uniquePaths.length) }, () => worker()),
  );

  // 3. Validate in deterministic (section, file, field) order using the fetched
  //    content — byte-identical output to the former serial loop.
  for (const { section, path } of work) {
    const content = contentByPath.get(path);
    if (content === undefined) continue; // fetch failed / skipped
    const file = { path };
    const { frontmatter } = parseFrontmatter(content);

    if (section.frontmatter)
      for (const field of section.frontmatter) {
        const value = frontmatter[field.key];
        const missing = value === undefined || value === null || value === '';
        if (field.required && missing) {
          out.push({
            type: 'frontmatter_missing',
            expected: `${section.name}: required '${field.key}' (${field.type})`,
            actual: file.path,
          });
          continue;
        }
        if (missing) continue; // optional field absent — fine

        if (field.type === 'string' && typeof value !== 'string') {
          out.push({
            type: 'frontmatter_invalid',
            expected: `${field.key} must be string`,
            actual: `${file.path} (got ${typeof value})`,
          });
        } else if (field.type === 'number' && typeof value !== 'number') {
          out.push({
            type: 'frontmatter_invalid',
            expected: `${field.key} must be number`,
            actual: `${file.path} (got ${typeof value})`,
          });
        } else if (field.type === 'date') {
          // Accept Date instances OR ISO-parseable strings.
          let valid = false;
          if (value instanceof Date) {
            valid = !isNaN(value.getTime());
          } else if (typeof value === 'string') {
            const d = new Date(value);
            valid = !isNaN(d.getTime());
          }
          if (!valid) {
            out.push({
              type: 'frontmatter_invalid',
              expected: `${field.key} must be ISO date`,
              actual: `${file.path} (got ${String(value)})`,
            });
          }
        } else if (field.type === 'enum') {
          const allowed = field.enum_values ?? [];
          if (!allowed.includes(String(value))) {
            out.push({
              type: 'frontmatter_invalid',
              expected: `${field.key} must be one of ${allowed.join('|')}`,
              actual: `${file.path} (got '${String(value)}')`,
            });
          }
        }
      }
  }

  return out;
}

// ─────────────────────────────────────────────────────────────────────────────
// Throttled deviation audit emission
// ─────────────────────────────────────────────────────────────────────────────

/**
 * RESEARCH Q16 — module-scope Set tracking which deviation tuples we've
 * already audited per hour-bucket. Reset on process restart.
 */
const deviationAuditEmitted = registerProcessMap('github.deviationAuditEmitted', 'off-in-demo', new Set<string>());

/**
 * Emits one `convention_deviation_observed` AuditLog row per deviation in
 * `report.deviations` — throttled so each `(owner/name, type, actual,
 * hour-bucket)` tuple emits at most once per hour. Duplicate deviations in
 * the same render (e.g., multiple frontmatter-missing entries for the same
 * file) are deduplicated.
 *
 * Caller (Plan 11-03 T1) merges structural deviations from `detectDeviations`
 * with frontmatter deviations from `detectFrontmatterDeviations` into a
 * single report before invoking this function — that way both audit
 * channels go through the same throttle.
 */
export async function emitDeviationAudits(args: {
  account_id: mongoose.Types.ObjectId;
  owner: string;
  name: string;
  report: DeviationReport;
}): Promise<void> {
  const hourBucketBase = Math.floor(Date.now() / 3_600_000);
  for (const dev of args.report.deviations) {
    const key = `${args.owner}/${args.name}:${dev.type}:${dev.actual}:${hourBucketBase}`;
    if (deviationAuditEmitted.has(key)) continue;
    deviationAuditEmitted.add(key);
    await recordAudit({
      account_id: args.account_id,
      action: 'convention_deviation_observed',
      repo: { owner: args.owner, name: args.name },
      success: true,
      deviation_type: dev.type,
      expected: dev.expected,
      actual: dev.actual,
    });
  }
}
