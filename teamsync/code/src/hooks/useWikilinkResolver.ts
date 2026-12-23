'use client';

/**
 * useWikilinkResolver — Phase 19 (PC-06 WIKI-03/06/07), Plan 19-05 Task 1.
 *
 * Client hook that supplies the SYNCHRONOUS `resolve(target) => WikilinkResolution`
 * closure that `MarkdownRenderer` (19-04) + `ContextFilesPanel` expect.
 *
 * STRATEGY (documented per plan): per-target lazy-resolve with a memo Map.
 * `MarkdownRenderer` needs a synchronous resolver, but the only 19-03 surface
 * for resolution is the per-target async `GET /wikilinks/resolve?target=`.
 * We bridge the gap by:
 *   1. `resolve(target)` does a SYNCHRONOUS lookup in an in-hook `Map`. On a
 *      miss it returns a provisional `{kind:'unresolved'}` AND kicks off a
 *      background fetch for that target (deduped — only one in-flight request
 *      per target). When the fetch lands, the memo is populated and the hook
 *      bumps a version counter so the consumer re-renders and `resolve` now
 *      returns the real resolution.
 *   2. `prewarm(targets)` batch-resolves a list of targets up-front (used by the
 *      panels / the renderer caller that already has the document's tokens via
 *      `parseWikilinks`), so the first paint after the fetches resolve is
 *      already correct. Each target is fetched at most once across prewarm +
 *      lazy resolve (shared dedup map).
 *
 * Why not pre-fetch ALL basenames once? The 19-03 surface only exposes a
 * per-target `/resolve` route (no bulk basename endpoint), so we resolve the
 * targets actually present. This keeps the hook within the locked 19-03 API.
 *
 * Resolution results are CACHED for the lifetime of the hook instance (a repo's
 * tree is stable within a view); a `project_id` change resets the cache.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { WikilinkResolution } from '@/lib/wikilink/resolve';

const PROVISIONAL: WikilinkResolution = { kind: 'unresolved' };

export interface UseWikilinkResolver {
  /** Synchronous resolver (Map lookup; provisional 'unresolved' on a cold miss). */
  resolve: (target: string) => WikilinkResolution;
  /** Batch-resolve a list of targets up-front (deduped against the lazy path). */
  prewarm: (targets: string[]) => Promise<void>;
  /** True once at least one resolution has landed (cosmetic / loading-state hint). */
  ready: boolean;
}

export function useWikilinkResolver(project_id: string): UseWikilinkResolver {
  // Memo of resolved targets (keyed by the raw target string).
  const cacheRef = useRef<Map<string, WikilinkResolution>>(new Map());
  // Targets with an in-flight (or completed) fetch — dedup guard.
  const inFlightRef = useRef<Set<string>>(new Set());
  // Bump to force a re-render when async resolutions land.
  const [, setVersion] = useState(0);
  const [ready, setReady] = useState(false);

  // Reset all per-instance caches when the project changes.
  useEffect(() => {
    cacheRef.current = new Map();
    inFlightRef.current = new Set();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset per-project resolver caches when project_id changes (prop sync); genuine effect
    setReady(false);
    setVersion((v) => v + 1);
  }, [project_id]);

  const fetchOne = useCallback(
    async (target: string): Promise<void> => {
      const key = target.trim();
      if (!key) return;
      if (inFlightRef.current.has(key)) return; // dedup
      inFlightRef.current.add(key);
      try {
        const res = await fetch(
          `/api/projects/${project_id}/wikilinks/resolve?target=${encodeURIComponent(key)}`,
        );
        if (!res.ok) {
          // Treat any guard / error as a (cached) unresolved so we don't refetch
          // in a hot render loop. The memo still distinguishes "fetched" from
          // "never tried" via the inFlight set.
          cacheRef.current.set(key, { kind: 'unresolved' });
        } else {
          const data = (await res.json()) as WikilinkResolution;
          cacheRef.current.set(key, data);
        }
      } catch {
        cacheRef.current.set(key, { kind: 'unresolved' });
      } finally {
        setReady(true);
        setVersion((v) => v + 1);
      }
    },
    [project_id],
  );

  const resolve = useCallback(
    (target: string): WikilinkResolution => {
      const key = target.trim();
      const hit = cacheRef.current.get(key);
      if (hit) return hit;
      // Cold miss → kick off the async lookup, return a provisional unresolved.
      void fetchOne(key);
      return PROVISIONAL;
    },
    [fetchOne],
  );

  const prewarm = useCallback(
    async (targets: string[]): Promise<void> => {
      await Promise.all(
        targets
          .map((t) => t.trim())
          .filter((t) => t.length > 0 && !cacheRef.current.has(t))
          .map((t) => fetchOne(t)),
      );
    },
    [fetchOne],
  );

  return useMemo(() => ({ resolve, prewarm, ready }), [resolve, prewarm, ready]);
}

export default useWikilinkResolver;
