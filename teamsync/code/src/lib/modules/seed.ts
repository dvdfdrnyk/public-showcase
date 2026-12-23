/**
 * Phase 18 (PC-04) Plan 18-05 — one-time canonical-repo seed (CONTEXT C-29 /
 * MODULE-10 / OD-6).
 *
 * `seedModulesRepo` initializes the EMPTY `example-org/teamsync-modules` repo with
 * a first commit, then scaffolds the `guides/` + `resources/` sub-folders that
 * the two first-party content modules (registry.ts) point at.
 *
 * **Pitfall 5 — empty-repo first commit ordering:** an empty repo has NO default
 * branch yet, so the Contents API needs a FIRST file create to materialize
 * `main`. We therefore PUT `README.md` FIRST (no `sha`), which creates the
 * default branch, and only THEN create the sub-folder files. Reversing this
 * order 404s because the branch doesn't exist.
 *
 * **App identity (OD-5):** every write goes through the installation Octokit
 * (`getInstallationOctokit`) so seed commits are bot-attributed (LM8 — never a
 * bare `new Octokit(...)`).
 *
 * **Idempotent:** re-running is safe. If a file already exists, the Contents API
 * create returns 422 ("sha wasn't supplied") — we treat that as "already
 * present" and skip it rather than failing the whole seed.
 *
 * **OD-6 — minimal placeholder content:** the seeded `module.yml` for each
 * sub-folder is shaped to round-trip cleanly through `parseManifest` (it mirrors
 * the registry's first-party manifests). Real content authoring is a 23 Street
 * operational follow-up.
 */

import YAML from 'yaml';
import { getInstallationOctokit } from '@/lib/github-app';
import { CANONICAL_MODULE_REPO } from '@/lib/modules/registry';
import { parseManifest, type ModuleManifest } from '@/lib/modules/manifest';
import type { AccountDocument } from '@/models/Account';

const [CANONICAL_OWNER, CANONICAL_NAME] = CANONICAL_MODULE_REPO.split('/') as [
  string,
  string,
];

const SEED_BRANCH = 'main';

/**
 * Minimal first-party manifest for a seeded sub-folder. Mirrors the registry's
 * embedded manifests so it round-trips through `parseManifest` cleanly (OD-6).
 */
function seedManifest(args: {
  id: string;
  name: string;
  description: string;
  subfolder: string;
  label: string;
}): ModuleManifest {
  return {
    id: args.id,
    version: '1.0.0',
    name: args.name,
    description: args.description,
    module_type: 'content',
    content_source: { repo: CANONICAL_MODULE_REPO, path: args.subfolder },
    entry_point: 'index.md',
    permissions: ['read.repos'],
    update_channel: 'stable',
    navbar: { label: args.label, position: 'top' },
  };
}

/** A single seed file: its repo path + its UTF-8 content. */
interface SeedFile {
  path: string;
  content: string;
}

const README_CONTENT = `# teamsync-modules

Canonical content repository for the team-sync (Standard) PC-04 module
framework. The first-party **Guides** and **Resources** modules render the
Markdown under \`guides/\` and \`resources/\` respectively.

Content is published here via the "share publicly" flow — members
request publication through the PC-03 inbox; a team admin accepts (committing to
the relevant sub-folder) or denies the request.
`;

/**
 * Build the ordered seed file list. README is index 0 (Pitfall 5 — must be the
 * first commit to create the default branch). The remaining files materialize
 * the two sub-folders with a manifest + a one-line index.
 */
function buildSeedFiles(): SeedFile[] {
  const guidesManifest = seedManifest({
    id: 'org.example.guides',
    name: 'Guides',
    description: 'Team guides and how-tos.',
    subfolder: 'guides',
    label: 'Guides',
  });
  const resourcesManifest = seedManifest({
    id: 'org.example.resources',
    name: 'Resources',
    description: 'Shared team resources.',
    subfolder: 'resources',
    label: 'Resources',
  });

  return [
    { path: 'README.md', content: README_CONTENT },
    { path: 'guides/module.yml', content: YAML.stringify(guidesManifest) },
    { path: 'guides/index.md', content: '# Guides\n\nTeam guides and how-tos will appear here.\n' },
    { path: 'resources/module.yml', content: YAML.stringify(resourcesManifest) },
    {
      path: 'resources/index.md',
      content: '# Resources\n\nShared team resources will appear here.\n',
    },
  ];
}

/**
 * Return true when an error from the Contents API create indicates the file
 * already exists (re-run idempotency). GitHub returns 422 with a
 * "sha wasn't supplied" message when you PUT a create over an existing file.
 */
function isAlreadyExists(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const status = (err as { status?: number }).status;
  const msg = err instanceof Error ? err.message : String((err as { message?: string }).message ?? '');
  return status === 422 || /sha.*(?:wasn'?t supplied|not supplied|required)/i.test(msg);
}

/**
 * Seed the empty canonical module repo (empty-repo-safe; idempotent).
 *
 * Returns the list of paths that were committed by THIS run (already-present
 * files are skipped and excluded from the returned list).
 */
export async function seedModulesRepo(_args: {
  adminAccount: AccountDocument;
}): Promise<{ committed: string[] }> {
  // App-identity Octokit (OD-5, LM8).
  const octokit = await getInstallationOctokit();

  const files = buildSeedFiles();
  const committed: string[] = [];

  // Pitfall 5: README first (no sha) to initialize the default branch, THEN the
  // sub-folder files. We iterate in order and never pass a `sha` (creates only).
  for (const file of files) {
    try {
      await octokit.request('PUT /repos/{owner}/{repo}/contents/{path}', {
        owner: CANONICAL_OWNER,
        repo: CANONICAL_NAME,
        path: file.path,
        message: `chore(modules): seed ${file.path}`,
        content: Buffer.from(file.content, 'utf8').toString('base64'),
        branch: SEED_BRANCH,
      });
      committed.push(file.path);
    } catch (err) {
      if (isAlreadyExists(err)) {
        // Already seeded — re-run is safe; skip this file.
        continue;
      }
      throw err;
    }
  }

  return { committed };
}

// Re-export for callers that want to validate the seeded manifests round-trip.
export { parseManifest };
