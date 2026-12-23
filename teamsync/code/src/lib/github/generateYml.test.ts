import { describe, it, expect } from 'vitest';
import YAML from 'yaml';
import { generateYml, DEFAULT_ARTIFACT_IGNORE } from './generateYml';
import { parseAndValidate } from './team-sync-yml';
import { PROFILES } from './profile-schemas';

/**
 * Unit tests for generateYml — Phase 16 CONTEXT D-09 + RESEARCH Q3 + A7.
 */
describe('generateYml', () => {
  it('emits schema_version: 2 (D-09)', () => {
    const yml = generateYml({
      classification: 'coding',
      detected_sections: [],
    });
    const parsed = YAML.parse(yml);
    expect(parsed.schema_version).toBe(2);
  });

  it('emits the classification field verbatim (free-form per D-10)', () => {
    const yml = generateYml({
      classification: 'arbitrary-tag',
      detected_sections: [],
    });
    const parsed = YAML.parse(yml);
    expect(parsed.classification).toBe('arbitrary-tag');
  });

  it('emits SHORT render names (RESEARCH A7) — never long UI-side names', () => {
    const yml = generateYml({
      classification: 'coding',
      detected_sections: [
        { name: 'Notes', path: 'notes', render: 'list' },
        { name: 'Contacts', path: 'contacts', render: 'grid' },
        { name: 'Interactions', path: 'interactions', render: 'timeline' },
        { name: 'Docs', path: 'docs', render: 'file_tree' },
      ],
    });
    const parsed = YAML.parse(yml);
    const renders = parsed.sections.map((s: { render: string }) => s.render);
    expect(renders).toEqual(['list', 'grid', 'timeline', 'file_tree']);
    expect(renders).not.toContain('notes_list');
    expect(renders).not.toContain('contacts_grid');
    expect(renders).not.toContain('interactions_timeline');
  });

  it('strips trailing slash from every section path (matches PROFILES no-trailing-slash convention)', () => {
    // Per PHASE-16-EMPTY-FOLDERS-BUG-2026-05-26: applyTeamSyncYmlOverrides
    // builds the prefix-match key as `override.path + '/'`, so yml paths must
    // be stored WITHOUT trailing slash. The earlier behavior of appending `/`
    // produced `startsWith('foo//')` and never matched any files.
    const yml = generateYml({
      classification: 'coding',
      detected_sections: [
        { name: 'Notes', path: 'notes', render: 'list' },
        { name: 'Docs', path: 'docs/', render: 'file_tree' }, // already trailing → stripped
        { name: '1. Claude Context', path: '1. Claude Context', render: 'file_tree' },
        { name: '3. Compliance', path: '3. Compliance/', render: 'file_tree' },
      ],
    });
    const parsed = YAML.parse(yml);
    expect(parsed.sections[0].path).toBe('notes');
    expect(parsed.sections[1].path).toBe('docs');
    expect(parsed.sections[2].path).toBe('1. Claude Context');
    expect(parsed.sections[3].path).toBe('3. Compliance');
  });

  it('ignore: is exhaustive — every PROFILES default not in detected, UNIONED with artifact defaults (Pitfall 2 + E-07)', () => {
    // Build the expected default-path union directly from PROFILES.
    const allDefaultPaths = new Set<string>();
    for (const profile of Object.values(PROFILES)) {
      for (const section of profile.sections) {
        if (section.path !== '') allDefaultPaths.add(section.path);
      }
    }
    const yml = generateYml({
      classification: 'coding',
      detected_sections: [
        { name: 'Docs', path: 'docs', render: 'file_tree' },
      ],
    });
    const parsed = YAML.parse(yml);
    // v2.0.5 E-07: the ignore list is the profile-default nullifier UNIONED
    // with the Task-E build-artifact defaults (deduped, sorted).
    const expected = [
      ...new Set([
        ...[...allDefaultPaths].filter((p) => p !== 'docs'),
        ...DEFAULT_ARTIFACT_IGNORE,
      ]),
    ].sort();
    expect(parsed.ignore).toEqual(expected);
  });

  it('ignore: always includes the Task-E build-artifact defaults (E-07)', () => {
    const yml = generateYml({
      classification: 'coding',
      detected_sections: [
        { name: 'Notes', path: 'notes', render: 'list' },
      ],
    });
    const parsed = YAML.parse(yml);
    for (const artifact of DEFAULT_ARTIFACT_IGNORE) {
      expect(parsed.ignore).toContain(artifact);
    }
    // Sanity: the artifact list covers the spec'd folders.
    expect(DEFAULT_ARTIFACT_IGNORE).toEqual(
      expect.arrayContaining([
        'node_modules',
        'dist',
        '.next',
        '.turbo',
        '.cache',
        'coverage',
        'build',
      ]),
    );
  });

  it('ignore: does NOT ignore an artifact path that is itself a detected section', () => {
    // Defensive guard — if a repo detects `build/` as a real section, it must
    // not also appear in ignore[] (which would hide its own content).
    const yml = generateYml({
      classification: 'coding',
      detected_sections: [
        { name: 'Build', path: 'build', render: 'file_tree' },
      ],
    });
    const parsed = YAML.parse(yml);
    expect(parsed.ignore).not.toContain('build');
    // Other artifacts still present.
    expect(parsed.ignore).toContain('node_modules');
  });

  it('ignore: array is sorted alphabetically', () => {
    const yml = generateYml({
      classification: 'coding',
      detected_sections: [],
    });
    const parsed = YAML.parse(yml);
    const sorted = [...parsed.ignore].sort();
    expect(parsed.ignore).toEqual(sorted);
  });

  it('ignore: excludes detected paths even when they have trailing slash', () => {
    const yml = generateYml({
      classification: 'outreach',
      detected_sections: [
        { name: 'Contacts', path: 'contacts/', render: 'grid' },
      ],
    });
    const parsed = YAML.parse(yml);
    expect(parsed.ignore).not.toContain('contacts');
  });

  it('round-trips through parseAndValidate without errors', () => {
    const yml = generateYml({
      classification: 'imported-from-github',
      detected_sections: [
        { name: 'Notes', path: 'notes', render: 'list' },
        { name: 'Docs', path: 'docs', render: 'file_tree' },
      ],
    });
    const { config, errors } = parseAndValidate(yml);
    const errs = errors.filter((e) => e.severity === 'error');
    expect(errs).toEqual([]);
    expect(config).not.toBeNull();
    expect(config?.schema_version).toBe(2);
    expect(config?.classification).toBe('imported-from-github');
    expect(config?.sections).toHaveLength(2);
  });

  it('output begins with the header comment block', () => {
    const yml = generateYml({
      classification: 'coding',
      detected_sections: [],
    });
    expect(yml.startsWith('#')).toBe(true);
    expect(yml).toContain('auto-generated on TeamSync import');
  });

  it('produces deterministic output for the same input', () => {
    const args = {
      classification: 'coding',
      detected_sections: [{ name: 'Docs', path: 'docs', render: 'file_tree' }],
    };
    expect(generateYml(args)).toBe(generateYml(args));
  });

  it('handles empty detected_sections gracefully', () => {
    const yml = generateYml({
      classification: 'coding',
      detected_sections: [],
    });
    const parsed = YAML.parse(yml);
    expect(parsed.sections).toEqual([]);
    expect(parsed.ignore.length).toBeGreaterThan(0); // baseline defaults present
  });

  // ─── E-07 GSD+yml merge — persist `gsd: true` for a GSD-shaped import ─────

  const gsdTree = [
    { path: 'README.md', type: 'blob' as const, sha: 'r' },
    { path: '.planning', type: 'tree' as const, sha: 'p' },
    { path: '.planning/ROADMAP.md', type: 'blob' as const, sha: 'p1' },
    { path: '.planning/phases', type: 'tree' as const, sha: 'ph' },
    { path: '.planning/phases/01-foo/PLAN.md', type: 'blob' as const, sha: 'plan1' },
  ];
  const nonGsdTree = [
    { path: 'README.md', type: 'blob' as const, sha: 'r' },
    { path: 'src', type: 'tree' as const, sha: 's' },
    { path: 'src/index.ts', type: 'blob' as const, sha: 'si' },
  ];

  it('emits `gsd: true` when the imported tree is GSD-shaped (E-07)', () => {
    const yml = generateYml({
      classification: 'coding',
      detected_sections: [{ name: 'Code', path: 'src', render: 'file_tree' }],
      tree_entries: gsdTree,
    });
    const parsed = YAML.parse(yml);
    expect(parsed.gsd).toBe(true);
    expect(parsed.schema_version).toBe(2);
  });

  it('OMITS `gsd` for a non-GSD tree (no `.planning/` artifacts)', () => {
    const yml = generateYml({
      classification: 'coding',
      detected_sections: [{ name: 'Code', path: 'src', render: 'file_tree' }],
      tree_entries: nonGsdTree,
    });
    const parsed = YAML.parse(yml);
    expect('gsd' in parsed).toBe(false);
  });

  it('OMITS `gsd` when no tree_entries are passed (backward-compat call site)', () => {
    const yml = generateYml({
      classification: 'coding',
      detected_sections: [],
    });
    const parsed = YAML.parse(yml);
    expect('gsd' in parsed).toBe(false);
  });

  it('the emitted `gsd: true` round-trips through parseAndValidate as config.gsd === true', () => {
    const yml = generateYml({
      classification: 'planning-repo',
      detected_sections: [],
      tree_entries: gsdTree,
    });
    const { config, errors } = parseAndValidate(yml);
    const errs = errors.filter((e) => e.severity === 'error');
    expect(errs).toEqual([]);
    expect(config?.gsd).toBe(true);
  });
});
