'use client';

import { useEffect, useState } from 'react';

/**
 * The demo copy's curated repos (spec R2-1), for the import picker and the
 * "link a sample repo" picker. Read from /api/github/import/catalog.
 */

export interface DemoCatalogRepo {
  /** The catalog id the link menu sends (the server accepts only these). */
  id: string;
  owner: string;
  name: string;
  description: string;
  default_branch: string;
  kind: 'sample' | 'public';
  source_url: string;
  license: string | null;
}

// Approved by David (text pass 2026-12-18, rows 119–127; linkFailed and
// unlinkFailed in group 10).
export const DEMO_REPO_TEXT = {
  importHeading: 'Repos you can import in the demo',
  linkButton: 'Link a demo repo',
  linkHeading: 'Choose a repo to link',
  unlinkButton: 'Unlink repo',
  cancel: 'Cancel',
  sample: 'Sample',
  /** Under "{Feature} needs GitHub…" on a demo project's Repo, Inbox and Timeline tabs with no repo linked. */
  linkHint: 'Link a demo repo to see it work.',
  /** Linking or unlinking a repo failed (not a demo refusal, which has its own toast). */
  linkFailed: 'Could not link this repo. Try again.',
  unlinkFailed: 'Could not unlink this repo. Try again.',
  /** The import review for a repo without .team-sync.yml (the demo writes none). */
  noYml: 'This repo has no .team-sync.yml file. The demo does not add one, so the project uses the classification below.',
  /** The import probe for a repo outside the catalog (demo copy only). */
  notInCatalog: 'The demo can import only the repos listed below.',
  /** A public repo's entry: that it is public, its license and where it came from. */
  publicSource: (license: string | null, sourceUrl: string) => {
    const source = sourceUrl.replace(/^https:\/\//, '');
    // The capture refuses unlicensed repos, so the second form never shows.
    return license ? `Public repo · ${license} license · ${source}` : `Public repo · ${source}`;
  },
} as const;

export function useDemoCatalog(enabled: boolean): DemoCatalogRepo[] | null {
  const [repos, setRepos] = useState<DemoCatalogRepo[] | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    fetch('/api/github/import/catalog')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data) setRepos(data.repos ?? []);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [enabled]);
  return repos;
}

/** One button per curated repo. */
export function DemoRepoChoices({
  repos,
  onChoose,
  disabled = false,
}: {
  repos: DemoCatalogRepo[];
  onChoose: (repo: DemoCatalogRepo) => void;
  disabled?: boolean;
}) {
  return (
    <ul className="space-y-1.5">
      {repos.map((r) => (
        <li key={`${r.owner}/${r.name}`}>
          <button
            type="button"
            disabled={disabled}
            onClick={() => onChoose(r)}
            className="w-full text-left px-3 py-2 hover:bg-[#2E2E2E] transition-colors cursor-pointer"
            style={{ border: '1px solid #2E2E2E', background: '#1a1a1a' }}
          >
            <span className="block text-sm" style={{ color: '#EFECE7' }}>
              {r.owner}/{r.name}
            </span>
            <span className="block text-xs" style={{ color: '#A39C8F' }}>
              {r.kind === 'sample' ? DEMO_REPO_TEXT.sample : DEMO_REPO_TEXT.publicSource(r.license, r.source_url)}
              {r.description ? ` · ${r.description}` : ''}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}
