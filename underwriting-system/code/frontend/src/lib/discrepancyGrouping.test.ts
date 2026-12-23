import { describe, it, expect } from "vitest";
import type { Discrepancy } from "@/seed/seedData";
import {
  groupDiscrepancies,
  summarizeOpenBySeverity,
  type Severity,
} from "./discrepancyGrouping";

let seq = 0;
function d(
  check: string,
  severity: Severity,
  status: Discrepancy["status"] = "open",
  detail = `${check} detail`,
): Discrepancy {
  return {
    id: `d${seq++}`,
    kind: check === "benford_deviation" ? "statistical" : "consistency",
    check,
    detail,
    status,
    severity,
    compared: null,
    similarityPercent: null,
  };
}

describe("groupDiscrepancies", () => {
  it("collapses repeated occurrences of the same check into one group with a count", () => {
    const groups = groupDiscrepancies([
      d("ein", "warning"),
      d("ein", "warning"),
      d("ein", "warning"),
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0].check).toBe("ein");
    expect(groups[0].items).toHaveLength(3);
    expect(groups[0].openCount).toBe(3);
  });

  it("ranks most-severe first: error before warning before info", () => {
    const groups = groupDiscrepancies([
      d("template_reuse", "info"),
      d("holder_name", "warning"),
      d("bank_account", "error"),
    ]);
    expect(groups.map((g) => g.check)).toEqual(["bank_account", "holder_name", "template_reuse"]);
  });

  it("breaks severity ties by open count (higher first)", () => {
    const groups = groupDiscrepancies([
      d("ein", "warning"),
      d("address", "warning"),
      d("address", "warning"),
    ]);
    // both warning; address has 2 open, ein has 1 -> address first
    expect(groups.map((g) => g.check)).toEqual(["address", "ein"]);
  });

  it("counts only open items in openCount but keeps all items", () => {
    const groups = groupDiscrepancies([
      d("ein", "warning", "open"),
      d("ein", "warning", "approved"),
      d("ein", "warning", "disqualified"),
    ]);
    expect(groups[0].items).toHaveLength(3);
    expect(groups[0].openCount).toBe(1);
  });

  it("takes the most severe severity present in a group", () => {
    const groups = groupDiscrepancies([d("ein", "info"), d("ein", "error")]);
    expect(groups[0].severity).toBe("error");
  });

  it("falls back to grouping by detail when check is empty (live API omits check)", () => {
    const mk = (detail: string): Discrepancy => ({
      id: `x${seq++}`,
      kind: "consistency",
      check: "", // live API returns no check
      detail,
      status: "open",
      severity: "warning",
      compared: null,
      similarityPercent: null,
    });
    const groups = groupDiscrepancies([
      mk("EIN mismatch"),
      mk("EIN mismatch"),
      mk("Bank account mismatch"),
    ]);
    expect(groups).toHaveLength(2);
    expect(groups.find((g) => g.check === "EIN mismatch")?.items).toHaveLength(2);
  });
});

describe("summarizeOpenBySeverity", () => {
  it("counts only open discrepancies, bucketed by severity", () => {
    const summary = summarizeOpenBySeverity([
      d("a", "error", "open"),
      d("b", "warning", "open"),
      d("c", "warning", "open"),
      d("d", "info", "open"),
      d("e", "warning", "approved"), // resolved -> not counted
    ]);
    expect(summary).toEqual({ error: 1, warning: 2, info: 1 });
  });
});
