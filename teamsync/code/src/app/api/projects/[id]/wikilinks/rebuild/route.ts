/**
 * POST /api/projects/[id]/wikilinks/rebuild — Phase 19 (PC-06 WIKI-05),
 * Plan 19-03. Forces a full rebuild of the per-repo `WikilinkIndex`.
 *
 * `ensureIndexFresh` has no force parameter (it short-circuits on a sha match
 * and otherwise does an INCREMENTAL build using the prior doc). To force a clean
 * FULL rebuild on demand, we delete the existing index doc first so the
 * subsequent `ensureIndexFresh` sees no `prevIndex` and rebuilds from scratch
 * (per 19-02 contract: no prior doc → full build).
 *
 * Flow:
 *   1. `validateProjectAndRepo` (v2-mode + token + repo-access; T-19-09).
 *   2. fetch tree (the closures are withFreshToken-wrapped; LM8 / LM-LIBGATE).
 *   3. delete the prior WikilinkIndex doc → `ensureIndexFresh` (full rebuild).
 *   4. emit `wikilink_index_built` audit (+ `wikilink_index_oversized` when the
 *      guard trips). Return `{ rebuilt, source_sha, file_count }`.
 *
 * T-19-10 (DoS): withAuth-gated (no anonymous trigger); blob reads ride the
 * Phase 11 cache; the oversized guard bounds the stored doc.
 *
 * Returns: `{ rebuilt: true, source_sha, file_count }` (file_count = `.md`
 *   entries scanned, excluding `.obsidian/`).
 *
 * Error paths: 401, 403, 404, 412, 429, 500.
 */

import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth';
import mongoose from 'mongoose';
import WikilinkIndex from '@/models/WikilinkIndex';
import { connectDB } from '@/lib/db';
import { ensureIndexFresh } from '@/lib/wikilink/index-cache';
import {
  beginWikilinkBuild,
  reportWikilinkBuild,
  endWikilinkBuild,
} from '@/lib/wikilink/build-progress';
import { recordAudit } from '@/lib/audit';
import { rateLimitResponse } from '@/lib/rate-limit';
import {
  validateProjectAndRepo,
  makeWikilinkClosures,
  mapWikilinkError,
} from '../_shared';

/** `.obsidian/` is never scanned (WIKI-08). */
function isObsidian(path: string): boolean {
  return path.split('/').includes('.obsidian');
}

export const POST = withAuth(async (_req, ctx, user) => {
  const guard = await validateProjectAndRepo(ctx, user);
  if (!guard.ok) return guard.error;
  const { repo } = guard;

  // Per account: a rebuild drops the index and re-reads every markdown file.
  const limited = await rateLimitResponse('wikilinkRebuild', user._id);
  if (limited) return limited;

  const { owner, name, default_branch: ref } = repo;
  const account_id = user._id as mongoose.Types.ObjectId;
  const { fetchTree, fetchFile } = makeWikilinkClosures(user, repo);

  // Surface this forced rebuild on the shared build-progress store so the REPO
  // tab's progress bar reflects a manual rebuild the same way it does the
  // background page-view build. `tracked` is false only if a background build
  // is already mid-flight for this repo+ref (it then owns the store) — the
  // rebuild still runs, it just doesn't clobber the in-flight progress.
  const tracked = beginWikilinkBuild(owner, name, ref);

  try {
    const tree = await fetchTree();
    const file_count = tree.entries.filter(
      (e) => e.type === 'blob' && /\.md$/i.test(e.path) && !isObsidian(e.path),
    ).length;

    // Force a FULL rebuild: drop the prior doc so ensureIndexFresh sees no
    // prevIndex and rebuilds from scratch (19-02 contract).
    await connectDB();
    await WikilinkIndex.deleteOne({ repo_owner: owner, repo_name: name, ref });

    const fresh = await ensureIndexFresh({
      owner,
      name,
      ref,
      currentSha: tree.sha,
      fetchTree: () => Promise.resolve(tree),
      fetchFile,
      onProgress: tracked
        ? (done, total) => reportWikilinkBuild(owner, name, ref, done, total)
        : undefined,
    });
    if (tracked) endWikilinkBuild(owner, name, ref, 'done');

    // recordAudit never throws (D-NEW-7).
    await recordAudit({
      account_id,
      action: 'wikilink_index_built',
      repo: { owner, name },
      sha: tree.sha,
      success: true,
    });
    if (fresh?.oversized) {
      await recordAudit({
        account_id,
        action: 'wikilink_index_oversized',
        repo: { owner, name },
        success: true,
      });
    }

    return NextResponse.json({
      rebuilt: true,
      source_sha: tree.sha,
      file_count,
    });
  } catch (err) {
    if (tracked) endWikilinkBuild(owner, name, ref, 'error');
    return mapWikilinkError(err);
  }
});
