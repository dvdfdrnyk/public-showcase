import React from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";

import { DealFrame } from "@/components/DealFrame";
import { Card, Chip, Banner, EmptyState, MarkCheck } from "@/components/sus";
import { isLiveMode, useDataSource } from "@/lib/dataSource";
import { fetchOffers, fetchDeals } from "@/lib/api";
import { useSelectedDeal } from "@/lib/selectedDeal";
import { dealProcessing as seedProcessing } from "@/seed/seedData";
import { money, moneyCents, factor } from "@/lib/format";
import type { Offer, DealRow } from "@/seed/seedData";

/*
  Screen: Closing and funding (pixel-exact port of screens-ops.jsx ClosingScreen ~1309-1493).

  The design renders the post-acceptance funding workflow for a deal: a four-step progress rail
  (Offer accepted -> Contract signed -> Stips cleared -> Funded), an "Accepted offer" terms panel,
  a stipulation checklist, a contract card, and a funding-breakdown card with a "Confirm funding"
  action. Transcribed verbatim from the design (inline styles, helper structure, 1px SVGs).

  LIVE BACKING (net-new flagged in the report): "Funded" is a real DealStatus and the demo logs
  funded offers, but there is NO closing/funding read endpoint. So:
    - The ACCEPTED OFFER terms (advance, factor, payback, term, cadence) are DERIVED from the
      selected deal's live offers (fetchOffers): the best offer (API bestOfferId) is the accepted
      offer, falling back to the first offer. The lender + position read from that offer.
    - The FUNDED state is derived from the selected deal's live status (deals row === "Funded").
    - The STIPULATION CHECKLIST, CONTRACT status, and FUNDING-CONFIRMATION step have no backend.
      They render the design UI as a CLIENT-SIDE workflow (local React state) with safe demo
      actions (upload/remove a file in-memory; "Mark as signed"; "Confirm funding" toasts). No
      business content is fabricated as if persisted.
    - The funding breakdown (origination fee, wire fee, net) is DERIVED from the accepted offer's
      advance with the standard fee schedule, clearly an estimate (not a persisted funding ledger).

  NET-NEW endpoints needed: a closing/funding workflow read+write API
  (GET/POST /deals/:id/closing) covering stipulations, contract e-sign status, and funding
  confirmation. Until then this screen is a derived + client-side workflow over the offers read.

  Live wiring preserved: useSelectedDeal for the selected deal; an EmptyState (inside DealFrame)
  when no deal is selected; offers + deals read via useDataSource (seed-first, live behind the
  switch), keyed + gated on the deal id.
*/

/** The label/value pairs of the accepted-offer panel, derived from the live offer. */
function offerTerms(offer: Offer | undefined): [string, string][] {
  if (!offer) return [];
  const payback = offer.amount * offer.factorRate;
  return [
    ["Advance", money(offer.amount)],
    ["Factor", factor(offer.factorRate)],
    ["Payback", money(payback)],
    ["Term", `${offer.termMonths} months`],
    ["Cadence", offer.cadence === "daily" ? "Daily" : "Weekly"],
  ];
}

/** The funding breakdown, derived from the accepted offer's advance with the standard fees. */
function fundingBreakdown(advance: number): { rows: [string, string][]; net: number } {
  const origination = advance * 0.03; // 3% origination fee
  const wireFee = 50;
  const net = advance - origination - wireFee;
  return {
    rows: [
      ["Advance amount", moneyCents(advance)],
      ["Origination fee, 3%", `−${moneyCents(origination)}`],
      ["Wire fee", `−${moneyCents(wireFee)}`],
    ],
    net,
  };
}

/** A client-side stipulation file (NET-NEW; no backend), the design's in-memory upload state. */
interface StipFile {
  name: string;
  size?: number;
}

export default function Closing() {
  const navigate = useNavigate();
  const go = (id: string) => {
    // App-level destinations only. The per-deal sections (closing / tracking) are reached through
    // the deal-file sub-nav now, not flat routes.
    const route: Record<string, string> = {
      commissions: "/commissions",
      settings: "/settings",
      deals: "/deals",
    };
    navigate(route[id] ?? "/deals");
  };

  const { dealId: selectedDealId } = useSelectedDeal();
  const dealId = selectedDealId ?? seedProcessing.dealId;
  const hasDeal = selectedDealId != null;
  const enabled = isLiveMode() && hasDeal;

  // The accepted-offer terms come from the deal's offers; the funded/lender context from the row.
  const { data: offersView } = useDataSource("offers", () => fetchOffers(dealId), {
    queryKeySuffix: [dealId],
    enabled,
  });
  const { data: deals } = useDataSource("deals", () => fetchDeals(), {
    queryKeySuffix: [dealId],
    enabled,
  });

  // Client-side funding-workflow state (NET-NEW: no closing endpoint to read/persist this).
  const [signed, setSigned] = React.useState(false);
  // Uploaded stipulation files keyed by stipulation name (the per-lender list is dynamic, so an
  // index-keyed array would desync when the accepted lender changes).
  const [stips, setStips] = React.useState<Record<string, StipFile | null>>({});
  const [fundedLocal, setFundedLocal] = React.useState(false);

  // Live mode with no deal selected: a clear empty state inside the frame.
  if (isLiveMode() && !hasDeal) {
    return (
      <DealFrame active="closing">
        <EmptyState>Select a deal from the Deals list to open its closing file.</EmptyState>
      </DealFrame>
    );
  }

  const row: DealRow | undefined = (deals ?? []).find((d) => d.id === dealId);
  const offers = offersView?.offers ?? [];
  const accepted: Offer | undefined =
    offers.find((o) => o.id === offersView?.bestOfferId) ?? offers[0];
  // The stipulations the accepted lender requires (its package contents). Switching the accepted
  // offer swaps this list; the actual document upload happens here on Closing.
  const stipNames = accepted?.stipulations ?? [];

  // Funded is derived from the live deal status, or set locally once the broker confirms funding.
  const funded = fundedLocal || row?.status === "Funded";

  // A funded deal is TERMINAL: the contract was signed and every stipulation cleared to reach it.
  // The signed/stips workflow is client-side only (no closing endpoint to read real state), so a
  // funded deal loads with signed=false / no stip files. Derive completion from the funded status
  // instead, or the rail shows "Funded" checked while the upstream steps + stips read Outstanding.
  const effectiveSigned = signed || funded;
  const stipReceived = (name: string) => funded || !!stips[name];
  const cleared = funded ? stipNames.length : stipNames.filter((n) => stips[n]).length;
  const allClear = funded || stipNames.every((n) => !!stips[n]);
  const canFund = effectiveSigned && allClear;
  // Hoisted so the JSX condition carries no `>`-then-`!` sequence (the copy lint reads that as text).
  const showStipHint = !funded && stipNames.length > 0 && !allClear;

  const steps = [
    { label: "Offer accepted", done: true },
    { label: "Contract signed", done: effectiveSigned },
    { label: "Stips cleared", done: allClear },
    { label: "Funded", done: funded },
  ];
  const currentIdx = steps.findIndex((s) => !s.done);

  const terms = offerTerms(accepted);
  const breakdown = fundingBreakdown(accepted?.amount ?? 0);
  const netDisplay = moneyCents(breakdown.net);
  const lender = accepted?.lenderName ?? "Funder";

  const statusDetail = funded
    ? `Funded · ${netDisplay} wired`
    : canFund
      ? "All conditions met · ready to fund"
      : `${signed ? "Contract signed" : "Contract out for signature"} · ${cleared} of ${stipNames.length} stipulations uploaded`;

  const uploadStip = (name: string, f: File | undefined) => {
    if (!f) return;
    setStips((s) => ({ ...s, [name]: { name: f.name, size: f.size } }));
  };
  const removeStip = (name: string) => setStips((s) => ({ ...s, [name]: null }));

  return (
    <DealFrame active="closing">
      {offers.length === 0 ? (
        <EmptyState>
          No accepted offer for this deal yet. Closing opens once an offer is accepted.
        </EmptyState>
      ) : (
        <>
          <div
            style={{
              border: funded ? "1px solid rgba(95, 182, 130, 0.4)" : "1px solid var(--ash)",
              borderRadius: 4,
              padding: "20px 24px",
              marginBottom: 16,
              display: "flex",
              flexDirection: "column",
              gap: 20,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
                <Chip status={funded ? "Funded" : "Processing"}>{funded ? "Funded" : "In closing"}</Chip>
                <span style={{ fontSize: 13, color: "var(--silver)" }}>{statusDetail}</span>
              </div>
              <span style={{ fontSize: 12, color: "var(--stone)" }}>{lender}</span>
            </div>
            <div style={{ display: "flex", alignItems: "flex-start" }}>
              {steps.map((s, i) => (
                <React.Fragment key={s.label}>
                  <div
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "center",
                      gap: 8,
                      width: 96,
                      flexShrink: 0,
                    }}
                  >
                    <span
                      style={{
                        width: 26,
                        height: 26,
                        borderRadius: 9999,
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        fontSize: 12,
                        fontVariantNumeric: "tabular-nums",
                        border: "1px solid",
                        borderColor: s.done
                          ? "var(--positive)"
                          : i === currentIdx
                            ? "var(--ivory)"
                            : "var(--smoke)",
                        background: s.done ? "var(--positive)" : "transparent",
                        color: s.done
                          ? "var(--midnight)"
                          : i === currentIdx
                            ? "var(--ivory)"
                            : "var(--stone)",
                      }}
                    >
                      {s.done ? <MarkCheck color="var(--midnight)" size={12} /> : i + 1}
                    </span>
                    <span
                      style={{
                        fontSize: 11,
                        textTransform: "uppercase",
                        letterSpacing: "0.1em",
                        textAlign: "center",
                        color: s.done || i === currentIdx ? "var(--silver)" : "var(--stone)",
                      }}
                    >
                      {s.label}
                    </span>
                  </div>
                  {i < steps.length - 1 && (
                    <span
                      style={{
                        flex: 1,
                        height: 1,
                        marginTop: 13,
                        background: s.done ? "var(--positive)" : "var(--ash)",
                      }}
                    ></span>
                  )}
                </React.Fragment>
              ))}
            </div>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            {/* Row 1: Stipulations + Contract, shared height. */}
            <div style={{ display: "grid", gridTemplateColumns: "7fr 5fr", gap: 16, alignItems: "stretch" }}>
              <Card
                title="Stipulations"
                aside={
                  <span
                    className="tnum"
                    style={{ fontSize: 12, color: allClear ? "var(--positive)" : "var(--stone)" }}
                  >
                    {cleared} of {stipNames.length} uploaded
                  </span>
                }
              >
                {stipNames.length === 0 ? (
                  <p style={{ margin: "4px 0 0", fontSize: 13, color: "var(--stone)" }}>
                    {lender} does not require any stipulation documents for this deal.
                  </p>
                ) : (
                  <div style={{ marginTop: -8 }}>
                    {stipNames.map((name, i) => {
                      const file = stips[name];
                      const received = stipReceived(name);
                      return (
                        <div
                          key={name}
                          style={{
                            display: "grid",
                            gridTemplateColumns: "1fr auto",
                            gap: 16,
                            alignItems: "center",
                            padding: "14px 0",
                            borderTop: i === 0 ? "none" : "1px solid var(--ash)",
                          }}
                        >
                          <span style={{ fontSize: 13, color: "var(--ivory)", minWidth: 0 }}>{name}</span>
                          <div style={{ display: "flex", alignItems: "center", gap: 14, justifySelf: "end" }}>
                            {received ? (
                              <React.Fragment>
                                {file ? (
                                <React.Fragment>
                                <span
                                  className="tnum"
                                  style={{
                                    fontSize: 12,
                                    color: "var(--silver)",
                                    maxWidth: 188,
                                    overflow: "hidden",
                                    textOverflow: "ellipsis",
                                    whiteSpace: "nowrap",
                                  }}
                                >
                                  {file.name}
                                </span>
                                <button
                                  onClick={() => removeStip(name)}
                                  aria-label={"Remove " + name + " file"}
                                  title="Remove file"
                                  style={{
                                    background: "none",
                                    border: "none",
                                    cursor: "pointer",
                                    padding: 2,
                                    display: "inline-flex",
                                    color: "var(--stone)",
                                    transition: "color 300ms",
                                  }}
                                  onMouseEnter={(e) => {
                                    e.currentTarget.style.color = "var(--error)";
                                  }}
                                  onMouseLeave={(e) => {
                                    e.currentTarget.style.color = "var(--stone)";
                                  }}
                                >
                                  <svg width="11" height="11" viewBox="0 0 12 12" fill="none" aria-hidden="true">
                                    <path d="M2.5 2.5 L9.5 9.5 M9.5 2.5 L2.5 9.5" stroke="currentColor" strokeWidth="1.2" />
                                  </svg>
                                </button>
                                </React.Fragment>
                                ) : (
                                  <span style={{ fontSize: 12, color: "var(--stone)" }}>On file</span>
                                )}
                                <Chip status="Complete">Received</Chip>
                              </React.Fragment>
                            ) : (
                              <React.Fragment>
                                <label className="btn secondary small" style={{ cursor: "pointer" }}>
                                  Upload
                                  <input
                                    type="file"
                                    style={{ display: "none" }}
                                    onChange={(e) => uploadStip(name, e.target.files?.[0])}
                                  />
                                </label>
                                <Chip status="Pending">Outstanding</Chip>
                              </React.Fragment>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
                {showStipHint && (
                  <p style={{ margin: "16px 0 0", fontSize: 12, color: "var(--stone)" }}>
                    Upload every stipulation document before funding.
                  </p>
                )}
              </Card>
              <Card title="Contract">
                <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
                    <span style={{ fontSize: 13, color: "var(--silver)" }}>Funder agreement</span>
                    <Chip status={effectiveSigned ? "Complete" : "Pending"}>{effectiveSigned ? "Signed" : "Out for signature"}</Chip>
                  </div>
                  <div className="tnum" style={{ fontSize: 12, color: "var(--stone)" }}>
                    E-sign sent to the merchant signer
                  </div>
                  <div className="tnum" style={{ fontSize: 12, color: "var(--stone)" }}>
                    Contract e-sign workflow pending integration
                  </div>
                  {!effectiveSigned ? (
                    <button
                      className="btn secondary small"
                      style={{ alignSelf: "flex-start", marginTop: 2 }}
                      onClick={() => setSigned(true)}
                    >
                      Mark as signed
                    </button>
                  ) : (
                    <span style={{ fontSize: 12, color: "var(--positive)", marginTop: 2 }}>
                      Marked as signed
                    </span>
                  )}
                </div>
              </Card>
            </div>
            {/* Row 2: Accepted offer + Funding, shared height. */}
            <div style={{ display: "grid", gridTemplateColumns: "7fr 5fr", gap: 16, alignItems: "stretch" }}>
              <Card title="Accepted offer">
                <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "18px 24px" }}>
                  {terms.map(([l, v]) => (
                    <div key={l}>
                      <div className="eyebrow" style={{ marginBottom: 6 }}>
                        {l}
                      </div>
                      <div className="stat-figure tnum" style={{ fontSize: 22, color: "var(--ivory)" }}>
                        {v}
                      </div>
                    </div>
                  ))}
                </div>
                <p style={{ margin: "18px 0 0", fontSize: 12, color: "var(--stone)" }}>
                  Accepted offer terms from {lender}. Closing workflow is in progress.
                </p>
              </Card>
              <Card title="Funding">
                <div style={{ marginTop: -8 }}>
                  {breakdown.rows.map(([l, v], i) => (
                    <div
                      key={l}
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        gap: 16,
                        fontSize: 13,
                        padding: "10px 0",
                        borderTop: i === 0 ? "none" : "1px solid var(--ash)",
                      }}
                    >
                      <span style={{ color: "var(--stone)" }}>{l}</span>
                      <span className="tnum" style={{ color: "var(--silver)" }}>
                        {v}
                      </span>
                    </div>
                  ))}
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "baseline",
                      gap: 16,
                      padding: "14px 0 0",
                      marginTop: 2,
                      borderTop: "1px solid var(--ash)",
                    }}
                  >
                    <span className="eyebrow" style={{ color: "var(--ivory)" }}>
                      Net to merchant
                    </span>
                    <span className="stat-figure tnum" style={{ fontSize: 22 }}>
                      {netDisplay}
                    </span>
                  </div>
                </div>
                {!funded ? (
                  <div style={{ marginTop: 18 }}>
                    <button
                      className="btn"
                      style={{ width: "100%" }}
                      disabled={!canFund}
                      onClick={() => {
                        setFundedLocal(true);
                        toast("Funding confirmed for this session. A funding write endpoint is pending.");
                      }}
                    >
                      Confirm funding
                    </button>
                    {!canFund && (
                      <p style={{ margin: "10px 0 0", fontSize: 12, color: "var(--stone)" }}>
                        {signed
                          ? "Upload all stipulation documents to fund."
                          : "Contract must be signed before funding."}
                      </p>
                    )}
                  </div>
                ) : (
                  <div style={{ marginTop: 18, display: "flex", flexDirection: "column", gap: 12 }}>
                    <Banner tone="positive">Funded. {netDisplay} wired to merchant.</Banner>
                    <button
                      className="btn secondary"
                      style={{ alignSelf: "flex-end" }}
                      onClick={() => go("commissions")}
                    >
                      View commission
                    </button>
                  </div>
                )}
              </Card>
            </div>
          </div>
        </>
      )}
    </DealFrame>
  );
}
