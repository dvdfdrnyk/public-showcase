import { useEffect, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";

import type { EntityTabsStore } from "@/lib/entityTabs";

/*
  EntityFrame — the generic per-item file shell (extracted from DealFrame). Renders the tab strip,
  a header (eyebrow + title + subline + optional status chip), the section sub-nav, then the screen
  body. It also keeps the store in sync with the URL: the active item's tab is opened + activated, and
  the active section is recorded as the item's last-visited section (so a tab click returns there).

  Entity-agnostic: the deal/lender wrappers supply the tab strip, the sections, the header content,
  and the route builder. One implementation, reused by every tabbed entity's file view.
*/

export interface FrameSection {
  /** Section id used for the active-highlight (may differ from the URL slug). */
  id: string;
  label: string;
  /** URL slug for this section. */
  section: string;
}

export interface EntityFrameProps {
  /** The entity's generic tab store (for the open + last-section sync). */
  store: EntityTabsStore;
  /** The tab strip element (already wired by the entity wrapper). */
  tabs: ReactNode;
  /** The active item id (route param), or null on a bare/empty route. */
  itemId: string | null;
  /** The item's display name, used to keep the tab label fresh once the row resolves. */
  itemName?: string;
  /** Sections for the sub-nav. */
  sections: FrameSection[];
  /** The active section id (drives the sub-nav highlight). */
  activeId: string;
  /** Build a section URL for an item. */
  buildPath: (id: string, section: string) => string;
  /** Header eyebrow (e.g. "Deal file" / "Lender"). */
  eyebrow: string;
  title: string;
  subline: string;
  /** Optional status chip rendered at the right of the header. */
  statusChip?: ReactNode;
  /** Empty-state body shown when there is no active item (e.g. on the bare list route). */
  children: ReactNode;
}

export function EntityFrame({
  store,
  tabs,
  itemId,
  itemName,
  sections,
  activeId,
  buildPath,
  eyebrow,
  title,
  subline,
  statusChip,
  children,
}: EntityFrameProps) {
  const navigate = useNavigate();
  const { open, setLastSection } = store;
  const activeSection = sections.find((s) => s.id === activeId)?.section ?? activeId;

  // Sync the URL item into the tab store: ensure its tab is open + active, refreshing the tab name
  // once the row resolves. Switching SECTIONS (same itemId) does not re-run this (itemName stable).
  useEffect(() => {
    if (itemId) open(itemId, itemName ?? null);
  }, [itemId, itemName, open]);

  // Remember the last section per item so a tab click returns where the user left off.
  useEffect(() => {
    if (itemId) setLastSection(itemId, activeSection);
  }, [itemId, activeSection, setLastSection]);

  return (
    <div>
      {tabs}
      <header style={{ paddingBottom: 0, borderBottom: "1px solid var(--smoke)", marginBottom: 32 }}>
        <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 24 }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <span className="eyebrow">{eyebrow}</span>
            <h1 className="screen-title">{title}</h1>
            <p style={{ margin: 0, fontSize: 13, color: "var(--stone)" }}>{subline}</p>
          </div>
          {statusChip}
        </div>
        <nav style={{ display: "flex", gap: 28, marginTop: 24 }}>
          {sections.map((t) => (
            <button
              key={t.id}
              onClick={() => itemId && navigate(buildPath(itemId, t.section))}
              disabled={!itemId}
              style={{
                background: "none",
                border: "none",
                cursor: itemId ? "pointer" : "default",
                padding: "0 0 12px",
                fontFamily: "var(--font-ui)",
                fontSize: 11,
                textTransform: "uppercase",
                letterSpacing: "0.14em",
                color: activeId === t.id ? "var(--ivory)" : "var(--stone)",
                borderBottom: activeId === t.id ? "1px solid var(--ivory)" : "1px solid transparent",
                marginBottom: -1,
                transition: "color 300ms, border-color 300ms",
              }}
            >
              {t.label}
            </button>
          ))}
        </nav>
      </header>
      {children}
    </div>
  );
}

export default EntityFrame;
