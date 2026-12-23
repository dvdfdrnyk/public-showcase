// Card scenario: every card figure the app shows comes from this one pure
// function, so the balance, statements, activity, minimum due, due date and
// cashback always reconcile with each other and with the credit line.
//
// Settings → Developer picks a preset (CardScenarioContext). "Sample" is the
// statement the sample data has always shown, a fixed $4,268.50 owed, so its
// utilization falls as brokerages are linked. The other presets set the
// balance to a share of the current credit line; `usePortfolioData` rebuilds
// the scenario whenever the line moves (a brokerage linked or unlinked, the
// data source switched, a new verdict from the card API), so the share holds.
//
// Money is worked in whole cents and only turned into dollars on the way out,
// so every sum reconciles to the cent.

// ─── Presets (the one place to change them) ──────────────────────────────────

export type CardPresetId = "sample" | "low" | "moderate" | "high" | "near-limit";

export interface CardPreset {
  id: CardPresetId;
  label: string;
  /** Target balance ÷ credit line, 0–1. Null keeps the sample statement. */
  utilization: number | null;
}

export const CARD_PRESETS: readonly CardPreset[] = [
  { id: "sample", label: "Sample statement", utilization: null },
  { id: "low", label: "Low", utilization: 0.1 },
  { id: "moderate", label: "Moderate", utilization: 0.3 },
  { id: "high", label: "High", utilization: 0.5 },
  { id: "near-limit", label: "Near limit", utilization: 0.9 },
];

export const DEFAULT_CARD_PRESET: CardPresetId = "sample";

export function isCardPresetId(value: unknown): value is CardPresetId {
  return CARD_PRESETS.some((p) => p.id === value);
}

export function findCardPreset(id: CardPresetId): CardPreset {
  return CARD_PRESETS.find((p) => p.id === id) ?? CARD_PRESETS[0];
}

/**
 * Whether "Current Balance" includes pending charges (it does, as before).
 * Set to false to show the posted balance and a separate Pending row on the
 * Card screen; utilization and available credit count pending either way.
 */
export const BALANCE_INCLUDES_PENDING = true;

// ─── Card terms ──────────────────────────────────────────────────────────────

/** Flat cashback on every card purchase (the Card screen's "Member rate"). */
export const CASHBACK_RATE = 0.015;

// Minimum due: the greater of $40 or 1% of the statement balance, capped at
// the statement balance (a common card formula; no interest has accrued,
// because the previous statement was paid in full).
const MIN_DUE_FLOOR_CENTS = 40_00;
const MIN_DUE_RATE = 0.01;

// ─── The statement cycle the sample data sits in ─────────────────────────────

export const CYCLE = {
  /** The previous statement closed here. */
  previousClose: "2025-12-26",
  /** ...and was paid in full here. */
  previousPaid: "2026-01-22",
  /** The current statement closed here. */
  close: "2026-01-26",
  /** The latest activity: "today" as far as the sample data goes. */
  asOf: "2026-01-28",
} as const;

/** The payment is due 25 days after the close (Feb 20). */
export const DUE_DAYS_AFTER_CLOSE = 25;

// ─── Activity shapes ─────────────────────────────────────────────────────────

export interface CardActivity {
  id: string;
  type: "card" | "invest";
  description: string;
  category: string;
  /** Statement convention: charges positive, payments negative. */
  amount: number;
  /** Display date, e.g. "Jan 28". */
  date: string;
  /** ISO date (YYYY-MM-DD) for sorting and the statement cutoffs. */
  isoDate: string;
  status: "posted" | "pending";
  /** Cashback on a card purchase; absent on payments and transfers. */
  rewardsEarned?: number;
}

interface Charge {
  id: string;
  description: string;
  category: string;
  isoDate: string;
  status: "posted" | "pending";
  cents: number;
}

// The sample statement, as the sample data has always shown it:
// - the previous statement closed Dec 26 at $2,500.00 and was paid Jan 22;
// - the Jan 26 statement is the Hermès charge, $1,250.00 (Delta is still
//   pending, so it isn't on the statement);
// - since the close: Four Seasons and The Capital Grille, $1,176.50;
// - balance $4,268.50 = $1,250.00 + $1,176.50 + $1,842.00 pending.
const SAMPLE_PREVIOUS_STATEMENT_CENTS = 2500_00;
const SAMPLE_CHARGES: Charge[] = [
  { id: "t1", description: "The Capital Grille", category: "Dining", isoDate: "2026-01-28", status: "posted", cents: 284_50 },
  { id: "t2", description: "Four Seasons Hotel", category: "Travel", isoDate: "2026-01-27", status: "posted", cents: 892_00 },
  { id: "t4", description: "Hermès", category: "Shopping", isoDate: "2026-01-25", status: "posted", cents: 1250_00 },
  { id: "t5", description: "Delta Air Lines", category: "Travel", isoDate: "2026-01-24", status: "pending", cents: 1842_00 },
];

// Non-card activity, the same in every scenario.
const INVEST_ACTIVITY: CardActivity[] = [
  {
    id: "t6",
    type: "invest",
    description: "Transfer to Interactive Brokers",
    category: "Transfer",
    amount: -5000,
    date: "Jan 23",
    isoDate: "2026-01-23",
    status: "posted",
  },
];

// ─── How a preset's balance is laid out ──────────────────────────────────────
// The balance splits into the three parts the sample has: the Jan 26
// statement (a month of spending), charges posted since the close (two days),
// and pending charges. Each part is filled from its merchant list in order,
// so a small balance is a charge or two and a larger one adds spending rather
// than inflating one charge. The lists are mostly everyday spending
// (groceries, gas, transit, dining, subscriptions, utilities) with a few
// upscale and larger purchases (a tasting menu, a premium retailer, a
// business-class fare, a good hotel), the spending of a high earner:
// - a fixed-price charge (a subscription, a membership, the phone or a
//   utility bill) is used whole, or skipped if it doesn't fit;
// - any other charge takes up to its typical amount, and the next one takes
//   what's left;
// - past the sum of a list's typical amounts, the extra is spread over its
//   larger purchases (airfare, hotel stays, home goods, electronics).
// The lists start with the sample's own merchants at the sample's amounts, so
// a higher preset reads as the sample plus more spending.
const STATEMENT_SHARE = 0.65;
const SINCE_CLOSE_SHARE = 0.15;
// Pending takes the rest (20%).

/** A leftover smaller than this joins the charge before it instead. */
const MIN_CHARGE_CENTS = 20_00;

/** The previous statement, paid in full on Jan 22, as a share of the balance. */
const PREVIOUS_STATEMENT_SHARE = 0.6;

/**
 * fixed: a set price, used whole or not at all. flexible: up to its typical
 * amount. large: like flexible, and takes the extra past the list's total.
 */
export type SlotKind = "fixed" | "flexible" | "large";

export interface MerchantSlot {
  id: string;
  description: string;
  category: string;
  isoDate: string;
  typicalCents: number;
  kind: SlotKind;
}

// Posted after the previous close (Dec 26) and on or before the close (Jan 26).
const STATEMENT_SLOTS: MerchantSlot[] = [
  { id: "s1", description: "Hermès", category: "Shopping", isoDate: "2026-01-25", typicalCents: 1250_00, kind: "flexible" },
  { id: "s2", description: "Whole Foods Market", category: "Groceries", isoDate: "2026-01-24", typicalCents: 186_42, kind: "flexible" },
  { id: "s3", description: "Verizon", category: "Phone", isoDate: "2026-01-21", typicalCents: 142_18, kind: "fixed" },
  { id: "s4", description: "Shell", category: "Gas", isoDate: "2026-01-20", typicalCents: 64_85, kind: "flexible" },
  { id: "s5", description: "Netflix", category: "Subscriptions", isoDate: "2026-01-18", typicalCents: 22_99, kind: "fixed" },
  { id: "s6", description: "Whole Foods Market", category: "Groceries", isoDate: "2026-01-17", typicalCents: 203_67, kind: "flexible" },
  { id: "s7", description: "MTA", category: "Transit", isoDate: "2026-01-16", typicalCents: 34_00, kind: "fixed" },
  { id: "s8", description: "Con Edison", category: "Utilities", isoDate: "2026-01-15", typicalCents: 168_30, kind: "fixed" },
  { id: "s9", description: "Equinox", category: "Fitness", isoDate: "2026-01-14", typicalCents: 260_00, kind: "fixed" },
  { id: "s10", description: "Eleven Madison Park", category: "Dining", isoDate: "2026-01-13", typicalCents: 485_00, kind: "flexible" },
  { id: "s11", description: "Spotify", category: "Subscriptions", isoDate: "2026-01-12", typicalCents: 11_99, kind: "fixed" },
  { id: "s12", description: "Costco", category: "Groceries", isoDate: "2026-01-11", typicalCents: 412_56, kind: "flexible" },
  { id: "s13", description: "Whole Foods Market", category: "Groceries", isoDate: "2026-01-10", typicalCents: 171_09, kind: "flexible" },
  { id: "s14", description: "Adobe", category: "Software", isoDate: "2026-01-08", typicalCents: 59_99, kind: "fixed" },
  { id: "s15", description: "Shell", category: "Gas", isoDate: "2026-01-06", typicalCents: 58_12, kind: "flexible" },
  // A business-class fare, then the other larger purchases.
  { id: "s16", description: "Lufthansa", category: "Travel", isoDate: "2026-01-09", typicalCents: 2860_00, kind: "large" },
  { id: "s17", description: "W Hotels", category: "Travel", isoDate: "2026-01-15", typicalCents: 1380_00, kind: "large" },
  { id: "s18", description: "Saks Fifth Avenue", category: "Shopping", isoDate: "2026-01-19", typicalCents: 1120_00, kind: "large" },
  { id: "s19", description: "Best Buy", category: "Electronics", isoDate: "2026-01-04", typicalCents: 1299_99, kind: "large" },
  { id: "s20", description: "Home Depot", category: "Home", isoDate: "2025-12-30", typicalCents: 2350_00, kind: "large" },
  { id: "s21", description: "Crate & Barrel", category: "Home", isoDate: "2026-01-21", typicalCents: 1450_00, kind: "large" },
  { id: "s22", description: "United Airlines", category: "Travel", isoDate: "2025-12-28", typicalCents: 486_40, kind: "large" },
  { id: "s23", description: "Airbnb", category: "Travel", isoDate: "2025-12-31", typicalCents: 1180_00, kind: "large" },
  { id: "s24", description: "Wayfair", category: "Home", isoDate: "2026-01-02", typicalCents: 1640_00, kind: "large" },
  { id: "s25", description: "IKEA", category: "Home", isoDate: "2026-01-11", typicalCents: 680_25, kind: "large" },
  { id: "s26", description: "Sonos", category: "Electronics", isoDate: "2026-01-05", typicalCents: 899_00, kind: "large" },
  { id: "s27", description: "Westin Hotels", category: "Travel", isoDate: "2026-01-22", typicalCents: 640_00, kind: "large" },
  { id: "s28", description: "JetBlue", category: "Travel", isoDate: "2026-01-23", typicalCents: 612_40, kind: "large" },
];

// Posted after the close, up to the latest activity (Jan 28).
const SINCE_CLOSE_SLOTS: MerchantSlot[] = [
  { id: "a1", description: "Four Seasons Hotel", category: "Travel", isoDate: "2026-01-27", typicalCents: 892_00, kind: "flexible" },
  { id: "a2", description: "The Capital Grille", category: "Dining", isoDate: "2026-01-28", typicalCents: 284_50, kind: "flexible" },
  { id: "a3", description: "Whole Foods Market", category: "Groceries", isoDate: "2026-01-28", typicalCents: 158_36, kind: "flexible" },
  { id: "a4", description: "Shell", category: "Gas", isoDate: "2026-01-27", typicalCents: 61_40, kind: "flexible" },
  { id: "a5", description: "Microsoft 365", category: "Software", isoDate: "2026-01-27", typicalCents: 99_99, kind: "fixed" },
  { id: "a6", description: "Uber", category: "Transit", isoDate: "2026-01-27", typicalCents: 38_75, kind: "flexible" },
  { id: "a7", description: "Sweetgreen", category: "Dining", isoDate: "2026-01-28", typicalCents: 24_60, kind: "flexible" },
  { id: "a8", description: "Sephora", category: "Shopping", isoDate: "2026-01-28", typicalCents: 186_00, kind: "flexible" },
  { id: "a9", description: "Amazon", category: "Shopping", isoDate: "2026-01-28", typicalCents: 126_84, kind: "flexible" },
  { id: "a10", description: "United Airlines", category: "Travel", isoDate: "2026-01-27", typicalCents: 1386_20, kind: "large" },
  { id: "a11", description: "Best Buy", category: "Electronics", isoDate: "2026-01-28", typicalCents: 1249_99, kind: "large" },
  { id: "a12", description: "IKEA", category: "Home", isoDate: "2026-01-28", typicalCents: 846_50, kind: "large" },
];

// Authorized, not yet posted (so never on a statement).
const PENDING_SLOTS: MerchantSlot[] = [
  { id: "p1", description: "Delta Air Lines", category: "Travel", isoDate: "2026-01-24", typicalCents: 1842_00, kind: "large" },
  { id: "p2", description: "Shell", category: "Gas", isoDate: "2026-01-28", typicalCents: 72_10, kind: "flexible" },
  { id: "p3", description: "Target", category: "Shopping", isoDate: "2026-01-28", typicalCents: 94_37, kind: "flexible" },
  { id: "p4", description: "Eataly", category: "Dining", isoDate: "2026-01-27", typicalCents: 142_80, kind: "flexible" },
  { id: "p5", description: "Costco", category: "Groceries", isoDate: "2026-01-27", typicalCents: 286_45, kind: "flexible" },
  { id: "p6", description: "Westin Hotels", category: "Travel", isoDate: "2026-01-28", typicalCents: 1120_00, kind: "large" },
  { id: "p7", description: "Home Depot", category: "Home", isoDate: "2026-01-28", typicalCents: 1465_00, kind: "large" },
  { id: "p8", description: "Southwest Airlines", category: "Travel", isoDate: "2026-01-27", typicalCents: 742_80, kind: "large" },
  { id: "p9", description: "Wayfair", category: "Home", isoDate: "2026-01-27", typicalCents: 1180_00, kind: "large" },
];

// ─── Output ──────────────────────────────────────────────────────────────────

export interface CardScenario {
  presetId: CardPresetId;
  /** The credit line the scenario was built for, to the cent. */
  creditLimit: number;
  /** Everything owed, pending charges included. */
  balance: number;
  /** The statement balance plus charges posted since the close. */
  postedBalance: number;
  pendingTotal: number;
  postedSinceStatement: number;
  previousStatementBalance: number;
  /** e.g. "Dec 26, 2025" */
  previousStatementDate: string;
  statementBalance: number;
  /** e.g. "Jan 26, 2026" */
  statementDate: string;
  /** The statement balance less payments made since the close. */
  remainingStatementBalance: number;
  paymentDue: number;
  /** e.g. "Feb 20" */
  paymentDueDate: string;
  minDue: number;
  /** e.g. "Feb 26, 2026" */
  nextClosingDate: string;
  /** Cashback earned this cycle: on charges posted since the close. */
  rewardsValue: number;
  /** Balance ÷ credit line, as a percentage. */
  utilization: number;
  /** Card and invest activity: pending first, then newest first. */
  activity: CardActivity[];
}

// ─── Date helpers (UTC calendar dates, no times) ─────────────────────────────

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function parseIso(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function toIso(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function addDays(iso: string, days: number): string {
  const d = parseIso(iso);
  d.setUTCDate(d.getUTCDate() + days);
  return toIso(d);
}

export function addMonths(iso: string, months: number): string {
  const d = parseIso(iso);
  d.setUTCMonth(d.getUTCMonth() + months);
  return toIso(d);
}

/** "2026-01-28" → "Jan 28" */
export function formatShortDate(iso: string): string {
  const d = parseIso(iso);
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
}

/** "2026-01-26" → "Jan 26, 2026" */
export function formatLongDate(iso: string): string {
  return `${formatShortDate(iso)}, ${parseIso(iso).getUTCFullYear()}`;
}

// ─── Money helpers ───────────────────────────────────────────────────────────

export function toCents(dollars: number): number {
  return Math.round(dollars * 100);
}

function toDollars(cents: number): number {
  return cents / 100;
}

export function cashbackCents(chargeCents: number): number {
  return Math.round(chargeCents * CASHBACK_RATE);
}

export function minDueCents(statementCents: number): number {
  const onePercent = Math.round(statementCents * MIN_DUE_RATE);
  return Math.min(statementCents, Math.max(MIN_DUE_FLOOR_CENTS, onePercent));
}

/**
 * Split `totalCents` in proportion to `weights`, in whole cents, so the parts
 * add up to the total exactly (largest remainder goes first).
 */
export function splitCents(totalCents: number, weights: number[]): number[] {
  const weightSum = weights.reduce((s, w) => s + w, 0);
  if (weightSum <= 0) return weights.map(() => 0);
  const exact = weights.map((w) => (totalCents * w) / weightSum);
  const parts = exact.map(Math.floor);
  let rest = totalCents - parts.reduce((s, p) => s + p, 0);
  const byRemainder = exact
    .map((x, i) => ({ i, frac: x - Math.floor(x) }))
    .sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (const { i } of byRemainder) {
    if (rest <= 0) break;
    parts[i] += 1;
    rest -= 1;
  }
  return parts;
}

/**
 * Amounts, in cents, for filling `totalCents` from `slots` in order, one per
 * slot (0 = not used). They add up to the total exactly.
 */
export function fillAmounts(totalCents: number, slots: MerchantSlot[]): number[] {
  const amounts = slots.map(() => 0);
  if (totalCents <= 0) return amounts;
  let remaining = totalCents;
  slots.forEach((slot, i) => {
    if (remaining <= 0) return;
    if (slot.kind === "fixed") {
      // A set price: whole, or skipped if it doesn't fit or would leave a
      // leftover too small to be its own charge.
      const leftover = remaining - slot.typicalCents;
      if (leftover === 0 || leftover >= MIN_CHARGE_CENTS) {
        amounts[i] = slot.typicalCents;
        remaining -= slot.typicalCents;
      }
      return;
    }
    let take = Math.min(remaining, slot.typicalCents);
    // Fold a leftover too small to be its own charge into this one.
    if (remaining - take < MIN_CHARGE_CENTS) take = remaining;
    amounts[i] = take;
    remaining -= take;
  });
  if (remaining > 0) {
    // More than the list holds: spread the extra over its larger purchases
    // (or, failing those, the last charge that isn't a set price).
    let targets = slots
      .map((s, i) => (s.kind === "large" && amounts[i] > 0 ? i : -1))
      .filter((i) => i >= 0);
    if (targets.length === 0) {
      const last = slots.map((s, i) => (s.kind !== "fixed" && amounts[i] > 0 ? i : -1)).filter((i) => i >= 0).pop();
      targets = [last ?? 0];
    }
    const extra = splitCents(remaining, targets.map((i) => slots[i].typicalCents));
    targets.forEach((slotIndex, k) => {
      amounts[slotIndex] += extra[k];
    });
  }
  return amounts;
}

function fillPart(
  totalCents: number,
  slots: MerchantSlot[],
  status: Charge["status"],
): Charge[] {
  const amounts = fillAmounts(totalCents, slots);
  return slots
    .map((slot, i) => ({
      id: slot.id,
      description: slot.description,
      category: slot.category,
      isoDate: slot.isoDate,
      status,
      cents: amounts[i],
    }))
    .filter((charge) => charge.cents > 0);
}

// ─── The generator ───────────────────────────────────────────────────────────

/** The balance a target-utilization preset sets on a given credit line. */
export function targetBalanceCents(utilization: number, creditLimit: number): number {
  const limitCents = Math.max(0, toCents(creditLimit));
  return Math.round(limitCents * utilization);
}

/**
 * Build the card scenario for `presetId` on a credit line of `creditLimit`
 * dollars. Pure: the same inputs always give the same figures.
 */
export function buildCardScenario(presetId: CardPresetId, creditLimit: number): CardScenario {
  const preset = findCardPreset(presetId);
  const limitCents = Math.max(0, toCents(creditLimit));

  let previousStatementCents: number;
  let charges: Charge[];
  if (preset.utilization === null) {
    previousStatementCents = SAMPLE_PREVIOUS_STATEMENT_CENTS;
    charges = SAMPLE_CHARGES;
  } else {
    const balanceCents = targetBalanceCents(preset.utilization, creditLimit);
    const statementCents = Math.round(balanceCents * STATEMENT_SHARE);
    const sinceCents = Math.round(balanceCents * SINCE_CLOSE_SHARE);
    const pendingCents = balanceCents - statementCents - sinceCents;
    // Whole dollars, as a real statement payment usually is.
    previousStatementCents = Math.round((balanceCents * PREVIOUS_STATEMENT_SHARE) / 100) * 100;
    charges = [
      ...fillPart(statementCents, STATEMENT_SLOTS, "posted"),
      ...fillPart(sinceCents, SINCE_CLOSE_SLOTS, "posted"),
      ...fillPart(pendingCents, PENDING_SLOTS, "pending"),
    ];
  }

  return assembleScenario(preset.id, limitCents, previousStatementCents, charges);
}

/**
 * Turn a previous statement (paid in full on CYCLE.previousPaid) and a set of
 * charges into every card figure, using the statement cutoffs in CYCLE.
 */
function assembleScenario(
  presetId: CardPresetId,
  limitCents: number,
  previousStatementCents: number,
  charges: Charge[],
): CardScenario {
  const posted = charges.filter((c) => c.status === "posted");
  const pending = charges.filter((c) => c.status === "pending");
  const inCycle = (iso: string) => iso > CYCLE.previousClose && iso <= CYCLE.close;

  const paymentCents = previousStatementCents;
  const postedInCycleCents = posted
    .filter((c) => inCycle(c.isoDate))
    .reduce((s, c) => s + c.cents, 0);
  const postedSinceCents = posted
    .filter((c) => c.isoDate > CYCLE.close)
    .reduce((s, c) => s + c.cents, 0);
  const pendingCents = pending.reduce((s, c) => s + c.cents, 0);

  // The previous statement, less its payment (in this cycle), plus the
  // charges posted in this cycle.
  const statementCents = previousStatementCents - paymentCents + postedInCycleCents;
  // No payment has been made since the close.
  const remainingStatementCents = statementCents;
  const balanceCents = statementCents + postedSinceCents + pendingCents;
  // Cashback earned this cycle: charges posted since the close. The closed
  // statement's charges earned in the last cycle, and pending charges earn
  // when they post (each row still shows its own cashback).
  const rewardsCents = posted
    .filter((c) => c.isoDate > CYCLE.close)
    .reduce((s, c) => s + cashbackCents(c.cents), 0);

  const cardActivity: CardActivity[] = charges.map((c) => ({
    id: c.id,
    type: "card",
    description: c.description,
    category: c.category,
    amount: toDollars(c.cents),
    date: formatShortDate(c.isoDate),
    isoDate: c.isoDate,
    status: c.status,
    rewardsEarned: toDollars(cashbackCents(c.cents)),
  }));
  if (paymentCents > 0) {
    cardActivity.push({
      id: "t7",
      type: "card",
      description: "Payment – Thank You",
      category: "Payment",
      amount: -toDollars(paymentCents),
      date: formatShortDate(CYCLE.previousPaid),
      isoDate: CYCLE.previousPaid,
      status: "posted",
    });
  }

  return {
    presetId,
    creditLimit: toDollars(limitCents),
    balance: toDollars(balanceCents),
    postedBalance: toDollars(statementCents + postedSinceCents),
    pendingTotal: toDollars(pendingCents),
    postedSinceStatement: toDollars(postedSinceCents),
    previousStatementBalance: toDollars(previousStatementCents),
    previousStatementDate: formatLongDate(CYCLE.previousClose),
    statementBalance: toDollars(statementCents),
    statementDate: formatLongDate(CYCLE.close),
    remainingStatementBalance: toDollars(remainingStatementCents),
    paymentDue: toDollars(statementCents),
    paymentDueDate: formatShortDate(addDays(CYCLE.close, DUE_DAYS_AFTER_CLOSE)),
    minDue: toDollars(minDueCents(statementCents)),
    nextClosingDate: formatLongDate(addMonths(CYCLE.close, 1)),
    rewardsValue: toDollars(rewardsCents),
    utilization: limitCents === 0 ? 0 : (balanceCents / limitCents) * 100,
    activity: sortActivity([...cardActivity, ...INVEST_ACTIVITY]),
  };
}

/** Pending first, then newest first; ties keep their order. */
function sortActivity(items: CardActivity[]): CardActivity[] {
  return items
    .map((item, i) => ({ item, i }))
    .sort((a, b) => {
      const pa = a.item.status === "pending" ? 0 : 1;
      const pb = b.item.status === "pending" ? 0 : 1;
      if (pa !== pb) return pa - pb;
      if (a.item.isoDate !== b.item.isoDate) return a.item.isoDate < b.item.isoDate ? 1 : -1;
      return a.i - b.i;
    })
    .map(({ item }) => item);
}

/**
 * The figures shown with no brokerage connected: a clean slate (no balance,
 * no activity of any kind), with the statement dates kept for the labels.
 */
export function emptyCardScenario(creditLimit: number): CardScenario {
  return {
    ...assembleScenario(DEFAULT_CARD_PRESET, Math.max(0, toCents(creditLimit)), 0, []),
    activity: [],
  };
}

// ─── Credit limit history ────────────────────────────────────────────────────

export interface LimitChange {
  id: string;
  /** Display date, e.g. "Jan 15". */
  date: string;
  isoDate: string;
  direction: "up" | "down" | "initial";
  amount: number;
  newLimit: number;
  reason: string;
}

// Shares of the current line, from the sample history: raised $2,400 and
// lowered $1,800 on a $27,320 line.
const LIMIT_RAISE_SHARE = 2400 / 27320;
const LIMIT_CUT_SHARE = 1800 / 27320;

/**
 * The Card screen's limit history, newest first, ending at the current credit
 * line. `averageLtv` (0–1) turns the latest raise into the portfolio gain
 * behind it.
 */
export function buildLimitHistory(creditLimit: number, averageLtv: number): LimitChange[] {
  const limitCents = Math.max(0, toCents(creditLimit));
  if (limitCents === 0) return [];
  // Whole dollars for the changes.
  const raiseCents = Math.round((limitCents * LIMIT_RAISE_SHARE) / 100) * 100;
  const cutCents = Math.round((limitCents * LIMIT_CUT_SHARE) / 100) * 100;
  const beforeRaiseCents = limitCents - raiseCents;
  const initialCents = beforeRaiseCents + cutCents;

  // Portfolio gain behind the raise: raise ÷ LTV, to the nearest $100.
  const gainCents =
    averageLtv > 0 ? Math.round(raiseCents / averageLtv / 100_00) * 100_00 : 0;
  const gainText = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(toDollars(gainCents));

  return [
    {
      id: "l1",
      isoDate: "2026-01-15",
      date: formatShortDate("2026-01-15"),
      direction: "up",
      amount: toDollars(raiseCents),
      newLimit: toDollars(limitCents),
      reason: gainCents > 0 ? `Portfolio value +${gainText} over 30 days` : "Portfolio value rose over 30 days",
    },
    {
      id: "l2",
      isoDate: "2025-12-01",
      date: formatShortDate("2025-12-01"),
      direction: "down",
      amount: toDollars(cutCents),
      newLimit: toDollars(beforeRaiseCents),
      reason: "Portfolio volatility exceeded stable range",
    },
    {
      id: "l3",
      isoDate: "2025-10-20",
      date: formatShortDate("2025-10-20"),
      direction: "initial",
      amount: toDollars(initialCents),
      newLimit: toDollars(initialCents),
      reason: "Initial limit set from pledged portfolio risk",
    },
  ];
}
