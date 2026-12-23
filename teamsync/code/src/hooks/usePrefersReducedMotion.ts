'use client';

import { useSyncExternalStore } from 'react';
import { prefersReducedMotion, REDUCED_MOTION_QUERY } from '@/lib/motion';

function subscribe(onChange: () => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => {};
  let query: MediaQueryList;
  try {
    query = window.matchMedia(REDUCED_MOTION_QUERY);
  } catch {
    return () => {};
  }
  if (typeof query.addEventListener === 'function') {
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }
  // Older Safari: the MediaQueryList listener API.
  query.addListener?.(onChange);
  return () => query.removeListener?.(onChange);
}

/**
 * The visitor's reduced-motion setting, kept current if it changes while the
 * page is open. False on the server and in the first client render that
 * hydrates it, so server and client markup agree; true afterwards when the
 * system asks for reduced motion (src/lib/motion.ts `prefersReducedMotion`).
 */
export function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(subscribe, prefersReducedMotion, () => false);
}
