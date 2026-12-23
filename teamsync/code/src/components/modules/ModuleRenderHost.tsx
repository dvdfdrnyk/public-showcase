'use client';

/**
 * ModuleRenderHost — the host side of the module render surface
 * (Phase 18 PC-04, Plan 18-04, C-27 / OD-2).
 *
 * This is the BOUNDARY. It instantiates a `ModuleHost` via `createModuleHost`
 * (18-01, the in-process dispatcher shaped like a MessageChannel round-trip)
 * with a handler map that routes module actions to host-side API calls:
 *
 *   'content.fetch' (scope read.repos) → GET /api/modules/{moduleId}/content
 *
 * It then passes ONLY the `ModuleHost` instance down to `<ContentModuleView>`.
 * It does NOT hand the module a fetch reference, an API handle, or any
 * `@/lib/*` runtime symbol — the module gets a `host.request` surface only. The
 * scope check runs inside the host on every request BEFORE the handler fires,
 * so a module without `read.repos` can never reach the content endpoint.
 *
 * Worker-swap note (OD-2): when the v2.2.X Web Worker sandbox lands, only the
 * transport behind `createModuleHost` changes — this component's handler map
 * and the `ContentModuleView` below are untouched.
 */

import { useMemo } from 'react';
import { createModuleHost } from '@/lib/modules/host';
import type { ScopeString } from '@/lib/modules/scopes';
import ContentModuleView from './ContentModuleView';

interface ModuleRenderHostProps {
  moduleId: string;
  grantedScopes: ScopeString[];
}

export default function ModuleRenderHost({ moduleId, grantedScopes }: ModuleRenderHostProps) {
  // Stable host instance for this module mount. The handler map is the only
  // place that touches the API — the module never sees it.
  const host = useMemo(
    () =>
      createModuleHost({
        grantedScopes,
        handlers: {
          // The module asks for its content; the host performs the actual
          // (scope-gated) API call on its behalf.
          'content.fetch': async () => {
            const res = await fetch(`/api/modules/${moduleId}/content`);
            if (!res.ok) {
              const data = (await res.json().catch(() => ({}))) as { error?: string };
              throw new Error(data.error ?? `content_fetch_failed_${res.status}`);
            }
            return res.json();
          },
        },
      }),
    [moduleId, grantedScopes],
  );

  return <ContentModuleView host={host} />;
}
