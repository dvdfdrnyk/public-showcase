import React, { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";

import type { EntityTabsStore } from "@/lib/entityTabs";

/*
  EntityTabs — the generic VSCode-style open-items tab strip (nav overhaul, extracted from DealTabs so
  the FULL tab UX is implemented ONCE and reused by every tabbed entity). It renders the permanent
  anchors (list + "New X") then the open items (pinned-first), each with a status dot, name, and close
  control. Features: click-to-switch, "+" picker, drag-to-reorder, pin, right-click context menu, and
  an overflow chevron. Pure presentation over an EntityTabsStore + a list of rows; the deal/lender
  wrappers supply the rows, anchors, route builder, and labels.

  Colors/fonts come from the design tokens (var(--*)); hover/active states live in the scoped style
  block below. Class names are shared across entities (one stylesheet hook for all tab strips).
*/

const ENTITY_TABS_STYLE = `
.deal-tabs {
  display: flex; align-items: stretch; gap: 8px;
  border-bottom: 1px solid var(--smoke); margin-bottom: 24px;
}
.deal-tabs-scroll {
  display: flex; align-items: stretch; gap: 4px; overflow-x: auto; flex: 1 1 auto;
  scrollbar-width: thin;
  scrollbar-color: var(--ash) transparent;
}
.deal-tabs-scroll::-webkit-scrollbar { height: 6px; }
.deal-tabs-scroll::-webkit-scrollbar-track { background: transparent; }
.deal-tabs-scroll::-webkit-scrollbar-thumb { background: var(--ash); border-radius: 9999px; }
.deal-tabs-scroll::-webkit-scrollbar-thumb:hover { background: var(--silver); }
.deal-tab {
  display: inline-flex; align-items: center; gap: 8px; flex-shrink: 0; max-width: 220px;
  padding: 9px 10px 9px 12px; background: transparent; border: none;
  border-bottom: 2px solid transparent; cursor: pointer;
  font-family: var(--font-ui);
  font-size: 12px; color: var(--stone); white-space: nowrap;
  transition: color 300ms, background-color 300ms, border-color 300ms;
}
.deal-tab:hover { color: var(--silver); background: var(--charcoal); }
.deal-tab.active { color: var(--ivory); background: var(--charcoal); border-bottom-color: var(--ivory); }
.deal-tab.dragging { opacity: 0.4; }
.deal-tab-anchor { border-right: 1px solid var(--ash); margin-right: 4px; padding-right: 12px; gap: 7px; }
.deal-tab-name { overflow: hidden; text-overflow: ellipsis; }
.deal-tab-dot { width: 6px; height: 6px; border-radius: 9999px; flex-shrink: 0; }
.deal-tab-close, .deal-tab-add, .deal-tab-overflow {
  display: inline-flex; align-items: center; justify-content: center;
  background: transparent; border: none; cursor: pointer; padding: 2px;
  color: var(--stone); border-radius: 2px; flex-shrink: 0;
  transition: color 300ms, background-color 300ms;
}
.deal-tab-close:hover { color: var(--ivory); background: var(--smoke); }
.deal-tab-add, .deal-tab-overflow { padding: 6px 8px; align-self: center; }
.deal-tab-add:hover, .deal-tab-overflow:hover { color: var(--ivory); }
.deal-pop {
  position: absolute; z-index: 220; min-width: 200px;
  background: var(--charcoal); border: 1px solid var(--ash); border-radius: 4px;
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.5); padding: 4px;
}
.deal-menu { position: fixed; }
.deal-pop button.deal-pop-item {
  display: flex; align-items: center; gap: 8px; width: 100%; text-align: left;
  background: transparent; border: none; cursor: pointer; padding: 7px 10px; border-radius: 2px;
  font-family: var(--font-ui);
  font-size: 12px; color: var(--stone); white-space: nowrap;
  transition: color 300ms, background-color 300ms;
}
.deal-pop button.deal-pop-item:hover, .deal-pop button.deal-pop-item.cursor { color: var(--ivory); background: var(--smoke); }
.deal-pop .deal-pop-sep { height: 1px; background: var(--ash); margin: 4px 0; }
.deal-pop .deal-pop-empty { padding: 10px; font-size: 12px; color: var(--stone); }
.deal-picker-input {
  display: block; width: 100%; background: transparent; border: none;
  border-bottom: 1px solid var(--ash); color: var(--ivory);
  font-family: var(--font-ui);
  font-size: 12px; padding: 8px 10px; outline: none; margin-bottom: 4px;
}
.deal-picker-input::placeholder { color: var(--stone); }
`;

/* ── Shared tab icons (exported so wrappers can build their anchors) ───────── */
export function CloseMark() {
  return (
    <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
      <path d="M2 2 L8 8 M8 2 L2 8" stroke="currentColor" strokeWidth="1.2" />
    </svg>
  );
}
export function PinMark({ color = "var(--silver)" }: { color?: string }) {
  return (
    <svg width="9" height="9" viewBox="0 0 9 9" fill="none" aria-hidden="true" style={{ flexShrink: 0 }}>
      <path d="M4.5 1 L4.5 5 M2.4 5 L6.6 5 M4.5 5 L4.5 8" stroke={color} strokeWidth="1" />
    </svg>
  );
}
export function PlusMark() {
  return (
    <svg width="11" height="11" viewBox="0 0 11 11" fill="none" aria-hidden="true">
      <path d="M5.5 1 V10 M1 5.5 H10" stroke="currentColor" strokeWidth="1.1" />
    </svg>
  );
}
export function ChevronMark() {
  return (
    <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
      <path d="M2 3.5 L5 6.5 L8 3.5" stroke="currentColor" strokeWidth="1.1" />
    </svg>
  );
}
export function ListMark() {
  return (
    <svg width="11" height="11" viewBox="0 0 11 11" fill="none" aria-hidden="true" style={{ flexShrink: 0 }}>
      <path d="M1 2 H10 M1 5.5 H10 M1 9 H10" stroke="currentColor" strokeWidth="1.1" />
    </svg>
  );
}

/** Outside-click + Escape dismissal for a popover (mirrors the ConfirmDialog / InfoTip patterns). */
function useDismiss<T extends HTMLElement>(open: boolean, onClose: () => void) {
  const ref = useRef<T>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);
  return ref;
}

interface MenuState {
  id: string;
  x: number;
  y: number;
}

/** A live row for the status dot + the picker list. `statusColor` is precomputed by the wrapper. */
export interface EntityTabRow {
  id: string;
  name: string;
  statusColor: string;
}

/** A permanent anchor tab rendered before the open-item tabs (e.g. the list + the "New X" screen). */
export interface EntityTabAnchor {
  key: string;
  label: string;
  /** aria-label override (e.g. "Deals list" while the visible label is "Deals"). Defaults to label. */
  ariaLabel?: string;
  to: string;
  active: boolean;
  icon: ReactNode;
  /** Draw the group divider after this anchor (separates anchors from the open-item tabs). */
  dividerAfter?: boolean;
}

export interface EntityTabsProps {
  store: EntityTabsStore;
  /** Live rows (status dots on tabs + the "+" picker list). */
  rows: EntityTabRow[];
  /** The id currently being VIEWED (the route param); null on the list / "new" screens. */
  viewingId: string | null;
  /** Permanent anchor tabs before the open-item tabs. */
  anchors: EntityTabAnchor[];
  /** Build an item's URL at a given section slug. */
  buildPath: (id: string, section: string) => string;
  /** Section a freshly-opened item lands on (e.g. "profile" / "criteria"). */
  firstSection: string;
  /** Fallback section for an already-open item that has no recorded last section. */
  defaultSection: string;
  /** Where to navigate when the viewed item's tab closes and nothing remains (e.g. "/deals"). */
  listPath: string;
  /** aria-label for the "+" picker button (e.g. "Open a deal"). */
  pickerLabel: string;
  /** Placeholder for the picker search input (e.g. "Search deals by name"). */
  pickerPlaceholder: string;
  /** Empty-state text for the picker (e.g. "No deals match."). */
  pickerEmpty: string;
}

export function EntityTabs({
  store,
  rows,
  viewingId,
  anchors,
  buildPath,
  firstSection,
  defaultSection,
  listPath,
  pickerLabel,
  pickerPlaceholder,
  pickerEmpty,
}: EntityTabsProps) {
  const navigate = useNavigate();
  const {
    openItems,
    lastSection,
    open,
    close,
    reorder,
    togglePin,
    closeOthers,
    closeAll,
    closeToRight,
    pruneOpen,
  } = store;

  // Drop persisted tabs whose item is gone (deleted / different org) once the live list loads.
  useEffect(() => {
    if (rows.length > 0) pruneOpen(rows.map((r) => r.id));
  }, [rows, pruneOpen]);

  const sectionFor = useCallback(
    (id: string) => lastSection[id] ?? defaultSection,
    [lastSection, defaultSection],
  );
  const goTo = useCallback(
    (id: string) => navigate(buildPath(id, sectionFor(id))),
    [navigate, buildPath, sectionFor],
  );

  // A close-family result is the id that should become active (or null); navigate there if it moved.
  const applyAndNav = useCallback(
    (next: string | null) => {
      if (!viewingId) return; // on the list: closing a background tab keeps you on the list
      if (next === viewingId) return;
      if (next) goTo(next);
      else navigate(listPath);
    },
    [viewingId, goTo, navigate, listPath],
  );

  /* ── Tab picker ("+") ─────────────────────────────────── */
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerFilter, setPickerFilter] = useState("");
  const pickerRef = useDismiss<HTMLDivElement>(pickerOpen, () => setPickerOpen(false));
  const pickerMatches = useMemo(() => {
    const q = pickerFilter.trim().toLowerCase();
    const base = q ? rows.filter((d) => d.name.toLowerCase().includes(q)) : rows;
    return base.slice(0, 50);
  }, [rows, pickerFilter]);
  const openFromPicker = (row: EntityTabRow) => {
    // Match the list behavior: a row not already open lands on the first section; one already open
    // returns to its last-visited section. Check before open() adds the tab.
    const alreadyOpen = openItems.some((d) => d.id === row.id);
    open(row.id, row.name);
    setPickerOpen(false);
    setPickerFilter("");
    if (alreadyOpen) goTo(row.id);
    else navigate(buildPath(row.id, firstSection));
  };

  /* ── Overflow dropdown ────────────────────────────────── */
  const scrollRef = useRef<HTMLDivElement>(null);
  const [overflowing, setOverflowing] = useState(false);
  const [overflowOpen, setOverflowOpen] = useState(false);
  const overflowRef = useDismiss<HTMLDivElement>(overflowOpen, () => setOverflowOpen(false));
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const measure = () => setOverflowing(el.scrollWidth > el.clientWidth + 1);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [openItems.length]);
  // Keep the active tab in view when it changes (scrolling overflow strips to the selection).
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !viewingId) return;
    const safeId = typeof CSS !== "undefined" && CSS.escape ? CSS.escape(viewingId) : viewingId;
    const tab = el.querySelector<HTMLElement>(`[data-item-id="${safeId}"]`);
    tab?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [viewingId, openItems.length]);

  /* ── Right-click context menu ─────────────────────────── */
  const [menu, setMenu] = useState<MenuState | null>(null);
  const menuRef = useDismiss<HTMLDivElement>(menu != null, () => setMenu(null));
  const openMenu = (e: React.MouseEvent, id: string) => {
    e.preventDefault();
    setMenu({ id, x: e.clientX, y: e.clientY });
  };
  const menuItem = menu ? openItems.find((d) => d.id === menu.id) : undefined;

  /* ── Drag reorder ─────────────────────────────────────── */
  const [dragIndex, setDragIndex] = useState<number | null>(null);

  const handleClose = (id: string) => applyAndNav(close(id));

  const statusColorFor = (id: string) => rows.find((r) => r.id === id)?.statusColor ?? "var(--stone)";

  return (
    <div className="deal-tabs">
      <style>{ENTITY_TABS_STYLE}</style>

      <div className="deal-tabs-scroll" ref={scrollRef}>
        {/* Permanent anchors: the list + "New X", a home group before the open-item tabs. */}
        {anchors.map((a) => (
          <button
            key={a.key}
            type="button"
            role="tab"
            aria-selected={a.active}
            aria-label={a.ariaLabel ?? a.label}
            className={"deal-tab" + (a.dividerAfter ? " deal-tab-anchor" : "") + (a.active ? " active" : "")}
            onClick={() => navigate(a.to)}
          >
            {a.icon}
            <span className="deal-tab-name">{a.label}</span>
          </button>
        ))}
        {openItems.map((d, index) => {
          const isActive = d.id === viewingId;
          return (
            <div
              key={d.id}
              data-item-id={d.id}
              className={"deal-tab" + (isActive ? " active" : "") + (dragIndex === index ? " dragging" : "")}
              role="tab"
              aria-selected={isActive}
              tabIndex={0}
              draggable
              onClick={() => goTo(d.id)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  goTo(d.id);
                }
              }}
              onContextMenu={(e) => openMenu(e, d.id)}
              onDragStart={(e) => {
                setDragIndex(index);
                e.dataTransfer.effectAllowed = "move";
              }}
              onDragOver={(e) => {
                e.preventDefault();
                e.dataTransfer.dropEffect = "move";
              }}
              onDrop={(e) => {
                e.preventDefault();
                if (dragIndex != null && dragIndex !== index) reorder(dragIndex, index);
                setDragIndex(null);
              }}
              onDragEnd={() => setDragIndex(null)}
            >
              {d.pinned ? <PinMark /> : <span className="deal-tab-dot" style={{ background: statusColorFor(d.id) }} />}
              <span className="deal-tab-name">{d.name}</span>
              <button
                type="button"
                className="deal-tab-close"
                aria-label={`Close ${d.name}`}
                onClick={(e) => {
                  e.stopPropagation();
                  handleClose(d.id);
                }}
              >
                <CloseMark />
              </button>
            </div>
          );
        })}
      </div>

      {/* "+" picker */}
      <div style={{ position: "relative", alignSelf: "center" }} ref={pickerRef}>
        <button
          type="button"
          className="deal-tab-add"
          aria-label={pickerLabel}
          onClick={() => {
            setOverflowOpen(false);
            setPickerOpen((o) => !o);
          }}
        >
          <PlusMark />
        </button>
        {pickerOpen && (
          <div className="deal-pop" style={{ top: "calc(100% + 6px)", right: 0 }}>
            <input
              className="deal-picker-input"
              placeholder={pickerPlaceholder}
              value={pickerFilter}
              autoFocus
              onChange={(e) => setPickerFilter(e.target.value)}
            />
            {pickerMatches.length === 0 ? (
              <div className="deal-pop-empty">{pickerEmpty}</div>
            ) : (
              pickerMatches.map((row) => (
                <button
                  key={row.id}
                  type="button"
                  className="deal-pop-item"
                  onClick={() => openFromPicker(row)}
                >
                  <span className="deal-tab-dot" style={{ background: row.statusColor }} />
                  <span className="deal-tab-name">{row.name}</span>
                </button>
              ))
            )}
          </div>
        )}
      </div>

      {/* Overflow chevron (only when the strip exceeds its width) */}
      {overflowing && (
        <div style={{ position: "relative", alignSelf: "center" }} ref={overflowRef}>
          <button
            type="button"
            className="deal-tab-overflow"
            aria-label="Show all open tabs"
            onClick={() => {
              setPickerOpen(false);
              setOverflowOpen((o) => !o);
            }}
          >
            <ChevronMark />
          </button>
          {overflowOpen && (
            <div className="deal-pop" style={{ top: "calc(100% + 6px)", right: 0, maxHeight: 320, overflowY: "auto" }}>
              {openItems.map((d) => (
                <button
                  key={d.id}
                  type="button"
                  className={"deal-pop-item" + (d.id === viewingId ? " cursor" : "")}
                  onClick={() => {
                    setOverflowOpen(false);
                    goTo(d.id);
                  }}
                >
                  {d.pinned ? <PinMark /> : <span className="deal-tab-dot" style={{ background: statusColorFor(d.id) }} />}
                  <span className="deal-tab-name">{d.name}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Right-click context menu */}
      {menu && menuItem && (
        <div className="deal-pop deal-menu" style={{ top: menu.y, left: menu.x }} ref={menuRef}>
          <button
            type="button"
            className="deal-pop-item"
            onClick={() => {
              applyAndNav(close(menu.id));
              setMenu(null);
            }}
          >
            Close
          </button>
          <button
            type="button"
            className="deal-pop-item"
            onClick={() => {
              applyAndNav(closeOthers(menu.id));
              setMenu(null);
            }}
          >
            Close others
          </button>
          <button
            type="button"
            className="deal-pop-item"
            onClick={() => {
              applyAndNav(closeToRight(menu.id));
              setMenu(null);
            }}
          >
            Close to the right
          </button>
          <button
            type="button"
            className="deal-pop-item"
            onClick={() => {
              applyAndNav(closeAll());
              setMenu(null);
            }}
          >
            Close all
          </button>
          <div className="deal-pop-sep" />
          <button
            type="button"
            className="deal-pop-item"
            onClick={() => {
              togglePin(menu.id);
              setMenu(null);
            }}
          >
            {menuItem.pinned ? "Unpin" : "Pin"}
          </button>
        </div>
      )}
    </div>
  );
}

export default EntityTabs;
