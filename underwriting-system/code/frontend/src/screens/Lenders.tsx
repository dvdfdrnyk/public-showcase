import React from "react";
import { useNavigate } from "react-router-dom";

import { ScreenHeader, Chip, EmptyState } from "@/components/sus";
import { LenderTabs } from "@/components/LenderTabs";
import {
  SortableTh,
  useColumnResize,
  LENDER_COLS,
  LENDER_DEFAULT_WIDTHS,
  LENDER_SORTERS,
  type LenderTableRow,
  type SortState,
} from "@/components/lender-criteria-fields";
import { useLenderTabsStore, LENDER_DEFAULT_SECTION } from "@/lib/selectedLender";
import { useDataSource } from "@/lib/dataSource";
import { fetchLenders } from "@/lib/api";
import type { LenderRow } from "@/seed/seedData";

/*
  Screen 8 — Lenders (Desk). Now a tabbed LIST that mirrors the Deals screen: the lender tab strip on
  top (LenderTabs), then the resizable + sortable lender table. Clicking a row OPENS that lender as a
  tab and routes into its file (Criteria / Upload criteria sections live in LenderFrame). The criteria
  EDITOR (info + sectioned criteria + save) moved into the opened-lender Criteria section
  (LenderCriteriaEditor); "New lender" is the anchor tab. Rows + status come from the live
  useDataSource('lenders', fetchLenders) -> LendersView; never hardcoded.
*/

/** Map a live LenderRow to the design table-row shape the sort widgets consume. */
function toTableRow(l: LenderRow): LenderTableRow {
  return {
    name: l.name,
    status: l.status === "active" ? "Active" : "Paused",
    version: `v${l.criteriaVersion}`,
    updated: l.lastUpdated,
  };
}

// The .col-resize / .dragging / fixed-th rules from the design's HTML <style> block, scoped here
// (matches the sibling Deals screen) so the resizable column dividers render + drag on this route.
const RESIZE_STYLE = `
table.tbl.colfixed th { position: relative; }
table.tbl.colfixed th > button { max-width: 100%; overflow: hidden; text-overflow: ellipsis; }
.col-resize {
  position: absolute; top: 0; right: 0; width: 11px; height: 100%;
  cursor: col-resize; display: flex; justify-content: center; align-items: stretch; z-index: 3;
  touch-action: none;
}
.col-resize::after {
  content: ""; width: 1px; background: var(--ash); transition: background-color 300ms;
}
.col-resize:hover::after, .col-resize.dragging::after { background: var(--silver); }
`;

export default function Lenders() {
  const { data, isLoading, isError } = useDataSource("lenders", fetchLenders);
  const navigate = useNavigate();
  const { openItems, lastSection, open } = useLenderTabsStore();

  const [sort, setSort] = React.useState<SortState>({ key: null, dir: "asc" });
  const { widths, totalW, tableRef, onResizeStart } = useColumnResize(
    LENDER_COLS,
    LENDER_DEFAULT_WIDTHS,
    "sus-lender-col-widths",
  );

  const lenderRows = data?.lenders ?? [];

  const onSort = (key: string) => {
    const col = LENDER_COLS.find((c) => c.key === key);
    setSort((s) => {
      if (s.key !== key) return { key, dir: col && col.numeric ? "desc" : "asc" };
      return { key, dir: s.dir === "asc" ? "desc" : "asc" };
    });
  };

  // Live rows carry their id (for the row click) + the design table-row shape (for sort + display).
  let rows = lenderRows.map((l) => ({ id: l.id, name: l.name, t: toTableRow(l) }));
  if (sort.key) {
    const get = LENDER_SORTERS[sort.key];
    rows = [...rows].sort((a, b) => {
      const va = get(a.t);
      const vb = get(b.t);
      const cmp = va < vb ? -1 : va > vb ? 1 : 0;
      return sort.dir === "asc" ? cmp : -cmp;
    });
  }

  // Open a lender: a lender NOT already in the tab strip lands on its Criteria section; one already
  // open returns to its last-visited section. Capture "already open" before open() adds the tab.
  function openLender(l: { id: string; name: string }) {
    const alreadyOpen = openItems.some((x) => x.id === l.id);
    open(l.id, l.name);
    const section = alreadyOpen ? (lastSection[l.id] ?? LENDER_DEFAULT_SECTION) : "criteria";
    navigate(`/lenders/${l.id}/${section}`);
  }

  return (
    <div>
      <LenderTabs />
      <style>{RESIZE_STYLE}</style>
      <ScreenHeader
        eyebrow="Desk"
        title="Lenders"
        sub={
          isLoading
            ? "Loading lenders."
            : `${lenderRows.length} lender${lenderRows.length === 1 ? "" : "s"} on the desk. Criteria versions drive matching.`
        }
      />

      <div style={{ border: "1px solid var(--ash)", borderRadius: 4, overflow: "hidden" }}>
        <table ref={tableRef} className="tbl colfixed" style={{ width: "100%" }}>
          <colgroup>
            {LENDER_COLS.map((c) => (
              <col key={c.key} style={{ width: `${(widths[c.key] / totalW) * 100}%` }} />
            ))}
          </colgroup>
          <thead>
            <tr>
              <SortableTh col="name" label="Lender" sort={sort} onSort={onSort} onResizeStart={onResizeStart} />
              <SortableTh col="status" label="Status" sort={sort} onSort={onSort} onResizeStart={onResizeStart} />
              <SortableTh col="version" label="Criteria version" sort={sort} onSort={onSort} numeric onResizeStart={onResizeStart} />
              <SortableTh col="updated" label="Last updated" sort={sort} onSort={onSort} numeric />
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr className="no-hover">
                <td colSpan={4} style={{ height: "auto" }}>
                  <EmptyState>
                    {isLoading
                      ? "Loading lenders."
                      : isError
                        ? "Lenders are unavailable. Try again shortly."
                        : "No lenders configured yet. Populate demo data in Settings to add a sample lender set."}
                  </EmptyState>
                </td>
              </tr>
            ) : (
              rows.map((r) => (
                <tr
                  key={r.id}
                  style={{ cursor: "pointer" }}
                  role="button"
                  tabIndex={0}
                  aria-label={`Open ${r.name}`}
                  onClick={() => openLender(r)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      openLender(r);
                    }
                  }}
                >
                  <td style={{ color: "var(--ivory)" }}>{r.t.name}</td>
                  <td><Chip status={r.t.status} /></td>
                  <td className="num" style={{ color: "var(--stone)" }}>{r.t.version}</td>
                  <td className="num" style={{ color: "var(--stone)" }}>{r.t.updated}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
