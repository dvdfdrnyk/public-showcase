import { describe, it, expect } from 'vitest';
import {
  detectSections,
  BUILD_ARTIFACT_FOLDERS,
  RENDERABLE_DOT_FOLDERS,
} from './detectSections';

/**
 * Unit tests for detectSections — Phase 16 CONTEXT D-09 + D-09a + RESEARCH Q1.
 *
 * Render-name discipline: every assertion verifies SHORT names
 * (`list`/`grid`/`timeline`/`file_tree`), never long UI-side names
 * (`notes_list`/`contacts_grid`/`interactions_timeline`).
 */
describe('detectSections', () => {
  it('returns [] for an empty tree', () => {
    expect(detectSections({ tree_entries: [] })).toEqual([]);
  });

  it('returns [] when tree contains only blobs (D-09 trees-only filter)', () => {
    expect(
      detectSections({
        tree_entries: [
          { path: 'README.md', type: 'blob' },
          { path: 'LICENSE', type: 'blob' },
        ],
      }),
    ).toEqual([]);
  });

  it("maps 'notes' → render: 'list' (D-09a)", () => {
    const result = detectSections({
      tree_entries: [{ path: 'notes', type: 'tree' }],
    });
    expect(result).toHaveLength(1);
    expect(result[0]).toEqual({ name: 'Notes', path: 'notes', render: 'list' });
  });

  it("maps 'contacts' → render: 'grid' (D-09a)", () => {
    const result = detectSections({
      tree_entries: [{ path: 'contacts', type: 'tree' }],
    });
    expect(result[0]).toEqual({
      name: 'Contacts',
      path: 'contacts',
      render: 'grid',
    });
  });

  it("maps 'interactions' → render: 'timeline' (D-09a)", () => {
    const result = detectSections({
      tree_entries: [{ path: 'interactions', type: 'tree' }],
    });
    expect(result[0]).toEqual({
      name: 'Interactions',
      path: 'interactions',
      render: 'timeline',
    });
  });

  it("maps 'docs' → render: 'file_tree' (D-09a)", () => {
    const result = detectSections({
      tree_entries: [{ path: 'docs', type: 'tree' }],
    });
    expect(result[0]).toEqual({
      name: 'Docs',
      path: 'docs',
      render: 'file_tree',
    });
  });

  it("unknown folder defaults to render: 'file_tree'", () => {
    const result = detectSections({
      tree_entries: [{ path: 'arbitrary-folder', type: 'tree' }],
    });
    expect(result[0]).toEqual({
      name: 'Arbitrary Folder',
      path: 'arbitrary-folder',
      render: 'file_tree',
    });
  });

  it('Title-cases multi-word folder names', () => {
    const result = detectSections({
      tree_entries: [
        { path: 'team_members', type: 'tree' },
        { path: 'crm-leads', type: 'tree' },
      ],
    });
    expect(result.map((r) => r.name)).toEqual([
      'Team Members',
      'Crm Leads',
    ]);
  });

  it('Title-cases preserves heuristic-mapped folders', () => {
    const result = detectSections({
      tree_entries: [{ path: 'meetings', type: 'tree' }],
    });
    expect(result[0]).toEqual({
      name: 'Meetings',
      path: 'meetings',
      render: 'timeline',
    });
  });

  it("emits SHORT render names ONLY — never long UI-side names (RESEARCH A7)", () => {
    const result = detectSections({
      tree_entries: [
        { path: 'notes', type: 'tree' },
        { path: 'contacts', type: 'tree' },
        { path: 'interactions', type: 'tree' },
        { path: 'docs', type: 'tree' },
      ],
    });
    const renders = result.map((r) => r.render);
    // Each render value MUST match the parser's VALID_RENDER_VALUES set.
    const VALID = new Set(['list', 'grid', 'timeline', 'file_tree']);
    for (const r of renders) {
      expect(VALID.has(r)).toBe(true);
    }
    // Anti-drift: explicit forbidden long names.
    expect(renders).not.toContain('notes_list');
    expect(renders).not.toContain('contacts_grid');
    expect(renders).not.toContain('interactions_timeline');
  });

  it('excludes hidden directories (starting with .)', () => {
    expect(
      detectSections({
        tree_entries: [
          { path: '.somethinghidden', type: 'tree' },
          { path: 'docs', type: 'tree' },
        ],
      }),
    ).toHaveLength(1);
  });

  // v2.0.5 E-07 — the GSD `.planning/` dot-folder must survive the
  // "drop everything starting with ." filter so it can become a section.
  it("emits a section for '.planning' (RENDERABLE_DOT_FOLDERS allowlist)", () => {
    const result = detectSections({
      tree_entries: [
        { path: '.planning', type: 'tree' },
        { path: '.somethinghidden', type: 'tree' },
      ],
    });
    expect(result).toHaveLength(1);
    expect(result[0].path).toBe('.planning');
    expect(result[0].render).toBe('file_tree'); // unmapped → default
  });

  it("keeps dropping OTHER dot-folders while letting '.planning' through", () => {
    const result = detectSections({
      tree_entries: [
        { path: '.planning', type: 'tree' },
        { path: '.obsidian', type: 'tree' },
        { path: '.devcontainer', type: 'tree' },
        { path: 'docs', type: 'tree' },
      ],
    });
    expect(result.map((r) => r.path)).toEqual(['.planning', 'docs']);
  });

  it('RENDERABLE_DOT_FOLDERS contains .planning', () => {
    expect(RENDERABLE_DOT_FOLDERS.has('.planning')).toBe(true);
  });

  // Parametric BUILD_ARTIFACT_FOLDERS coverage — D-09 + RESEARCH Q1
  it.each(Array.from(BUILD_ARTIFACT_FOLDERS))(
    "excludes build-artifact folder: %s",
    (folder) => {
      const result = detectSections({
        tree_entries: [{ path: folder, type: 'tree' }],
      });
      expect(result).toEqual([]);
    },
  );

  it('exposes exactly 23 entries in BUILD_ARTIFACT_FOLDERS', () => {
    expect(BUILD_ARTIFACT_FOLDERS.size).toBe(23);
  });

  it("BUILD_ARTIFACT_FOLDERS contains every RESEARCH Q1 extension", () => {
    // Spot-check the extensions added beyond CONTEXT D-09 baseline.
    for (const f of [
      '.github',
      '.vscode',
      '.idea',
      '.tox',
      '.husky',
      'vendor',
      'tmp',
      '.serverless',
      '.parcel-cache',
    ]) {
      expect(BUILD_ARTIFACT_FOLDERS.has(f)).toBe(true);
    }
  });

  it('preserves order of tree_entries in the output', () => {
    const result = detectSections({
      tree_entries: [
        { path: 'zebra', type: 'tree' },
        { path: 'alpha', type: 'tree' },
        { path: 'mike', type: 'tree' },
      ],
    });
    expect(result.map((r) => r.path)).toEqual(['zebra', 'alpha', 'mike']);
  });

  it('handles mixed real-world tree (blobs + folders + build artifacts)', () => {
    const result = detectSections({
      tree_entries: [
        { path: 'README.md', type: 'blob' },
        { path: 'package.json', type: 'blob' },
        { path: 'node_modules', type: 'tree' },
        { path: '.git', type: 'tree' },
        { path: 'src', type: 'tree' },
        { path: 'docs', type: 'tree' },
        { path: 'tests', type: 'tree' },
      ],
    });
    expect(result.map((r) => r.path)).toEqual(['src', 'docs', 'tests']);
  });
});
