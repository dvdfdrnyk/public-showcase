import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';
import { demoBuildFingerprint, storedFingerprint, installedNextVersion } from './build-fingerprint';

let root: string;

function write(rel: string, content: string) {
  const full = path.join(root, rel);
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, content);
}

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'demo-build-'));
  write('package.json', '{"name":"x"}');
  write('pnpm-lock.yaml', 'lockfileVersion: 9.0\n');
  write('node_modules/next/package.json', '{"version":"16.1.6"}');
  write('src/app/page.tsx', 'export default 1;');
  write('src/app/page.test.tsx', 'test');
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('demo build fingerprint', () => {
  it('changes when Next.js is upgraded, the lockfile changes or a source file changes', () => {
    const first = demoBuildFingerprint(root);
    expect(demoBuildFingerprint(root)).toBe(first);

    write('node_modules/next/package.json', '{"version":"16.5.0"}');
    expect(installedNextVersion(root)).toBe('16.5.0');
    const afterUpgrade = demoBuildFingerprint(root);
    expect(afterUpgrade).not.toBe(first);

    write('pnpm-lock.yaml', 'lockfileVersion: 9.0\nchanged: true\n');
    const afterLock = demoBuildFingerprint(root);
    expect(afterLock).not.toBe(afterUpgrade);

    write('src/app/page.tsx', 'export default 2;');
    expect(demoBuildFingerprint(root)).not.toBe(afterLock);
  });

  it('ignores test files, which are not part of the build', () => {
    const before = demoBuildFingerprint(root);
    write('src/app/page.test.tsx', 'a different test');
    expect(demoBuildFingerprint(root)).toBe(before);
  });

  it('treats a marker from before fingerprints (a bare timestamp) as stale', () => {
    write('.next/DEMO_BUILD', '2026-12-01T10:00:00.000Z\n');
    expect(storedFingerprint(path.join(root, '.next/DEMO_BUILD'))).toBeNull();
    write('.next/DEMO_BUILD', JSON.stringify({ fingerprint: 'abc', builtAt: 'now' }));
    expect(storedFingerprint(path.join(root, '.next/DEMO_BUILD'))).toBe('abc');
    expect(storedFingerprint(path.join(root, '.next/missing'))).toBeNull();
  });
});
