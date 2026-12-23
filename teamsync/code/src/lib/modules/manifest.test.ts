import { describe, it, expect } from 'vitest';
import { parseManifest } from './manifest';

/**
 * Phase 18 (PC-04) Plan 18-01 — manifest parser unit tests (Tests 1-7).
 *
 * Covers the happy path, malformed YAML, schema violations (bad id / version
 * / module_type), and the path-traversal guard on entry_point + icon
 * (RESEARCH Pitfall 6 / threat T-18-02).
 */

const VALID_MANIFEST = `
id: org.example.guides
version: 0.1.0
name: Guides
description: First-party guides module
module_type: content
content_source:
  repo: example-org/teamsync-modules
  path: guides
entry_point: index.md
permissions:
  - read.projects
navbar:
  label: Guides
`;

describe('parseManifest', () => {
  it('Test 1: parses a well-formed module.yml into a typed manifest', () => {
    const { manifest, errors } = parseManifest(VALID_MANIFEST);
    expect(errors).toEqual([]);
    expect(manifest).not.toBeNull();
    expect(manifest?.id).toBe('org.example.guides');
    expect(manifest?.version).toBe('0.1.0');
    expect(manifest?.module_type).toBe('content');
    expect(manifest?.content_source).toEqual({ repo: 'example-org/teamsync-modules', path: 'guides' });
    expect(manifest?.entry_point).toBe('index.md');
    expect(manifest?.navbar.label).toBe('Guides');
    // zod defaults applied
    expect(manifest?.update_channel).toBe('stable');
    expect(manifest?.navbar.position).toBe('top');
  });

  it('Test 2: malformed YAML returns null manifest + non-empty errors', () => {
    const { manifest, errors } = parseManifest('id: [unclosed');
    expect(manifest).toBeNull();
    expect(errors.length).toBeGreaterThan(0);
  });

  it('Test 3: a non-namespaced id is a schema violation', () => {
    const raw = VALID_MANIFEST.replace('id: org.example.guides', 'id: NotNamespaced');
    const { manifest, errors } = parseManifest(raw);
    expect(manifest).toBeNull();
    expect(errors.length).toBeGreaterThan(0);
  });

  it('Test 4: a non-semver version is a schema violation', () => {
    const raw = VALID_MANIFEST.replace('version: 0.1.0', 'version: "1.0"');
    const { manifest, errors } = parseManifest(raw);
    expect(manifest).toBeNull();
    expect(errors.length).toBeGreaterThan(0);
  });

  it('Test 5: entry_point with .. is rejected (path-traversal guard)', () => {
    const raw = VALID_MANIFEST.replace('entry_point: index.md', 'entry_point: ../../etc/passwd');
    const { manifest, errors } = parseManifest(raw);
    expect(manifest).toBeNull();
    expect(errors.length).toBeGreaterThan(0);
  });

  it('Test 6: icon with a leading slash is rejected (path-traversal guard)', () => {
    const raw = VALID_MANIFEST.replace('navbar:', 'icon: /abs/path.svg\nnavbar:');
    const { manifest, errors } = parseManifest(raw);
    expect(manifest).toBeNull();
    expect(errors.length).toBeGreaterThan(0);
  });

  it('Test 7: module_type: code is rejected in v2.1.2', () => {
    const raw = VALID_MANIFEST.replace('module_type: content', 'module_type: code');
    const { manifest, errors } = parseManifest(raw);
    expect(manifest).toBeNull();
    expect(errors.length).toBeGreaterThan(0);
  });
});

describe('parseManifest: content_source goes into GitHub REST paths', () => {
  it('refuses dot segments in content_source.repo and content_source.path', () => {
    for (const [repo, path] of [
      ['../user', 'guides'],
      ['example-org/..', 'guides'],
      ['example-org/teamsync-modules', '..'],
      ['example-org/teamsync-modules', 'guides/../../secrets'],
      ['not-owner-slash-repo', 'guides'],
    ]) {
      const raw = VALID_MANIFEST.replace('repo: example-org/teamsync-modules', `repo: "${repo}"`).replace(
        'path: guides',
        `path: "${path}"`,
      );
      const { manifest } = parseManifest(raw);
      expect(manifest, `${repo} ${path}`).toBeNull();
    }
  });
});

describe('parseManifest: every field is bounded (a pasted manifest is the installer’s own file)', () => {
  /** VALID_MANIFEST with one top-level line replaced (or added). */
  const withLine = (key: string, line: string) => {
    const lines = VALID_MANIFEST.split('\n').filter((l) => !l.startsWith(`${key}:`));
    return [...lines, line].join('\n');
  };
  const ok = (raw: string) => parseManifest(raw).manifest !== null;

  it('id: 100 characters pass, 101 are refused', () => {
    const id = (n: number) => `org.${'a'.repeat(n - 4)}`;
    expect(id(100)).toHaveLength(100);
    expect(ok(withLine('id', `id: ${id(100)}`))).toBe(true);
    const over = parseManifest(withLine('id', `id: ${id(101)}`));
    expect(over.manifest).toBeNull();
    expect(over.errors).toContain('id must be 100 characters or fewer.');
  });

  it('version: each part at most 5 digits', () => {
    expect(ok(withLine('version', 'version: 99999.99999.99999'))).toBe(true);
    for (const v of ['100000.0.0', '0.100000.0', '0.0.100000', `1.0.${'9'.repeat(40)}`]) {
      expect(ok(withLine('version', `version: "${v}"`)), v).toBe(false);
    }
  });

  it('name and description are cut to 80 and 500 (an installed manifest keeps loading); entry_point and icon 256 at most', () => {
    expect(parseManifest(withLine('name', `name: ${'n'.repeat(80)}`)).manifest?.name).toBe('n'.repeat(80));
    expect(parseManifest(withLine('name', `name: ${'n'.repeat(81)}`)).manifest?.name).toBe('n'.repeat(80));
    expect(parseManifest(withLine('description', `description: ${'d'.repeat(500)}`)).manifest?.description).toBe('d'.repeat(500));
    expect(parseManifest(withLine('description', `description: ${'d'.repeat(600)}`)).manifest?.description).toBe('d'.repeat(500));
    expect(ok(withLine('entry_point', `entry_point: ${'e'.repeat(253)}.md`))).toBe(true);
    expect(ok(withLine('entry_point', `entry_point: ${'e'.repeat(254)}.md`))).toBe(false);
    expect(ok(withLine('icon', `icon: ${'i'.repeat(252)}.svg`))).toBe(true);
    expect(ok(withLine('icon', `icon: ${'i'.repeat(253)}.svg`))).toBe(false);
  });

  it('navbar.label is cut to 40 characters', () => {
    const navbar = (label: string) => VALID_MANIFEST.replace('  label: Guides', `  label: ${label}`);
    expect(parseManifest(navbar('L'.repeat(40))).manifest?.navbar.label).toBe('L'.repeat(40));
    expect(parseManifest(navbar('L'.repeat(41))).manifest?.navbar.label).toBe('L'.repeat(40));
  });

  it('permissions: at most 16 entries; unknown scopes dropped, each kept once', () => {
    const perms = (items: string[]) =>
      VALID_MANIFEST.replace('permissions:\n  - read.projects', `permissions:\n${items.map((p) => `  - ${p}`).join('\n')}`);
    const dupes = parseManifest(perms(['read.repos', 'read.repos', 'read.projects', 'read.repos']));
    expect(dupes.manifest?.permissions).toEqual(['read.repos', 'read.projects']);
    expect(ok(perms(Array.from({ length: 16 }, () => 'read.repos')))).toBe(true);
    const tooMany = parseManifest(perms(Array.from({ length: 17 }, () => 'read.repos')));
    expect(tooMany.manifest).toBeNull();
    expect(tooMany.errors).toContain('A manifest can have at most 16 permissions.');
    // A scope this app doesn't know is dropped, as the install route always did.
    expect(parseManifest(perms(['read.repos', 'admin.everything'])).manifest?.permissions).toEqual(['read.repos']);
  });
});
