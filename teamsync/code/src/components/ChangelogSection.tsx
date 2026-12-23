'use client';

import { useState } from 'react';
import { usePathname } from 'next/navigation';
import { MarkdownRenderer } from './MarkdownRenderer';
import type { ChangelogEntry } from '@/jobs/utils/changelog-ingest';

/**
 * CHANGELOGS tab (v2.0.6). Renders committed `.teamsync/changelog/` buckets —
 * parsed as markdown like the OVERVIEW body / README — with the most recent
 * shown first and a dropdown to switch to any previous bucket. `changelogs`
 * arrives newest-first from the page RSC (readAllChangelogs OR the GitHub
 * fallback); empty when the project has no local checkout / no changelog buckets
 * yet.
 *
 * v2.0.6 Refresh: the list is held in local state seeded from the prop, and a
 * Refresh button re-pulls the buckets LIVE from this tab (no full page reload)
 * via `GET /api/projects/<idOrSlug>/changelog` — the same LOCAL-first → GitHub-
 * fallback resolution the page did on render, so buckets committed since the
 * page loaded show up without navigating away. The button is always reachable,
 * including the empty state, so a user can pull right after a push.
 *
 * The id/slug for the fetch URL is derived from the `/projects/<idOrSlug>` URL
 * pathname (self-contained — the ProjectDetailClient caller does not pass it),
 * with an optional `projectId` prop as an explicit override. The route resolves
 * either form via `resolveProjectByIdOrSlug`.
 */
export default function ChangelogSection({
  changelogs: initialChangelogs,
  projectId,
}: {
  changelogs: ChangelogEntry[];
  /**
   * Optional explicit id/slug for the refresh fetch URL. Omitted by the current
   * caller — the value is then derived from the `/projects/<idOrSlug>` pathname.
   */
  projectId?: string;
}) {
  const pathname = usePathname();
  const [changelogs, setChangelogs] = useState<ChangelogEntry[]>(initialChangelogs);
  const [selected, setSelected] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(false);

  // Derive the `/projects/<idOrSlug>` segment from the pathname (canonical URL is
  // the slug; the raw _id also resolves server-side). `projectId` overrides it.
  const segments = (pathname ?? '').split('/').filter(Boolean);
  const projectsIdx = segments.indexOf('projects');
  const idOrSlug =
    projectId ?? (projectsIdx >= 0 ? segments[projectsIdx + 1] : undefined) ?? '';

  async function handleRefresh() {
    if (!idOrSlug || refreshing) return;
    setRefreshing(true);
    setError(false);
    try {
      const res = await fetch(`/api/projects/${idOrSlug}/changelog`, {
        cache: 'no-store',
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as { changelogs?: ChangelogEntry[] };
      // Replace the list and reset to the newest entry (index 0).
      setChangelogs(data.changelogs ?? []);
      setSelected(0);
    } catch {
      setError(true);
    } finally {
      setRefreshing(false);
    }
  }

  // Bordered dark-palette button, mirroring the repo "Refresh access" control.
  const refreshButton = (
    <button
      type="button"
      onClick={handleRefresh}
      disabled={refreshing}
      data-testid="changelog-refresh-button"
      aria-label="Refresh changelog"
      title="Re-pull the latest changelog buckets"
      className="inline-flex items-center justify-center btn-trim btn-pad-1.5 text-xs uppercase tracking-widest border border-[#383838] bg-[#2E2E2E] text-[#EFECE7] hover:bg-[#383838] transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
    >
      <span>{refreshing ? 'Refreshing…' : 'Refresh'}</span>
    </button>
  );

  if (changelogs.length === 0) {
    return (
      <div>
        {/* Header row — the Refresh button stays reachable in the empty state so
            a user can pull right after committing a bucket. */}
        <div className="flex items-center gap-3 mb-4">
          <span className="text-xs uppercase tracking-widest text-[#A39C8F] flex-shrink-0">
            Changelog
          </span>
          {refreshButton}
          {error && (
            <span className="text-xs text-[#EF4444]">Could not refresh</span>
          )}
        </div>
        <div className="text-xs uppercase tracking-widest py-8" style={{ color: '#A39C8F' }}>
          No changelogs yet — commit markdown buckets under{' '}
          <code className="text-[#DEDEDE] normal-case tracking-normal">.teamsync/changelog/</code>.
        </div>
      </div>
    );
  }

  // Guard the index against an out-of-range selection (e.g. list shrank).
  const idx = Math.min(selected, changelogs.length - 1);
  const entry = changelogs[idx];

  return (
    <div>
      {/* Selector — most recent first; dropdown appears only when there are
          previous buckets to switch to. Refresh sits at the end of the row. */}
      <div className="flex items-center gap-3 mb-4">
        <span className="text-xs uppercase tracking-widest text-[#A39C8F] flex-shrink-0">
          Changelog
        </span>
        {changelogs.length > 1 ? (
          <select
            aria-label="Select changelog version"
            value={idx}
            onChange={(e) => setSelected(Number(e.target.value))}
            className="border bg-[#121212] px-3 py-1.5 text-sm text-[#EFECE7] border-[#2E2E2E] focus:outline-none focus:border-[#EFECE7]"
          >
            {changelogs.map((c, i) => (
              <option key={c.bucket} value={i}>
                {c.bucket}
                {i === 0 ? ' (latest)' : ''}
              </option>
            ))}
          </select>
        ) : (
          <span className="text-sm text-[#EFECE7] tabular-nums">{entry.bucket}</span>
        )}
        {refreshButton}
        {error && (
          <span className="text-xs text-[#EF4444]">Could not refresh</span>
        )}
      </div>

      <div className="prose prose-sm prose-invert max-w-none text-[#A39C8F]">
        <MarkdownRenderer body={entry.content} />
      </div>
    </div>
  );
}
