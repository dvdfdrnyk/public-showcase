import { useState, useRef, useCallback } from 'react';
import { DURATION, motionMs } from '@/lib/motion';

export interface ToastItem {
  id: string;
  message: string;
  count: number;
  /** Shown styles on (opacity 1, in place); false on its first frame and while it leaves. */
  visible: boolean;
  /** Playing its exit: it fades and slides down while its space closes (B1). */
  leaving?: boolean;
}

/**
 * The app toast's exit (B1, v2.0.10): 200 ms, the same as its entrance and
 * the stack closing the gap it leaves (components/Toast.tsx). From the motion
 * tokens; 0 under reduced motion (motionMs).
 */
export const TOAST_EXIT_MS = DURATION.slow;

function autoDuration(message: string): number {
  return Math.max(3500, Math.min(6000, message.length * 65));
}

export function useToast() {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const autoTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const exitTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  const startExit = useCallback((id: string) => {
    setToasts((prev) => prev.map((t) => (t.id === id ? { ...t, visible: false, leaving: true } : t)));
    const et = setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
      exitTimers.current.delete(id);
    }, motionMs(TOAST_EXIT_MS));
    exitTimers.current.set(id, et);
  }, []);

  const dismiss = useCallback(
    (id: string) => {
      const at = autoTimers.current.get(id);
      if (at) { clearTimeout(at); autoTimers.current.delete(id); }
      startExit(id);
    },
    [startExit],
  );

  const showToast = useCallback(
    (message: string) => {
      setToasts((prev) => {
        // A toast still on screen (or still coming in) with the same message
        // counts up instead of stacking a copy.
        const existing = prev.find((t) => t.message === message && !t.leaving);

        if (existing) {
          const old = autoTimers.current.get(existing.id);
          if (old) clearTimeout(old);
          const timer = setTimeout(() => startExit(existing.id), autoDuration(message));
          autoTimers.current.set(existing.id, timer);
          return prev.map((t) =>
            t.id === existing.id ? { ...t, count: t.count + 1 } : t,
          );
        }

        if (prev.filter((t) => !t.leaving).length >= 3) return prev;

        const id = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
        const timer = setTimeout(() => startExit(id), autoDuration(message));
        autoTimers.current.set(id, timer);
        requestAnimationFrame(() => {
          setToasts((curr) => curr.map((t) => (t.id === id && !t.leaving ? { ...t, visible: true } : t)));
        });
        return [...prev, { id, message, count: 1, visible: false }];
      });
    },
    [startExit],
  );

  return { toasts, showToast, dismiss };
}
