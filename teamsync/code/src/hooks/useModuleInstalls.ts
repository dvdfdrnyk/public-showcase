'use client';

/**
 * useModuleInstalls — per-account installed-modules hook (Phase 18 PC-04, Plan 18-04).
 *
 * Fetches `GET /api/modules` (account-scoped; the route is `withAuth` and
 * returns ONLY the calling account's `ModuleInstall` rows — 18-03). Returns the
 * raw install list plus `loading` and a `refetch` callback.
 *
 * Tolerant of the unauthenticated case: a 401 (or any non-OK response) resolves
 * to an EMPTY list rather than throwing, because AppShell handles auth
 * redirects elsewhere (the SSE/focus re-verify effects). The navbar consumer
 * (`ModuleNavEntries`) filters to `enabled === true`; the module-list UI uses
 * the full list to reflect installed/disabled state.
 *
 * LM8: browser-side ONLY hits the 18-03 route — never Octokit / a lib-gate
 * directly. This hook is the single fetch point shared by the navbar entries
 * and the module-list panel.
 */

import { useCallback, useEffect, useState } from 'react';

/**
 * Client-side shape of a `ModuleInstall` row (mirrors
 * `@/models/ModuleInstall` `ModuleInstallDocument`, serialized over JSON — the
 * route is a Next.js Route Handler with no exported response type).
 */
export interface ModuleInstallSummary {
  module_id: string;
  version: string;
  granted_scopes: string[];
  source_url?: string;
  first_party: boolean;
  enabled: boolean;
  installed_at: string;
}

interface UseModuleInstallsResult {
  /** All installs for the account (enabled and disabled). */
  modules: ModuleInstallSummary[];
  loading: boolean;
  /** Re-fetch the install list (after install / enable / disable). */
  refetch: () => Promise<void>;
}

export function useModuleInstalls(): UseModuleInstallsResult {
  const [modules, setModules] = useState<ModuleInstallSummary[]>([]);
  const [loading, setLoading] = useState(true);

  const refetch = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/modules');
      if (!res.ok) {
        // 401 (auth handled elsewhere) or server error → empty list, no throw.
        setModules([]);
        return;
      }
      const data = (await res.json()) as { modules?: ModuleInstallSummary[] };
      setModules(data.modules ?? []);
    } catch {
      setModules([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch installed modules on mount (async data load); genuine effect
    void refetch();
  }, [refetch]);

  return { modules, loading, refetch };
}
