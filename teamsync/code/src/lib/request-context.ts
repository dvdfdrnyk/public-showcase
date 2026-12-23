import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * Per-request context, set by the front door (server.ts) around Next.js's
 * request handler and read anywhere below it: route handlers, server
 * components, server actions, and the lib code they call.
 *
 * Why globalThis: server.ts is bundled by esbuild (dist-server/server.js) with
 * its own copy of every module it imports, while the routes run from Next.js's
 * own bundles (.next/server). A module-level AsyncLocalStorage would be two
 * different instances, so the store the front door sets would be invisible to
 * the routes. One instance is kept on globalThis under a registered symbol,
 * shared by every copy of this module in the process.
 *
 * The context carries plain data only (ids, names), never a Mongoose
 * connection or model: the esbuild bundle has its own mongoose, separate from
 * the node_modules one the routes use.
 */

export interface RequestContext {
  /** Unique per request. */
  requestId: string;
  /** The request path, as the front door saw it. */
  path: string;
  /**
   * Demo copy only: the internal id of the access code this request belongs
   * to, which names the code's own database (lib/demo-db.ts). Set by the front
   * door from the visitor's cookie on every request. Unset means no code: the
   * code's data is refused, never read from somewhere else.
   */
  demoCodeId?: string;
  /**
   * Demo copy only: the client address the front door counted the request
   * under (lib/ip-rate-limit.ts clientAddress), for the code sign-in's limits.
   */
  clientAddress?: string;
}

const KEY = Symbol.for('teamsync.request-context');

interface Holder {
  storage: AsyncLocalStorage<RequestContext>;
}

function holder(): Holder {
  const g = globalThis as typeof globalThis & { [KEY]?: Holder };
  return (g[KEY] ??= { storage: new AsyncLocalStorage<RequestContext>() });
}

/** Runs `fn` with `context` as the current request context. */
export function runWithRequestContext<T>(context: RequestContext, fn: () => T): T {
  return holder().storage.run(context, fn);
}

/** The current request's context, or undefined outside one. */
export function getRequestContext(): RequestContext | undefined {
  return holder().storage.getStore();
}
