'use client';

/**
 * useRepoPaths — loads the project repo's flat file-path list for the inbox
 * context-file autocomplete (v2.0.6). Fetches GET /api/projects/[id]/repo/paths
 * once per project and shares it, so the Create Issue modal and the expanded
 * issue view (which can both mount and unmount repeatedly on one page) share a
 * single fetch instead of re-hitting the endpoint each time.
 *
 * v2.0.10: the list lives in the link checks' cache (components/links/
 * link-checks.ts), so the same one request also answers whether an issue's
 * context files exist in the repo (row 8, C2). The autocomplete asks for it at
 * once, as before; the link checks wait for the page to draw.
 *
 * Degrades silently: a failed fetch (no access, not-v2, network) resolves to an
 * empty list — the RepoPathInput still works as a plain text field with no
 * suggestions, so a non-git project or an access hiccup never blocks issue
 * creation.
 */

import { useEffect, useState } from 'react';
import { loadRepoPaths, peekRepoPaths } from '@/components/links/link-checks';

const listOf = (set: ReadonlySet<string> | null | undefined): string[] => (set ? [...set] : []);

export function useRepoPaths(project_id: string): {
  paths: string[];
  loading: boolean;
} {
  const [paths, setPaths] = useState<string[]>(() => listOf(peekRepoPaths(project_id)));
  const [loading, setLoading] = useState<boolean>(() => peekRepoPaths(project_id) === undefined);

  useEffect(() => {
    // Already read (seeded into state by the initializer) — nothing to fetch.
    if (peekRepoPaths(project_id) !== undefined) return;

    let aborted = false;
    void loadRepoPaths(project_id, true).then((set) => {
      if (aborted) return;
      setPaths(listOf(set));
      setLoading(false);
    });

    return () => {
      aborted = true;
    };
  }, [project_id]);

  return { paths, loading };
}
