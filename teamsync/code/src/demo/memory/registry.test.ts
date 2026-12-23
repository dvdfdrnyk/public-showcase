import { describe, it, expect } from 'vitest';
import { createHash } from 'crypto';
import { DEMO_MEMORY_REGISTRY, memoryContentHash } from './registry';
import { SAMPLE_OWNER, SAMPLE_REPO_FOR } from '../repos/sample';
import { DEMO_PROJECTS } from '../fixtures';
import {
  buildCatalog,
  fetchSubtagManifest,
  parseManifest,
  parseMemoryFrontmatter,
  parseRegistryJson,
  readMemory,
  type RegistryReadFile,
} from '@/lib/memory-registry/registry';
import { composeImportCommand, computePackStamp, orderSubtagsForDisplay } from '@/lib/memory-registry/select';

/**
 * The demo's sample memory library (src/demo/memory/registry.ts) mirrors the
 * real registry repo, so the page's real catalog code reads it unchanged.
 * These read it with that code, from the bundled files (no database here; the
 * demo_base load and the route are in app/api/memory/registry/route.demo.test.ts).
 */

const files = new Map(DEMO_MEMORY_REGISTRY.files.map((f) => [f.path, f.content ?? '']));
const readFile: RegistryReadFile = async (path) => files.get(path) ?? null;
const location = { owner: DEMO_MEMORY_REGISTRY.owner, name: DEMO_MEMORY_REGISTRY.name, ref: DEMO_MEMORY_REGISTRY.ref };
const json = (path: string) => JSON.parse(files.get(path)!) as Record<string, unknown>;

describe('the sample memory library', () => {
  it('has the real registry repo layout: registry.json, subtags.json, a manifest per scope and a .md per memory', () => {
    const reg = parseRegistryJson(files.get('registry.json')!);
    expect(Object.keys(json('registry.json')).sort()).toEqual(['manifests', 'next_id']);
    expect(reg.manifests).toEqual({
      global: 'global/global-manifest.json',
      'harbor-mobile': 'projects/harbor-mobile/project-harbor-mobile-manifest.json',
      'billing-service': 'projects/billing-service/project-billing-service-manifest.json',
    });
    expect(files.has('subtags.json')).toBe(true);

    const ids: number[] = [];
    const expected = new Set(['registry.json', 'subtags.json']);
    for (const [scope, rel] of Object.entries(reg.manifests)) {
      expected.add(rel);
      const folder = rel.slice(0, rel.lastIndexOf('/'));
      expect(folder).toBe(scope === 'global' ? 'global' : `projects/${scope}`);
      for (const entry of parseManifest(files.get(rel)!)) {
        // What the export writes for a memory, and nothing more (export.cjs).
        expect(Object.keys(entry).sort()).toEqual(['file', 'hash', 'id', 'last_modified', 'name', 'type', 'version']);
        const md = files.get(`${folder}/${entry.file}`);
        expect(md, `${folder}/${entry.file}`).toBeDefined();
        expected.add(`${folder}/${entry.file}`);
        ids.push(Number(entry.id));

        // The .md front matter agrees with its manifest entry, and the hash is the export's
        // (sha256 of name \0 description \0 trimmed body).
        const fm = parseMemoryFrontmatter(md!);
        expect(fm.name).toBe(entry.name);
        expect(fm.version).toBe(String(entry.version));
        expect(md).toContain(`\nid: ${entry.id}\n`);
        expect(md).toContain(`\nlast_modified: ${entry.last_modified}\n`);
        expect(md).toContain(scope === 'global' ? '\n  scope: global\n' : `\n  scope: project\n  project: ${scope}\n`);
        const hash = `sha256:${createHash('sha256').update(`${fm.name}\0${fm.description}\0${fm.body.trim()}`).digest('hex')}`;
        expect(entry.hash).toBe(hash);
        expect(memoryContentHash(fm.name, fm.description, fm.body)).toBe(hash);
      }
    }
    // Numeric ids, unique across scopes, below next_id (numeric ids never collide with `none`).
    expect(new Set(ids).size).toBe(ids.length);
    expect(reg.next_id).toBe(Math.max(...ids) + 1);
    // No file the registry doesn't reference.
    expect(new Set(files.keys())).toEqual(expected);
  });

  it('reads through the real catalog code: 12 globals and two presets, each with a description, a version and categories', async () => {
    const catalog = await buildCatalog({ readFile, location, hydrate: true });
    const manifest = await fetchSubtagManifest(readFile);

    expect(catalog.global).toHaveLength(12);
    expect(catalog.presets.map((p) => [p.key, p.memories.length])).toEqual([
      ['billing-service', 2],
      ['harbor-mobile', 3],
    ]);
    const categories = new Set(manifest.subtags.map((s) => s.id));
    for (const m of [...catalog.global, ...catalog.presets.flatMap((p) => p.memories)]) {
      expect(m.description, m.name).not.toBe('');
      expect(m.version, m.name).not.toBe('');
      expect(m.subtags.length, m.name).toBeGreaterThan(0);
      for (const s of m.subtags) expect(categories.has(s), `${m.name}: ${s}`).toBe(true);
      // Descriptions are written quoted: no double quote may cut one short.
      expect(m.description).not.toContain('"');
    }
    expect(catalog.global.map((m) => m.name)).toEqual(
      expect.arrayContaining([
        'coding-conventions',
        'review-checklist',
        'commit-message-style',
        'test-habits',
        'debugging-approach',
        'verify-before-done',
        'incident-write-ups',
        'dependency-updates',
      ]),
    );
    // Every category has a label and a definition, and the globals' categories show as chips.
    for (const s of manifest.subtags) expect([s.id, Boolean(s.label), Boolean(s.definition)]).toEqual([s.id, true, true]);
    expect(orderSubtagsForDisplay(catalog.global, manifest).length).toBeGreaterThan(1);

    const memory = await readMemory(readFile, catalog.global.find((m) => m.name === 'commit-message-style')!);
    expect(memory?.body).toContain('Commit messages follow one style across the team.');
  });

  it("names its presets after the sample projects' repos, so picking the project picks the preset", async () => {
    const catalog = await buildCatalog({ readFile, location, hydrate: true });
    expect(catalog.presets.map((p) => p.key).sort()).toEqual([SAMPLE_REPO_FOR.billing.name, SAMPLE_REPO_FOR.mobile.name].sort());
    expect(DEMO_PROJECTS.find((p) => p.key === 'mobile')?.title).toBe('Harbor Mobile 2.0');
  });

  it('composes a pack and its import command from the sample library', async () => {
    const catalog = await buildCatalog({ readFile, location, hydrate: true });
    const allGlobalIds = catalog.global.map((m) => m.id);
    const byName = (name: string) => catalog.global.find((m) => m.name === name)!;
    const picked = [byName('test-habits'), byName('commit-message-style')];

    const command = composeImportCommand({ preset: 'harbor-mobile', globalIds: picked.map((m) => m.id), allGlobalIds });
    expect(command.command).toBe('/teamsync:import-memory --preset harbor-mobile --globals 3,4');
    expect(composeImportCommand({ preset: 'none', globalIds: allGlobalIds, allGlobalIds }).command).toBe(
      '/teamsync:import-memory --preset none --globals all',
    );

    const preset = catalog.presets.find((p) => p.key === 'harbor-mobile')!.memories;
    expect(computePackStamp('harbor-mobile', [...preset, ...picked]).summary).toMatch(
      /^pack [0-9a-f]{8} · preset harbor-mobile \(3 mandatory\) · 2 globals$/,
    );
  });

  it('reads like a real memory: a rule, then Why and How to apply, with links that resolve, and fits the preview', async () => {
    const catalog = await buildCatalog({ readFile, location, hydrate: true });
    const all = [...catalog.global, ...catalog.presets.flatMap((p) => p.memories)];
    const names = new Set(all.map((m) => m.name));
    for (const m of all) {
      const body = (await readMemory(readFile, m))!.body.trim();
      // Long enough to carry the reason and the steps, short enough to read in the preview,
      // which shows the first 4,000 characters (app/memory/page.tsx).
      const lines = body.split('\n').length;
      expect(lines, m.name).toBeGreaterThanOrEqual(15);
      expect(lines, m.name).toBeLessThanOrEqual(40);
      expect(body.length, m.name).toBeLessThan(4000);
      expect(body, m.name).toContain('**Why:**');
      expect(body, m.name).toContain('**How to apply:**');
      expect(body.indexOf('**Why:**'), m.name).toBeLessThan(body.indexOf('**How to apply:**'));
      // Every [[link]] names a memory in the library, and none links to itself.
      const links = [...body.matchAll(/\[\[([^\]]+)\]\]/g)].map((x) => x[1]);
      expect(links.length, m.name).toBeGreaterThan(0);
      for (const l of links) {
        expect(names.has(l), `${m.name} links to ${l}`).toBe(true);
        expect(l, m.name).not.toBe(m.name);
      }
      // A global is imported without the presets, so it never links into one.
      if (catalog.global.includes(m)) {
        for (const l of links) expect(catalog.global.some((g) => g.name === l), `${m.name} links to ${l}`).toBe(true);
      }
      // American spelling.
      expect(body, m.name).not.toMatch(/colour|behaviour|organis|recognis|favour|centre|licence|cancell|catalogue|whilst|travell/i);
    }
  });

  it("names its presets' real sample-repo files and issues", async () => {
    const catalog = await buildCatalog({ readFile, location, hydrate: true });
    const bodies = async (key: string) =>
      (await Promise.all(catalog.presets.find((p) => p.key === key)!.memories.map((m) => readMemory(readFile, m)))).map((m) => m!.body).join('\n');
    const harbor = await bodies(SAMPLE_REPO_FOR.mobile.name);
    for (const path of ['src/sync/queue.ts', 'tests/sync/queue.test.ts', 'docs/offline-sync.md', 'docs/photo-capture.md', 'docs/decisions.md', 'docs/release-checklist.md']) {
      expect(harbor).toContain(path);
    }
    const billing = await bodies(SAMPLE_REPO_FOR.billing.name);
    for (const path of ['src/numbering.ts', 'docs/job-queue.md', 'docs/invoice-numbering.md', 'docs/runbook.md']) {
      expect(billing).toContain(path);
    }
  });

  it('is fictional: the sample owner, no real organization, no real people', () => {
    expect(DEMO_MEMORY_REGISTRY.owner).toBe(SAMPLE_OWNER);
    for (const f of DEMO_MEMORY_REGISTRY.files) {
      expect(f.content, f.path).not.toMatch(/23-Street|23 Street|23street|originSessionId|David/i);
    }
  });
});
