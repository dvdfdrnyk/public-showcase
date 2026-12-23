import { createHash } from 'crypto';
import { existsSync, readdirSync, readFileSync } from 'fs';
import path from 'path';

/**
 * What the local demo build (demo-server.ts) depends on, as one hash: the
 * installed Next.js version, the lockfile, the build config and every source
 * file. demo-server.ts stores it beside the build and rebuilds when it
 * differs, so a `.next` folder left by an older version or older code is never
 * served (an old build after a Next.js upgrade fails at start-up).
 */

const CONFIG_FILES = ['package.json', 'pnpm-lock.yaml', 'next.config.ts', 'tsconfig.json', 'postcss.config.mjs'];

function sourceFiles(root: string): string[] {
  const dir = path.join(root, 'src');
  if (!existsSync(dir)) return [];
  return (readdirSync(dir, { recursive: true, withFileTypes: true }) as import('fs').Dirent[])
    .filter((e) => e.isFile() && !/\.test\.tsx?$/.test(e.name))
    .map((e) => path.relative(root, path.join(e.parentPath ?? dir, e.name)).split(path.sep).join('/'))
    .sort();
}

/** The installed Next.js version, or 'missing'. */
export function installedNextVersion(root: string): string {
  try {
    return JSON.parse(readFileSync(path.join(root, 'node_modules', 'next', 'package.json'), 'utf8')).version ?? 'unknown';
  } catch {
    return 'missing';
  }
}

export function demoBuildFingerprint(root: string = process.cwd()): string {
  const hash = createHash('sha256');
  hash.update(`next@${installedNextVersion(root)}\n`);
  for (const file of [...CONFIG_FILES, ...sourceFiles(root)]) {
    const full = path.join(root, file);
    if (!existsSync(full)) continue;
    hash.update(`${file}\n`);
    hash.update(readFileSync(full));
  }
  return hash.digest('hex');
}

/** Reads the fingerprint stored beside a build, or null for none or an older marker format. */
export function storedFingerprint(markerPath: string): string | null {
  try {
    const parsed = JSON.parse(readFileSync(markerPath, 'utf8')) as { fingerprint?: unknown };
    return typeof parsed.fingerprint === 'string' ? parsed.fingerprint : null;
  } catch {
    return null;
  }
}
