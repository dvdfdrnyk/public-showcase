/**
 * GET /api/projects/[id]/wikilinks/backlinks?path=<repo-relative-md-path> —
 * Phase 19 (PC-06 WIKI-04/05), Plan 19-03.
 *
 * Returns the reverse-link edges ("which `.md` files link TO this path") from
 * the per-repo `WikilinkIndex`, after ensuring the index is fresh against the
 * current tree sha.
 *
 * Flow:
 *   1. `validateProjectAndRepo` (v2-mode + token + repo-access; T-19-09).
 *   2. parse + path-traversal-guard `?path=` (T-19-08).
 *   3. `makeWikilinkClosures` → withFreshToken(getOrFetch*) (LM8 / LM-LIBGATE).
 *   4. `ensureIndexFresh` (sha-validated, best-effort; reuses the just-fetched
 *      tree so we don't double-fetch). Emits `wikilink_index_oversized` when the
 *      builder flags `oversized: true` (OPEN-4 / T-19-10 guard telemetry).
 *   5. `getBacklinks` → `{ backlinks: [{source_path}], source_sha }`.
 *
 * Returns:
 *   - `backlinks`: `{ source_path }[]` — the source files linking to `?path=`.
 *   - `source_sha`: the tree sha the index was (re)built/validated against.
 *
 * Error paths: 400 (missing/invalid path), 401 (no token | session_expired),
 *   403 (no repo access), 404 (project not found | GitHub not-found),
 *   412 (not v2 mode), 429 (rate-limited), 500 (unexpected).
 */

import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth';
import mongoose from 'mongoose';
import { ensureIndexFresh, getBacklinks } from '@/lib/wikilink/index-cache';
import { recordAudit } from '@/lib/audit';
import {
  validateProjectAndRepo,
  makeWikilinkClosures,
  validatePathParam,
  mapWikilinkError,
} from '../_shared';
import { isDemoMode } from '@/lib/demo';
import { demoBacklinks, demoWikilinkIndex } from '@/lib/demo-github';
import { isSafeRepoPath } from '@/lib/github/repo-name';

export const GET = withAuth(async (req, ctx, user) => {
  const guard = await validateProjectAndRepo(ctx, user);
  if (!guard.ok) return guard.error;
  const { repo } = guard;

  const url = new URL(req.url);
  const path = url.searchParams.get('path');
  if (!path) {
    return NextResponse.json({ error: 'missing_path' }, { status: 400 });
  }
  // A repo path (lib/github/repo-name.ts): relative, no dot segments,
  // backslashes or control characters, at most TEXT.repoPath characters.
  if (!validatePathParam(path) || !isSafeRepoPath(path)) {
    return NextResponse.json({ error: 'invalid_path' }, { status: 400 });
  }

  const { owner, name, default_branch: ref } = repo;
  // The demo copy: the snapshot's index, built once per process (lib/demo-github.ts).
  if (isDemoMode()) {
    const index = await demoWikilinkIndex(owner, name);
    const backlinks = await demoBacklinks(owner, name, path);
    return NextResponse.json({ backlinks: backlinks.map((source_path) => ({ source_path })), source_sha: index.source_sha });
  }
  const account_id = user._id as mongoose.Types.ObjectId;
  const { fetchTree, fetchFile } = makeWikilinkClosures(user, repo);

  try {
    // Fetch the tree once; reuse it inside ensureIndexFresh to avoid a redundant
    // getOrFetchTree round-trip (the cache layer would de-dup, but resolving the
    // already-fetched tree is strictly cheaper and the source_sha we return must
    // match the tree we validated against).
    const tree = await fetchTree();

    const fresh = await ensureIndexFresh({
      owner,
      name,
      ref,
      currentSha: tree.sha,
      fetchTree: () => Promise.resolve(tree),
      fetchFile,
    });

    if (fresh?.oversized) {
      // recordAudit never throws (D-NEW-7) — telemetry for the OPEN-4 guard.
      await recordAudit({
        account_id,
        action: 'wikilink_index_oversized',
        repo: { owner, name },
        success: true,
      });
    }

    const backlinks = await getBacklinks({ owner, name, ref, path });
    return NextResponse.json({
      backlinks: backlinks.map((source_path) => ({ source_path })),
      source_sha: tree.sha,
    });
  } catch (err) {
    return mapWikilinkError(err);
  }
});
