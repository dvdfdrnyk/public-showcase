import { describe, expect, it } from "vitest";
import {
  CARD_PRESETS,
  CASHBACK_RATE,
  CYCLE,
  DEFAULT_CARD_PRESET,
  addDays,
  addMonths,
  buildCardScenario,
  buildLimitHistory,
  emptyCardScenario,
  fillAmounts,
  formatLongDate,
  formatShortDate,
  splitCents,
  type CardActivity,
  type CardScenario,
  type MerchantSlot,
  type SlotKind,
} from "@/lib/cardScenario";

// Credit lines to check every preset against: the live API's floor and
// unconnected line, a typical live verdict, the sample line with one, two
// and three brokerages linked (v1 data, unrounded and rounded), the v2
// data's line with all three linked, and an odd-cents line.
const CREDIT_LIMITS = [
  1000,
  1500,
  13415,
  21517.668,
  21517.67,
  38677.78,
  60458.01,
  248000.55,
  12345.67,
];

const cents = (dollars: number) => Math.round(dollars * 100);
const sumCents = (items: CardActivity[]) => items.reduce((s, t) => s + cents(t.amount), 0);
const cardOnly = (s: CardScenario) => s.activity.filter((t) => t.type === "card");
const isCents = (dollars: number) => Math.abs(dollars * 100 - Math.round(dollars * 100)) < 1e-6;

describe("presets", () => {
  it("has the sample statement and four utilization targets, sample first by default", () => {
    expect(DEFAULT_CARD_PRESET).toBe("sample");
    expect(CARD_PRESETS.map((p) => [p.id, p.utilization])).toEqual([
      ["sample", null],
      ["low", 0.1],
      ["moderate", 0.3],
      ["high", 0.5],
      ["near-limit", 0.9],
    ]);
  });
});

describe.each(CARD_PRESETS.map((p) => p.id))("preset %s", (presetId) => {
  const preset = CARD_PRESETS.find((p) => p.id === presetId)!;

  describe.each(CREDIT_LIMITS)("on a $%d credit line", (limit) => {
    const s = buildCardScenario(presetId, limit);
    const card = cardOnly(s);
    const charges = card.filter((t) => t.amount > 0);
    const payments = card.filter((t) => t.amount < 0);

    it("balance = statement + charges posted since + pending, to the cent", () => {
      expect(cents(s.balance)).toBe(
        cents(s.statementBalance) + cents(s.postedSinceStatement) + cents(s.pendingTotal),
      );
      expect(cents(s.postedBalance)).toBe(cents(s.statementBalance) + cents(s.postedSinceStatement));
    });

    it("balance = previous statement + every card transaction in the activity", () => {
      expect(cents(s.balance)).toBe(cents(s.previousStatementBalance) + sumCents(card));
    });

    it("statement, posted-since and pending figures match the activity and its dates", () => {
      const inCycle = card.filter(
        (t) => t.status === "posted" && t.isoDate > CYCLE.previousClose && t.isoDate <= CYCLE.close,
      );
      const since = card.filter((t) => t.status === "posted" && t.isoDate > CYCLE.close);
      const pending = card.filter((t) => t.status === "pending");
      expect(cents(s.statementBalance)).toBe(cents(s.previousStatementBalance) + sumCents(inCycle));
      expect(cents(s.postedSinceStatement)).toBe(sumCents(since));
      expect(cents(s.pendingTotal)).toBe(sumCents(pending));
    });

    if (preset.utilization !== null) {
      const target = preset.utilization;
      it(`utilization is ${target * 100}% to the cent`, () => {
        const limitCents = cents(limit);
        expect(cents(s.creditLimit)).toBe(limitCents);
        expect(cents(s.balance)).toBe(Math.round(limitCents * target));
        // Off by at most the half cent lost rounding the balance to the cent.
        expect(Math.abs(s.balance - target * s.creditLimit)).toBeLessThanOrEqual(0.005 + 1e-9);
        // What the utilization bar shows.
        expect(((s.balance / s.creditLimit) * 100).toFixed(1)).toBe((target * 100).toFixed(1));
        expect(s.utilization.toFixed(1)).toBe((target * 100).toFixed(1));
      });
    } else {
      it("keeps the sample statement whatever the credit line", () => {
        expect(s.balance).toBe(4268.5);
        expect(s.utilization).toBeCloseTo((4268.5 / cents(limit)) * 10000, 9);
      });
    }

    it("minimum due is the greater of $40 or 1% of the statement, capped at the statement", () => {
      const statement = cents(s.statementBalance);
      const expected = Math.min(statement, Math.max(4000, Math.round(statement * 0.01)));
      expect(cents(s.minDue)).toBe(expected);
      expect(s.minDue).toBeLessThanOrEqual(s.statementBalance);
    });

    it("payment due and remaining statement balance are the statement (nothing paid since the close)", () => {
      expect(payments.every((t) => t.isoDate <= CYCLE.close)).toBe(true);
      expect(s.paymentDue).toBe(s.statementBalance);
      expect(s.remainingStatementBalance).toBe(s.statementBalance);
    });

    it("cashback is 1.5% of each charge; this cycle's total counts only charges posted since the close", () => {
      for (const t of charges) {
        expect(cents(t.rewardsEarned ?? 0)).toBe(Math.round(cents(t.amount) * CASHBACK_RATE));
      }
      for (const t of [...payments, ...s.activity.filter((a) => a.type === "invest")]) {
        expect(t.rewardsEarned).toBeUndefined();
      }
      const postedSince = charges.filter((t) => t.status === "posted" && t.isoDate > CYCLE.close);
      expect(cents(s.rewardsValue)).toBe(postedSince.reduce((sum, t) => sum + cents(t.rewardsEarned ?? 0), 0));
    });

    it("pays the previous statement in full in this cycle", () => {
      expect(payments).toHaveLength(s.previousStatementBalance > 0 ? 1 : 0);
      for (const p of payments) {
        expect(cents(p.amount)).toBe(-cents(s.previousStatementBalance));
        expect(p.isoDate).toBe(CYCLE.previousPaid);
        expect(p.status).toBe("posted");
      }
      expect(s.previousStatementDate).toBe("Dec 26, 2025");
    });

    it("dates are coherent with the activity", () => {
      expect(CYCLE.previousClose < CYCLE.previousPaid && CYCLE.previousPaid <= CYCLE.close).toBe(true);
      expect(CYCLE.close < CYCLE.asOf).toBe(true);
      for (const t of s.activity) {
        expect(t.isoDate > CYCLE.previousClose).toBe(true);
        expect(t.isoDate <= CYCLE.asOf).toBe(true);
        expect(t.date).toBe(formatShortDate(t.isoDate));
      }
      expect(s.statementDate).toBe("Jan 26, 2026");
      expect(s.paymentDueDate).toBe("Feb 20");
      expect(s.nextClosingDate).toBe("Feb 26, 2026");
      // Due after the close and before the next close.
      const due = addDays(CYCLE.close, 25);
      const nextClose = addMonths(CYCLE.close, 1);
      expect(CYCLE.close < due && due < nextClose).toBe(true);
      expect(formatShortDate(due)).toBe(s.paymentDueDate);
      expect(formatLongDate(nextClose)).toBe(s.nextClosingDate);
    });

    it("every amount is whole cents; charges are positive", () => {
      for (const value of [
        s.balance,
        s.statementBalance,
        s.postedSinceStatement,
        s.pendingTotal,
        s.minDue,
        s.rewardsValue,
        s.previousStatementBalance,
      ]) {
        expect(isCents(value)).toBe(true);
        expect(value).toBeGreaterThanOrEqual(0);
      }
      for (const t of s.activity) expect(isCents(t.amount)).toBe(true);
      for (const t of charges) expect(t.amount).toBeGreaterThan(0);
    });

    it("lists pending first, then newest first, with unique ids", () => {
      const firstPosted = s.activity.findIndex((t) => t.status === "posted");
      expect(s.activity.slice(firstPosted).every((t) => t.status === "posted")).toBe(true);
      const posted = s.activity.slice(firstPosted);
      for (let i = 1; i < posted.length; i++) {
        expect(posted[i - 1].isoDate >= posted[i].isoDate).toBe(true);
      }
      expect(new Set(s.activity.map((t) => t.id)).size).toBe(s.activity.length);
    });
  });
});

describe("the sample statement", () => {
  const s = buildCardScenario("sample", 21517.67);

  it("shows the figures the sample data has always shown", () => {
    expect(s.balance).toBe(4268.5);
    expect(s.previousStatementBalance).toBe(2500);
    expect(s.statementBalance).toBe(1250);
    expect(s.postedSinceStatement).toBe(1176.5);
    expect(s.pendingTotal).toBe(1842);
    expect(s.minDue).toBe(40);
    // Cashback this cycle: Four Seasons ($13.38) and The Capital Grille ($4.27),
    // the two charges posted since the Jan 26 close.
    expect(s.rewardsValue).toBe(17.65);
    expect(s.utilization.toFixed(1)).toBe("19.8");
    expect(s.activity.map((t) => [t.id, t.date, t.amount, t.status])).toEqual([
      ["t5", "Jan 24", 1842, "pending"],
      ["t1", "Jan 28", 284.5, "posted"],
      ["t2", "Jan 27", 892, "posted"],
      ["t4", "Jan 25", 1250, "posted"],
      ["t6", "Jan 23", -5000, "posted"],
      ["t7", "Jan 22", -2500, "posted"],
    ]);
  });
});

describe("a preset across credit lines", () => {
  it("re-hits its target when the credit line moves (linking a brokerage)", () => {
    const before = buildCardScenario("near-limit", 21517.67);
    const after = buildCardScenario("near-limit", 38677.78);
    expect(before.balance).toBe(19365.9);
    expect(after.balance).toBe(34810);
    expect(before.utilization.toFixed(1)).toBe("90.0");
    expect(after.utilization.toFixed(1)).toBe("90.0");
  });

  it("uses more merchants for a larger balance rather than one outsized charge", () => {
    const small = buildCardScenario("low", 21517.67);
    const large = buildCardScenario("near-limit", 60458.01);
    expect(cardOnly(large).length).toBeGreaterThan(cardOnly(small).length);
  });

  it("keeps every charge an ordinary size on the sample data's credit lines", () => {
    // One, two and three brokerages linked (v1 data): the largest single
    // charge stays under $3,000 with one brokerage, and under $6,000 (the
    // business-class fare) even at Near limit with all three.
    for (const [limit, cap] of [[21517.67, 3000], [38677.78, 6000], [60458.01, 6000]]) {
      for (const p of CARD_PRESETS) {
        const biggest = Math.max(...cardOnly(buildCardScenario(p.id, limit)).map((t) => t.amount));
        expect(biggest).toBeLessThan(cap);
      }
    }
  });

  it("a higher preset is the sample's own charges plus more everyday spending", () => {
    const amountOf = (s: CardScenario, name: string) =>
      cardOnly(s).find((t) => t.description === name)?.amount;
    for (const id of ["high", "near-limit"] as const) {
      const s = buildCardScenario(id, 21517.67);
      expect(amountOf(s, "Hermès")).toBe(1250);
      expect(amountOf(s, "Four Seasons Hotel")).toBe(892);
      expect(amountOf(s, "The Capital Grille")).toBe(284.5);
      expect(amountOf(s, "Delta Air Lines")).toBe(1842);
    }
  });
});

describe("no brokerage connected", () => {
  it("is a clean slate: no balance, statement, activity or cashback", () => {
    const s = emptyCardScenario(1500);
    expect(s.creditLimit).toBe(1500);
    expect(s.balance).toBe(0);
    expect(s.statementBalance).toBe(0);
    expect(s.minDue).toBe(0);
    expect(s.rewardsValue).toBe(0);
    expect(s.activity).toEqual([]);
  });

  it("a zero credit line gives a zero balance on every target preset", () => {
    for (const p of CARD_PRESETS.filter((x) => x.utilization !== null)) {
      const s = buildCardScenario(p.id, 0);
      expect(s.balance).toBe(0);
      expect(s.minDue).toBe(0);
      expect(s.utilization).toBe(0);
      expect(cardOnly(s)).toEqual([]);
    }
  });
});

describe("credit limit history", () => {
  describe.each(CREDIT_LIMITS)("on a $%d credit line", (limit) => {
    const history = buildLimitHistory(limit, 0.6);

    it("ends at the current credit line", () => {
      expect(cents(history[0].newLimit)).toBe(cents(limit));
    });

    it("each change leads from the limit before it, newest first", () => {
      for (let i = 0; i < history.length - 1; i++) {
        const entry = history[i];
        const before = history[i + 1];
        const sign = entry.direction === "up" ? 1 : -1;
        expect(cents(entry.newLimit)).toBe(cents(before.newLimit) + sign * cents(entry.amount));
        expect(entry.isoDate > before.isoDate).toBe(true);
        expect(entry.date).toBe(formatShortDate(entry.isoDate));
        expect(isCents(entry.amount) && Number.isInteger(entry.amount)).toBe(true);
      }
      const initial = history[history.length - 1];
      expect(initial.direction).toBe("initial");
      expect(initial.newLimit).toBeGreaterThan(0);
    });
  });

  it("states the portfolio gain behind the latest raise (raise ÷ LTV)", () => {
    const [raise] = buildLimitHistory(21517.67, 0.6);
    expect(raise.amount).toBe(1890);
    expect(raise.reason).toBe("Portfolio value +$3,200 over 30 days");
    expect(buildLimitHistory(21517.67, 0)[0].reason).toBe("Portfolio value rose over 30 days");
  });

  it("is empty with no credit line", () => {
    expect(buildLimitHistory(0, 0.6)).toEqual([]);
  });
});

describe("fillAmounts", () => {
  const kinds: [number, SlotKind][] = [
    [125000, "flexible"], // A
    [2299, "fixed"], // B, a subscription
    [18642, "flexible"], // C
    [148640, "large"], // D
    [124000, "large"], // E
  ];
  const slots: MerchantSlot[] = kinds.map(([typicalCents, kind], i) => ({
    id: `x${i}`,
    description: "Merchant",
    category: "Shopping",
    isoDate: "2026-01-20",
    typicalCents,
    kind,
  }));
  const listTotal = kinds.reduce((s, [c]) => s + c, 0);

  it("fills in order, up to each typical amount", () => {
    expect(fillAmounts(96830, slots)).toEqual([96830, 0, 0, 0, 0]);
    // A leftover under $20 joins the charge before it.
    expect(fillAmounts(126500, slots)).toEqual([126500, 0, 0, 0, 0]);
    // A set price is used whole...
    expect(fillAmounts(130000, slots)).toEqual([125000, 2299, 2701, 0, 0]);
    // ...or skipped when it would leave a leftover under $20.
    expect(fillAmounts(128000, slots)).toEqual([125000, 0, 3000, 0, 0]);
    expect(fillAmounts(400000, slots)).toEqual([125000, 2299, 18642, 148640, 105419]);
  });

  it("past the list's total, spreads the extra over the large purchases only", () => {
    const amounts = fillAmounts(listTotal * 2, slots);
    expect(amounts.slice(0, 3)).toEqual([125000, 2299, 18642]);
    expect(amounts[3]).toBeGreaterThan(148640 * 2);
    expect(amounts[4]).toBeGreaterThan(124000 * 2);
  });

  it("always adds up; set prices stay whole; no other charge is under $20", () => {
    for (let total = 0; total <= 900000; total += 1237) {
      const amounts = fillAmounts(total, slots);
      expect(amounts.reduce((a, b) => a + b, 0)).toBe(total);
      expect([0, 2299]).toContain(amounts[1]);
      for (const [i, a] of amounts.entries()) {
        if (kinds[i][1] !== "fixed" && a > 0 && total >= 2000) expect(a).toBeGreaterThanOrEqual(2000);
      }
    }
  });
});

describe("splitCents", () => {
  it("splits a total by weight and adds back to it exactly", () => {
    expect(splitCents(100, [1, 1, 1])).toEqual([34, 33, 33]);
    expect(splitCents(1, [5, 3])).toEqual([1, 0]);
    for (const total of [0, 1, 99, 215177, 5441221]) {
      const parts = splitCents(total, [125000, 68500, 234000, 786000]);
      expect(parts.reduce((a, b) => a + b, 0)).toBe(total);
    }
  });
});
