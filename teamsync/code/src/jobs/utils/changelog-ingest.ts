import fs from 'fs';
import path from 'path';
import { isSafeTrackedPath, realPathInsideRoot } from '@/lib/tracked-paths';

// E-11 Phase 4 (SPEC §4.6): server-side changelog ingestion.
//
// The `/teamsync:changelog` command has the developer's own Claude author a
// human-readable Added/Fixed/Changed narrative and commit it to the repo under
// `.teamsync/changelog/`. On the server, a project git path (`pathEntry.path`)
// is a LOCAL filesystem checkout, so that committed narrative lives on disk at
// `<repoPath>/.teamsync/changelog/`. This reads it with Node `fs` (dep-free) so
// the auto-detect CRON can use it as the Update synopsis WITHOUT a server-side
// ANTHROPIC_API_KEY (which prod doesn't have — `generateSynopsis` is a no-op there).
//
// The render format written by `.claude/teamsync/changelog.cjs` is:
//   # Changelog — <heading>
//
//   ## Added
//   - …
//   ## Fixed
//   - …
//   ## Changed
//   - …
//
// v2.0.6: the bucket CLASSIFY + newest-first SORT logic is factored into pure,
// filesystem-independent helpers (`classify`, `compareBucketsDesc`,
// `sortChangelogEntries`) so the GitHub-backed reader
// (`@/lib/github/changelog`) orders identical `{name, content}` inputs
// EXACTLY the same way this fs reader does — the only difference is the source
// of the files. See the mtime note on `compareBucketsDesc`.

const CHANGELOG_SUBDIR = path.join('.teamsync', 'changelog');

// Bucket filename schemes (SPEC §4.1). Matching by STRUCTURE (not a keyword list)
// so non-bucket files in the dir — README.md, stray notes — are excluded.
//   version (opt-in) : v2.0.5.md  |  v2.0.5-hotfix.md
//   date  (default)  : 2026-07-06.md  |  2026-07-06-mvp.md
const VERSION_RE = /^v(\d+(?:\.\d+)*)(?:-.+)?\.md$/i;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})(?:-.+)?\.md$/;

/**
 * Structural descriptor of a bucket file, derived PURELY from its basename —
 * no filesystem access. Shared by the fs reader and the GitHub reader so both
 * classify + order buckets identically.
 */
interface Bucket {
  name: string; // basename (for a deterministic filename tiebreak + display key)
  kind: 'version' | 'date';
  version: number[] | null; // numeric tuple for version buckets, e.g. [2,0,5]
  dateKey: number; // UTC-midnight ms for date buckets (0 for version buckets)
}

function classify(name: string): Bucket | null {
  const v = name.match(VERSION_RE);
  if (v) {
    const version = v[1].split('.').map((n) => parseInt(n, 10));
    return { name, kind: 'version', version, dateKey: 0 };
  }
  const d = name.match(DATE_RE);
  if (d) {
    const dateKey = Date.UTC(Number(d[1]), Number(d[2]) - 1, Number(d[3]));
    return { name, kind: 'date', version: null, dateKey };
  }
  return null; // README.md, config.json copies, anything not a bucket
}

// Numeric (not lexical) version compare — descending. e.g. 2.0.10 > 2.0.4.
function cmpVersionDesc(a: number[], b: number[]): number {
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i++) {
    const diff = (b[i] ?? 0) - (a[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

/**
 * The single newest-first ordering rule, defined deterministically from the
 * FILENAME (stable regardless of checkout/clone mtimes):
 *   1. version buckets rank above date buckets. A project uses ONE mode, so a
 *      mixed dir is not expected; when it happens we prefer version because
 *      version mode is the opt-in forward mode (date-bucketed is the default a
 *      project starts from — SPEC §4.1).
 *   2. within version buckets: highest semantic version.
 *   3. within date buckets: latest bucket date.
 *   4. tie: MTIME-OPTIONAL. The fs reader passes `mtimeOf` (a last-resort
 *      most-recently-modified tiebreak); the GitHub reader has no mtime and
 *      omits it. Both then fall to filename DESCENDING, which is fully
 *      deterministic on its own — so the two sources stay in lock-step.
 */
function compareBucketsDesc(
  a: Bucket,
  b: Bucket,
  mtimeOf?: (name: string) => number,
): number {
  if (a.kind !== b.kind) return a.kind === 'version' ? -1 : 1;
  if (a.kind === 'version') {
    const c = cmpVersionDesc(a.version as number[], b.version as number[]);
    if (c !== 0) return c;
  } else {
    const c = b.dateKey - a.dateKey;
    if (c !== 0) return c;
  }
  if (mtimeOf) {
    const m = mtimeOf(b.name) - mtimeOf(a.name);
    if (m !== 0) return m;
  }
  return b.name.localeCompare(a.name);
}

/** "Newest" bucket per `compareBucketsDesc` (fs callers pass `mtimeOf`). */
function pickNewest(buckets: Bucket[], mtimeOf?: (name: string) => number): Bucket {
  return [...buckets].sort((a, b) => compareBucketsDesc(a, b, mtimeOf))[0];
}

/**
 * Build an mtime accessor for the fs readers — keyed by bucket basename,
 * resolved against `dir`, cached, and total (missing/unreadable → 0).
 */
function makeMtimeOf(dir: string): (name: string) => number {
  const cache = new Map<string, number>();
  return (name: string): number => {
    const cached = cache.get(name);
    if (cached !== undefined) return cached;
    let m = 0;
    try {
      m = fs.lstatSync(path.join(dir, name)).mtimeMs;
    } catch {
      m = 0;
    }
    cache.set(name, m);
    return m;
  };
}

/**
 * The real `.teamsync/changelog/` folder of a checkout, or null. The checkout
 * must pass the tracked-path rules, and both it and its changelog folder must
 * resolve (links followed) to folders inside TRACKED_PATHS_ROOT, so a symlink
 * or junction in the checkout never leads the readers out of the root.
 */
function realChangelogDir(repoPath: string): string | null {
  if (!repoPath || !repoPath.trim()) return null;
  if (!isSafeTrackedPath({ path: repoPath, type: 'git', branch: null })) return null;
  const repo = realPathInsideRoot(repoPath);
  if (!repo) return null;
  return realPathInsideRoot(path.join(repo, CHANGELOG_SUBDIR));
}

/** True only for a plain file: a link (even one to a file inside the root), folder or device is not. */
function isPlainFile(file: string): boolean {
  try {
    return fs.lstatSync(file).isFile();
  } catch {
    return false;
  }
}

/**
 * The bucket files in a real changelog folder. A bucket name that is a link is
 * left out, so it neither counts as a bucket nor hides an older real one.
 * Returns [] when the folder cannot be listed.
 */
function listBuckets(dir: string): Bucket[] {
  let entries: string[];
  try {
    entries = fs.readdirSync(dir);
  } catch {
    return []; // not a folder, or not readable
  }
  return entries
    .map((name) => classify(name))
    .filter((b): b is Bucket => b !== null && isPlainFile(path.join(dir, b.name)));
}

// O_NOFOLLOW where the platform has it (not on Windows): the open itself then
// refuses a link, so a bucket swapped for a link after the lstat check is still
// not followed.
const OPEN_FLAGS = fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0);

/** A bucket file's text, read only when it is a plain file; null otherwise or on any error. */
function readPlainFile(file: string): string | null {
  if (!isPlainFile(file)) return null;
  let fd: number | null = null;
  try {
    fd = fs.openSync(file, OPEN_FLAGS);
    if (!fs.fstatSync(fd).isFile()) return null;
    return fs.readFileSync(fd, 'utf-8');
  } catch {
    return null;
  } finally {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {
        // already closed — nothing to do
      }
    }
  }
}

// Turn the raw bucket file into a synopsis-ready markdown body: normalize line
// endings, drop the leading `# Changelog — …` H1 title (the thread already has
// date/project context), and trim. Returns null if there is no real content
// (no bullets) so the caller can fall back.
function normalizeNarrative(raw: string): string | null {
  if (!raw) return null;
  const lines = raw.replace(/\r\n/g, '\n').split('\n');

  let start = 0;
  while (start < lines.length && lines[start].trim() === '') start++;
  // Strip only a true H1 ("# text"); H2 section headings ("## Added") are kept.
  if (start < lines.length && /^#\s+/.test(lines[start])) start++;

  const body = lines.slice(start).join('\n').trim();
  if (!body) return null;
  // A bucket with only a heading and no bullets is "empty" for synopsis purposes.
  if (!/^\s*[-*]\s+\S/m.test(body)) return null;
  return body;
}

/**
 * Read the current/newest committed changelog narrative for a repo working dir.
 *
 * @param repoPath a project git `pathEntry.path` — a local checkout on the server.
 * @returns the Added/Fixed/Changed markdown body of the newest bucket, or `null`
 *          if there is no `.teamsync/changelog/` dir, no bucket file, or the
 *          newest bucket is empty. Never throws on a missing dir/file.
 */
export function readChangelogNarrative(repoPath: string): string | null {
  // Only folders the tracked-path rules allow, really inside TRACKED_PATHS_ROOT, are read.
  const dir = realChangelogDir(repoPath);
  if (!dir) return null; // no changelog dir, or not one we may read — caller falls back

  const buckets = listBuckets(dir);
  if (buckets.length === 0) return null;

  const newest = pickNewest(buckets, makeMtimeOf(dir));

  const text = readPlainFile(path.join(dir, newest.name));
  if (text === null) return null;
  return normalizeNarrative(text);
}

/** The current changelog version/bucket a project is on (E-11 P5 display). */
export interface ChangelogVersion {
  /** Display key — the newest bucket filename without `.md`, e.g. `v2.0.5` or `2026-07-06`. */
  bucket: string;
  /** Which naming scheme the newest bucket uses. */
  kind: 'version' | 'date';
}

/**
 * Derive the current changelog "version" a repo is on — the newest committed
 * bucket under `.teamsync/changelog/`. Mirrors `.claude/teamsync/status.cjs`
 * (`findNewestBucket`): the pick is MODE-AWARE — a `version`-mode project prefers
 * its highest version bucket, a `date`-mode project prefers its latest date
 * bucket, each falling back to the other class when the preferred one is empty.
 * Reuses this module's `classify` / `pickNewest` so the newest-bucket rule stays
 * in lock-step with the synopsis ingestion above.
 *
 * NOTE (v2.0.6): the `/projects/[id]` page no longer calls this to render the
 * header tag — it derives the tag from `changelogs[0]` (the newest resolved
 * entry, local OR GitHub) so the tag + the Changelogs tab always agree. This is
 * kept exported for back-compat + the CRON/status parity tests.
 *
 * @param repoPath a project git `pathEntry.path` — a local checkout on the server.
 * @param mode the project's `changelog_mode` (defaults to 'date', the model default).
 * @returns the newest bucket descriptor, or `null` when there is no
 *          `.teamsync/changelog/` dir / no bucket file. Never throws.
 */
export function readChangelogVersion(
  repoPath: string,
  mode: 'version' | 'date' = 'date',
): ChangelogVersion | null {
  // Only folders the tracked-path rules allow, really inside TRACKED_PATHS_ROOT, are read.
  const dir = realChangelogDir(repoPath);
  if (!dir) return null; // no changelog dir, or not one we may read

  const buckets = listBuckets(dir);
  if (buckets.length === 0) return null;

  // Mode-aware preference (status.cjs findNewestBucket parity): prefer the class
  // matching the project's mode, else fall back to whatever buckets exist.
  const preferredKind = mode === 'version' ? 'version' : 'date';
  const preferred = buckets.filter((b) => b.kind === preferredKind);
  const pool = preferred.length > 0 ? preferred : buckets;

  const newest = pickNewest(pool, makeMtimeOf(dir));
  return { bucket: newest.name.replace(/\.md$/i, ''), kind: newest.kind };
}

/** One committed changelog bucket, for the project-detail Changelogs tab (v2.0.6). */
export interface ChangelogEntry {
  /** Display key — bucket filename without `.md`, e.g. `v2.0.5` or `2026-07-06`. */
  bucket: string;
  /** Which naming scheme this bucket uses. */
  kind: 'version' | 'date';
  /** Raw markdown content of the bucket file (line endings normalized to `\n`). */
  content: string;
}

/**
 * PURE, source-agnostic newest-first sorter — the single ordering + shaping
 * rule shared by the fs reader (`readAllChangelogs`) and the GitHub reader
 * (`@/lib/github/changelog` → `readGitHubChangelogs`). Given a list of
 * `{ name, content }` bucket files (name = basename, e.g. `v2.0.5.md`):
 *
 *   - classify each by `name`, dropping non-buckets (README.md, stray notes);
 *   - sort NEWEST-FIRST via `compareBucketsDesc` (version > date; highest
 *     version / latest date; filename DESC tiebreak — no mtime, since GitHub
 *     has none, keeping both sources in lock-step);
 *   - map each to a `ChangelogEntry` (bucket = name without `.md`, kind, and
 *     content normalized CRLF → LF).
 *
 * Never touches the filesystem — callers supply already-read content.
 */
export function sortChangelogEntries(
  files: { name: string; content: string }[],
): ChangelogEntry[] {
  const classified = files
    .map((f) => {
      const bucket = classify(f.name);
      return bucket ? { bucket, content: f.content } : null;
    })
    .filter((x): x is { bucket: Bucket; content: string } => x !== null);

  classified.sort((a, b) => compareBucketsDesc(a.bucket, b.bucket));

  return classified.map(({ bucket, content }) => ({
    bucket: bucket.name.replace(/\.md$/i, ''),
    kind: bucket.kind,
    content: content.replace(/\r\n/g, '\n'),
  }));
}

/**
 * Read ALL committed changelog buckets under `.teamsync/changelog/`, sorted
 * NEWEST-FIRST, each with its markdown content — for the project-detail
 * "Changelogs" tab. Ordering is delegated to `sortChangelogEntries` so the fs
 * source stays byte-for-byte in lock-step with the GitHub source: version
 * buckets rank above date buckets; within a class, highest semantic version /
 * latest date; then filename as the deterministic tiebreak. Non-bucket files
 * (README.md, etc.) are excluded by `classify`. Returns `[]` when there is no
 * `.teamsync/changelog/` dir / no bucket file / on any read error — never throws.
 *
 * @param repoPath a project git `pathEntry.path` — a local checkout on the server.
 */
export function readAllChangelogs(repoPath: string): ChangelogEntry[] {
  // Only folders the tracked-path rules allow, really inside TRACKED_PATHS_ROOT, are read.
  const dir = realChangelogDir(repoPath);
  if (!dir) return []; // no changelog dir, or not one we may read

  // Build the `{ name, content }` list from the readable BUCKET files only
  // (listBuckets classifies first so we never read a non-bucket like README.md,
  // and leaves out links), then hand off to the shared sorter. An unreadable
  // bucket is skipped, not fatal.
  const files: { name: string; content: string }[] = [];
  for (const { name } of listBuckets(dir)) {
    const content = readPlainFile(path.join(dir, name));
    if (content === null) continue; // unreadable bucket — skip, don't fail the whole list
    files.push({ name, content });
  }

  return sortChangelogEntries(files);
}
