'use client';

/**
 * A github.com link with no TeamSync page by its nature: installing the GitHub
 * App, asking for repo access, a commit, a GitHub settings page (v2.0.10 row 8:
 * "github only links are the exception; they should open in a new tab").
 *
 * In the team app it opens GitHub in a new tab, as it always has. In the demo
 * copy it is plain text, and tapping it shows Q9's toast ("Demo copy: this
 * link goes to a sample repo that only exists in this demo, so there is no
 * page to open."): the demo's repos don't exist on GitHub, and the demo copy
 * never sends anyone there. Before hydration it has no `href` (see GithubLink).
 */

import type { CSSProperties, ReactNode } from 'react';
import { showDemoToast, useIsDemo } from '@/components/demo/demo-client';
import { DEMO_LINK_TOAST } from '@/lib/demo';
import { DemoLinkText, useHydrated } from './GithubLink';

interface GithubOnlyLinkProps {
  href: string;
  className?: string;
  style?: CSSProperties;
  children?: ReactNode;
  'data-testid'?: string;
}

export default function GithubOnlyLink({ href, className, style, children, ...rest }: GithubOnlyLinkProps) {
  const hydrated = useHydrated();
  const demo = useIsDemo();
  if (hydrated && demo) {
    return <DemoLinkText onTap={() => showDemoToast(DEMO_LINK_TOAST)}>{children}</DemoLinkText>;
  }
  return (
    <a
      href={hydrated ? href : undefined}
      target="_blank"
      rel="noopener noreferrer"
      className={className}
      style={style}
      data-link={hydrated ? 'github' : 'pending'}
      data-testid={rest['data-testid']}
    >
      {children}
    </a>
  );
}
