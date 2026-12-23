import pkg from '../../package.json';

/**
 * Resolve the deployed build version for display (e.g. in /settings) — useful for
 * support ("what build are you on?").
 *
 * Priority order:
 *   1. NEXT_PUBLIC_APP_VERSION — inlined into the client bundle by next.config.ts
 *      (set from the git tag on deploy, e.g. "v2.0.3"). This is the value the
 *      browser sees.
 *   2. APP_VERSION — server-only env (Docker ARG → ENV). Available in server
 *      components / API routes but NOT in the browser (Next only inlines
 *      NEXT_PUBLIC_* client-side).
 *   3. package.json "version" — last-resort fallback (also what tests + a bare
 *      `pnpm dev` with no git resolve to).
 *   4. "dev" — nothing resolved.
 *
 * Isomorphic-safe: reads only process.env (the NEXT_PUBLIC key via a literal
 * member access so Next can statically inline it) plus a bundled JSON import —
 * no Node-only APIs — so it works in both server and client components.
 */
export function getAppVersion(): string {
  // Literal member access so Next.js can statically inline this client-side.
  const publicVersion = process.env.NEXT_PUBLIC_APP_VERSION;
  if (publicVersion) return publicVersion;

  const serverVersion = process.env.APP_VERSION;
  if (serverVersion) return serverVersion;

  if (pkg.version) return pkg.version;

  return 'dev';
}

export default getAppVersion;
