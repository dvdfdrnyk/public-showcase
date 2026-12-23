/**
 * The two copies in one container (spec step 5): what each process gets.
 *
 * App Runner hands every variable and secret to the container's one entry
 * process (container-start.ts). That launcher, running as root, starts:
 *   - the real copy, as user `nextjs`, with the container's environment (it
 *     holds the demo's admin keys too, for Settings → Demo access and the
 *     front door), and DEMO_UPSTREAM pointing at the demo copy;
 *   - the demo copy, as user `demo`, with ONLY the environment built here:
 *     the demo cluster's URI as its MONGODB_URI, its own session key as its
 *     JWT_SECRET, the code hash key, and a few plain settings. No live
 *     database, no GitHub, AI, email or code-encryption key ever reaches it,
 *     and as another user it can't read the real copy's /proc/<pid>/environ.
 */

export const REAL_USER = { name: 'nextjs', uid: 1001, gid: 1001 } as const;
export const DEMO_USER = { name: 'demo', uid: 1002, gid: 1002 } as const;

/** The demo copy's port, inside the container only (127.0.0.1). */
export const DEMO_INTERNAL_PORT = 3100;

/** The demo copy's secrets, from the container's environment: its name ← the container's name. */
export const DEMO_SECRETS_FROM: Readonly<Record<string, string>> = {
  MONGODB_URI: 'DEMO_MONGODB_URI',
  JWT_SECRET: 'DEMO_JWT_SECRET',
  DEMO_CODE_HASH_KEY: 'DEMO_CODE_HASH_KEY',
};

/** Plain settings the demo copy shares with the real one (never a secret). */
export const DEMO_SHARED_SETTINGS = ['NEXT_PUBLIC_APP_URL', 'APP_URL', 'TZ'] as const;

/** Every variable the demo copy may have; anything else in its environment is a leak. */
export const DEMO_ENV_KEYS = [
  ...Object.keys(DEMO_SECRETS_FROM),
  ...DEMO_SHARED_SETTINGS,
  'NODE_ENV',
  'DEMO_MODE',
  'PORT',
  'HOSTNAME',
  'TRUST_PROXY',
  'NEXT_TELEMETRY_DISABLED',
  'PATH',
  'HOME',
  'DEMO_REPOS_DIR',
  'NODE_OPTIONS',
] as const;

/** The container variables that only the real copy may hold (the demo copy's must not include their values). */
export const REAL_ONLY_SECRETS = [
  'MONGODB_URI',
  'JWT_SECRET',
  'GITHUB_OAUTH_ENC_KEY',
  'GITHUB_APP_ID',
  'GITHUB_APP_INSTALLATION_ID',
  'GITHUB_APP_PRIVATE_KEY',
  'GITHUB_OAUTH_CLIENT_ID',
  'GITHUB_OAUTH_CLIENT_SECRET',
  'ANTHROPIC_API_KEY',
  'SMTP_PASS',
  'SMTP_USER',
  'DEMO_CODE_ENCRYPTION_KEY',
] as const;

/** Whether the container is set up to run the demo copy at all. */
export function demoConfigured(env: NodeJS.ProcessEnv): boolean {
  return Object.values(DEMO_SECRETS_FROM).every((name) => Boolean(env[name]));
}

/** Heap caps for the two copies (1 GB between them, R2-4), each overridable. */
function heap(env: NodeJS.ProcessEnv, name: string, fallbackMb: number): string {
  const mb = Number(env[name]);
  return `--max-old-space-size=${Number.isInteger(mb) && mb >= 128 ? mb : fallbackMb}`;
}

/** The demo copy's internal port (overridable for a local run). */
export function demoInternalPort(env: NodeJS.ProcessEnv): number {
  const port = Number(env.DEMO_INTERNAL_PORT);
  return Number.isInteger(port) && port > 0 && port < 65536 ? port : DEMO_INTERNAL_PORT;
}

/** The real copy's environment: the container's own, with the front door pointed at the demo copy. */
export function realEnv(env: NodeJS.ProcessEnv, options: { demo: boolean }): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = { ...env };
  delete out.DEMO_MODE;
  delete out.DEMO_UPSTREAM;
  if (options.demo) out.DEMO_UPSTREAM = `http://127.0.0.1:${demoInternalPort(env)}`;
  out.NODE_OPTIONS = heap(env, 'TEAMSYNC_REAL_HEAP_MB', 384);
  return out;
}

/** The demo copy's whole environment: built from scratch, nothing inherited. */
export function demoEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = {
    NODE_ENV: 'production',
    DEMO_MODE: 'true',
    PORT: String(demoInternalPort(env)),
    HOSTNAME: '127.0.0.1',
    // Its one proxy is the front door, which forwards the client's address.
    TRUST_PROXY: '1',
    NEXT_TELEMETRY_DISABLED: '1',
    PATH: env.PATH ?? '/usr/local/bin:/usr/bin:/bin',
    HOME: `/home/${DEMO_USER.name}`,
    DEMO_REPOS_DIR: env.DEMO_REPOS_DIR ?? '/app/demo-repos',
    NODE_OPTIONS: heap(env, 'TEAMSYNC_DEMO_HEAP_MB', 256),
  };
  for (const [name, from] of Object.entries(DEMO_SECRETS_FROM)) out[name] = env[from];
  for (const name of DEMO_SHARED_SETTINGS) if (env[name]) out[name] = env[name];
  return out;
}

/**
 * What's wrong with a demo copy's environment, as found in the container: a
 * variable outside the allow-list, or the value of one of the real copy's
 * secrets. Names only in the result, never values.
 */
/** An environment as the isolation check reads it: names, and a salted hash of each non-empty value. */
export type EnvironDigest =
  | { ok: true; keys: string[]; hashes: Record<string, string> }
  | { ok: false; code: string };

/**
 * demoEnvLeaks over digests: the same findings, from names and salted value
 * hashes only, so the check never holds or prints a secret value.
 */
export function demoEnvLeaksFromDigests(
  demo: { keys: string[]; hashes: Record<string, string> },
  real: { hashes: Record<string, string> },
): string[] {
  const allowed = new Set<string>(DEMO_ENV_KEYS);
  const leaks = demo.keys.filter((k) => !allowed.has(k)).map((k) => `unexpected variable ${k}`);
  const values = new Set(Object.values(demo.hashes));
  for (const name of REAL_ONLY_SECRETS) {
    const hash = real.hashes[name];
    if (hash && values.has(hash)) leaks.push(`holds the value of ${name}`);
  }
  return leaks;
}

export function demoEnvLeaks(demo: NodeJS.ProcessEnv, container: NodeJS.ProcessEnv): string[] {
  const allowed = new Set<string>(DEMO_ENV_KEYS);
  const leaks = Object.keys(demo)
    .filter((k) => !allowed.has(k))
    .map((k) => `unexpected variable ${k}`);
  const values = new Set(Object.values(demo).filter((v): v is string => Boolean(v)));
  for (const name of REAL_ONLY_SECRETS) {
    const value = container[name];
    if (value && values.has(value)) leaks.push(`holds the value of ${name}`);
  }
  return leaks;
}
