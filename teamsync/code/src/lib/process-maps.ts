/**
 * The process's in-memory maps that hold anything about an account, a
 * project, a repo or a client (spec step 3: no map may leak between access
 * codes, and the demo copy is one process serving every code). Each map
 * declares how it behaves there:
 *   - 'off-in-demo': it serves a feature that is off in the demo (GitHub, the
 *     live-update stream, the projects warmer), so it stays empty there. A
 *     test sweeps every route as a code's visitor and checks.
 *   - 'per-code': keyed by an access code's internal id.
 *   - 'shared': shared by every code on purpose (counted per client address:
 *     the rate limits and their log throttle) or holding no visitor data (the
 *     email templates).
 * A new map must be registered here; a test scans the source for any that
 * isn't. A feature brought back to the demo must key its map by code first.
 */

export type ProcessMapScope = 'off-in-demo' | 'per-code' | 'shared';

interface Entry {
  scope: ProcessMapScope;
  map: { readonly size: number };
}

const KEY = Symbol.for('teamsync.process-maps');

function registry(): Map<string, Entry> {
  const g = globalThis as typeof globalThis & { [KEY]?: Map<string, Entry> };
  return (g[KEY] ??= new Map());
}

/** Registers `map` under `name` and returns it. */
export function registerProcessMap<M extends { readonly size: number }>(name: string, scope: ProcessMapScope, map: M): M {
  registry().set(name, { scope, map });
  return map;
}

/** Every registered map, with its current size. */
export function processMaps(): Array<{ name: string; scope: ProcessMapScope; size: number }> {
  return [...registry()].map(([name, { scope, map }]) => ({ name, scope, size: map.size }));
}
