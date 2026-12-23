import type { ToastItem } from '@/hooks/useToast';
import { Z } from '@/components/ui/overlay-stack';

interface ToastStackProps {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}

/**
 * The app toast (B1, v2.0.10): it fades and slides 8 px up into place over
 * 200 ms on the snappy curve (both from the motion tokens), and leaves the
 * same way, down and out. The stack is anchored at the bottom, so when one
 * leaves, the ones above it close its gap over the same 200 ms: each toast
 * sits in a grid-rows slot that shrinks from 1fr to 0fr, with the gap between
 * toasts inside the slot so it closes too. `useToast`'s TOAST_EXIT_MS waits
 * the same 200 ms before removing it. Reduced motion: all instant
 * (globals.css, motionMs).
 *
 * `Z.toast` (components/ui/overlay-stack.ts): above every overlay, unblurred.
 */
export default function Toast({ toasts, onDismiss }: ToastStackProps) {
  if (toasts.length === 0) return null;

  return (
    <div
      className="fixed left-1/2 -translate-x-1/2 flex flex-col items-center pointer-events-none"
      // Above the demo copy's banner, when there is one (components/demo/DemoBanner.tsx).
      style={{ bottom: 'calc(1.5rem + var(--demo-banner-height, 0px))', zIndex: Z.toast }}
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          data-toast-slot=""
          className="grid transition-[grid-template-rows] duration-(--motion-slow) ease-(--motion-ease-snappy)"
          style={{ gridTemplateRows: toast.leaving ? '0fr' : '1fr' }}
        >
          <div className={`min-h-0 ${toast.leaving ? 'overflow-hidden' : ''}`}>
            <div className="pt-2">
              <div
                role="status"
                aria-live="polite"
                data-testid="app-toast"
                data-state={toast.leaving ? 'closing' : toast.visible ? 'open' : 'opening'}
                className={`flex items-center gap-3 px-4 py-3 bg-[#232323] border border-[#383838] text-sm text-[#EFECE7] shadow-2xl pointer-events-auto transition-[opacity,translate] duration-(--motion-slow) ease-(--motion-ease-snappy) ${
                  toast.visible ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-2'
                }`}
              >
                {toast.count > 1 && (
                  <span className="text-xs text-[#A39C8F] bg-[#2E2E2E] px-1.5 py-0.5 flex-shrink-0 tabular-nums">
                    ×{toast.count}
                  </span>
                )}
                <span className="whitespace-nowrap">{toast.message}</span>
                <button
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
      ))}
    </div>
  );
}
