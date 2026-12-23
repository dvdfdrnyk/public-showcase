/**
 * Machine-endpoint allowlist + deny-by-default authorization policy (SR-05,
 * SR-14, GATE-4).
 *
 * This is the SINGLE authorization decision point the `withAuth` machine
 * branch (plan 21-07) calls once a Bearer credential has resolved to a live
 * owner Account (`resolveMachineCaller`, plan 21-01). It answers exactly one
 * question per request: "is this (method, path) pair reachable by ANY machine
 * credential, ever?" Nothing here reads a role or a scope — the exclusions
 * below are unconditional by design (spec D-8/G-07).
 *
 * WIDENING THIS ALLOWLIST IS A REVIEWED SECURITY CHANGE (SR-05 Verify). Adding
 * an entry to `MACHINE_ALLOWLIST` expands what every current and future
 * machine credential can read — treat a diff to this file as a security
 * review, not a routine feature change.
 *
 * `SystemConfig` and every `admin/*` capability are never machine-reachable —
 * this file names them as data (`HOST_ADMIN_ROUTES`) rather than routing
 * around them with a per-route runtime check, so the exclusion cannot be
 * accidentally narrowed by a future refactor of any single route handler.
 *
 * CONFIRMED (operator: David, 2026-07-24, sign-off review): the v1 allowlist is
 * routes 1–7 below (TeamSync-native roster / projects / inbox / tags). The two
 * candidate repo-read routes (RESEARCH.md assumption A6 — `repo/file`,
 * `repo/structure`) are DEFERRED out of v1 as the broadest surface, and are to be
 * added back — as a reviewed diff (SR-05 Verify) — only when a concrete MCP read
 * need appears. The v1 set is the MCP's confirmed read needs ∩ the candidate.
 *
 * Deny-by-default: `isAllowlisted` returns `true` only if ALL of the
 * following hold — (1) method is `GET`, (2) the path matches a
 * `MACHINE_ALLOWLIST` pattern, (3) the path is not in `HOST_ADMIN_ROUTES`,
 * (4) the path is not in `INSTALLATION_TOKEN_ROUTES`. Everything else is a
 * 403-equivalent `false`.
 *
 * `HOST_ADMIN_ROUTES` / `INSTALLATION_TOKEN_ROUTES` are namespaced under the
 * EXISTING (non-`/api/machine/*`) route enumeration — they document, by
 * construction, that no host-admin or installation-token-backed capability
 * ever lands in `MACHINE_ALLOWLIST` (whose entries are all under
 * `/api/machine/*`, built in plan 21-06). `isHostAdminRoute` is exported
 * standalone (not folded only into `isAllowlisted`) so the `withAuth` machine
 * branch (plan 21-07) can apply it as a second, independent guard against
 * ANY path a Bearer credential is presented to — not only the new
 * `/api/machine/*` surface — per spec D-8 ("host-admin capabilities
 * permanently excluded for ALL machine credentials incl. a host's own").
 */

export interface MachineAllowlistEntry {
  method: 'GET';
  pattern: string;
}

/**
 * The v1 machine read surface (plan 21-06 implements these routes; this
 * allowlist is defined first — allowlist-first design). GET-only by
 * construction: GATE-4 grants v1 zero write capability.
 *
 * NOTE: `POST /api/machine/token` (refresh-EXCHANGE only, plan 21-08) is
 * intentionally NOT an entry here — it is resolved by its own dedicated
 * handler/resolver, never by this allowlist, and is exempt from the
 * write-denial check because it re-issues an access credential for an
 * ALREADY-established identity rather than reaching any application data
 * (see plan 21-08; spec SR-17/SR-18, G-03).
 */
export const MACHINE_ALLOWLIST = [
  { method: 'GET', pattern: '/api/machine/accounts' },
  { method: 'GET', pattern: '/api/machine/projects' },
  { method: 'GET', pattern: '/api/machine/projects/:id' },
  { method: 'GET', pattern: '/api/machine/projects/:id/inbox' },
  { method: 'GET', pattern: '/api/machine/projects/:id/inbox/:issueNumber' },
  { method: 'GET', pattern: '/api/machine/inbox/search' },
  { method: 'GET', pattern: '/api/machine/tags' },
  // DEFERRED for v1 (operator confirm — David, 2026-07-24): repo file/structure
  // reads are the broadest surface (arbitrary caller-authorized file contents via
  // the caller's own GitHub token). Excluded from the v1 allowlist; ADD BACK only
  // as a reviewed security diff when a concrete MCP read need appears (SR-05):
  //   { method: 'GET', pattern: '/api/machine/projects/:id/repo/file' },
  //   { method: 'GET', pattern: '/api/machine/projects/:id/repo/structure' },
] as const;

/**
 * Host-admin capabilities (G-07) — excluded UNCONDITIONALLY for every machine
 * credential, including a host's own. Enumerated from the actual route tree
 * (`code/src/app/api/**`); each of these paths is gated today by
 * `if (user.role !== 'host') 403` inside its own handler. A machine
 * credential must never reach any of them regardless of method, because
 * admitting/removing an identity at the org boundary (or any other
 * host-only mutation) must never be reachable by a non-human caller.
 */
export const HOST_ADMIN_ROUTES = [
  '/api/admin/branch-protect-audit',
  '/api/admin/email-events',
  '/api/admin/email-events/:id/unsuppress',
  '/api/admin/cron-fire',
  '/api/admin/cron-status',
  '/api/admin/rebootstrap',
  '/api/auth/accounts/:id/status',
  '/api/accounts/:id',
  '/api/modules/seed',
  '/api/modules/share/:inboxNumber',
  '/api/projects/:id/github/link',
  '/api/projects/:id/github/unlink',
] as const;

/**
 * Installation-token-backed routes (SR-14) — reach `getInstallationOctokit`
 * (an org-wide GitHub token invisible to per-caller authorization). Excluded
 * from the machine surface entirely; proxied GitHub reads must instead use
 * the caller's own user-to-server token via `withFreshToken` (plan 21-06).
 */
export const INSTALLATION_TOKEN_ROUTES = [
  '/api/admin/branch-protect-audit',
  '/api/github/import/preview',
  '/api/projects/import',
  '/api/projects/:id/github/link',
  '/api/projects/:id/github/preview',
  '/api/projects/:id/repo/permissions',
] as const;

const READ_ONLY_METHODS = new Set(['GET', 'HEAD']);

/** True for any method that is not GET/HEAD — i.e. any write (GATE-4: v1 grants no write capability, of any kind, to any machine credential). */
export function isWriteMethod(method: string): boolean {
  return !READ_ONLY_METHODS.has(method.toUpperCase());
}

/**
 * Strips a query string / hash if present, so callers may pass either a bare
 * pathname or a full request URL path without the matcher throwing or
 * silently mismatching.
 */
function normalizePath(path: string): string {
  return path.split('?')[0].split('#')[0];
}

function toSegments(path: string): string[] {
  return normalizePath(path).split('/').filter(Boolean);
}

/**
 * Total, small, segment-wise path matcher — no regex router. A `:param`
 * pattern segment matches any single non-empty path segment; every other
 * segment must match literally. Segment counts must match exactly (no
 * wildcard/prefix matching), so `/api/machine/projects/:id` never
 * accidentally matches `/api/machine/projects/:id/repo/file`.
 */
function matchesPattern(path: string, pattern: string): boolean {
  const pathSegments = toSegments(path);
  const patternSegments = toSegments(pattern);
  if (pathSegments.length !== patternSegments.length) return false;
  return patternSegments.every((patternSegment, i) => {
    if (patternSegment.startsWith(':')) return pathSegments[i].length > 0;
    return patternSegment === pathSegments[i];
  });
}

function matchesAnyPattern(path: string, patterns: readonly string[]): boolean {
  return patterns.some((pattern) => matchesPattern(path, pattern));
}

/**
 * Matches a path against the unconditional host-admin exclusion set (G-07).
 * Takes ONLY a path — deliberately no `role`/`user` parameter, so the
 * exclusion can never be role-gated (spec D-8: excluded even for a host's own
 * credential).
 */
export function isHostAdminRoute(path: string): boolean {
  return matchesAnyPattern(path, HOST_ADMIN_ROUTES);
}

/** Matches a path against the installation-token exclusion set (SR-14). */
export function isInstallationTokenRoute(path: string): boolean {
  return matchesAnyPattern(path, INSTALLATION_TOKEN_ROUTES);
}

/**
 * The deny-by-default authorization decision (SR-05, SR-14, GATE-4).
 * Returns `true` only if: method is GET, the path matches an entry in
 * `MACHINE_ALLOWLIST`, AND the path is not in `HOST_ADMIN_ROUTES` or
 * `INSTALLATION_TOKEN_ROUTES`. A fabricated/unrecognized route, any
 * non-GET method, or any excluded path all return `false`.
 */
export function isAllowlisted(method: string, path: string): boolean {
  if (method.toUpperCase() !== 'GET') return false; // GATE-4: no writes, ever
  if (isHostAdminRoute(path)) return false; // G-07: unconditional, even for a host owner
  if (isInstallationTokenRoute(path)) return false; // SR-14: never org-wide GitHub reads
  return MACHINE_ALLOWLIST.some(
    (entry) => entry.method === 'GET' && matchesPattern(path, entry.pattern),
  );
}
