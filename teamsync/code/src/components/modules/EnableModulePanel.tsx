'use client';

/**
 * EnableModulePanel — the OAuth-consent-screen Enable-Module UX
 * (Phase 18 PC-04, Plan 18-04, C-30).
 *
 * Modeled on `NewFileModal` (modal → POST → close) and surfaces one
 * `ScopeConsentRow` per manifest-declared scope. Grant model (C-30):
 *
 *   - Auto-grantable scopes (non-sensitive first-party) are pre-included in the
 *     granted set and rendered LOCKED — they cannot be unchecked.
 *   - Sensitive scopes default UNCHECKED. Checking one is the explicit
 *     click-through; in addition the panel surfaces an "I understand" per-scope
 *     acknowledgment so a sensitive scope is never silently enabled. The
 *     "Enable" button stays DISABLED until every sensitive scope the user has
 *     chosen to grant has been acknowledged.
 *
 * On Enable: POST `/api/modules` with `{ module_id | source_url, granted_scopes }`
 * (the granted set). The route is the trust boundary — it intersects the
 * request with `manifest.permissions` and never auto-grants sensitive scopes
 * (18-03), so this UI cannot over-grant. Manifest-resolution errors (422
 * `manifest_invalid` for a paste-URL) surface inline.
 */

import { useId, useMemo, useState } from 'react';
import Overlay from '@/components/ui/Overlay';
import { useDiscardGuard } from '@/components/useDiscardGuard';
import {
  SCOPE_REGISTRY,
  autoGrantable,
  isSensitive,
  type ScopeString,
} from '@/lib/modules/scopes';
import ScopeConsentRow from './ScopeConsentRow';
import { logRefusal, responseErrorText } from '@/components/error-text';

/** Approved by David (2026-12-21). */
export const MODULE_NOT_ENABLED = 'Could not enable this module. Try again.';

/** The minimal manifest descriptor the consent screen needs. */
export interface EnableModuleManifest {
  /** First-party curated install identifier (mutually exclusive with source_url). */
  id?: string;
  /** Paste-URL third-party source (mutually exclusive with id). */
  source_url?: string;
  name: string;
  description?: string;
  /** Manifest-declared scope strings. */
  permissions: ScopeString[];
}

interface EnableModulePanelProps {
  /** False while it fades out (the caller keeps it mounted for the exit). Default true. */
  open?: boolean;
  manifest: EnableModuleManifest;
  firstParty: boolean;
  onClose: () => void;
  onEnabled: () => void;
}

/** Known scope strings — narrows manifest permissions defensively. */
const KNOWN_SCOPES = Object.keys(SCOPE_REGISTRY) as ScopeString[];

export default function EnableModulePanel({
  open = true,
  manifest,
  firstParty,
  onClose,
  onEnabled,
}: EnableModulePanelProps) {
  const titleId = useId();
  // Only render rows for known scopes (a paste-URL manifest may declare junk).
  const scopes = useMemo(
    () => manifest.permissions.filter((s): s is ScopeString => (KNOWN_SCOPES as string[]).includes(s)),
    [manifest.permissions],
  );

  // Granted set: auto-grantable scopes pre-included; sensitive default off.
  const initialGranted = useMemo(
    () => new Set(scopes.filter((s) => autoGrantable(s, firstParty))),
    [scopes, firstParty],
  );
  const [granted, setGranted] = useState<Set<ScopeString>>(() => new Set(initialGranted));
  // Per-sensitive-scope explicit acknowledgment (the click-through gate).
  const [acknowledged, setAcknowledged] = useState<Set<ScopeString>>(new Set());
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggle = (scope: ScopeString, on: boolean) => {
    setGranted((prev) => {
      const next = new Set(prev);
      if (on) next.add(scope);
      else next.delete(scope);
      return next;
    });
    // Un-granting a sensitive scope clears its acknowledgment.
    if (!on && isSensitive(scope)) {
      setAcknowledged((prev) => {
        const next = new Set(prev);
        next.delete(scope);
        return next;
      });
    }
  };

  // Sensitive scopes the user has GRANTED but not yet acknowledged.
  const grantedSensitive = scopes.filter((s) => isSensitive(s) && granted.has(s));
  const unacknowledged = grantedSensitive.filter((s) => !acknowledged.has(s));
  const canEnable = !submitting && unacknowledged.length === 0;

  // A1 (v2.0.11): a changed grant or a ticked acknowledgment isn't lost to
  // one key: Escape, the backdrop and Cancel ask to discard it first; as it
  // opened, they close at once.
  const changed =
    acknowledged.size > 0 ||
    granted.size !== initialGranted.size ||
    Array.from(granted).some((s) => !initialGranted.has(s));
  const { requestClose, discardDialog } = useDiscardGuard(changed, onClose);

  async function handleEnable() {
    setSubmitting(true);
    setError(null);
    try {
      const body: { module_id?: string; source_url?: string; granted_scopes: string[] } = {
        granted_scopes: Array.from(granted),
      };
      if (manifest.id) body.module_id = manifest.id;
      else if (manifest.source_url) body.source_url = manifest.source_url;

      const res = await fetch('/api/modules', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        // Never `enable_failed_400` or the route's code (David, 2026-12-20).
        setError(await responseErrorText(res, MODULE_NOT_ENABLED, 'module enable'));
        return;
      }
      onEnabled();
      onClose();
    } catch {
      logRefusal('module enable', 'network');
      setError(MODULE_NOT_ENABLED);
    } finally {
      setSubmitting(false);
    }
  }

  // On the shared overlay (v2.0.10): it fades in and out, covers the nav,
  // and Escape or a backdrop click closes it.
  return (
    <>
    <Overlay
      open={open}
      onClose={requestClose}
      labelledBy={titleId}
      style={{
        backgroundColor: '#1C1C1C',
        border: '1px solid #3A3A3A',
        borderRadius: 4,
        width: 460,
        maxWidth: '90vw',
        maxHeight: '85vh',
        color: '#EFECE7',
        boxShadow: '0 8px 24px rgba(0, 0, 0, 0.5)',
      }}
      bodyClassName="p-6"
    >
        <h3 id={titleId} style={{ fontSize: 15, lineHeight: '22px', fontWeight: 600, marginTop: 0, marginBottom: 4 }}>
          Enable {manifest.name}
        </h3>
        <p className="text-[12px]/[16px] text-[#A39C8F]" style={{ marginTop: 0, marginBottom: 16 }}>
          {manifest.description ?? 'Review the permissions this module requests.'}
        </p>

        {scopes.length === 0 ? (
          <p className="text-[12px]/[16px] text-[#A39C8F]">This module requests no permissions.</p>
        ) : (
          <div className="space-y-2">
            {scopes.map((scope) => (
              <ScopeConsentRow
                key={scope}
                scope={scope}
                firstParty={firstParty}
                granted={granted.has(scope)}
                onToggle={toggle}
              />
            ))}
          </div>
        )}

        {grantedSensitive.length > 0 ? (
          <div className="mt-4 border-t border-[#2E2E2E] pt-3 space-y-2">
            <p className="text-[11px]/[16px] uppercase tracking-widest text-[#E08B7E] font-semibold">
              Acknowledge sensitive grants
            </p>
            {grantedSensitive.map((scope) => (
              <label key={scope} className="flex items-start gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={acknowledged.has(scope)}
                  onChange={(e) =>
                    setAcknowledged((prev) => {
                      const next = new Set(prev);
                      if (e.target.checked) next.add(scope);
                      else next.delete(scope);
                      return next;
                    })
                  }
                  className="mt-0.5 accent-[#E08B7E]"
                />
                <span className="text-[12px]/[16px] text-[#EFECE7]">
                  I understand this grants <strong>{SCOPE_REGISTRY[scope].label}</strong>.
                </span>
              </label>
            ))}
          </div>
        ) : null}

        {error ? (
          <p role="alert" className="text-[12px]/[16px] text-[#E08B7E]" style={{ marginTop: 12, marginBottom: 0 }}>
            {error}
          </p>
        ) : null}

        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 20 }}>
          <button
            type="button"
            onClick={requestClose}
            style={{
              padding: '6px 14px',
              fontSize: 12, lineHeight: '16px',
              fontWeight: 600,
              letterSpacing: 0.5,
              textTransform: 'uppercase',
              color: '#EFECE7',
              backgroundColor: 'transparent',
              border: '1px solid #3A3A3A',
              borderRadius: 3,
              cursor: 'pointer',
            }}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleEnable}
            disabled={!canEnable}
            style={{
              padding: '6px 14px',
              fontSize: 12, lineHeight: '16px',
              fontWeight: 600,
              letterSpacing: 0.5,
              textTransform: 'uppercase',
              color: '#121212',
              backgroundColor: canEnable ? '#EFECE7' : '#5A574F',
              border: 'none',
              borderRadius: 3,
              cursor: canEnable ? 'pointer' : 'not-allowed',
            }}
          >
            {submitting ? 'Enabling…' : 'Enable'}
          </button>
        </div>
    </Overlay>
    {discardDialog}
    </>
  );
}
