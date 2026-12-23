import { readFileSync } from 'fs';
import path from 'path';

/**
 * The demo copy runs with only the environment it is given: no .env file.
 *
 * server.ts skips dotenv in demo mode, but Next.js loads env files on its own:
 * `app.prepare()` (and `next build`) call @next/env's loadEnvConfig, which reads
 * `.env.production.local`, `.env.local`, `.env.production` and `.env` from the
 * project folder and copies every key not already set into process.env. On a
 * developer's machine `.env.local` holds the real app's secrets (GitHub App
 * key, OAuth secret, Anthropic key, SMTP password, HOST_EMAIL/SEED_PASSWORD),
 * so the demo process ended up holding them.
 *
 * Two layers:
 *   1. `skipNextEnvFiles()` sets @next/env's own "already processed" marker,
 *      which makes loadEnvConfig apply nothing (a production server and
 *      `next build` never force a reload). It is an internal of @next/env
 *      (16.x), so a Next.js upgrade could change it; hence:
 *   2. `envFileKeysLoadedSince()` lets server.ts check, after `app.prepare()`,
 *      that no key named in those env files appeared in process.env, and
 *      refuse to serve if one did. Next sets a few names of its own while it
 *      starts (NEXT_DEPLOYMENT_ID, TURBOPACK, ...), so only names that appear
 *      in an env file count.
 */

const NEXT_PROCESSED_ENV = '__NEXT_PROCESSED_ENV';

/** The files @next/env reads in production, in its order. */
export const NEXT_ENV_FILES = ['.env.production.local', '.env.local', '.env.production', '.env'] as const;

/** Make Next.js load no env file in this process and its children. */
export function skipNextEnvFiles(env: NodeJS.ProcessEnv = process.env): void {
  env[NEXT_PROCESSED_ENV] = 'true';
}

const KEY_LINE = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/;

/** The key names the env files in `dir` define. Values are never kept or returned. */
export function envFileKeyNames(dir: string): Set<string> {
  const names = new Set<string>();
  for (const file of NEXT_ENV_FILES) {
    let text: string;
    try {
      text = readFileSync(path.join(dir, file), 'utf8');
    } catch {
      continue;
    }
    for (const line of text.split(/\r?\n/)) {
      const match = KEY_LINE.exec(line);
      if (match) names.add(match[1]);
    }
  }
  return names;
}

/** Env-file key names present in `env` now that were not in `before`. Names only. */
export function envFileKeysLoadedSince(
  before: ReadonlySet<string>,
  dir: string,
  env: Record<string, string | undefined> = process.env,
): string[] {
  const fileKeys = envFileKeyNames(dir);
  return Object.keys(env)
    .filter((key) => !before.has(key) && fileKeys.has(key))
    .sort();
}
