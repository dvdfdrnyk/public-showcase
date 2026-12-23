import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

import {
  CRITERIA_FIELD_LABELS,
  POSITION_APPETITE_OPTIONS,
  collectCriteriaInput,
  industryValuesToNaics,
  positionAppetiteToNumber,
  stateValuesToCodes,
} from "@/components/lender-criteria-fields";
import type { LenderCriteria, LenderRow } from "@/seed/seedData";

/*
  LenderCriteriaEditor — Stream D: per-lender criteria READ overlay + WRITE collection/mapping.

  The pure FE->engine mapping (collectCriteriaInput and friends) is unit-tested directly. The
  position-appetite round-trip is proven two ways: the option labels equal what the api read-mapper
  emits, and an overlaid criteria value re-selects in the rendered dropdown. The Save path is driven
  live (admin + live mode mocked) to prove fields in COLLAPSED sections are still collected (seeded).
*/

// Editor render/save deps: force admin + live mode, and capture the criteria PUT.
const { saveLenderCriteria, createLender } = vi.hoisted(() => ({
  saveLenderCriteria: vi.fn(),
  createLender: vi.fn(),
}));
vi.mock("@/lib/role", () => ({ useCurrentRole: () => "admin" }));
vi.mock("@/lib/dataSource", () => ({ isLiveMode: () => true }));
vi.mock("@/lib/api", () => ({ saveLenderCriteria, createLender }));

beforeEach(() => {
  vi.clearAllMocks();
});

// Imported AFTER the mocks so the editor binds the mocked deps.
import { LenderCriteriaEditor } from "@/components/LenderCriteriaEditor";

const L = CRITERIA_FIELD_LABELS;

describe("position-appetite round-trip", () => {
  it("the dropdown options equal the strings the api read-mapper (toCriteriaView) emits", () => {
    // toCriteriaView maps engine 1|2|3 -> "1st" | "1st to 2nd" | "1st to 3rd". The editor dropdown
    // must offer exactly those so a read value re-selects and a write maps back cleanly.
    expect([...POSITION_APPETITE_OPTIONS]).toEqual(["1st", "1st to 2nd", "1st to 3rd"]);
  });

  it("maps each label back to the engine 1 | 2 | 3 (blank/unknown -> 1)", () => {
    expect(positionAppetiteToNumber("1st")).toBe(1);
    expect(positionAppetiteToNumber("1st to 2nd")).toBe(2);
    expect(positionAppetiteToNumber("1st to 3rd")).toBe(3);
    expect(positionAppetiteToNumber("")).toBe(1);
    expect(positionAppetiteToNumber(undefined)).toBe(1);
  });
});

describe("state + industry value mapping", () => {
  it("extracts bare USPS codes from the picker's Name (CODE) labels, and passes bare codes through", () => {
    expect(stateValuesToCodes(["California (CA)", "Utah (UT)"])).toEqual(["CA", "UT"]);
    expect(stateValuesToCodes(["CA"])).toEqual(["CA"]);
    expect(stateValuesToCodes(undefined)).toEqual([]);
  });

  it("maps industry names to clean NAICS codes and passes bare NAICS codes through", () => {
    // A single-code industry, a multi-code industry, and an already-a-code entry.
    expect(industryValuesToNaics(["Firearms and Ammunition Dealers, Gun Ranges"])).toEqual(["459110"]);
    expect(industryValuesToNaics(["Cryptocurrency Exchanges, Mining, ATM Operators"])).toEqual([
      "523160",
      "518210",
    ]);
    expect(industryValuesToNaics(["522298"])).toEqual(["522298"]);
    // An "intake flag" entry carries no clean NAICS code, so it is dropped (keeps the save valid).
    expect(industryValuesToNaics(["Holding Companies With No Operating Revenue"])).toEqual([]);
  });
});

describe("collectCriteriaInput", () => {
  it("assembles the engine LenderCriteriaInput from the collected field values", () => {
    const collected = new Map<string, unknown>([
      [L.minMonthlyRevenue, "50,000"],
      [L.minTimeInBusinessMonths, "12"],
      [L.ficoFloor, "600"],
      [L.restrictedIndustries, ["522298"]],
      [L.restrictedStates, ["California (CA)"]],
      [L.positionAppetite, "1st to 2nd"],
      [L.maxNegativeDays, "4"],
      [L.nsfTolerance, "2"],
      [L.advanceSizeMin, "25,000"],
      [L.advanceSizeMax, "250,000"],
      [L.minAverageDailyBalance, "25,000"],
    ]);

    const input = collectCriteriaInput(collected, { maxExistingPositions: 3 });

    expect(input).toEqual({
      minMonthlyRevenue: 50000,
      minTimeInBusinessMonths: 12,
      ficoFloor: 600,
      restrictedIndustries: ["522298"],
      restrictedStates: ["CA"],
      maxExistingPositions: 3, // no widget -> preserved from the read criteria
      positionAppetite: 2, // "1st to 2nd" -> 2
      maxNegativeDays: 4,
      nsfTolerance: 2,
      advanceSizeMin: 25000, // FE advanceRange[0]
      advanceSizeMax: 250000, // FE advanceRange[1]
      minAverageDailyBalance: 25000,
      advanceMultiple: 1.0, // no widget / not on FE read shape -> default
    });
    // requiredPackageContents is optional and was not selected -> omitted from the payload.
    expect(input.requiredPackageContents).toBeUndefined();
  });

  it("defaults maxExistingPositions to 0 for a new lender and includes selected package contents", () => {
    const collected = new Map<string, unknown>([
      [L.positionAppetite, "1st"],
      [L.requiredPackageContents, ["Signed application", "3 months bank statements"]],
    ]);
    const input = collectCriteriaInput(collected, null);
    expect(input.maxExistingPositions).toBe(0);
    expect(input.positionAppetite).toBe(1);
    expect(input.requiredPackageContents).toEqual([
      "Signed application",
      "3 months bank statements",
    ]);
    // Unset numeric fields fall back to 0 (0 = no requirement).
    expect(input.minMonthlyRevenue).toBe(0);
    expect(input.advanceMultiple).toBe(1.0);
  });
});

describe("LenderCriteriaEditor (edit mode)", () => {
  const lender: LenderRow = {
    id: "l1",
    name: "Test Lender",
    status: "active",
    criteriaVersion: 2,
    lastUpdated: "5/29",
  };
  const criteria: LenderCriteria = {
    lenderId: "l1",
    minMonthlyRevenue: 50000,
    minTimeInBusinessMonths: 12,
    ficoFloor: 600,
    restrictedIndustries: [],
    restrictedStates: [],
    maxExistingPositions: 3,
    positionAppetite: "1st to 2nd",
    maxNegativeDays: 4,
    nsfTolerance: 2,
    advanceRange: [25000, 250000],
    minAverageDailyBalance: 25000,
  };

  function renderEditor() {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <LenderCriteriaEditor mode="edit" lender={lender} criteria={criteria} />
        </MemoryRouter>
      </QueryClientProvider>,
    );
  }

  it("labels Save with the next version and re-selects the overlaid position appetite", () => {
    renderEditor();
    // The Save button names the next version (current 2 -> 3).
    expect(screen.getByRole("button", { name: "Save as version 3" })).toBeInTheDocument();
    // Expand the Positions and stacking section to reveal the Position appetite dropdown.
    fireEvent.click(screen.getByText("Positions and stacking"));
    // The overlaid value re-selects because the option label matches the read string (round-trip).
    expect(screen.getByDisplayValue("1st to 2nd")).toBeInTheDocument();
  });

  it("collects fields from COLLAPSED sections on Save (seeded) and PUTs the mapped input", async () => {
    saveLenderCriteria.mockResolvedValue({ version: 3, effectiveAt: "2026-07-08T00:00:00Z" });
    renderEditor();
    // Save WITHOUT expanding any section. minMonthlyRevenue / advance sizing / position appetite all
    // live in collapsed sections, so a correct payload proves the collector was seeded at mount.
    fireEvent.click(screen.getByRole("button", { name: "Save as version 3" }));
    await waitFor(() => expect(saveLenderCriteria).toHaveBeenCalledTimes(1));
    const [id, body] = saveLenderCriteria.mock.calls[0] as [string, { criteria: Record<string, unknown> }];
    expect(id).toBe("l1");
    expect(body.criteria.minMonthlyRevenue).toBe(50000); // collapsed "Revenue and deposits" section
    expect(body.criteria.positionAppetite).toBe(2); // collapsed "Positions and stacking" section
    expect(body.criteria.advanceSizeMax).toBe(250000); // collapsed "Deal parameters" section
    expect(body.criteria.maxExistingPositions).toBe(3); // preserved (no widget)
    expect(body.criteria.advanceMultiple).toBe(1.0);
  });
});

describe("LenderCriteriaEditor (new mode)", () => {
  function renderNew() {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <LenderCriteriaEditor mode="new" />
        </MemoryRouter>
      </QueryClientProvider>,
    );
  }

  it("creates the lender then persists its first criteria version on Save", async () => {
    createLender.mockResolvedValue({ id: "new-lender-1" });
    saveLenderCriteria.mockResolvedValue({ version: 1, effectiveAt: "2026-07-09T00:00:00Z" });
    const { container } = renderNew();

    // The lender-name field is required; fill it so the save is not blocked by validation.
    const nameInput = container.querySelector('input[name="lender-name"]') as HTMLInputElement;
    fireEvent.change(nameInput, { target: { value: "Kestrel Ridge Capital" } });

    fireEvent.click(screen.getByRole("button", { name: "Save lender" }));

    // Create first, then attach the first criteria version to the NEW lender's id.
    await waitFor(() => expect(createLender).toHaveBeenCalledTimes(1));
    expect(createLender).toHaveBeenCalledWith({ name: "Kestrel Ridge Capital", status: "active" });
    await waitFor(() => expect(saveLenderCriteria).toHaveBeenCalledTimes(1));
    const [id, body] = saveLenderCriteria.mock.calls[0] as [string, { criteria: Record<string, unknown> }];
    expect(id).toBe("new-lender-1");
    expect(body.criteria.advanceMultiple).toBe(1.0);
  });
});
