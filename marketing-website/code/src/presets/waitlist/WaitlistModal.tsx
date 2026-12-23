import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { gsap } from "gsap";
import { useWaitlist } from "./WaitlistContext";
import { WaitlistWizard } from "./WaitlistWizard";

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function WaitlistModal() {
  const {
    isOpen,
    close,
    status,
    data,
    setErrors,
    triggerRef,
    initialBaseline,
    openDropdowns,
    closeAllDropdowns,
  } = useWaitlist();

  // Keep the portal mounted through exit animation, then unmount.
  const [mounted, setMounted] = useState(isOpen);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const backdropRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const confirmRef = useRef<HTMLDivElement>(null);
  const timelineRef = useRef<gsap.core.Timeline | null>(null);

  // Reset discard overlay when modal opens
  useEffect(() => {
    if (isOpen) setConfirmDiscard(false);
  }, [isOpen]);

  // Mount control. Lifts the portal into the DOM the moment the modal is
  // requested to open; the close-animation effect below later schedules
  // setMounted(false) once the exit timeline lands so the portal stays
  // rendered through its fade-out.
  useEffect(() => {
    if (isOpen) setMounted(true);
  }, [isOpen]);

  // Open / close animation.
  //
  // Why this is split from the mount effect and uses useLayoutEffect:
  //   On a fresh open, isOpen flips true while `mounted` is still false in
  //   the closure of any effect listening to [isOpen] — the portal hasn't
  //   rendered yet, so backdropRef / dialogRef are null and the animation
  //   would be skipped (modal pops in at default opacity). Splitting on
  //   [isOpen, mounted] means this effect re-fires after the portal
  //   commits to the DOM, when refs are populated. useLayoutEffect runs
  //   synchronously after DOM mutation and BEFORE paint, so the
  //   first-tick `set` to opacity 0 lands before the browser ever shows
  //   the modal at full opacity (paired with the inline opacity:0 on the
  //   JSX as belt-and-suspenders against any GSAP first-tick latency).
  useLayoutEffect(() => {
    if (!mounted) return;
    const bd = backdropRef.current;
    const dlg = dialogRef.current;
    if (!bd || !dlg) return;

    const tl = gsap.timeline();
    timelineRef.current = tl;

    if (isOpen) {
      tl.set(bd, { opacity: 0, backdropFilter: "blur(0px)", WebkitBackdropFilter: "blur(0px)" })
        .set(dlg, { opacity: 0, y: 16 })
        .to(bd, { opacity: 1, backdropFilter: "blur(4px)", WebkitBackdropFilter: "blur(4px)", duration: 0.25, ease: "power2.out" })
        .to(
          dlg,
          { opacity: 1, y: 0, duration: 0.38, ease: "power3.out" },
          "<0.05",
        );
    } else {
      tl.to(dlg, { opacity: 0, y: 12, duration: 0.22, ease: "power2.in" })
        .to(bd, { opacity: 0, backdropFilter: "blur(0px)", WebkitBackdropFilter: "blur(0px)", duration: 0.2, ease: "power2.in" }, "<0.05")
        .call(() => setMounted(false));
    }

    return () => {
      tl.kill();
    };
  }, [isOpen, mounted]);

  // Animate confirm overlay in
  useEffect(() => {
    const el = confirmRef.current;
    if (!el || !confirmDiscard) return;
    gsap.fromTo(
      el,
      { opacity: 0 },
      { opacity: 1, duration: 0.22, ease: "power2.out" },
    );
  }, [confirmDiscard]);

  // Body scroll lock while modal is visible.
  //
  // We rely on two CSS primitives and nothing else:
  //   • `body { position: fixed }` — the canonical iOS-safe page-scroll lock.
  //     Body is removed from flow, so neither document nor body has scrollable
  //     content while the modal is open.
  //   • `html { overflow: hidden }` — belt-and-suspenders against overscroll
  //     rubber-band on desktop/mobile browsers that still process wheel on
  //     the root scrolling element.
  //
  // Deliberately NO `wheel`/`touchmove` listener here. A global preventDefault
  // on wheel eats scroll events inside *any* child — including the portal'd
  // multiselect dropdown — even with a whitelist, because browsers check
  // cancelability before dispatching native scroll. Keeping the lock purely
  // CSS-based means every overflow-scrollable region inside the modal
  // (dropdown, future long forms, etc.) just works.
  useEffect(() => {
    if (!mounted) return;
    const scrollY = window.scrollY;
    const body = document.body;
    const html = document.documentElement;
    const prevHtmlOverflow = html.style.overflow;
    body.style.position = "fixed";
    body.style.top = `-${scrollY}px`;
    body.style.width = "100%";
    html.style.overflow = "hidden";

    return () => {
      body.style.position = "";
      body.style.top = "";
      body.style.width = "";
      html.style.overflow = prevHtmlOverflow;
      window.scrollTo(0, scrollY);
    };
  }, [mounted]);

  const isDirty = useCallback(() => {
    // Optional fields: typed content (after trim) counts as dirty; a
    // field typed into and cleared back to empty does not.
    const optionalNonEmpty = Object.keys(data).some((k) => {
      if (k === "name" || k === "email") return false;
      return (data[k] ?? "").trim().length > 0;
    });
    // Name/email are always populated post inline-submit — they only count
    // as dirty when they've drifted from the last persisted baseline.
    const contactChanged = initialBaseline
      ? data.name !== initialBaseline.name ||
        data.email !== initialBaseline.email
      : false;
    return optionalNonEmpty || contactChanged;
  }, [data, initialBaseline]);

  // Intent: user asked to close modal. Decides whether to show in-modal
  // discard confirmation vs close immediately.
  const requestClose = useCallback(() => {
    if (status === "submitting") return;
    if (status === "success" || !isDirty()) {
      setErrors({});
      close();
      return;
    }
    setConfirmDiscard(true);
  }, [close, status, isDirty, setErrors]);

  // Backdrop click: first close any open dropdowns; only route to
  // requestClose once no dropdowns are open. Mirrors the two-stage dismiss
  // pattern users already expect from combobox-style fields.
  const handleBackdropClick = useCallback(() => {
    if (openDropdowns.size > 0) {
      closeAllDropdowns();
      return;
    }
    requestClose();
  }, [openDropdowns, closeAllDropdowns, requestClose]);

  // User confirmed discard in the in-modal dialog
  const handleDiscard = useCallback(() => {
    setConfirmDiscard(false);
    setErrors({});
    close();
  }, [close, setErrors]);

  // User chose to keep editing — dismiss the overlay
  const handleKeepEditing = useCallback(() => {
    setConfirmDiscard(false);
  }, []);

  // ESC: if confirm overlay is open, close it; otherwise trigger requestClose
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      if (confirmDiscard) {
        handleKeepEditing();
      } else {
        requestClose();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [isOpen, requestClose, confirmDiscard, handleKeepEditing]);

  // Focus trap: initial focus + Tab cycle
  useEffect(() => {
    if (!isOpen) return;
    const dlg = dialogRef.current;
    if (!dlg) return;

    const focusFirst = () => {
      const scope = confirmDiscard ? (confirmRef.current ?? dlg) : dlg;
      const nodes = scope.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR);
      const firstInput = Array.from(nodes).find(
        (n) =>
          n.tagName === "INPUT" ||
          n.tagName === "SELECT" ||
          n.tagName === "TEXTAREA",
      );
      (firstInput ?? nodes[0])?.focus();
    };
    const t = window.setTimeout(focusFirst, 60);

    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Tab") return;
      const scope = confirmDiscard ? (confirmRef.current ?? dlg) : dlg;
      const nodes = Array.from(
        scope.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
      ).filter((n) => n.offsetParent !== null || n === document.activeElement);
      if (nodes.length === 0) return;
      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      const active = document.activeElement as HTMLElement | null;
      if (e.shiftKey) {
        if (active === first || !scope.contains(active)) {
          e.preventDefault();
          last.focus();
        }
      } else {
        if (active === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(t);
      document.removeEventListener("keydown", onKey);
    };
  }, [isOpen, confirmDiscard]);

  // On close, restore focus to trigger element
  useEffect(() => {
    if (isOpen || mounted) return;
    triggerRef.current?.focus();
  }, [isOpen, mounted, triggerRef]);

  if (!mounted) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center p-4 md:p-8"
      aria-hidden={!isOpen}
    >
      {/* Backdrop. Initial opacity:0 in JSX guarantees no flash on first
          paint — the layoutEffect timeline above will tween it to 1 before
          the browser paints, but defensively starting hidden means a single
          dropped frame can't expose the unstyled state. */}
      <div
        ref={backdropRef}
        data-waitlist-backdrop="true"
        onClick={handleBackdropClick}
        className="absolute inset-0 bg-midnight/85"
        style={{ opacity: 0 }}
      />

      {/* Modal Container — flows naturally to fit its children. The growth
          transition lives on the content block inside the wizard, not here,
          so the footer stays planted at the bottom of the container at every
          frame of the transition. */}
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="waitlist-modal-title"
        className="relative w-full max-w-xl bg-charcoal border border-ash text-ivory overflow-hidden"
        style={{ borderRadius: 0, opacity: 0 }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Close button */}
        <button
          type="button"
          onClick={requestClose}
          aria-label="Close"
          className="absolute top-[5px] right-[5px] w-8 h-8 flex items-center justify-center text-stone hover:text-ivory transition-colors duration-200 z-20"
          disabled={status === "submitting"}
        >
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
            <line
              x1="1"
              y1="1"
              x2="13"
              y2="13"
              stroke="currentColor"
              strokeWidth="1.25"
            />
            <line
              x1="13"
              y1="1"
              x2="1"
              y2="13"
              stroke="currentColor"
              strokeWidth="1.25"
            />
          </svg>
        </button>

        <WaitlistWizard onDone={close} />

        {/* In-modal discard confirmation — styled to site, replaces window.confirm */}
        {confirmDiscard && (
          <div
            ref={confirmRef}
            role="alertdialog"
            aria-labelledby="waitlist-discard-title"
            aria-describedby="waitlist-discard-body"
            className="absolute inset-0 bg-charcoal/95 flex items-center justify-center p-6 z-10"
            style={{
              opacity: 0,
              backdropFilter: "blur(2px)",
              WebkitBackdropFilter: "blur(2px)",
            }}
          >
            <div className="flex flex-col items-center text-center gap-6 max-w-md">
              <h3
                id="waitlist-discard-title"
                className="font-playfair italic text-ivory font-normal leading-tight"
                style={{ fontSize: "clamp(22px, 2.8vw, 32px)" }}
              >
                Discard your progress?
              </h3>
              <p
                id="waitlist-discard-body"
                className="font-inter text-stone text-[11px] uppercase tracking-[0.22em]"
              >
                You've entered information that will be lost.
              </p>
              <div className="flex items-center gap-6 mt-2">
                <button
                  type="button"
                  onClick={handleKeepEditing}
                  className="font-inter text-stone hover:text-ivory text-[11px] uppercase tracking-[0.22em] transition-colors duration-200"
                >
                  Keep Editing
                </button>
                <button
                  type="button"
                  onClick={handleDiscard}
                  className="relative inline-flex items-center justify-center font-inter text-[11px] uppercase tracking-[0.2em] border border-error text-error bg-transparent hover:bg-error hover:text-midnight transition-colors duration-200 cursor-pointer"
                  style={{ padding: "12px 24px", borderRadius: 0 }}
                >
                  <span>Discard</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
