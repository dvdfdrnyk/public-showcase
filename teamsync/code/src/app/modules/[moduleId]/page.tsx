'use client';

/**
 * /modules/[moduleId] — the module render surface (Phase 18 PC-04, Plan 18-04,
 * MODULE-08).
 *
 * Client page: reads `moduleId` from the route params, resolves the calling
 * account's install via `useModuleInstalls` (GET /api/modules — account-scoped),
 * and mounts `<ModuleRenderHost>` with the install's granted scopes. The render
 * host instantiates the `ModuleHost` boundary; the module-side `ContentModuleView`
 * talks to it only via `host.request` (C-27 / Pitfall 2).
 *
 * If the module is not installed (or is disabled) for this account, the page
 * renders an enable prompt with the module list (`ModuleListPanel`) rather than
 * the render surface — so the only way to reach content is through a granted
 * install.
 */

import { useParams } from 'next/navigation';
import { useModuleInstalls } from '@/hooks/useModuleInstalls';
import type { ScopeString } from '@/lib/modules/scopes';
import ModuleRenderHost from '@/components/modules/ModuleRenderHost';
import ModuleListPanel from '@/components/modules/ModuleListPanel';
import SkeletonSwap from '@/components/skeleton/SkeletonSwap';
import { ModuleSkeleton } from '@/components/skeleton/PageSkeletons';

/** Humanize a namespaced module id for the page heading. */
function titleForModule(moduleId: string): string {
  const last = moduleId.split('.').filter(Boolean).pop() ?? moduleId;
  return last.charAt(0).toUpperCase() + last.slice(1);
}

export default function ModulePage() {
  const params = useParams<{ moduleId: string }>();
  const moduleId = typeof params?.moduleId === 'string' ? params.moduleId : '';
  const { modules, loading } = useModuleInstalls();

  // Row 10 (v2.0.10): the page's skeleton while the installs load, then a
  // 120 ms crossfade: every return is one SkeletonSwap, so React keeps it.
  if (loading) {
    return <SkeletonSwap loading skeleton={<ModuleSkeleton />} />;
  }

  const install = modules.find((m) => m.module_id === moduleId);

  // Not installed, or installed-but-disabled → enable prompt.
  if (!install || !install.enabled) {
    return (
      <SkeletonSwap loading={false} skeleton={<ModuleSkeleton />}>
      <div className="px-6 py-8 max-w-2xl mx-auto space-y-6">
        <div className="border border-[#2E2E2E] bg-[#1C1C1C] px-4 py-3">
          <p className="text-sm text-[#EFECE7]">
            {install ? 'This module is disabled.' : 'This module is not enabled for your account.'}
          </p>
          <p className="text-[12px]/[16px] text-[#A39C8F] mt-1">
            Enable it below to view its content.
          </p>
        </div>
        <ModuleListPanel />
      </div>
      </SkeletonSwap>
    );
  }

  return (
    <SkeletonSwap loading={false} skeleton={<ModuleSkeleton />}>
    <div className="px-6 py-8 max-w-3xl mx-auto space-y-6">
      <h1 className="text-sm uppercase tracking-widest font-semibold text-[#EFECE7]">
        {titleForModule(moduleId)}
      </h1>
      <ModuleRenderHost
        moduleId={moduleId}
        grantedScopes={install.granted_scopes as ScopeString[]}
      />
    </div>
    </SkeletonSwap>
  );
}
