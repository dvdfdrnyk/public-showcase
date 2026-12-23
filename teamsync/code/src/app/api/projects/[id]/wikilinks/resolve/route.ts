/**
 * GET /api/projects/[id]/wikilinks/resolve?target=<wikilink-target> —
 * Phase 19 (PC-06 WIKI-02), Plan 19-03.
 *
 * Resolves a bare `[[target]]` (or `[[docs/target]]`, `[[target#heading]]`)
 * against the current repo tree's `.md` basename index (Obsidian filename-match,
 * OQ-15). This is a live tree lookup (not the stored index) so a freshly-added
 * file resolves immediately.
 *
 * Flow:
 *   1. `validateProjectAndRepo` (v2-mode + token + repo-access; T-19-09).
 *   2. parse + path-traversal-guard `?target=` (T-19-08).
 *   3. fetch tree → build the basename index over the live `.md` paths
 *      (excluding any `.obsidian/` segment — WIKI-08).
 *   4. `resolveWikilink` → `{ kind, path?|paths? }`.
 *
 * Returns the `WikilinkResolution` directly:
 *   - `{ kind: 'resolved', path }`
 *   - `{ kind: 'unresolved' }`
 *   - `{ kind: 'ambiguous', paths }`
 *
 * Error paths: 400 (missing/invalid target), 401, 403, 404, 412, 429, 500.
 */

import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth';
import { buildBasenameIndex, resolveWikilink } from '@/lib/wikilink/resolve';
import {
  validateProjectAndRepo,
  makeWikilinkClosures,
  validateTargetParam,
  mapWikilinkError,
} from '../_shared';

/** `.obsidian/` is never resolvable content (WIKI-08). */
function isObsidian(path: string): boolean {
  return path.split('/').includes('.obsidian');
}

export const GET = withAuth(async (req, ctx, user) => {
  const guard = await validateProjectAndRepo(ctx, user);
  if (!guard.ok) return guard.error;
  const { repo } = guard;

  const url = new URL(req.url);
  const target = url.searchParams.get('target');
  if (!target) {
    return NextResponse.json({ error: 'missing_target' }, { status: 400 });
  }
  if (!validateTargetParam(target)) {
    return NextResponse.json({ error: 'invalid_target' }, { status: 400 });
  }

  const { fetchTree } = makeWikilinkClosures(user, repo);

  try {
    const tree = await fetchTree();
    const mdPaths = tree.entries
      .filter((e) => e.type === 'blob' && /\.md$/i.test(e.path) && !isObsidian(e.path))
      .map((e) => e.path);
    const idx = buildBasenameIndex(mdPaths);
    const resolution = resolveWikilink(target, idx);
    return NextResponse.json(resolution);
  } catch (err) {
    return mapWikilinkError(err);
  }
});
