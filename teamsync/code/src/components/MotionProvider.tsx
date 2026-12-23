'use client';

import { MotionConfig } from 'framer-motion';

/**
 * framer-motion follows the visitor's reduced-motion setting everywhere
 * (v2.0.10; David: "yes, honor it"). Mounted once, in the root layout.
 *
 * `reducedMotion="user"` turns framer's transform and layout animations off
 * when the system asks for reduced motion. Opacity and colour animations
 * still run, so a framer transition that only fades takes its duration from
 * `motionMs()` or `useReducedMotion()` as well (src/lib/motion.ts).
 */
export default function MotionProvider({ children }: { children: React.ReactNode }) {
  return <MotionConfig reducedMotion="user">{children}</MotionConfig>;
}
