/**
 * GET /api/modules/[moduleId]/content — fetch a content module's canonical
 * sub-folder for the calling account.
 *
 * Account-scoped (`withAuth`), 304-aware, lib-gate only. The actual GitHub
 * Contents fetch lives in `fetchModuleContent` (18-02), which wraps
 * `withFreshToken` + `makeGitHubClient` — this route NEVER constructs Octokit
 * (LM8 / T-18-12).
 *
 * The route is the server-side mirror of the ModuleHost scope-check boundary
 * (host.ts). Before any content read it enforces:
 *   1. the module is INSTALLED + ENABLED for this account (else 403
 *      `module_not_enabled`), and
 *   2. the install has granted the read scope `read.repos` (else 403
 *      `scope_denied` — T-18-11: content cannot be read without the grant).
 *
 * Only after both gates pass does it resolve the module's `content_source`:
 *   - first-party installs → from `FIRST_PARTY_MODULES` (the curated manifest),
 *   - paste-URL installs   → by re-resolving the stored `source_url` manifest
 *     via the registry lib-gate (ModuleInstall does not persist content_source).
 *
 * Response: `{ source, items, rate_limit }` where `source ∈
 * fresh|cache_hit|cache_304`. A `?refresh=1` query forces re-validation
 * (still 304-aware). A `module_content_fetched` audit row is emitted only on a
 * `fresh` fetch (cache hits / 304s cost no rate-limit budget and would be
 * audit noise).
 */

import { publicErrorDetail } from '@/lib/http-errors';
import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth';
import { getInstalls } from '@/lib/modules/install';
import {
  FIRST_PARTY_MODULES,
  resolvePasteUrlManifest,
} from '@/lib/modules/registry';
import { fetchModuleContent } from '@/lib/modules/content';
import { parseOwnerRepo, isValidGitHubOwner, isValidGitHubRepoName, isSafeRepoPath } from '@/lib/github/repo-name';
import { recordAudit } from '@/lib/audit';
import { MODULE_ID_PATTERN } from '@/lib/modules/manifest';
import { TEXT } from '@/lib/limits';
import type mongoose from 'mongoose';

/** The read scope a content module must hold to fetch repo content. */
const READ_CONTENT_SCOPE = 'read.repos';

/** Split `owner/name` (the manifest content_source.repo) into its parts. */
function splitRepo(repo: string): { owner: string; name: string } | null {
  return parseOwnerRepo(repo);
}

/**
 * Parse owner/name(+optional path) from a stored paste-URL `source_url`.
 * Mirrors the install-route parser so a paste-URL install can re-resolve its
 * manifest to recover `content_source`.
 */
function parseSourceUrl(
  raw: string,
): { owner: string; name: string; path?: string } | null {
  let s = raw.trim();
  const ghMatch = s.match(/^(?:https?:\/\/)?(?:www\.)?github\.com\/(.+)$/i);
  if (ghMatch) s = ghMatch[1];
  s = s.replace(/\/(?:blob|tree)\/[^/]+\//, '/');
  const parts = s.split('/').filter(Boolean);
  if (parts.length < 2) return null;
  const [owner, name, ...rest] = parts;
  const path = rest.length > 0 ? rest.join('/') : undefined;
  if (!isValidGitHubOwner(owner) || !isValidGitHubRepoName(name)) return null;
  if (path !== undefined && !isSafeRepoPath(path)) return null;
  return { owner, name, path };
}

export const GET = withAuth(async (req, ctx, user) => {
  const { moduleId } = await ctx.params;
  if (!moduleId) {
    return NextResponse.json({ error: 'module_id_required' }, { status: 400 });
  }
  // A module id is a namespaced slug; anything else names no install.
  if (moduleId.length > TEXT.moduleId || !MODULE_ID_PATTERN.test(moduleId)) {
    return NextResponse.json({ error: 'module_not_found' }, { status: 404 });
  }

  // Gate 1: installed + enabled for this account (account-scoped).
  const installs = await getInstalls(user);
  const target = installs.find((m) => m.module_id === moduleId);
  if (!target) {
    return NextResponse.json({ error: 'module_not_found' }, { status: 404 });
  }
  if (!target.enabled) {
    return NextResponse.json({ error: 'module_not_enabled' }, { status: 403 });
  }

  // Gate 2: read-scope grant (T-18-11). Server-side mirror of host.ts.
  if (!target.granted_scopes.includes(READ_CONTENT_SCOPE)) {
    return NextResponse.json({ error: 'scope_denied' }, { status: 403 });
  }

  // Resolve content_source { repo, path } for this install.
  let contentSource: { repo: string; path: string } | null = null;
  if (target.first_party) {
    const fp = FIRST_PARTY_MODULES.find((m) => m.id === moduleId);
    contentSource = fp ? fp.manifest.content_source : null;
  } else if (target.source_url) {
    const loc = parseSourceUrl(target.source_url);
    if (loc) {
      try {
        const resolved = await resolvePasteUrlManifest({
          account: user,
          owner: loc.owner,
          name: loc.name,
          path: loc.path,
        });
        contentSource = resolved.manifest?.content_source ?? null;
      } catch (err) {
        const e = err as Error;
        if (e.message?.includes('GitHub OAuth refresh failed')) {
          return NextResponse.json({ error: 'session_expired' }, { status: 401 });
        }
        return NextResponse.json(
          { error: 'manifest_fetch_failed', detail: publicErrorDetail(e, '/api/modules/[moduleId]/content') },
          { status: 502 },
        );
      }
    }
  }

  if (!contentSource) {
    return NextResponse.json({ error: 'content_source_unresolved' }, { status: 404 });
  }

  const repo = splitRepo(contentSource.repo);
  if (!repo) {
    return NextResponse.json({ error: 'content_source_invalid' }, { status: 422 });
  }

  const force = new URL(req.url).searchParams.get('refresh') === '1';

  try {
    const result = await fetchModuleContent({
      account: user,
      owner: repo.owner,
      name: repo.name,
      path: contentSource.path,
      force,
    });

    // Audit only the live fetch — cache hits / 304s are not state changes.
    if (result.source === 'fresh') {
      await recordAudit({
        account_id: user._id as mongoose.Types.ObjectId,
        action: 'module_content_fetched',
        success: true,
        module_id: moduleId,
      });
    }

    return NextResponse.json(
      { source: result.source, items: result.items, rate_limit: result.rate_limit },
      { status: 200 },
    );
  } catch (err) {
    const e = err as Error;
    if (e.message?.includes('GitHub OAuth refresh failed')) {
      return NextResponse.json({ error: 'session_expired' }, { status: 401 });
    }
    if (e.name === 'ForbiddenError') {
      return NextResponse.json({ error: 'no_repo_access' }, { status: 403 });
    }
    if (e.name === 'NotFoundError') {
      return NextResponse.json({ error: 'content_not_found' }, { status: 404 });
    }
    return NextResponse.json({ error: 'content_fetch_failed', detail: publicErrorDetail(e, '/api/modules/[moduleId]/content') }, { status: 500 });
  }
});
