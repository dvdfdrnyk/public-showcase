import { describe, it, expect } from 'vitest';
import {
  composeImportCommand,
  filterMemories,
  collectTags,
  collectSubtags,
  buildSubtagLabelMap,
  resolveSubtagLabel,
  orderSubtagsForDisplay,
  computePackStamp,
} from './select';
import type { MemoryCatalogItem, SubtagManifest } from './registry';

function item(over: Partial<MemoryCatalogItem>): MemoryCatalogItem {
  return {
    id: '1',
    name: 'mem',
    description: '',
    version: '1',
    tags: [],
    subtags: [],
    file: '1-mem.md',
    dir: 'global',
    scope: 'global',
    source: 'global',
    ...over,
  };
}

const MANIFEST: SubtagManifest = {
  version: 1,
  subtags: [
    { id: 'plat', label: 'platform-gotcha', definition: 'd1' },
    { id: 'tool', label: 'tooling-gotcha', definition: 'd2' },
    { id: 'projk', label: 'project-knowledge', definition: 'd3' },
  ],
};

describe('composeImportCommand', () => {
  it('collapses a full global selection to `all`', () => {
    const c = composeImportCommand({ preset: 'teamsync', globalIds: ['1', '2', '3'], allGlobalIds: ['1', '2', '3'] });
    expect(c.globalsToken).toBe('all');
    expect(c.presetToken).toBe('teamsync');
    expect(c.command).toBe('/teamsync:import-memory --preset teamsync --globals all');
    expect(c.empty).toBe(false);
  });

  it('emits a sorted comma id list for a subset', () => {
    const c = composeImportCommand({ preset: 'none', globalIds: ['3', '1'], allGlobalIds: ['1', '2', '3'] });
    expect(c.globalsToken).toBe('1,3');
    expect(c.command).toBe('/teamsync:import-memory --preset none --globals 1,3');
  });

  it('emits `none` for zero globals', () => {
    const c = composeImportCommand({ preset: 'teamsync', globalIds: [], allGlobalIds: ['1', '2'] });
    expect(c.globalsToken).toBe('none');
    expect(c.empty).toBe(false); // preset makes it non-empty
  });

  it('flags an empty selection (no preset + no globals)', () => {
    const c = composeImportCommand({ preset: 'none', globalIds: [], allGlobalIds: ['1'] });
    expect(c.empty).toBe(true);
  });

  it('normalizes a falsy preset to `none`', () => {
    const c = composeImportCommand({ preset: '', globalIds: ['1'], allGlobalIds: ['1', '2'] });
    expect(c.presetToken).toBe('none');
  });
});

describe('filterMemories', () => {
  const items = [
    item({ id: '1', name: 'windows-paths', description: 'Windows path gotchas', tags: ['windows', 'toolchain'] }),
    item({ id: '2', name: 'git-stash', description: 'git stash renames', tags: ['git', 'utility'] }),
    item({ id: '3', name: 'timezone-display', description: 'Eastern US display rule', tags: ['utility'] }),
  ];

  it('returns input unchanged for an empty filter', () => {
    expect(filterMemories(items, {})).toBe(items);
  });

  it('matches free text against name (case-insensitive)', () => {
    expect(filterMemories(items, { text: 'GIT' }).map((m) => m.id)).toEqual(['2']);
  });

  it('matches free text against description', () => {
    expect(filterMemories(items, { text: 'eastern' }).map((m) => m.id)).toEqual(['3']);
  });

  it('filters by tag with OR semantics', () => {
    expect(filterMemories(items, { tags: ['utility'] }).map((m) => m.id)).toEqual(['2', '3']);
    expect(filterMemories(items, { tags: ['windows', 'git'] }).map((m) => m.id)).toEqual(['1', '2']);
  });

  it('combines text AND tag constraints', () => {
    expect(filterMemories(items, { text: 'stash', tags: ['utility'] }).map((m) => m.id)).toEqual(['2']);
    expect(filterMemories(items, { text: 'stash', tags: ['windows'] })).toHaveLength(0);
  });
});

describe('collectTags', () => {
  it('returns a sorted, de-duped, lower-cased tag set', () => {
    const items = [item({ tags: ['Git', 'utility'] }), item({ tags: ['git', 'windows'] })];
    expect(collectTags(items)).toEqual(['git', 'utility', 'windows']);
  });
});

describe('subtag filtering + resolution', () => {
  const items = [
    item({ id: '1', name: 'windows-paths', subtags: ['plat', 'projk'] }),
    item({ id: '2', name: 'git-stash', subtags: ['tool'] }),
    item({ id: '3', name: 'timezone', subtags: [] }),
  ];

  it('filters by subtag id with OR semantics', () => {
    expect(filterMemories(items, { subtags: ['projk'] }).map((m) => m.id)).toEqual(['1']);
    expect(filterMemories(items, { subtags: ['plat', 'tool'] }).map((m) => m.id)).toEqual(['1', '2']);
  });

  it('combines free text AND subtag constraints', () => {
    expect(filterMemories(items, { text: 'git', subtags: ['tool'] }).map((m) => m.id)).toEqual(['2']);
    expect(filterMemories(items, { text: 'git', subtags: ['plat'] })).toHaveLength(0);
  });

  it('subtags are independent of tags in the filter', () => {
    const tagged = [item({ id: '9', tags: ['tool'], subtags: [] })];
    // A `tool` in `tags` must NOT match a `tool` subtag filter.
    expect(filterMemories(tagged, { subtags: ['tool'] })).toHaveLength(0);
    expect(filterMemories(tagged, { tags: ['tool'] })).toHaveLength(1);
  });

  it('collectSubtags returns a sorted, de-duped, lower-cased id set', () => {
    const its = [item({ subtags: ['Plat', 'tool'] }), item({ subtags: ['plat', 'projk'] })];
    expect(collectSubtags(its)).toEqual(['plat', 'projk', 'tool']);
  });

  it('buildSubtagLabelMap + resolveSubtagLabel resolve ids to labels (raw id fallback)', () => {
    const map = buildSubtagLabelMap(MANIFEST);
    expect(resolveSubtagLabel(map, 'plat')).toBe('platform-gotcha');
    expect(resolveSubtagLabel(map, 'unknown')).toBe('unknown'); // unmapped → raw id
    expect(resolveSubtagLabel(buildSubtagLabelMap(null), 'plat')).toBe('plat'); // no manifest
  });

  it('orderSubtagsForDisplay uses manifest order then appends unmapped present ids (sorted)', () => {
    const its = [item({ subtags: ['zeta', 'projk', 'plat'] })];
    // manifest order: plat, tool, projk → present: plat, projk; then unmapped: zeta
    expect(orderSubtagsForDisplay(its, MANIFEST)).toEqual(['plat', 'projk', 'zeta']);
  });

  it('orderSubtagsForDisplay degrades to sorted present ids when the manifest is empty', () => {
    const its = [item({ subtags: ['tool', 'plat'] })];
    expect(orderSubtagsForDisplay(its, null)).toEqual(['plat', 'tool']);
  });
});

describe('computePackStamp', () => {
  it('is stable and order-independent for the same selection', () => {
    const a = [item({ id: '1', version: '2' }), item({ id: '2', version: '1' })];
    const b = [item({ id: '2', version: '1' }), item({ id: '1', version: '2' })];
    expect(computePackStamp('teamsync', a).digest).toBe(computePackStamp('teamsync', b).digest);
  });

  it('changes when a version changes', () => {
    const a = [item({ id: '1', version: '2' })];
    const b = [item({ id: '1', version: '3' })];
    expect(computePackStamp('teamsync', a).digest).not.toBe(computePackStamp('teamsync', b).digest);
  });

  it('summarizes mandatory (preset) vs global counts', () => {
    const sel = [
      item({ id: '50', scope: 'project', source: 'teamsync' }),
      item({ id: '1', scope: 'global', source: 'global' }),
      item({ id: '2', scope: 'global', source: 'global' }),
    ];
    const s = computePackStamp('teamsync', sel);
    expect(s.summary).toContain('preset teamsync (1 mandatory)');
    expect(s.summary).toContain('2 globals');
  });
});
