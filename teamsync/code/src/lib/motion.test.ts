import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import path from 'path';
import {
  DURATION,
  DURATION_S,
  DURATION_VAR,
  EASING,
  EASING_CSS,
  EASING_VAR,
  REDUCED_MOTION_LOOPS,
  motionMs,
  prefersReducedMotion,
  type DurationName,
  type EasingName,
} from './motion';

/**
 * The motion tokens (acceptance hook 1): one module names every duration and
 * easing once, for TS, and globals.css holds the same values as CSS custom
 * properties. This keeps the two in step.
 */

const css = readFileSync(path.resolve(__dirname, '../app/globals.css'), 'utf8');
/** The stylesheet without its comments: only what the browser applies. */
const activeCss = css.replace(/\/\*[\s\S]*?\*\//g, '');

function rootVar(name: string): string | null {
  const root = activeCss.match(/:root\s*\{([\s\S]*?)\}/);
  if (!root) return null;
  const m = root[1].match(new RegExp(`${name.replace(/-/g, '\\-')}\\s*:\\s*([^;]+);`));
  return m ? m[1].trim() : null;
}

const squash = (s: string) => s.replace(/\s+/g, '');

describe('motion tokens', () => {
  it('names the agreed durations once each', () => {
    expect(DURATION).toEqual({ quick: 100, crossfade: 120, base: 150, slow: 200, draw: 350, shimmer: 1100 });
    expect(new Set(Object.values(DURATION)).size).toBe(Object.keys(DURATION).length);
  });

  it('keeps every duration within the 200 ms cap, except the check draw (B5) and the shimmer loop', () => {
    for (const [name, ms] of Object.entries(DURATION)) {
      if (name === 'draw' || name === 'shimmer') continue;
      expect(ms, name).toBeLessThanOrEqual(200);
    }
    expect(DURATION.draw).toBe(350);
  });

  it('names the agreed easings, with the two in-out curves apart', () => {
    expect(EASING_CSS).toEqual({
      cssInOut: 'cubic-bezier(0.42, 0, 0.58, 1)',
      snappy: 'cubic-bezier(0.4, 0, 0.2, 1)',
      gentle: 'cubic-bezier(0.65, 0, 0.35, 1)',
      out: 'cubic-bezier(0, 0, 0.2, 1)',
    });
    // "CSS ease-in-out" is the keyword's curve, never Tailwind's ease-in-out (the snappy one).
    expect(EASING.cssInOut).not.toEqual(EASING.snappy);
  });

  it('gives framer the same durations in seconds', () => {
    for (const name of Object.keys(DURATION) as DurationName[]) {
      expect(DURATION_S[name]).toBeCloseTo(DURATION[name] / 1000, 10);
    }
  });

  it('globals.css holds every duration as a --motion-* custom property, equal to the TS value', () => {
    for (const name of Object.keys(DURATION) as DurationName[]) {
      expect(rootVar(DURATION_VAR[name]), DURATION_VAR[name]).toBe(`${DURATION[name]}ms`);
    }
  });

  it('globals.css holds every easing as a --motion-ease-* custom property, equal to the TS value', () => {
    for (const name of Object.keys(EASING) as EasingName[]) {
      const value = rootVar(EASING_VAR[name]);
      expect(value, EASING_VAR[name]).not.toBeNull();
      expect(squash(value!)).toBe(squash(EASING_CSS[name]));
    }
  });

  it('states the loop rule under reduced motion (Q1: shimmer stops, spinners turn, Confetti skipped)', () => {
    expect(REDUCED_MOTION_LOOPS).toEqual({ shimmer: 'stop', pulse: 'stop', spinner: 'turn', confetti: 'skip' });
  });
});

describe('prefersReducedMotion and motionMs, on the server', () => {
  it('say no reduced motion where there is no window, without throwing', () => {
    expect(typeof window).toBe('undefined');
    expect(prefersReducedMotion()).toBe(false);
    expect(motionMs(DURATION.base)).toBe(DURATION.base);
  });
});
