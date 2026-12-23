/**
 * The overlay stack: what every open modal, dialog and the notifications
 * drawer share (v2.0.10 motion pass, rows 3a, 3b, 4 and 5c; Q5, Q6).
 *
 * Framework-free module state, used by `Overlay.tsx`:
 * - **Order and depth.** Overlays are kept in the order they opened. Each one's
 *   z-index is `Z.overlay + its depth`, so a nested overlay (Import from GitHub
 *   over New project, a confirm over the drawer) is always on top, whatever the
 *   DOM order.
 * - **One scroll lock, counted.** The page locks when the first overlay
 *   appears and unlocks when the last one has finished leaving, so a nested
 *   modal closing never unlocks the page under its parent. The lock is CSS on
 *   `<html>` (`globals.css`): `overflow: hidden`, and, when that takes a
 *   scrollbar away, a padding as wide as the width it freed (measured), on
 *   the page and on the fixed nav and banner, so nothing shifts sideways.
 * - **One Escape.** A single `keydown` listener closes the topmost open
 *   overlay only; one Escape never closes a nested modal and its parent
 *   together.
 * - **Focus restore.** Each overlay remembers what had focus when it opened
 *   and gives focus back when it closes, skipping past overlays that are
 *   closing at the same time.
 *
 * The z scale (one place; the nav and banner keep their own classes):
 * page content 0–10, dropdowns 40, the demo banner 45, the nav 50, overlays
 * 100 + depth (up to 149), toasts 150 and above.
 */

export const Z = Object.freeze({
  /** A dropdown on the page, outside any overlay (`popoverZIndex(-1)`). */
  popover: 40,
  /** The demo copy's banner (`DemoBanner.tsx`, `z-[45]`). */
  banner: 45,
  /** The top nav and the phone menu (`AppShell.tsx`, `z-50`). */
  nav: 50,
  /** The first overlay; each nested one is one higher. */
  overlay: 100,
  /** The highest an overlay goes, so toasts stay on top. */
  overlayMax: 149,
  /** Toasts sit above every overlay, unblurred. */
  toast: 150,
});

/** Set on `<html>` while any overlay is open or leaving. */
export const SCROLL_LOCK_ATTR = 'data-scroll-locked';
/**
 * Set with the lock when it took a scrollbar away: the width it freed is
 * given back as padding, `--scroll-lock-pad` wide, on the page and on the
 * fixed nav and banner (`globals.css`), so nothing moves sideways.
 */
export const SCROLL_PAD_ATTR = 'data-scroll-pad';
export const SCROLL_PAD_VAR = '--scroll-lock-pad';

export interface OverlayEntry {
  id: string;
  /** False while its exit plays: it no longer takes Escape. */
  open: boolean;
  /** Escape on the topmost open overlay calls this. */
  onEscape: () => void;
  /** What had focus when it opened, to give focus back on close. */
  opener: Element | null;
  /** The overlay's root element (the layer), once rendered. */
  layer: HTMLElement | null;
  /** The panel (role="dialog") that Tab stays inside. */
  panel: HTMLElement | null;
}

const entries: OverlayEntry[] = [];
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of [...listeners]) listener();
}

/** For `useSyncExternalStore`: called whenever the stack changes. */
export function subscribeOverlays(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function find(id: string): OverlayEntry | undefined {
  return entries.find((e) => e.id === id);
}

/** The overlay's depth: 0 for the first, 1 for one opened over it; -1 if it isn't in the stack. */
export function overlayDepth(id: string): number {
  return entries.findIndex((e) => e.id === id);
}

/** The z-index for an overlay at this depth: 100, 101, …, never above 149. */
export function overlayZIndex(depth: number): number {
  return Math.min(Z.overlay + Math.max(0, depth), Z.overlayMax);
}

/**
 * The z-index for a dropdown lifted out of its field's clipping (v2.0.10 Q7):
 * one above the overlay it sits in, so it is never under that modal's panel,
 * or `Z.popover` on the page (depth -1). It stays inside its overlay's layer
 * (a stacking context), so an overlay opened over that one still covers it.
 */
export function popoverZIndex(depth: number): number {
  return depth < 0 ? Z.popover : Math.min(overlayZIndex(depth) + 1, Z.overlayMax);
}

/** The topmost overlay that is open (not leaving), if any. */
export function topmostOpenOverlay(): OverlayEntry | undefined {
  for (let i = entries.length - 1; i >= 0; i--) {
    if (entries[i].open) return entries[i];
  }
  return undefined;
}

/** How many overlays are in the stack (open or leaving). */
export function overlayCount(): number {
  return entries.length;
}

// ─── The scroll lock ──────────────────────────────────────────────────────────

function applyLock(): void {
  if (typeof document === 'undefined') return;
  const html = document.documentElement;
  if (html.hasAttribute(SCROLL_LOCK_ATTR)) return;
  // The width the page and the fixed nav have now (the viewport less any
  // scrollbar), then the width they have once locked (reading clientWidth
  // lays out the locked page first). Whatever the lock freed (the
  // scrollbar's width; 0 with overlay scrollbars or a page that doesn't
  // scroll) is given back as padding, so nothing moves: the page, the cards
  // and the nav keep both edges.
  //
  // Measured, not left to `scrollbar-gutter: stable`: browsers disagree on
  // the root's gutter under `overflow: hidden` (Chromium 122 keeps it in the
  // layout but not in clientWidth; a newer headless Chromium doesn't keep
  // it), and each guess shifted the page 6 px one way or the other.
  const before = html.clientWidth;
  html.setAttribute(SCROLL_LOCK_ATTR, '');
  const freed = html.clientWidth - before;
  if (freed > 0) {
    html.style.setProperty(SCROLL_PAD_VAR, `${freed}px`);
    html.setAttribute(SCROLL_PAD_ATTR, '');
  }
}

function releaseLock(): void {
  if (typeof document === 'undefined') return;
  const html = document.documentElement;
  html.removeAttribute(SCROLL_LOCK_ATTR);
  html.removeAttribute(SCROLL_PAD_ATTR);
  html.style.removeProperty(SCROLL_PAD_VAR);
}

/** True while the page behind the overlays is locked. */
export function isScrollLocked(): boolean {
  return typeof document !== 'undefined' && document.documentElement.hasAttribute(SCROLL_LOCK_ATTR);
}

// ─── Escape and Tab ───────────────────────────────────────────────────────────

function handleKeyDown(e: KeyboardEvent): void {
  if (e.key === 'Tab') {
    const top = topmostOpenOverlay();
    if (top?.panel && !e.defaultPrevented) trapTab(e, top.panel);
    return;
  }
  if (e.key !== 'Escape' || e.isComposing) return;
  // Something inside already handled it (a dropdown closing its list).
  if (e.defaultPrevented) return;
  const top = topmostOpenOverlay();
  if (!top) return;
  e.preventDefault();
  top.onEscape();
}

let listening = false;

function listen(): void {
  if (listening || typeof document === 'undefined') return;
  document.addEventListener('keydown', handleKeyDown);
  listening = true;
}

function unlisten(): void {
  if (!listening || typeof document === 'undefined') return;
  document.removeEventListener('keydown', handleKeyDown);
  listening = false;
}

// ─── Registration ─────────────────────────────────────────────────────────────

/**
 * Adds an overlay to the stack when it appears (opening, or already open on
 * mount). The first one locks the page and starts the Escape listener.
 * Registering an id that is already there only updates it.
 */
export function registerOverlay(
  id: string,
  init: {
    open: boolean;
    onEscape: () => void;
    opener?: Element | null;
    layer?: HTMLElement | null;
    panel?: HTMLElement | null;
  },
): void {
  const existing = find(id);
  if (existing) {
    existing.open = init.open;
    existing.onEscape = init.onEscape;
    if (init.layer !== undefined) existing.layer = init.layer;
    if (init.panel !== undefined) existing.panel = init.panel;
    emit();
    return;
  }
  entries.push({
    id,
    open: init.open,
    onEscape: init.onEscape,
    opener: init.opener ?? null,
    layer: init.layer ?? null,
    panel: init.panel ?? null,
  });
  if (entries.length === 1) {
    applyLock();
    listen();
  }
  emit();
}

/** Updates an overlay in the stack (open while showing, false once its exit starts). */
export function updateOverlay(
  id: string,
  patch: Partial<Pick<OverlayEntry, 'open' | 'onEscape' | 'opener' | 'layer' | 'panel'>>,
): void {
  const entry = find(id);
  if (!entry) return;
  Object.assign(entry, patch);
  emit();
}

/**
 * Removes an overlay once it has finished leaving. The last one out unlocks
 * the page and stops the Escape listener.
 */
export function unregisterOverlay(id: string): void {
  const index = entries.findIndex((e) => e.id === id);
  if (index === -1) return;
  entries.splice(index, 1);
  if (entries.length === 0) {
    releaseLock();
    unlisten();
  }
  emit();
}

// ─── Focus ────────────────────────────────────────────────────────────────────

const TABBABLE = [
  'a[href]',
  'area[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'iframe',
  'summary',
  '[contenteditable=""]',
  '[contenteditable="true"]',
  '[tabindex]',
].join(',');

function isVisible(el: Element): boolean {
  const check = (el as Element & { checkVisibility?: () => boolean }).checkVisibility;
  return typeof check === 'function' ? check.call(el) : true;
}

/** The elements Tab moves between inside `root`, in order. */
export function tabbablesIn(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(TABBABLE)).filter(
    (el) => el.tabIndex >= 0 && !el.closest('[inert]') && !el.closest('[hidden]') && isVisible(el),
  );
}

/**
 * Keeps Tab inside an overlay's panel: from the last stop Tab goes to the
 * first, and Shift+Tab from the first goes to the last. Focus anywhere outside
 * the panel (the page, `<body>`, a popover) is brought back in.
 */
export function trapTab(e: Pick<KeyboardEvent, 'key' | 'shiftKey' | 'preventDefault'>, panel: HTMLElement): void {
  if (e.key !== 'Tab') return;
  const stops = tabbablesIn(panel);
  const active = typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null;
  if (stops.length === 0) {
    e.preventDefault();
    panel.focus({ preventScroll: true });
    return;
  }
  const first = stops[0];
  const last = stops[stops.length - 1];
  if (!active || !panel.contains(active)) {
    e.preventDefault();
    (e.shiftKey ? last : first).focus({ preventScroll: true });
    return;
  }
  if (!stops.includes(active)) {
    // Focus is on the panel or its scroller (focused when it opened, so the
    // keys scroll the content): Tab goes to the next stop after it, Shift+Tab
    // to the one before it, wrapping inside the panel.
    const follows = (el: HTMLElement) => !!(active.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING);
    const target = e.shiftKey
      ? [...stops].reverse().find((el) => !follows(el)) ?? last
      : stops.find(follows) ?? first;
    e.preventDefault();
    target.focus({ preventScroll: true });
    return;
  }
  if (e.shiftKey && active === first) {
    e.preventDefault();
    last.focus({ preventScroll: true });
  } else if (!e.shiftKey && active === last) {
    e.preventDefault();
    first.focus({ preventScroll: true });
  }
}

/** The overlay layer an element sits in, if any. */
function layerOf(el: Element): HTMLElement | null {
  return el.closest<HTMLElement>('[data-overlay-layer]');
}

function isClosingLayer(layer: HTMLElement): boolean {
  return layer.getAttribute('data-state') === 'closing' || layer.hasAttribute('inert');
}

function openerOfLayer(layer: HTMLElement): Element | null {
  return entries.find((e) => e.layer === layer)?.opener ?? closedOpeners.get(layer) ?? null;
}

// Openers of layers that already left the stack, kept for a chain of closes.
const closedOpeners = new WeakMap<HTMLElement, Element | null>();

/**
 * Gives focus back after an overlay closes: to what had focus when it opened,
 * or, if that sits in an overlay that is closing too, to what had focus when
 * that one opened, and so on. Runs after the commit (a microtask), when every
 * overlay closing in the same update has its final state. Leaves focus alone
 * if it has already moved somewhere that isn't the closing overlay.
 */
export function restoreFocus(opener: Element | null, layer: HTMLElement | null): void {
  if (layer) closedOpeners.set(layer, opener);
  const run = () => {
    if (typeof document === 'undefined') return;
    const active = document.activeElement;
    const focusLost =
      !active ||
      active === document.body ||
      (layer !== null && layer.contains(active)) ||
      (!!layerOf(active) && isClosingLayer(layerOf(active)!));
    if (!focusLost) return;
    let target = opener;
    const seen = new Set<Element>();
    while (target && !seen.has(target)) {
      seen.add(target);
      const inLayer = layerOf(target);
      if (!inLayer || !isClosingLayer(inLayer)) break;
      target = openerOfLayer(inLayer);
    }
    if (target && target.isConnected && typeof (target as HTMLElement).focus === 'function') {
      (target as HTMLElement).focus({ preventScroll: true });
    }
  };
  if (typeof queueMicrotask === 'function') queueMicrotask(run);
  else void Promise.resolve().then(run);
}

/** Tests only: empties the stack and releases the lock. */
export function resetOverlayStackForTests(): void {
  entries.splice(0, entries.length);
  releaseLock();
  unlisten();
  emit();
}
