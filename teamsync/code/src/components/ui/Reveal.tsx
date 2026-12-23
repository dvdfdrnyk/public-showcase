'use client';

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ElementType,
  type HTMLAttributes,
  type ReactNode,
  type Ref,
  type RefObject,
} from 'react';
import { DURATION, motionMs, prefersReducedMotion } from '@/lib/motion';
import { isScrollLocked, popoverZIndex } from './overlay-stack';
import { useOverlayDepth } from './overlay-context';

/**
 * The downward reveal (v2.0.10 motion pass, `david-teamsync-motion-polish.md`
 * rows 5a, 5b and 5d): fade + reveal downward, a clip from the top edge down,
 * 100 ms (`--motion-quick`), CSS ease-in-out. The exit plays it backwards.
 *
 * - **It keeps its last children through the exit,** so a list that empties
 *   as it closes (the last tag picked, the @mention query gone) still has
 *   something to fade out.
 * - **It ends at `clip-path: none`,** so a dropdown's shadow isn't clipped
 *   once it is open (a clip can't animate to or from `none`, so it reveals
 *   between two insets and lets go at the end, and takes the inset back for
 *   one frame before it closes).
 * - **`inFlow`:** a bar in the page's flow (the threads search) also opens
 *   its own height over the same 100 ms (grid rows 0fr to 1fr), so nothing
 *   below it jumps.
 * - **`anchor` (Q7):** a dropdown lifted out of its modal's clipping:
 *   `position: fixed` under its field (never flipped), as wide as the field,
 *   following it as the page or the modal scrolls, one z above the overlay it
 *   is in (`popoverZIndex`). It stays in the field's DOM, so the field's
 *   outside-click check and the overlay's focus trap still see it, and no
 *   ancestor's overflow can cut it off (only a transform could, and no
 *   overlay panel has one).
 * - **`keepMounted`:** stays in the page while closed (hidden, clipped,
 *   `inert`), for content a test or a form needs to keep.
 * - Reduced motion: instant (no frame in between, gone in the same render).
 *
 * `data-state` is the phase: `enter` / `entering` / `open` / `leave` /
 * `leaving` / `closed`.
 */

export type RevealPhase = 'closed' | 'enter' | 'entering' | 'open' | 'leave' | 'leaving';

/** The reveal's clip while hidden: nothing below the top edge (the shadow's sides are left room). */
export const REVEAL_CLIP_CLOSED = 'inset(0 -40px 100% -40px)';
/** While revealing: the whole box (and the shadow's sides and top). */
export const REVEAL_CLIP_OPEN = 'inset(-16px -40px 0 -40px)';

const EASE = 'var(--motion-ease-css-in-out)';
const DUR = 'var(--motion-quick)';
const REVEAL_TRANSITION = `opacity ${DUR} ${EASE}, clip-path ${DUR} ${EASE}`;

function nextFrame(callback: () => void): () => void {
  if (typeof requestAnimationFrame === 'function') {
    const id = requestAnimationFrame(callback);
    return () => cancelAnimationFrame(id);
  }
  const id = setTimeout(callback, 0);
  return () => clearTimeout(id);
}

/**
 * The reveal's phase for `open`. Closed or open on its first render with no
 * entrance (nothing to animate from); each change after that plays.
 */
export function useRevealPhase(open: boolean, exitMs: number = DURATION.quick): RevealPhase {
  const [phase, setPhase] = useState<RevealPhase>(open ? 'open' : 'closed');
  const [prevOpen, setPrevOpen] = useState(open);

  let current = phase;
  if (open !== prevOpen) {
    setPrevOpen(open);
    const instant = prefersReducedMotion();
    if (open) {
      // Mid-exit: turn straight back (the clip is still an inset).
      current = instant ? 'open' : phase === 'leaving' || phase === 'leave' ? 'entering' : 'enter';
    } else {
      // From open (clip: none): take the inset back for a frame first.
      current = instant || phase === 'enter' || phase === 'closed' ? 'closed' : phase === 'open' ? 'leave' : 'leaving';
    }
    setPhase(current);
  }

  useEffect(() => {
    if (phase === 'enter') return nextFrame(() => setPhase('entering'));
    if (phase === 'leave') return nextFrame(() => setPhase('leaving'));
    if (phase === 'entering' || phase === 'leaving') {
      const done = phase === 'entering' ? 'open' : 'closed';
      const timer = setTimeout(() => setPhase(done), motionMs(exitMs));
      return () => clearTimeout(timer);
    }
  }, [phase, exitMs]);

  return current;
}

/** The styles for a phase: opacity, the clip, and the transition. */
export function revealStyle(phase: RevealPhase): CSSProperties {
  const visible = phase === 'entering' || phase === 'open' || phase === 'leave';
  return {
    opacity: visible ? 1 : 0,
    clipPath: phase === 'open' ? 'none' : visible ? REVEAL_CLIP_OPEN : REVEAL_CLIP_CLOSED,
    transition: REVEAL_TRANSITION,
    pointerEvents: phase === 'leave' || phase === 'leaving' ? 'none' : undefined,
  };
}

export interface AnchorOptions {
  /** Space between the field and the list, px. Default 4 (Tailwind's `mt-1`). */
  gap?: number;
  /** The list's tallest, px; it is also kept inside the viewport. Default 192 (`max-h-48`). */
  maxHeight?: number;
  /** z-index; default one above the overlay it is in (`popoverZIndex`). */
  zIndex?: number;
}

/**
 * The nearest ancestor that scrolls vertically, else the page's scroller,
 * unless an overlay has locked the page (never scroll the page behind it).
 */
function scrollParentOf(el: HTMLElement): HTMLElement | null {
  for (let node = el.parentElement; node; node = node.parentElement) {
    const { overflowY } = getComputedStyle(node);
    if ((overflowY === 'auto' || overflowY === 'scroll') && node.scrollHeight > node.clientHeight) return node;
  }
  if (isScrollLocked()) return null;
  return (document.scrollingElement as HTMLElement | null) ?? null;
}

/**
 * Pins the returned ref's element under `anchor` with `position: fixed`
 * while `active`: as wide as the anchor, `gap` below it, never flipped above,
 * its height kept inside the viewport. Follows any scroll (the page, a
 * modal's scroller) and resize. Writes the styles straight to the element
 * (no re-render per scroll).
 */
export function useAnchoredPosition(
  anchor: RefObject<HTMLElement | null> | undefined,
  active: boolean,
  { gap = 4, maxHeight = 192 }: AnchorOptions = {},
): RefObject<HTMLElement | null> {
  const floating = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (!active || !anchor) return;
    const place = () => {
      const a = anchor.current;
      const el = floating.current;
      if (!a || !el) return;
      const r = a.getBoundingClientRect();
      const top = r.bottom + gap;
      el.style.position = 'fixed';
      el.style.top = `${top}px`;
      el.style.left = `${r.left}px`;
      el.style.width = `${r.width}px`;
      el.style.marginTop = '0px';
      // Below the field, never above it: shorter (it scrolls inside) when the
      // viewport ends sooner, but never under 3 rows.
      const room = (typeof window !== 'undefined' ? window.innerHeight : top + maxHeight) - top - 8;
      el.style.maxHeight = `${Math.max(Math.min(maxHeight, room), Math.min(maxHeight, 96))}px`;
    };
    place();
    // On opening, a field near the bottom edge: rather than flip the list
    // above it, scroll what the field sits in (the modal's scroller, or the
    // page) just enough for the list to fit below it, as far as it can.
    const a = anchor.current;
    const el = floating.current;
    if (a && el && typeof window !== 'undefined') {
      const wanted = Math.min(maxHeight, el.scrollHeight);
      const overflow = a.getBoundingClientRect().bottom + gap + wanted + 8 - window.innerHeight;
      const scroller = overflow > 0 ? scrollParentOf(a) : null;
      if (scroller) {
        scroller.scrollTop += overflow;
        place();
      }
    }
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(place) : null;
    if (anchor.current) ro?.observe(anchor.current);
    return () => {
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
      ro?.disconnect();
    };
  }, [active, anchor, gap, maxHeight]);
  return floating;
}

type RevealTag = 'div' | 'ul' | 'p';

type DataAttributes = { [key: `data-${string}`]: string | undefined };

export interface RevealProps extends Omit<HTMLAttributes<HTMLElement>, 'children'>, DataAttributes {
  open: boolean;
  children?: ReactNode;
  /** The element: `div` (default), `ul` for a list, `p` for a one-line notice. */
  as?: RevealTag;
  /** Stay in the page while closed (hidden, clipped and `inert`). */
  keepMounted?: boolean;
  /** In the page's flow: the bar's own height opens and closes over the same 100 ms. */
  inFlow?: boolean;
  /** Classes for the in-flow wrapper (its margins). */
  wrapperClassName?: string;
  /** Lift a dropdown out of its modal's clipping: fixed under this field (Q7). */
  anchor?: RefObject<HTMLElement | null>;
  anchorOptions?: AnchorOptions;
  ref?: Ref<HTMLElement>;
}

function assignRef<T>(ref: Ref<T> | undefined, value: T | null): void {
  if (!ref) return;
  if (typeof ref === 'function') ref(value);
  else (ref as { current: T | null }).current = value;
}

export default function Reveal({
  open,
  children,
  as = 'div',
  keepMounted = false,
  inFlow = false,
  wrapperClassName = '',
  anchor,
  anchorOptions,
  style,
  ref,
  ...rest
}: RevealProps) {
  const phase = useRevealPhase(open);
  const mounted = phase !== 'closed';
  const depth = useOverlayDepth();

  // The last children shown while open, for the exit.
  const [kept, setKept] = useState<ReactNode>(open ? children : null);
  if (open && kept !== children) setKept(children);
  // Gone: drop them so nothing holds on to them.
  if (!open && !mounted && kept !== null) setKept(null);

  const elementRef = useAnchoredPosition(anchor, !!anchor && mounted, anchorOptions);

  if (!mounted && !keepMounted) return null;

  const Tag = as as ElementType;
  // A kept-mounted bar always shows its live content (its fields stay
  // controlled); a dropdown shows its last open content while it leaves.
  const content = open || keepMounted ? children : kept;
  const anchored: CSSProperties | undefined = anchor
    ? { position: 'fixed', zIndex: anchorOptions?.zIndex ?? popoverZIndex(depth) }
    : undefined;

  const element = (
    <Tag
      {...rest}
      ref={(node: HTMLElement | null) => {
        elementRef.current = node;
        assignRef(ref, node);
      }}
      data-state={phase}
      inert={!open && !inFlow ? true : undefined}
      style={{ ...anchored, ...style, ...revealStyle(phase) }}
    >
      {content}
    </Tag>
  );

  if (!inFlow) return element;

  const rowsOpen = phase === 'entering' || phase === 'open' || phase === 'leave';
  return (
    <div
      className={wrapperClassName}
      data-reveal-wrapper=""
      inert={!open ? true : undefined}
      style={{
        display: 'grid',
        gridTemplateRows: rowsOpen ? '1fr' : '0fr',
        transition: `grid-template-rows ${DUR} ${EASE}`,
      }}
    >
      <div style={{ overflow: 'hidden', minHeight: 0 }}>{element}</div>
    </div>
  );
}

export { Reveal };
