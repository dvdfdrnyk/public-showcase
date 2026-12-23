/**
 * Wikilink read-through index cache — Phase 19 (PC-06 WIKI-05), Plan 19-02 Task 2.
 *
 * `ensureIndexFresh` is the freshness entry point the 19-03 read path calls. It
 * compares the stored `source_sha` against the current tree sha:
 *   - equal  → no-op (cheap short-circuit; T-19-06)
 *   - differ → incremental `buildIndex` (with the existing doc as `prevIndex`)
 *     then upsert.
 *
 * BEST-EFFORT (RESEARCH Pitfall 6 / T-19-06): the build + upsert are wrapped in
 * try/catch. On any failure this resolves to the stale doc summary (or null) —
 * it NEVER rejects, so a wikilink build error can never break `/structure`.
 *
 * DEPENDENCY-INJECTED (LM8 / LM-LIBGATE): the injected `fetchTree`/`fetchFile`
 * closures carry the GitHub fetch capability (the route wires
 * `getOrFetchTree`/`getOrFetchBlob` already wrapped in `withFreshToken`). This
 * module imports ONLY `buildIndex`, the `WikilinkIndex` model, and `connectDB`
 * — no Octokit.
 */

import { connectDB } from '@/lib/db';
import WikilinkIndex from '@/models/WikilinkIndex';
import { buildIndex } from './index-builder';

export interface EnsureIndexFreshArgs {
  owner: string;
  name: string;
  ref: string;
  /** The current tree sha to compare against the stored `source_sha`. */
  currentSha: string;
  /** Injected — route supplies withFreshToken(getOrFetchTree). */
  fetchTree: () => Promise<{ sha: string; entries: { path: string; sha: string; type: 'blob' | 'tree' }[] }>;
  /** Injected — route supplies withFreshToken(getOrFetchBlob). */
  fetchFile: (path: string) => Promise<string>;
  /** Optional progress callback (done, total) forwarded to buildIndex. */
  onProgress?: (done: number, total: number) => void;
}

/** Summary the caller (19-03) uses to decide on the oversized audit emission. */
export interface EnsureIndexFreshResult {
  source_sha: string;
  oversized: boolean;
}

/**
 * Ensure the wikilink index for `{owner, name, ref}` is fresh vs `currentSha`.
 *
 * Returns `{source_sha, oversized}` on success/no-op; returns the stale summary
 * (or null when no doc exists) if the rebuild fails. Never throws.
 */
export async function ensureIndexFresh(
  args: EnsureIndexFreshArgs,
): Promise<EnsureIndexFreshResult | null> {
  const key = { repo_owner: args.owner, repo_name: args.name, ref: args.ref };

  try {
    await connectDB();
    const doc = await WikilinkIndex.findOne(key).lean();

    // No-op short-circuit — stored sha matches current tree sha.
    if (doc && doc.source_sha === args.currentSha) {
      return { source_sha: doc.source_sha, oversized: doc.oversized ?? false };
    }

    // Build (incremental when a prior doc exists, full otherwise) + upsert.
    const built = await buildIndex({
      fetchTree: args.fetchTree,
      fetchFile: args.fetchFile,
      prevIndex: doc ?? undefined,
      onProgress: args.onProgress,
    });

    await WikilinkIndex.findOneAndUpdate(
      key,
      {
        $set: {
          ...key,
          source_sha: built.source_sha,
          built_at: new Date(),
          forward: built.forward,
          reverse: built.reverse,
          entry_sha: built.entry_sha,
          oversized: built.oversized,
        },
      },
      { upsert: true },
    );

    return { source_sha: built.source_sha, oversized: built.oversized };
  } catch {
    // Best-effort (Pitfall 6) — never throw into the read path. Return the
    // stale summary if we can read it; otherwise null.
    try {
      const stale = await WikilinkIndex.findOne(key).lean();
      return stale
        ? { source_sha: stale.source_sha, oversized: stale.oversized ?? false }
        : null;
    } catch {
      return null;
    }
  }
}

/**
 * Read the backlinks (reverse edges) for `path` from the stored index. Returns
 * `[]` when no doc exists or the path has no backlinks. Read-only — does not
 * trigger a build.
 */
export async function getBacklinks(args: {
  owner: string;
  name: string;
  ref: string;
  path: string;
}): Promise<string[]> {
  await connectDB();
  const doc = await WikilinkIndex.findOne({
    repo_owner: args.owner,
    repo_name: args.name,
    ref: args.ref,
  }).lean();
  // Own keys only: a path such as `constructor` must not resolve to a prototype member.
  const reverse = doc?.reverse as Record<string, string[]> | undefined;
  return reverse && Object.hasOwn(reverse, args.path) && Array.isArray(reverse[args.path])
    ? reverse[args.path]
    : [];
}
