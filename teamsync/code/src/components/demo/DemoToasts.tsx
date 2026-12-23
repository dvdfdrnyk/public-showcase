'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { DURATION, motionMs } from '@/lib/motion';
import { usePresence } from '@/hooks/usePresence';
import { Z } from '@/components/ui/overlay-stack';
import {
  DEMO_ACTION_NAMES,
  DEMO_CODE_INACTIVE_HEADER,
  DEMO_COPY_FULL_MESSAGE,
  DEMO_DAILY_SAVES_MESSAGE,
  DEMO_HANDLED_HEADER,
  DEMO_LIMIT_HEADER,
  DEMO_SAVED_HEADER,
  DEMO_SAVE_TOAST,
  demoBlockedAction,
  demoBlockedToast,
} from '@/lib/demo';
import { DEMO_TOAST_EVENT, showDemoToast, useIsDemo } from './demo-client';

/**
 * The demo copy's toasts (R2-3). The app's own toasts show as normal; these
 * follow them:
 *   - the save toast, after a save into the code's copy: on the first save of
 *     a visit (this tab's session), then at most once every 5 minutes;
 *   - the blocked-action toast, when a write is on the blocked list;
 *   - the per-code cap messages.
 * A session whose access code was suspended or swapped goes to /login with
 * the approved message, from any request.
 *
 * They sit at the top of the window, below the nav, and the app's toasts at
 * the bottom, above the banner, so the two never overlap.
 */

const SAVE_TOAST_EVERY_MS = 5 * 60_000;
/** The app's own toast comes first; the save toast follows it. */
const SAVE_TOAST_DELAY_MS = 800;
const SAVE_TOAST_KEY = 'teamsync:demo-save-toast-at';
const MAX_VISIBLE = 2;
/** Row 1: a toast's entrance, its exit and its gap closing all take 150 ms (the motion tokens). */
export const DEMO_TOAST_EXIT_MS = DURATION.base;

function saveToastDue(now: number = Date.now()): boolean {
  try {
    const last = Number(sessionStorage.getItem(SAVE_TOAST_KEY) ?? 0);
    if (last && now - last < SAVE_TOAST_EVERY_MS) return false;
    sessionStorage.setItem(SAVE_TOAST_KEY, String(now));
  } catch {
    // No storage: show it, as for a first save.
  }
  return true;
}

function requestHeaders(input: RequestInfo | URL, init?: RequestInit): Headers {
  if (init?.headers) return new Headers(init.headers);
  if (typeof Request !== 'undefined' && input instanceof Request) return input.headers;
  return new Headers();
}

/**
 * Reacts to one response from the app's own fetches (exported for tests).
 * Returns 'leaving' when the page is going to /login: the caller then never
 * sees the response, so its own redirect can't replace this one.
 */
export function inspectDemoResponse(
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  res: Response,
): 'leaving' | undefined {
  if (res.headers.get(DEMO_CODE_INACTIVE_HEADER) === '1') {
    window.location.replace('/login?error=code_inactive');
    return 'leaving';
  }
  const action = demoBlockedAction(res);
  if (action) {
    if (requestHeaders(input, init).get(DEMO_HANDLED_HEADER) !== '1') {
      showDemoToast(demoBlockedToast(DEMO_ACTION_NAMES[action]));
    }
    return;
  }
  const limit = res.status === 429 ? res.headers.get(DEMO_LIMIT_HEADER) : null;
  if (limit === 'daily' || limit === 'size') {
    showDemoToast(limit === 'daily' ? DEMO_DAILY_SAVES_MESSAGE : DEMO_COPY_FULL_MESSAGE);
    return;
  }
  if (res.headers.get(DEMO_SAVED_HEADER) === '1' && saveToastDue()) {
    setTimeout(() => showDemoToast(DEMO_SAVE_TOAST), SAVE_TOAST_DELAY_MS);
  }
}

let patched = false;

/** Wraps window.fetch once, so every save and refusal is seen without a change in each component. */
function patchFetch(): void {
  if (patched) return;
  patched = true;
  const original = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const res = await original(input, init);
    try {
      if (inspectDemoResponse(input, init, res) === 'leaving') return new Promise<Response>(() => undefined);
    } catch {
      // A toast must never break the request it reports on.
    }
    return res;
  };
}

interface DemoToast {
  id: number;
  message: string;
  /** Playing its exit: it fades and shrinks back while the ones below close its gap. */
  leaving: boolean;
  /** How many times its message came again: each one restarts its stay. */
  repeats: number;
}

/** How long a toast stays: longer for a longer message. */
function stayMs(message: string): number {
  return Math.max(4_500, Math.min(8_000, message.length * 60));
}

/**
 * The toasts with `ids` leaving: marked, so their exit plays (the effect in
 * DemoToasts removes them once it has); gone at once under reduced motion.
 */
function leaveIn(toasts: DemoToast[], ids: number[]): DemoToast[] {
  if (ids.length === 0) return toasts;
  if (motionMs(DEMO_TOAST_EXIT_MS) === 0) return toasts.filter((t) => !ids.includes(t.id));
  return toasts.map((t) => (ids.includes(t.id) && !t.leaving ? { ...t, leaving: true } : t));
}

/** Over MAX_VISIBLE toasts staying: the oldest leave, animated like any other exit. */
function evictIn(toasts: DemoToast[]): DemoToast[] {
  const staying = toasts.filter((t) => !t.leaving);
  const over = staying.length - MAX_VISIBLE;
  return over > 0 ? leaveIn(toasts, staying.slice(0, over).map((t) => t.id)) : toasts;
}

/**
 * Row 1 (v2.0.10): a toast fades in and grows from 0.97 to full size over
 * 150 ms on the CSS ease-in-out curve, and leaves the same way back. It sits
 * in a grid-rows slot (1fr, then 0fr while it leaves, over the same 150 ms),
 * with the gap below it inside the slot, so the toasts below close its space
 * as it goes. CSS only: framer would put itself in every page's first load.
 */
function DemoToastCard({ toast, onDismiss }: { toast: DemoToast; onDismiss: (id: number) => void }) {
  const { shown } = usePresence(!toast.leaving, DEMO_TOAST_EXIT_MS);
  return (
    <div
      data-toast-slot=""
      className="grid transition-[grid-template-rows] duration-(--motion-base) ease-(--motion-ease-css-in-out)"
      style={{ gridTemplateRows: toast.leaving ? '0fr' : '1fr' }}
    >
      <div className={`min-h-0 ${toast.leaving ? 'overflow-hidden' : ''}`}>
        <div className="pb-2">
          <div
            role="status"
            aria-live="polite"
            data-testid="demo-toast"
            data-state={toast.leaving ? 'closing' : shown ? 'open' : 'opening'}
            className={`flex items-start gap-3 px-4 py-3 shadow-2xl pointer-events-auto transition-[opacity,scale] duration-(--motion-base) ease-(--motion-ease-css-in-out) ${
              shown ? 'opacity-100 scale-100' : 'opacity-0 scale-[0.97]'
            }`}
            style={{ backgroundColor: '#232323', border: '1px solid #383838' }}
          >
            <p className="flex-1 text-[13px]/[18px]" style={{ color: '#EFECE7' }}>
              {toast.message}
            </p>
            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              className="text-[#A39C8F] hover:text-[#EFECE7] transition-colors flex-shrink-0 leading-none"
              aria-label="Dismiss notification"
            >
              ✕
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

type Timers = Map<number, ReturnType<typeof setTimeout>>;

export default function DemoToasts() {
  const demo = useIsDemo();
  const [toasts, setToasts] = useState<DemoToast[]>([]);
  const nextId = useRef(0);
  // Kept in step with `toasts` by the effect below: each staying toast's
  // stay (keyed by its repeats, so a repeat restarts it), and each leaving
  // toast's removal once its exit has played.
  const stayTimers = useRef(new Map<number, { repeats: number; timer: ReturnType<typeof setTimeout> }>());
  const exitTimers = useRef<Timers>(new Map());

  const dismiss = useCallback((id: number) => setToasts((prev) => leaveIn(prev, [id])), []);

  useEffect(() => {
    if (!demo) return;
    patchFetch();
    const onToast = (event: Event) => {
      const message = (event as CustomEvent<string>).detail;
      if (!message) return;
      const id = ++nextId.current;
      setToasts((prev) => {
        // The same message again restarts in place: it keeps its spot (and
        // comes back if it was leaving), and its stay starts over.
        const same = prev.find((t) => t.message === message);
        const next = same
          ? prev.map((t) => (t.id === same.id ? { ...t, leaving: false, repeats: t.repeats + 1 } : t))
          : [...prev, { id, message, leaving: false, repeats: 0 }];
        return evictIn(next);
      });
    };
    window.addEventListener(DEMO_TOAST_EVENT, onToast);
    return () => window.removeEventListener(DEMO_TOAST_EVENT, onToast);
  }, [demo]);

  // The timers follow the toasts: a staying toast leaves after its stay; a
  // leaving one is removed once its exit has played (or comes back, if its
  // message did).
  useEffect(() => {
    const stays = stayTimers.current;
    const exits = exitTimers.current;
    const present = new Set(toasts.map((t) => t.id));
    for (const toast of toasts) {
      const { id } = toast;
      if (toast.leaving) {
        const stay = stays.get(id);
        if (stay) clearTimeout(stay.timer);
        stays.delete(id);
        if (!exits.has(id)) {
          exits.set(
            id,
            setTimeout(() => {
              exits.delete(id);
              setToasts((prev) => prev.filter((t) => t.id !== id || !t.leaving));
            }, motionMs(DEMO_TOAST_EXIT_MS)),
          );
        }
        continue;
      }
      const exit = exits.get(id);
      if (exit !== undefined) clearTimeout(exit);
      exits.delete(id);
      const stay = stays.get(id);
      if (stay?.repeats === toast.repeats) continue;
      if (stay) clearTimeout(stay.timer);
      stays.set(id, {
        repeats: toast.repeats,
        timer: setTimeout(() => {
          stays.delete(id);
          setToasts((prev) => leaveIn(prev, [id]));
        }, stayMs(toast.message)),
      });
    }
    for (const [id, stay] of stays) {
      if (present.has(id)) continue;
      clearTimeout(stay.timer);
      stays.delete(id);
    }
    for (const [id, exit] of exits) {
      if (present.has(id)) continue;
      clearTimeout(exit);
      exits.delete(id);
    }
  }, [toasts]);

  // Unmounted: no timer outlives the component.
  useEffect(() => {
    const stays = stayTimers.current;
    const exits = exitTimers.current;
    return () => {
      for (const stay of stays.values()) clearTimeout(stay.timer);
      for (const exit of exits.values()) clearTimeout(exit);
      stays.clear();
      exits.clear();
    };
  }, []);

  if (!demo || toasts.length === 0) return null;
  return (
    <div
      data-demo-toasts=""
      className="fixed top-16 left-1/2 -translate-x-1/2 flex w-[min(92vw,30rem)] flex-col pointer-events-none"
      // Above every overlay, unblurred (Z.toast, components/ui/overlay-stack.ts).
      style={{ zIndex: Z.toast }}
    >
      {toasts.map((toast) => (
        <DemoToastCard key={toast.id} toast={toast} onDismiss={dismiss} />
      ))}
    </div>
  );
}
