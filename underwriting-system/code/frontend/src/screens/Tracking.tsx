import { useMemo, useState } from "react";
import { toast } from "sonner";

import { DealFrame } from "@/components/DealFrame";
import { Card, EmptyState } from "@/components/sus";
import { isLiveMode, useDataSource } from "@/lib/dataSource";
import { fetchOffers } from "@/lib/api";
import { useSelectedDeal } from "@/lib/selectedDeal";
import { dealProcessing as seedProcessing } from "@/seed/seedData";
import { money, factor } from "@/lib/format";
import type { Offer, OffersView } from "@/seed/seedData";

/*
  Screen 9: Submission tracking (pixel-exact port of screens-ops.jsx TrackingScreen + the design's
  SortableTh / SortArrow helpers + SUS_OFFER_FIELDS sort model). The response timeline (left) + the
  sortable offer-comparison table (right). The best offer (offers.find(o => o.id === bestOfferId))
  carries a Positive outline + a caption derived from bestOfferCriterion. Inline styles + class
  vocabulary transcribed verbatim; data binds to the LIVE OffersView shapes.

  DATA MAPPING (design mock -> live shapes):
    - design offer rows carry lender/amount/factor/payback/term/cadence/commission/points/best; the
      live Offer carries only id/lenderName/amount/factorRate/termMonths/cadence. The columns the
      live shape DOES NOT carry (Payback, Commission, points) are OMITTED — the remaining sortable
      columns are Lender / Amount / Factor / Term / Cadence (noted in the report).
    - the design's static SUS_SUBMISSIONS card (lender/round/channel/submitted/status/activity) has
      NO live equivalent in OffersView, so it is OMITTED; the live response timeline takes the left
      column (the design's "Response timeline" card), preserved from the previous Tracking.tsx.
    - the best-offer RULE is read FROM the API (bestOfferId + bestOfferCriterion), NEVER computed
      client-side (owner-confirmed v1), so a Phase 11 weighting change flows through unchanged.

  PRESENT OFFER: there is no present-offer endpoint in api.ts, so the Present Offer button is a safe
  dummy (toast). NET-NEW (noted in the report).
*/

/** The sortable-offer field model (design SUS_OFFER_FIELDS), adapted to the live Offer shape. */
const OFFER_FIELDS: {
  value: string;
  label: string;
  kind: "text" | "number";
  numeric?: boolean;
  get: (o: Offer) => string | number;
}[] = [
  { value: "lender", label: "Lender", kind: "text", get: (o) => o.lenderName.toLowerCase() },
  { value: "amount", label: "Amount", kind: "number", numeric: true, get: (o) => o.amount },
  { value: "factor", label: "Factor", kind: "number", numeric: true, get: (o) => o.factorRate },
  { value: "term", label: "Term", kind: "number", numeric: true, get: (o) => o.termMonths },
  { value: "cadence", label: "Cadence", kind: "text", get: (o) => o.cadence.toLowerCase() },
];

/** A sort-direction arrow (design SortArrow), hand-drawn 1px SVG (no icon library). */
function SortArrow({ dir, faded }: { dir: "asc" | "desc"; faded?: boolean }) {
  return (
    <svg width="8" height="9" viewBox="0 0 8 9" fill="none" aria-hidden="true" style={{ flexShrink: 0, opacity: faded ? 0.35 : 1, transition: "opacity 300ms" }}>
      {dir === "asc"
        ? <path d="M1 6 L4 2.5 L7 6" stroke="currentColor" strokeWidth="1" />
        : <path d="M1 3 L4 6.5 L7 3" stroke="currentColor" strokeWidth="1" />}
    </svg>
  );
}

/** A sortable table header (design SortableTh). */
function SortableTh({
  col,
  label,
  sort,
  onSort,
  numeric,
}: {
  col: string;
  label: string;
  sort: { key: string | null; dir: "asc" | "desc" };
  onSort: (key: string) => void;
  numeric?: boolean;
}) {
  const active = sort.key === col;
  return (
    <th className={numeric ? "num" : undefined} aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : undefined}>
      <button
        onClick={() => onSort(col)}
        style={{
          background: "none", border: "none", cursor: "pointer", padding: 0,
          font: "inherit", color: active ? "var(--ivory)" : "inherit",
          textTransform: "inherit", letterSpacing: "inherit",
          display: "inline-flex", alignItems: "center", gap: 6,
          transition: "color 300ms",
        }}
      >
        {label}
        <SortArrow dir={active ? sort.dir : "desc"} faded={!active} />
      </button>
    </th>
  );
}

/**
 * The best-offer caption from the API's machine-readable criterion (preserved from the previous
 * Tracking.tsx). Reading the rule FROM the response (not hardcoding it) means a Phase 11 weighting
 * change varies this with no FE edit.
 */
function bestOfferCaption(criterion: string | null, best: Offer | undefined): string | null {
  if (!criterion || !best) return null;
  if (criterion === "lowest_factor_rate") {
    return `Lowest cost, ${factor(best.factorRate)} factor`;
  }
  if (criterion === "lowest_total_payback") {
    return `Lowest total payback, ${money(best.amount * best.factorRate)}`;
  }
  // An unknown future criterion: show it verbatim rather than guess a label.
  return `Best offer by ${criterion.replace(/_/g, " ")}`;
}

export default function Tracking() {
  const { dealId: selectedDealId } = useSelectedDeal();
  const dealId = selectedDealId ?? seedProcessing.dealId;
  const hasDeal = selectedDealId != null;

  const { data } = useDataSource("offers", () => fetchOffers(dealId), {
    queryKeySuffix: [dealId],
    enabled: isLiveMode() && hasDeal,
  });

  const [sort, setSort] = useState<{ key: string | null; dir: "asc" | "desc" }>({ key: null, dir: "asc" });

  const view: OffersView | undefined = data;
  const best = view?.offers.find((o) => o.id === view.bestOfferId);
  const caption = bestOfferCaption(view?.bestOfferCriterion ?? null, best);

  // The selected offer (radio) defaults to the best offer when one exists.
  const [selected, setSelected] = useState<string | null>(null);
  const selectedId = selected ?? view?.bestOfferId ?? null;
  const selectedOffer = view?.offers.find((o) => o.id === selectedId);

  const onSort = (key: string) => {
    const f = OFFER_FIELDS.find((x) => x.value === key);
    setSort((s) => {
      if (s.key !== key) {
        // Text columns start alphabetical, numeric columns start highest first.
        return { key, dir: f && f.kind === "number" ? "desc" : "asc" };
      }
      return { key, dir: s.dir === "asc" ? "desc" : "asc" };
    });
  };

  const offers = useMemo(() => {
    const list = view?.offers ?? [];
    const field = OFFER_FIELDS.find((f) => f.value === sort.key);
    if (!field) return list;
    return [...list].sort((a, b) => {
      const va = field.get(a);
      const vb = field.get(b);
      const cmp = va < vb ? -1 : va > vb ? 1 : 0;
      return sort.dir === "asc" ? cmp : -cmp;
    });
  }, [view, sort]);

  // Live mode with no deal selected: a clear empty state inside the frame.
  if (isLiveMode() && !hasDeal) {
    return (
      <DealFrame active="tracking">
        <EmptyState>Select a deal from the Deals list.</EmptyState>
      </DealFrame>
    );
  }

  const timeline = view?.timeline ?? [];
  const hasStips = !!(selectedOffer && selectedOffer.stipulations.length > 0);

  return (
    <DealFrame active="tracking">
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        {/* Stipulations + Offers side by side, shared height. Offers spans the whole row when the
            selected lender requires no stipulation documents. */}
        <div style={{ display: "grid", gridTemplateColumns: hasStips ? "4fr 8fr" : "1fr", gap: 16, alignItems: "stretch" }}>
          {/* Stipulations the SELECTED lender requires (per lender, swaps with the offer selection).
              Visible once an offer is in; the documents are actually uploaded on the Closing tab. */}
          {selectedOffer && selectedOffer.stipulations.length > 0 ? (
            <Card title="Stipulations">
              <p style={{ margin: "0 0 12px", fontSize: 12, color: "var(--stone)" }}>
                Required by {selectedOffer.lenderName}. Submitted on the Closing tab.
              </p>
              <div>
                {selectedOffer.stipulations.map((s, i) => (
                  <div
                    key={s}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 10,
                      padding: "8px 0",
                      borderTop: i === 0 ? "none" : "1px solid var(--ash)",
                      fontSize: 13,
                      color: "var(--silver)",
                    }}
                  >
                    <span style={{ width: 5, height: 5, borderRadius: 9999, background: "var(--stone)", flexShrink: 0 }}></span>
                    <span>{s}</span>
                  </div>
                ))}
              </div>
            </Card>
          ) : null}
          <Card title="Offers" pad={0} style={{ overflow: "hidden" }}>
            <table className="tbl tight" style={{ tableLayout: "auto", width: "100%" }}>
              <thead>
                <tr>
                  <th style={{ width: 36 }}></th>
                  <SortableTh col="lender" label="Lender" sort={sort} onSort={onSort} />
                  <SortableTh col="amount" label="Amount" sort={sort} onSort={onSort} />
                  <SortableTh col="factor" label="Factor" sort={sort} onSort={onSort} />
                  <SortableTh col="term" label="Term" sort={sort} onSort={onSort} />
                  <SortableTh col="cadence" label="Cadence" sort={sort} onSort={onSort} />
                </tr>
              </thead>
              <tbody>
                {offers.map((o) => {
                  const isBest = o.id === view?.bestOfferId;
                  return (
                    <tr
                      key={o.id}
                      onClick={() => setSelected(o.id)}
                      style={{ cursor: "pointer", ...(isBest ? { outline: "1px solid rgba(95,182,130,0.5)", outlineOffset: -1 } : null) }}
                    >
                      <td>
                        <span
                          role="radio"
                          aria-checked={selectedId === o.id}
                          aria-label={"Select offer from " + o.lenderName}
                          style={{
                            display: "inline-flex", alignItems: "center", justifyContent: "center",
                            width: 14, height: 14, borderRadius: 9999,
                            border: "1px solid", borderColor: selectedId === o.id ? "var(--ivory)" : "var(--smoke)",
                            transition: "border-color 300ms",
                          }}
                        >
                          {selectedId === o.id && <span style={{ width: 6, height: 6, borderRadius: 9999, background: "var(--ivory)" }}></span>}
                        </span>
                      </td>
                      <td style={{ color: "var(--ivory)", whiteSpace: "normal", minWidth: 165 }}>
                        <span style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                          <span>{o.lenderName}</span>
                          {isBest && (
                            <span style={{ fontSize: 10, textTransform: "uppercase", letterSpacing: "0.14em", color: "var(--positive)" }}>
                              {caption ?? "Best offer"}
                            </span>
                          )}
                        </span>
                      </td>
                      <td style={{ fontVariantNumeric: "tabular-nums" }}>{money(o.amount)}</td>
                      <td style={{ fontVariantNumeric: "tabular-nums" }}>{factor(o.factorRate)}</td>
                      <td style={{ fontVariantNumeric: "tabular-nums" }}>{o.termMonths}mo</td>
                      <td style={{ color: "var(--stone)", textTransform: "capitalize" }}>{o.cadence}</td>
                    </tr>
                  );
                })}
                {offers.length === 0 && (
                  <tr className="no-hover">
                    <td colSpan={6} style={{ color: "var(--stone)", fontSize: 12 }}>
                      No offers received for this deal yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
            <div style={{ padding: "14px 16px", borderTop: "1px solid var(--ash)", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16 }}>
              <span style={{ fontSize: 12, color: "var(--stone)" }}>Matching improves with every logged response.</span>
              <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
                <span style={{ fontSize: 12, color: "var(--stone)", whiteSpace: "nowrap" }}>
                  {selectedOffer ? "Selected: " + selectedOffer.lenderName : "Select an offer to present"}
                </span>
                <button
                  className="btn small"
                  disabled={!selectedOffer}
                  onClick={() => selectedOffer && toast(`Presenting the offer from ${selectedOffer.lenderName}.`)}
                >
                  Present Offer
                </button>
              </div>
            </div>
          </Card>
        </div>
        {/* Response timeline, full width beneath the stipulations + offers row. */}
        <Card title="Response timeline">
          {timeline.length === 0 ? (
            <p style={{ margin: 0, fontSize: 13, color: "var(--stone)" }}>
              No responses logged for this deal yet.
            </p>
          ) : (
            <div style={{ position: "relative", paddingLeft: 20, marginTop: 4 }}>
              <div style={{ position: "absolute", left: 3, top: 6, bottom: 6, width: 1, background: "var(--ash)" }}></div>
              {timeline.map((t, i) => (
                <div key={`${t.event}-${t.at}`} style={{ position: "relative", paddingBottom: i === timeline.length - 1 ? 0 : 20 }}>
                  <span style={{
                    position: "absolute", left: -20, top: 6, width: 7, height: 7, borderRadius: 9999,
                    background: "var(--stone)",
                  }}></span>
                  <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                    <span style={{ fontSize: 13, color: "var(--silver)" }}>{t.event}</span>
                    <span className="tnum" style={{ fontSize: 12, color: "var(--stone)" }}>{t.at}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </DealFrame>
  );
}
