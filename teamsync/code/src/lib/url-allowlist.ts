import { isUrlQueryValue, isUrlSegment, type UrlSegmentKind } from '@/lib/limits';

/**
 * The URL allowlist, checked once per request before any route or page code
 * runs (lib/request-guard.ts, from server.ts, in both copies). Every dynamic
 * segment of every page and API route must fit its kind's pattern
 * (lib/limits.ts URL_SEGMENT), and every query value the app reads must fit its
 * name's rule (URL_QUERY). A path whose percent-encoding doesn't decode, or
 * that holds a `.`/`..` segment, is refused too. The routes check their own
 * values again; this is the first gate, not the only one.
 *
 * No imports from Next.js or the database: it runs before Next.js sees the
 * request, and the tests walk src/app to prove the table covers every route.
 */

/**
 * Every route under a dynamic segment, as its segments: a literal, or `:kind`
 * for a dynamic one. `**` at the end matches any deeper path under it (the
 * route's own sub-routes). A literal sibling of a dynamic segment (e.g.
 * `/api/modules/seed` beside `/api/modules/[moduleId]`) is listed in STATIC
 * so it is never read as a value.
 */
export const URL_ROUTES: ReadonlyArray<string> = [
  // Pages.
  '/projects/:projectRef',
  '/projects/:projectRef/**',
  '/modules/:moduleId',
  // API.
  '/api/accounts/:objectId',
  '/api/accounts/:objectId/pins/:objectId',
  '/api/accounts/:objectId/**',
  '/api/admin/demo-access/:codeId/**',
  '/api/admin/email-events/:accountOrEmail/**',
  '/api/auth/accounts/:objectId/**',
  '/api/files/:objectId',
  '/api/machine/projects/:projectRef',
  '/api/machine/projects/:projectRef/inbox/:issueNumber',
  '/api/machine/projects/:projectRef/**',
  '/api/modules/share/:issueNumber',
  '/api/modules/:moduleId',
  '/api/modules/:moduleId/**',
  '/api/notifications/:objectId/**',
  '/api/projects/:projectRef',
  '/api/projects/:projectRef/inbox/:issueNumber',
  '/api/projects/:projectRef/inbox/:issueNumber/**',
  '/api/projects/:projectRef/tags/:tagSlug',
  '/api/projects/:projectRef/todos/:todoId',
  '/api/projects/:projectRef/**',
  '/api/updates/:objectId',
  '/api/updates/:objectId/replies/:objectId',
  '/api/updates/:objectId/**',
];

/**
 * Literal routes that sit beside a dynamic segment, by the parent path: the
 * segment after the parent is that literal, not a value.
 */
export const URL_STATIC_SIBLINGS: Readonly<Record<string, readonly string[]>> = {
  '/api/modules': ['seed', 'share'],
  '/api/notifications': ['poll'],
  '/api/projects': ['import'],
};

type Pattern = { tokens: string[]; deep: boolean };

const PATTERNS: Pattern[] = URL_ROUTES.map((route) => {
  const tokens = route.split('/').slice(1);
  const deep = tokens[tokens.length - 1] === '**';
  return { tokens: deep ? tokens.slice(0, -1) : tokens, deep };
});

/** Splits a raw path into decoded segments; null when a segment doesn't decode or is `.`/`..`. */
export function decodeSegments(pathname: string): string[] | null {
  const raw = pathname.split('/').slice(1);
  const out: string[] = [];
  for (const segment of raw) {
    let decoded: string;
    try {
      decoded = decodeURIComponent(segment);
    } catch {
      return null;
    }
    if (decoded === '.' || decoded === '..' || segment === '.' || segment === '..') return null;
    out.push(decoded);
  }
  return out;
}

/**
 * Whether the decoded segments break a route's rule: the first pattern whose
 * literals match decides; a dynamic position holding a static sibling's name
 * is not a value. False when no pattern applies (static routes, unknown paths:
 * Next.js answers those).
 */
function breaksRouteRule(segments: string[]): boolean {
  for (const { tokens, deep } of PATTERNS) {
    if (deep ? segments.length <= tokens.length : segments.length !== tokens.length) continue;
    let literalsMatch = true;
    for (let i = 0; i < tokens.length; i++) {
      if (!tokens[i].startsWith(':') && tokens[i] !== segments[i]) {
        literalsMatch = false;
        break;
      }
    }
    if (!literalsMatch) continue;
    let dynamicIsStatic = false;
    for (let i = 0; i < tokens.length; i++) {
      if (!tokens[i].startsWith(':')) continue;
      const parent = '/' + segments.slice(0, i).join('/');
      if (URL_STATIC_SIBLINGS[parent]?.includes(segments[i])) dynamicIsStatic = true;
    }
    if (dynamicIsStatic) continue;
    for (let i = 0; i < tokens.length; i++) {
      if (tokens[i].startsWith(':') && !isUrlSegment(tokens[i].slice(1) as UrlSegmentKind, segments[i])) return true;
    }
    return false;
  }
  return false;
}

/** Whether a query string holds a value the app reads that breaks its rule. */
function breaksQueryRule(search: string): boolean {
  if (!search || search === '?') return false;
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  for (const [name, value] of params) {
    if (!isUrlQueryValue(name, value)) return true;
  }
  return false;
}

export type UrlVerdict = 'ok' | 'refused';

/**
 * The verdict on a request's path and query string (`search`, with or without
 * its `?`). `refused` when a segment doesn't decode, is a dot segment, breaks
 * its route's allowlist, or a query value the app reads breaks its rule.
 */
export function checkUrl(pathname: string, search: string | null | undefined): UrlVerdict {
  const decoded = decodeSegments(pathname);
  if (!decoded) return 'refused';
  // A trailing slash is Next.js's to redirect, not a value.
  const segments = decoded.length > 1 && decoded[decoded.length - 1] === '' ? decoded.slice(0, -1) : decoded;
  if (breaksRouteRule(segments)) return 'refused';
  if (search && breaksQueryRule(search)) return 'refused';
  return 'ok';
}

/** API paths are refused with an empty 400; pages get the not-found page. */
export function isApiPath(pathname: string): boolean {
  return pathname === '/api' || pathname.startsWith('/api/');
}
