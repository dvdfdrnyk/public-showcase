'use client';

/**
 * ModuleNavEntries — self-contained navbar entries for the calling account's
 * ENABLED modules (Phase 18 PC-04, Plan 18-04, LM5).
 *
 * Inserted into `AppShell` as a SINGLE JSX element AFTER the Digest link
 * (augment-not-replace — the four existing links + bell + profile are never
 * touched). This component is FULLY self-contained (RESEARCH Pitfall 3): it
 * does its OWN data fetch (`useModuleInstalls`) and owns its OWN
 * `usePathname()`, so the AppShell insertion is one line with no new AppShell
 * state or effects.
 *
 * Each enabled module renders a `<Link href="/modules/{module_id}">` using the
 * EXACT active-state styling the existing AppShell nav links use:
 *   `text-xs font-medium uppercase tracking-widest transition-colors`
 *   active → `text-[#EFECE7]`  /  inactive → `text-[#A39C8F] hover:text-[#EFECE7]`
 *
 * Renders nothing while loading or when the account has no enabled modules.
 */

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useModuleInstalls } from '@/hooks/useModuleInstalls';
import { requestNavigation } from '@/lib/navigationGuard';

/**
 * Client-safe display labels for the curated first-party modules. The server
 * registry (`@/lib/modules/registry`) pulls in server-only GitHub helpers, so
 * the navbar derives labels from this tiny map instead of importing it; any
 * module not listed falls back to a humanized `module_id` segment.
 */
const FIRST_PARTY_LABELS: Record<string, string> = {
  'org.example.guides': 'Guides',
  'org.example.resources': 'Resources',
};

/** Humanize a namespaced module id into a navbar label (fallback). */
function labelForModule(moduleId: string): string {
  const known = FIRST_PARTY_LABELS[moduleId];
  if (known) return known;
  const last = moduleId.split('.').filter(Boolean).pop() ?? moduleId;
  return last.charAt(0).toUpperCase() + last.slice(1);
}

/**
 * `variant="menu"`: the same entries as list items in AppShell's phone menu
 * (below md), styled by `itemClassName`; a click goes through the navigation
 * guard and then `onNavigate` (which closes the menu).
 */
export default function ModuleNavEntries({
  variant = 'bar',
  onNavigate,
  itemClassName,
}: {
  variant?: 'bar' | 'menu';
  onNavigate?: () => void;
  itemClassName?: (active: boolean) => string;
} = {}) {
  const pathname = usePathname();
  const { modules, loading } = useModuleInstalls();

  if (loading) return null;

  const enabled = modules.filter((m) => m.enabled);
  if (enabled.length === 0) return null;

  if (variant === 'menu') {
    return (
      <>
        {enabled.map((m) => {
          const href = `/modules/${m.module_id}`;
          const active = pathname === href;
          return (
            <li key={m.module_id}>
              <Link
                href={href}
                aria-current={active ? 'page' : undefined}
                onClick={(e) => {
                  if (!requestNavigation(href)) {
                    e.preventDefault();
                    return;
                  }
                  onNavigate?.();
                }}
                className={itemClassName?.(active)}
              >
                {labelForModule(m.module_id)}
              </Link>
            </li>
          );
        })}
      </>
    );
  }

  return (
    <>
      {enabled.map((m) => {
        const href = `/modules/${m.module_id}`;
        const active = pathname === href;
        return (
          <Link
            key={m.module_id}
            href={href}
            className={`text-xs font-medium uppercase tracking-widest transition-colors ${
              active ? 'text-[#EFECE7]' : 'text-[#A39C8F] hover:text-[#EFECE7]'
            }`}
          >
            {labelForModule(m.module_id)}
          </Link>
        );
      })}
    </>
  );
}
