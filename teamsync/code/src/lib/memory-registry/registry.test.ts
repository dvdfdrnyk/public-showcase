import { describe, it, expect } from 'vitest';
import {
  parseRegistryJson,
  parseManifest,
  parseTags,
  parseSubtags,
  parseListField,
  parseMemoryFrontmatter,
  parseSubtagManifest,
  fetchSubtagManifest,
  scopeFolder,
  buildCatalog,
  readMemory,
  RegistryUnreachableError,
  EMPTY_SUBTAG_MANIFEST,
  type RegistryReadFile,
} from './registry';
import type { RegistryLocation } from './config';

const LOC: RegistryLocation = { owner: 'example-org', name: 'claude-memory-registry', ref: 'main' };

// ── In-memory registry fixture (no HTTP, no live registry — the access to the
//    real repo is a prerequisite verified separately, not needed for these tests).
function makeFixture() {
  const files: Record<string, string> = {
    'registry.json': JSON.stringify({
      next_id: 100,
      manifests: {
        global: 'global/global-manifest.json',
        teamsync: 'projects/teamsync/project-teamsync-manifest.json',
        // A referenced-but-missing manifest is skipped gracefully.
        ghost: 'projects/ghost/missing.json',
      },
    }),
    'global/global-manifest.json': JSON.stringify({
      memories: [
        // No description / tags / subtags on the manifest → must hydrate from the .md.
        { id: 2, name: 'windows-paths', version: 3, file: '2-windows-paths.md' },
        // Description + tags + subtags already on the manifest → no .md read needed.
        {
          id: 1,
          name: 'git-stash',
          description: 'How git stash treats staged renames',
          version: 1,
          file: '1-git-stash.md',
          tags: ['Git', 'utility'],
          subtags: ['Tool'],
        },
      ],
    }),
    'projects/teamsync/project-teamsync-manifest.json': JSON.stringify({
      memories: [{ id: 50, name: 'thin-state', version: 2, file: '50-thin-state.md' }],
    }),
    'global/2-windows-paths.md': [
      '---',
      'name: windows-paths',
      'description: Windows path + toolchain gotchas',
      'tags:',
      '  - windows',
      '  - toolchain',
      'subtags:',
      '  - plat',
      '  - projk',
      '---',
      'Body about windows paths.',
    ].join('\n'),
    'projects/teamsync/50-thin-state.md': [
      '---',
      'name: thin-state',
      'description: STATE.md is a thin index over .state/',
      'tags: [state, gsd]',
      'subtags: [projk]',
      '---',
      'Body about thin state.',
    ].join('\n'),
    'subtags.json': JSON.stringify({
      version: 1,
      subtags: [
        { id: 'plat', label: 'platform-gotcha', definition: 'OS/shell behavior.' },
        // Upper-case id → normalized to lower-case.
        { id: 'PROJK', label: 'project-knowledge', definition: 'Durable facts.' },
        // No usable id → dropped; duplicate id → dropped (first wins).
        { id: '', label: 'bad', definition: 'no id' },
        { id: 'plat', label: 'dup', definition: 'duplicate' },
      ],
    }),
  };
  const reads: string[] = [];
  const readFile: RegistryReadFile = async (path) => {
    reads.push(path);
    return Object.prototype.hasOwnProperty.call(files, path) ? files[path] : null;
  };
  return { files, reads, readFile };
}

describe('parseRegistryJson', () => {
  it('parses next_id + manifests map', () => {
    const r = parseRegistryJson('{"next_id":5,"manifests":{"global":"global/m.json"}}');
    expect(r.next_id).toBe(5);
    expect(r.manifests).toEqual({ global: 'global/m.json' });
  });
  it('tolerates a missing manifests map', () => {
    expect(parseRegistryJson('{}').manifests).toEqual({});
  });
});

describe('parseManifest', () => {
  it('parses { memories: [...] }', () => {
    const e = parseManifest('{"memories":[{"id":1,"name":"a"}]}');
    expect(e).toHaveLength(1);
    expect(e[0].id).toBe(1);
  });
  it('accepts a bare array', () => {
    expect(parseManifest('[{"id":"x"}]')).toHaveLength(1);
  });
  it('drops entries without an id', () => {
    expect(parseManifest('{"memories":[{"name":"noid"},{"id":2}]}')).toHaveLength(1);
  });
});

describe('parseTags', () => {
  it('parses inline flow form', () => {
    expect(parseTags('tags: [git, utility, hooks]')).toEqual(['git', 'utility', 'hooks']);
  });
  it('parses inline CSV form', () => {
    expect(parseTags('tags: git, utility')).toEqual(['git', 'utility']);
  });
  it('parses block-sequence form', () => {
    expect(parseTags('name: x\ntags:\n  - windows\n  - git\n')).toEqual(['windows', 'git']);
  });
  it('lower-cases + de-dupes', () => {
    expect(parseTags('tags: [Git, git, GIT]')).toEqual(['git']);
  });
  it('returns [] when absent', () => {
    expect(parseTags('name: x')).toEqual([]);
  });
});

describe('parseSubtags / parseListField', () => {
  it('parses the `subtags` field independently of `tags`', () => {
    const fm = 'tags: [git]\nsubtags: [tool, invk]';
    expect(parseSubtags(fm)).toEqual(['tool', 'invk']);
    expect(parseTags(fm)).toEqual(['git']); // tags stays separate
  });
  it('parses subtags block-sequence form + lower-cases/de-dupes', () => {
    expect(parseSubtags('subtags:\n  - Plat\n  - plat\n  - Projk\n')).toEqual(['plat', 'projk']);
  });
  it('returns [] when subtags absent', () => {
    expect(parseSubtags('tags: [git]')).toEqual([]);
  });
  it('parseListField generalizes over an arbitrary key', () => {
    expect(parseListField('kinds: [a, b, a]', 'kinds')).toEqual(['a', 'b']);
  });
});

describe('parseMemoryFrontmatter', () => {
  it('extracts name/description/tags/subtags/version + body', () => {
    const raw =
      '---\nname: foo\ndescription: does a thing\nversion: 4\ntags: [a, b]\nsubtags: [plat, tool]\n---\nbody here';
    const fm = parseMemoryFrontmatter(raw);
    expect(fm).toEqual({
      name: 'foo',
      description: 'does a thing',
      tags: ['a', 'b'],
      subtags: ['plat', 'tool'],
      version: '4',
      body: 'body here',
    });
  });
  it('defaults subtags to [] when the field is absent', () => {
    expect(parseMemoryFrontmatter('---\nname: foo\ntags: [a]\n---\nbody').subtags).toEqual([]);
  });
  it('falls back to body-only when there is no frontmatter', () => {
    const fm = parseMemoryFrontmatter('just text');
    expect(fm.name).toBe('');
    expect(fm.body).toBe('just text');
  });
  it('tolerates a leading BOM + CRLF', () => {
    const fm = parseMemoryFrontmatter('﻿---\r\nname: bar\r\ndescription: d\r\n---\r\nbody');
    expect(fm.name).toBe('bar');
    expect(fm.description).toBe('d');
  });
});

describe('scopeFolder', () => {
  it('returns the dirname of a manifest path', () => {
    expect(scopeFolder('global/global-manifest.json')).toBe('global');
    expect(scopeFolder('projects/teamsync/m.json')).toBe('projects/teamsync');
    expect(scopeFolder('root.json')).toBe('');
  });
});

describe('buildCatalog', () => {
  it('reads registry.json + manifests and partitions global vs presets', async () => {
    const { readFile } = makeFixture();
    const cat = await buildCatalog({ readFile, location: LOC });
    expect(cat.global.map((m) => m.id)).toEqual(['1', '2']); // sorted by numeric id
    expect(cat.presets).toHaveLength(1);
    expect(cat.presets[0].key).toBe('teamsync');
    expect(cat.presets[0].memories[0]).toMatchObject({
      id: '50',
      scope: 'project',
      source: 'teamsync',
      dir: 'projects/teamsync',
      file: '50-thin-state.md',
    });
  });

  it('uses manifest description/tags/subtags when present (lower-cased)', async () => {
    const { readFile } = makeFixture();
    const cat = await buildCatalog({ readFile, location: LOC });
    const git = cat.global.find((m) => m.id === '1')!;
    expect(git.description).toBe('How git stash treats staged renames');
    expect(git.tags).toEqual(['git', 'utility']);
    expect(git.subtags).toEqual(['tool']); // lower-cased from manifest `Tool`
  });

  it('does NOT hydrate when hydrate is off (missing desc/tags/subtags stay empty)', async () => {
    const { readFile, reads } = makeFixture();
    const cat = await buildCatalog({ readFile, location: LOC });
    const win = cat.global.find((m) => m.id === '2')!;
    expect(win.description).toBe('');
    expect(win.tags).toEqual([]);
    expect(win.subtags).toEqual([]);
    // Only manifests + registry.json were read — no .md files.
    expect(reads.some((p) => p.endsWith('.md'))).toBe(false);
  });

  it('hydrates missing description/tags/subtags from the .md frontmatter when hydrate=true', async () => {
    const { readFile, reads } = makeFixture();
    const cat = await buildCatalog({ readFile, location: LOC, hydrate: true });
    const win = cat.global.find((m) => m.id === '2')!;
    expect(win.description).toBe('Windows path + toolchain gotchas');
    expect(win.tags).toEqual(['windows', 'toolchain']);
    expect(win.subtags).toEqual(['plat', 'projk']);
    const preset = cat.presets[0].memories[0];
    expect(preset.description).toBe('STATE.md is a thin index over .state/');
    expect(preset.tags).toEqual(['state', 'gsd']);
    expect(preset.subtags).toEqual(['projk']);
    // The already-complete entry (id 1 — has desc + tags + subtags) is NOT re-read.
    expect(reads).not.toContain('global/1-git-stash.md');
  });

  it('throws RegistryUnreachableError when registry.json is absent', async () => {
    const readFile: RegistryReadFile = async () => null;
    await expect(buildCatalog({ readFile, location: LOC })).rejects.toBeInstanceOf(RegistryUnreachableError);
  });

  // v2.0.5 E-10 fix: a repo-level 404 (whole registry repo/ref missing or no
  // App access) may surface as a THROWN octokit error rather than a null return.
  // buildCatalog must map that to RegistryUnreachableError so the route returns
  // the designed 502 instead of leaking a raw 500.
  it('throws RegistryUnreachableError when readFile throws a repo-level 404 (err.status shape)', async () => {
    const readFile: RegistryReadFile = async () => {
      throw { status: 404, message: 'Not Found' };
    };
    await expect(buildCatalog({ readFile, location: LOC })).rejects.toBeInstanceOf(RegistryUnreachableError);
  });

  it('throws RegistryUnreachableError when readFile throws an octokit-shaped 404 (err.response.status)', async () => {
    const readFile: RegistryReadFile = async () => {
      throw { response: { status: 404 }, message: 'Not Found' };
    };
    await expect(buildCatalog({ readFile, location: LOC })).rejects.toBeInstanceOf(RegistryUnreachableError);
  });

  it('re-throws a non-404 readFile error rather than masking it as unreachable', async () => {
    const boom = { status: 500, message: 'server error' };
    const readFile: RegistryReadFile = async () => {
      throw boom;
    };
    // A 500 is NOT registry-unreachable — it must propagate so the route can
    // classify it (and NOT be swallowed into a 502).
    await expect(buildCatalog({ readFile, location: LOC })).rejects.toBe(boom);
  });

  it('skips a referenced-but-missing manifest without failing', async () => {
    const { readFile } = makeFixture();
    const cat = await buildCatalog({ readFile, location: LOC });
    expect(cat.presets.map((p) => p.key)).not.toContain('ghost');
  });
});

describe('readMemory', () => {
  it('returns parsed frontmatter for an existing memory', async () => {
    const { readFile } = makeFixture();
    const fm = await readMemory(readFile, { dir: 'global', file: '2-windows-paths.md' });
    expect(fm?.description).toBe('Windows path + toolchain gotchas');
  });
  it('returns null for a missing memory', async () => {
    const { readFile } = makeFixture();
    expect(await readMemory(readFile, { dir: 'global', file: 'nope.md' })).toBeNull();
  });
});

describe('parseSubtagManifest', () => {
  it('parses version + entries, lower-cases ids, drops id-less + duplicate entries', () => {
    const m = parseSubtagManifest(
      JSON.stringify({
        version: 3,
        subtags: [
          { id: 'plat', label: 'platform-gotcha', definition: 'd1' },
          { id: 'TOOL', label: 'tooling-gotcha', definition: 'd2' },
          { id: '', label: 'noid', definition: 'dropped' },
          { id: 'plat', label: 'dup', definition: 'dropped' },
        ],
      }),
    );
    expect(m.version).toBe(3);
    expect(m.subtags).toEqual([
      { id: 'plat', label: 'platform-gotcha', definition: 'd1' },
      { id: 'tool', label: 'tooling-gotcha', definition: 'd2' },
    ]);
  });
  it('defaults version→0, missing label→id, missing definition→""', () => {
    const m = parseSubtagManifest(JSON.stringify({ subtags: [{ id: 'invk' }] }));
    expect(m.version).toBe(0);
    expect(m.subtags).toEqual([{ id: 'invk', label: 'invk', definition: '' }]);
  });
  it('tolerates a missing subtags array', () => {
    expect(parseSubtagManifest('{}').subtags).toEqual([]);
  });
});

describe('fetchSubtagManifest', () => {
  it('reads + parses subtags.json from the registry root', async () => {
    const { readFile, reads } = makeFixture();
    const m = await fetchSubtagManifest(readFile);
    expect(reads).toContain('subtags.json');
    expect(m.version).toBe(1);
    // `PROJK` lower-cased; id-less + duplicate dropped.
    expect(m.subtags.map((s) => s.id)).toEqual(['plat', 'projk']);
  });
  it('degrades to the empty manifest when subtags.json is absent (404 → null)', async () => {
    const readFile: RegistryReadFile = async () => null;
    expect(await fetchSubtagManifest(readFile)).toEqual(EMPTY_SUBTAG_MANIFEST);
  });
  it('degrades to the empty manifest when readFile throws (e.g. repo-level 404)', async () => {
    const readFile: RegistryReadFile = async () => {
      throw { status: 404 };
    };
    expect(await fetchSubtagManifest(readFile)).toEqual(EMPTY_SUBTAG_MANIFEST);
  });
  it('degrades to the empty manifest on invalid JSON (never throws)', async () => {
    const readFile: RegistryReadFile = async () => 'not json {';
    expect(await fetchSubtagManifest(readFile)).toEqual(EMPTY_SUBTAG_MANIFEST);
  });
});
