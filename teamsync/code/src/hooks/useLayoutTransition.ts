'use client';

import { LAYOUT_TRANSITION } from '@/lib/motion';
import { usePrefersReducedMotion } from './usePrefersReducedMotion';

const INSTANT = Object.freeze({ duration: 0 });

/**
 * The shared list transition for framer (`LAYOUT_TRANSITION`: 200 ms, gentle
 * in-out; B2 and 5e), or an instant one under reduced motion. framer's
 * `MotionConfig reducedMotion="user"` stops only transforms and layout; this
 * also stops the opacity that goes with them.
 */
export function useLayoutTransition(): typeof LAYOUT_TRANSITION | typeof INSTANT {
  return usePrefersReducedMotion() ? INSTANT : LAYOUT_TRANSITION;
}
