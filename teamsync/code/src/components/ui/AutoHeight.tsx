'use client';

import { useLayoutEffect, useRef, type HTMLAttributes, type ReactNode } from 'react';
import { DURATION, motionMs } from '@/lib/motion';

/**
 * A container whose height follows its content smoothly (v2.0.10 motion pass,
 * row 9, the Team chips: "the container's height only"): when the content
 * grows or shrinks (a chip moves between lists, the lists re-wrap, a
 * placeholder comes or goes), the container's height moves to the new one
 * over 200 ms (`--motion-slow`), CSS ease-in-out. The content itself doesn't
 * animate.
 *
 * Between changes the height is `auto` (nothing is clipped); only while it
 * moves is it an explicit height with `overflow: hidden`. Reduced motion, or
 * no `ResizeObserver`: it simply follows at once.
 */

const TRANSITION = 'height var(--motion-slow) var(--motion-ease-css-in-out)';

export interface AutoHeightProps extends Omit<HTMLAttributes<HTMLDivElement>, 'children'> {
  children?: ReactNode;
}

export default function AutoHeight({ children, ...rest }: AutoHeightProps) {
  const outerRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const outer = outerRef.current;
    const inner = innerRef.current;
    if (!outer || !inner || typeof ResizeObserver !== 'function') return;
    let last = inner.offsetHeight;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const settle = () => {
      outer.style.height = '';
      outer.style.overflow = '';
      outer.style.transition = '';
    };

    // Runs after layout and before paint, so the jump to the new height is
    // never drawn: the old height is put back and moves to the new one.
    const observer = new ResizeObserver(() => {
      const next = inner.offsetHeight;
      if (next === last) return;
      const ms = motionMs(DURATION.slow);
      if (ms === 0) {
        last = next;
        settle();
        return;
      }
      // Mid-move: start from where it is now; otherwise from the old height.
      const from = outer.style.height ? outer.getBoundingClientRect().height : last;
      outer.style.transition = 'none';
      outer.style.overflow = 'hidden';
      outer.style.height = `${from}px`;
      void outer.offsetHeight;
      outer.style.transition = TRANSITION;
      outer.style.height = `${next}px`;
      last = next;
      if (timer) clearTimeout(timer);
      timer = setTimeout(settle, ms);
    });
    observer.observe(inner);
    return () => {
      observer.disconnect();
      if (timer) clearTimeout(timer);
      settle();
    };
  }, []);

  return (
    <div {...rest} ref={outerRef} data-auto-height="">
      <div ref={innerRef}>{children}</div>
    </div>
  );
}

export { AutoHeight };
