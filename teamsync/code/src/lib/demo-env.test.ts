import { describe, it, expect } from 'vitest';
import { mkdtempSync, writeFileSync, rmSync } from 'fs';
import { createRequire } from 'module';
import { tmpdir } from 'os';
import path from 'path';
import { envFileKeyNames, envFileKeysLoadedSince, skipNextEnvFiles } from './demo-env';

// The copy of @next/env that Next.js itself uses, loaded fresh for each test:
// it keeps a module-level snapshot of process.env from its first call.
const nextRequire = createRequire(require.resolve('next/package.json'));
type LoadEnvConfig = (dir: string, dev?: boolean, log?: unknown, forceReload?: boolean) => unknown;
function freshLoadEnvConfig(): LoadEnvConfig {
  delete nextRequire.cache[nextRequire.resolve('@next/env')];
  return (nextRequire('@next/env') as { loadEnvConfig: LoadEnvConfig }).loadEnvConfig;
}
const quiet = { info: () => {}, error: () => {} };

/** A folder with a .env.local, and NODE_ENV=production as in the demo (in "test" Next skips .env.local). */
function withEnvLocal(run: (dir: string) => void) {
  const dir = mkdtempSync(path.join(tmpdir(), 'demo-env-'));
  const saved = { ...process.env };
  try {
    writeFileSync(path.join(dir, '.env.local'), 'DEMO_ENV_TEST_SECRET=from-env-local\n');
    (process.env as Record<string, string>).NODE_ENV = 'production';
    delete process.env.__NEXT_PROCESSED_ENV;
    run(dir);
  } finally {
    for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key];
    Object.assign(process.env, saved);
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('demo env: Next.js loads no .env file into the demo process', () => {
  it('without the marker, loadEnvConfig does copy .env.local into process.env (the leak), and the check names it', () => {
    withEnvLocal((dir) => {
      const before = new Set(Object.keys(process.env));
      freshLoadEnvConfig()(dir, false, quiet, false);
      expect(process.env.DEMO_ENV_TEST_SECRET).toBe('from-env-local');
      expect(envFileKeysLoadedSince(before, dir)).toEqual(['DEMO_ENV_TEST_SECRET']);
    });
  });

  it('with skipNextEnvFiles set first, loadEnvConfig applies nothing from .env.local', () => {
    withEnvLocal((dir) => {
      skipNextEnvFiles();
      const before = new Set(Object.keys(process.env));
      // As a production server and `next build` call it (forceReload is only
      // the dev server's env-file watcher; the demo never runs `next dev`).
      freshLoadEnvConfig()(dir, false, quiet, false);
      expect(process.env.DEMO_ENV_TEST_SECRET).toBeUndefined();
      expect(envFileKeysLoadedSince(before, dir)).toEqual([]);
    });
  });

  it("ignores names Next.js sets for itself, and keys the shell already had", () => {
    withEnvLocal((dir) => {
      writeFileSync(path.join(dir, '.env'), 'export SHELL_ALSO_SET=1\n# COMMENTED=1\nFROM_DOT_ENV="x"\n');
      expect([...envFileKeyNames(dir)].sort()).toEqual(['DEMO_ENV_TEST_SECRET', 'FROM_DOT_ENV', 'SHELL_ALSO_SET']);
      const before = new Set(['SHELL_ALSO_SET']);
      const env = { SHELL_ALSO_SET: '1', TURBOPACK: '1', NEXT_DEPLOYMENT_ID: '', FROM_DOT_ENV: 'x' };
      expect(envFileKeysLoadedSince(before, dir, env)).toEqual(['FROM_DOT_ENV']);
    });
  });
});
