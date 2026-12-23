import { describe, it, expect, afterEach } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';
import loadConfig from 'next/dist/server/config';
import { PHASE_PRODUCTION_SERVER } from 'next/constants';
import { applyBuiltNextConfig, BUILT_CONFIG_FILE, STANDALONE_CONFIG_ENV } from './built-next-config';

/**
 * The home PC's suite found `X-Powered-By: Next.js` on the image's pages:
 * next.config.ts turns it off, but the image holds no next.config file and the
 * custom server never loaded the built config, so Next ran on its defaults.
 */

/** A folder laid out like the image: a build's .next folder, no next.config file. */
function imageFolder(manifest?: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'built-next-config-'));
  if (manifest !== undefined) {
    mkdirSync(path.join(dir, '.next'));
    writeFileSync(path.join(dir, BUILT_CONFIG_FILE), manifest);
  }
  return dir;
}

const BUILT = { distDir: '.next', poweredByHeader: false, experimental: { staleTimes: { dynamic: 30, static: 300 } } };
const manifest = (config: unknown) => JSON.stringify({ version: 1, config, appDir: '/app', files: [] });

const savedVariable = process.env[STANDALONE_CONFIG_ENV];
afterEach(() => {
  if (savedVariable === undefined) delete process.env[STANDALONE_CONFIG_ENV];
  else process.env[STANDALONE_CONFIG_ENV] = savedVariable;
});

describe('applyBuiltNextConfig', () => {
  it("hands the build's config to Next.js", () => {
    const env = {} as NodeJS.ProcessEnv;
    expect(applyBuiltNextConfig(imageFolder(manifest(BUILT)), env)).toBeNull();
    expect(JSON.parse(env[STANDALONE_CONFIG_ENV]!)).toEqual(BUILT);
  });

  it('refuses when there is no build, and changes nothing', () => {
    const env = {} as NodeJS.ProcessEnv;
    expect(applyBuiltNextConfig(imageFolder(), env)).toMatch(/could not read the built Next\.js config/);
    expect(env).toEqual({});
  });

  it('refuses a manifest that is not JSON or holds no config', () => {
    for (const bad of ['{not json', 'null', manifest(undefined), manifest('standalone'), manifest([1])]) {
      const env = {} as NodeJS.ProcessEnv;
      expect(applyBuiltNextConfig(imageFolder(bad), env)).not.toBeNull();
      expect(env).toEqual({});
    }
  });
});

describe('Next.js runs on the handed-over config', () => {
  it('with no next.config file and nothing handed over, Next falls back to its defaults (the bug)', async () => {
    delete process.env[STANDALONE_CONFIG_ENV];
    const config = await loadConfig(PHASE_PRODUCTION_SERVER, imageFolder(), { silent: true });
    expect(config.poweredByHeader).toBe(true);
  });

  it("with the build's config handed over, Next uses it: no X-Powered-By", async () => {
    const dir = imageFolder(manifest(BUILT));
    expect(applyBuiltNextConfig(dir)).toBeNull();
    const config = await loadConfig(PHASE_PRODUCTION_SERVER, dir, { silent: true });
    expect(config.poweredByHeader).toBe(false);
    expect(config.experimental.staleTimes).toEqual({ dynamic: 30, static: 300 });
  });
});

describe('the server and the config', () => {
  const root = path.resolve(__dirname, '..', '..');

  it('next.config.ts turns X-Powered-By off', () => {
    expect(readFileSync(path.join(root, 'next.config.ts'), 'utf8')).toMatch(/^\s*poweredByHeader:\s*false,/m);
  });

  it('server.ts hands the built config over in production, before next() runs', () => {
    const source = readFileSync(path.join(root, 'server.ts'), 'utf8');
    const handOver = source.search(/if \(!dev\) \{\s*const configProblem = applyBuiltNextConfig\(process\.cwd\(\)\);/);
    const nextCall = source.indexOf('const app = next(');
    expect(handOver).toBeGreaterThan(0);
    expect(nextCall).toBeGreaterThan(handOver);
    // A server that can't hand it over does not start on Next's defaults.
    expect(source).toMatch(/if \(configProblem\) \{\s*console\.error\(`Failed to start server: \$\{configProblem\}`\);\s*process\.exit\(1\);/);
  });
});
