import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";

import { useDealTabsStore, DEFAULT_SECTION } from "@/lib/selectedDeal";
import { useLenderTabsStore, LENDER_DEFAULT_SECTION } from "@/lib/selectedLender";
import { useDataSource } from "@/lib/dataSource";
import { fetchDeals, fetchLenders } from "@/lib/api";
import { CHIP_TONES } from "@/components/sus";
import { STATUS_CHIP_KEY } from "@/lib/format";
import type { DealRow, LenderRow } from "@/seed/seedData";

/*
  EntityQuickSwitcher — the global Cmd/Ctrl-P palette, now UNIFIED across entities. It opens to a mode
  selector (Deals / Lenders, chosen by arrow keys + Enter or the D / L shortcuts), then shows that
  entity's searchable list; Enter opens the chosen item as a tab and routes to it. Esc (or Backspace on
  an empty query) steps back to the mode selector, then closes. Mounted once in the app Shell so it
  works from any tab, uniformly. Replaces the deal-only DealQuickSwitcher.
*/

const SWITCHER_STYLE = `
.deal-switcher-overlay {
  position: fixed; inset: 0; background: rgba(0, 0, 0, 0.62);
  display: flex; align-items: flex-start; justify-content: center; padding: 12vh 24px 24px;
  z-index: 1100;
}
.deal-switcher {
  width: min(520px, 100%); background: var(--charcoal); border: 1px solid var(--ash);
  border-radius: 6px; box-shadow: 0 24px 60px rgba(0, 0, 0, 0.6); overflow: hidden;
}
.deal-switcher-head {
  display: flex; align-items: baseline; justify-content: space-between; gap: 12px;
  padding: 12px 16px; border-bottom: 1px solid var(--ash);
  font-family: var(--font-ui); font-size: 11px; text-transform: uppercase; letter-spacing: 0.16em;
  color: var(--stone);
}
.deal-switcher-head .hint { letter-spacing: 0.04em; text-transform: none; }
.deal-switcher-input {
  display: block; width: 100%; background: transparent; border: none;
  border-bottom: 1px solid var(--ash); color: var(--ivory);
  font-family: var(--font-ui);
  font-size: 14px; padding: 14px 16px; outline: none;
}
.deal-switcher-input::placeholder { color: var(--stone); }
.deal-switcher-list { max-height: 360px; overflow-y: auto; padding: 6px; outline: none; }
.deal-switcher-item {
  display: flex; align-items: center; gap: 10px; width: 100%; text-align: left;
  background: transparent; border: none; cursor: pointer; padding: 10px 12px; border-radius: 3px;
  font-family: var(--font-ui);
  font-size: 13px; color: var(--stone); white-space: nowrap;
}
.deal-switcher-item:hover, .deal-switcher-item.cursor { color: var(--ivory); background: var(--smoke); }
.deal-switcher-item .name { overflow: hidden; text-overflow: ellipsis; }
.deal-switcher-item .meta { margin-left: auto; font-size: 11px; color: var(--stone); }
.deal-switcher-dot { width: 6px; height: 6px; border-radius: 9999px; flex-shrink: 0; }
.deal-switcher-empty { padding: 18px; font-size: 13px; color: var(--stone); text-align: center; }
`;

type Mode = "deals" | "lenders";
const MODES: { key: Mode; label: string; hint: string }[] = [
  { key: "deals", label: "Deals", hint: "1" },
  { key: "lenders", label: "Lenders", hint: "2" },
];

interface SwitchRow {
  id: string;
  name: string;
  meta: string;
  color: string;
}

function dealColor(status?: string): string {
  if (!status) return "var(--stone)";
  return CHIP_TONES[STATUS_CHIP_KEY[status] ?? status]?.color ?? "var(--stone)";
}
function lenderColor(status: "active" | "paused"): string {
  return CHIP_TONES[status === "active" ? "Active" : "Paused"].color;
}

export function EntityQuickSwitcher() {
  const navigate = useNavigate();
  const dealStore = useDealTabsStore();
  const lenderStore = useLenderTabsStore();
  const { data: dealsData } = useDataSource("deals", fetchDeals);
  const { data: lendersData } = useDataSource("lenders", fetchLenders);

  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<Mode | null>(null);
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const modeRef = useRef<HTMLDivElement>(null);

  // Global shortcut: Cmd/Ctrl-P toggles the palette (and pre-empts the browser print dialog). Opening
  // always returns to the mode selector so it behaves identically from any tab.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && (e.key === "p" || e.key === "P")) {
        e.preventDefault();
        setOpen((o) => {
          const next = !o;
          if (next) {
            setMode(null);
            setQuery("");
            setCursor(0);
          }
          return next;
        });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Focus the right control for the current step (the search input in a list, else the mode list).
  useEffect(() => {
    if (!open) return;
    const id = window.setTimeout(() => {
      if (mode) inputRef.current?.focus();
      else modeRef.current?.focus();
    }, 0);
    return () => window.clearTimeout(id);
  }, [open, mode]);

  const dealRows = useMemo<SwitchRow[]>(
    () => (dealsData ?? []).map((d: DealRow) => ({ id: d.id, name: d.legalName, meta: d.industry, color: dealColor(d.status) })),
    [dealsData],
  );
  const lenderRows = useMemo<SwitchRow[]>(
    () => (lendersData?.lenders ?? []).map((l: LenderRow) => ({ id: l.id, name: l.name, meta: l.status === "active" ? "Active" : "Paused", color: lenderColor(l.status) })),
    [lendersData],
  );
  const rows = mode === "deals" ? dealRows : mode === "lenders" ? lenderRows : [];

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return rows.slice(0, 100);
    const scored = rows
      .map((r) => ({ r, idx: r.name.toLowerCase().indexOf(q) }))
      .filter((m) => m.idx >= 0)
      .sort((a, b) => a.idx - b.idx);
    return scored.map((m) => m.r).slice(0, 100);
  }, [rows, query]);

  // Keep the cursor in range as the filter narrows — list step only (mode step uses a 2-item cursor).
  useEffect(() => {
    if (!mode) return;
    setCursor((c) => (matches.length === 0 ? 0 : Math.min(c, matches.length - 1)));
  }, [matches.length, mode]);

  if (!open) return null;

  const chooseMode = (m: Mode) => {
    setMode(m);
    setQuery("");
    setCursor(0);
  };

  const openItem = (row: SwitchRow) => {
    if (mode === "deals") {
      const alreadyOpen = dealStore.openItems.some((x) => x.id === row.id);
      dealStore.open(row.id, row.name);
      const section = alreadyOpen ? (dealStore.lastSection[row.id] ?? DEFAULT_SECTION) : "profile";
      setOpen(false);
      navigate(`/deals/${row.id}/${section}`);
    } else if (mode === "lenders") {
      const alreadyOpen = lenderStore.openItems.some((x) => x.id === row.id);
      lenderStore.open(row.id, row.name);
      const section = alreadyOpen ? (lenderStore.lastSection[row.id] ?? LENDER_DEFAULT_SECTION) : "criteria";
      setOpen(false);
      navigate(`/lenders/${row.id}/${section}`);
    }
  };

  const onModeKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setCursor((c) => Math.min(c + 1, MODES.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setCursor((c) => Math.max(c - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      chooseMode(MODES[cursor].key);
    } else if (e.key === "Escape") {
      e.preventDefault();
      setOpen(false);
    } else if (e.key === "1") {
      e.preventDefault();
      chooseMode("deals");
    } else if (e.key === "2") {
      e.preventDefault();
      chooseMode("lenders");
    }
  };

  const onListKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setCursor((c) => Math.min(c + 1, Math.max(matches.length - 1, 0)));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setCursor((c) => Math.max(c - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const pick = matches[cursor];
      if (pick) openItem(pick);
    } else if (e.key === "Escape") {
      e.preventDefault();
      setMode(null);
      setCursor(0);
    } else if (e.key === "Backspace" && query === "") {
      e.preventDefault();
      setMode(null);
      setCursor(0);
    }
  };

  return (
    <div className="deal-switcher-overlay" onMouseDown={() => setOpen(false)}>
      <style>{SWITCHER_STYLE}</style>
      <div className="deal-switcher" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-label="Quick switch">
        {mode === null ? (
          <>
            <div className="deal-switcher-head">
              <span>Quick switch</span>
              <span className="hint">Press 1 for deals, 2 for lenders · Esc to close</span>
            </div>
            <div className="deal-switcher-list" tabIndex={0} ref={modeRef} onKeyDown={onModeKey}>
              {MODES.map((m, i) => (
                <button
                  key={m.key}
                  type="button"
                  className={"deal-switcher-item" + (i === cursor ? " cursor" : "")}
                  onMouseEnter={() => setCursor(i)}
                  onClick={() => chooseMode(m.key)}
                >
                  <span className="name">{m.label}</span>
                  <span className="meta">{m.hint}</span>
                </button>
              ))}
            </div>
          </>
        ) : (
          <>
            <div className="deal-switcher-head">
              <span>{mode === "deals" ? "Deals" : "Lenders"}</span>
              <span className="hint">Esc to go back · Enter to open</span>
            </div>
            <input
              ref={inputRef}
              className="deal-switcher-input"
              placeholder={mode === "deals" ? "Search deals by name" : "Search lenders by name"}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={onListKey}
            />
            <div className="deal-switcher-list">
              {matches.length === 0 ? (
                <div className="deal-switcher-empty">{mode === "deals" ? "No deals match." : "No lenders match."}</div>
              ) : (
                matches.map((row, i) => (
                  <button
                    key={row.id}
                    type="button"
                    className={"deal-switcher-item" + (i === cursor ? " cursor" : "")}
                    onMouseEnter={() => setCursor(i)}
                    onClick={() => openItem(row)}
                  >
                    <span className="deal-switcher-dot" style={{ background: row.color }} />
                    <span className="name">{row.name}</span>
                    <span className="meta">{row.meta}</span>
                  </button>
                ))
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export default EntityQuickSwitcher;
