'use client';

/**
 * ScopeConsentRow — one row in the OAuth-consent Enable-Module panel
 * (Phase 18 PC-04, Plan 18-04, C-30).
 *
 * Renders the human-readable label for one requested scope and its grant
 * affordance, driven by the 18-01 classification helpers:
 *
 *   - `autoGrantable(scope, firstParty)` → the scope is pre-granted and LOCKED
 *     (checked, disabled, muted "auto-granted" hint). Only non-sensitive
 *     first-party scopes are auto-grantable.
 *   - otherwise (sensitive, OR any third-party scope) → a togglable checkbox.
 *     Sensitive scopes additionally carry a visible "Sensitive" badge so the
 *     user sees the elevated grant before clicking (the C-30 click-through).
 *
 * Pure presentation + a single `onToggle` callback; the parent
 * (`EnableModulePanel`) owns the granted-scope set and the acknowledgment gate.
 */

import { SCOPE_REGISTRY, autoGrantable, isSensitive, type ScopeString } from '@/lib/modules/scopes';

interface ScopeConsentRowProps {
  scope: ScopeString;
  firstParty: boolean;
  granted: boolean;
  onToggle: (scope: ScopeString, granted: boolean) => void;
}

export default function ScopeConsentRow({ scope, firstParty, granted, onToggle }: ScopeConsentRowProps) {
  const meta = SCOPE_REGISTRY[scope];
  const locked = autoGrantable(scope, firstParty);
  const sensitive = isSensitive(scope);

  return (
    <label
      className="flex items-start gap-3 px-3 py-2.5 border border-[#2E2E2E] bg-[#1C1C1C] cursor-pointer hover:border-[#383838] transition-colors"
      style={locked ? { cursor: 'default', opacity: 0.75 } : undefined}
    >
      <input
        type="checkbox"
        checked={locked ? true : granted}
        disabled={locked}
        onChange={(e) => onToggle(scope, e.target.checked)}
        className="mt-0.5 accent-[#EFECE7]"
        aria-label={meta.label}
      />
      <span className="flex-1 min-w-0">
        <span className="flex items-center gap-2">
          <span className="text-sm text-[#EFECE7]">{meta.label}</span>
          {sensitive ? (
            <span
              className="text-[10px]/[14px] uppercase tracking-widest font-semibold btn-trim btn-pad-0.5"
              style={{ color: '#E08B7E', border: '1px solid #E08B7E' }}
            >
              Sensitive
            </span>
          ) : null}
        </span>
        <span className="block text-[11px]/[16px] text-[#A39C8F] mt-0.5">
          {locked ? 'Auto-granted (read-only, first-party)' : <code>{scope}</code>}
        </span>
      </span>
    </label>
  );
}
