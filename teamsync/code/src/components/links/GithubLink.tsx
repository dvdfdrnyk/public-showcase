'use client';

/**
 * github.com links that open their TeamSync page when there is one (v2.0.10
 * row 8 and C2: "Yes, every GitHub link").
 *
 * A link first draws as it always has: in the team app, GitHub in a new tab
 * (the fallback, right for a real repo). After the page has drawn, a lazy check
 * (./link-checks.ts) asks whether it has a TeamSync page; if it does, the link
 * changes in place to open that page in the same tab.
 *
 * In the demo copy the sample repos don't exist on GitHub, so a link never
 * points there: until its check answers it is plain text, and if it has no
 * TeamSync page it stays plain text, which shows the demo toast when tapped
 * (the file text for a file, Q9's text for anything else). A tap before the
 * check answers asks at once, then opens the page or shows the toast.
 *
 * Nothing points at GitHub before the page is hydrated either: the server's
 * HTML (and the hydration render) draws the link with no `href`, so the demo
 * copy's HTML never holds one of its links.
 */

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import { showDemoToast, useIsDemo } from '@/components/demo/demo-client';
import { DEMO_FILE_LINK_TOAST, DEMO_LINK_TOAST } from '@/lib/demo';
import { demoToastKind, parseGithubUrl, type GithubTarget } from '@/lib/github-links';
import { peekResolution, resolveGithubLink } from './link-checks';

const noSubscription = () => () => undefined;

/** False on the server and in the hydration render, true after (and in client-only renders). */
export function useHydrated(): boolean {
  return useSyncExternalStore(noSubscription, () => true, () => false);
}

/** A link's TeamSync page: undefined while unchecked, null when there is none. */
export function useTeamSyncHref(
  href: string,
  target: GithubTarget | null,
): [string | null | undefined, () => Promise<string | null>] {
  const [answer, setAnswer] = useState<{ href: string; value: string | null } | null>(() => {
    const known = target ? peekResolution(href) : null;
    return known === undefined ? null : { href, value: known };
  });

  useEffect(() => {
    if (!target) return;
    let live = true;
    void resolveGithubLink(href, target).then((value) => {
      if (live) setAnswer({ href, value });
    });
    return () => {
      live = false;
    };
  }, [href, target]);

  const resolveNow = useCallback(async () => {
    if (!target) return null;
    const value = await resolveGithubLink(href, target, true);
    setAnswer({ href, value });
    return value;
  }, [href, target]);

  if (!target) return [null, resolveNow];
  return [answer && answer.href === href ? answer.value : undefined, resolveNow];
}

/** The demo toast for a link with no TeamSync page. */
export function demoLinkToast(target: GithubTarget | null): string {
  return demoToastKind(target) === 'file' ? DEMO_FILE_LINK_TOAST : DEMO_LINK_TOAST;
}

/**
 * Plain text standing in for a link in the demo copy: tapping it (or Enter /
 * Space) runs `onTap`, which shows the demo toast or, for an unchecked link,
 * asks first.
 */
export function DemoLinkText({
  onTap,
  className,
  children,
  testId,
  path,
}: {
  onTap: () => void;
  className?: string;
  children: ReactNode;
  testId?: string;
  path?: string;
}) {
  return (
    <span
      role="button"
      tabIndex={0}
      data-link="demo-text"
      data-testid={testId}
      data-path={path}
      className={className}
      onClick={(e) => {
        e.preventDefault();
        onTap();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onTap();
        }
      }}
    >
      {children}
    </span>
  );
}

/** In the demo copy: open `teamSyncHref` once known, otherwise show the toast. */
export async function demoTap(
  known: string | null | undefined,
  resolveNow: () => Promise<string | null>,
  toast: string,
): Promise<void> {
  const page = known === undefined ? await resolveNow() : known;
  if (page) window.location.assign(page);
  else showDemoToast(toast);
}

interface GithubLinkProps {
  href?: string;
  className?: string;
  children?: ReactNode;
}

function GithubAwareLink({ href, target, className, children }: { href: string; target: GithubTarget; className?: string; children?: ReactNode }) {
  const hydrated = useHydrated();
  const demo = useIsDemo();
  const [page, resolveNow] = useTeamSyncHref(href, target);

  if (!hydrated) {
    return (
      <a className={className} data-link="pending">
        {children}
      </a>
    );
  }
  if (page) {
    // Same tab, no prefetch: a page of links never fetches every project.
    return (
      <Link href={page} prefetch={false} className={className} data-link="teamsync">
        {children}
      </Link>
    );
  }
  if (!demo) {
    return (
      <a href={href} target="_blank" rel="noopener noreferrer" className={className} data-link="github">
        {children}
      </a>
    );
  }
  return (
    <DemoLinkText onTap={() => void demoTap(page, resolveNow, demoLinkToast(target))}>{children}</DemoLinkText>
  );
}

/**
 * A link that may point at github.com: rendered by the markdown renderer for
 * every link (threads, replies, repo files, the project body, changelogs,
 * modules) and by the module file list. Links to anywhere else render exactly
 * as before (a new tab).
 */
export default function GithubLink({ href, className, children }: GithubLinkProps) {
  const target = useMemo(() => parseGithubUrl(href), [href]);
  if (!target || href === undefined) {
    return (
      <a href={href} target="_blank" rel="noopener noreferrer" className={className}>
        {children}
      </a>
    );
  }
  return (
    <GithubAwareLink href={href} target={target} className={className}>
      {children}
    </GithubAwareLink>
  );
}
