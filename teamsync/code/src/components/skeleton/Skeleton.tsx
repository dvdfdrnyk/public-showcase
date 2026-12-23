/**
 * Row 10's skeleton pieces (v2.0.10 batch 6; `david-teamsync-motion-polish.md`
 * row 10: "built from each page's own layout, with the text masked").
 *
 * A page's skeleton is drawn from the same layout pieces as the page, with
 * placeholder data, so its blocks sit where the content will (V3: only data is
 * masked; headings, buttons and tab names stay readable). These are the
 * shared parts:
 * - `Mask`: one piece of data drawn as a shimmering bar the size of its
 *   placeholder text (globals.css `.sk-mask`);
 * - `SkeletonBody`: a skeleton's root, with its test id; it fades in when it
 *   is drawn (B6b);
 * - `RouteSkeleton`: in a route's loading.tsx, marks the route's skeleton as
 *   drawn (lib/skeleton.ts);
 * - `RouteGhost`: in the route's page, the copy of the skeleton that fades out
 *   over the content when the skeleton was drawn.
 *
 * Pure (no hooks, no `'use client'`): server pages, loading.tsx files and
 * client components all render them. Placeholders are fixed strings, so the
 * server and the client draw the same thing.
 */
import type { CSSProperties, ElementType, ReactNode } from 'react';
import { SKELETON_FIT_SCRIPT, skeletonShownScript, type SkeletonRoute } from '@/lib/skeleton';
import { GhostClear, SkeletonFit, SkeletonShownMarker } from './SkeletonMarkers';

/** One piece of data, masked: its placeholder text keeps the size, the bar hides it. */
export function Mask({
  children,
  as,
  className,
  style,
  skel,
}: {
  children?: ReactNode;
  as?: ElementType;
  className?: string;
  style?: CSSProperties;
  /** The `data-skel` key shared with the content it stands for. */
  skel?: string;
}) {
  const Tag: ElementType = as ?? 'span';
  return (
    <Tag className={className ? `sk-mask ${className}` : 'sk-mask'} style={style} data-skel={skel}>
      {children}
    </Tag>
  );
}

/**
 * Where a skeleton is drawn: `route` (a loading.tsx), `swap` (a page that
 * fetches its own data, SkeletonSwap) or `ghost` (the page's copy that fades
 * out over the content). `under` is a swap skeleton drawn under a route
 * ghost: it doesn't fade in, because the ghost already covers it.
 */
export type SkeletonVariant = 'route' | 'swap' | 'under' | 'ghost';

/**
 * A skeleton's root, with its test id (the release check's hook): every
 * skeleton's ends in `skeleton` (`projects-skeleton`). The ghost copy's is
 * `<id>-ghost`, so `[data-testid$="skeleton"]` finds only the skeletons
 * shown while loading. It fades in when it is drawn (B6b, 150 ms), except as
 * the ghost or under one.
 *
 * D2 (v2.0.11): its list items past the fold aren't drawn (lib/skeleton.ts
 * `fitSkeletons`): an inline script runs it where the server's HTML is
 * parsed, and SkeletonFit when it mounts in the browser.
 */
export function SkeletonBody({
  testId,
  variant = 'route',
  className,
  children,
}: {
  testId: `${string}skeleton`;
  variant?: SkeletonVariant;
  className?: string;
  children: ReactNode;
}) {
  const appear = variant === 'route' || variant === 'swap';
  const classes = [appear ? 'sk-root' : '', className ?? ''].filter(Boolean).join(' ');
  return (
    <div
      data-testid={variant === 'ghost' ? `${testId}-ghost` : testId}
      data-skeleton={variant}
      aria-hidden="true"
      inert
      className={classes || undefined}
    >
      {children}
      <script dangerouslySetInnerHTML={{ __html: SKELETON_FIT_SCRIPT }} />
      <SkeletonFit />
    </div>
  );
}

/** A route's loading.tsx: the skeleton, and the mark that says it was drawn. */
export function RouteSkeleton({ route, children }: { route: SkeletonRoute; children: ReactNode }) {
  return (
    <>
      <div data-sk-route={route}>{children}</div>
      <script dangerouslySetInnerHTML={{ __html: skeletonShownScript(route) }} />
      <SkeletonShownMarker route={route} />
    </>
  );
}

/**
 * A route's page: the ghost (a copy of the route's skeleton) over the content.
 * It shows, and fades out over 120 ms, only when the route's skeleton was
 * drawn (globals.css `.sk-ghost`). It covers the page's background too, so
 * the content appears to fade in under it.
 */
export function RouteGhost({
  route,
  skeleton,
  children,
}: {
  route: SkeletonRoute;
  skeleton: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="relative">
      <div className="sk-ghost" data-sk-ghost={route} aria-hidden="true" inert>
        {skeleton}
      </div>
      {children}
      <GhostClear route={route} />
    </div>
  );
}
