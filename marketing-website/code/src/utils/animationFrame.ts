/**
 * Animation frame — controls when scroll-reveal animations fire.
 *
 * FRAME_HEIGHT_PCT is the single dial: animations trigger when a section's
 * top edge crosses this % down from the viewport top (e.g. 82 = fires when
 * the section is 18% from the bottom of the screen).
 *
 * NOTE: IntersectionObserver requires `root` to be a DOM *ancestor* of the
 * observed element. A sibling div cannot be used as root — so we use
 * `root: null` (the viewport) with `rootMargin` to achieve the same window.
 *
 * To tune: change FRAME_HEIGHT_PCT.
 * To debug: set DEBUG_MODE = true — each debugMark() call draws its own
 *   trigger line at the exact viewport % used by that section, so lines
 *   always match where the IO actually fires. Also enables GSAP ScrollTrigger
 *   markers via ScrollTrigger.defaults in App.tsx.
 */

// ── Debug mode ────────────────────────────────────────────────────────────────
// Single switch for all animation debug overlays:
//   • Per-section trigger lines at their exact viewport positions
//   • Per-element badges showing IO state (pending / triggered)
//   • GSAP ScrollTrigger markers (applied via ScrollTrigger.defaults in App.tsx)
// export const DEBUG_MODE: boolean = true;
export const DEBUG_MODE: boolean = false;

// ── Trigger frame ─────────────────────────────────────────────────────────────
const FRAME_HEIGHT_PCT = 82;

/** Drop into any IntersectionObserver options to apply the animation frame. */
export const animationFrameOptions: IntersectionObserverInit = {
  root: null,
  rootMargin: `0px 0px ${FRAME_HEIGHT_PCT - 100}% 0px`,
};

/**
 * Per-section override — same logic as animationFrameOptions but with a
 * custom frame height. Use when a section needs a different trigger point
 * than the global default.
 *
 * frameHeightPct < 82  → fires when element is further into the viewport
 *                         (animation plays later, section more visible)
 * frameHeightPct > 82  → fires when element is closer to the bottom edge
 *                         (animation plays earlier)
 */
export function animationFrameAt(
  frameHeightPct: number,
): IntersectionObserverInit {
  return { root: null, rootMargin: `0px 0px ${frameHeightPct - 100}% 0px` };
}

// ── IO element debug marker ───────────────────────────────────────────────────
/**
 * In debug mode, outlines an IO-observed element, attaches a state badge,
 * and draws a fixed trigger line at the exact viewport % this section uses.
 *
 * Pass the same frameHeightPct you passed to animationFrameAt() so the line
 * is pixel-accurate. Omit it (or pass FRAME_HEIGHT_PCT) for sections using
 * the global animationFrameOptions.
 *
 * Returns { trigger, cleanup }:
 *   - trigger() — call when the IO fires; badge and line turn green
 *   - cleanup() — call in useEffect cleanup to remove all DOM additions
 * Returns null when DEBUG_MODE is false (zero overhead in production).
 */
export function debugMark(
  el: HTMLElement | null,
  label: string,
  frameHeightPct: number = FRAME_HEIGHT_PCT,
): { trigger: () => void; cleanup: () => void } | null {
  if (!DEBUG_MODE || !el) return null;

  // ── Element outline ──────────────────────────────────────────────────────
  const prevOutline = el.style.outline;
  const prevPosition = el.style.position;

  el.style.outline = "1px dashed rgba(255,80,80,0.6)";
  if (getComputedStyle(el).position === "static") {
    el.style.position = "relative";
  }

  // ── Element badge ────────────────────────────────────────────────────────
  const badge = document.createElement("div");
  badge.textContent = `IO · ${label} · pending`;
  Object.assign(badge.style, {
    position: "absolute",
    top: "6px",
    left: "6px",
    background: "rgba(200,50,50,0.85)",
    color: "#fff",
    fontFamily: "monospace",
    fontSize: "11px",
    lineHeight: "1",
    padding: "3px 8px",
    borderRadius: "3px",
    zIndex: "9999",
    pointerEvents: "none",
    whiteSpace: "nowrap",
  });
  el.appendChild(badge);

  // ── Per-section trigger line ─────────────────────────────────────────────
  // position: fixed at frameHeightPct% — matches exactly where the IO fires
  // (the section's top edge must reach this line to trigger).
  const line = document.createElement("div");
  Object.assign(line.style, {
    position: "fixed",
    top: `${frameHeightPct}%`,
    left: "0",
    width: "100%",
    height: "0",
    borderTop: "1px dashed rgba(255,80,80,0.8)",
    pointerEvents: "none",
    zIndex: "9999",
  });
  const lineLabel = document.createElement("span");
  lineLabel.textContent = `${label} · ${frameHeightPct}%`;
  Object.assign(lineLabel.style, {
    position: "absolute",
    right: "8px",
    top: "4px",
    background: "rgba(200,50,50,0.85)",
    color: "#fff",
    fontFamily: "monospace",
    fontSize: "11px",
    lineHeight: "1",
    padding: "3px 8px",
    borderRadius: "3px",
    whiteSpace: "nowrap",
  });
  line.appendChild(lineLabel);
  document.body.appendChild(line);

  return {
    trigger: () => {
      badge.textContent = `IO · ${label} · triggered ✓`;
      badge.style.background = "rgba(30,180,80,0.85)";
      el.style.outline = "1px dashed rgba(30,180,80,0.6)";
      line.style.borderTopColor = "rgba(30,180,80,0.8)";
      lineLabel.textContent = `${label} · triggered ✓`;
      lineLabel.style.background = "rgba(30,180,80,0.85)";
    },
    cleanup: () => {
      el.style.outline = prevOutline;
      el.style.position = prevPosition;
      badge.remove();
      line.remove();
    },
  };
}
