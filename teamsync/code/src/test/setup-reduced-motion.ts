/**
 * Vitest setup file: jsdom tests run with `prefers-reduced-motion: reduce` by default.
 *
 * jsdom has no `matchMedia`, so `prefersReducedMotion()` (src/lib/motion.ts)
 * would say false and the motion pass's exits would wait out their duration.
 * With reduce on, transitions are instant and components unmount at once, as
 * the tests written before v2.0.10 expect. Every other media query reports no
 * match, as when `matchMedia` was missing.
 *
 * A test that needs motion calls `setReducedMotion(false)` from
 * src/test-utils/reduced-motion.ts; it goes back to reduce after each test.
 * Test files in the default node environment are left alone (no window).
 */
import { afterAll, afterEach } from 'vitest';
import { resetReducedMotion, testMatchMedia } from '@/test-utils/reduced-motion';

const dom = (globalThis as { jsdom?: unknown }).jsdom;

if (dom && typeof window !== 'undefined') {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'matchMedia');
  Object.defineProperty(globalThis, 'matchMedia', {
    configurable: true,
    enumerable: true,
    writable: true,
    value: testMatchMedia,
  });

  afterEach(() => resetReducedMotion());

  afterAll(() => {
    if (original) Object.defineProperty(globalThis, 'matchMedia', original);
    else delete (globalThis as { matchMedia?: unknown }).matchMedia;
  });
}
