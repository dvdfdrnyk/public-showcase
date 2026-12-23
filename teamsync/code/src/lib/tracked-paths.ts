import fs from 'fs';
import path from 'path';
import { PROJECT_NOT_SAVED } from '@/lib/project-save-error';
import { COUNT, TEXT } from '@/lib/limits';

/**
 * Project `paths`: the local folders and git checkouts the nightly auto-detect
 * job scans on the server (jobs/auto-detect.ts). Members set them in the
 * project form, so every entry is checked twice: when it is written (POST and
 * PATCH /api/projects, project import) and again just before the job uses it,
 * because older documents were never checked.
 *
 * Rules:
 *   - at most 20 entries, each exactly { path, type, branch } (extra keys are dropped);
 *   - `type` is 'local' or 'git';
 *   - `path` is an absolute path of at most 1,024 characters, with no control
 *     characters and no `..` segment;
 *   - `branch` is empty, or a ref name of letters, digits, `.`, `_`, `/` and
 *     `-` that does not start with `-` and has no `..` (so it can never be read
 *     as a git option);
 *   - `path` must sit inside the folder TRACKED_PATHS_ROOT names. With no root
 *     set, tracked folders are off: every entry is refused (an empty list is
 *     still fine), and every stored entry is skipped by the readers.
 *
 * Every server-side reader of a stored path (the detection job, both
 * changelog readers) calls isSafeTrackedPath first, so a path written before
 * these rules, or outside a root set later, is never read.
 *
 * Those rules compare path strings, so a link inside the root (a symlink or a
 * Windows junction) could still lead out of it. Each reader therefore also
 * calls realPathInsideRoot and reads only through the real path it returns,
 * which is null when the links lead out of the root.
 *
 * The job also runs git without a shell (execFileSync with an argument list),
 * so even a value that slipped past these rules is never parsed by a shell.
 */

export interface TrackedPath {
  path: string;
  type: 'local' | 'git';
  branch: string | null;
}

export const MAX_TRACKED_PATHS = COUNT.trackedPaths;
const MAX_PATH_LENGTH = TEXT.trackedPath;
const BRANCH_PATTERN = /^(?!-)[A-Za-z0-9._/-]{1,255}$/;
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

function isAbsolute(p: string): boolean {
  return path.posix.isAbsolute(p) || path.win32.isAbsolute(p);
}

function trackedRoot(): string | null {
  return process.env.TRACKED_PATHS_ROOT?.trim() || null;
}

/** Whether tracked folders are on (TRACKED_PATHS_ROOT set). The project form hides Paths when not. */
export function trackedPathsEnabled(): boolean {
  return trackedRoot() !== null;
}

function insideRoot(p: string, root: string): boolean {
  const resolvedRoot = path.resolve(root);
  const resolved = path.resolve(p);
  return resolved === resolvedRoot || resolved.startsWith(resolvedRoot.endsWith(path.sep) ? resolvedRoot : resolvedRoot + path.sep);
}

/** The path with every link resolved, or null when it does not exist or cannot be read. */
function realPathOf(p: string): string | null {
  try {
    // path.resolve only normalises the form (separators, trailing slash); the
    // links are resolved by the operating system.
    return path.resolve(fs.realpathSync.native(p));
  } catch {
    return null;
  }
}

/** The real path of TRACKED_PATHS_ROOT (links resolved), or null when tracked folders are off or it does not exist. */
export function realTrackedRoot(): string | null {
  const root = trackedRoot();
  return root ? realPathOf(root) : null;
}

/** How a real path is compared: Windows ignores letter case, so compare it in lower case there. */
function comparable(realPath: string): string {
  return process.platform === 'win32' ? realPath.toLowerCase() : realPath;
}

/**
 * The real path of `p` (every symlink and junction resolved), but only when it
 * lies inside the real TRACKED_PATHS_ROOT. Returns null when tracked folders
 * are off, when `p` is not an absolute path, when it does not exist, or when
 * its links lead out of the root. Readers must open files through the path
 * this returns, never through `p`.
 */
export function realPathInsideRoot(p: string): string | null {
  const root = trackedRoot();
  if (!root) return null;
  if (typeof p !== 'string' || !p.trim() || CONTROL_CHARS.test(p) || !path.isAbsolute(p)) return null;
  const realRoot = realPathOf(root);
  const real = realPathOf(p);
  if (!realRoot || !real) return null;
  const rootKey = comparable(realRoot);
  const key = comparable(real);
  // A separator boundary, so a root of /srv/root never matches /srv/rootX.
  const prefix = rootKey.endsWith(path.sep) ? rootKey : rootKey + path.sep;
  return key === rootKey || key.startsWith(prefix) ? real : null;
}

/** The entry's shape: an object with a known type and a bounded string path. */
function shapeProblem(entry: unknown): string | null {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return PROJECT_NOT_SAVED;
  const { path: p, type } = entry as Record<string, unknown>;
  if (type !== 'local' && type !== 'git') return PROJECT_NOT_SAVED;
  if (typeof p !== 'string' || !p.trim()) return PROJECT_NOT_SAVED;
  if (p.length > MAX_PATH_LENGTH) return `A path must be ${MAX_PATH_LENGTH.toLocaleString('en-US')} characters or fewer.`;
  return null;
}

/** Where the path points: absolute, no `..`, inside TRACKED_PATHS_ROOT. Call after shapeProblem. */
function locationProblem(p: string): string | null {
  if (CONTROL_CHARS.test(p)) return 'A path cannot contain hidden characters such as tabs or line breaks. Retype it and try again.';
  if (!isAbsolute(p)) return 'Each path must be a full path, like /path/to/project.';
  if (p.split(/[\\/]+/).includes('..')) return 'A path cannot contain "..". Use the full path to the folder.';
  const root = trackedRoot();
  if (!root) return 'Tracked folders are switched off on this server, so paths cannot be saved. Remove the path and try again.';
  if (!insideRoot(p, root)) return 'This path is outside the folder TeamSync may scan on this server. Choose a folder inside it.';
  return null;
}

function branchProblem(branch: unknown): string | null {
  if (branch !== undefined && branch !== null && branch !== '') {
    if (typeof branch !== 'string' || !BRANCH_PATTERN.test(branch) || branch.includes('..')) {
      return 'A branch name can use only letters, numbers, ".", "_", "/" and "-", and cannot start with "-".';
    }
  }
  return null;
}

/** Why a single entry is unsafe, or null when it is fine. */
function problemWith(entry: unknown): string | null {
  const shape = shapeProblem(entry);
  if (shape) return shape;
  const { path: p, branch } = entry as { path: string; branch?: unknown };
  return locationProblem(p) ?? branchProblem(branch);
}

/** True when a stored entry is still safe to hand to the detection job. */
export function isSafeTrackedPath(entry: unknown): entry is TrackedPath {
  return problemWith(entry) === null;
}

/** Checks a request's `paths` value and returns clean entries, or the first problem found. */
export function validateTrackedPaths(
  input: unknown,
  options: {
    /**
     * Paths already stored on the project being edited. The edit form sends a
     * project's paths back on every save, so an entry whose path is already
     * stored skips the location rules (absolute, no `..`, inside
     * TRACKED_PATHS_ROOT) and is kept as it is; its shape and branch are still
     * checked. That keeps a project with paths stored before these rules
     * editable, while a new or changed path gets every check. Stored paths stay
     * safe because every reader skips one that fails isSafeTrackedPath.
     */
    alreadyStored?: ReadonlySet<string>;
  } = {},
): { ok: true; paths: TrackedPath[] } | { ok: false; error: string } {
  if (!Array.isArray(input)) return { ok: false, error: PROJECT_NOT_SAVED };
  if (input.length > MAX_TRACKED_PATHS) {
    return { ok: false, error: `A project can have at most ${MAX_TRACKED_PATHS} paths. Remove some and try again.` };
  }
  const paths: TrackedPath[] = [];
  for (const entry of input) {
    const stored =
      shapeProblem(entry) === null && options.alreadyStored?.has((entry as { path: string }).path) === true;
    const problem = stored
      ? branchProblem((entry as { branch?: unknown }).branch)
      : problemWith(entry);
    if (problem) return { ok: false, error: problem };
    const { path: p, type, branch } = entry as { path: string; type: 'local' | 'git'; branch?: string | null };
    paths.push({ path: p, type, branch: branch ? branch : null });
  }
  return { ok: true, paths };
}
