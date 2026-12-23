'use client';

import { useState, type CSSProperties } from 'react';

/**
 * TeamSync's TODAY check (v2.0.10 B5): the one check the TODAY toggle (row 7)
 * and the save status (row 6) both draw.
 *
 * The draw is 350 ms (`--motion-draw`, the one exception to the 200 ms cap),
 * ease-out, and it is apart from any entry: the check itself never fades (the
 * old 250 ms svg fade ran with the draw and hid it, B5). `delay` starts it once
 * the container's own motion is over, e.g. `var(--motion-base)` after the
 * TODAY pill's 150 ms widening; until then the path is undrawn. Under reduced
 * motion (globals.css) the draw takes no time and the check appears drawn.
 *
 * It draws when `drawn` turns on. One that is already on when it first
 * renders (a project that was today when the page loaded) shows drawn, with
 * no animation, unless `drawOnMount` is set (the save status mounts a new
 * check for each "Saved").
 *
 * The size follows the parent: 1em square unless a class or style sets it.
 */
export interface DrawCheckProps {
  /** Drawn (true) or not shown at all (false). */
  drawn: boolean;
  /** A CSS time before the draw starts: a token, e.g. `var(--motion-base)`. */
  delay?: string;
  /** Draw it when it first renders drawn (default false: show it drawn). */
  drawOnMount?: boolean;
  className?: string;
  style?: CSSProperties;
}

/** The check's path: TeamSync's TODAY check, unchanged (viewBox 0 0 14 14). */
export const DRAW_CHECK_PATH = 'M 2 7 L 6 11 L 12 3';
/** Longer than the path, so the dash hides it all while it's undrawn. */
const DASH = 20;

export default function DrawCheck({ drawn, delay, drawOnMount = false, className, style }: DrawCheckProps) {
  // Whether it has been off since it mounted (or should draw on mount): from
  // then on, every turn to drawn plays the draw. React's "adjust state when a
  // prop changes" pattern: set while rendering, never in an effect.
  const [armed, setArmed] = useState(!drawn || drawOnMount);
  if (!drawn && !armed) setArmed(true);
  const animate = drawn && armed;

  const svgStyle = delay
    ? ({ ...style, '--draw-check-delay': delay } as CSSProperties)
    : style;
  return (
    <svg
      width="1em"
      height="1em"
      viewBox="0 0 14 14"
      fill="none"
      aria-hidden="true"
      focusable="false"
      className={className}
      style={svgStyle}
      data-drawn={drawn ? '' : undefined}
    >
      <path
        d={DRAW_CHECK_PATH}
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="butt"
        strokeLinejoin="miter"
        style={{ strokeDasharray: DASH, strokeDashoffset: drawn ? 0 : DASH }}
        className={animate ? 'animate-draw-check' : undefined}
      />
    </svg>
  );
}
