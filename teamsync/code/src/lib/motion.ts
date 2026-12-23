/**
 * The motion tokens: every duration and easing the app animates with, named
 * once (v2.0.10 motion pass, `david-teamsync-motion-polish.md`).
 *
 * The same values are CSS custom properties in `app/globals.css` (`--motion-*`),
 * for CSS and Tailwind (`duration-(--motion-base)`, `ease-(--motion-ease-snappy)`);
 * `motion.test.ts` keeps the two in step. Use these, never an inline number:
 * framer takes `DURATION_S` and `EASING`, CSS-in-JS takes `EASING_CSS`, and a
 * JS timer that waits for a CSS transition takes `motionMs(DURATION.x)`.
 *
 * The rules they come from:
 * - nothing runs longer than 200 ms (`DURATION.slow`), except the 350 ms check
 *   draw (`DURATION.draw`, B5) and loops (`DURATION.shimmer`);
 * - reduced motion is honored everywhere: see `REDUCED_MOTION_LOOPS` and the
 *   `@media (prefers-reduced-motion: reduce)` block in `globals.css`.
 *
 * Pure: no React and no `'use client'`, so server code, client code and tests
 * can all import it.
 */

/** Durations in milliseconds. */
export const DURATION = {
  /** 100 ms: the user menu (2a) and the downward reveals (5a, 5b, 5d). */
  quick: 100,
  /** 120 ms: a skeleton crossfading to its content (row 10). */
  crossfade: 120,
  /** 150 ms: toasts, modals, the drawer, the status and pills (rows 1, 2b, 3a, 5c, 6, 7, 8; B6b). */
  base: 150,
  /** 200 ms, the cap: B1, B4, B7, the wordmark crossfade (B6a), 5e, row 9 (200 ms in all). */
  slow: 200,
  /** 350 ms: the TODAY check drawing in (B5, rows 6 and 7), the one exception to the cap. */
  draw: 350,
  /** 1.1 s: one loop of the skeleton shimmer (row 10); loops are exempt from the cap. */
  shimmer: 1100,
} as const;

export type DurationName = keyof typeof DURATION;

/**
 * Easings as cubic-bezier control points (framer's `ease` takes these arrays).
 *
 * Two different curves are called "ease-in-out", so neither gets that name:
 * - `cssInOut` is the CSS keyword `ease-in-out`, `cubic-bezier(.42,0,.58,1)`,
 *   the spec's "CSS ease-in-out";
 * - `snappy` is `cubic-bezier(.4,0,.2,1)`, the spec's "snappy in-out". It is
 *   what Tailwind's `ease-in-out` class gives, so that class is never the
 *   spec's "CSS ease-in-out".
 */
export const EASING = {
  /** The CSS keyword `ease-in-out`: rows 1, 2b, 5a–5d, 6–10, B7. */
  cssInOut: [0.42, 0, 0.58, 1],
  /** Snappy in-out (Tailwind's `ease-in-out`): 2a, 3a, B1. */
  snappy: [0.4, 0, 0.2, 1],
  /** Gentle in-out: 5e and B2. */
  gentle: [0.65, 0, 0.35, 1],
  /** Ease-out as the round 2 samples drew it (Tailwind's `ease-out`): B4. */
  out: [0, 0, 0.2, 1],
} as const satisfies Record<string, readonly [number, number, number, number]>;

export type EasingName = keyof typeof EASING;

function bezier(points: readonly number[]): string {
  return `cubic-bezier(${points.join(', ')})`;
}

/** The easings as CSS `cubic-bezier(...)` strings, for inline styles. */
export const EASING_CSS: Readonly<Record<EasingName, string>> = Object.freeze({
  cssInOut: bezier(EASING.cssInOut),
  snappy: bezier(EASING.snappy),
  gentle: bezier(EASING.gentle),
  out: bezier(EASING.out),
});

/** The durations in seconds, for framer's `transition.duration`. */
export const DURATION_S: Readonly<Record<DurationName, number>> = Object.freeze({
  quick: DURATION.quick / 1000,
  crossfade: DURATION.crossfade / 1000,
  base: DURATION.base / 1000,
  slow: DURATION.slow / 1000,
  draw: DURATION.draw / 1000,
  shimmer: DURATION.shimmer / 1000,
});

/**
 * framer's transition for a list whose rows move, leave or come back:
 * 200 ms, gentle in-out. B2 (the Projects sort and the Today reorder) and 5e
 * (the memory rows a filter removes). Under reduced motion it becomes
 * `{ duration: 0 }` (`useLayoutTransition`).
 */
export const LAYOUT_TRANSITION = Object.freeze({
  duration: DURATION.slow / 1000,
  ease: [...EASING.gentle] as [number, number, number, number],
});

/** The CSS custom property that holds each duration (`globals.css`). */
export const DURATION_VAR: Readonly<Record<DurationName, string>> = Object.freeze({
  quick: '--motion-quick',
  crossfade: '--motion-crossfade',
  base: '--motion-base',
  slow: '--motion-slow',
  draw: '--motion-draw',
  shimmer: '--motion-shimmer',
});

/** The CSS custom property that holds each easing (`globals.css`). */
export const EASING_VAR: Readonly<Record<EasingName, string>> = Object.freeze({
  cssInOut: '--motion-ease-css-in-out',
  snappy: '--motion-ease-snappy',
  gentle: '--motion-ease-gentle',
  out: '--motion-ease-out',
});

/**
 * What loops do under reduced motion (Q1, David 2026-12-22: "Shimmer stops,
 * spinners turn"). `globals.css`'s reduced-motion block applies it to CSS;
 * `Confetti` skips itself.
 */
export const REDUCED_MOTION_LOOPS = Object.freeze({
  /** The skeleton shimmer stops: a still skeleton. */
  shimmer: 'stop',
  /** `animate-pulse` stops at rest. */
  pulse: 'stop',
  /** `animate-spin` spinners keep turning: they say work is going on. */
  spinner: 'turn',
  /** The Confetti burst is skipped (it isn't drawn at all). */
  confetti: 'skip',
} as const);

export const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

/**
 * True when the visitor's system asks for reduced motion. False on the server
 * and wherever `matchMedia` doesn't exist (jsdom has none unless a test adds
 * it), so it never throws.
 */
export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  try {
    return window.matchMedia(REDUCED_MOTION_QUERY).matches === true;
  } catch {
    return false;
  }
}

/**
 * The wait for a JS timer tied to a CSS duration: `ms`, or 0 under reduced
 * motion (when the CSS transition is instant too), so nothing waits invisibly
 * for an animation that no longer runs.
 */
export function motionMs(ms: number): number {
  return prefersReducedMotion() ? 0 : ms;
}
