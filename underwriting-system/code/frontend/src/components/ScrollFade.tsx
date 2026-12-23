import React, { useCallback, useEffect, useRef, useState } from "react";

/*
  ScrollFade — a horizontally scrollable row with edge fades (nav overhaul follow-up).

  Wraps a row of items in an overflow-x scroller (thin token-styled scrollbar, matching the deal
  tabs) and overlays a gradient fade on whichever edge is cut off: right-only at the start, left-only
  at the end, both while scrolling in the middle, neither when everything fits. The fades use the page
  background (var(--midnight)) so the clipped items appear to dissolve into the edge. Used for the
  Underwriting stat cards so they stay readable on narrow viewports instead of overflowing.

  Colors come from the design tokens (var(--*)); no raw literals (req-14 token lint).
*/

const SCROLLFADE_STYLE = `
.scrollfade { position: relative; }
.scrollfade-row {
  display: flex; overflow-x: auto; padding-bottom: 6px;
  scrollbar-width: thin; scrollbar-color: var(--ash) transparent;
}
.scrollfade-row::-webkit-scrollbar { height: 6px; }
.scrollfade-row::-webkit-scrollbar-track { background: transparent; }
.scrollfade-row::-webkit-scrollbar-thumb { background: var(--ash); border-radius: 9999px; }
.scrollfade-row::-webkit-scrollbar-thumb:hover { background: var(--silver); }
.scrollfade-edge {
  position: absolute; top: 0; bottom: 0; width: 56px; pointer-events: none; z-index: 3;
  opacity: 0; transition: opacity 200ms;
}
.scrollfade-edge.show { opacity: 1; }
.scrollfade-edge.left { left: 0; background: linear-gradient(to right, var(--midnight), transparent); }
.scrollfade-edge.right { right: 0; background: linear-gradient(to left, var(--midnight), transparent); }
`;

export function ScrollFade({
  children,
  gap = 16,
  style,
}: {
  children: React.ReactNode;
  gap?: number;
  style?: React.CSSProperties;
}) {
  const rowRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const [showLeft, setShowLeft] = useState(false);
  const [showRight, setShowRight] = useState(false);

  const update = useCallback(() => {
    const el = rowRef.current;
    if (!el) return;
    const { scrollLeft, scrollWidth, clientWidth } = el;
    setShowLeft(scrollLeft > 1);
    setShowRight(scrollLeft + clientWidth < scrollWidth - 1);
  }, []);

  useEffect(() => {
    const row = rowRef.current;
    if (!row) return;
    update();
    row.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    // Observe both the viewport (row) and the content (track) so the fades recompute when the
    // viewport resizes OR the items load/change width.
    let ro: ResizeObserver | undefined;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(update);
      ro.observe(row);
      if (trackRef.current) ro.observe(trackRef.current);
    }
    return () => {
      row.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      ro?.disconnect();
    };
  }, [update]);

  // Mouse drag-to-scroll. Touch / pen keep native scrolling. A small threshold means a plain click
  // (e.g. on an info button) still registers; a real drag scrolls and suppresses the trailing click.
  // Pointer capture keeps move events flowing to (and pinned to) this row even when the cursor leaves
  // the window or crosses the sidebar, so the scroll never flickers; userSelect is locked mid-drag so
  // dragging over other elements never starts a text selection.
  const [dragging, setDragging] = useState(false);
  const dragRef = useRef<{ startX: number; startScroll: number; moved: boolean; pointerId: number } | null>(
    null,
  );
  const suppressClickRef = useRef(false);

  const onDragMove = useCallback((e: PointerEvent) => {
    const st = dragRef.current;
    const el = rowRef.current;
    if (!st || !el || e.pointerId !== st.pointerId) return;
    const dx = e.clientX - st.startX;
    if (!st.moved) {
      if (Math.abs(dx) < 4) return;
      st.moved = true;
      setDragging(true);
      document.body.style.userSelect = "none";
    }
    el.scrollLeft = st.startScroll - dx;
  }, []);

  const onDragEnd = useCallback(() => {
    window.removeEventListener("pointermove", onDragMove);
    window.removeEventListener("pointerup", onDragEnd);
    window.removeEventListener("pointercancel", onDragEnd);
    document.body.style.userSelect = "";
    if (dragRef.current?.moved) {
      suppressClickRef.current = true;
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 0);
    }
    dragRef.current = null;
    setDragging(false);
  }, [onDragMove]);

  const onPointerDown = useCallback(
    (e: React.PointerEvent) => {
      if (e.pointerType !== "mouse" || e.button !== 0) return; // touch / pen use native scrolling
      const el = rowRef.current;
      if (!el) return;
      dragRef.current = { startX: e.clientX, startScroll: el.scrollLeft, moved: false, pointerId: e.pointerId };
      try {
        el.setPointerCapture(e.pointerId);
      } catch {
        /* setPointerCapture can throw if the pointer is already released; non-fatal */
      }
      window.addEventListener("pointermove", onDragMove);
      window.addEventListener("pointerup", onDragEnd);
      window.addEventListener("pointercancel", onDragEnd);
    },
    [onDragMove, onDragEnd],
  );

  // Cancel the click that a drag would otherwise fire on a card / its info button.
  const onClickCapture = useCallback((e: React.MouseEvent) => {
    if (suppressClickRef.current) {
      e.preventDefault();
      e.stopPropagation();
    }
  }, []);

  const canScroll = showLeft || showRight;

  return (
    <div className="scrollfade" style={style}>
      <style>{SCROLLFADE_STYLE}</style>
      <div className={"scrollfade-edge left" + (showLeft ? " show" : "")} />
      <div className={"scrollfade-edge right" + (showRight ? " show" : "")} />
      <div
        className="scrollfade-row"
        ref={rowRef}
        onPointerDown={onPointerDown}
        onClickCapture={onClickCapture}
        style={{
          cursor: dragging ? "grabbing" : canScroll ? "grab" : undefined,
          userSelect: dragging ? "none" : undefined,
        }}
      >
        {/* flex 1 0 auto: grows to fill the row on wide viewports (items share the width), never
            shrinks below its content so it overflows + scrolls on narrow viewports. */}
        <div ref={trackRef} style={{ display: "flex", gap, flex: "1 0 auto" }}>
          {children}
        </div>
      </div>
    </div>
  );
}

export default ScrollFade;
