// Accounts the Pay Card and Transfer screens move money between (sample data).
//
// A card balance is money owed, so the card is only ever a payment
// destination. It is never a transfer source (that would be a cash advance)
// and never a transfer destination (paying the card is Pay Card's job).
//
// - Checking and savings are linked bank accounts. First Platypus Bank is
//   Plaid's own fictional sandbox institution, matching the app's Plaid
//   stand-in.
// - The three brokerages are the linked accounts that back the card
//   (mockData.accounts), so their names, masks and balances match Invest.
// - The Roth IRA is linked for transfers only. Retirement accounts can't be
//   pledged as collateral, so it never counts toward the credit limit and is
//   deliberately left out of mockData.accounts.
// - The card's balance is not fixed here: it comes from the card scenario
//   (usePortfolioData), so callers build the card with `cardAccount(balance)`.
import type { ReactNode } from "react";
import { Landmark, PiggyBank, TrendingUp } from "lucide-react";
import { CardGlyph } from "@/components/CardGlyph";
import { accounts as linkedBrokerages, cardProfile } from "@/lib/mockData";

export type MoneyAccountKind =
  | "checking"
  | "savings"
  | "brokerage"
  | "retirement"
  | "card";

export interface AccountIconProps {
  size?: number;
  className?: string;
  strokeWidth?: number;
}

export interface MoneyAccount {
  id: string;
  kind: MoneyAccountKind;
  name: string;
  /** Institution and/or ownership plus the masked number, shown under the name. */
  detail: string;
  balance: number;
  // Component reference: lucide icons and CardGlyph share the slot, typed by
  // the three props the rows pass.
  icon: (props: AccountIconProps) => ReactNode;
}

export const checking: MoneyAccount = {
  id: "checking",
  kind: "checking",
  name: "Checking",
  detail: "First Platypus Bank ••••0042",
  balance: 6842.15,
  icon: Landmark,
};

export const savings: MoneyAccount = {
  id: "savings",
  kind: "savings",
  name: "Savings",
  detail: "First Platypus Bank ••••1187",
  balance: 24310.0,
  icon: Landmark,
};

export const brokerages: MoneyAccount[] = linkedBrokerages.map((a) => ({
  id: `brokerage-${a.id}`,
  kind: "brokerage" as const,
  name: a.name,
  detail: `${a.ownership} ••••${a.accountMask}`,
  balance: a.balance,
  icon: TrendingUp,
}));

export const rothIra: MoneyAccount = {
  id: "roth-ira",
  kind: "retirement",
  name: "Roth IRA",
  detail: "Schwab ••••7720",
  balance: 41280.55,
  icon: PiggyBank,
};

export const CARD_ACCOUNT_ID = "card";

/** The card as a payee, with the balance owed (`cardData.balance`). */
export function cardAccount(balance: number): MoneyAccount {
  return {
    id: CARD_ACCOUNT_ID,
    kind: "card",
    name: "The Standard Card",
    detail: `••••${cardProfile.lastFour}`,
    balance,
    icon: CardGlyph,
  };
}

const isBank = (a: MoneyAccount) =>
  a.kind === "checking" || a.kind === "savings";

/**
 * The brokerages currently linked (LinkedAccountsContext's `linkedIds`; the
 * demo opens with only Interactive Brokers, and the mock Plaid flow links the
 * others), so the lists match what Invest and the Dashboard count.
 */
function linkedOnly(linkedIds: string[]): MoneyAccount[] {
  return brokerages.filter((b) => linkedIds.includes(b.id.replace("brokerage-", "")));
}

/** Pay Card draws only from a bank account. */
export const paySources: MoneyAccount[] = [checking, savings];

/**
 * Transfer sources: the bank accounts, and the linked brokerages (a withdrawal
 * to the bank). Never the card. Never the Roth IRA: taking money out of it is
 * a distribution, not a transfer.
 */
export function transferSources(linkedIds: string[]): MoneyAccount[] {
  return [checking, savings, ...linkedOnly(linkedIds)];
}

/**
 * Where a transfer from `source` may go:
 * - from a bank account: the other bank account, a linked brokerage, or the Roth IRA (a contribution);
 * - from a brokerage: a bank account only. Moving holdings between brokerages
 *   is an account transfer the brokerages run, not something this app starts.
 * Never the card, and never the source itself.
 */
export function transferDestinations(
  source: MoneyAccount | undefined,
  linkedIds: string[],
): MoneyAccount[] {
  const all = [checking, savings, ...linkedOnly(linkedIds), rothIra];
  if (!source) return all;
  return all.filter((a) => a.id !== source.id && (isBank(source) || isBank(a)));
}

/** Look up an account by id; `card` is the card built with its current balance. */
export function findMoneyAccount(id: string | null, card: MoneyAccount): MoneyAccount | undefined {
  if (!id) return undefined;
  return [checking, savings, ...brokerages, rothIra, card].find((a) => a.id === id);
}
