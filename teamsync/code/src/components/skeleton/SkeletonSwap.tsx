'use client';

import type { ReactNode } from 'react';
import { usePresence } from '@/hooks/usePresence';
import { DURATION } from '@/lib/motion';

/**
 * Row 10's crossfade for a page or panel that fetches its own data (v2.0.10
 * batch 6): while `loading` only the skeleton shows; when the data arrives the
 * skeleton fades out and the content fades in over 120 ms, CSS ease-in-out
 * (`--motion-crossfade`), in one grid cell, and the skeleton then unmounts.
 * The cards come in together, with no stagger and no movement (David removed
 * both). Content that is ready on the first render shows at once, with no
 * skeleton and nothing to fade. Under reduced motion the swap is instant.
 *
 * The content's own root keeps its layout: each layer is a plain block in the
 * cell (globals.css `.sk-swap`).
 *
 * A page that returns early while loading can keep the crossfade by
 * returning a `SkeletonSwap` in both branches, at the same place in its
 * output: React keeps the one instance, so it sees `loading` turn false.
 */
export default function SkeletonSwap({
  loading,
  skeleton,
  children,
  className,
}: {
  loading: boolean;
  skeleton: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  // The skeleton: shown at once (its own fade-in is B6b's), kept for its exit.
  const sk = usePresence(loading, DURATION.crossfade, { appear: false });
  // The content: shown at once when it is there on the first render, faded in
  // when it arrives later.
  const content = usePresence(!loading, DURATION.crossfade, { appear: false });

  return (
    <div className={className ? `sk-swap ${className}` : 'sk-swap'} aria-busy={loading || undefined}>
      {sk.mounted && (
        <div
          key="skeleton"
          className="sk-layer"
          aria-hidden="true"
          inert
          style={{ opacity: sk.shown ? 1 : 0, pointerEvents: sk.shown ? undefined : 'none' }}
          data-state={sk.status}
        >
          {skeleton}
        </div>
      )}
      {content.mounted && (
        <div key="content" className="sk-layer" style={{ opacity: content.shown ? 1 : 0 }} data-state={content.status}>
          {children}
        </div>
      )}
    </div>
  );
}
