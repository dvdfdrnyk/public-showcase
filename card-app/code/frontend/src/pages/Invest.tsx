import { useMemo, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { ArrowDown, ArrowUp, ChevronRight, Plus, Wallet } from "lucide-react";
import { StatusBar } from "@/components/ui/StatusBar";
import { TabBar } from "@/components/ui/TabBar";
import { OverlayGraph } from "@/components/OverlayGraph";
import { PlaidConnect } from "@/components/PlaidConnect";
import { useNavigate } from "react-router-dom";
import { type TimeFrame } from "@/lib/mockData";
import { useLinkedAccounts } from "@/lib/LinkedAccountsContext";
import { usePortfolioData } from "@/lib/usePortfolioData";
import { useHoldings } from "@/lib/useHoldings";
import { rothIra } from "@/lib/transferAccounts";

// Positions sort — independent metric pill + direction toggle. Direction
// inverts ordering uniformly across every metric ("desc" = largest/latest/Z
// first; "asc" = smallest/earliest/A first).
type SortKey = "size" | "pnl" | "ticker" | "brokerage";
type SortDir = "asc" | "desc";
const SORT_OPTIONS: { key: SortKey; label: string }[] = [
  { key: "size", label: "Size" },
  { key: "pnl", label: "PnL" },
  { key: "ticker", label: "Ticker" },
  { key: "brokerage", label: "Brokerage" },
];

// Unified shapes so the Positions/Allocation/Accounts sections render identically
// whether the data is real (Plaid holdings) or mock (the unconnected/no-API path).
interface InvestPosition {
  symbol: string;
  shares: number;
  value: number;
  changePct: number;
  brokerage: string;
  color: string;
}
interface InvestAccountRow {
  key: string;
  title: string;
  subtitle: string;
  balance: number;
  changePct: number | null;
  /** Shown under the balance in place of a % change (the Roth IRA's "Not collateral"). */
  note?: string;
}

export default function Invest() {
  // Lifted from OverlayGraph so the per-position % column can update in
  // lockstep with the chart's active timeframe pill.
  const [timeframe, setTimeframe] = useState<TimeFrame>("1M");
  // Allocation highlight state. Two sources both feed a single "active"
  // symbol: hover (transient — desktop only) and click (persistent —
  // works on touch + desktop, toggles off on a second click of the same
  // segment). When both are set, hover wins so the user gets immediate
  // mouse-over feedback over their last click.
  const [hoveredSymbol, setHoveredSymbol] = useState<string | null>(null);
  const [selectedSymbol, setSelectedSymbol] = useState<string | null>(null);
  const activeSymbol = hoveredSymbol ?? selectedSymbol;
  // Clicking a currently-selected segment must drop the bar back to the
  // default view immediately, so we clear hoveredSymbol too — otherwise
  // a desktop user with the cursor still over the just-clicked segment
  // would see the highlight stay until their mouse left.
  const handleSegmentClick = (symbol: string) => {
    if (selectedSymbol === symbol) {
      setSelectedSymbol(null);
      setHoveredSymbol(null);
    } else {
      setSelectedSymbol(symbol);
    }
  };
  // Starting a hover on any segment / row abandons the prior click
  // selection. Without this, clicking a slice then mousing across the
  // bar would leave the original slice "pinned" once the cursor leaves
  // — the user has to start hovering somewhere else *and* then move
  // off, but the original click would still own the highlight.
  const handleHoverEnter = (symbol: string) => {
    setHoveredSymbol(symbol);
    if (selectedSymbol !== null) setSelectedSymbol(null);
  };
  // Accounts dropdown — Total Portfolio Value row toggles the per-brokerage
  // breakdown that sits between the total and the Link Account action.
  const [accountsExpanded, setAccountsExpanded] = useState(false);
  // Positions sort state — metric + direction.
  const [sortKey, setSortKey] = useState<SortKey>("size");
  const [sortDir, setSortDir] = useState<SortDir>("desc");
  // Inline Plaid connect — toggled from the Link Account row (no modal: a
  // focus-trapping Dialog makes Plaid Link's body-level iframe unreachable).
  const [plaidOpen, setPlaidOpen] = useState(false);
  const navigate = useNavigate();

  // Reactive portfolio derivations. Gate on the REAL connection state so an
  // unconnected user sees no mock brokerages/positions (consistent with the
  // Dashboard/Card "connect a brokerage" state). When the cardholder is really
  // connected AND has real Plaid holdings, the Invest view runs on REAL data
  // (positions, allocation, accounts); otherwise it falls back to the mock
  // visual-plumbing set (D-07) — which the unconnected clean-slate also zeroes.
  const { linkedIds, isConnected, investmentAccounts } = useLinkedAccounts();
  const { portfolioData, accounts: mockAccounts, positions: mockPositions } =
    usePortfolioData(isConnected ? linkedIds : []);
  const { positions: realPositions, hasRealHoldings } = useHoldings();
  const useReal = isConnected && hasRealHoldings;

  const formatCurrency = (value: number) =>
    new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: "USD",
      minimumFractionDigits: 2,
    }).format(value);

  // Unified position shape for the Positions list + Allocation. Real positions
  // carry a cost-basis total return (timeframe-coupled per-position % needs
  // per-ticker history — a follow-up); mock positions carry the timeframe %.
  const investPositions: InvestPosition[] = useMemo(() => {
    if (useReal) {
      const n = realPositions.length;
      return realPositions.map((p, i) => ({
        symbol: p.symbol,
        shares: p.shares,
        value: p.value,
        changePct: p.returnPct,
        brokerage: p.brokerage,
        color: `hsl(${((i * 360) / Math.max(n, 1)).toFixed(1)} 32% 52%)`,
      }));
    }
    return mockPositions.map((p) => ({
      symbol: p.symbol,
      shares: p.shares,
      value: p.value,
      changePct: p.changes[timeframe],
      brokerage: p.brokerage,
      color: p.color,
    }));
  }, [useReal, realPositions, mockPositions, timeframe]);

  // Unified account-breakdown rows. Real → institution + account name + mask +
  // real balance (fixes the pre-seeded "Interactive Brokers •••• 4421" identity).
  const investAccounts: InvestAccountRow[] = useMemo(() => {
    if (useReal) {
      return investmentAccounts.map((a) => ({
        key: `${a.itemId}-${a.mask ?? a.name}`,
        title: a.institutionName ?? a.name,
        subtitle: `${a.name}${a.mask ? ` •••• ${a.mask}` : ""}`,
        balance: a.balance ?? 0,
        changePct: null,
      }));
    }
    // The Roth IRA is linked but never backs the card: retirement accounts
    // can't be pledged as collateral, so it is listed here (and in Transfer)
    // with a "Not collateral" note, and is not in the portfolio total, the
    // chart or the credit limit (see lib/transferAccounts.ts).
    return [
      ...mockAccounts.map((a) => ({
        key: a.id,
        title: a.name,
        subtitle: `${a.ownership} ${a.type} •••• ${a.accountMask}`,
        balance: a.balance,
        changePct: a.changes[timeframe],
      })),
      {
        key: rothIra.id,
        title: "Schwab",
        subtitle: "Individual Roth IRA •••• 7720",
        balance: rothIra.balance,
        changePct: null,
        note: "Not collateral",
      },
    ];
  }, [useReal, investmentAccounts, mockAccounts, timeframe]);

  const totalValue = useReal
    ? investPositions.reduce((sum, p) => sum + p.value, 0)
    : portfolioData.totalValue;

  // Under the total: how many accounts it adds up (the pledged ones). On
  // sample data the Roth IRA is listed below but left out of the total, so
  // the line says so; the API's holdings have no Roth row to explain.
  const pledgedCount = useReal ? investAccounts.length : mockAccounts.length;
  const pledgedText = `${pledgedCount} pledged ${pledgedCount === 1 ? "account" : "accounts"}`;

  // Total % — real: aggregate cost-basis return; mock: timeframe %.
  const totalPct = useMemo(() => {
    if (useReal) {
      const cost = realPositions.reduce((s, p) => s + (p.costBasis ?? 0), 0);
      const val = realPositions.reduce((s, p) => s + p.value, 0);
      return cost > 0 ? ((val - cost) / cost) * 100 : 0;
    }
    return portfolioData.changes[timeframe];
  }, [useReal, realPositions, portfolioData, timeframe]);
  const totalColorClass =
    totalPct > 0 ? "text-positive" : totalPct < 0 ? "text-error" : "text-stone";
  const totalSign = totalPct > 0 ? "+" : "";

  // Sorted positions for the Positions list. Brokerage sort groups by name and
  // keeps largest value first inside each group regardless of direction.
  const sortedPositions = useMemo(() => {
    const sign = sortDir === "asc" ? 1 : -1;
    return [...investPositions].sort((a, b) => {
      switch (sortKey) {
        case "size":
          return sign * (a.value - b.value);
        case "pnl":
          return sign * (a.changePct - b.changePct);
        case "ticker":
          return sign * a.symbol.localeCompare(b.symbol);
        case "brokerage": {
          const groupCmp = sign * a.brokerage.localeCompare(b.brokerage);
          if (groupCmp !== 0) return groupCmp;
          return b.value - a.value; // largest position first within each group
        }
      }
    });
  }, [investPositions, sortKey, sortDir]);

  const containerVariants = {
    hidden: { opacity: 0 },
    visible: { opacity: 1, transition: { staggerChildren: 0.06 } },
  };
  const itemVariants = {
    hidden: { opacity: 0, y: 12 },
    visible: { opacity: 1, y: 0, transition: { duration: 0.4 } },
  };

  return (
    <div className="h-svh bg-background flex flex-col overflow-hidden">
      <StatusBar />

      <main className="flex-1 overflow-y-auto overscroll-contain pb-24">
      <motion.div variants={containerVariants} initial="hidden" animate="visible" className="px-5 pt-2">
        {/* Portfolio Dashboard — same as Home */}
        <motion.div variants={itemVariants}>
          <OverlayGraph
            showHero
            hideCreditInfo
            timeframe={timeframe}
            onTimeframeChange={setTimeframe}
            className="mb-6"
          />
        </motion.div>

        {/* Accounts — Total Portfolio Value (toggles per-brokerage breakdown) →
            breakdown rows → Link Account. Single card so the three pieces read
            as one stack. */}
        <motion.div variants={itemVariants}>
          <div className="mb-4">
            <h2 className="font-section text-xs">Accounts</h2>
          </div>

          {!isConnected ? (
            /* Unconnected — mirror Dashboard/Card: an inline connect prompt,
               no mock brokerages. Inline (not a Dialog) so Plaid Link's
               body-level iframe stays interactive. */
            <div className="standard-card p-4 mb-6">
              <PlaidConnect onLinked={() => navigate("/card")} />
            </div>
          ) : (
          <div className="standard-card p-0 overflow-hidden mb-6">
            {/* Total Portfolio Value — clickable; chevron rotates ↓ ↔ ↑. */}
            <button
              type="button"
              className="standard-list-item w-full"
              onClick={() => setAccountsExpanded(prev => !prev)}
              aria-expanded={accountsExpanded}
              aria-controls="accounts-breakdown"
            >
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-charcoal flex items-center justify-center">
                  <Wallet size={16} className="text-silver" strokeWidth={1.5} />
                </div>
                <div className="text-left">
                  <p className="text-sm font-medium">Total Portfolio Value</p>
                  <p className="text-xs text-stone">
                    {pledgedText}
                    {/* Kept whole, so a narrow screen wraps after the dot. */}
                    {!useReal && (
                      <>
                        {" · "}
                        <span className="whitespace-nowrap">Roth IRA not counted</span>
                      </>
                    )}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <div className="text-right">
                  <p className="numeric-supporting text-sm text-foreground">
                    {formatCurrency(totalValue)}
                  </p>
                  <p className={`numeric-supporting text-xs ${totalColorClass}`}>
                    {totalSign}{totalPct.toFixed(2)}%
                  </p>
                </div>
                <ChevronRight
                  size={18}
                  className={`text-stone transition-transform duration-200 ease-out ${
                    accountsExpanded ? "rotate-[270deg]" : "rotate-90"
                  }`}
                />
              </div>
            </button>

            {/* Per-brokerage breakdown — animates open between the total and
                Link Account. Height + opacity for a smooth reveal. */}
            <AnimatePresence initial={false}>
              {accountsExpanded && (
                <motion.div
                  id="accounts-breakdown"
                  key="accounts-breakdown"
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: "auto", opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: 0.25, ease: "easeOut" }}
                  className="overflow-hidden"
                >
                  {investAccounts.map(account => {
                    const pct = account.changePct;
                    const colorClass =
                      pct == null
                        ? "text-stone"
                        : pct > 0
                          ? "text-positive"
                          : pct < 0
                            ? "text-error"
                            : "text-stone";
                    const sign = pct != null && pct > 0 ? "+" : "";
                    return (
                      <button key={account.key} className="standard-list-item w-full">
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 rounded-full bg-charcoal flex items-center justify-center">
                            <Wallet size={16} className="text-silver" strokeWidth={1.5} />
                          </div>
                          <div className="text-left">
                            <p className="text-sm font-medium">{account.title}</p>
                            <p className="text-xs text-stone leading-snug">
                              {account.subtitle}
                            </p>
                          </div>
                        </div>
                        <div className="text-right">
                          <p className="numeric-supporting text-sm text-foreground">{formatCurrency(account.balance)}</p>
                          {pct != null && (
                            <p className={`numeric-supporting text-xs ${colorClass}`}>
                              {sign}{pct.toFixed(2)}%
                            </p>
                          )}
                          {account.note && (
                            <p className="text-xs text-stone">{account.note}</p>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </motion.div>
              )}
            </AnimatePresence>

            {/* Link Account — toggles an INLINE Plaid connect (no modal, for the
                same iframe-reachability reason as the unconnected branch). */}
            <button
              type="button"
              className="standard-list-item w-full"
              onClick={() => setPlaidOpen(prev => !prev)}
              aria-expanded={plaidOpen}
            >
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-charcoal flex items-center justify-center">
                  <Plus size={16} className="text-silver" strokeWidth={1.5} />
                </div>
                <div className="text-left">
                  <p className="text-sm font-medium">Link Account</p>
                </div>
              </div>
              <ChevronRight
                size={18}
                className={`text-stone transition-transform duration-200 ease-out ${plaidOpen ? "rotate-90" : ""}`}
              />
            </button>
            {plaidOpen && (
              <div className="px-5 pb-5 pt-1 border-t border-charcoal/40">
                <PlaidConnect onLinked={() => setPlaidOpen(false)} />
              </div>
            )}
          </div>
          )}
        </motion.div>

        {/* Positions — connected only (no mock positions when unconnected). */}
        {isConnected && (
        <motion.div variants={itemVariants}>
          {/* Header row — section label + asc/desc toggle button. */}
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-section text-xs">Positions</h2>
            <button
              type="button"
              onClick={() => setSortDir(d => (d === "desc" ? "asc" : "desc"))}
              className="text-stone hover:text-foreground transition-colors duration-200 p-1 -m-1"
              aria-label={`Sort direction: ${sortDir === "desc" ? "descending" : "ascending"} — tap to toggle`}
            >
              {sortDir === "desc" ? (
                <ArrowDown size={14} strokeWidth={1.5} />
              ) : (
                <ArrowUp size={14} strokeWidth={1.5} />
              )}
            </button>
          </div>

          {/* Sort metric pills — same idiom as the OverlayGraph timeframe toggles. */}
          <div className="flex items-center gap-1 mb-4">
            {SORT_OPTIONS.map(opt => (
              <button
                key={opt.key}
                type="button"
                onClick={() => setSortKey(opt.key)}
                aria-pressed={sortKey === opt.key}
                className={`px-3 py-0.5 text-xs font-medium transition-colors duration-200 ${
                  sortKey === opt.key
                    ? "text-foreground underline underline-offset-4 decoration-1"
                    : "text-stone hover:text-foreground"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="standard-card p-0 overflow-hidden mb-6">
            {sortedPositions.map(position => {
              const change = position.changePct;
              const colorClass =
                change > 0 ? "text-positive" : change < 0 ? "text-error" : "text-stone";
              const sign = change > 0 ? "+" : "";
              return (
                <div key={position.symbol} className="standard-list-item">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-full bg-charcoal flex items-center justify-center">
                      <span className="text-xs font-semibold text-silver">{position.symbol.slice(0, 2)}</span>
                    </div>
                    <div>
                      <p className="text-sm font-medium">{position.symbol}</p>
                      <p className="text-xs text-stone">{position.shares} shares</p>
                      <p className="text-xs text-stone">{position.brokerage}</p>
                    </div>
                  </div>
                  <div className="text-right">
                    <p className="numeric-supporting text-sm text-foreground">{formatCurrency(position.value)}</p>
                    <p className={`numeric-supporting text-xs ${colorClass}`}>
                      {sign}{change.toFixed(2)}%
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </motion.div>
        )}

        {/* Allocation — connected only. */}
        {isConnected && (
        <motion.div variants={itemVariants}>
          <h2 className="font-section text-xs mb-4">Allocation</h2>

          <div className="standard-card py-5">
            {/* Allocation bar — segments are buttons so a click on a slice
                toggles the same persistent highlight that a click on a
                legend row drives. Hover fires on desktop for transient
                feedback. */}
            <div className="h-3 bg-charcoal rounded-full overflow-hidden flex mb-4">
              {investPositions.map(position => {
                const dimmed = activeSymbol !== null && activeSymbol !== position.symbol;
                return (
                  <button
                    key={position.symbol}
                    type="button"
                    onClick={() => handleSegmentClick(position.symbol)}
                    onMouseEnter={() => handleHoverEnter(position.symbol)}
                    onMouseLeave={() => setHoveredSymbol(null)}
                    aria-pressed={selectedSymbol === position.symbol}
                    aria-label={`Highlight ${position.symbol} allocation`}
                    className="h-full first:rounded-l-full last:rounded-r-full transition-opacity duration-150 ease-out cursor-pointer focus:outline-none"
                    style={{
                      width: `${(position.value / totalValue) * 100}%`,
                      backgroundColor: position.color,
                      opacity: dimmed ? 0.4 : 1,
                      border: "none",
                      padding: 0,
                    }}
                  />
                );
              })}
            </div>

            <div className="grid grid-cols-2 gap-3">
              {investPositions.map(position => {
                const isActive = activeSymbol === position.symbol;
                const isDimmed = activeSymbol !== null && !isActive;
                return (
                  <button
                    key={position.symbol}
                    type="button"
                    onClick={() => handleSegmentClick(position.symbol)}
                    onMouseEnter={() => handleHoverEnter(position.symbol)}
                    onMouseLeave={() => setHoveredSymbol(null)}
                    aria-pressed={selectedSymbol === position.symbol}
                    className="flex items-center gap-2 transition-opacity duration-150 ease-out cursor-pointer text-left bg-transparent border-none p-0"
                    style={{ opacity: isDimmed ? 0.75 : 1 }}
                  >
                    <div
                      className="w-2 h-2 rounded-full"
                      style={{ backgroundColor: position.color }}
                    />
                    <span
                      className={`text-xs transition-colors duration-150 ease-out ${
                        isActive ? "text-foreground" : "text-stone"
                      }`}
                    >
                      {position.symbol}
                    </span>
                    <span className="numeric-supporting text-xs ml-auto">
                      {((position.value / totalValue) * 100).toFixed(0)}%
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </motion.div>
        )}
      </motion.div>
      </main>

      <TabBar />
    </div>
  );
}
