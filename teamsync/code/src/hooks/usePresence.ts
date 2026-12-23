'use client';

import { useEffect, useState } from 'react';
import { motionMs, prefersReducedMotion } from '@/lib/motion';

/**
 * Presence: keep an element in the page while it animates out (v2.0.10 motion pass).
 *
 * `usePresence(open, exitMs)` says when to render an element that fades or
 * slides in and out:
 * - `mounted`: render it. True while `open`, and for `exitMs` after `open`
 *   turns false, so the exit can play.
 * - `shown`: give it its shown styles (opacity 1, etc.). False for the first
 *   frame after it opens, so the entrance transition has a starting point,
 *   and false from the moment it starts to close.
 * - `status`: the same as one word, for a `data-state` attribute.
 *
 * Under reduced motion (src/lib/motion.ts) nothing waits: it unmounts in the
 * same render that closes it, and one that opens is shown at once.
 *
 * `useLinger(value, exitMs)` is the same for content held in a nullable value
 * (a modal opened by `setEditing(project)` and closed by `setEditing(null)`):
 * it keeps the last value while the exit plays.
 *
 * Exit durations come from the tokens: `usePresence(open, DURATION.base)`.
 *
 * Written for the repo's react-hooks lint rules: no state is set directly in
 * an effect. Changes of `open` are handled while rendering (React's "adjust
 * state when a prop changes" pattern); the entrance frame and the exit timer
 * set state from their callbacks.
 */

export type PresenceStatus = 'closed' | 'opening' | 'open' | 'closing';

export interface Presence {
  /** Render the element: true while open and while its exit plays. */
  mounted: boolean;
  /** Apply the shown styles: false on its first frame and once it starts to close. */
  shown: boolean;
  /** `closed` (not rendered), `opening` (first frame), `open`, or `closing` (exit playing). */
  status: PresenceStatus;
}

export interface PresenceOptions {
  /**
   * Play the entrance when the element is already open on its first render
   * (default true: a toast or a list row that mounts open fades in). False
   * shows it at once, with nothing to animate, e.g. for content the server
   * rendered open.
   */
  appear?: boolean;
}

function nextFrame(callback: () => void): () => void {
  if (typeof requestAnimationFrame === 'function') {
    const id = requestAnimationFrame(callback);
    return () => cancelAnimationFrame(id);
  }
  const id = setTimeout(callback, 0);
  return () => clearTimeout(id);
}

export function usePresence(open: boolean, exitMs: number, options: PresenceOptions = {}): Presence {
  const appear = options.appear ?? true;
  const [prevOpen, setPrevOpen] = useState(open);
  const [exiting, setExiting] = useState(false);
  // The first render matches the server's (no client-only reads here).
  const [shown, setShown] = useState(open && !appear);

  // This render's values: React re-renders at once with the state set below,
  // and these keep this pass consistent with it (useLinger reads `mounted`).
  let exitingNow = exiting;
  let shownNow = shown;
  if (open !== prevOpen) {
    setPrevOpen(open);
    // Opening, reduced motion: shown at once; otherwise one frame in the start state first.
    // Closing, reduced motion (or no exit): gone in this same render.
    exitingNow = !open && motionMs(exitMs) > 0;
    shownNow = open && prefersReducedMotion();
    setExiting(exitingNow);
    setShown(shownNow);
  }

  // The entrance: one frame after it opens, switch to the shown styles.
  useEffect(() => {
    if (!open || shown) return;
    return nextFrame(() => setShown(true));
  }, [open, shown]);

  // The exit: unmount once it has played.
  useEffect(() => {
    if (!exiting) return;
    const timer = setTimeout(() => setExiting(false), motionMs(exitMs));
    return () => clearTimeout(timer);
  }, [exiting, exitMs]);

  const mounted = open || exitingNow;
  const isShown = open && shownNow;
  const status: PresenceStatus = !mounted ? 'closed' : !open ? 'closing' : isShown ? 'open' : 'opening';
  return { mounted, shown: isShown, status };
}

export interface Linger<T> extends Presence {
  /** The value to render: the current one, or the last one while the exit plays; null once gone. */
  value: T | null;
}

/**
 * `usePresence` for a nullable value: present while `value` is set, and the
 * last value is kept for `exitMs` after it is cleared, so the content stays
 * on screen while it fades out.
 */
export function useLinger<T>(value: T | null | undefined, exitMs: number, options: PresenceOptions = {}): Linger<T> {
  const present = value !== null && value !== undefined;
  const presence = usePresence(present, exitMs, options);
  const [kept, setKept] = useState<T | null>(present ? (value as T) : null);

  if (present && kept !== value) setKept(value as T);
  // Gone: drop the kept value so nothing holds on to it.
  if (!present && !presence.mounted && kept !== null) setKept(null);

  return { ...presence, value: present ? (value as T) : presence.mounted ? kept : null };
}
