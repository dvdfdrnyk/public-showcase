import { describe, it, expect } from "vitest";
import {
  DEAL_STATUSES,
  dashboardSummary,
  deals,
  dealProcessing,
  merchantProfile,
  matches,
  offers,
  lenders,
  settings,
  type DealStatus,
} from "./seedData";

// Verifies the D-01 FE seed file mirrors live shapes for the data-bearing parts of all 10
// screens, that every deal status chip is represented, and that the May reconciliation
// variance is exactly -1250.00 (design-prompt screen 4 / SPEC selling-state (a)).

describe("seedData", () => {
  it("exports a seed object for every data-bearing screen part", () => {
    expect(dashboardSummary).toBeDefined();
    expect(deals).toBeDefined();
    expect(dealProcessing).toBeDefined();
    expect(merchantProfile).toBeDefined();
    expect(matches).toBeDefined();
    expect(offers).toBeDefined();
    expect(lenders).toBeDefined();
    expect(settings).toBeDefined();
  });

  it("covers all 7 deal status chips in the deal list", () => {
    const present = new Set<DealStatus>(deals.map((d) => d.status));
    for (const status of DEAL_STATUSES) {
      expect(present.has(status)).toBe(true);
    }
    expect(DEAL_STATUSES).toHaveLength(7);
  });

  it("has 12 deal rows", () => {
    expect(deals).toHaveLength(12);
  });

  it("renders the May reconciliation variance as -1250.00", () => {
    const may = dealProcessing.recon.find((m) => m.month === "May");
    expect(may).toBeDefined();
    expect(may?.variance).toBe(-1250.0);
    expect(may?.passed).toBe(false);
    expect(may?.computedClosing).toBe(39868.07);
    expect(may?.statedClosing).toBe(41118.07);
  });

  it("passes March and April reconciliation", () => {
    const passing = dealProcessing.recon.filter((m) => m.passed).map((m) => m.month);
    expect(passing).toEqual(["March", "April"]);
  });

  it("dashboard headline stats match the design prompt", () => {
    expect(dashboardSummary.activeDeals).toBe(24);
    expect(dashboardSummary.needsReview).toBe(6);
    expect(dashboardSummary.sentThisWeek).toBe(31);
    expect(dashboardSummary.placementRate).toBe(0.38);
    expect(dashboardSummary.activityFeed).toHaveLength(8);
  });

  it("ranks 3 qualified matches at fit 92/87/81 with 3 disqualified", () => {
    expect(matches.qualified.map((q) => q.fitScore)).toEqual([92, 87, 81]);
    expect(matches.disqualified).toHaveLength(3);
    // The plain-English disqualification reasons (selling-state (c)): a differentiated split
    // across restricted-state, FICO floor, and restricted-industry knockouts.
    expect(matches.disqualified.map((d) => d.reason)).toContain("FICO below 700 floor");
    // Each disqualified row carries the per-criterion actual-vs-required breakdown with a failing axis.
    expect(matches.disqualified.every((d) => (d.perCriterion ?? []).some((c) => !c.pass))).toBe(true);
    // One qualified lender is locked by the duplicate-submission guard (selling-state (d)).
    const locked = matches.qualified.filter((q) => q.locked);
    expect(locked).toHaveLength(1);
    expect(locked[0].locked?.unlockDate).toBe("6/21");
  });

  it("compares 3 offers side by side (selling-state (e))", () => {
    expect(offers.offers).toHaveLength(3);
    expect(offers.offers.map((o) => o.amount)).toEqual([45000, 50000, 40000]);
    expect(offers.offers.map((o) => o.factorRate)).toEqual([1.32, 1.28, 1.35]);
    expect(offers.offers.map((o) => o.termMonths)).toEqual([8, 10, 6]);
  });

  it("lists 8 fictional lenders and a structured criteria set", () => {
    expect(lenders.lenders).toHaveLength(8);
    expect(lenders.criteria.minMonthlyRevenue).toBeGreaterThan(0);
    expect(lenders.criteria.advanceRange).toHaveLength(2);
  });

  it("exposes a how-calculated input layer on every headline scrub metric (req 8/13)", () => {
    for (const metric of [
      merchantProfile.trueMonthlyRevenueAvg,
      merchantProfile.averageDailyBalance,
      merchantProfile.negativeDays,
      merchantProfile.nsfCount,
      merchantProfile.depositsPerMonth,
    ]) {
      expect(metric.howCalculated.inputs.length).toBeGreaterThan(0);
    }
  });

  it("gates auto-send behind the Desk tier and shows plan usage 142 of 200", () => {
    expect(settings.autoSend.enabled).toBe(false);
    expect(settings.autoSend.gatedTier).toBe("Desk");
    expect(settings.plan.dealsUsed).toBe(142);
    expect(settings.plan.dealsLimit).toBe(200);
  });
});
