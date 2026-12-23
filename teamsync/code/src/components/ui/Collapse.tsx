'use client';

import { useState, type HTMLAttributes, type ReactNode } from 'react';
import { DURATION } from '@/lib/motion';
import { usePresence } from '@/hooks/usePresence';

/**
 * A block that opens and closes its height smoothly (v2.0.10 motion pass,
 * `david-teamsync-motion-polish.md` row 9 and B3): opening is the height, then
 * the fade; closing is the fade, then the height. 200 ms in all
 * (`--motion-slow`), about 100 + 100, CSS ease-in-out.
 *
 * - The height is grid rows `0fr` to `1fr`, so it needs no measuring.
 * - **Closed, it is `inert`:** its fields and buttons leave the Tab order and
 *   the accessibility tree, though it stays in the page (a form's state and
 *   the tests that read a collapsed card's fields keep working).
 * - **`unmountOnClose`:** the content mounts when it opens and leaves the page
 *   once it has closed (a line that only exists in one mode, an error). It
 *   keeps its last content while it closes, so an error that clears still has
 *   something to fade out.
 * - The toggle that drives it sets `aria-expanded` (and `aria-controls` with
 *   this block's `id`).
 * - Reduced motion: instant (the `globals.css` block; the unmount waits 0).
 *
 * `data-state`: `opening`, `open`, `closing` or `closed`.
 */

/** Each half of row 9's 200 ms: the height, then the fade. */
const HALF = 'calc(var(--motion-slow) / 2)';
const EASE = 'var(--motion-ease-css-in-out)';

/** How long a close takes, for a caller that waits for it. */
export const COLLAPSE_MS = DURATION.slow;

export interface CollapseProps extends Omit<HTMLAttributes<HTMLDivElement>, 'children'> {
  open: boolean;
  children?: ReactNode;
  /** Mount the content only while it shows (and while it closes). */
  unmountOnClose?: boolean;
  /** Classes for the clipping wrapper around the content. */
  innerClassName?: string;
  /**
   * Open on its first render: play the opening (a row just added) rather
   * than show it at once (content that was already there). Default false.
   */
  appear?: boolean;
}

export default function Collapse({
  open,
  children,
  unmountOnClose = false,
  innerClassName = '',
  appear = false,
  style,
  ...rest
}: CollapseProps) {
  // Open on its first render: shown at once (nothing to animate from), unless `appear`.
  const presence = usePresence(open, COLLAPSE_MS, { appear });
  const shown = presence.shown;

  // The last content shown while open, for an unmounting close.
  const [kept, setKept] = useState<ReactNode>(open ? children : null);
  if (open && kept !== children) setKept(children);
  if (!open && !presence.mounted && kept !== null) setKept(null);

  // Unmounting: nothing at all once closed, so a parent's gap or margin
  // doesn't count an empty block.
  if (unmountOnClose && !presence.mounted) return null;
  const content = !unmountOnClose || open ? children : kept;

  return (
    <div
      {...rest}
      data-collapse=""
      data-state={presence.status}
      style={{
        ...style,
        display: 'grid',
        gridTemplateRows: shown ? '1fr' : '0fr',
        // Opening: the height first; closing: after the fade.
        transition: `grid-template-rows ${HALF} ${EASE} ${shown ? '0ms' : HALF}`,
      }}
    >
      <div
        className={innerClassName}
        inert={!open ? true : undefined}
        style={{
          overflow: 'hidden',
          minHeight: 0,
          opacity: shown ? 1 : 0,
          // Opening: the fade after the height; closing: the fade first.
          transition: `opacity ${HALF} ${EASE} ${shown ? HALF : '0ms'}`,
        }}
      >
        {content}
      </div>
    </div>
  );
}

export { Collapse };
