import type { OutgoingHttpHeaders, ServerResponse } from 'http';
import { anyForm } from './path-normalize';

/**
 * API responses default to `Cache-Control: private, no-store`.
 *
 * Most routes answer per person and say nothing about caching, so a browser
 * or a proxy in between could keep a copy. server.ts calls this for every
 * /api request: when the response is about to send its headers with no
 * Cache-Control, it adds the default. A route that sets its own keeps it
 * (`/api/files`' `immutable`, the short private caches on projects, accounts
 * and tags, the `no-store` reads).
 *
 * This is done here, as the headers are written, and never in proxy.ts: Next
 * copies the proxy's headers onto the response before the route runs, and a
 * route's own Cache-Control is then kept only when none is there yet, so a
 * proxy default would replace every route's own.
 */

export const API_CACHE_DEFAULT = 'private, no-store';

export function isApiRequestPath(pathname: string): boolean {
  return anyForm(pathname, (p) => p === '/api' || p.startsWith('/api/'));
}

/** Whether headers passed straight to writeHead (an object or a flat raw list) name Cache-Control. */
function namesCacheControl(headers: unknown): boolean {
  if (!headers) return false;
  if (Array.isArray(headers)) {
    for (let i = 0; i < headers.length; i++) {
      const entry = headers[i];
      if (Array.isArray(entry)) {
        if (String(entry[0]).toLowerCase() === 'cache-control') return true;
      } else if (i % 2 === 0 && String(entry).toLowerCase() === 'cache-control') {
        return true;
      }
    }
    return false;
  }
  if (typeof headers === 'object') {
    return Object.keys(headers as OutgoingHttpHeaders).some((name) => name.toLowerCase() === 'cache-control');
  }
  return false;
}

/** Adds the default to `res` when its headers are written without a Cache-Control. */
export function applyApiCacheDefault(res: ServerResponse): void {
  const writeHead = res.writeHead;
  res.writeHead = function writeHeadWithDefault(this: ServerResponse, ...args: unknown[]) {
    // writeHead(status, [message], [headers]): the headers are the last object argument.
    const passed = args.length > 1 ? args[args.length - 1] : undefined;
    if (!this.headersSent && !this.hasHeader('cache-control') && !namesCacheControl(passed)) {
      this.setHeader('Cache-Control', API_CACHE_DEFAULT);
    }
    return (writeHead as (...a: unknown[]) => ServerResponse).apply(this, args);
  } as typeof res.writeHead;
}
