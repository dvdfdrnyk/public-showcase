/**
 * Wikilink index builder — Phase 19 (PC-06 WIKI-04 + WIKI-05), Plan 19-02 Task 1.
 *
 * Scans every `.md` blob in a repo tree, tokenizes via `parseWikilinks`,
 * resolves each `[[target]]` via `resolveWikilink`, and assembles the
 * forward + reverse link graph plus a per-entry blob-sha map (`entry_sha`)
 * for incremental rebuilds. Enforces an oversized guard (OPEN-4 ~12MB) so an
 * enormous vault can never produce a >16MB Mongo doc.
 *
 * DEPENDENCY-INJECTED (LM-LIBGATE / LM8): this module NEVER imports Octokit,
 * Mongoose, react-markdown, remark, or unist. It consumes injected
 * `fetchTree`/`fetchFile` closures so it stays unit-testable without real
 * GitHub/Mongo. The route layer (19-03) supplies `getOrFetchTree` /
 * `getOrFetchBlob` already wrapped in `withFreshToken`. Imports are limited to
 * the 19-01 pure primitives `./parse` + `./resolve`.
 *
 * INCREMENTAL DIFF (WIKI-05): when a `prevIndex` is provided, only entries
 * whose blob sha differs from `prevIndex.entry_sha[path]` (or are newly added)
 * are re-scanned; unchanged entries carry their forward edges forward; entries
 * no longer present in the tree are dropped. With no `prevIndex` (first build /
 * forced rebuild) every `.md` entry is scanned.
 */

import { parseWikilinks } from './parse';
import { buildBasenameIndex, resolveWikilink } from './resolve';

/** A single tree entry as supplied by the injected `fetchTree` closure. */
export interface TreeEntryLite {
  path: string;
  sha: string;
  type: 'blob' | 'tree';
}

/** Shape returned by the injected `fetchTree` closure. */
export interface FetchTreeResult {
  sha: string;
  entries: TreeEntryLite[];
}

/** The prior index used for incremental diffing (subset of WikilinkIndexDocument). */
export interface PrevIndexLite {
  forward: Record<string, string[]>;
  reverse: Record<string, string[]>;
  entry_sha: Record<string, string>;
  source_sha?: string;
  oversized?: boolean;
}

export interface BuildIndexArgs {
  /** Returns the tree sha + entries (route injects withFreshToken(getOrFetchTree)). */
  fetchTree: () => Promise<FetchTreeResult>;
  /** Returns UTF-8 content for a path (route injects withFreshToken(getOrFetchBlob)). */
  fetchFile: (path: string) => Promise<string>;
  /** Prior index for incremental diff; omit for a full rebuild. */
  prevIndex?: PrevIndexLite;
  /** Oversized serialized-byte threshold (default 12MB; tests inject low). */
  oversizedThresholdBytes?: number;
  /**
   * Max concurrent blob fetches for the bounded worker pool (default 8; clamped
   * to >= 1). A cold large-vault build fetches one GitHub blob per changed/added
   * `.md` file — the pool runs up to this many in flight at once so an 866-file
   * vault (23-street) builds in ~30s instead of the serial ~218s. Configurable so a
   * caller can dial it down if GitHub secondary rate limits ever bite.
   */
  concurrency?: number;
  /**
   * Optional progress callback. Invoked once with `(0, total)` before the first
   * blob fetch (total = the number of `.md` files this build will fetch — all of
   * them on a full build, only the changed/added ones on an incremental build),
   * then after each fetch with the running `(done, total)`. Drives the REPO-tab
   * build progress bar via the in-memory build-progress store. Best-effort:
   * never throws into the build.
   */
  onProgress?: (done: number, total: number) => void;
}

export interface BuildIndexResult {
  forward: Record<string, string[]>;
  reverse: Record<string, string[]>;
  entry_sha: Record<string, string>;
  source_sha: string;
  oversized: boolean;
}

/** OPEN-4 — serialized index above this size is truncated + flagged. */
const DEFAULT_OVERSIZED_THRESHOLD_BYTES = 12 * 1024 * 1024;

/** Bounded-pool concurrency for blob fetches (see BuildIndexArgs.concurrency). */
const DEFAULT_CONCURRENCY = 8;

/** True when a path is under any `.obsidian/` segment (WIKI-08). */
function isObsidianPath(path: string): boolean {
  return path === '.obsidian' || path.split('/').includes('.obsidian');
}

/** True for a scannable `.md` blob (not a tree, not under `.obsidian/`). */
function isScannableMd(entry: TreeEntryLite): boolean {
  return (
    entry.type === 'blob' &&
    entry.path.toLowerCase().endsWith('.md') &&
    !isObsidianPath(entry.path)
  );
}

/**
 * Resolve a single token's target into the concrete forward-edge paths.
 *   - resolved  → [the single resolved path]
 *   - ambiguous → ALL candidate paths (backlinks appear under each)
 *   - unresolved → [the raw normalized target] (so a future file of that name
 *     gets its backlinks on the next rebuild, and the panel can show
 *     "links to an unresolved note")
 */
function targetsForToken(
  rawTarget: string,
  basenameIndex: Map<string, string[]>,
): string[] {
  const res = resolveWikilink(rawTarget, basenameIndex);
  if (res.kind === 'resolved') return [res.path];
  if (res.kind === 'ambiguous') return res.paths;
  // Unresolved — key the edge by the raw target's file part (strip #heading),
  // trimmed, so a later file with that name links up on the next build.
  return [rawTarget.split('#', 1)[0].trim()];
}

/** Scan one `.md` file's content into its unique forward-edge target list. */
function scanContent(content: string, basenameIndex: Map<string, string[]>): string[] {
  const targets: string[] = [];
  const seen = new Set<string>();
  for (const tok of parseWikilinks(content)) {
    if (tok.isEmbed) continue; // Pitfall 4 — embeds are not link references.
    for (const t of targetsForToken(tok.target, basenameIndex)) {
      if (!t || seen.has(t)) continue;
      seen.add(t);
      targets.push(t);
    }
  }
  return targets;
}

export async function buildIndex(args: BuildIndexArgs): Promise<BuildIndexResult> {
  const threshold = args.oversizedThresholdBytes ?? DEFAULT_OVERSIZED_THRESHOLD_BYTES;
  const concurrency = Math.max(1, args.concurrency ?? DEFAULT_CONCURRENCY);
  const tree = await args.fetchTree();

  // 1. Filter to scannable .md blobs (skip trees, non-.md, .obsidian/).
  const mdEntries = tree.entries.filter(isScannableMd);

  // 2. Basename index over the CURRENT .md paths (used for resolution).
  const basenameIndex = buildBasenameIndex(mdEntries.map((e) => e.path));

  const prev = args.prevIndex;
  const isUnchanged = (entry: TreeEntryLite): boolean =>
    prev !== undefined && prev.entry_sha?.[entry.path] === entry.sha;

  // 3. Partition: unchanged entries carry their edges forward WITHOUT a fetch;
  // changed/added entries need a blob fetch. Progress `total` is the to-fetch
  // count (a fetch = one GitHub blob round-trip); unchanged entries excluded.
  const toFetch = mdEntries.filter((entry) => !isUnchanged(entry));
  const fetchTotal = toFetch.length;
  let fetched = 0;
  args.onProgress?.(0, fetchTotal);

  // 4. Fetch + scan the changed/added blobs through a BOUNDED WORKER POOL
  // instead of a serial await loop — a cold large-vault build (23-street: 866 md
  // files) drops from the serial ~218s to ~30s at concurrency 8. Same shared-
  // cursor pool shape as jobs/auto-detect.ts (no new deps): `concurrency`
  // workers pull the next index off `cursor` until `toFetch` is drained.
  //
  // Results land in a path-keyed map; `forward`/`entry_sha` are assembled below
  // in mdEntries (tree) order, so their insertion order is INDEPENDENT of fetch-
  // completion order. This keeps applyOversizedGuard's greedy truncation (which
  // walks Object.entries insertion order) deterministic under concurrency.
  //
  // Progress: `fetched` increments as each fetch SETTLES (in `finally`), so the
  // bar climbs monotonically and always reaches (total,total) — the increment +
  // onProgress run synchronously together, so each worker reports a distinct value.
  //
  // Error isolation: a per-file failure is caught + skipped — the file is left
  // out of `scanned` so it is omitted from the result below (its sha is never
  // recorded), and the NEXT incremental build re-attempts it. One bad blob never
  // nukes an 866-file build. BUT if EVERY attempted fetch fails (systemic: token
  // expiry / rate-limit death), we throw — ensureIndexFresh then keeps the stale
  // index rather than overwriting it with a near-empty rebuild.
  const scanned = new Map<string, string[]>();
  let failed = 0;
  let cursor = 0;
  async function worker(): Promise<void> {
    while (cursor < toFetch.length) {
      const entry = toFetch[cursor++];
      try {
        const content = await args.fetchFile(entry.path);
        scanned.set(entry.path, scanContent(content, basenameIndex));
      } catch {
        failed += 1;
      } finally {
        fetched += 1;
        args.onProgress?.(fetched, fetchTotal);
      }
    }
  }
  const workerCount = Math.min(concurrency, toFetch.length);
  await Promise.all(Array.from({ length: workerCount }, () => worker()));

  if (fetchTotal > 0 && failed === fetchTotal) {
    // Every fetch failed → systemic. Throw so the caller (ensureIndexFresh)
    // preserves the prior index instead of persisting an empty rebuild.
    throw new Error(`wikilink index build: all ${failed} blob fetch(es) failed`);
  }

  // 5. Assemble forward + entry_sha in tree order (deterministic insertion).
  // Unchanged → carry the prior edges + sha forward. Changed/added → record only
  // if the fetch succeeded; a skipped (failed) file is omitted from both maps so
  // its sha is not recorded and it re-fetches on the next incremental build.
  const forward: Record<string, string[]> = {};
  const entry_sha: Record<string, string> = {};
  for (const entry of mdEntries) {
    if (isUnchanged(entry)) {
      entry_sha[entry.path] = entry.sha;
      // Carry forward the prior edges unchanged (may be absent if the file had
      // no links — then it simply has no forward key, which is correct).
      const carried = prev!.forward[entry.path];
      if (carried !== undefined) forward[entry.path] = carried;
      continue;
    }
    const targets = scanned.get(entry.path);
    if (targets === undefined) continue; // fetch failed → omit → retried next build
    entry_sha[entry.path] = entry.sha;
    if (targets.length > 0) forward[entry.path] = targets;
  }

  // 6. Deleted source entries are dropped automatically: only current mdEntries
  // are iterated, so any prev source absent from the tree never lands in
  // forward or entry_sha. A carried-forward edge may still TARGET a deleted
  // file by its old resolved path though; re-key any such edge to the raw
  // basename so the now-missing concrete path does not surface as a backlink
  // target. (A target that is still a live .md path, or was always an
  // unresolved raw name, is left untouched.)
  const liveMdPaths = new Set(mdEntries.map((e) => e.path));
  for (const [source, targets] of Object.entries(forward)) {
    let mutated = false;
    const remapped = targets.map((t) => {
      // Looks like a concrete .md path (has the .md suffix) but is no longer in
      // the tree → it was deleted; re-key to the bare basename (unresolved).
      if (t.toLowerCase().endsWith('.md') && !liveMdPaths.has(t)) {
        mutated = true;
        return t.split('/').pop()!.replace(/\.md$/i, '');
      }
      return t;
    });
    if (mutated) forward[source] = Array.from(new Set(remapped));
  }

  // 7. Oversized guard (OPEN-4): if the serialized maps exceed the threshold,
  // truncate to the entries that fit and flag oversized. Also produces the final
  // reverse map (via invert). Never throws.
  const { forward: fwdFinal, reverse: revFinal, oversized } = applyOversizedGuard(
    forward,
    threshold,
  );

  return {
    forward: fwdFinal,
    reverse: revFinal,
    entry_sha,
    source_sha: tree.sha,
    oversized,
  };
}

/**
 * Keep forward entries (in insertion order) until the running serialized size
 * of forward+reverse would exceed `threshold`. Rebuilds reverse from the kept
 * subset so the two maps stay consistent. Returns `oversized:true` when any
 * truncation occurred.
 */
function applyOversizedGuard(
  forward: Record<string, string[]>,
  threshold: number,
): { forward: Record<string, string[]>; reverse: Record<string, string[]>; oversized: boolean } {
  const fullSize =
    JSON.stringify(forward).length + JSON.stringify(invert(forward)).length;
  if (fullSize <= threshold) {
    return { forward, reverse: invert(forward), oversized: false };
  }

  // Truncate: greedily keep forward entries until the estimated size crosses
  // the threshold. We re-estimate cheaply by accumulating the serialized
  // length of each kept [source, targets] pair (doubled to roughly account
  // for the reverse map's mirror of the same edges).
  const keptForward: Record<string, string[]> = {};
  let running = 2; // "{}" baseline
  for (const [source, targets] of Object.entries(forward)) {
    const pairBytes = JSON.stringify({ [source]: targets }).length;
    if (running + pairBytes * 2 > threshold) break;
    keptForward[source] = targets;
    running += pairBytes * 2;
  }
  return { forward: keptForward, reverse: invert(keptForward), oversized: true };
}

/** Invert a forward map into a reverse map (dedup sources per target). */
function invert(forward: Record<string, string[]>): Record<string, string[]> {
  const reverse: Record<string, string[]> = {};
  for (const [source, targets] of Object.entries(forward)) {
    for (const target of targets) {
      const arr = reverse[target] ?? (reverse[target] = []);
      if (!arr.includes(source)) arr.push(source);
    }
  }
  return reverse;
}
