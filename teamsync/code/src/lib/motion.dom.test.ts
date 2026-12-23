// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest';
import { DURATION, motionMs, prefersReducedMotion } from './motion';
import { setReducedMotion } from '@/test-utils/reduced-motion';

/** prefersReducedMotion and motionMs in a browser-like page (jsdom). */

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('prefersReducedMotion in the page', () => {
  it('follows the system setting', () => {
    setReducedMotion(true);
    expect(prefersReducedMotion()).toBe(true);
    setReducedMotion(false);
    expect(prefersReducedMotion()).toBe(false);
  });

  it('does not crash without matchMedia (plain jsdom), and says no', () => {
    vi.stubGlobal('matchMedia', undefined);
    expect(window.matchMedia).toBeUndefined();
    expect(prefersReducedMotion()).toBe(false);
    expect(motionMs(DURATION.base)).toBe(DURATION.base);
  });

  it('does not crash when matchMedia throws, and says no', () => {
    vi.stubGlobal('matchMedia', () => {
      throw new Error('not supported');
    });
    expect(prefersReducedMotion()).toBe(false);
  });
});

describe('motionMs', () => {
  it('is 0 under reduced motion, so a timer tied to a CSS duration waits for nothing', () => {
    setReducedMotion(true);
    expect(motionMs(DURATION.base)).toBe(0);
  });

  it('is the duration otherwise', () => {
    setReducedMotion(false);
    expect(motionMs(DURATION.slow)).toBe(200);
  });
});

describe('the test setup (src/test/setup-reduced-motion.ts)', () => {
  it('defaults jsdom tests to reduced motion, and answers other media queries with no match', () => {
    expect(window.matchMedia('(prefers-reduced-motion: reduce)').matches).toBe(true);
    expect(window.matchMedia('(prefers-reduced-motion)').matches).toBe(true);
    expect(window.matchMedia('(prefers-reduced-motion: no-preference)').matches).toBe(false);
    expect(window.matchMedia('(max-width: 767.98px)').matches).toBe(false);
  });
});
