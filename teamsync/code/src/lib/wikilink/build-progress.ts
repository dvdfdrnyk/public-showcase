import { registerProcessMap } from '@/lib/process-maps';

/**
 * In-memory wikilink-index build progress store (in-process, per-instance).
 *
 * The wikilink index build (`ensureIndexFresh` → `buildIndex`) fetches one
 * GitHub blob per markdown file, so a COLD build of a large repo takes many
 * seconds. The build now runs in the BACKGROUND (fire-and-forget from
 * `getRepoStructure`) instead of blocking the page render; this store lets the
 * REPO tab poll `GET /api/projects/[id]/repo/wikilink-status` and show a
 * progress bar + "X / N files" so a cold build reads as "working", not "hung".
 *
 * Per-instance / in-memory — same constraint (and rationale) as
 * `@/lib/github/access-cache`: App Runner runs min=max=1 today, so a process-
 * local Map is correct. If teamsync ever scales horizontally, progress would
 * need a shared store (Redis / Mongo) — revisit then.
 */

export type WikilinkBuildState = 'idle' | 'building' | 'done' | 'error';

export interface WikilinkBuildProgress {
  state: WikilinkBuildState;
  /** Markdown files fetched so far this build. */
  done: number;
  /** Total markdown files this build will fetch (0 until known / on a no-op). */
  total: number;
  /** Epoch ms of the last update (debug + stale detection). */
  updated_at: number;
}

const IDLE: WikilinkBuildProgress = { state: 'idle', done: 0, total: 0, updated_at: 0 };

// Hoisted onto globalThis so EVERY module instance shares one Map. In Next dev
// the compiler can emit this module into more than one server chunk (one per
// route boundary) — without the global, the manual-rebuild route and the
// wikilink-status route would each get their OWN Map and the REPO-tab progress
// bar would never reflect a manual rebuild (the getRepoStructure fire-and-forget
// path happened to share an instance, the rebuild route did not). In the
// production single-bundle server (`build:server`) this is a no-op — one
// instance either way. Same global-singleton pattern used for the DB connection.
const globalForProgress = globalThis as unknown as {
  __wikilinkBuildProgress?: Map<string, WikilinkBuildProgress>;
};
const store: Map<string, WikilinkBuildProgress> =
  globalForProgress.__wikilinkBuildProgress ??
  (globalForProgress.__wikilinkBuildProgress = new Map());
registerProcessMap('wikilink.buildProgress', 'off-in-demo', store);

function keyFor(owner: string, name: string, ref: string): string {
  return `${owner}/${name}@${ref}`;
}

/** Current progress for a repo+ref. Returns an idle snapshot when none exists. */
export function getWikilinkBuildProgress(
  owner: string,
  name: string,
  ref: string,
): WikilinkBuildProgress {
  return store.get(keyFor(owner, name, ref)) ?? IDLE;
}

/**
 * Atomically claim a build slot. Returns false when a build is ALREADY in
 * progress for this repo+ref — so the page SSR and a near-simultaneous client
 * structure refresh do not both kick off the same cold build. On success, marks
 * the entry 'building' with zeroed counts.
 */
export function beginWikilinkBuild(owner: string, name: string, ref: string): boolean {
  const k = keyFor(owner, name, ref);
  if (store.get(k)?.state === 'building') return false;
  store.set(k, { state: 'building', done: 0, total: 0, updated_at: Date.now() });
  return true;
}

/** Update done/total while a build is in progress (ignored once it has ended). */
export function reportWikilinkBuild(
  owner: string,
  name: string,
  ref: string,
  done: number,
  total: number,
): void {
  const k = keyFor(owner, name, ref);
  const cur = store.get(k);
  if (cur?.state !== 'building') return;
  store.set(k, { state: 'building', done, total, updated_at: Date.now() });
}

/** Mark the build finished ('done') or failed ('error'), preserving counts. */
export function endWikilinkBuild(
  owner: string,
  name: string,
  ref: string,
  state: 'done' | 'error',
): void {
  const k = keyFor(owner, name, ref);
  const cur = store.get(k) ?? IDLE;
  store.set(k, { state, done: cur.done, total: cur.total, updated_at: Date.now() });
}
