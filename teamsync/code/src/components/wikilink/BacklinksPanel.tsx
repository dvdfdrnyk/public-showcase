'use client';

/**
 * BacklinksPanel — Phase 19 (PC-06 WIKI-06), Plan 19-05 Task 1.
 *
 * "Linked from N" sidebar panel. Fetches the reverse-link edges for a single
 * `.md` path via `GET /api/projects/[id]/wikilinks/backlinks?path=` (19-03) and
 * renders the source paths that link TO `path`. Each source row is clickable
 * (→ `onOpenFile(source_path)`); empty state when N=0; loading skeleton.
 *
 * Dark palette per 19-PATTERNS S10 (analog: EstimatePicker chrome).
 */

import { useEffect, useState } from 'react';
import RepoFileLink, { type RepoFileState } from '@/components/links/RepoFileLink';

interface BacklinkRow {
  source_path: string;
}

interface BacklinksResponse {
  backlinks: BacklinkRow[];
  source_sha: string;
}

interface BacklinksPanelProps {
  project_id: string;
  /** Repo-relative `.md` path whose backlinks to show. */
  path: string;
  /** Open a source file (caller decides how). */
  onOpenFile?: (path: string) => void;
  /** v2.0.10 (row 8): whether a path opens in TeamSync, as the issue view knows it. */
  fileState?: (path: string) => RepoFileState;
}

const unchecked = (): RepoFileState => 'pending';

export default function BacklinksPanel({
  project_id,
  path,
  onOpenFile,
  fileState = unchecked,
}: BacklinksPanelProps) {
  const [rows, setRows] = useState<BacklinkRow[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [errored, setErrored] = useState(false);

  useEffect(() => {
    let cancelled = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- enter loading state before an async backlinks fetch; genuine effect
    setLoading(true);
    setErrored(false);
    (async () => {
      try {
        const res = await fetch(
          `/api/projects/${project_id}/wikilinks/backlinks?path=${encodeURIComponent(path)}`,
        );
        if (cancelled) return;
        if (!res.ok) {
          setErrored(true);
          setRows([]);
          return;
        }
        const data = (await res.json()) as BacklinksResponse;
        if (cancelled) return;
        setRows(data.backlinks ?? []);
      } catch {
        if (!cancelled) {
          setErrored(true);
          setRows([]);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [project_id, path]);

  const count = rows?.length ?? 0;

  return (
    <div>
      <span className="text-xs uppercase tracking-widest text-[#A39C8F] mb-1 block">
        {loading ? 'Linked from…' : `Linked from ${count}`}
      </span>
      {loading ? (
        <div className="h-4 w-24 bg-[#1C1C1C] animate-pulse" aria-hidden="true" />
      ) : errored ? (
        <p className="text-xs text-[#D08770]">Could not load backlinks</p>
      ) : count === 0 ? (
        <p className="text-xs text-[#5A5A5A]">No backlinks</p>
      ) : (
        <ul className="flex flex-col gap-1">
          {rows!.map((r) => (
            <li key={r.source_path}>
              {/* v2.0.10 (row 8, C2): the Repo tab at that file, else GitHub;
                  plain text with the demo toast for a missing demo file. */}
              <RepoFileLink
                path={r.source_path}
                state={fileState(r.source_path)}
                onOpen={() => onOpenFile?.(r.source_path)}
                testId="backlink"
                className="text-xs text-[#5B9BD5] underline break-all text-left hover:text-[#EFECE7]"
                plainClassName="text-xs text-[#A39C8F] break-all text-left"
              >
                {r.source_path}
              </RepoFileLink>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
