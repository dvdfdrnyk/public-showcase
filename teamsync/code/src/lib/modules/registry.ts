/**
 * Phase 18 (PC-04) module registry — first-party curated modules + paste-URL
 * manifest resolution.
 *
 * **First-party curated (MODULE-09 / OD-1):** the two first-party modules
 * (Guides + Resources) ship as content modules whose canonical content lives in
 * the single `example-org/teamsync-modules` repo under the `guides/` and
 * `resources/` sub-folders (OD-1 confirmed single-repo). Both are read-only
 * (`permissions: ['read.repos']`) so their non-sensitive scope auto-grants for
 * first-party installs (`autoGrantable` in scopes.ts).
 *
 * Each embedded manifest is shaped to round-trip cleanly through
 * `parseManifest` (registry.test.ts Test 2 guards against a typo'd curated
 * manifest by re-serializing + re-parsing each one).
 *
 * **Paste-URL resolution (T-18-06):** `resolvePasteUrlManifest` fetches a
 * third-party repo's `module.yml` via the GitHub Contents API and routes the
 * decoded bytes through `parseManifest` — the SAME path-traversal + schema
 * guards (from 18-01) that protect first-party manifests. Every GitHub call is
 * wrapped in `withFreshToken` (LM8) and constructed via `makeGitHubClient`
 * (never a bare Octokit).
 */

import { encryptToken } from '@/lib/encryption';
import { withFreshToken } from '@/lib/github-app';
import { makeGitHubClient } from '@/lib/github/client';
import { parseManifest, type ModuleManifest } from '@/lib/modules/manifest';
import type { AccountDocument } from '@/models/Account';

/** The canonical first-party content repo (OD-1 single-repo). */
export const CANONICAL_MODULE_REPO = 'example-org/teamsync-modules';

/** A curated first-party module descriptor. */
export interface FirstPartyModule {
  id: string;
  manifest: ModuleManifest;
  first_party: true;
}

/**
 * The Guides + Resources first-party modules. Both point at the canonical
 * single repo's `guides/` and `resources/` sub-folders and request only the
 * non-sensitive `read.repos` scope (auto-grantable for first-party).
 */
export const FIRST_PARTY_MODULES: readonly FirstPartyModule[] = [
  {
    id: 'org.example.guides',
    first_party: true,
    manifest: {
      id: 'org.example.guides',
      version: '1.0.0',
      name: 'Guides',
      description: 'Team guides and how-tos.',
      module_type: 'content',
      content_source: { repo: CANONICAL_MODULE_REPO, path: 'guides' },
      entry_point: 'index.md',
      permissions: ['read.repos'],
      update_channel: 'stable',
      navbar: { label: 'Guides', position: 'top' },
    },
  },
  {
    id: 'org.example.resources',
    first_party: true,
    manifest: {
      id: 'org.example.resources',
      version: '1.0.0',
      name: 'Resources',
      description: 'Shared team resources.',
      module_type: 'content',
      content_source: { repo: CANONICAL_MODULE_REPO, path: 'resources' },
      entry_point: 'index.md',
      permissions: ['read.repos'],
      update_channel: 'stable',
      navbar: { label: 'Resources', position: 'top' },
    },
  },
] as const;

/**
 * Fetch a third-party repo's `module.yml` (paste-URL install) and parse it
 * through `parseManifest`.
 *
 * Mirrors the `lib/inbox/notifications.ts` LM8 shape: the GitHub call is
 * constructed via `makeGitHubClient` INSIDE `withFreshToken`. The decoded
 * manifest is validated by `parseManifest` (path-traversal + schema guards from
 * 18-01 — T-18-06), so a malicious or malformed paste-URL manifest returns
 * `{ manifest: null, errors }` rather than installing.
 *
 * @param path  manifest path within the repo; defaults to `module.yml`.
 */
export async function resolvePasteUrlManifest(args: {
  account: AccountDocument;
  owner: string;
  name: string;
  path?: string;
}): Promise<{ manifest: ModuleManifest | null; errors: string[] }> {
  const path = args.path ?? 'module.yml';
  const res = await withFreshToken(args.account, async (accessToken) => {
    const octokit = makeGitHubClient(encryptToken(accessToken));
    return octokit.request('GET /repos/{owner}/{repo}/contents/{path}', {
      owner: args.owner,
      repo: args.name,
      path,
    });
  });

  const data = res.data as unknown;
  if (Array.isArray(data) || !data || typeof data !== 'object') {
    return { manifest: null, errors: [`No module.yml file found at ${args.owner}/${args.name}/${path}`] };
  }
  const file = data as { content?: string; encoding?: string; type?: string };
  if (file.type !== 'file' || typeof file.content !== 'string') {
    return { manifest: null, errors: [`Contents API did not return a file for ${path}`] };
  }
  const raw = Buffer.from(file.content, (file.encoding as BufferEncoding) ?? 'base64').toString('utf8');
  return parseManifest(raw);
}
