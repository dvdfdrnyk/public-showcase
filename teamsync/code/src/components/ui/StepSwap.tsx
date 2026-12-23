'use client';

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type HTMLAttributes,
  type ReactNode,
} from 'react';
import { DURATION, motionMs, prefersReducedMotion } from '@/lib/motion';

/**
 * A wizard's steps swapping in place (v2.0.10 motion pass,
 * `david-teamsync-motion-polish.md` row 9, "Wizard steps"): the old step fades
 * out, the height moves to the new step's, then the new step fades in. 200 ms
 * in all (`--motion-slow`), about 67 / 66 / 67, CSS ease-in-out.
 *
 * - `stepKey` names the step; `children` is the current step's content. When
 *   the key changes, the old step's last content stays on screen while it
 *   fades out, then the new step mounts (keyed, so it starts fresh).
 * - **Focus moves to the new step** (the step's wrapper, `tabIndex={-1}`)
 *   when the old step took the focus with it (the Next button that was
 *   clicked); a field the new step focuses itself keeps it.
 * - The modal around it stays centered: its panel re-centers as the height
 *   moves.
 * - Reduced motion: the swap is instant, and focus still moves.
 *
 * `data-state`: `idle`, `out`, `resize` or `in`.
 */

export type StepSwapPhase = 'idle' | 'out' | 'resize' | 'in';

/** One third of row 9's 200 ms: the fade out, the height, the fade in. */
const THIRD_CSS = 'calc(var(--motion-slow) / 3)';
const THIRD_MS = DURATION.slow / 3;
const EASE = 'var(--motion-ease-css-in-out)';

export interface StepSwapProps extends Omit<HTMLAttributes<HTMLDivElement>, 'children'> {
  stepKey: string | number;
  children?: ReactNode;
  /** Classes for the step's own wrapper (the one that takes focus). */
  stepClassName?: string;
  /**
   * Move focus to the new step when the old one took it away. Default true
   * (wizard steps); false for a line of text that changes (no tab stop).
   */
  focusStep?: boolean;
}

export default function StepSwap({
  stepKey,
  children,
  stepClassName = '',
  focusStep = true,
  style,
  ...rest
}: StepSwapProps) {
  const [shownKey, setShownKey] = useState(stepKey);
  const [phase, setPhase] = useState<StepSwapPhase>('idle');
  // The shown step's last content, for its fade out.
  const [kept, setKept] = useState<ReactNode>(children);
  // A focus move owed to the step that just mounted.
  const [focusOwed, setFocusOwed] = useState(0);

  const containerRef = useRef<HTMLDivElement>(null);
  const stepRef = useRef<HTMLDivElement>(null);
  const fromHeight = useRef(0);
  const latestKey = useRef(stepKey);

  useLayoutEffect(() => {
    latestKey.current = stepKey;
  });

  let currentPhase = phase;
  let currentShownKey = shownKey;
  if (stepKey !== shownKey && phase !== 'out') {
    if (prefersReducedMotion()) {
      // Instant: the new step now.
      currentShownKey = stepKey;
      setShownKey(stepKey);
      setFocusOwed((n) => n + 1);
      if (phase !== 'idle') {
        currentPhase = 'idle';
        setPhase('idle');
      }
    } else {
      currentPhase = 'out';
      setPhase('out');
    }
  } else if (stepKey === shownKey && phase !== 'out' && kept !== children) {
    setKept(children);
  }

  // The old step's height, before anything changes.
  useLayoutEffect(() => {
    if (phase !== 'out') return;
    fromHeight.current = containerRef.current?.offsetHeight ?? 0;
    const timer = setTimeout(() => {
      setShownKey(latestKey.current);
      setPhase('resize');
      setFocusOwed((n) => n + 1);
    }, motionMs(THIRD_MS));
    return () => clearTimeout(timer);
  }, [phase]);

  // The height moves from the old step's to the new one's, then the new step
  // fades in; the height is let go (auto) once it has arrived.
  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    if (phase === 'resize') {
      // The new step's height (with the container's own padding), before
      // the old height is put back to start from.
      container.style.transition = 'none';
      container.style.height = '';
      const to = container.offsetHeight;
      container.style.height = `${fromHeight.current}px`;
      void container.offsetHeight; // start from the old height
      container.style.transition = `height ${THIRD_CSS} ${EASE}`;
      container.style.height = `${to}px`;
    } else if (phase === 'idle' || phase === 'in') {
      container.style.height = '';
      container.style.transition = '';
    }
  }, [phase]);

  useEffect(() => {
    if (phase !== 'resize' && phase !== 'in') return;
    const timer = setTimeout(() => setPhase(phase === 'resize' ? 'in' : 'idle'), motionMs(THIRD_MS));
    return () => clearTimeout(timer);
  }, [phase]);

  // Focus to the new step, when the old one took it away (focus fell to the page).
  useLayoutEffect(() => {
    if (focusOwed === 0 || !focusStep) return;
    const active = typeof document !== 'undefined' ? document.activeElement : null;
    if (!active || active === document.body) stepRef.current?.focus({ preventScroll: true });
  }, [focusOwed, focusStep]);

  const out = currentPhase === 'out';
  const hidden = out || currentPhase === 'resize';

  return (
    <div
      {...rest}
      ref={containerRef}
      data-state={currentPhase}
      data-step={String(currentShownKey)}
      style={{ ...style, overflow: currentPhase === 'idle' ? undefined : 'hidden' }}
    >
      <div
        key={String(currentShownKey)}
        ref={stepRef}
        tabIndex={focusStep ? -1 : undefined}
        className={`outline-none ${stepClassName}`}
        style={{
          opacity: hidden ? 0 : 1,
          transition: currentPhase === 'resize' ? 'none' : `opacity ${THIRD_CSS} ${EASE}`,
        }}
      >
        {out ? kept : children}
      </div>
    </div>
  );
}

export { StepSwap };
