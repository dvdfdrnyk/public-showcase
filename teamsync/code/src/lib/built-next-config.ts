import { readFileSync } from 'fs';
import path from 'path';

/**
 * In production, Next.js runs on the config `next build` wrote.
 *
 * A custom server's next() looks for a next.config file in its folder. When
 * it finds none, it runs on Next's defaults. The image holds no next.config
 * file (only the standalone output, server.js and the static files), so the
 * settings that apply while serving were silently off there.
 * `poweredByHeader: false` was one of them: every page went out with
 * `X-Powered-By: Next.js`.
 *
 * Next's own standalone server.js runs on the config the build serialized,
 * and now so does server.ts. Before next(), it reads
 * `.next/required-server-files.json`, which every `next build` writes. It
 * hands that file's `config` to Next through `__NEXT_PRIVATE_STANDALONE_CONFIG`,
 * the variable Next's loadConfig reads before it looks for a config file
 * (next/dist/server/config.js). The server then runs on the same config
 * wherever it runs: the image (both copies), a local production run and
 * demo-server.ts. Development is the exception: Next loads next.config.ts
 * itself there and reloads it when it changes.
 *
 * Passing the config as next({ conf }) would not work. Next 16's
 * custom-server path loads the config again in its router server, which never
 * sees `conf`.
 */

export const STANDALONE_CONFIG_ENV = '__NEXT_PRIVATE_STANDALONE_CONFIG';
export const BUILT_CONFIG_FILE = path.join('.next', 'required-server-files.json');

/**
 * Hands the built config in `dir` to Next.js. Returns what went wrong when
 * there is none to hand over, and changes nothing then.
 */
export function applyBuiltNextConfig(dir: string, env: NodeJS.ProcessEnv = process.env): string | null {
  let config: unknown;
  try {
    config = (JSON.parse(readFileSync(path.join(dir, BUILT_CONFIG_FILE), 'utf8')) as { config?: unknown }).config;
  } catch (err) {
    return `could not read the built Next.js config (${BUILT_CONFIG_FILE}): ${(err as Error).message}`;
  }
  if (!config || typeof config !== 'object' || Array.isArray(config)) {
    return `${BUILT_CONFIG_FILE} holds no config`;
  }
  env[STANDALONE_CONFIG_ENV] = JSON.stringify(config);
  return null;
}
