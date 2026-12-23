'use client';

import {
  useCallback,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type HTMLAttributes,
  type ReactNode,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import { DURATION } from '@/lib/motion';
import { usePresence } from '@/hooks/usePresence';
import {
  overlayDepth,
  overlayZIndex,
  registerOverlay,
  restoreFocus,
  subscribeOverlays,
  unregisterOverlay,
  updateOverlay,
} from './overlay-stack';
import { OverlayDepthContext } from './overlay-context';

/**
 * The one overlay every modal, dialog and the notifications drawer is built on
 * (v2.0.10 motion pass; `david-teamsync-motion-polish.md` rows 3a, 3b, 4, 5c
 * and C1; build plan Q5 and Q6).
 *
 * - **Portaled to `<body>`,** so no parent's transform, overflow or stacking
 *   can cut it off, and it covers the nav (z-50) and the demo banner (z-45):
 *   its z-index is 100 + its depth in the overlay stack (`overlay-stack.ts`).
 * - **3a, opacity only:** the panel and its backdrop fade in and out over
 *   150 ms (`--motion-base`), snappy in-out. The exit plays before it
 *   unmounts. Nested overlays fade the same way, on top, with their own
 *   backdrop (C1).
 * - **5c, the drawer** (`variant="drawer"`): the panel slides its full width
 *   and fades, 150 ms, CSS ease-in-out; the backdrop fades with it.
 * - **3b:** the page behind is locked (counted, with the scrollbar's space
 *   kept); the panel's own scroller has `overscroll-behavior: contain`.
 * - **Row 4:** the backdrop is the panel's sibling, black at 65% with an
 *   8 px blur. The image viewer (`variant="viewer"`) keeps its 90% black with
 *   no blur.
 * - **Q5:** Escape (topmost overlay only) and a click on the backdrop call
 *   `onClose`, unless `dismissible` is false (busy: saving, merging).
 * - **Q6:** focus moves into the panel when it opens (to `initialFocus`, or an
 *   `autoFocus` field, or the scroller, so the keys scroll the content), Tab
 *   stays inside, and focus goes back to what had it when it closes. The label is the dialog's visible title
 *   (`labelledBy`).
 * - Reduced motion: every part is instant (`globals.css` and `usePresence`).
 *
 * Test hooks: `data-testid="overlay-backdrop"`, `"overlay-panel"` and
 * `"overlay-scroller"` (the drawer's panel and backdrop are
 * `notification-drawer` and `notification-backdrop`); the layer has `data-overlay-layer` and `data-state`
 * (`opening`, `open`, `closing`, `closed`).
 *
 * A call site that renders the overlay only while open (`{x && <Modal/>}`)
 * keeps it mounted through the exit with `usePresence(open, OVERLAY_EXIT_MS)`
 * (or `useLinger` for a value), so it can fade out.
 */

/** How long an overlay takes to leave (and the call sites' presence wait). */
export const OVERLAY_EXIT_MS = DURATION.base;

export type OverlayVariant = 'modal' | 'drawer' | 'viewer';

type DataAttributes = { [key: `data-${string}`]: string | undefined };

export interface OverlayProps {
  open: boolean;
  /** Escape and a click on the backdrop call this (a modal with a guard passes its close attempt). */
  onClose: () => void;
  /** False while busy (saving, merging): neither Escape nor the backdrop closes it. Default true. */
  dismissible?: boolean;
  /** False: a click on the backdrop does nothing (Escape still closes). Default true. */
  closeOnBackdrop?: boolean;
  /** The id of the dialog's visible title. */
  labelledBy?: string;
  /** An existing label, for a dialog with no visible title. */
  ariaLabel?: string;
  describedBy?: string;
  role?: 'dialog' | 'alertdialog';
  /** What gets focus when it opens; otherwise an `autoFocus` field, or the panel itself. */
  initialFocus?: RefObject<HTMLElement | null>;
  variant?: OverlayVariant;
  /** Keep the children mounted while closed (the drawer keeps its tab and list). */
  keepMounted?: boolean;
  /** The panel's look and size (background, border, width, max height). */
  className?: string;
  style?: CSSProperties;
  /** Extra props for the panel (drag handlers, data attributes). */
  panelProps?: HTMLAttributes<HTMLDivElement> & DataAttributes;
  /** Above the scroller, not scrolling. */
  header?: ReactNode;
  /** Below the scroller, not scrolling. */
  footer?: ReactNode;
  /** The scroller's classes (its padding). */
  bodyClassName?: string;
  /** False: no scroller of its own; the children lay out and scroll themselves. Default true. */
  scroll?: boolean;
  /** Where the panel sits in the viewport (modal and viewer): default centered with 1rem around it. */
  positionClassName?: string;
  /**
   * Test ids for the panel and backdrop, when a check names this overlay's own
   * (the drawer: `notification-drawer`, `notification-backdrop`). Default
   * `overlay-panel` and `overlay-backdrop`.
   */
  testIds?: { panel?: string; backdrop?: string };
  children: ReactNode;
}

function subscribeNothing(): () => void {
  return () => {};
}

/** True in the browser after hydration; false on the server and while hydrating. */
function useIsClient(): boolean {
  return useSyncExternalStore(subscribeNothing, () => true, () => false);
}

const FADE = 'transition-opacity duration-(--motion-base)';
const EASE_MODAL = 'ease-(--motion-ease-snappy)';
const EASE_DRAWER = 'ease-(--motion-ease-css-in-out)';

export default function Overlay({
  open,
  onClose,
  dismissible = true,
  closeOnBackdrop = true,
  labelledBy,
  ariaLabel,
  describedBy,
  role = 'dialog',
  initialFocus,
  variant = 'modal',
  keepMounted = false,
  className = '',
  style,
  panelProps,
  header,
  footer,
  bodyClassName = '',
  scroll = true,
  positionClassName = 'items-center justify-center p-4',
  testIds,
  children,
}: OverlayProps) {
  const id = useId();
  const isClient = useIsClient();
  const presence = usePresence(open, OVERLAY_EXIT_MS);
  const layerRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  // The latest close handler and guard, for the stack's one Escape listener.
  const latest = useRef({ onClose, dismissible });
  useLayoutEffect(() => {
    latest.current = { onClose, dismissible };
  });
  const handleEscape = useCallback(() => {
    if (latest.current.dismissible) latest.current.onClose();
  }, []);

  // What had focus when it opened (read while rendering the open, before
  // focus moves into the panel), to give focus back when it closes.
  const [opener, setOpener] = useState<Element | null>(null);
  const [openSeen, setOpenSeen] = useState(false);
  if (open !== openSeen) {
    setOpenSeen(open);
    if (open) setOpener(typeof document !== 'undefined' ? document.activeElement : null);
  }

  // In the stack while it shows or leaves: the lock, the Escape order, the depth.
  const inStack = isClient && presence.mounted;
  useLayoutEffect(() => {
    if (!inStack) return;
    registerOverlay(id, {
      open,
      onEscape: handleEscape,
      opener,
      layer: layerRef.current,
      panel: panelRef.current,
    });
    return () => unregisterOverlay(id);
    // Registered once per appearance; `open` and the opener follow below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inStack, id, handleEscape]);

  useLayoutEffect(() => {
    if (inStack) updateOverlay(id, { open, opener, layer: layerRef.current, panel: panelRef.current });
  }, [inStack, id, open, opener]);

  // Focus: into the panel on open, back to the opener on close.
  useLayoutEffect(() => {
    if (!open || !isClient) return;
    const panel = panelRef.current;
    if (!panel) return;
    if (!panel.contains(document.activeElement)) {
      // initialFocus, an autoFocus field, or the scroller (so the arrow and
      // page keys scroll the content), else the panel.
      const target =
        initialFocus?.current ??
        panel.querySelector<HTMLElement>('[autofocus],[data-autofocus]') ??
        panel.querySelector<HTMLElement>('[data-testid="overlay-scroller"]') ??
        panel;
      target.focus({ preventScroll: true });
    }
    const layer = layerRef.current;
    return () => restoreFocus(opener, layer);
  }, [open, isClient, opener, initialFocus]);

  const depth = useSyncExternalStore(
    subscribeOverlays,
    () => overlayDepth(id),
    () => -1,
  );

  // A backdrop click closes it; a press on the backdrop keeps focus where it is.
  const onBackdropClick = useCallback(
    (e: React.MouseEvent) => {
      if (e.target !== e.currentTarget) return;
      if (latest.current.dismissible && closeOnBackdrop) latest.current.onClose();
    },
    [closeOnBackdrop],
  );

  // The drawer's closed panel stays mounted (keepMounted) but hidden.
  const hiddenWhenClosed = keepMounted && !presence.mounted;

  // Keep the element alive for keepMounted; otherwise render only while present.
  const render = isClient && (presence.mounted || keepMounted);

  if (!render) return null;

  const shown = presence.shown;
  const isDrawer = variant === 'drawer';
  const ease = isDrawer ? EASE_DRAWER : EASE_MODAL;

  const backdropClass =
    variant === 'viewer' ? 'bg-black/90' : 'overlay-backdrop';

  const panelMotion = isDrawer
    ? `transition-[translate,opacity] duration-(--motion-base) ${ease} ${shown ? 'translate-x-0 opacity-100' : 'translate-x-full opacity-0'}`
    : `${FADE} ${ease} ${shown ? 'opacity-100' : 'opacity-0'}`;

  const maxHeight = isDrawer || /(^|\s)max-h-/.test(className) ? '' : 'max-h-full';

  const { className: extraPanelClass = '', ...restPanelProps } = panelProps ?? {};

  const panel = (
    <OverlayDepthContext.Provider value={depth}>
    <div
      {...restPanelProps}
      ref={panelRef}
      role={role}
      aria-modal="true"
      aria-labelledby={labelledBy}
      aria-label={labelledBy ? undefined : ariaLabel}
      aria-describedby={describedBy}
      tabIndex={-1}
      data-testid={testIds?.panel ?? 'overlay-panel'}
      className={[
        'flex flex-col min-h-0 outline-none pointer-events-auto',
        isDrawer ? 'absolute top-0 right-0 h-full' : 'relative',
        maxHeight,
        panelMotion,
        className,
        extraPanelClass,
      ]
        .filter(Boolean)
        .join(' ')}
      style={style}
    >
      {scroll ? (
        <>
          {header}
          <div
            data-testid="overlay-scroller"
            tabIndex={-1}
            className={`min-h-0 overflow-y-auto overscroll-contain outline-none ${bodyClassName}`}
          >
            {children}
          </div>
          {footer}
        </>
      ) : (
        <>
          {header}
          {children}
          {footer}
        </>
      )}
    </div>
    </OverlayDepthContext.Provider>
  );

  return createPortal(
    <div
      ref={layerRef}
      data-overlay-layer={variant}
      data-state={presence.status}
      inert={!open}
      className={`fixed inset-0 ${open ? '' : 'pointer-events-none'} ${hiddenWhenClosed ? 'invisible' : ''}`}
      style={{ zIndex: overlayZIndex(depth) }}
    >
      <div
        data-testid={testIds?.backdrop ?? 'overlay-backdrop'}
        aria-hidden="true"
        className={`absolute inset-0 ${backdropClass} ${FADE} ${ease} ${shown ? 'opacity-100' : 'opacity-0'}`}
        onMouseDown={(e) => e.preventDefault()}
        onClick={onBackdropClick}
      />
      {isDrawer ? (
        panel
      ) : (
        <div className={`absolute inset-0 flex pointer-events-none ${positionClassName}`}>{panel}</div>
      )}
    </div>,
    document.body,
  );
}

export { Overlay };
