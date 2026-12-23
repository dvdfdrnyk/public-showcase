import { motion } from "framer-motion";
import { ArrowDown, ArrowUp, ChevronRight } from "lucide-react";
import { CardGlyph } from "@/components/CardGlyph";
import { ActivityFeed } from "@/components/ActivityFeed";
import { TransactionRow } from "@/components/TransactionRow";
import { useState } from "react";
import { StatusBar } from "@/components/ui/StatusBar";
import { TabBar } from "@/components/ui/TabBar";
import { StandardListItem } from "@/components/ui/StandardListItem";
import { type ActivityGroup } from "@/components/ui/StandardActivityList";
import { BALANCE_INCLUDES_PENDING, type CardActivity, type LimitChange } from "@/lib/cardScenario";
import { useLinkedAccounts } from "@/lib/LinkedAccountsContext";
import { usePortfolioData } from "@/lib/usePortfolioData";
import { VerdictRefresh } from "@/components/VerdictRefresh";
import { PlaidConnect } from "@/components/PlaidConnect";
import { useNavigate } from "react-router-dom";

type ActivityFilter = "all" | "transactions" | "limit_changes";

const ACTIVITY_FILTERS: { key: ActivityFilter; label: string }[] = [
  { key: "all", label: "ALL" },
  { key: "transactions", label: "TRANSACTIONS" },
  { key: "limit_changes", label: "LIMIT CHANGES" },
];

// Both kinds carry an ISO date (YYYY-MM-DD), which sorts as text.
type ActivityItem =
  | { kind: "transaction"; data: CardActivity; sortKey: string }
  | { kind: "limit"; data: LimitChange; sortKey: string };

export default function Card() {
  const [activityFilter, setActivityFilter] = useState<ActivityFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [cardFrozen, setCardFrozen] = useState(false);
  const [balanceExpanded, setBalanceExpanded] = useState(false);
  const [cardFlipped, setCardFlipped] = useState(false);
  // Card balance / available credit / credit limit are LTV-derived from the
  // currently-linked brokerages and update when a new brokerage is linked.
  const { linkedIds, isConnected } = useLinkedAccounts();
  // The balance block, cashback, activity and limit history all come from the
  // card scenario (Settings → Developer's utilization preset), rebuilt
  // against the current credit line.
  const { cardData, activity, limitHistory } = usePortfolioData(linkedIds);
  const navigate = useNavigate();
  // Generic denial (Req 12 / D-14): ONE message, no rule detail. The denial
  // reason detail is stripped upstream in useVerdict and never reaches here.
  const isDenied = (cardData as { isDenied?: boolean }).isDenied === true;

  const formatCurrency = (value: number, showSign = false) => {
    const formatted = new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: "USD",
      minimumFractionDigits: 2,
    }).format(Math.abs(value));
    if (showSign && value > 0) return `+${formatted}`;
    if (showSign && value < 0) return `-${formatted}`;
    return formatted;
  };

  // Both lists are empty for an unconnected cardholder (the clean slate in
  // usePortfolioData), so there are no phantom transactions or limit changes.
  const cardTransactions = activity.filter(t => t.type === "card");

  const allItems: ActivityItem[] = [
    ...cardTransactions.map(t => ({
      kind: "transaction" as const,
      data: t,
      sortKey: t.isoDate,
    })),
    ...limitHistory.map(l => ({
      kind: "limit" as const,
      data: l,
      sortKey: l.isoDate,
    })),
  ].sort((a, b) => (a.sortKey === b.sortKey ? 0 : a.sortKey < b.sortKey ? 1 : -1));

  const filteredItems = allItems.filter(item => {
    const matchesFilter =
      activityFilter === "all" ||
      (activityFilter === "transactions" && item.kind === "transaction") ||
      (activityFilter === "limit_changes" && item.kind === "limit");
    if (!matchesFilter) return false;
    if (item.kind === "transaction") {
      return (
        item.data.description.toLowerCase().includes(searchQuery.toLowerCase()) ||
        item.data.category.toLowerCase().includes(searchQuery.toLowerCase())
      );
    }
    return true;
  });

  // Activity feed: pending transactions pinned at top, everything else grouped by date.
  // Limit-history items have no status — treated as processed by definition.
  const pendingItems = filteredItems.filter(
    item => item.kind === "transaction" && item.data.status === "pending"
  );
  const processedItems = filteredItems.filter(
    item => !(item.kind === "transaction" && item.data.status === "pending")
  );
  const processedByDate = processedItems.reduce<Record<string, ActivityItem[]>>((acc, item) => {
    const date = item.data.date;
    (acc[date] ||= []).push(item);
    return acc;
  }, {});

  const containerVariants = {
    hidden: { opacity: 0 },
    visible: { opacity: 1, transition: { staggerChildren: 0.06 } },
  };
  const itemVariants = {
    hidden: { opacity: 0, y: 12 },
    visible: { opacity: 1, y: 0, transition: { duration: 0.4 } },
  };

  // Numeric values + dates in the Balance / APR sections — supporting
  // numerics tier (per Phase 4-A 2.0 split). See src/index.css for
  // .numeric-supporting / .numeric-title definitions.
  const moneyClass = "numeric-supporting text-sm text-ivory";
  const metaClass = "numeric-supporting text-sm text-ivory";

  // Row labels stay in Inter (font-ui) — UI label role, not numeric display.
  const rowLabelClass = "font-ui text-xs text-stone";

  // Transaction rows go through the shared TransactionRow component. Limit-
  // history rows have direction-keyed icons + custom title/trailing format,
  // so they stay rendered inline here.
  const renderActivityItem = (item: ActivityItem) => {
    if (item.kind === "transaction") {
      return <TransactionRow key={item.data.id} tx={item.data} />;
    }

    const entry = item.data;
    return (
      <StandardListItem
        key={entry.id}
        alignTop
        leading={
          <div className="w-8 h-8 rounded-full bg-ash flex items-center justify-center mt-0.5">
            {entry.direction === "up" && (
              <ArrowUp size={16} className="text-stone" strokeWidth={1.25} />
            )}
            {entry.direction === "down" && (
              <ArrowDown size={16} className="text-stone" strokeWidth={1.25} />
            )}
            {entry.direction === "initial" && (
              <CardGlyph size={14} className="text-silver" />
            )}
          </div>
        }
        title={
          entry.direction === "initial"
            ? `Limit set at ${formatCurrency(entry.newLimit)}`
            : `Limit ${entry.direction === "up" ? "raised" : "lowered"} to ${formatCurrency(entry.newLimit)}`
        }
        subtitle={entry.reason}
        trailingPrimary={
          entry.direction !== "initial" ? (
            <p className={`numeric-supporting text-sm ${entry.direction === "up" ? "text-foreground" : "text-stone"}`}>
              {entry.direction === "up" ? "+" : "−"}{formatCurrency(entry.amount)}
            </p>
          ) : undefined
        }
      />
    );
  };

  const activityGroups: ActivityGroup[] = [];
  if (pendingItems.length > 0) {
    activityGroups.push({
      id: "pending",
      label: "Pending",
      emphasis: "high",
      children: pendingItems.map(renderActivityItem),
    });
  }
  for (const [date, items] of Object.entries(processedByDate)) {
    activityGroups.push({
      id: date,
      label: date,
      emphasis: "low",
      children: items.map(renderActivityItem),
    });
  }

  return (
    <div className="h-svh bg-background flex flex-col overflow-hidden">
      <StatusBar />

      <main className="flex-1 overflow-y-auto overscroll-contain pb-24">
      <motion.div variants={containerVariants} initial="hidden" animate="visible" className="px-5 pt-2">

        {/* ── Card visual (flippable) ──
            Front: chip, THE STANDARD wordmark, 23 STREET issuer label, cardholder name.
            Back:  full PAN, cardholder, expiry, CVV. (No magstripe / signature —
            premium minimalist back; CVV joins expiry at the bottom-right.)
            Click/tap or Enter/Space rotates around Y-axis — and the
            "Reveal Details" pill below also drives the same flip state.
            CR-80 aspect ratio (1.586:1), capped at 385px. */}
        <motion.div
          variants={itemVariants}
          className="relative w-full max-w-[385px] mx-auto mb-6"
          style={{ perspective: "1400px" }}
        >
          <button
            type="button"
            onClick={() => setCardFlipped(f => !f)}
            aria-pressed={cardFlipped}
            aria-label={cardFlipped ? "Show card front" : "Show card back details"}
            className="block w-full p-0 m-0 bg-transparent border-0 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-ivory/50 focus-visible:ring-offset-2 focus-visible:ring-offset-background rounded-2xl"
            style={{ aspectRatio: "1.586 / 1" }}
          >
            <motion.div
              animate={{ rotateY: cardFlipped ? 180 : 0 }}
              transition={{ duration: 0.7, ease: [0.4, 0.0, 0.2, 1] }}
              style={{ transformStyle: "preserve-3d" }}
              className="relative w-full h-full"
            >
              {/* ── FRONT ──
                  Background: engraved card render (STANDARD wordmark, 23 STREET
                  label, and EMV chip are all baked into the image). Only the
                  dynamic cardholder name is drawn on top — styled to read as
                  laser-engraved into the same brushed-metal surface. */}
              <div
                className="absolute inset-0 rounded-2xl overflow-hidden"
                style={{
                  backfaceVisibility: "hidden",
                  WebkitBackfaceVisibility: "hidden",
                  backgroundImage: "url('/card/standard-card-engraved-web.webp')",
                  backgroundSize: "cover",
                  backgroundPosition: "center",
                  backgroundRepeat: "no-repeat",
                  boxShadow: `
                    0 25px 50px -12px rgba(0,0,0,0.75),
                    0 8px 16px -4px rgba(0,0,0,0.5)
                  `,
                }}
              >
                {/* Cardholder name — engraved-style, bottom-left */}
                <p
                  className="absolute font-ui font-medium tracking-[0.22em] uppercase"
                  style={{
                    left: "5.5%",
                    bottom: "9%",
                    fontSize: "clamp(10px, 3.1vw, 13px)",
                    color: "rgba(220,215,205,0.78)",
                    textShadow: "0 1px 0 rgba(255,255,255,0.08), 0 -1px 0 rgba(0,0,0,0.5)",
                  }}
                >
                  {cardData.cardholderName}
                </p>
              </div>

              {/* ── BACK ── */}
              <div
                className="absolute inset-0 rounded-2xl overflow-hidden border border-ash"
                style={{
                  backfaceVisibility: "hidden",
                  WebkitBackfaceVisibility: "hidden",
                  transform: "rotateY(180deg)",
                  background: `
                    radial-gradient(ellipse at 75% 90%, rgba(255,255,255,0.04) 0%, transparent 55%),
                    linear-gradient(135deg, #1f1f1f 0%, #161616 50%, #0c0c0c 100%)
                  `,
                  boxShadow: `
                    0 25px 50px -12px rgba(0,0,0,0.75),
                    0 8px 16px -4px rgba(0,0,0,0.5),
                    inset 0 1px 0 rgba(255,255,255,0.08),
                    inset 0 -1px 0 rgba(0,0,0,0.4)
                  `,
                }}
              >
                {/* Card number — embossed, left-aligned. `left-5 right-5`
                    matches the bottom row's gutter so the PAN starts at
                    the exact same x as the cardholder name. `text-left`
                    is required because the wrapping <button> sets
                    `text-align: center` by browser default — without it
                    the PAN text centers within its full-width <p>. */}
                <div className="absolute left-5 right-5" style={{ top: "28%" }}>
                  <p
                    className="numeric-supporting text-base sm:text-lg tracking-[0.18em] tabular-nums text-left"
                    style={{
                      color: "rgba(239,236,231,0.94)",
                      textShadow: "0 1px 0 rgba(255,255,255,0.06), 0 -1px 0 rgba(0,0,0,0.5)",
                    }}
                  >
                    {cardData.fullPan}
                  </p>
                </div>

                {/* Bottom row: cardholder (left) + expires + CVV (right) */}
                <div className="absolute left-5 right-5 bottom-5 flex items-end justify-between gap-4">
                  <p
                    className="font-ui text-xs font-medium tracking-[0.15em] uppercase"
                    style={{
                      color: "rgba(208,204,196,0.96)",
                      textShadow: "0 1px 0 rgba(255,255,255,0.05), 0 -1px 0 rgba(0,0,0,0.45)",
                    }}
                  >
                    {cardData.cardholderName}
                  </p>
                  <div className="flex items-end gap-5">
                    <div className="text-right">
                      <p
                        className="font-ui uppercase tracking-[0.18em]"
                        style={{
                          fontSize: "9px",
                          color: "rgba(160,156,148,0.7)",
                        }}
                      >
                        Expires
                      </p>
                      <p
                        className="numeric-supporting text-xs font-medium tracking-[0.15em] text-right"
                        style={{
                          marginTop: "2px",
                          color: "rgba(192,189,182,0.96)",
                          textShadow: "0 1px 0 rgba(255,255,255,0.05), 0 -1px 0 rgba(0,0,0,0.45)",
                        }}
                      >
                        {cardData.expiryDate}
                      </p>
                    </div>
                    <div className="text-right">
                      <p
                        className="font-ui uppercase tracking-[0.18em]"
                        style={{
                          fontSize: "9px",
                          color: "rgba(160,156,148,0.7)",
                        }}
                      >
                        CVV
                      </p>
                      <p
                        className="numeric-supporting text-xs font-medium tracking-[0.15em] tabular-nums text-right"
                        style={{
                          marginTop: "2px",
                          color: "rgba(192,189,182,0.96)",
                          textShadow: "0 1px 0 rgba(255,255,255,0.05), 0 -1px 0 rgba(0,0,0,0.45)",
                        }}
                      >
                        {cardData.cvv}
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </motion.div>
          </button>

          {/* Tap hint — fades to invisible after first flip */}
          <p
            className="font-ui text-[10px] uppercase tracking-[0.18em] text-stone text-center mt-3 select-none"
            style={{ opacity: cardFlipped ? 0.4 : 0.6, transition: "opacity 200ms ease" }}
          >
            Tap card to {cardFlipped ? "show front" : "view details"}
          </p>
        </motion.div>

        {/* ── Action pills (separate from card visual) ──
            Reveal Details (top-left) shares the flip state with the card
            visual itself — clicking either toggles the front/back. */}
        <motion.div variants={itemVariants} className="grid grid-cols-2 gap-2 mb-4">
          {[
            { key: "reveal", label: cardFlipped ? "Hide Details" : "Reveal Details", action: () => setCardFlipped(f => !f) },
            { key: "freeze", label: cardFrozen ? "Unfreeze Card" : "Freeze Card", action: () => setCardFrozen(f => !f) },
            { key: "replace", label: "Replace Card", action: () => {} },
            { key: "dispute", label: "Dispute Charge", action: () => {} },
          ].map(pill => (
            <button
              key={pill.key}
              onClick={pill.action}
              style={{
                width: "100%",
                height: "36px",
                padding: "0",
                borderRadius: "2px",
                border: "1px solid rgba(239, 236, 231, 0.6)",
                background: "transparent",
                color: "var(--ivory)",
                fontFamily: "var(--font-ui)",
                fontSize: "13px",
                fontWeight: 500,
                letterSpacing: "0.04em",
                cursor: "pointer",
                transition: "border-color 120ms ease",
              }}
              onMouseEnter={e => (e.currentTarget.style.borderColor = "rgba(239, 236, 231, 1)")}
              onMouseLeave={e => (e.currentTarget.style.borderColor = "rgba(239, 236, 231, 0.6)")}
            >
              {pill.label}
            </button>
          ))}
        </motion.div>

        {/* ── Connect prompt (unconnected — D-05) / generic denial (Req 12) ── */}
        {isDenied ? (
          <motion.div variants={itemVariants} className="standard-card py-3 mb-4">
            {/* ONE generic access-denied message — no rule detail leaked. */}
            <p className="font-ui text-sm text-ivory">Access denied</p>
            <p className="font-ui text-xs text-stone mt-1">
              We're unable to extend credit on this portfolio right now.
            </p>
          </motion.div>
        ) : !isConnected ? (
          <motion.div variants={itemVariants} className="standard-card py-3 mb-4">
            <PlaidConnect onLinked={() => navigate("/card")} />
          </motion.div>
        ) : null}

        {/* ── Section 2: Balance ── */}
        <motion.div variants={itemVariants} className="standard-card py-2 mb-4">
          <div className="flex items-center justify-between mb-3">
            <h3 className="font-section text-xs">Balance</h3>
            {/* D-06 manual refresh (trigger #3) — hidden when unconnected. */}
            <VerdictRefresh />
          </div>

          {/* Collapsed rows — always visible */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className={rowLabelClass}>Current Balance</span>
              <span className={moneyClass}>{formatCurrency(cardData.currentBalance)}</span>
            </div>
            {/* Shown only when Current Balance leaves pending charges out. */}
            {!BALANCE_INCLUDES_PENDING && (
              <div className="flex items-center justify-between">
                <span className={rowLabelClass}>Pending</span>
                <span className={moneyClass}>{formatCurrency(cardData.pendingTotal)}</span>
              </div>
            )}
            <div className="flex items-center justify-between">
              <span className={rowLabelClass}>Minimum Payment Due</span>
              <span className={moneyClass}>{formatCurrency(cardData.minDue)}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className={rowLabelClass}>Remaining Statement Balance</span>
              <span className={moneyClass}>{formatCurrency(cardData.remainingStatementBalance)}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className={rowLabelClass}>Autopay</span>
              <span className={metaClass}>{cardData.autopayEnabled ? cardData.autopayAmount : "OFF"}</span>
            </div>
          </div>

          {/* Expanded rows — CSS max-height transition */}
          <div
            style={{
              overflow: "hidden",
              maxHeight: balanceExpanded ? "600px" : "0",
              transition: balanceExpanded
                ? "max-height 220ms ease-out"
                : "max-height 180ms ease-in",
            }}
          >
            {/* Row 5: Next Closing Date */}
            {([
              { key: "closing", label: "Next Closing Date", value: cardData.nextClosingDate, money: false },
            ] as const).map((row, i) => (
              <div
                key={row.key}
                className="flex items-center justify-between"
                style={{
                  marginTop: i === 0 ? "8px" : "0",
                  opacity: balanceExpanded ? 1 : 0,
                  transform: balanceExpanded ? "translateY(0)" : "translateY(-8px)",
                  transition: balanceExpanded
                    ? `opacity 220ms ease-out ${i * 20}ms, transform 220ms ease-out ${i * 20}ms`
                    : "opacity 180ms ease-in, transform 180ms ease-in",
                }}
              >
                <span className={rowLabelClass}>{row.label}</span>
                <span className={metaClass}>{row.value}</span>
              </div>
            ))}

            {/* Hairline 1 */}
            <div
              style={{
                borderTop: "1px solid var(--ash)",
                margin: "8px 0",
                opacity: balanceExpanded ? 1 : 0,
                transition: balanceExpanded ? "opacity 220ms ease-out 40ms" : "opacity 180ms ease-in",
              }}
            />

            {/* Rows 6–8: Credit group */}
            <div className="space-y-2">
              {([
                { key: "available", label: "Available Credit",                          value: formatCurrency(cardData.availableCredit),  money: true,  delay: 1 },
                { key: "statement", label: `Statement Balance (as of ${cardData.statementDate})`,    value: formatCurrency(cardData.statementBalance),  money: true,  delay: 2 },
                { key: "limit",     label: "Total Credit Limit",                        value: formatCurrency(cardData.creditLimit),       money: true,  delay: 3 },
              ] as const).map((row) => (
                <div
                  key={row.key}
                  className="flex items-center justify-between"
                  style={{
                    opacity: balanceExpanded ? 1 : 0,
                    transform: balanceExpanded ? "translateY(0)" : "translateY(-8px)",
                    transition: balanceExpanded
                      ? `opacity 220ms ease-out ${row.delay * 20}ms, transform 220ms ease-out ${row.delay * 20}ms`
                      : "opacity 180ms ease-in, transform 180ms ease-in",
                  }}
                >
                  <span className={rowLabelClass}>{row.label}</span>
                  <span className={moneyClass}>{row.value}</span>
                </div>
              ))}
            </div>

            {/* Hairline 2 */}
            <div
              style={{
                borderTop: "1px solid var(--ash)",
                margin: "8px 0",
                opacity: balanceExpanded ? 1 : 0,
                transition: balanceExpanded ? "opacity 220ms ease-out 80ms" : "opacity 180ms ease-in",
              }}
            />

            {/* Rows 9–10: APR group — label split across two lines so the
                "(as of MMM DD, YYYY)" qualifier sits beneath the APR name
                at slightly reduced opacity. Value baseline-aligns with the
                top label line. */}
            <div className="space-y-2">
              {([
                { key: "papr", label: "Purchase APR",     asOf: `(as of ${cardData.statementDate})`, value: cardData.purchaseAPR,    delay: 4 },
                { key: "capr", label: "Cash advance APR", asOf: `(as of ${cardData.statementDate})`, value: cardData.cashAdvanceAPR, delay: 5 },
              ] as const).map((row) => (
                <div
                  key={row.key}
                  className="flex items-baseline justify-between"
                  style={{
                    opacity: balanceExpanded ? 1 : 0,
                    transform: balanceExpanded ? "translateY(0)" : "translateY(-8px)",
                    transition: balanceExpanded
                      ? `opacity 220ms ease-out ${row.delay * 20}ms, transform 220ms ease-out ${row.delay * 20}ms`
                      : "opacity 180ms ease-in, transform 180ms ease-in",
                  }}
                >
                  <span className="flex flex-col">
                    <span className={rowLabelClass}>{row.label}</span>
                    <span
                      className="font-ui text-stone"
                      style={{ fontSize: "10px", opacity: 0.65, marginTop: "1px" }}
                    >
                      {row.asOf}
                    </span>
                  </span>
                  <span className={metaClass}>{row.value}</span>
                </div>
              ))}
            </div>

            <div style={{ height: "4px" }} />
          </div>

          {/* Toggle trigger */}
          <button
            onClick={() => setBalanceExpanded(e => !e)}
            style={{
              width: "100%",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              marginTop: "12px",
              padding: "10px 0",
              background: "transparent",
              border: "1px solid rgba(239, 236, 231, 0.6)",
              borderRadius: "2px",
              cursor: "pointer",
              color: "rgba(239, 236, 231, 0.7)",
              fontFamily: "var(--font-ui)",
              fontSize: "13px",
              fontWeight: 500,
              letterSpacing: "0.08em",
              transition: "border-color 120ms ease, color 120ms ease",
            }}
            onMouseEnter={e => {
              e.currentTarget.style.borderColor = "rgba(239, 236, 231, 1)";
              e.currentTarget.style.color = "rgba(239, 236, 231, 1)";
            }}
            onMouseLeave={e => {
              e.currentTarget.style.borderColor = "rgba(239, 236, 231, 0.6)";
              e.currentTarget.style.color = "rgba(239, 236, 231, 0.7)";
            }}
          >
            {balanceExpanded ? "Hide Details" : "Show Details"}
          </button>
        </motion.div>

        {/* ── Cashback (standalone, unchanged) ── */}
        <motion.div variants={itemVariants} className="standard-card py-2 mb-4">
          <h3 className="font-section text-xs mb-4">Cashback</h3>

          <div className="flex items-center justify-between">
            <div>
              <p className="numeric-title text-2xl">{formatCurrency(cardData.rewardsValue)}</p>
              <p className="text-xs text-stone">Earned this cycle</p>
            </div>
            <div className="text-right">
              <p className="numeric-title text-lg text-silver">1.5%</p>
              <p className="text-xs text-stone">Member rate</p>
            </div>
          </div>

          <button className="w-full flex items-center justify-between pt-4 mt-4 border-t border-ash text-left">
            <div>
              <p className="text-sm font-medium">Unlock 2.0% cashback</p>
              <p className="text-xs text-stone">Move an account under management</p>
            </div>
            <ChevronRight size={18} className="text-stone" />
          </button>
        </motion.div>

        {/* ── Section 3: Activity ──
            Same ActivityFeed wrapper as Dashboard's Recent Activity. Card
            page enables the search input + uses its own filter set; row
            rendering is split between TransactionRow (tx items) and an
            inline limit-history renderer. */}
        <motion.div variants={itemVariants}>
          <ActivityFeed<ActivityFilter>
            title="Activity"
            filters={ACTIVITY_FILTERS}
            activeFilter={activityFilter}
            onFilterChange={setActivityFilter}
            groups={activityGroups}
            search
            searchValue={searchQuery}
            onSearchChange={setSearchQuery}
            emptyMessage="No activity matches your filters."
          />
        </motion.div>

      </motion.div>
      </main>

      <TabBar />
    </div>
  );
}
