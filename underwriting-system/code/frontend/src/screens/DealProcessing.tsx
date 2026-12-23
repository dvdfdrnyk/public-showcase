import React, { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";

import { DealFrame } from "@/components/DealFrame";
import { DealDocuments, DEAL_DOC_COPY } from "@/components/DealDocuments";
import { Card, Chip, InfoTip, EmptyState } from "@/components/sus";
import { ScrollFade } from "@/components/ScrollFade";
import { useDealStream, dealQueryKey } from "@/lib/useDealStream";
import { isLiveMode, useDataSource } from "@/lib/dataSource";
import { fetchMerchantProfile } from "@/lib/api";
import { useSelectedDeal } from "@/lib/selectedDeal";
import { dealProcessing as seedProcessing, merchantProfile as seedProfile } from "@/seed/seedData";
import { moneyCents, signedCents, num, moneyAxis } from "@/lib/format";
import { logScale } from "@/lib/chartScale";
import type {
  DealProcessing as DealProcessingData,
  MerchantProfile,
  MonthRecon,
} from "@/seed/seedData";

/*
  Screen 4: Underwriting (Plan 10-15, pixel-exact port of screens-deal.jsx ProcessingScreen).

  Transcribed verbatim from the design (inline styles + class vocabulary preserved):
    (a) 5 headline metric cards  -> live merchantProfile scrub metrics (each ExplainedMetric<number>,
        with an InfoTip carrying the howCalculated note).
    (b) ParsingPanels            -> monthly cash-flow bar chart (recon credits/debits) + Reconciliation
        rows (live MonthRecon[]).
    (c) Detected positions table -> live merchantProfile.detectedPositions.

  DATA: fetches BOTH sources per the prompt —
    - dealProcessing via useDealStream (SSE push-then-read of GET /deals/:id) — PRESERVED 1:1.
    - merchantProfile via useDataSource(fetchMerchantProfile) for the headline metrics + positions.

  MOVED OUT (noted in the report): matching is NOT shown on Underwriting in this design (folded into
  Review and send), and the discrepancy-resolution section that the previous DealProcessing.tsx
  rendered MOVES to Review and send too. This screen keeps ONLY useDealStream + recon + metrics +
  positions.

  MonthRecon GAP (noted in the report): the design's ReconRow shows extra per-month fields (year,
  true monthly revenue, ADB, negative days, NSF, deposit count) that the live MonthRecon LACKS. We
  render the fields MonthRecon HAS (credits, debits, computed ending, stated ending, variance, pass)
  and omit the per-month ones it lacks. The period-level figures (revenue, ADB, NSF, deposits) are
  surfaced once at the top in the 5 metric cards from merchantProfile, where they actually live.
*/

const MONTH_ABBR = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

/** Parse a "YYYY-MM" monthKey into label parts (null if it isn't a YYYY-MM key, e.g. seed rows). */
function monthKeyParts(monthKey?: string): { abbr: string; yy: string; year: string } | null {
  const m = /^(\d{4})-(\d{2})$/.exec(monthKey ?? "");
  if (!m) return null;
  const mi = parseInt(m[2], 10) - 1;
  if (mi < 0 || mi > 11) return null;
  return { abbr: MONTH_ABBR[mi], yy: m[1].slice(2), year: m[1] };
}

// Parse statuses that are TERMINAL (the worker's end states). While any non-excluded file sits in
// a NON-terminal state the worker is still parsing, and the screen polls so results populate in
// place (no manual redirect) the moment parsing finishes.
const TERMINAL_FILE_STATUSES = new Set([
  "complete",
  "needs_attention",
  "needs_review",
  "failed",
  "error",
]);
const isParsing = (status?: string) => {
  const k = (status ?? "").toLowerCase();
  return k !== "" && !TERMINAL_FILE_STATUSES.has(k);
};

/** The 5 headline metric cards, keyed off the live scrub MerchantProfile (ExplainedMetric each). */
const METRIC_DEFS: {
  label: string;
  pick: (p: MerchantProfile) => { value: number; calc: string; sub: string };
}[] = [
  {
    label: "True monthly revenue",
    pick: (p) => ({
      value: p.trueMonthlyRevenueAvg.value,
      calc: p.trueMonthlyRevenueAvg.howCalculated.label,
      sub: "3-month average",
    }),
  },
  {
    label: "Average daily balance",
    pick: (p) => ({
      value: p.averageDailyBalance.value,
      calc: p.averageDailyBalance.howCalculated.label,
      sub: "across the statement period",
    }),
  },
  {
    label: "Negative days",
    pick: (p) => ({
      value: p.negativeDays.value,
      calc: p.negativeDays.howCalculated.label,
      sub: "in the statement period",
    }),
  },
  {
    label: "NSF count",
    pick: (p) => ({
      value: p.nsfCount.value,
      calc: p.nsfCount.howCalculated.label,
      sub: "returned-item events",
    }),
  },
  {
    label: "Deposits per month",
    pick: (p) => ({
      value: p.depositsPerMonth.value,
      calc: p.depositsPerMonth.howCalculated.label,
      sub: "average",
    }),
  },
];

/**
 * One month's consolidated reconciliation: the statements whose period falls in the same calendar
 * month, plus the summed credits/debits used for that month's cash-flow bar.
 */
interface MonthGroup {
  key: string;
  month: string;
  monthKey?: string;
  /** Chart x-axis label, year-aware so a year boundary is unambiguous: "JAN '26" (live) or "MAR" (seed). */
  chartLabel: string;
  /** Reconciliation row heading, year-aware: "January 2026" (live) or "March" (seed). */
  heading: string;
  rows: MonthRecon[];
  credits: number;
  debits: number;
  passed: boolean;
}

/**
 * Group recon rows by calendar month (live monthKey; falls back to the display month, then a unique
 * per-row key) preserving the chronological order the API already sorted them into. Same-month
 * statements consolidate into one group: the chart sums their credits/debits into a single bar pair,
 * and the reconciliation lists each statement under one month heading.
 */
function groupReconByMonth(recon: MonthRecon[]): MonthGroup[] {
  const order: MonthGroup[] = [];
  const byKey = new Map<string, MonthGroup>();
  recon.forEach((r, i) => {
    const key = r.monthKey || r.month || `row-${i}`;
    let g = byKey.get(key);
    if (!g) {
      const p = monthKeyParts(r.monthKey);
      g = {
        key,
        month: r.month,
        monthKey: r.monthKey,
        chartLabel: p ? `${p.abbr} '${p.yy}` : r.month.slice(0, 3).toUpperCase(),
        heading: p ? `${r.month} ${p.year}` : r.month,
        rows: [],
        credits: 0,
        debits: 0,
        passed: true,
      };
      byKey.set(key, g);
      order.push(g);
    }
    g.rows.push(r);
    g.credits += r.credits;
    g.debits += r.debits;
    g.passed = g.passed && r.passed;
  });
  // Chronological order by monthKey when EVERY group has a real YYYY-MM key (live mode) — so a
  // Dec-2025 → Jan-2026 → Feb-2026 stretch sorts correctly across the year boundary. Seed rows
  // (no monthKey) keep the API's insertion order so the seed screens render unchanged.
  if (order.length > 1 && order.every((g) => /^\d{4}-\d{2}$/.test(g.monthKey ?? ""))) {
    order.sort((a, b) => {
      const ka = a.monthKey ?? "";
      const kb = b.monthKey ?? "";
      return ka < kb ? -1 : ka > kb ? 1 : 0;
    });
  }
  return order;
}

/**
 * The per-statement reconciliation detail (design ReconRow body, transcribed; bound to live
 * MonthRecon). Renders ONLY the fields MonthRecon carries: opening, credits, debits, computed ending,
 * stated ending, variance. When a month carries more than one statement the panel is titled by its
 * source PDF filename so the statements are distinguishable; a lone statement renders untitled
 * (matching the design's single-month look). The period-level figures (revenue/ADB/NSF/deposits)
 * live once at the top in the metric cards.
 */
function ReconStatementPanel({ r, title }: { r: MonthRecon; title?: string | null }) {
  return (
    <div style={{ padding: "16px", background: "var(--midnight)", border: "1px solid var(--ash)", borderRadius: 2 }}>
      {title ? (
        <div className="tnum" style={{ marginBottom: 12, fontSize: 12, color: "var(--ivory)" }}>{title}</div>
      ) : null}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: "16px 24px", fontSize: 13 }}>
        <div>
          <div className="eyebrow" style={{ marginBottom: 4 }}>Opening</div>
          <div className="tnum" style={{ color: "var(--silver)" }}>{moneyCents(r.opening)}</div>
        </div>
        <div>
          <div className="eyebrow" style={{ marginBottom: 4 }}>Credits</div>
          <div className="tnum" style={{ color: "var(--silver)" }}>{moneyCents(r.credits)}</div>
        </div>
        <div>
          <div className="eyebrow" style={{ marginBottom: 4 }}>Debits</div>
          <div className="tnum" style={{ color: "var(--silver)" }}>{moneyCents(r.debits)}</div>
        </div>
        <div>
          <div className="eyebrow" style={{ marginBottom: 4 }}>Computed ending</div>
          <div className="tnum" style={{ color: "var(--silver)" }}>{moneyCents(r.computedClosing)}</div>
        </div>
        <div>
          <div className="eyebrow" style={{ marginBottom: 4 }}>Stated ending</div>
          <div className="tnum" style={{ color: "var(--silver)" }}>{moneyCents(r.statedClosing)}</div>
        </div>
        <div>
          <div className="eyebrow" style={{ marginBottom: 4 }}>Variance</div>
          <div className="tnum" style={{ color: r.passed ? "var(--positive)" : "var(--error)" }}>
            {signedCents(r.variance)}
          </div>
        </div>
      </div>
      {!r.passed && (
        <p style={{ margin: "12px 0 0", fontSize: 12, color: "var(--error)" }}>
          Computed ending balance does not match the stated ending balance. File held for manual review.
        </p>
      )}
    </div>
  );
}

/**
 * One reconciliation MONTH group (design ReconRow header, transcribed). Consolidates the same-month
 * statements: a single month heading + Pass/Fail chip (fail if ANY statement in the month failed),
 * defaulting open when any failed, expanding to one titled panel per statement.
 */
function ReconGroupRow({ g }: { g: MonthGroup }) {
  const [open, setOpen] = React.useState(!g.passed);
  const multi = g.rows.length > 1;
  return (
    <div style={{ borderTop: "1px solid var(--ash)", padding: "14px 0" }}>
      {/* The whole header row is the toggle (not just the +/-). A real button keeps it keyboard- and
          screen-reader-accessible; aria-expanded announces state and the +/- is a visual indicator. */}
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        style={{
          display: "grid",
          gridTemplateColumns: "1fr 110px 24px",
          gap: 16,
          alignItems: "center",
          width: "100%",
          background: "transparent",
          border: "none",
          padding: 0,
          margin: 0,
          font: "inherit",
          color: "inherit",
          textAlign: "inherit",
          cursor: "pointer",
        }}
      >
        <span style={{ fontSize: 13, color: "var(--ivory)" }}>{g.heading}</span>
        <span style={{ textAlign: "right" }}>
          <Chip status={g.passed ? "Pass" : "Fail"}>{g.passed ? "Pass" : "Fail"}</Chip>
        </span>
        <span className="expand-toggle" aria-hidden="true" style={{ textAlign: "right" }}>
          {open ? "−" : "+"}
        </span>
      </button>
      {open && (
        <div style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 12 }}>
          {g.rows.map((r, i) => (
            <ReconStatementPanel
              key={(r.sourceFile ?? "") + i}
              r={r}
              title={multi ? r.sourceFile ?? "Statement" : null}
            />
          ))}
        </div>
      )}
    </div>
  );
}

/** Monthly cash-flow bar chart + Reconciliation rows (design ParsingPanels, transcribed; bound to live recon). */
function ParsingPanels({ recon }: { recon: MonthRecon[] }) {
  // Consolidate statements that fall in the same calendar month: the chart shows one summed
  // credits/debits bar pair per month, and the reconciliation lists each statement under one heading.
  const groups = groupReconByMonth(recon);
  const passCount = groups.filter((g) => g.passed).length;
  // Shared LOGARITHMIC scale across every month so growth over time stays visible WITHOUT crushing the
  // small months: a linear scale renders Feb $27k as a ~2% sliver next to May $1.3M, while a log scale
  // keeps Feb legible AND still taller-for-bigger so the rise reads at a glance. See logScale.
  const scale = logScale(groups.flatMap((g) => [g.credits, g.debits]));
  return (
    <Card title="Revenue and reconciliation">
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 14 }}>
        <span className="eyebrow" style={{ color: "var(--silver)" }}>Monthly cash flow</span>
        <span style={{ display: "flex", alignItems: "center", gap: 14 }}>
          <span style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11, color: "var(--stone)" }}>
            <span style={{ width: 10, height: 10, background: "var(--silver)", border: "1px solid var(--ash)" }}></span>Credits
          </span>
          <span style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11, color: "var(--stone)" }}>
            <span style={{ width: 10, height: 10, background: "var(--smoke)", border: "1px solid var(--ash)" }}></span>Debits
          </span>
        </span>
      </div>
      <div style={{ display: "flex", alignItems: "flex-end", gap: 24, height: 180, padding: "0 8px" }}>
        {groups.map((g) => {
          // Larger bar at its true log height (cross-month signal); smaller bar dropped so the larger
          // of credits/debits is always visibly larger, even when the two are near-equal in dollars.
          const [creditH, debitH] = scale.pair(g.credits, g.debits);
          return (
          <div key={g.key} style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 10, height: "100%", justifyContent: "flex-end" }}>
            <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "center", gap: 8, width: "100%", flex: 1, minHeight: 0 }}>
              <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "flex-end", gap: 6, width: "42%", height: "100%" }}>
                <span className="tnum" style={{ fontSize: 11, color: "var(--silver)" }}>{moneyAxis(g.credits)}</span>
                <div style={{ width: "100%", height: `${creditH}%`, background: "var(--silver)", border: "1px solid var(--ash)", borderBottom: "none", borderRadius: "2px 2px 0 0" }}></div>
              </div>
              <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "flex-end", gap: 6, width: "42%", height: "100%" }}>
                <span className="tnum" style={{ fontSize: 11, color: "var(--stone)" }}>{moneyAxis(g.debits)}</span>
                <div style={{ width: "100%", height: `${debitH}%`, background: "var(--smoke)", border: "1px solid var(--ash)", borderBottom: "none", borderRadius: "2px 2px 0 0" }}></div>
              </div>
            </div>
            <span style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 1 }}>
              <span className="eyebrow">{g.chartLabel}</span>
            </span>
          </div>
          );
        })}
      </div>
      {groups.length > 0 && (
        <p style={{ margin: "10px 0 0", fontSize: 11, color: "var(--stone)", textAlign: "center" }}>
          {scale.logScaled ? "Bars use a logarithmic scale so months of very different size stay legible. " : ""}
          Within a month, the gap between credits and debits is emphasized so the larger one is clear before reading the numbers.
        </p>
      )}
      <div style={{ marginTop: 24, paddingTop: 20, borderTop: "1px solid var(--ash)" }}>
        <div className="eyebrow" style={{ marginBottom: 2, color: "var(--silver)" }}>Reconciliation</div>
        {groups.map((g) => <ReconGroupRow key={g.key} g={g} />)}
        <p style={{ margin: "16px 0 0", fontSize: 12, color: "var(--stone)" }}>
          {passCount} of {groups.length} months reconcile.
          {passCount < groups.length ? " A reconciliation failure blocks auto-advance to matching." : ""}
        </p>
      </div>
    </Card>
  );
}

export default function DealProcessing() {
  const queryClient = useQueryClient();
  const { dealId: selectedDealId } = useSelectedDeal();
  // The active deal id: the selected deal in both modes (seed mode defaults to the seed id so the
  // seed screen renders unchanged). The per-deal fetches are gated off when no deal is selected.
  const dealId = selectedDealId ?? seedProcessing.dealId;
  const hasDeal = selectedDealId != null;
  const enabled = isLiveMode() && hasDeal;

  // (a) processing snapshot via the SSE hook (push-then-read of GET /deals/:id) — PRESERVED.
  const stream = useDealStream(isLiveMode() && hasDeal ? dealId : null);
  const data: DealProcessingData | null = isLiveMode() ? stream.deal : seedProcessing;

  // (b) the scrub profile drives the 5 headline metric cards + the detected-positions table.
  const profileResult = useDataSource("merchantProfile", () => fetchMerchantProfile(dealId), {
    queryKeySuffix: [dealId],
    enabled,
  });
  const profile: MerchantProfile | null = isLiveMode() ? profileResult.data ?? null : seedProfile;

  useEffect(() => {
    // When the deal snapshot changes (an SSE deal event or the poll below), the scrub profile and the
    // statement list may have changed too, so re-read the data-source reads (push-then-read, D-02).
    // The snapshot itself is already fresh; once it reports every file parsed the poll stops, so this
    // is what brings the metric cards and the file chips up to date. Live mode only.
    if (!isLiveMode() || !hasDeal) return;
    void queryClient.invalidateQueries({ queryKey: ["data-source"] });
  }, [queryClient, dealId, hasDeal, stream.deal]);

  // While a freshly-uploaded statement is still parsing, poll the deal snapshot AND the data-source
  // reads (scrub metrics, file list) so the analysis populates IN PLACE the moment parsing finishes
  // — no manual redirect needed. useDealStream's SSE push is the fast path; this poll is the
  // guaranteed fallback when a push is missed. It runs only while a non-excluded file is non-terminal
  // and stops as soon as every file reaches a terminal state, with a ~3-minute safety cap.
  const parsing =
    isLiveMode() && hasDeal && (data?.files ?? []).some((f) => !f.excluded && isParsing(f.status));
  useEffect(() => {
    if (!parsing) return;
    let ticks = 0;
    const id = setInterval(() => {
      ticks += 1;
      void queryClient.invalidateQueries({ queryKey: dealQueryKey(dealId) });
      void queryClient.invalidateQueries({ queryKey: ["data-source"] });
      if (ticks >= 72) clearInterval(id);
    }, 2500);
    return () => clearInterval(id);
  }, [parsing, dealId, queryClient]);

  // Live mode with no deal selected: a clear empty state inside the frame (DealFrame renders the
  // header + tab bar; we render the body).
  if (isLiveMode() && !hasDeal) {
    return (
      <DealFrame active="processing">
        <EmptyState>Select a deal from the Deals list.</EmptyState>
      </DealFrame>
    );
  }

  if (isLiveMode() && stream.isLoading) {
    return (
      <DealFrame active="processing">
        <EmptyState>Reading the latest parse status.</EmptyState>
      </DealFrame>
    );
  }
  if (!data) {
    return (
      <DealFrame active="processing">
        <EmptyState>Processing status is unavailable. Try again shortly.</EmptyState>
      </DealFrame>
    );
  }

  // Scrub is "ready" once the worker has computed metrics. A computed metric always carries a
  // how-calculated basis (even a legitimate 0); an empty basis means no statements have parsed yet.
  // Until then the whole analysis collapses to ONE empty state + the upload action below, instead of
  // a grid of Unavailable cards plus empty panels scattered down the screen.
  const scrubReady = !!profile?.trueMonthlyRevenueAvg.howCalculated.label;
  const emptyMsg = parsing
    ? "Bank statements are parsing. The underwriting analysis will populate automatically when parsing finishes."
    : "Underwriting analysis is unavailable until bank statements are parsed. Upload statements below to begin.";

  return (
    <DealFrame active="processing">
      {/* (a) 5 headline scrub metric cards, each with an InfoTip carrying its how-calculated note.
          Horizontally scrollable with edge fades so they stay readable on narrow viewports instead
          of overflowing (each card grows to share the width when there is room, holds 200px and
          scrolls when there is not). Rendered only once the scrub has run; otherwise the single
          empty state below stands in for the whole analysis. */}
      {scrubReady && profile ? (
        <ScrollFade gap={16} style={{ marginBottom: 16 }}>
          {METRIC_DEFS.map((def, i) => {
            const m = def.pick(profile);
            return (
              <div
                key={def.label}
                style={{
                  flex: "1 0 200px",
                  background: "var(--charcoal)",
                  border: "1px solid var(--ash)",
                  borderRadius: 4,
                  padding: "20px 22px",
                  display: "flex",
                  flexDirection: "column",
                  gap: 10,
                }}
              >
                <span className="eyebrow" style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  {def.label}
                  <InfoTip text={m.calc} align={i >= 3 ? "right" : "left"} />
                </span>
                <span className="stat-figure" style={{ fontSize: 30 }}>
                  {def.label.includes("revenue") || def.label.includes("balance")
                    ? moneyCents(m.value)
                    : num(m.value)}
                </span>
                <span style={{ fontSize: 12, color: "var(--stone)" }}>{m.sub}</span>
              </div>
            );
          })}
        </ScrollFade>
      ) : (
        <div style={{ marginBottom: 16 }}>
          <EmptyState>{emptyMsg}</EmptyState>
        </div>
      )}

      {/* Bank-statement upload — Underwriting owns statements (the only type that is parsed into the
          metrics, cash-flow chart, and recon below). Other document types live on their own tabs. */}
      <div style={{ marginBottom: 16 }}>
        <DealDocuments dealId={dealId} fileType="statement" {...DEAL_DOC_COPY.statement} />
      </div>

      {/* (b)+(c) cash-flow + recon + detected positions render only once the scrub has run; before
          that the single empty state above already stands in for the analysis. */}
      {scrubReady && profile ? (
        <>
          {/* (b) monthly cash-flow chart + per-month reconciliation rows (live MonthRecon[]). */}
          <div style={{ marginBottom: 16 }}>
            <ParsingPanels recon={data.recon} />
          </div>

      {/* (c) detected positions table (live merchantProfile.detectedPositions). The design's
          Detected-from + Est.-balance columns and the combined-daily-burden footer are omitted:
          the live DetectedPosition shape carries only funderGuess, cadence, estimatedPayment. */}
      <div style={{ marginBottom: 16 }}>
        <Card title="Detected positions" pad={0} style={{ overflow: "hidden" }}>
          <table className="tbl">
            <thead>
              <tr>
                <th>Funder</th>
                <th>Cadence</th>
                <th className="num">Payment</th>
              </tr>
            </thead>
            <tbody>
              {(profile?.detectedPositions ?? []).map((p) => (
                <tr key={p.funderGuess}>
                  <td style={{ color: "var(--ivory)" }}>{p.funderGuess}</td>
                  <td style={{ color: "var(--stone)", textTransform: "capitalize" }}>{p.cadence}</td>
                  <td className="num">{moneyCents(p.estimatedPayment)}</td>
                </tr>
              ))}
              {profile && profile.detectedPositions.length === 0 ? (
                <tr className="no-hover">
                  <td colSpan={3} style={{ color: "var(--stone)", fontSize: 12 }}>
                    No external positions detected.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </Card>
      </div>
        </>
      ) : null}

      {/* Fraud-flag panel (Warning) — part of the parse snapshot, retained from the live wiring. */}
      {data.fraudFlag ? (
        <div
          style={{
            marginBottom: 16,
            padding: "14px 20px",
            border: "1px solid rgba(217, 165, 91, 0.4)",
            borderRadius: 4,
          }}
        >
          <div style={{ display: "flex", alignItems: "baseline", gap: 12, fontSize: 13, color: "var(--silver)" }}>
            <span
              style={{
                color: "var(--warning)",
                fontSize: 11,
                textTransform: "uppercase",
                letterSpacing: "0.14em",
                whiteSpace: "nowrap",
              }}
            >
              Fraud signal
            </span>
            <span>{data.fraudFlag.reason}</span>
          </div>
        </div>
      ) : null}
    </DealFrame>
  );
}
