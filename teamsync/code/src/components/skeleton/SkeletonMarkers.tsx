'use client';

import { useEffect, useLayoutEffect } from 'react';
import {
  clearSkeletonShown,
  fitSkeletons,
  markSkeletonShown,
  pagePainted,
  SK_SHOWN_CLEAR_MS,
  type SkeletonRoute,
} from '@/lib/skeleton';

/**
 * In a route's loading.tsx: marks the route's skeleton as drawn on an in-app
 * page change (the full load's mark is the inline script beside it), and
 * clears the mark shortly after the skeleton goes, once the page's ghost has
 * faded (lib/skeleton.ts). Renders nothing.
 */
export function SkeletonShownMarker({ route }: { route: SkeletonRoute }) {
  useEffect(() => {
    // The next frame draws the skeleton, if it is still here by then (on a
    // full load, once the page has painted at all).
    let frame = 0;
    const tick = () => {
      frame = requestAnimationFrame(() => {
        if (pagePainted()) markSkeletonShown(route);
        else tick();
      });
    };
    tick();
    return () => {
      cancelAnimationFrame(frame);
      setTimeout(() => clearSkeletonShown(route), SK_SHOWN_CLEAR_MS);
    };
  }, [route]);
  return null;
}

/**
 * Beside a page's ghost: clears the route's mark once the ghost has faded,
 * for a full load whose skeleton never hydrated. Renders nothing.
 */
export function GhostClear({ route }: { route: SkeletonRoute }) {
  useEffect(() => {
    const timer = setTimeout(() => clearSkeletonShown(route), SK_SHOWN_CLEAR_MS);
    return () => clearTimeout(timer);
  }, [route]);
  return null;
}

/**
 * In every skeleton: D2 (v2.0.11), hides the items past the fold when it
 * mounts, before the browser paints it (lib/skeleton.ts `fitSkeletons`). On a
 * full load the inline script beside it has done this already, as the page
 * was parsed. Renders nothing.
 */
export function SkeletonFit() {
  useLayoutEffect(() => {
    fitSkeletons();
  }, []);
  return null;
}
