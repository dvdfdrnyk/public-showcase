import { DURATION, motionMs } from '@/lib/motion';

/**
 * The repo toasts' motion (B7, v2.0.10): SavedToast and UpdatedToast slide in
 * from the right and back out, 200 ms both ways on the CSS ease-in-out curve
 * (the motion tokens). David: "simplify it to be ease-in-out at 200ms in both
 * directions (also still slide in from right)".
 *
 * Under reduced motion globals.css makes the animation instant, and the exit
 * wait is 0 (motionMs).
 */
export const REPO_TOAST_MS = DURATION.slow;

/** The `animation` for a repo toast's keyframes: `slidein` while shown, `slideout` (held at its end) while leaving. */
export function repoToastAnimation(slideIn: string, slideOut: string, exiting: boolean): string {
  return exiting
    ? `${slideOut} var(--motion-slow) var(--motion-ease-css-in-out) forwards`
    : `${slideIn} var(--motion-slow) var(--motion-ease-css-in-out)`;
}

/** How long a leaving repo toast waits for its slide-out before it's removed. */
export function repoToastExitMs(): number {
  return motionMs(REPO_TOAST_MS);
}
