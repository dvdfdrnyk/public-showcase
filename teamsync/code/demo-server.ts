/**
 * Local demo start (`pnpm demo`, run by start.cmd and start.sh).
 *
 * Runs the app in demo mode with no accounts and no outside services:
 *   1. turns on DEMO_MODE, turns off Next.js telemetry, and makes a throwaway
 *      JWT secret and access-code keys for this run;
 *   2. builds the app once in demo mode (production build; later runs reuse it);
 *   3. starts an in-memory MongoDB (mongodb-memory-server) unless MONGODB_URI
 *      is already set in the shell;
 *   4. creates one access code for this run and prints it; the code's own copy
 *      of the fictional demo data (src/demo/seed.ts) is built at its first
 *      sign-in (src/lib/demo-copy.ts);
 *   5. starts the normal custom server (server.ts) in production mode, which
 *      skips the cron scheduler in demo mode.
 * The database lives in memory and is gone when the process stops.
 *
 * A production build rather than `next dev`: pages are fast from the first
 * click, and the dev server's npm version check (an outbound request) never runs.
 */
import { randomBytes } from 'crypto';
import { spawnSync } from 'child_process';
import { existsSync, rmSync, writeFileSync } from 'fs';
import path from 'path';
import { demoBuildFingerprint, storedFingerprint } from './src/demo/build-fingerprint';
import { skipNextEnvFiles } from './src/lib/demo-env';

type Stoppable = { stop: () => Promise<unknown> };

const BUILD_MARKER = path.join('.next', 'DEMO_BUILD');

function ensureDemoBuild(): void {
  // The marker holds a fingerprint of the Next.js version, the lockfile and the
  // source (src/demo/build-fingerprint.ts). A build made from anything else, or
  // with an older marker, is rebuilt rather than served.
  const fingerprint = demoBuildFingerprint();
  const hasBuild = existsSync(path.join('.next', 'BUILD_ID'));
  if (hasBuild && storedFingerprint(BUILD_MARKER) === fingerprint) {
    console.log('> Using the existing demo build (delete the .next folder to rebuild)');
    return;
  }
  if (hasBuild) {
    console.log('> The existing build is from another version or older code: rebuilding...');
    // Start clean: an old build's leftovers must not mix with the new one.
    rmSync('.next', { recursive: true, force: true });
  }
  console.log('> Building the app in demo mode (first run, or after an update; takes a few minutes)...');
  const nextBin = path.join('node_modules', 'next', 'dist', 'bin', 'next');
  const result = spawnSync(process.execPath, [nextBin, 'build', '--webpack'], {
    stdio: 'inherit',
    env: process.env,
  });
  if (result.status !== 0) {
    throw new Error(`next build failed (exit code ${result.status ?? 'unknown'})`);
  }
  writeFileSync(BUILD_MARKER, JSON.stringify({ fingerprint, builtAt: new Date().toISOString() }) + '\n');
}

async function main(): Promise<void> {
  process.env.DEMO_MODE = 'true';
  process.env.NEXT_TELEMETRY_DISABLED = '1';
  // The service worker plugin warns about Turbopack whenever the config loads;
  // the demo build uses webpack, so the warning is noise here.
  process.env.SERWIST_SUPPRESS_TURBOPACK_WARNING = '1';
  (process.env as Record<string, string>).NODE_ENV = 'production';
  process.env.JWT_SECRET ??= randomBytes(32).toString('hex');
  process.env.DEMO_CODE_HASH_KEY ??= randomBytes(32).toString('hex');
  process.env.DEMO_CODE_ENCRYPTION_KEY ??= randomBytes(32).toString('hex');
  // Next.js reads .env.local and the other env files itself (next build and
  // the server's app.prepare()); this makes it apply none of them, here and in
  // the build it spawns. A developer's .env.local holds the real app's secrets.
  skipNextEnvFiles();

  ensureDemoBuild();

  let mongod: Stoppable | null = null;
  if (!process.env.MONGODB_URI) {
    console.log('> Starting an in-memory MongoDB for the demo...');
    const { MongoMemoryServer } = await import('mongodb-memory-server');
    const server = await MongoMemoryServer.create();
    mongod = server;
    process.env.MONGODB_URI = server.getUri('teamsync-demo');
  }

  const stop = async (code: number) => {
    try {
      await mongod?.stop();
    } finally {
      process.exit(code);
    }
  };
  process.on('SIGINT', () => void stop(0));
  process.on('SIGTERM', () => void stop(0));

  // The local run's own access code. It is printed once, for the person who
  // started the demo; a deployed demo never prints or logs a code.
  const { runWithRequestContext } = await import('./src/lib/request-context');
  const { createDemoCode } = await import('./src/lib/demo-codes');
  const { code } = await runWithRequestContext({ requestId: 'local-demo-start', path: '/local-demo-start' }, () =>
    createDemoCode('Local demo run'),
  );
  console.log('> Open http://localhost:' + (process.env.PORT ?? '3000') + ' and sign in with access code ' + code);
  console.log('  (made for this run; its copy of the demo is built at the first sign-in)');

  await import('./server');
}

main().catch((err) => {
  console.error('Demo failed to start:', err);
  process.exit(1);
});
