'use client';

/**
 * ContentModuleView — the MODULE-SIDE render code (Phase 18 PC-04, Plan 18-04,
 * RESEARCH Pitfall 2).
 *
 * This component IS the module. It holds ONLY a `ModuleHost` reference and
 * talks to team-sync exclusively through `host.request(...)`. It must NOT
 * import any runtime `@/lib/*` symbol — that is the same-context coupling the
 * C-27 sandbox lock prohibits (a future Web Worker move would break on a direct
 * runtime import). The `ModuleHost` import is TYPE-ONLY (allowed): it carries no
 * runtime coupling.
 *
 * On mount it requests its content via the protocol:
 *   host.request('content.fetch', 'read.repos')
 * The host performs the scope check + the actual API call; this view only
 * consumes the result. A `scope_denied` rejection (the module lacks the
 * `read.repos` grant) renders a permission message rather than crashing.
 *
 * The result is the canonical sub-folder's GitHub Contents listing (an array of
 * entries). The view renders the entries as the module's content surface; the
 * shared `MarkdownRenderer` (a UI component, not a `@/lib` runtime symbol) is
 * used for any markdown intro.
 */

import { useEffect, useState } from 'react';
import type { ModuleHost } from '@/lib/modules/protocol';
import { MarkdownRenderer } from '@/components/MarkdownRenderer';
import GithubLink from '@/components/links/GithubLink';
import { logRefusal } from '@/components/error-text';

/** Approved by David (2026-12-21). */
export const MODULE_CONTENT_NOT_LOADED = "Could not load this module's content. Try again.";

/** A single GitHub Contents API entry (the shape the content route returns). */
interface ContentEntry {
  name: string;
  path: string;
  type: string;
  html_url?: string;
  download_url?: string | null;
}

interface ContentResult {
  source: string;
  items: unknown;
}

interface ContentModuleViewProps {
  host: ModuleHost;
}

export default function ContentModuleView({ host }: ContentModuleViewProps) {
  const [entries, setEntries] = useState<ContentEntry[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [denied, setDenied] = useState(false);

  useEffect(() => {
    let cancelled = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- enter loading state before an async content fetch; genuine effect
    setLoading(true);
    setError(null);
    setDenied(false);

    host
      .request<ContentResult>('content.fetch', 'read.repos')
      .then((result) => {
        if (cancelled) return;
        const items = Array.isArray(result.items) ? (result.items as ContentEntry[]) : [];
        setEntries(items);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const code = (err as { code?: string })?.code;
        const message = err instanceof Error ? err.message : String(err);
        if (code === 'scope_denied' || message === 'scope_denied') {
          setDenied(true);
        } else {
          // The reason (`content_fetch_failed_500`) is for the console only.
          logRefusal('module content', 'error', message);
          setError(message);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [host]);

  if (loading) {
    return (
      <p className="text-xs uppercase tracking-widest text-[#A39C8F]">Loading content…</p>
    );
  }

  if (denied) {
    return (
      <div className="border border-[#2E2E2E] bg-[#1C1C1C] px-4 py-3">
        <p className="text-sm text-[#E08B7E]">
          This module lacks permission to read content (<code>read.repos</code>).
        </p>
        <p className="text-[12px]/[16px] text-[#A39C8F] mt-1">
          Re-enable the module and grant the read permission to view its content.
        </p>
      </div>
    );
  }

  if (error) {
    return (
      <p role="alert" className="text-sm text-[#E08B7E]">
        {MODULE_CONTENT_NOT_LOADED}
      </p>
    );
  }

  if (!entries || entries.length === 0) {
    return (
      <MarkdownRenderer body={'_This module has no content yet._'} />
    );
  }

  const files = entries.filter((e) => e.type === 'file');
  const dirs = entries.filter((e) => e.type === 'dir');

  return (
    <div className="space-y-3">
      {dirs.length > 0 ? (
        <ul className="list-disc list-inside text-sm text-[#A39C8F] space-y-1">
          {dirs.map((d) => (
            <li key={d.path}>{d.name}/</li>
          ))}
        </ul>
      ) : null}
      <ul className="space-y-1">
        {files.map((f) => (
          <li key={f.path}>
            {f.html_url ? (
              // Its TeamSync page if the module repo is a project's, else GitHub
              // (plain text in the demo copy): v2.0.10 row 8, C2.
              <GithubLink
                href={f.html_url}
                className="text-sm text-[#EFECE7] underline hover:text-[#A39C8F] transition-colors"
              >
                {f.name}
              </GithubLink>
            ) : (
              <span className="text-sm text-[#EFECE7]">{f.name}</span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
