import { motion } from "framer-motion";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Check, ChevronLeft } from "lucide-react";
import { ArrowRightLeft } from "@/components/ArrowRightLeft";
import { StatusBar } from "@/components/ui/StatusBar";
import { useLinkedAccounts } from "@/lib/LinkedAccountsContext";
import { usePortfolioData } from "@/lib/usePortfolioData";
import {
  CARD_ACCOUNT_ID,
  cardAccount,
  findMoneyAccount,
  paySources,
  transferDestinations,
  transferSources,
  type MoneyAccount,
} from "@/lib/transferAccounts";

// Two flows share this page, as in a bank app:
// - "pay" (the Dashboard's PAY): pay the card from a linked bank account. The
//   card is the fixed destination.
// - "transfer" (TRANSFER): move money between linked accounts. The card never
//   appears on either side; the allowed pairs live in transferAccounts.ts.
type Mode = "pay" | "transfer";

interface AccountRowProps {
  account: MoneyAccount;
  selected: boolean;
  onSelect: () => void;
  formatCurrency: (value: number) => string;
}

function AccountRow({ account, selected, onSelect, formatCurrency }: AccountRowProps) {
  return (
    <button
      onClick={onSelect}
      className={`w-full flex items-center justify-between p-4 rounded border transition-colors ${
        selected ? "bg-charcoal border-ash" : "border-transparent hover:bg-charcoal/50"
      }`}
    >
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-full bg-charcoal flex items-center justify-center">
          <account.icon size={16} className="text-silver" strokeWidth={1.5} />
        </div>
        <div className="text-left">
          <p className="text-sm font-medium">{account.name}</p>
          <p className="text-xs text-stone">{account.detail}</p>
          <p className="numeric-supporting text-xs text-stone">{formatCurrency(account.balance)}</p>
        </div>
      </div>
      {selected && (
        <div className="w-5 h-5 rounded-full bg-foreground flex items-center justify-center">
          <Check size={12} className="text-background" strokeWidth={2} />
        </div>
      )}
    </button>
  );
}

export default function Transfer({ mode = "transfer" }: { mode?: Mode }) {
  const navigate = useNavigate();
  const { linkedIds } = useLinkedAccounts();
  // The card's balance, minimum due and statement balance come from the card
  // scenario, so Pay Card's presets and cap match the Card screen.
  const { cardData } = usePortfolioData(linkedIds);
  const card = cardAccount(cardData.balance);
  const isPay = mode === "pay";
  const [step, setStep] = useState<"select" | "amount" | "confirm" | "success">(
    "select",
  );
  const [sourceId, setSourceId] = useState<string | null>(null);
  // Pay Card's destination is always the card.
  const [destId, setDestId] = useState<string | null>(isPay ? CARD_ACCOUNT_ID : null);
  const [amount, setAmount] = useState("");

  const source = findMoneyAccount(sourceId, card);
  const dest = findMoneyAccount(destId, card);

  const formatCurrency = (value: number) => {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: "USD",
      minimumFractionDigits: 2,
    }).format(value);
  };

  // Choosing a source can rule out the destination already picked (for
  // example a brokerage can only send to a bank account): clear it then.
  const selectSource = (account: MoneyAccount) => {
    setSourceId(account.id);
    if (
      !isPay &&
      destId &&
      !transferDestinations(account, linkedIds).some((a) => a.id === destId)
    ) {
      setDestId(null);
    }
  };

  const containerVariants = {
    hidden: { opacity: 0 },
    visible: { opacity: 1, transition: { staggerChildren: 0.06 } },
  };

  const itemVariants = {
    hidden: { opacity: 0, y: 12 },
    visible: { opacity: 1, y: 0, transition: { duration: 0.4 } },
  };

  const handleContinue = () => {
    if (step === "select" && source && dest) {
      setStep("amount");
    } else if (step === "amount" && amount) {
      setStep("confirm");
    } else if (step === "confirm") {
      setStep("success");
    }
  };

  const renderSelectStep = () => {
    const sources = isPay ? paySources : transferSources(linkedIds);
    const destinations = transferDestinations(source, linkedIds);
    return (
      <>
        {/* Pay Card: the card is shown first, as the fixed payee. */}
        {isPay && (
          <motion.div variants={itemVariants} className="mb-6">
            <h3 className="standard-label mb-3">To</h3>
            <div className="w-full flex items-center gap-3 p-4 rounded border border-ash">
              <div className="w-10 h-10 rounded-full bg-charcoal flex items-center justify-center">
                <card.icon size={16} className="text-silver" strokeWidth={1.5} />
              </div>
              <div className="text-left">
                <p className="text-sm font-medium">{card.name}</p>
                <p className="text-xs text-stone">{card.detail}</p>
                <p className="numeric-supporting text-xs text-stone">
                  Balance {formatCurrency(card.balance)}
                </p>
              </div>
            </div>
          </motion.div>
        )}

        <motion.div variants={itemVariants} className="mb-6">
          <h3 className="standard-label mb-3">From</h3>
          <div className="space-y-2">
            {sources.map((account) => (
              <AccountRow
                key={account.id}
                account={account}
                selected={sourceId === account.id}
                onSelect={() => selectSource(account)}
                formatCurrency={formatCurrency}
              />
            ))}
          </div>
        </motion.div>

        {!isPay && (
          <motion.div variants={itemVariants} className="mb-8">
            <h3 className="standard-label mb-3">To</h3>
            <div className="space-y-2">
              {destinations.map((account) => (
                <AccountRow
                  key={account.id}
                  account={account}
                  selected={destId === account.id}
                  onSelect={() => setDestId(account.id)}
                  formatCurrency={formatCurrency}
                />
              ))}
            </div>
          </motion.div>
        )}
      </>
    );
  };

  const renderAmountStep = () => {
    const sourceBalance = source?.balance ?? 0;
    // A payment can't exceed what is owed on the card or what the bank
    // account holds; a transfer is capped by the source's balance.
    const available = isPay ? Math.min(card.balance, sourceBalance) : sourceBalance;
    const presets = isPay
      ? [
          { label: "Minimum due", value: cardData.minDue },
          { label: "Statement balance", value: cardData.remainingStatementBalance },
          { label: "Current balance", value: cardData.currentBalance },
        ]
      : [100, 500, 1000, 2500].map((value) => ({ label: "", value }));

    // Input ceiling = the amount available above. Reject keystrokes that would
    // exceed it, add a second "." or push past 2 decimal places (currency
    // precision). Empty / lone "." stay accepted so the user can type "150."
    // and follow with digits without the dot getting eaten.
    const handleAmountChange = (e: React.ChangeEvent<HTMLInputElement>) => {
      const raw = e.target.value.replace(/[^0-9.]/g, "");
      const dotCount = (raw.match(/\./g) || []).length;
      if (dotCount > 1) return;
      const parts = raw.split(".");
      if (parts.length === 2 && parts[1].length > 2) return;
      if (raw === "" || raw === ".") {
        setAmount(raw);
        return;
      }
      const num = parseFloat(raw);
      if (!Number.isNaN(num) && num > available) return;
      setAmount(raw);
    };

    // Blur autofill: pad to 2 decimal places so currency always reads as
    // {whole}.{cc}. "150" → "150.00", "150." → "150.00", "150.5" → "150.50".
    // A lone "." (NaN) leaves the field alone.
    const handleAmountBlur = () => {
      if (!amount) return;
      const num = parseFloat(amount);
      if (Number.isNaN(num)) return;
      setAmount(num.toFixed(2));
    };

    return (
      <>
        <motion.div variants={itemVariants} className="text-center mb-8">
          <p className="standard-label mb-2">Amount</p>
          {/* $ + input share one .numeric-title parent so the glyph and the
              digits read as a single typographic unit. Input width is
              content-sized (ch-units, min 4 = "0.00") so the pair centers. */}
          <div className="numeric-title flex items-baseline justify-center gap-4 text-4xl text-foreground">
            <span>$</span>
            <input
              type="text"
              inputMode="decimal"
              value={amount}
              onChange={handleAmountChange}
              onBlur={handleAmountBlur}
              placeholder="0.00"
              className="bg-transparent focus:outline-none placeholder:text-stone"
              style={{ width: `${Math.max((amount || "0.00").length, 4)}ch` }}
              autoFocus
            />
          </div>
          <p className="numeric-supporting text-sm text-stone mt-4">
            {isPay
              ? `Card balance: ${formatCurrency(card.balance)}`
              : `Available: ${formatCurrency(available)}`}
          </p>
        </motion.div>

        {/* Quick amounts set the value with ".00" so the field reads as
            completed currency immediately. Presets above the available amount
            are disabled. Pay Card offers the minimum due, the statement
            balance and the current balance; Transfer offers round amounts. */}
        <motion.div
          variants={itemVariants}
          className="flex justify-center gap-2 mb-8 flex-wrap"
        >
          {presets.map((preset) => {
            const exceedsAvailable = preset.value > available;
            return (
              <button
                key={`${preset.label}-${preset.value}`}
                onClick={() => setAmount(preset.value.toFixed(2))}
                disabled={exceedsAvailable}
                className="numeric-supporting px-4 py-2 rounded-none border border-ash text-stone hover:text-foreground hover:border-foreground transition-colors text-sm disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:text-stone disabled:hover:border-ash"
              >
                {preset.label ? (
                  <span className="flex flex-col items-center leading-tight">
                    <span className="text-xs">{preset.label}</span>
                    <span>{formatCurrency(preset.value)}</span>
                  </span>
                ) : (
                  `$${preset.value}`
                )}
              </button>
            );
          })}
        </motion.div>

        {/* Summary: source → destination as a centered text trio. text-xs +
            whitespace-nowrap holds both names on one line at mobile width. */}
        <motion.div variants={itemVariants} className="standard-card py-4">
          <div className="flex items-center justify-center gap-2 text-xs text-foreground">
            <span className="whitespace-nowrap">{source?.name}</span>
            <ArrowRightLeft size={16} className="text-stone shrink-0" strokeWidth={1.5} />
            <span className="whitespace-nowrap">{dest?.name}</span>
          </div>
        </motion.div>
      </>
    );
  };

  const renderConfirmStep = () => (
    <>
      <motion.div variants={itemVariants} className="text-center mb-8">
        <p className="standard-label mb-2">{isPay ? "Confirm Payment" : "Confirm Transfer"}</p>
        <p className="numeric-title text-4xl text-foreground">
          {formatCurrency(parseFloat(amount) || 0)}
        </p>
      </motion.div>

      <motion.div variants={itemVariants} className="standard-card py-5 mb-6">
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-4">
            <span className="text-sm text-stone">From</span>
            <span className="text-sm font-medium text-right">
              {source?.name}
              <span className="block text-xs text-stone font-normal">{source?.detail}</span>
            </span>
          </div>
          <div className="flex items-center justify-between gap-4">
            <span className="text-sm text-stone">To</span>
            <span className="text-sm font-medium text-right">
              {dest?.name}
              <span className="block text-xs text-stone font-normal">{dest?.detail}</span>
            </span>
          </div>
          <div className="flex items-center justify-between pt-3 border-t border-ash">
            <span className="text-sm text-stone">When</span>
            <span className="text-sm font-medium">Today</span>
          </div>
        </div>
      </motion.div>
    </>
  );

  const renderSuccessStep = () => (
    <motion.div
      initial={{ opacity: 0, scale: 0.95 }}
      animate={{ opacity: 1, scale: 1 }}
      className="text-center py-12"
    >
      {/* Success state: Positive token (#5FB682) per visual_identity.md
          §Color "Positive — sole color for affirmation / gain / approval". */}
      <div className="w-16 h-16 rounded-full border border-positive/40 bg-transparent flex items-center justify-center mx-auto mb-6">
        <Check size={32} className="text-positive" strokeWidth={1.5} />
      </div>
      <h2 className="font-serif text-2xl font-normal tracking-tight mb-2">
        {isPay ? "Payment Scheduled" : "Transfer Complete"}
      </h2>
      <p className="text-sm text-stone mb-8">
        <span className="numeric-supporting">{formatCurrency(Number.parseFloat(amount) || 0)}</span>
        {isPay
          ? " will post to your card within 1–2 business days"
          : " transferred successfully"}
      </p>

      <button
        onClick={() => navigate("/dashboard")}
        className="standard-button-primary"
      >
        Done
      </button>
    </motion.div>
  );

  return (
    /* max-w-md cap (~448px) keeps the page reading as a mobile surface on
       desktop viewports instead of stretching edge-to-edge. The fixed
       Continue bar below mirrors the same cap via left-1/2 + translate so
       the button + gradient stay aligned with the content column. */
    <div className="h-svh bg-background flex flex-col overflow-hidden">
      <div className="max-w-md mx-auto w-full shrink-0">
        <StatusBar />
      </div>

      <main className="flex-1 overflow-y-auto overscroll-contain">
      <div className="max-w-md mx-auto">
        {/* pb-32 keeps content from clipping under the fixed Continue button +
            its gradient overlay (~80px). */}
        <div className="px-5 pt-2 pb-32">
          {/* Header: text-2xl serif matches Concierge's hero scale (the brand's
              other serif page-title). */}
          {step !== "success" && (
            <div className="flex items-center gap-4 mb-6">
              <button
                onClick={() => {
                  if (step === "select") navigate(-1);
                  else if (step === "amount") setStep("select");
                  else if (step === "confirm") setStep("amount");
                }}
                className="w-10 h-10 rounded-full bg-charcoal flex items-center justify-center"
              >
                <ChevronLeft size={20} className="text-foreground" />
              </button>
              <h1 className="font-serif text-2xl font-normal tracking-tight">
                {step === "select" && (isPay ? "Pay Card" : "Transfer")}
                {step === "amount" && "Enter Amount"}
                {step === "confirm" && (isPay ? "Review Payment" : "Review")}
              </h1>
            </div>
          )}

          <motion.div
            key={step}
            variants={containerVariants}
            initial="hidden"
            animate="visible"
          >
            {step === "select" && renderSelectStep()}
            {step === "amount" && renderAmountStep()}
            {step === "confirm" && renderConfirmStep()}
            {step === "success" && renderSuccessStep()}
          </motion.div>
        </div>
      </div>
      </main>

      {/* Continue Button: the fixed wrapper spans the full containing-block
          width; the inner div caps the button at max-w-md and centers it. */}
      {step !== "success" && (
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.3 }}
          className="fixed bottom-0 left-0 right-0 p-5 pb-10 bg-gradient-to-t from-background via-background to-transparent"
        >
          <div className="max-w-md mx-auto">
            <button
              onClick={handleContinue}
              disabled={
                (step === "select" && (!source || !dest)) ||
                (step === "amount" && !amount)
              }
              className="w-full standard-button-primary disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {step === "confirm" ? (isPay ? "Confirm Payment" : "Confirm Transfer") : "Continue"}
            </button>
          </div>
        </motion.div>
      )}
    </div>
  );
}
