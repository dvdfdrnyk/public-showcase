/**
 * GET /api/projects/[id]/changelog — live re-pull of the project's committed
 * `.teamsync/changelog/` buckets, powering the CHANGELOGS-tab Refresh button
 * (v2.0.6). This is the "refresh": it re-runs the SAME LOCAL-first → GitHub-
 * fallback resolution the `/projects/[id]` Server Component does on render, so
 * the tab can pull newly-committed buckets without a full page reload.
 *
 * Resolution order (identical to page.tsx):
 *   1. LOCAL (fast, no network): walk the project's git/local paths; the first
 *      checkout with a `.teamsync/changelog/` dir wins (`readAllChangelogs` is a
 *      no-op on a path without it).
 *   2. GITHUB (only when local yields nothing AND the project has a linked
 *      repo): `readGitHubChangelogs` lists the dir LIVE over the Contents API
 *      and etag-revalidates each blob — so a refresh returns current content.
 *
 * The `[id]` segment is an id-OR-slug (the canonical `/projects/<slug>` URL, or
 * the raw `_id`), so the project is loaded via `resolveProjectByIdOrSlug` — the
 * exact resolver the page's `getProject` uses — rather than a bare `findById`
 * that would `CastError` on a slug and silently degrade every refresh to empty.
 *
 * ALWAYS returns `{ changelogs }`; degrades to `{ changelogs: [] }` on any
 * resolution error (mirrors both readers, which never throw). 404 only when the
 * project itself doesn't resolve. `Cache-Control: no-store` guarantees a click
 * re-pulls rather than replaying a cached response.
 */

import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import { resolveProjectByIdOrSlug } from '@/lib/projects';
import {
  readAllChangelogs,
  type ChangelogEntry,
} from '@/jobs/utils/changelog-ingest';
import { readGitHubChangelogs } from '@/lib/github/changelog';
import type { AccountDocument } from '@/models/Account';
import { isDemoMode } from '@/lib/demo';
import { demoChangelogs } from '@/lib/demo-github';

const NO_STORE = { 'Cache-Control': 'no-store' } as const;

export const GET = withAuth(async (_req, ctx, user) => {
  await connectDB();
  const { id } = await ctx.params;

  const project = await resolveProjectByIdOrSlug(id);
  if (!project) {
    return NextResponse.json(
      { error: 'not_found', changelogs: [] },
      { status: 404, headers: NO_STORE },
    );
  }

  // Demo mode: the fictional projects have no checkout or repo; their
  // changelogs come from the demo fixtures.
  if (isDemoMode()) {
    return NextResponse.json(
      { changelogs: project.github_repos?.[0] ? await demoChangelogs(project.github_repos[0].owner, project.github_repos[0].name) : [] },
      { headers: NO_STORE },
    );
  }

  let changelogs: ChangelogEntry[] = [];
  try {
    // 1. LOCAL — first git/local checkout that has changelog buckets.
    for (const pathEntry of project.paths ?? []) {
      if (pathEntry.type !== 'git' && pathEntry.type !== 'local') continue;
      const all = readAllChangelogs(pathEntry.path);
      if (all.length > 0) {
        changelogs = all;
        break;
      }
    }
    // 2. GITHUB fallback — only when local yielded nothing and a repo is linked.
    if (changelogs.length === 0 && project.github_repos?.[0]) {
      const { owner, name, default_branch } = project.github_repos[0];
      changelogs = await readGitHubChangelogs({
        owner,
        name,
        ref: default_branch,
        user: user as AccountDocument,
      });
    }
  } catch {
    // Both readers are total, but guard defensively so a refresh never 500s —
    // it degrades to the empty state exactly like the page render would.
    changelogs = [];
  }

  return NextResponse.json({ changelogs }, { headers: NO_STORE });
});
