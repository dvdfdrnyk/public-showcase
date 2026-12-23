'use client';

/**
 * ModuleListPanel — the module marketplace surface (Phase 18 PC-04, Plan 18-04).
 *
 * Two install paths (OQ-09: curated + paste-URL only; browse-marketplace
 * deferred):
 *   1. Curated first-party modules (Guides + Resources) as install cards — each
 *      "Enable" opens `EnableModulePanel` with that manifest (`firstParty=true`,
 *      so its read-only scope auto-grants).
 *   2. A "paste a repo URL" input → opens `EnableModulePanel` for a third-party
 *      manifest (`firstParty=false`). The actual manifest fetch + validation
 *      happens server-side on POST `/api/modules { source_url, granted_scopes }`
 *      (18-03 `resolvePasteUrlManifest`); a malformed manifest returns 422
 *      `manifest_invalid`, surfaced inline by the panel.
 *
 * Already-installed state is read via `useModuleInstalls` (GET /api/modules);
 * each installed module gets an enabled/disabled toggle that PATCHes
 * `/api/modules/[moduleId]`. List chrome mirrors `NotificationList`.
 *
 * NOTE (Pitfall 3 / client-boundary): the server registry
 * (`@/lib/modules/registry`) pulls in server-only GitHub helpers
 * (`withFreshToken`, `encryptToken`), so it cannot be imported into this
 * `'use client'` component. The curated descriptor below is a client-safe
 * mirror of `registry.ts`'s `FIRST_PARTY_MODULES` (id / name / description /
 * permissions only — no content_source / GitHub coupling). The server route
 * remains the source of truth for what actually installs.
 */

import { useState } from 'react';
import { useModuleInstalls } from '@/hooks/useModuleInstalls';
import { TEXT } from '@/lib/limits';
import type { ScopeString } from '@/lib/modules/scopes';
import EnableModulePanel, { type EnableModuleManifest } from './EnableModulePanel';
import { OVERLAY_EXIT_MS } from '@/components/ui/Overlay';
import { useLinger } from '@/hooks/usePresence';

/** Client-safe curated descriptor (mirror of registry.ts FIRST_PARTY_MODULES). */
const FIRST_PARTY_MODULES: ReadonlyArray<{
  id: string;
  name: string;
  description: string;
  permissions: ScopeString[];
}> = [
  {
    id: 'org.example.guides',
    name: 'Guides',
    description: 'Team guides and how-tos.',
    permissions: ['read.repos'],
  },
  {
    id: 'org.example.resources',
    name: 'Resources',
    description: 'Shared team resources.',
    permissions: ['read.repos'],
  },
];

type PanelTarget = { manifest: EnableModuleManifest; firstParty: boolean } | null;

export default function ModuleListPanel() {
  const { modules, refetch } = useModuleInstalls();
  const [panel, setPanel] = useState<PanelTarget>(null);
  // The consent panel stays on screen while it fades out (v2.0.10 overlays).
  const shownPanel = useLinger(panel, OVERLAY_EXIT_MS).value;
  const [pasteUrl, setPasteUrl] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const installById = new Map(modules.map((m) => [m.module_id, m]));

  function openFirstParty(m: (typeof FIRST_PARTY_MODULES)[number]) {
    setPanel({
      manifest: { id: m.id, name: m.name, description: m.description, permissions: m.permissions },
      firstParty: true,
    });
  }

  function openPasteUrl() {
    const url = pasteUrl.trim();
    if (!url) return;
    setPanel({
      // Third-party manifest scopes are unknown client-side until the server
      // resolves the manifest on POST; surface the full vocabulary so the user
      // can grant explicitly (the route intersects with manifest.permissions).
      manifest: {
        source_url: url,
        name: url,
        description: 'Third-party module — permissions are validated on enable.',
        permissions: ['read.projects', 'read.repos', 'read.settings', 'write.repos', 'ai.invoke', 'notifications.send'],
      },
      firstParty: false,
    });
  }

  async function toggleEnabled(moduleId: string, enabled: boolean) {
    setBusyId(moduleId);
    try {
      await fetch(`/api/modules/${moduleId}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ enabled }),
      });
      await refetch();
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-sm uppercase tracking-widest font-semibold text-[#EFECE7] mb-3">
          Modules
        </h2>
        <div className="space-y-2">
          {FIRST_PARTY_MODULES.map((m) => {
            const install = installById.get(m.id);
            return (
              <div
                key={m.id}
                className="flex items-center gap-3 px-4 py-3 border border-[#2E2E2E] bg-[#232323] hover:border-[#383838] transition-colors"
              >
                <span className="flex-1 min-w-0">
                  <span className="block text-sm font-medium text-[#EFECE7]">{m.name}</span>
                  <span className="block text-[12px]/[16px] text-[#A39C8F] mt-0.5">{m.description}</span>
                </span>
                {install ? (
                  <button
                    type="button"
                    disabled={busyId === m.id}
                    onClick={() => toggleEnabled(m.id, !install.enabled)}
                    className="text-xs uppercase tracking-widest btn-trim btn-pad-1.5 border transition-colors"
                    style={{
                      color: install.enabled ? '#A39C8F' : '#EFECE7',
                      borderColor: '#2E2E2E',
                      opacity: busyId === m.id ? 0.6 : 1,
                      cursor: busyId === m.id ? 'default' : 'pointer',
                    }}
                  >
                    {busyId === m.id
                      ? install.enabled
                        ? 'Disabling…'
                        : 'Enabling…'
                      : install.enabled
                        ? 'Disable'
                        : 'Enable'}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => openFirstParty(m)}
                    className="text-xs uppercase tracking-widest btn-trim btn-pad-1.5 border border-[#2E2E2E] text-[#EFECE7] hover:border-[#EFECE7] transition-colors"
                  >
                    Enable
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <div>
        <h3 className="text-[11px]/[16px] uppercase tracking-widest text-[#A39C8F] mb-2">
          Install from a repo URL
        </h3>
        <div className="flex gap-2">
          <input
            type="text"
            value={pasteUrl}
            onChange={(e) => setPasteUrl(e.target.value)}
            maxLength={TEXT.moduleSourceUrl}
            placeholder="github.com/owner/repo"
            className="flex-1 px-3 py-2 text-[13px]/[18px] bg-[#121212] text-[#EFECE7] border border-[#3A3A3A] rounded-sm"
          />
          <button
            type="button"
            onClick={openPasteUrl}
            disabled={!pasteUrl.trim()}
            className="text-xs uppercase tracking-widest btn-trim btn-pad-2 border border-[#2E2E2E] text-[#EFECE7] hover:border-[#EFECE7] transition-colors disabled:opacity-50"
          >
            Add
          </button>
        </div>
      </div>

      {shownPanel ? (
        <EnableModulePanel
          open={panel !== null}
          manifest={shownPanel.manifest}
          firstParty={shownPanel.firstParty}
          onClose={() => setPanel(null)}
          onEnabled={() => {
            setPasteUrl('');
            void refetch();
          }}
        />
      ) : null}
    </div>
  );
}
