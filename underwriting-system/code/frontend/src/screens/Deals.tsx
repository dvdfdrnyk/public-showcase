import React, { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";

import { ScreenHeader, Chip, EmptyState } from "@/components/sus";
import { DealTabs } from "@/components/DealTabs";
import { useDataSource } from "@/lib/dataSource";
import { fetchDeals } from "@/lib/api";
import { useDealTabs, DEFAULT_SECTION } from "@/lib/selectedDeal";
import { money, STATUS_LABEL, STATUS_CHIP_KEY } from "@/lib/format";
import { DEAL_STATUSES, type DealStatus, type DealRow } from "@/seed/seedData";

// Screen 2: Deal list. Transcribed pixel-for-pixel from the design handoff
// (screens-core.jsx DealListScreen + its SortArrow / SortableTh / useColumnResize helpers and
// the DEAL_COLS / DEAL_DEFAULT_WIDTHS / SUS_SORTERS column scaffolding) onto the LIVE deal list:
// useDataSource('deals', fetchDeals) -> DealRow[].
//
// The design's resizable + sortable fixed-layout table is preserved exactly: drag a column
// divider to trade width with its neighbor (persisted to localStorage), click a header to sort,
// filter by status chip, search by merchant name. Sorting/filtering/search are client-side state
// over the fetched rows. The design's d.name/d.revenue/etc. are bound to the live fields
// (legalName / monthlyRevenue / status code / submittedDate / assignedRep); money() formats
// revenue; status renders via <Chip status={STATUS_CHIP_KEY[code]}>{STATUS_LABEL[code]}</Chip>.
//
// LIVE BEHAVIOR PRESERVED: clicking a row calls selectDeal(id, legalName) then navigates to
// /deals/processing so the broker watches the deal parse (the current Deals.tsx contract).
//
// The .col-resize / .dragging / table.tbl.colfixed th rules live in the design's HTML <style> block
// but not in the shared index.css; they are injected here, component-scoped, so the resize grips
// render without touching the shared stylesheet.

type Filter = DealStatus | "All";

// Deal table sorting. Status sorts in pipeline order, submitted by recency. Bound to LIVE fields.
const SUS_STATUS_ORDER: DealStatus[] = [
  "Processing",
  "NeedsReview",
  "Matched",
  "Sent",
  "Funded",
  "Declined",
  "Flagged",
];
const SUS_SORTERS: Record<string, (d: DealRow) => number | string> = {
  name: (d) => d.legalName.toLowerCase(),
  industry: (d) => d.industry.toLowerCase(),
  revenue: (d) => d.monthlyRevenue,
  status: (d) => SUS_STATUS_ORDER.indexOf(d.status),
  submitted: (d) => {
    const [m, day] = d.submittedDate.split("/").map(Number);
    return m * 100 + day;
  },
  rep: (d) => d.assignedRep.toLowerCase(),
};

function SortArrow({ dir, faded }: { dir: "asc" | "desc"; faded?: boolean }) {
  return (
    <svg
      width="8"
      height="9"
      viewBox="0 0 8 9"
      fill="none"
      aria-hidden="true"
      style={{ flexShrink: 0, opacity: faded ? 0.35 : 1, transition: "opacity 300ms" }}
    >
      {dir === "asc" ? (
        <path d="M1 6 L4 2.5 L7 6" stroke="currentColor" strokeWidth="1" />
      ) : (
        <path d="M1 3 L4 6.5 L7 3" stroke="currentColor" strokeWidth="1" />
      )}
    </svg>
  );
}

interface SortState {
  key: string | null;
  dir: "asc" | "desc";
}

function SortableTh({
  col,
  label,
  sort,
  onSort,
  numeric,
  onResizeStart,
}: {
  col: string;
  label: string;
  sort: SortState;
  onSort: (key: string) => void;
  numeric?: boolean;
  onResizeStart?: (col: string, e: React.PointerEvent<HTMLSpanElement>) => void;
}) {
  const active = sort.key === col;
  return (
    <th
      className={numeric ? "num" : undefined}
      aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : undefined}
    >
      <button
        onClick={() => onSort(col)}
        style={{
          background: "none",
          border: "none",
          cursor: "pointer",
          padding: 0,
          font: "inherit",
          color: active ? "var(--ivory)" : "inherit",
          textTransform: "inherit",
          letterSpacing: "inherit",
          display: "inline-flex",
          alignItems: "center",
          gap: 6,
          transition: "color 300ms",
        }}
      >
        {label}
        <SortArrow dir={active ? sort.dir : "desc"} faded={!active} />
      </button>
      {onResizeStart && (
        <span
          className="col-resize"
          role="separator"
          aria-orientation="vertical"
          aria-label={`Resize ${label} column`}
          onPointerDown={(e) => {
            e.stopPropagation();
            onResizeStart(col, e);
          }}
          onClick={(e) => e.stopPropagation()}
        />
      )}
    </th>
  );
}

// Deal-list columns. Widths are content-independent (table-layout: fixed) so they stay static
// across every status filter; the user can drag to resize.
interface DealCol {
  key: string;
  label: string;
  min: number;
  numeric?: boolean;
}
const DEAL_COLS: DealCol[] = [
  { key: "name", label: "Merchant", min: 130 },
  { key: "industry", label: "Industry", min: 110 },
  { key: "revenue", label: "Monthly revenue", min: 130, numeric: true },
  { key: "status", label: "Status", min: 110 },
  { key: "submitted", label: "Submitted", min: 100, numeric: true },
  { key: "rep", label: "Rep", min: 100 },
];
const DEAL_DEFAULT_WIDTHS: Record<string, number> = {
  name: 240,
  industry: 210,
  revenue: 175,
  status: 160,
  submitted: 140,
  rep: 175,
};

// Reusable paired-resize for fixed-layout tables: dragging a divider trades width between a column
// and its neighbor, persisted under storageKey. Returns the colgroup widths plus the handler
// SortableTh wires to its resize grip.
function useColumnResize(cols: DealCol[], defaultWidths: Record<string, number>, storageKey: string) {
  const [widths, setWidths] = useState<Record<string, number>>(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      const saved = raw ? (JSON.parse(raw) as Record<string, number>) : null;
      if (saved) return { ...defaultWidths, ...saved };
    } catch {
      /* ignore */
    }
    return { ...defaultWidths };
  });
  const tableRef = React.useRef<HTMLTableElement>(null);
  const totalW = cols.reduce((s, c) => s + widths[c.key], 0);
  const onResizeStart = (col: string, e: React.PointerEvent<HTMLSpanElement>) => {
    const idx = cols.findIndex((c) => c.key === col);
    const next = cols[idx + 1];
    if (!next) return;
    const tableW = (tableRef.current && tableRef.current.offsetWidth) || totalW;
    const scale = totalW / tableW;
    const startX = e.clientX;
    const startW = widths[col];
    const startNext = widths[next.key];
    const min = cols[idx]?.min || 90;
    const minNext = next.min || 90;
    const target = e.currentTarget;
    target.classList.add("dragging");
    const onMove = (ev: PointerEvent) => {
      let delta = (ev.clientX - startX) * scale;
      delta = Math.max(min - startW, Math.min(startNext - minNext, delta));
      setWidths((prev) => ({ ...prev, [col]: startW + delta, [next.key]: startNext - delta }));
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      target.classList.remove("dragging");
      setWidths((prev) => {
        localStorage.setItem(storageKey, JSON.stringify(prev));
        return prev;
      });
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };
  return { widths, totalW, tableRef, onResizeStart };
}

// The .col-resize / .dragging / fixed-th rules from the design's HTML <style> block, scoped here.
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

export default function Deals() {
  const { data, isLoading, isError } = useDataSource("deals", () => fetchDeals());
  const { openDeals, lastSection, selectDeal } = useDealTabs();
  const navigate = useNavigate();
  const [filter, setFilter] = useState<Filter>("All");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<SortState>({ key: null, dir: "asc" });
  const { widths, totalW, tableRef, onResizeStart } = useColumnResize(
    DEAL_COLS,
    DEAL_DEFAULT_WIDTHS,
    "sus-deal-col-widths",
  );

  // Selecting a deal sets it as the active deal (the detail screens read it) then routes into the
  // deal file. A deal NOT currently open lands on the Merchant profile (the natural place to start
  // reviewing a merchant); a deal already open in the tab strip returns to where the broker left off
  // (its last-visited section). Capture "already open" BEFORE selectDeal, which adds the tab.
  function openDeal(deal: DealRow) {
    const alreadyOpen = openDeals.some((d) => d.id === deal.id);
    selectDeal(deal.id, deal.legalName);
    const section = alreadyOpen ? (lastSection[deal.id] ?? DEFAULT_SECTION) : "profile";
    navigate(`/deals/${deal.id}/${section}`);
  }

  const onSort = (key: string) => {
    setSort((s) => {
      if (s.key !== key) {
        // Submitted defaults to most recent first; everything else ascending.
        return { key, dir: key === "submitted" ? "desc" : "asc" };
      }
      return { key, dir: s.dir === "asc" ? "desc" : "asc" };
    });
  };

  const statuses: Filter[] = ["All", ...DEAL_STATUSES];

  const rows = useMemo(() => {
    const base = (data ?? []).filter(
      (d) =>
        (filter === "All" || d.status === filter) &&
        (query === "" || d.legalName.toLowerCase().includes(query.toLowerCase())),
    );
    if (!sort.key) return base;
    const get = SUS_SORTERS[sort.key];
    return [...base].sort((a, b) => {
      const va = get(a);
      const vb = get(b);
      const cmp = va < vb ? -1 : va > vb ? 1 : 0;
      return sort.dir === "asc" ? cmp : -cmp;
    });
  }, [data, filter, query, sort]);

  if (isLoading) {
    return <p style={{ margin: 0, fontSize: 13, color: "var(--stone)" }}>Loading deals.</p>;
  }
  if (isError) {
    return (
      <p style={{ margin: 0, fontSize: 13, color: "var(--stone)" }}>
        Deals are unavailable. Try again shortly.
      </p>
    );
  }

  const loaded = data ?? [];

  return (
    <div>
      <DealTabs />
      <style>{RESIZE_STYLE}</style>
      <ScreenHeader
        eyebrow="Overview"
        title="Deals"
        sub="Select a row to open the file."
        actions={<button className="btn" onClick={() => navigate("/deals/new")}>New deal</button>}
      />
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 24, marginBottom: 20 }}>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {statuses.map((s) => (
            <button
              key={s}
              onClick={() => setFilter(s)}
              className="chip"
              style={{
                cursor: "pointer",
                color: filter === s ? "var(--ivory)" : "var(--stone)",
                borderColor: filter === s ? "var(--silver)" : "var(--ash)",
                background: "transparent",
                transition: "color 300ms, border-color 300ms",
              }}
            >
              {s === "All" ? "All" : STATUS_LABEL[s]}
            </button>
          ))}
        </div>
        <input
          className="input"
          style={{ width: 240 }}
          placeholder="Search merchant name"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      <div style={{ border: "1px solid var(--ash)", borderRadius: 4, overflow: "hidden" }}>
        <table ref={tableRef} className="tbl colfixed" style={{ width: "100%" }}>
          <colgroup>
            {DEAL_COLS.map((c) => (
              <col key={c.key} style={{ width: `${(widths[c.key] / totalW) * 100}%` }} />
            ))}
          </colgroup>
          <thead>
            <tr>
              <SortableTh col="name" label="Merchant" sort={sort} onSort={onSort} onResizeStart={onResizeStart} />
              <SortableTh col="industry" label="Industry" sort={sort} onSort={onSort} onResizeStart={onResizeStart} />
              <SortableTh col="revenue" label="Monthly revenue" sort={sort} onSort={onSort} numeric onResizeStart={onResizeStart} />
              <SortableTh col="status" label="Status" sort={sort} onSort={onSort} onResizeStart={onResizeStart} />
              <SortableTh col="submitted" label="Submitted" sort={sort} onSort={onSort} numeric onResizeStart={onResizeStart} />
              <SortableTh col="rep" label="Rep" sort={sort} onSort={onSort} />
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr className="no-hover">
                <td colSpan={6} style={{ height: "auto" }}>
                  <EmptyState>
                    {loaded.length === 0
                      ? "No deals yet. Create one on the New deal screen, or populate demo data in Settings."
                      : "No deals match the current filter."}
                  </EmptyState>
                </td>
              </tr>
            )}
            {rows.map((d) => (
              <tr
                key={d.id}
                style={{ cursor: "pointer" }}
                role="button"
                tabIndex={0}
                aria-label={`Open ${d.legalName}`}
                onClick={() => openDeal(d)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    openDeal(d);
                  }
                }}
              >
                <td style={{ color: "var(--ivory)" }}>{d.legalName}</td>
                <td style={{ color: "var(--stone)" }}>{d.industry}</td>
                <td className="num">{money(d.monthlyRevenue)}</td>
                <td>
                  <Chip status={STATUS_CHIP_KEY[d.status]}>{STATUS_LABEL[d.status]}</Chip>
                </td>
                <td className="num" style={{ color: "var(--stone)" }}>
                  {d.submittedDate}
                </td>
                <td style={{ color: "var(--stone)" }}>{d.assignedRep}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
