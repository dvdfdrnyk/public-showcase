/**
 * Lazy link checks: does a github.com link have a TeamSync page? (v2.0.10
 * row 8 and C2.) David: "this can be done as lazy load checks that occur after
 * the main page is drawn so each check for a page's existence does not all
 * queue up immediately."
 *
 * So no check starts before the page has drawn: the first waits for a frame
 * to be painted, then for idle time, and after that checks run a few at a time
 * (MAX_CONCURRENT_CHECKS), each started in idle time. What they ask is batched:
 *   - every repo the page links to goes into one lookup request
 *     (`/api/github/repo-projects`, up to COUNT.repoLookup repos each), not one
 *     request per link;
 *   - a file's existence is read from the repo's cached file list
 *     (`/api/projects/<id>/repo/paths`, one cached request per project, shared
 *     with the context-file autocomplete in hooks/useRepoPaths.ts), not one
 *     request per file.
 * A tap on a link that hasn't been checked yet asks at once (`now`).
 *
 * Answers are kept for the page's life in this module; a failed request is
 * forgotten, so a later link can ask again. Browser only: on the server (a
 * client component's first render) nothing is asked or kept.
 */

import { COUNT, isUrlSegment } from '@/lib/limits';
import {
  isRepoProject,
  mayHaveTeamSyncPage,
  teamSyncHref,
  type GithubTarget,
  type RepoProject,
} from '@/lib/github-links';

/** How many checks run at once, after the page has drawn. */
export const MAX_CONCURRENT_CHECKS = 2;
/** The longest a check waits for idle time before it starts anyway. */
export const IDLE_TIMEOUT_MS = 2_000;
/** The lookup route (app/api/github/repo-projects/route.ts). */
export const REPO_LOOKUP_URL = '/api/github/repo-projects';

/** When a frame has been painted, and when the browser is idle. Replaced in tests. */
export interface CheckTiming {
  afterPaint: (run: () => void) => void;
  whenIdle: (run: () => void) => void;
}

const browserTiming: CheckTiming = {
  // A frame callback runs before that frame is painted; a task queued from it
  // runs once the frame is on screen.
  afterPaint: (run) => {
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => setTimeout(run, 0));
    else setTimeout(run, 0);
  },
  whenIdle: (run) => {
    if (typeof requestIdleCallback === 'function') requestIdleCallback(() => run(), { timeout: IDLE_TIMEOUT_MS });
    else setTimeout(run, 1);
  },
};

let timing: CheckTiming = browserTiming;
let painted: Promise<void> | null = null;
const waiting: Array<() => void> = [];
let running = 0;
let pumpQueued = false;

const isBrowser = () => typeof window !== 'undefined';

/** Resolves once the page has drawn its first frame (the same promise for every caller). */
export function afterFirstPaint(): Promise<void> {
  if (!isBrowser()) return new Promise(() => undefined);
  painted ??= new Promise<void>((resolve) => timing.afterPaint(resolve));
  return painted;
}

function pump(): void {
  if (pumpQueued) return;
  pumpQueued = true;
  void afterFirstPaint().then(() =>
    timing.whenIdle(() => {
      pumpQueued = false;
      while (running < MAX_CONCURRENT_CHECKS && waiting.length > 0) {
        running++;
        waiting.shift()!();
      }
    }),
  );
}

/**
 * Runs `task` as a lazy check: after the first paint, in idle time, with at
 * most MAX_CONCURRENT_CHECKS running at once. `now` skips the wait (a tap).
 */
export function runCheck<T>(task: () => Promise<T>, now = false): Promise<T> {
  if (now) return task();
  return new Promise<T>((resolve, reject) => {
    waiting.push(() => {
      Promise.resolve()
        .then(task)
        .then(resolve, reject)
        .finally(() => {
          running--;
          if (waiting.length > 0) pump();
        });
    });
    pump();
  });
}

// ── The repo → project lookup, batched ────────────────────────────────────

const repoAnswers = new Map<string, Promise<RepoProject | null>>();
let repoBatch: Array<{ key: string; repo: string; resolve: (p: RepoProject | null) => void }> = [];
let repoFlushQueued = false;

async function sendRepoBatch(batch: typeof repoBatch): Promise<void> {
  let answers: unknown[] | null = null;
  try {
    const query = batch.map((b) => `repo=${encodeURIComponent(b.repo)}`).join('&');
    const res = await fetch(`${REPO_LOOKUP_URL}?${query}`, { credentials: 'same-origin' });
    if (res.ok) {
      const body = (await res.json()) as { projects?: unknown };
      if (Array.isArray(body?.projects) && body.projects.length === batch.length) answers = body.projects;
    }
  } catch {
    answers = null;
  }
  batch.forEach((b, i) => {
    const answer = answers?.[i];
    if (answers === null) repoAnswers.delete(b.key); // a failed request is asked again later
    b.resolve(answers !== null && isRepoProject(answer) ? answer : null);
  });
}

function flushRepos(now: boolean): void {
  if (repoBatch.length === 0) return;
  if (now) {
    // A tap: everything waiting goes now, in batches of COUNT.repoLookup.
    while (repoBatch.length > 0) void sendRepoBatch(repoBatch.splice(0, COUNT.repoLookup));
    return;
  }
  if (repoFlushQueued) return;
  repoFlushQueued = true;
  void runCheck(async () => {
    repoFlushQueued = false;
    const batch = repoBatch.splice(0, COUNT.repoLookup);
    if (repoBatch.length > 0) flushRepos(false);
    if (batch.length > 0) await sendRepoBatch(batch);
  });
}

/** The TeamSync project the caller can open for `owner/name`, or null (lib/github/repo-projects.ts). */
export function lookupRepoProject(owner: string, name: string, now = false): Promise<RepoProject | null> {
  if (!isBrowser()) return Promise.resolve(null);
  const repo = `${owner}/${name}`;
  const key = repo.toLowerCase();
  let answer = repoAnswers.get(key);
  if (!answer) {
    answer = new Promise<RepoProject | null>((resolve) => repoBatch.push({ key, repo, resolve }));
    repoAnswers.set(key, answer);
  }
  flushRepos(now);
  return answer;
}

// ── A repo's file list, one cached request per project ─────────────────────

const pathAnswers = new Map<string, Promise<ReadonlySet<string> | null>>();
const pathsKnown = new Map<string, ReadonlySet<string> | null>();

function fetchRepoPaths(projectId: string): Promise<ReadonlySet<string> | null> {
  return fetch(`/api/projects/${projectId}/repo/paths`, { credentials: 'same-origin' })
    .then((r) => (r.ok ? (r.json() as Promise<{ paths?: unknown }>) : null))
    .then((d) => {
      if (!d || !Array.isArray(d.paths)) throw new Error('no paths');
      const set: ReadonlySet<string> = new Set(d.paths.filter((p): p is string => typeof p === 'string'));
      pathsKnown.set(projectId, set);
      return set;
    })
    .catch(() => {
      pathAnswers.delete(projectId);
      return null;
    });
}

/**
 * The project repo's file list (`/repo/paths`), or null when it can't be read
 * (no access, no repo, offline). One request per project, shared by every
 * caller; a lazy check unless `now`.
 */
export function loadRepoPaths(projectId: string, now = false): Promise<ReadonlySet<string> | null> {
  if (!isBrowser() || !isUrlSegment('projectRef', projectId)) return Promise.resolve(null);
  let answer = pathAnswers.get(projectId);
  if (!answer) {
    answer = now ? fetchRepoPaths(projectId) : runCheck(() => fetchRepoPaths(projectId));
    pathAnswers.set(projectId, answer);
  }
  return answer;
}

/** The file list if it has been read already, without asking (undefined: not yet). */
export function peekRepoPaths(projectId: string): ReadonlySet<string> | null | undefined {
  return pathsKnown.has(projectId) ? pathsKnown.get(projectId) : undefined;
}

// ── The resolver ───────────────────────────────────────────────────────────

const resolved = new Map<string, string | null>();

/** What a link resolved to, if it has been checked already (undefined: not yet). */
export function peekResolution(href: string): string | null | undefined {
  return resolved.has(href) ? resolved.get(href) : undefined;
}

/**
 * The TeamSync page for a github.com link (`href`, read as `target`), or null
 * when there is none: GitHub is then the fallback, or plain text in the demo
 * copy. A lazy check unless `now`.
 */
export async function resolveGithubLink(href: string, target: GithubTarget, now = false): Promise<string | null> {
  const known = peekResolution(href);
  if (known !== undefined) return known;
  if (!isBrowser() || !mayHaveTeamSyncPage(target) || target.kind === 'other') return null;
  const project = await lookupRepoProject(target.owner, target.name, now);
  const paths =
    project && target.kind === 'file' && target.branch === project.default_branch
      ? await loadRepoPaths(project.id, now)
      : null;
  const answer = teamSyncHref(target, project, paths);
  // Kept only when every request behind it answered (a failed one is asked again).
  const answered =
    repoAnswers.has(`${target.owner}/${target.name}`.toLowerCase()) &&
    (paths !== null || !project || target.kind !== 'file' || target.branch !== project.default_branch || pathAnswers.has(project.id));
  if (answered) resolved.set(href, answer);
  return answer;
}

/** Test seam: forget every answer and swap the paint and idle timing. */
export function resetLinkChecksForTests(next?: CheckTiming): void {
  timing = next ?? browserTiming;
  painted = null;
  waiting.length = 0;
  running = 0;
  pumpQueued = false;
  repoAnswers.clear();
  repoBatch = [];
  repoFlushQueued = false;
  pathAnswers.clear();
  pathsKnown.clear();
  resolved.clear();
}
