'use client';

import { useEffect, useState } from 'react';
import DrawCheck from './DrawCheck';
import { DURATION, motionMs, prefersReducedMotion } from '@/lib/motion';
import type { SaveStatusKind, SaveStatusValue } from '@/hooks/useSaveStatus';

/**
 * A save group's status line (v2.0.10 row 6; round 3's pick, David): one
 * container holding one label, under the group as the old "Saving..." line
 * was. It takes `useSaveStatus().status`.
 *
 * - The container keeps one line's height whether it shows anything or not,
 *   so nothing below it moves.
 * - A first status fades in; a clear fades out (150 ms, CSS ease-in-out).
 * - Between two statuses the container dips and returns as one 150 ms
 *   animation (keyframes down and back), and the label swaps at its middle,
 *   while the container is at its faintest: one component, never two labels.
 * - "Saved" carries TeamSync's TODAY check, sized to the text, which draws
 *   over 350 ms once the container's motion is over (B5).
 * - Under reduced motion every change is instant and the check shows drawn.
 *
 * The motion is in globals.css (`.save-status`). `role="status"` announces
 * each label once.
 */

/** The labels (approved: "Saving…" / "Saved"; Q8's "Not saved"). */
export const SAVE_STATUS_LABELS: Record<Exclude<SaveStatusKind, 'idle'>, string> = {
  saving: 'Saving…',
  saved: 'Saved',
  error: 'Not saved',
};

const COLORS: Record<SaveStatusKind, string> = {
  idle: '#A39C8F',
  saving: '#A39C8F',
  saved: '#4ade80',
  error: '#E08B7E',
};

/** How the newest change arrives: fading in from nothing, or a dip. */
type Arrival = 'in' | 'dip';

export default function SaveStatus({ status, className }: { status: SaveStatusValue; className?: string }) {
  // What the label shows now: it lags `status` while the container dips (to
  // its middle) or fades out (to its end).
  const [shown, setShown] = useState<SaveStatusValue>(status);
  const [visible, setVisible] = useState(status.kind !== 'idle');
  const [dip, setDip] = useState<'a' | 'b' | null>(null);
  const [arrival, setArrival] = useState<Arrival>('in');
  // The status to swap in once the dip reaches its middle or the fade ends.
  const [pending, setPending] = useState<SaveStatusValue | null>(null);
  const [prev, setPrev] = useState(status);

  // React's "adjust state when a prop changes" pattern: no state set in an effect.
  if (status !== prev) {
    setPrev(status);
    const instant = prefersReducedMotion();
    if (status.kind === 'idle') {
      setVisible(false);
      if (instant) {
        setShown(status);
        setPending(null);
      } else {
        setPending(status);
      }
    } else if (!visible) {
      // Appearing: the label is in place from the start of the fade-in.
      setShown(status);
      setVisible(true);
      setArrival('in');
      setPending(null);
    } else if (instant) {
      setShown(status);
      setPending(null);
    } else {
      // A change while shown: one dip, the label swapping at its middle.
      setDip((d) => (d === 'a' ? 'b' : 'a'));
      setArrival('dip');
      setPending(status);
    }
  }

  useEffect(() => {
    if (!pending) return;
    // A dip swaps the label at its middle; a fade-out clears it at its end.
    const wait = pending.kind === 'idle' ? motionMs(DURATION.base) : motionMs(DURATION.base / 2);
    const timer = setTimeout(() => {
      setShown(pending);
      setPending(null);
    }, wait);
    return () => clearTimeout(timer);
  }, [pending]);

  const label = shown.kind === 'idle' ? '' : SAVE_STATUS_LABELS[shown.kind];
  // The check draws once the container's motion is over: 150 ms after a
  // fade-in starts; after a dip, 75 ms after the label swaps at its middle.
  const checkDelay = arrival === 'in' ? 'var(--motion-base)' : 'calc(var(--motion-base) / 2)';
  return (
    <div
      role="status"
      data-testid="save-status"
      data-state={shown.kind}
      data-visible={visible ? '' : undefined}
      data-dip={dip ?? undefined}
      className={`save-status text-xs${className ? ` ${className}` : ''}`}
      style={{ color: COLORS[shown.kind] }}
    >
      <span>{label}</span>
      {shown.kind === 'saved' && <DrawCheck key={shown.n} drawn drawOnMount delay={checkDelay} />}
    </div>
  );
}
