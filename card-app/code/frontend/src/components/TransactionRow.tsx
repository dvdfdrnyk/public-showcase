// Standard transaction row for activity feeds — extracted from the
// finalized Dashboard Recent Activity layout. Renders a card or invest
// transaction with the sanctioned circle-background leading icon, the
// title/category subtitle stack, the signed amount, and an optional
// "+$X.XX cash back" trailing-secondary line for rewardable card-tx.
//
// Limit-history entries on the Card page have different geometry
// (direction-keyed icons, different title format) and stay rendered
// inline at the call site rather than going through this component.
import { CardGlyph } from "@/components/CardGlyph";
import { ArrowRightLeft } from "@/components/ArrowRightLeft";
import { StandardListItem } from "@/components/ui/StandardListItem";

export interface TransactionRowData {
  id: string;
  type: "card" | "invest";
  description: string;
  category: string;
  amount: number;
  // Card transactions in rewardable categories carry an earned-rewards
  // amount; everything else (invest transfers, payments, non-rewardable
  // categories) omits the field.
  rewardsEarned?: number;
}

function formatCurrency(value: number, showSign = false): string {
  const formatted = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
  }).format(Math.abs(value));
  if (showSign && value > 0) return `+${formatted}`;
  if (showSign && value < 0) return `-${formatted}`;
  return formatted;
}

interface TransactionRowProps {
  tx: TransactionRowData;
}

export function TransactionRow({ tx }: TransactionRowProps) {
  const rewards = tx.rewardsEarned;
  const showRewards = rewards !== undefined && rewards > 0;
  return (
    <StandardListItem
      alignTop={showRewards}
      leading={
        <div className="w-8 h-8 rounded-full bg-ash flex items-center justify-center">
          {tx.type === "card" ? (
            <CardGlyph size={14} className="text-silver" />
          ) : (
            <ArrowRightLeft size={14} className="text-foreground" strokeWidth={1.5} />
          )}
        </div>
      }
      title={tx.description}
      subtitle={tx.category}
      trailingPrimary={
        <p className="numeric-supporting text-sm text-foreground">
          {formatCurrency(tx.amount, true)}
        </p>
      }
      trailingSecondary={
        showRewards ? (
          <p className="numeric-supporting text-xs text-positive">
            +{formatCurrency(rewards)} cash back
          </p>
        ) : undefined
      }
    />
  );
}
