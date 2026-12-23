import { motion } from "framer-motion";
import { Lock, Wallet } from "lucide-react";
import { ArrowRightLeft } from "@/components/ArrowRightLeft";
import { ActivityFeed } from "@/components/ActivityFeed";
import { TransactionRow } from "@/components/TransactionRow";
import { StatusBar } from "@/components/ui/StatusBar";
import userProfile from "@/lib/userProfile";
import { TabBar } from "@/components/ui/TabBar";
import { OverlayGraph } from "@/components/OverlayGraph";
import CreditUtilizationBar from "@/components/CreditUtilizationBar";
import { type ActivityGroup } from "@/components/ui/StandardActivityList";
import { useLinkedAccounts } from "@/lib/LinkedAccountsContext";
import { usePortfolioData } from "@/lib/usePortfolioData";
import { VerdictRefresh } from "@/components/VerdictRefresh";
import { PlaidConnect } from "@/components/PlaidConnect";
import { useNow } from "@/lib/useNow";
import { useState } from "react";
import { useNavigate } from "react-router-dom";

type ActivityFilter = "all" | "card" | "invest";

const ACTIVITY_FILTERS: { key: ActivityFilter; label: string }[] = [
  { key: "all", label: "ALL" },
  { key: "card", label: "CARD" },
  { key: "invest", label: "INVEST" },
];

function getGreeting(date: Date): string {
  const hour = date.getHours();
  if (hour >= 5 && hour < 12) return `Good morning, ${userProfile.firstName}`;
  if (hour >= 12 && hour < 18) return `Good afternoon, ${userProfile.firstName}`;
  return `Good evening, ${userProfile.firstName}`;
}

export default function Dashboard() {
  const navigate = useNavigate();
  const [activityFilter, setActivityFilter] = useState<ActivityFilter>("all");
  // Card balance / available credit / credit limit derive from the set of
  // currently-linked brokerages — newly-linked brokerages bump credit limit.
  const { linkedIds, isConnected } = useLinkedAccounts();
  // Card figures and activity come from the card scenario (Settings →
  // Developer's utilization preset), rebuilt against the current credit line.
  const { cardData, activity } = usePortfolioData(linkedIds);
  // Generic denial (Req 12) — ONE message, no reason detail (codes stripped in useVerdict).
  const isDenied = (cardData as { isDenied?: boolean }).isDenied === true;
  // Live wall-clock; re-renders on the minute so the morning/afternoon/evening
  // greeting flips precisely when the band changes (12:00 / 18:00 / 5:00).
  const now = useNow();
  const formatCurrency = (value: number, showSign = false) => {
    const formatted = new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: "USD",
      minimumFractionDigits: 2
    }).format(Math.abs(value));
    if (showSign && value > 0) return `+${formatted}`;
    if (showSign && value < 0) return `-${formatted}`;
    return formatted;
  };
  // Activity arrives pending first, then newest first, and is empty for an
  // unconnected cardholder (the clean slate in usePortfolioData).
  const filteredTransactions = activity.filter(t => {
    if (activityFilter === "all") return true;
    return t.type === activityFilter;
  });

  // Activity feed: pending pinned at top, posted grouped by date.
  // Limit to 5 visible total to keep the dashboard tidy (pre-standardization).
  const visibleTransactions = filteredTransactions.slice(0, 5);
  const pendingTransactions = visibleTransactions.filter(t => t.status === "pending");
  const postedTransactions = visibleTransactions.filter(t => t.status === "posted");
  const postedByDate = postedTransactions.reduce<Record<string, typeof postedTransactions>>((acc, tx) => {
    (acc[tx.date] ||= []).push(tx);
    return acc;
  }, {});
  const containerVariants = {
    hidden: {
      opacity: 0
    },
    visible: {
      opacity: 1,
      transition: {
        staggerChildren: 0.08
      }
    }
  };
  const itemVariants = {
    hidden: {
      opacity: 0,
      y: 12
    },
    visible: {
      opacity: 1,
      y: 0,
      transition: {
        duration: 0.4
      }
    }
  };
  return <div className="h-svh bg-background flex flex-col overflow-hidden">
      <StatusBar />

      <main className="flex-1 overflow-y-auto overscroll-contain pb-24">
      <motion.div variants={containerVariants} initial="hidden" animate="visible" className="px-5 pt-2">
        {/* Greeting */}
        <motion.div variants={itemVariants} className="mb-3">
          <span className="font-ui text-sm uppercase tracking-[0.15em] text-foreground">{getGreeting(now)}</span>
        </motion.div>

        {/* Unified Portfolio Dashboard — chart compressed so Pay/Lock/Transfer
            stay in the first 100vh on landing. */}
        <motion.div variants={itemVariants}>
          <OverlayGraph showHero chartHeightClass="h-[120px]" className="mb-3" />
        </motion.div>

        {/* Main info container — Available to Spend + Balance/Cashback grid +
            Utilization bar, grouped in a single full-width .standard-card so
            the headline metrics read as one block. */}
        <motion.div variants={itemVariants} className="standard-card py-2 mb-3">
          {/* Available to Spend — primary headline.
              Sized at text-4xl to match Total Portfolio Value (the smaller
              of the two hero numerics). */}
          <div className="flex items-start justify-between">
            <p className="standard-label mb-1">Available to Spend</p>
            {/* D-06 manual refresh (trigger #3) — hidden when unconnected. */}
            <VerdictRefresh />
          </div>
          {isDenied ? (
            <>
              {/* ONE generic access-denied message (Req 12) — no rule detail. */}
              <p className="numeric-title text-2xl tracking-tight text-ivory mt-1">
                Access denied
              </p>
              <p className="numeric-supporting text-sm text-stone mt-1">
                We're unable to extend credit on this portfolio right now.
              </p>
            </>
          ) : (
            <>
              <p className="numeric-title text-4xl tracking-tight text-foreground">
                {formatCurrency(cardData.availableCredit)}
              </p>
              <p className="numeric-supporting text-sm text-stone mt-1">
                Your Average LTV: {cardData.ltv.toFixed(2)}%
              </p>
              <p className="numeric-supporting text-sm text-stone">
                Credit Line: {formatCurrency(cardData.creditLimit)}
              </p>
            </>
          )}
          {/* D-05 connect prompt for unconnected users (drop APR ~30%→~12%). */}
          {!isConnected && !isDenied && (
            <div className="mt-3">
              <PlaidConnect onLinked={() => navigate("/card")} />
            </div>
          )}

          {/* Balance / Cashback — 2×2 grid: labels flush left, values flush right.
              Both at text-2xl with leading-tight to keep the two rows tight,
              and shallow vertical margins so the block reads as a single
              cluster between the LTV/credit lines and the utilization bar. */}
          <div className="grid grid-cols-2 gap-y-0 items-baseline mt-3 leading-tight">
            <p className="numeric-title text-2xl tracking-tight text-stone">Balance</p>
            <p className="numeric-title text-2xl tracking-tight text-foreground text-right">
              {formatCurrency(cardData.currentBalance)}
            </p>
            <p className="numeric-title text-2xl tracking-tight text-stone">Cashback</p>
            <p className="numeric-title text-2xl tracking-tight text-foreground text-right">
              {formatCurrency(cardData.rewardsValue)}
            </p>
          </div>

          {/* Utilization bar — full container width inside the card. */}
          <div className="mt-3">
            <CreditUtilizationBar
              used={cardData.balance}
              limit={cardData.creditLimit}
              label="Utilization"
            />
          </div>
        </motion.div>

        {/* Quick Actions */}
        <motion.div variants={itemVariants} className="grid grid-cols-3 gap-3 mb-3">
          <button onClick={() => navigate("/pay")} className="standard-action">
            <Wallet size={20} className="text-foreground" strokeWidth={1.5} />
            <span className="text-xs font-medium">PAY</span>
          </button>
          <button className="standard-action">
            <Lock size={20} className="text-foreground" strokeWidth={1.5} />
            <span className="text-xs font-medium">LOCK</span>
          </button>
          <button onClick={() => navigate("/transfer")} className="standard-action">
            <ArrowRightLeft size={20} className="text-foreground" strokeWidth={1.5} />
            <span className="text-xs font-medium">TRANSFER</span>
          </button>
        </motion.div>

        {/* Concierge CTA hidden — not in product model per CMO. Preserved for future reuse. */}
        {/*
        <motion.button variants={itemVariants} onClick={() => navigate("/concierge")} className="standard-concierge flex items-center justify-between mb-6">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-background/10 flex items-center justify-center">
              <Icon name="BellRing" size={18} className="text-silver" strokeWidth={1.5} />
            </div>
            <div className="text-left">
              <p className="text-sm font-medium">Concierge</p>
              <p className="text-[11px] text-stone">Your portfolio, unlocked.</p>
            </div>
          </div>
          <Icon name="ChevronRight" size={18} className="text-stone" />
        </motion.button>
        */}

        {/* Recent Activity — pending pinned at top in its own card,
            posted grouped by date in the card below. ActivityFeed owns
            presentation; data shaping (filter, slice, group) stays here. */}
        <motion.div variants={itemVariants}>
          {(() => {
            const groups: ActivityGroup[] = [];
            if (pendingTransactions.length > 0) {
              groups.push({
                id: "pending",
                label: "Pending",
                emphasis: "high",
                children: pendingTransactions.map(tx => (
                  <TransactionRow key={tx.id} tx={tx} />
                )),
              });
            }
            for (const [date, txs] of Object.entries(postedByDate)) {
              groups.push({
                id: date,
                label: date,
                emphasis: "low",
                children: txs.map(tx => <TransactionRow key={tx.id} tx={tx} />),
              });
            }
            return (
              <ActivityFeed<ActivityFilter>
                title="Recent Activity"
                filters={ACTIVITY_FILTERS}
                activeFilter={activityFilter}
                onFilterChange={setActivityFilter}
                groups={groups}
                emptyMessage="No recent activity."
              />
            );
          })()}
        </motion.div>
      </motion.div>
      </main>

      <TabBar />
    </div>;
}