import React, { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { DealFrame } from "@/components/DealFrame";
import { DealDocuments, DEAL_DOC_COPY } from "@/components/DealDocuments";
import {
  Card,
  Chip,
  SquareCheck,
  MarkCheck,
  MarkCross,
  EmptyState,
} from "@/components/sus";
import { isLiveMode, useDataSource } from "@/lib/dataSource";
import { fetchDeal, fetchMatches, fetchSendGates, fetchDiscrepancies, resolveDiscrepancy, runMatch, simulateDealOffers } from "@/lib/api";
import { useSelectedDeal } from "@/lib/selectedDeal";
import { dealProcessing as seedProcessing } from "@/seed/seedData";
import type {
  QualifiedMatch,
  DisqualifiedMatch,
  CriterionDetail,
  SendGates,
  Discrepancy,
} from "@/seed/seedData";
import {
  groupDiscrepancies,
  summarizeOpenBySeverity,
  type DiscrepancyGroup,
} from "@/lib/discrepancyGrouping";

/*
  Screen 7: Review and send (pixel-exact port of screens-ops.jsx SendScreen + LenderSendRow).

  This screen SUBSUMES lender matching (the design folds the ranked matches here), the submission
  package, the pre-send gates, AND discrepancy resolution (the latter MOVED here from the old
  DealProcessing.tsx, re-rendered in the design vocabulary). Inline styles + class vocabulary are
  transcribed verbatim from the design; data binds to the LIVE view-model shapes.

  DATA MAPPING (design mock -> live shapes):
    - design m.fit/lender/summary/criteria[{name,pass,req,actual}] -> QualifiedMatch
      fitScore/lenderName/headroomSummary/perCriterion[{criterion,required,actual,pass}]. The live
      per-criterion rows now carry the full actual-vs-required breakdown, so the expandable detail
      renders criterion | required | actual | a pass/fail mark (lender-qualification-demo legibility).
    - design m.locked/lockNote -> QualifiedMatch.locked {reason, unlockDate}; a locked row is
      non-selectable (duplicate-guard), shown with the Locked chip + the lock reason.
    - disqualified lenders (DisqualifiedMatch {lenderName, reason, perCriterion}) render in the same
      ranked list, "No fit" in the fit slot, reason in error, with the per-axis breakdown shown
      beneath (failing axes obvious via the red actual + cross mark); selectable but flagged "sent
      off criteria".
    - "Re-run matching" (live mode only) re-runs the knockout->fit engine (POST /deals/:id/match via
      runMatch) then invalidates the matches query so the list refreshes; toasts on completion.

  SEND ACTION: there is NO send fetcher in api.ts (req 11 — send is simulated, no transmission), so
  the Send button is a safe dummy: it records the sent state locally + toasts. NET-NEW (noted in the
  report). The sent-confirmation list (preserved from the previous ReviewSend.tsx behavior) renders
  the delivered recipients.

  DISCREPANCY RESOLUTION (consolidated from DealProcessing.tsx): the kind-agnostic register (§9
  consistency + §10 statistical) with per-row approve / disqualify-with-reason. resolveDiscrepancy
  posts the resolution; on success we invalidate the discrepancies AND sendGates queries (resolving a
  discrepancy can flip the third send-gate).
*/

/** The unified row shape the design's LenderSendRow consumes (qualified | locked | disqualified). */
type RankedLender = {
  lenderName: string;
  fit: number | null;
  summary: string;
  locked: boolean;
  lockNote: string | null;
  disqualified: boolean;
  reason: string | null;
  perCriterion: CriterionDetail[];
};

/** A single selectable lender row with an expandable per-criterion breakdown (design LenderSendRow). */
function LenderSendRow({
  m,
  i,
  checked,
  onToggle,
}: {
  m: RankedLender;
  i: number;
  checked: boolean;
  onToggle: () => void;
}) {
  // Every row keeps its per-criterion breakdown behind the expand toggle (closed by default). The
  // disqualification reason already renders beneath the lender name, so the failing axis stays
  // legible without auto-expanding the full criteria table.
  const [open, setOpen] = React.useState(false);
  const disabled = m.locked;
  return (
    <div style={{ borderTop: i === 0 ? "none" : "1px solid var(--ash)", padding: "14px 0", opacity: disabled ? 0.6 : 1 }}>
      <div style={{ display: "grid", gridTemplateColumns: "16px 48px 1fr auto", gap: 18, alignItems: "center" }}>
        <SquareCheck checked={!!checked} onChange={onToggle} disabled={disabled} />
        {m.disqualified
          ? <span className="eyebrow" style={{ fontSize: 10, textAlign: "center" }}>No fit</span>
          : <span className="stat-figure" style={{ fontSize: 22 }}>{m.fit}</span>}
        <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
          <span style={{ fontSize: 13, color: "var(--ivory)" }}>{m.lenderName}</span>
          <span style={{ fontSize: 12, color: m.disqualified ? "var(--error)" : "var(--stone)" }}>
            {m.disqualified ? m.reason : m.summary}
          </span>
          {m.locked && m.lockNote && (
            <span style={{ fontSize: 12, color: "var(--warning)", marginTop: 2 }}>{m.lockNote}</span>
          )}
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
          {m.locked && <Chip status="Locked" />}
          {m.perCriterion.length > 0 && (
            <button className="expand-toggle" onClick={() => setOpen(!open)}>
              Criteria {open ? "−" : "+"}
            </button>
          )}
        </div>
      </div>
      {open && m.perCriterion.length > 0 && (
        <div style={{
          marginTop: 14, marginLeft: 34, background: "var(--midnight)", border: "1px solid var(--ash)",
          borderRadius: 2, padding: "4px 16px",
        }}>
          <div style={{
            display: "grid", gridTemplateColumns: "1fr 120px 120px 16px", gap: 16, alignItems: "center",
            padding: "9px 0",
          }}>
            <span className="eyebrow" style={{ fontSize: 10 }}>Criterion</span>
            <span className="eyebrow" style={{ fontSize: 10 }}>Required</span>
            <span className="eyebrow" style={{ fontSize: 10 }}>Actual</span>
            <span />
          </div>
          {m.perCriterion.map((c) => (
            <div key={c.criterion} style={{
              display: "grid", gridTemplateColumns: "1fr 120px 120px 16px", gap: 16, alignItems: "center",
              padding: "9px 0", borderTop: "1px solid var(--ash)", fontSize: 13,
            }}>
              <span style={{ color: "var(--silver)" }}>{c.criterion}</span>
              <span className="tnum" style={{ color: "var(--stone)" }}>{c.required}</span>
              <span className="tnum" style={{ color: c.pass ? "var(--ivory)" : "var(--error)" }}>{c.actual}</span>
              {c.pass ? <MarkCheck /> : <MarkCross />}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** A discrepancy kind -> a human-readable source label (§9 consistency vs §10 statistical). */
function kindLabel(kind: Discrepancy["kind"]): string {
  return kind === "consistency" ? "Consistency check" : "Statistical signal";
}

/** Severity -> a token color + short label for the ranked group indicator + summary chips. */
const SEVERITY_META: Record<string, { color: string; label: string }> = {
  error: { color: "var(--error)", label: "Error" },
  warning: { color: "var(--warning)", label: "Warning" },
  info: { color: "var(--stone)", label: "Info" },
};

/** The per-occurrence status chip + label pair. */
function statusChipFor(status: Discrepancy["status"]): { chip: string; label: string } {
  if (status === "approved") return { chip: "Pass", label: "Approved" };
  if (status === "disqualified") return { chip: "Fail", label: "Disqualified" };
  return { chip: "Needs Review", label: "Open" };
}

type ResolveBody = { action: "approve" } | { action: "disqualify"; reason: string };

/** Open-by-severity summary chips shown above the ranked groups (option 3, summary-first). */
function DiscrepancySummary({
  open,
  groupCount,
}: {
  open: Record<string, number>;
  groupCount: number;
}) {
  const total = open.error + open.warning + open.info;
  const chips = (["error", "warning", "info"] as const)
    .map((key) => ({ key, ...SEVERITY_META[key], n: open[key] }))
    .filter((c) => c.n > 0);
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 16, flexWrap: "wrap", padding: "0 0 12px" }}>
      <span style={{ fontSize: 12, color: "var(--stone)" }}>
        {total > 0
          ? `${total} open across ${groupCount} finding${groupCount === 1 ? "" : "s"}`
          : `All resolved across ${groupCount} finding${groupCount === 1 ? "" : "s"}`}
      </span>
      {chips.map((c) => (
        <span key={c.key} style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, color: "var(--silver)" }}>
          <span style={{ width: 8, height: 8, borderRadius: "50%", background: c.color }} />
          {c.n} {c.label.toLowerCase()}
        </span>
      ))}
    </div>
  );
}

/**
 * One occurrence inside a grouped finding: the discriminating compared values (the shared detail is
 * shown once in the group header, so it is not repeated here) + a per-item approve / disqualify. A
 * resolved occurrence shows its status chip and no actions.
 */
function DiscrepancyOccurrence({
  row,
  i,
  onResolve,
}: {
  row: Discrepancy;
  i: number;
  onResolve: (id: string, body: ResolveBody) => void;
}) {
  const [reason, setReason] = useState("");
  const open = row.status === "open";
  const { chip, label } = statusChipFor(row.status);
  // Surface the captured value(s) so an occurrence points at the specific figure that tripped the
  // check, not a generic label. The API populates one or both sides per check; show whatever exists.
  const comparedParts: string[] = [];
  if (row.compared?.statement) comparedParts.push(`Statement ${row.compared.statement}`);
  if (row.compared?.application) comparedParts.push(`Application ${row.compared.application}`);
  const sim =
    row.similarityPercent != null && row.similarityPercent > 0
      ? ` (${row.similarityPercent}% similar)`
      : "";
  const where = comparedParts.length ? comparedParts.join("  ·  ") + sim : "Flagged on this deal";
  return (
    <div style={{ borderTop: i === 0 ? "none" : "1px solid var(--ash)", padding: "12px 0" }}>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 16 }}>
        <p className="tnum" style={{ margin: 0, fontSize: 13, color: "var(--stone)" }}>{where}</p>
        <Chip status={chip}>{label}</Chip>
      </div>
      {open && (
        <div style={{ display: "flex", alignItems: "center", gap: 12, marginTop: 12, flexWrap: "wrap" }}>
          <button className="btn secondary small" onClick={() => onResolve(row.id, { action: "approve" })}>
            Approve
          </button>
          <input
            className="input"
            type="text"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Reason to disqualify"
            aria-label={`Disqualify reason for ${row.check || "this occurrence"}`}
            style={{ flex: 1, minWidth: 180 }}
          />
          <button
            className="btn small"
            disabled={reason.trim().length === 0}
            onClick={() => onResolve(row.id, { action: "disqualify", reason })}
          >
            Disqualify
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * One grouped finding (option 1): a severity dot, the shared detail, an open-count, bulk approve /
 * disqualify over the group's OPEN occurrences (they share a root cause, so a repeated finding is
 * resolved in one action), and an expander to resolve occurrences individually. Groups arrive
 * pre-ranked most-severe-first.
 */
function DiscrepancyGroupRow({
  group,
  i,
  onResolveOne,
  onResolveGroup,
}: {
  group: DiscrepancyGroup;
  i: number;
  onResolveOne: (id: string, body: ResolveBody) => void;
  onResolveGroup: (group: DiscrepancyGroup, body: ResolveBody) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [bulkReason, setBulkReason] = useState("");
  const [bulkDisqualify, setBulkDisqualify] = useState(false);
  const meta = SEVERITY_META[group.severity] ?? SEVERITY_META.warning;
  const hasOpen = group.openCount > 0;

  return (
    <div style={{ borderTop: i === 0 ? "none" : "1px solid var(--ash)", padding: "14px 0" }}>
      <div style={{ display: "grid", gridTemplateColumns: "10px 1fr auto", gap: 14, alignItems: "start" }}>
        <span title={meta.label} style={{ width: 8, height: 8, borderRadius: "50%", background: meta.color, marginTop: 6 }} />
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <span className="eyebrow" style={{ fontSize: 10 }}>{kindLabel(group.kind)}, {meta.label}</span>
          <span style={{ fontSize: 13, color: "var(--silver)" }}>{group.detail}</span>
          <span style={{ fontSize: 12, color: hasOpen ? "var(--warning)" : "var(--positive)" }}>
            {hasOpen ? `${group.openCount} open of ${group.items.length}` : `${group.items.length} resolved`}
          </span>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          {hasOpen && (
            <React.Fragment>
              <button className="btn secondary small" onClick={() => onResolveGroup(group, { action: "approve" })}>
                Approve all
              </button>
              <button className="btn secondary small" onClick={() => setBulkDisqualify((v) => !v)}>
                Disqualify all
              </button>
            </React.Fragment>
          )}
          {group.items.length > 1 && (
            <button className="expand-toggle" onClick={() => setExpanded((v) => !v)} aria-expanded={expanded}>
              Details {expanded ? "−" : "+"}
            </button>
          )}
        </div>
      </div>

      {bulkDisqualify && hasOpen && (
        <div style={{ display: "flex", alignItems: "center", gap: 12, marginTop: 12, marginLeft: 24, flexWrap: "wrap" }}>
          <input
            className="input"
            type="text"
            value={bulkReason}
            onChange={(e) => setBulkReason(e.target.value)}
            placeholder={`Reason to disqualify all ${group.openCount}`}
            aria-label={`Disqualify reason for all ${group.check}`}
            style={{ flex: 1, minWidth: 220 }}
          />
          <button
            className="btn small"
            disabled={bulkReason.trim().length === 0}
            onClick={() => {
              onResolveGroup(group, { action: "disqualify", reason: bulkReason });
              setBulkDisqualify(false);
              setBulkReason("");
            }}
          >
            Disqualify {group.openCount}
          </button>
          <button className="btn secondary small" onClick={() => { setBulkDisqualify(false); setBulkReason(""); }}>
            Cancel
          </button>
        </div>
      )}

      {expanded && group.items.length > 1 && (
        <div style={{ marginTop: 10, marginLeft: 24, background: "var(--midnight)", border: "1px solid var(--ash)", borderRadius: 2, padding: "0 16px" }}>
          {group.items.map((row, j) => (
            <DiscrepancyOccurrence key={row.id} row={row} i={j} onResolve={onResolveOne} />
          ))}
        </div>
      )}
    </div>
  );
}

// The submission package = the deal's ACTUAL uploaded documents (live DealProcessing.files), not a
// fabricated file list (product rule: no hardcoded data). The underwriting summary sheet is generated at
// send (10-09) and noted below. fileType -> display label.
const FILE_KIND_LABEL: Record<string, string> = {
  statement: "Bank statement",
  application: "Application",
  consent: "Authorization",
  voided_check: "Voided check",
};

export default function ReviewSend() {
  const queryClient = useQueryClient();
  const { dealId: selectedDealId } = useSelectedDeal();
  // The active deal id: the selection in both modes (seed mode defaults to the seed id so the seed
  // screen renders unchanged). The per-deal fetches are gated off when no deal is selected.
  const dealId = selectedDealId ?? seedProcessing.dealId;
  const hasDeal = selectedDealId != null;
  const enabled = isLiveMode() && hasDeal;

  const { data: matches } = useDataSource("matches", () => fetchMatches(dealId), {
    queryKeySuffix: [dealId],
    enabled,
  });
  const gatesResult = useDataSource("sendGates", () => fetchSendGates(dealId), {
    queryKeySuffix: [dealId],
    enabled,
  });
  const gates: SendGates | undefined = gatesResult.data;
  const discrepancyResult = useDataSource("discrepancies", () => fetchDiscrepancies(dealId), {
    queryKeySuffix: [dealId],
    enabled,
  });
  const discrepancies: Discrepancy[] = discrepancyResult.data ?? [];

  // The deal's real uploaded files drive the submission-package preview (no fabricated list).
  const { data: dealSnapshot } = useDataSource("dealProcessing", () => fetchDeal(dealId), {
    queryKeySuffix: [dealId],
    enabled,
  });
  const packageFiles = dealSnapshot?.files ?? [];

  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [sent, setSent] = useState<string[]>([]);
  const [rerunning, setRerunning] = useState(false);
  // Discrepancy review can be a long list; collapse it by default so it does not dominate the screen.
  const [discrepanciesCollapsed, setDiscrepanciesCollapsed] = useState(true);

  // The three send gates must all pass before the send is enabled in the UI. The authoritative gate
  // is re-checked server-side (a UI-only block is bypassable), so this disable is advisory defense
  // in depth. While the gates are still loading, treat the send as gated.
  const allGatesPass = Boolean(
    gates?.consent.passed && gates?.duplicateGuard.passed && gates?.discrepancyResolution.passed,
  );

  // One ranked list: qualified (incl. locked) + disqualified, by fit descending; the disqualified
  // ("no fit") rows sink to the bottom (the design's ranking).
  const ranked: RankedLender[] = useMemo(() => {
    const qualified: QualifiedMatch[] = matches?.qualified ?? [];
    const disqualified: DisqualifiedMatch[] = matches?.disqualified ?? [];
    const rows: RankedLender[] = [
      ...qualified.map((m) => ({
        lenderName: m.lenderName,
        fit: m.fitScore,
        summary: m.headroomSummary,
        locked: Boolean(m.locked),
        lockNote: m.locked?.reason ?? null,
        disqualified: false,
        reason: null,
        perCriterion: m.perCriterion,
      })),
      ...disqualified.map((d) => ({
        lenderName: d.lenderName,
        fit: null,
        summary: d.reason,
        locked: false,
        lockNote: null,
        disqualified: true,
        reason: d.reason,
        perCriterion: (d.perCriterion ?? []) as CriterionDetail[],
      })),
    ];
    return rows.sort((a, b) => (b.fit ?? 0) - (a.fit ?? 0));
  }, [matches]);

  const lookup = useMemo(() => Object.fromEntries(ranked.map((m) => [m.lenderName, m])), [ranked]);
  // Grouped + severity-ranked discrepancies (option 1 + 3): collapse per-statement repetition of the
  // same check into one finding, most-severe-first, with an open-by-severity summary header.
  const groups = useMemo(() => groupDiscrepancies(discrepancies), [discrepancies]);
  const openBySeverity = useMemo(() => summarizeOpenBySeverity(discrepancies), [discrepancies]);
  const toggle = (name: string) => setChecked((c) => ({ ...c, [name]: !c[name] }));
  // Selected recipients = checked, non-locked lenders (a locked dup-guard row is not sendable).
  const selectedNames = Object.keys(checked).filter((n) => checked[n] && !lookup[n]?.locked);
  const count = selectedNames.length;
  const dqSelected = selectedNames.filter((n) => lookup[n]?.disqualified).length;

  async function handleResolve(
    id: string,
    body: { action: "approve" } | { action: "disqualify"; reason: string },
  ) {
    if (!isLiveMode()) {
      // Seed mode is a static preview; the resolve has no live endpoint to call.
      toast("Demo copy: nothing was sent. Resolution shown for this session only.");
      return;
    }
    try {
      await resolveDiscrepancy(dealId, id, body);
      // Resolving a discrepancy can flip the third send-gate, so re-read BOTH lists.
      void queryClient.invalidateQueries({ queryKey: ["data-source", "discrepancies", dealId] });
      void queryClient.invalidateQueries({ queryKey: ["data-source", "sendGates", dealId] });
    } catch {
      toast("Could not resolve the discrepancy. Try again shortly.");
    }
  }

  // Bulk-resolve every OPEN occurrence in a group in one action (they share a root cause). The
  // per-discrepancy resolve endpoint is called for each open item; a single toast summarizes.
  async function handleResolveGroup(group: DiscrepancyGroup, body: ResolveBody) {
    const openItems = group.items.filter((it) => it.status === "open");
    if (openItems.length === 0) return;
    const verb = body.action === "approve" ? "Approved" : "Disqualified";
    if (!isLiveMode()) {
      toast(`Demo copy: nothing was sent. ${verb} ${openItems.length} for this session only.`);
      return;
    }
    try {
      await Promise.all(openItems.map((it) => resolveDiscrepancy(dealId, it.id, body)));
      void queryClient.invalidateQueries({ queryKey: ["data-source", "discrepancies", dealId] });
      void queryClient.invalidateQueries({ queryKey: ["data-source", "sendGates", dealId] });
      toast(`${verb} ${openItems.length} ${group.kind === "consistency" ? "checks" : "signals"}.`);
    } catch {
      toast("Could not resolve the group. Try again shortly.");
    }
  }

  async function send() {
    // Seed mode is a static preview with no backend: record the sent state locally + toast.
    if (!isLiveMode()) {
      setSent(selectedNames);
      toast(`Demo copy: nothing was sent. ${count} lender${count === 1 ? "" : "s"} marked as sent.`);
      return;
    }
    // Live/demo mode: record the send AND simulate the lender responses so the deal flows into
    // Submissions + Closing on a single deal (no real funder replies to a send). The demo endpoint
    // records the send for the qualifying lenders and logs a spread of offers; it is idempotent.
    try {
      await simulateDealOffers(dealId);
      setSent(selectedNames);
      // The send flipped the deal to Sent and the offers are now in — refresh the downstream reads
      // so Submissions (offers + timeline) and the deal status update in place.
      void queryClient.invalidateQueries({ queryKey: ["data-source", "offers", dealId] });
      void queryClient.invalidateQueries({ queryKey: ["data-source", "deals"] });
      void queryClient.invalidateQueries({ queryKey: ["data-source", "dealProcessing", dealId] });
      toast(`Sent to ${count} lender${count === 1 ? "" : "s"}. Offers are in on the Submissions tab.`);
    } catch {
      toast("Could not complete the send. Try again shortly.");
    }
  }

  // Re-run the knockout->fit matching engine for this deal (live mode only), then refresh the
  // matches list so the re-qualified lenders + their per-criterion breakdowns update in place.
  async function handleRerun() {
    if (!isLiveMode()) return;
    setRerunning(true);
    try {
      await runMatch(dealId);
      await queryClient.invalidateQueries({ queryKey: ["data-source", "matches", dealId] });
      toast("Matching re-run complete.");
    } catch {
      toast("Could not re-run matching. Try again shortly.");
    } finally {
      setRerunning(false);
    }
  }

  // Live mode with no deal selected: a clear empty state inside the frame.
  if (isLiveMode() && !hasDeal) {
    return (
      <DealFrame active="send">
        <EmptyState>Select a deal from the Deals list.</EmptyState>
      </DealFrame>
    );
  }

  const openDiscrepancyCount = discrepancies.filter((d) => d.status === "open").length;

  return (
    <DealFrame active="send">
      {/* Single full-width vertical stack (D-UI): Lenders, then Submission package + Authorization
          side by side in one matched-height row, then Discrepancy review, then Pre-send gates + Send. */}
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        {/* 1. Lenders (ranked matches). Once the deal is sent, the delivery confirmation takes its slot. */}
        {!sent.length ? (
          <Card
            title="Lenders"
            aside={
              <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
                <span style={{ fontSize: 12, color: "var(--stone)" }}>Ranked by fit, select any to send</span>
                {isLiveMode() && (
                  <button
                    className="btn secondary small"
                    onClick={handleRerun}
                    disabled={rerunning}
                  >
                    {rerunning ? "Re-running matching" : "Re-run matching"}
                  </button>
                )}
              </div>
            }
          >
            <div style={{ marginTop: -8 }}>
              {ranked.length === 0 ? (
                <p style={{ margin: 0, fontSize: 13, color: "var(--stone)" }}>
                  No matched lenders for this deal yet.
                </p>
              ) : (
                ranked.map((m, i) => (
                  <LenderSendRow
                    key={m.lenderName}
                    m={m}
                    i={i}
                    checked={!!checked[m.lenderName]}
                    onToggle={m.locked ? () => {} : () => toggle(m.lenderName)}
                  />
                ))
              )}
            </div>
          </Card>
        ) : (
          <React.Fragment>
            <Card title="Delivery confirmation">
              <div style={{ marginTop: -8 }}>
                {sent.map((n, i) => (
                  <div key={n} style={{
                    display: "grid", gridTemplateColumns: "16px 1fr auto", gap: 18, alignItems: "center",
                    padding: "14px 0", borderTop: i === 0 ? "none" : "1px solid var(--ash)",
                  }}>
                    <MarkCheck size={14} />
                    <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                      <span style={{ fontSize: 13, color: "var(--ivory)" }}>{n}</span>
                      <span className="tnum" style={{ fontSize: 12, color: "var(--stone)" }}>
                        Delivered to submissions inbox
                        {lookup[n]?.disqualified ? ", sent off criteria" : ""}
                      </span>
                    </div>
                    <Chip status="Delivered" />
                  </div>
                ))}
                <p style={{ margin: "16px 0 0", fontSize: 12, color: "var(--stone)" }}>
                  Responses will appear under submissions as they are logged.
                </p>
              </div>
            </Card>
            <div style={{ display: "flex", justifyContent: "flex-end" }}>
              <button className="btn secondary" onClick={() => setSent([])}>Send to more lenders</button>
            </div>
          </React.Fragment>
        )}

        {/* 2. Submission package + Authorization — side by side in one row, matched height
            (grid align-items:stretch grows the shorter card to the taller one). */}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, alignItems: "stretch" }}>
          <Card title="Submission package">
            {packageFiles.length === 0 ? (
              <p style={{ margin: 0, fontSize: 13, color: "var(--stone)" }}>
                No documents on the deal yet. Upload statements and the signed application on Underwriting.
              </p>
            ) : (
              <div style={{ marginTop: -8 }}>
                {packageFiles.map((f, i) => (
                  <div key={`${f.name}-${i}`} style={{
                    display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 16,
                    padding: "12px 0", borderTop: i === 0 ? "none" : "1px solid var(--ash)", fontSize: 13,
                  }}>
                    <span className="tnum" style={{ color: "var(--ivory)" }}>{f.name}</span>
                    <span style={{ color: "var(--stone)", fontSize: 12 }}>{FILE_KIND_LABEL[f.type] ?? f.type}</span>
                  </div>
                ))}
              </div>
            )}
            <p style={{ margin: "16px 0 0", fontSize: 12, color: "var(--stone)" }}>
              An underwriting summary sheet with the reconciliation results and metrics is generated and included at send.
            </p>
          </Card>

          {/* Authorization upload — the signed consent that satisfies the first pre-send gate below.
              Uploading here flips the consent gate (the API records it as the deal's consent artifact). */}
          <DealDocuments dealId={dealId} fileType="consent" {...DEAL_DOC_COPY.consent} />
        </div>

        {/* 3. Discrepancy review (consolidated from DealProcessing): §9 consistency + §10 statistical,
            each with per-item approve / disqualify-with-reason. Collapsible (default collapsed) so the
            long list does not dominate the screen; the open-count + pre-send gate still surface the work. */}
        {!sent.length && (
          <Card
            title="Discrepancy review"
            aside={
              <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
                {openDiscrepancyCount > 0 ? (
                  <span style={{ fontSize: 12, color: "var(--warning)" }}>{openDiscrepancyCount} open</span>
                ) : (
                  <span style={{ fontSize: 12, color: "var(--positive)" }}>All resolved</span>
                )}
                {discrepancies.length > 0 && (
                  <button
                    className="expand-toggle"
                    onClick={() => setDiscrepanciesCollapsed((c) => !c)}
                    aria-expanded={!discrepanciesCollapsed}
                  >
                    {discrepanciesCollapsed ? `Show ${discrepancies.length}` : "Hide"} {discrepanciesCollapsed ? "+" : "−"}
                  </button>
                )}
              </div>
            }
          >
            {discrepancies.length === 0 ? (
              <div style={{ marginTop: -8 }}>
                <p style={{ margin: 0, fontSize: 13, color: "var(--stone)" }}>
                  No discrepancies to review for this deal.
                </p>
              </div>
            ) : discrepanciesCollapsed ? (
              <p style={{ margin: 0, fontSize: 13, color: "var(--stone)" }}>
                {openDiscrepancyCount > 0
                  ? `${openDiscrepancyCount} open of ${discrepancies.length} checks. Show to review and resolve.`
                  : `${discrepancies.length} checks, all resolved. Show to review.`}
              </p>
            ) : (
              <div style={{ marginTop: -8 }}>
                <DiscrepancySummary open={openBySeverity} groupCount={groups.length} />
                {groups.map((group, i) => (
                  <DiscrepancyGroupRow
                    key={group.check}
                    group={group}
                    i={i}
                    onResolveOne={handleResolve}
                    onResolveGroup={handleResolveGroup}
                  />
                ))}
              </div>
            )}
          </Card>
        )}

        {/* 4. Pre-send gates + Send — full width. The send is enabled only when all three gates pass;
            the authoritative gate is re-checked server-side (advisory UI block). */}
        <Card title="Pre-send gates">
          <div style={{ marginTop: -8 }}>
            {gates ? (
              [
                { ...gates.consent },
                { ...gates.duplicateGuard },
                {
                  passed: gates.discrepancyResolution.passed,
                  label:
                    gates.discrepancyResolution.label +
                    (gates.discrepancyResolution.openCount > 0
                      ? ` (${gates.discrepancyResolution.openCount} open)`
                      : ""),
                },
              ].map((g, i) => (
                <div key={g.label} style={{
                  display: "grid", gridTemplateColumns: "16px 1fr", gap: 16, alignItems: "center",
                  padding: "12px 0", borderTop: i === 0 ? "none" : "1px solid var(--ash)", fontSize: 13,
                }}>
                  {g.passed ? <MarkCheck /> : <MarkCross color="var(--warning)" />}
                  <span style={{ color: g.passed ? "var(--silver)" : "var(--warning)" }}>{g.label}</span>
                </div>
              ))
            ) : (
              <p style={{ margin: 0, fontSize: 13, color: "var(--stone)" }}>
                Reading the pre-send gate states.
              </p>
            )}
          </div>
        </Card>

        {!sent.length && (
          <div style={{
            display: "flex", flexDirection: "column", gap: 14,
            border: "1px solid var(--ash)", borderRadius: 4, padding: "16px 24px",
          }}>
            <p style={{ margin: 0, fontSize: 13, color: allGatesPass ? "var(--stone)" : "var(--warning)" }}>
              {!allGatesPass
                ? "One or more pre-send gates are open. Resolve them before sending."
                : dqSelected > 0
                  ? `${dqSelected} selected lender${dqSelected === 1 ? " does" : "s do"} not meet current criteria.`
                  : "All pre-send gates pass. The deal is ready to send."}
            </p>
            <button
              className="btn"
              disabled={count === 0 || !allGatesPass}
              onClick={send}
              style={{ width: "100%" }}
            >
              {`Send to ${count} lender${count === 1 ? "" : "s"}`}
            </button>
          </div>
        )}
      </div>
    </DealFrame>
  );
}
