import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import {
  applyTeamSyncYmlOverrides,
  buildSectionsFromProfile,
  buildGsdSections,
  mergeGsdSections,
  detectFrontmatterDeviations,
  isGsdRepo,
  resolveWantGsd,
  type RenderedSection,
} from './conventions';
import type { TeamSyncYmlConfig } from './team-sync-yml';

// E-07 Option B (2026-07-07): resolveWantGsd — pure GSD gate. An explicit `gsd`
// in the yml wins (incl. `gsd: false` to opt OUT); absent → auto-detect. This
// pins `??` (NOT `||`), so a `false` flag is honored rather than falling through.
describe('resolveWantGsd (E-07 Option B GSD gate)', () => {
  it('explicit gsd:true → GSD on', () => {
    expect(resolveWantGsd(true, false)).toBe(true);
  });
  it('explicit gsd:false → opt OUT (NOT auto-detect — proves `??`, not `||`)', () => {
    expect(resolveWantGsd(false, true)).toBe(false);
  });
  it('yml omits gsd on a GSD repo → auto-detect ON', () => {
    expect(resolveWantGsd(undefined, true)).toBe(true);
  });
  it('yml omits gsd on a non-GSD repo → OFF', () => {
    expect(resolveWantGsd(undefined, false)).toBe(false);
  });
});

/**
 * Plan 11-02 T7 — it.todo test scaffold for github/conventions.ts.
 *
 * MongoMemoryServer is provisioned because `emitDeviationAudits` calls
 * `recordAudit` which writes to the AuditLog collection. Pure-classifier
 * tests (detectDeviations, buildSectionsFromProfile,
 * applyTeamSyncYmlOverrides) don't need the DB but the suite shares one
 * setup for simplicity.
 */

let mongod: MongoMemoryServer;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri();
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
  delete process.env.MONGODB_URI;
});

describe('github/conventions.ts — Phase 16 empty-folders bug regression (2026-05-26)', () => {
  // Large monorepo: top-level folders include spaces, periods, leading
  // numbers. Phase 16 generateYml emits these verbatim (no trailing slash).
  const monorepoTree = [
    { path: '1. Claude Context', type: 'tree' as const, sha: 't1' },
    { path: '1. Claude Context/CLAUDE.md', type: 'blob' as const, sha: 'b1' },
    { path: '1. Claude Context/notes.md', type: 'blob' as const, sha: 'b2' },
    { path: '2. Roadmaps and Resources', type: 'tree' as const, sha: 't2' },
    { path: '2. Roadmaps and Resources/v2-roadmap.md', type: 'blob' as const, sha: 'b3' },
    { path: '3. Compliance', type: 'tree' as const, sha: 't3' },
    { path: '3. Compliance/policies.md', type: 'blob' as const, sha: 'b4' },
    { path: 'docs', type: 'tree' as const, sha: 't4' },
    { path: 'docs/architecture.md', type: 'blob' as const, sha: 'b5' },
    { path: 'README.md', type: 'blob' as const, sha: 'b6' },
  ];

  it('populates files for sections whose paths contain spaces/periods/leading numbers', () => {
    // Phase 16 yml shape: paths WITHOUT trailing slash (post-fix); ignore:
    // lists the profile defaults that don't exist in this repo.
    const ymlConfig: TeamSyncYmlConfig = {
      schema_version: 2,
      classification: 'coding',
      sections: [
        { name: '1. Claude Context', path: '1. Claude Context', render: 'file_tree' },
        { name: '2. Roadmaps and Resources', path: '2. Roadmaps and Resources', render: 'file_tree' },
        { name: '3. Compliance', path: '3. Compliance', render: 'file_tree' },
      ],
      ignore: ['src', 'tests'],
    };
    const defaults = buildSectionsFromProfile({
      classification: 'coding',
      tree_entries: monorepoTree,
    });
    const merged = applyTeamSyncYmlOverrides(defaults, ymlConfig, monorepoTree);

    // Custom sections must be present + populated.
    const ccx = merged.find((s) => s.path === '1. Claude Context');
    expect(ccx).toBeDefined();
    expect(ccx!.files.map((f) => f.path)).toEqual([
      '1. Claude Context/CLAUDE.md',
      '1. Claude Context/notes.md',
    ]);

    const roadmaps = merged.find((s) => s.path === '2. Roadmaps and Resources');
    expect(roadmaps).toBeDefined();
    expect(roadmaps!.files.map((f) => f.path)).toEqual([
      '2. Roadmaps and Resources/v2-roadmap.md',
    ]);

    const compliance = merged.find((s) => s.path === '3. Compliance');
    expect(compliance).toBeDefined();
    expect(compliance!.files.map((f) => f.path)).toEqual([
      '3. Compliance/policies.md',
    ]);
  });

  it('honors config.ignore — profile-default sections in the list are removed from output', () => {
    const ymlConfig: TeamSyncYmlConfig = {
      schema_version: 2,
      classification: 'coding',
      sections: [
        { name: '1. Claude Context', path: '1. Claude Context', render: 'file_tree' },
      ],
      // Hides Code (src) + Tests (tests). Leaves Overview (path: '') + Docs
      // (docs) since they're not in ignore.
      ignore: ['src', 'tests'],
    };
    const defaults = buildSectionsFromProfile({
      classification: 'coding',
      tree_entries: monorepoTree,
    });
    const merged = applyTeamSyncYmlOverrides(defaults, ymlConfig, monorepoTree);
    const paths = merged.map((s) => s.path);
    expect(paths).not.toContain('src');
    expect(paths).not.toContain('tests');
    expect(paths).toContain('docs');
    expect(paths).toContain('1. Claude Context');
  });

  it('parser-side trailing-slash strip — yml with `path: "foo/"` is normalized so applyTeamSyncYmlOverrides matches files', async () => {
    // Simulates an older-import-generated yml (pre-2026-05-26 fix) with
    // trailing slashes. The parser normalizes; conventions.ts then matches.
    const { parseAndValidate } = await import('./team-sync-yml');
    const ymlText = `schema_version: 2
classification: coding
sections:
  - name: "1. Claude Context"
    path: "1. Claude Context/"
    render: file_tree
ignore:
  - "src/"
  - "tests/"
`;
    const { config, errors } = parseAndValidate(ymlText);
    const errs = errors.filter((e) => e.severity === 'error');
    expect(errs).toEqual([]);
    expect(config).not.toBeNull();
    expect(config!.sections![0].path).toBe('1. Claude Context'); // stripped
    expect(config!.ignore).toEqual(['src', 'tests']); // stripped

    const defaults = buildSectionsFromProfile({
      classification: 'coding',
      tree_entries: monorepoTree,
    });
    const merged = applyTeamSyncYmlOverrides(defaults, config!, monorepoTree);
    const ccx = merged.find((s) => s.path === '1. Claude Context');
    expect(ccx!.files.map((f) => f.path)).toEqual([
      '1. Claude Context/CLAUDE.md',
      '1. Claude Context/notes.md',
    ]);
  });

  it('runs the ignore-filter even when the yml declares no `sections:` (E-07 early-return fix)', () => {
    // Regression: applyTeamSyncYmlOverrides used to early-return the profile
    // DEFAULTS verbatim whenever `sections:` was empty/absent — skipping the
    // Pass-3 ignore-filter. A yml that carried ONLY `ignore:` (to nullify
    // profile-default ghost sections) therefore still surfaced every default
    // section ("No files yet"). Pass 3 must run regardless of `sections:`.
    const tree = [
      { path: 'README.md', type: 'blob' as const, sha: 'r' },
      { path: 'docs', type: 'tree' as const, sha: 'd' },
      { path: 'docs/architecture.md', type: 'blob' as const, sha: 'da' },
      { path: 'src', type: 'tree' as const, sha: 's' },
      { path: 'src/index.ts', type: 'blob' as const, sha: 'si' },
    ];
    const defaults = buildSectionsFromProfile({
      classification: 'coding',
      tree_entries: tree,
    });
    // Sanity: defaults carry the 4 coding sections.
    expect(defaults.map((s) => s.path).sort()).toEqual(['', 'docs', 'src', 'tests']);

    const config: TeamSyncYmlConfig = {
      schema_version: 2,
      classification: 'coding',
      // NO `sections:` — only an ignore list nullifying profile defaults.
      ignore: ['docs', 'src', 'tests'],
    };
    const merged = applyTeamSyncYmlOverrides(defaults, config, tree);
    const paths = merged.map((s) => s.path);
    expect(paths).not.toContain('docs');
    expect(paths).not.toContain('src');
    expect(paths).not.toContain('tests');
    // Overview (path '') is not in ignore → survives.
    expect(paths).toContain('');
  });

  it('preserves defaults when the yml has neither `sections:` nor `ignore:`', () => {
    const tree = [
      { path: 'README.md', type: 'blob' as const, sha: 'r' },
      { path: 'src', type: 'tree' as const, sha: 's' },
      { path: 'src/index.ts', type: 'blob' as const, sha: 'si' },
    ];
    const defaults = buildSectionsFromProfile({
      classification: 'coding',
      tree_entries: tree,
    });
    const config: TeamSyncYmlConfig = {
      schema_version: 2,
      classification: 'coding',
    };
    const merged = applyTeamSyncYmlOverrides(defaults, config, tree);
    expect(merged.map((s) => s.path)).toEqual(defaults.map((s) => s.path));
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Phase 16 file-visibility feature (2026-05-26) — grayed blobs pass through the
// section builders; only ignore[]-matched blobs are dropped (Task B-tests).
// ─────────────────────────────────────────────────────────────────────────────

describe('github/conventions.ts — file-visibility grayed/ignore filtering (Task B)', () => {
  // Coding repo carrying a renderable blob (.ts), a grayed blob (.png), and a
  // renderable blob nested under a would-be-ignored folder (src/vendor).
  const tree = [
    { path: 'README.md', type: 'blob' as const, sha: 'r' },
    { path: 'src', type: 'tree' as const, sha: 's' },
    { path: 'src/index.ts', type: 'blob' as const, sha: 'si' }, // renderable
    { path: 'src/logo.png', type: 'blob' as const, sha: 'sl' }, // grayed
    { path: 'src/vendor', type: 'tree' as const, sha: 'sv' },
    { path: 'src/vendor/lib.js', type: 'blob' as const, sha: 'svl' }, // renderable, under vendor
  ];

  it('buildSectionsFromProfile INCLUDES grayed blobs in RenderedSection.files', () => {
    const sections = buildSectionsFromProfile({ classification: 'coding', tree_entries: tree });
    const code = sections.find((s) => s.path === 'src');
    expect(code).toBeDefined();
    const paths = code!.files.map((f) => f.path);
    // Pre-feature behavior excluded non-renderable blobs; v2 contract passes
    // grayed through (visibility decided on render).
    expect(paths).toContain('src/logo.png'); // grayed → included
    expect(paths).toContain('src/index.ts'); // renderable → included
  });

  it('applyTeamSyncYmlOverrides EXCLUDES blobs matching config.ignore[] but keeps non-matching grayed blobs', () => {
    const config: TeamSyncYmlConfig = {
      schema_version: 2,
      classification: 'coding',
      sections: [{ name: 'Code', path: 'src', render: 'file_tree' }],
      ignore: ['src/vendor'],
    };
    const defaults = buildSectionsFromProfile({ classification: 'coding', tree_entries: tree });
    const merged = applyTeamSyncYmlOverrides(defaults, config, tree);
    const code = merged.find((s) => s.path === 'src');
    expect(code).toBeDefined();
    const paths = code!.files.map((f) => f.path);
    expect(paths).not.toContain('src/vendor/lib.js'); // ignore[] match → hidden
    expect(paths).toContain('src/logo.png'); // grayed, not ignored → included
    expect(paths).toContain('src/index.ts'); // renderable → included
  });

  it('empty config.ignore treats grayed and renderable blobs identically (both pass through)', () => {
    const config: TeamSyncYmlConfig = {
      schema_version: 2,
      classification: 'coding',
      sections: [{ name: 'Code', path: 'src', render: 'file_tree' }],
      // no ignore
    };
    const defaults = buildSectionsFromProfile({ classification: 'coding', tree_entries: tree });
    const merged = applyTeamSyncYmlOverrides(defaults, config, tree);
    const code = merged.find((s) => s.path === 'src');
    const paths = code!.files.map((f) => f.path);
    expect(paths).toContain('src/index.ts'); // renderable
    expect(paths).toContain('src/logo.png'); // grayed
    expect(paths).toContain('src/vendor/lib.js'); // nothing ignored
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// v2.0.5 E-07 — GSD-aware render mode
// ─────────────────────────────────────────────────────────────────────────────

describe('github/conventions.ts — GSD-aware render mode (isGsdRepo + buildGsdSections)', () => {
  // A representative default GSD `.planning/` tree: top-level docs, a phases
  // dir with a nested phase (PLAN + SUMMARY), a todos dir, a `.state` dir, and
  // a graphs dir holding a `.jsonl` state/graph file.
  const gsdTree = [
    { path: 'README.md', type: 'blob' as const, sha: 'r' },
    { path: '.planning', type: 'tree' as const, sha: 'p' },
    { path: '.planning/PROJECT.md', type: 'blob' as const, sha: 'p1' },
    { path: '.planning/ROADMAP.md', type: 'blob' as const, sha: 'p2' },
    { path: '.planning/STATE.md', type: 'blob' as const, sha: 'p3' },
    { path: '.planning/phases', type: 'tree' as const, sha: 'ph' },
    { path: '.planning/phases/01-foo', type: 'tree' as const, sha: 'ph1' },
    { path: '.planning/phases/01-foo/PLAN.md', type: 'blob' as const, sha: 'plan1' },
    { path: '.planning/phases/01-foo/SUMMARY.md', type: 'blob' as const, sha: 'sum1' },
    { path: '.planning/todos', type: 'tree' as const, sha: 'td' },
    { path: '.planning/todos/pending', type: 'tree' as const, sha: 'tdp' },
    { path: '.planning/todos/pending/some-todo.md', type: 'blob' as const, sha: 'td1' },
    { path: '.planning/.state', type: 'tree' as const, sha: 'st' },
    { path: '.planning/.state/sessions', type: 'tree' as const, sha: 'sts' },
    { path: '.planning/.state/sessions/2026-07-07.md', type: 'blob' as const, sha: 'st1' },
    { path: '.planning/graphs', type: 'tree' as const, sha: 'g' },
    { path: '.planning/graphs/knowledge.jsonl', type: 'blob' as const, sha: 'g1' },
  ];

  it('isGsdRepo → true for a `.planning/` tree with canonical artifacts', () => {
    expect(isGsdRepo(gsdTree)).toBe(true);
  });

  it('isGsdRepo → true when only a phases/ dir is present (no top-level docs)', () => {
    expect(
      isGsdRepo([
        { path: '.planning', type: 'tree', sha: 'p' },
        { path: '.planning/phases', type: 'tree', sha: 'ph' },
        { path: '.planning/phases/01-x/PLAN.md', type: 'blob', sha: 'x' },
      ]),
    ).toBe(true);
  });

  it('isGsdRepo → false for a repo with no `.planning/`', () => {
    expect(
      isGsdRepo([
        { path: 'README.md', type: 'blob', sha: 'r' },
        { path: 'src', type: 'tree', sha: 's' },
        { path: 'src/index.ts', type: 'blob', sha: 'si' },
      ]),
    ).toBe(false);
  });

  it('isGsdRepo → false when `.planning/` exists but has no canonical GSD artifact', () => {
    expect(
      isGsdRepo([
        { path: '.planning', type: 'tree', sha: 'p' },
        { path: '.planning/random.txt', type: 'blob', sha: 'x' },
      ]),
    ).toBe(false);
  });

  it('buildGsdSections emits Overview + Roadmap + one file_tree per sub-dir, canonical-first', () => {
    const sections = buildGsdSections({ tree_entries: gsdTree });
    // Order: Overview, Roadmap, then canonical dirs (Phases, Todos, State),
    // then remaining dirs alphabetically (Graphs).
    expect(sections.map((s) => s.name)).toEqual([
      'Overview',
      'Roadmap',
      'Phases',
      'Todos',
      'State',
      'Graphs',
    ]);
    expect(sections.map((s) => s.render)).toEqual([
      'overview',
      'docs_accordion',
      'file_tree',
      'file_tree',
      'file_tree',
      'file_tree',
    ]);
  });

  it("buildGsdSections Roadmap holds ONLY the top-level `.planning/*.md` docs (not nested ones)", () => {
    const sections = buildGsdSections({ tree_entries: gsdTree });
    const roadmap = sections.find((s) => s.name === 'Roadmap');
    expect(roadmap).toBeDefined();
    expect(roadmap!.path).toBe('.planning');
    expect(roadmap!.files.map((f) => f.path).sort()).toEqual([
      '.planning/PROJECT.md',
      '.planning/ROADMAP.md',
      '.planning/STATE.md',
    ]);
  });

  it('buildGsdSections Phases surfaces the nested PLAN.md / SUMMARY.md files (acceptance)', () => {
    const sections = buildGsdSections({ tree_entries: gsdTree });
    const phases = sections.find((s) => s.name === 'Phases');
    expect(phases).toBeDefined();
    expect(phases!.render).toBe('file_tree');
    expect(phases!.path).toBe('.planning/phases');
    expect(phases!.files.map((f) => f.path)).toEqual([
      '.planning/phases/01-foo/PLAN.md',
      '.planning/phases/01-foo/SUMMARY.md',
    ]);
  });

  it('buildGsdSections maps `.state` → "State" and includes the `.jsonl` graph file (renderable)', () => {
    const sections = buildGsdSections({ tree_entries: gsdTree });
    const state = sections.find((s) => s.name === 'State');
    expect(state!.path).toBe('.planning/.state');
    expect(state!.files.map((f) => f.path)).toEqual([
      '.planning/.state/sessions/2026-07-07.md',
    ]);
    // The `.jsonl` graph file is renderable (not hidden) and lands in Graphs.
    const graphs = sections.find((s) => s.name === 'Graphs');
    expect(graphs!.files.map((f) => f.path)).toEqual([
      '.planning/graphs/knowledge.jsonl',
    ]);
  });

  it('buildGsdSections omits Overview when the repo has no README, and emits no empty sections', () => {
    const noReadme = gsdTree.filter((e) => e.path !== 'README.md');
    const sections = buildGsdSections({ tree_entries: noReadme });
    expect(sections.find((s) => s.name === 'Overview')).toBeUndefined();
    // No section is empty.
    for (const s of sections) {
      if (s.render === 'overview') continue; // overview drives README, files intentionally []
      expect(s.files.length).toBeGreaterThan(0);
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// E-07 GSD+yml merge — mergeGsdSections + the collapsed read-path gate
// ─────────────────────────────────────────────────────────────────────────────

describe('github/conventions.ts — mergeGsdSections (E-07 GSD+yml merge)', () => {
  const gsdOverview: RenderedSection = { name: 'Overview', render: 'overview', path: '', files: [] };
  const gsdRoadmap: RenderedSection = {
    name: 'Roadmap',
    render: 'docs_accordion',
    path: '.planning',
    files: [{ path: '.planning/ROADMAP.md', type: 'blob', sha: 'r' }],
  };
  const gsdPhases: RenderedSection = {
    name: 'Phases',
    render: 'file_tree',
    path: '.planning/phases',
    files: [{ path: '.planning/phases/01-x/PLAN.md', type: 'blob', sha: 'p' }],
  };

  it('dedupes Overview by path — the base (yml/profile) Overview wins, no duplicate', () => {
    const baseOverview: RenderedSection = {
      name: 'Overview',
      render: 'overview',
      path: '',
      files: [{ path: 'README.md', type: 'blob', sha: 'base' }],
    };
    const merged = mergeGsdSections([baseOverview], [gsdOverview, gsdRoadmap, gsdPhases]);
    const overviews = merged.filter((s) => s.name === 'Overview' || s.path === '');
    expect(overviews).toHaveLength(1);
    // The kept Overview is the BASE one (yml wins on conflict).
    expect(overviews[0]).toBe(baseOverview);
    // Non-colliding GSD sections were appended.
    expect(merged.map((s) => s.name)).toEqual(['Overview', 'Roadmap', 'Phases']);
  });

  it('dedupes by NAME even when the path differs (yml section with same name wins)', () => {
    const baseRoadmap: RenderedSection = {
      name: 'Roadmap',
      render: 'file_tree',
      path: 'custom-roadmap',
      files: [],
    };
    const merged = mergeGsdSections([baseRoadmap], [gsdRoadmap, gsdPhases]);
    // GSD Roadmap (path '.planning') is skipped — name collides with base.
    expect(merged.filter((s) => s.name === 'Roadmap')).toHaveLength(1);
    expect(merged.find((s) => s.name === 'Roadmap')).toBe(baseRoadmap);
    expect(merged.some((s) => s.path === '.planning')).toBe(false);
    // Phases still appended.
    expect(merged.some((s) => s.name === 'Phases')).toBe(true);
  });

  it('appends all non-colliding GSD sections after the base, order preserved', () => {
    const base: RenderedSection[] = [
      { name: 'Code', render: 'file_tree', path: 'src', files: [] },
      { name: 'Tests', render: 'file_tree', path: 'tests', files: [] },
    ];
    const merged = mergeGsdSections(base, [gsdOverview, gsdRoadmap, gsdPhases]);
    expect(merged.map((s) => s.name)).toEqual([
      'Code',
      'Tests',
      'Overview',
      'Roadmap',
      'Phases',
    ]);
  });

  it('empty GSD input → base returned unchanged', () => {
    const base: RenderedSection[] = [{ name: 'Code', render: 'file_tree', path: 'src', files: [] }];
    expect(mergeGsdSections(base, [])).toEqual(base);
  });
});

describe('github/conventions.ts — collapsed read-path gate (E-07 GSD+yml merge)', () => {
  // A hybrid repo: real code (src/) AND a GSD `.planning/` tree.
  const hybridTree = [
    { path: 'README.md', type: 'blob' as const, sha: 'r' },
    { path: 'src', type: 'tree' as const, sha: 's' },
    { path: 'src/index.ts', type: 'blob' as const, sha: 'si' },
    { path: '.planning', type: 'tree' as const, sha: 'p' },
    { path: '.planning/ROADMAP.md', type: 'blob' as const, sha: 'p1' },
    { path: '.planning/phases', type: 'tree' as const, sha: 'ph' },
    { path: '.planning/phases/01-foo/PLAN.md', type: 'blob' as const, sha: 'plan1' },
  ];

  /**
   * Faithful reproduction of repo-structure.ts `getRepoStructure`'s section-
   * building gate (the I/O-free core). Kept in lockstep with that gate: the
   * orchestrator is DB/GitHub-bound, so — like the empty-folders regression
   * tests above — we exercise the pure composition it runs, not the route.
   */
  function selectSections(args: {
    classification: string;
    tree_entries: typeof hybridTree;
    ymlConfig: TeamSyncYmlConfig | null;
  }): RenderedSection[] {
    const { classification, tree_entries, ymlConfig } = args;
    const gsdMode = !ymlConfig && isGsdRepo(tree_entries);
    const wantGsd = !!ymlConfig?.gsd || gsdMode;
    if (gsdMode) {
      return buildGsdSections({ tree_entries });
    }
    let sections = buildSectionsFromProfile({ classification, tree_entries });
    if (ymlConfig) {
      sections = applyTeamSyncYmlOverrides(sections, ymlConfig, tree_entries);
    }
    if (wantGsd) {
      sections = mergeGsdSections(sections, buildGsdSections({ tree_entries }));
    }
    return sections;
  }

  it('yml.gsd:true → GSD `.planning/` sections merged onto the yml/profile sections', () => {
    const ymlConfig: TeamSyncYmlConfig = {
      schema_version: 2,
      classification: 'coding',
      gsd: true,
    };
    const sections = selectSections({
      classification: 'coding',
      tree_entries: hybridTree,
      ymlConfig,
    });
    const names = sections.map((s) => s.name);
    // Profile/code sections present …
    expect(names).toContain('Code'); // path src
    // … AND the merged GSD planning sections present.
    expect(names).toContain('Roadmap');
    expect(names).toContain('Phases');
    // No duplicate Overview (deduped on the merge).
    expect(sections.filter((s) => s.path === '')).toHaveLength(1);
    // The `.planning` sections actually carry their files.
    expect(sections.find((s) => s.name === 'Phases')!.files.map((f) => f.path)).toEqual([
      '.planning/phases/01-foo/PLAN.md',
    ]);
  });

  it('no-yml + isGsdRepo → PURE GSD sections (base E-07 path, no profile sections)', () => {
    const sections = selectSections({
      classification: 'coding',
      tree_entries: hybridTree,
      ymlConfig: null,
    });
    // Identical to buildGsdSections alone — no profile Code/Tests bleed-through.
    const gsdOnly = buildGsdSections({ tree_entries: hybridTree });
    expect(sections.map((s) => s.name)).toEqual(gsdOnly.map((s) => s.name));
    expect(sections.some((s) => s.name === 'Code')).toBe(false);
    expect(sections.some((s) => s.name === 'Tests')).toBe(false);
  });

  it('yml WITHOUT gsd → NO GSD sections (unchanged; backward-compat)', () => {
    const ymlConfig: TeamSyncYmlConfig = {
      schema_version: 2,
      classification: 'coding',
      // no `gsd`
    };
    const sections = selectSections({
      classification: 'coding',
      tree_entries: hybridTree,
      ymlConfig,
    });
    // Exactly the coding profile defaults — no `.planning` sections merged in.
    expect(sections.map((s) => s.path).sort()).toEqual(['', 'docs', 'src', 'tests']);
    expect(sections.some((s) => s.path.startsWith('.planning'))).toBe(false);
  });
});

describe('github/conventions.ts — deviation detection + section builder + frontmatter telemetry', () => {
  it.todo('detectDeviations flags missing_required_file when scaffold file is absent from tree');
  it.todo('detectDeviations flags unexpected_file when a top-level blob is not in profile scaffold');
  it.todo('detectDeviations flags tree_truncated when truncated=true');
  it.todo('buildSectionsFromProfile builds 4 coding sections for coding profile');
  it.todo('buildSectionsFromProfile builds 4 outreach sections including Contacts/Interactions/Notes');
  it.todo('buildSectionsFromProfile filters out files with disallowed extensions');
  it.todo('applyTeamSyncYmlOverrides replaces default section in place when override path matches');
  it.todo('applyTeamSyncYmlOverrides appends override section after defaults when path is not in defaults');
  it.todo('applyTeamSyncYmlOverrides preserves all default sections when config.sections is empty');
  it.todo('emitDeviationAudits emits one audit per (type, actual, hour-bucket)');
  it.todo('emitDeviationAudits dedups duplicate deviations within same hour bucket');
});

// ─────────────────────────────────────────────────────────────────────────────
// MED-5 frontmatter telemetry + v2.1 nav-latency P2 (bounded-pool parallelism)
// ─────────────────────────────────────────────────────────────────────────────

describe('github/conventions.ts — detectFrontmatterDeviations (MED-5 + P2 pool)', () => {
  // A small outreach tree: 2 contacts (one missing required `name`) + 2
  // interactions (one with a bad enum + non-ISO date). trees also carry the
  // section dir entries (ignored — only .md blobs under the section path count).
  const outreachTree = [
    { path: 'contacts', type: 'tree' as const, sha: 'tc' },
    { path: 'contacts/alice.md', type: 'blob' as const, sha: 'c1' },
    { path: 'contacts/bob.md', type: 'blob' as const, sha: 'c2' },
    { path: 'interactions', type: 'tree' as const, sha: 'ti' },
    { path: 'interactions/i1.md', type: 'blob' as const, sha: 'x1' },
    { path: 'interactions/i2.md', type: 'blob' as const, sha: 'x2' },
    { path: 'README.md', type: 'blob' as const, sha: 'r1' },
  ];

  const fileContent: Record<string, string> = {
    'contacts/alice.md': '---\nname: Alice\nemail: alice@example.com\n---\nAlice.',
    'contacts/bob.md': '---\nemail: bob@example.com\n---\nBob (no name — required).',
    'interactions/i1.md': '---\ndate: 2026-01-02\ncontact_ref: alice\nkind: call\n---\nCalled.',
    'interactions/i2.md': '---\ndate: not-a-date\ncontact_ref: alice\nkind: zoom\n---\nBad.',
  };
  const makeFetch = () => async (path: string) => {
    const c = fileContent[path];
    if (c === undefined) throw new Error(`no such file: ${path}`);
    return c;
  };

  it("emits frontmatter_missing for a contact missing required 'name'", async () => {
    const devs = await detectFrontmatterDeviations({
      classification: 'outreach',
      tree_entries: outreachTree,
      fetchFile: makeFetch(),
    });
    expect(
      devs.some((d) => d.type === 'frontmatter_missing' && d.actual === 'contacts/bob.md'),
    ).toBe(true);
  });

  it('emits frontmatter_invalid for an interaction with an out-of-enum kind + non-ISO date', async () => {
    const devs = await detectFrontmatterDeviations({
      classification: 'outreach',
      tree_entries: outreachTree,
      fetchFile: makeFetch(),
    });
    const i2 = devs.filter((d) => d.actual.startsWith('interactions/i2.md'));
    expect(i2.some((d) => /kind must be one of/.test(d.expected))).toBe(true);
    expect(i2.some((d) => /date must be ISO date/.test(d.expected))).toBe(true);
  });

  it('returns [] for the coding profile (no frontmatter specs declared)', async () => {
    const devs = await detectFrontmatterDeviations({
      classification: 'coding',
      tree_entries: outreachTree,
      fetchFile: makeFetch(),
    });
    expect(devs).toEqual([]);
  });

  it('skips files whose fetchFile throws (fetch failure ≠ violation)', async () => {
    const devs = await detectFrontmatterDeviations({
      classification: 'outreach',
      tree_entries: outreachTree,
      // Every fetch throws → nothing to validate → no deviations.
      fetchFile: async () => {
        throw new Error('boom');
      },
    });
    expect(devs).toEqual([]);
  });

  it('P2: caps in-flight fetches at the concurrency bound', async () => {
    // 20 valid contacts → more files than the pool width, so the bound bites.
    const manyTree = Array.from({ length: 20 }, (_, i) => ({
      path: `contacts/c${i}.md`,
      type: 'blob' as const,
      sha: `s${i}`,
    }));
    let inFlight = 0;
    let maxInFlight = 0;
    const fetchFile = async (_path: string) => {
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((r) => setTimeout(r, 5));
      inFlight -= 1;
      return '---\nname: X\n---\nok';
    };

    await detectFrontmatterDeviations({
      classification: 'outreach',
      tree_entries: manyTree,
      fetchFile,
      concurrency: 8,
    });
    expect(maxInFlight).toBeLessThanOrEqual(8);
    expect(maxInFlight).toBeGreaterThan(1); // proves real parallelism, not serial

    // A lower bound is respected too.
    inFlight = 0;
    maxInFlight = 0;
    await detectFrontmatterDeviations({
      classification: 'outreach',
      tree_entries: manyTree,
      fetchFile,
      concurrency: 3,
    });
    expect(maxInFlight).toBeLessThanOrEqual(3);
  });

  it('P2: parallel output is byte-identical to serial (concurrency 1)', async () => {
    const serial = await detectFrontmatterDeviations({
      classification: 'outreach',
      tree_entries: outreachTree,
      fetchFile: makeFetch(),
      concurrency: 1,
    });
    const parallel = await detectFrontmatterDeviations({
      classification: 'outreach',
      tree_entries: outreachTree,
      fetchFile: makeFetch(),
      concurrency: 8,
    });
    expect(parallel).toEqual(serial);
    expect(serial.length).toBeGreaterThan(0); // guard: fixture actually deviates
  });
});
