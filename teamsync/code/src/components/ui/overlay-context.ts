'use client';

import { createContext, useContext } from 'react';

/**
 * The depth of the overlay a component sits in (0 for the first modal, 1 for
 * one opened over it), or -1 on the page. `Overlay` provides it to its panel;
 * a dropdown lifted out of its modal's clipping (`Reveal` with an `anchor`,
 * v2.0.10 Q7) reads it to sit one above that modal (`popoverZIndex`).
 */
export const OverlayDepthContext = createContext<number>(-1);

export function useOverlayDepth(): number {
  return useContext(OverlayDepthContext);
}
