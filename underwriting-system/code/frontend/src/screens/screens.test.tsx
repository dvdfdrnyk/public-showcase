import { describe, it, expect } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Routes, Route, useLocation } from "react-router-dom";
import { TooltipProvider } from "@/components/ui/tooltip";
import { SelectedDealProvider } from "@/lib/selectedDeal";

import Dashboard from "@/screens/Dashboard";
import Deals from "@/screens/Deals";
import DealProcessing from "@/screens/DealProcessing";
import MerchantProfile from "@/screens/MerchantProfile";
import NewDeal from "@/screens/NewDeal";
import ReviewSend from "@/screens/ReviewSend";
import Settings from "@/screens/Settings";

// screens.test.tsx (Plan 10-15) — seed-mode render assertions for the data screens. The test
// runner has VITE_SUS_DATA_SOURCE unset, so useDataSource serves the seed file synchronously
// (D-01 default). These assert the five selling-state anchors + the explanation layer (req 13)
// render in seed mode. Visual pixel-fidelity is the human checkpoint (Task 4), not asserted here.

function renderScreen(ui: React.ReactElement) {
  // A fresh QueryClient per render so seed mode never shares state across cases.
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <TooltipProvider>
        <MemoryRouter>
          <SelectedDealProvider>{ui}</SelectedDealProvider>
        </MemoryRouter>
      </TooltipProvider>
    </QueryClientProvider>,
  );
}

describe("Dashboard (screen 1)", () => {
  it("renders the four headline stats from the seed", () => {
    renderScreen(<Dashboard />);
    expect(screen.getByText("Active deals")).toBeInTheDocument();
    expect(screen.getByText("Placement rate")).toBeInTheDocument();
    // placement rate 0.38 -> 38%
    expect(screen.getByText("38%")).toBeInTheDocument();
  });
});

describe("Deals (screen 2)", () => {
  it("renders the deal table with status chips for the seed rows", () => {
    renderScreen(<Deals />);
    expect(screen.getByText("Northgate Provisions LLC")).toBeInTheDocument();
    // the seven-status chip map: at least the Funded + Declined + Flagged labels appear.
    expect(screen.getAllByText("Funded").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Declined").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Flagged").length).toBeGreaterThan(0);
  });

  it("navigates to the merchant profile when a deal row is clicked (deal not already open)", () => {
    // A location probe under the same providers so we can assert the row click routes.
    function LocationProbe() {
      const loc = useLocation();
      return <div data-testid="path">{loc.pathname}</div>;
    }
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <TooltipProvider>
          <MemoryRouter initialEntries={["/deals"]}>
            <SelectedDealProvider>
              <Routes>
                <Route path="/deals" element={<Deals />} />
                <Route path="/deals/:dealId/profile" element={<LocationProbe />} />
              </Routes>
            </SelectedDealProvider>
          </MemoryRouter>
        </TooltipProvider>
      </QueryClientProvider>,
    );
    // Each row is a button labeled "Open <legalName>" (keyboard accessible).
    fireEvent.click(screen.getByRole("button", { name: "Open Northgate Provisions LLC" }));
    // The seed Northgate deal is d01; opening a deal that is NOT already in the tab strip now lands
    // on the Merchant profile (the natural place to start reviewing a merchant), not Underwriting.
    expect(screen.getByTestId("path").textContent).toBe("/deals/d01/profile");
  });
});

describe("DealProcessing (screen 4)", () => {
  it("renders the May reconciliation FAILURE with the -1,250.00 variance (selling state a)", () => {
    renderScreen(<DealProcessing />);
    expect(screen.getByText("May")).toBeInTheDocument();
    // the variance figure renders in the recon math.
    expect(screen.getByText(/variance/i)).toBeInTheDocument();
    expect(screen.getByText(/-1,250\.00/)).toBeInTheDocument();
    // a Fail chip is present for the failing month.
    expect(screen.getAllByText("Fail").length).toBeGreaterThan(0);
  });

  it("renders the fraud-flag panel in the Warning register (selling state b)", () => {
    renderScreen(<DealProcessing />);
    // The design surfaces the parse fraud flag under the "Fraud signal" label (screens-deal.jsx).
    expect(screen.getByText("Fraud signal")).toBeInTheDocument();
    expect(screen.getByText(/PDF metadata/i)).toBeInTheDocument();
  });

  it("renders the 5 headline scrub metrics with a how-calculated InfoTip on each (design port)", () => {
    renderScreen(<DealProcessing />);
    // The 5 metric cards now live on Underwriting (design ProcessingScreen), each bound to the
    // scrub MerchantProfile with an InfoTip carrying its how-calculated note.
    expect(screen.getByText("True monthly revenue")).toBeInTheDocument();
    expect(screen.getByText("Average daily balance")).toBeInTheDocument();
    expect(screen.getByText("Negative days")).toBeInTheDocument();
    expect(screen.getByText("NSF count")).toBeInTheDocument();
    expect(screen.getByText("Deposits per month")).toBeInTheDocument();
    // Each card carries the "How this is calculated" InfoTip affordance (req 13 survives the port).
    const tips = screen.getAllByLabelText("How this is calculated");
    expect(tips.length).toBeGreaterThanOrEqual(5);
    // The detected-positions table from the scrub profile.
    expect(screen.getByText("Detected positions")).toBeInTheDocument();
    expect(screen.getByText("Larkmoor Capital Funding")).toBeInTheDocument();
  });
});

describe("MerchantProfile (screen 5)", () => {
  it("renders the editable business + owners record bound to the seed record", () => {
    renderScreen(<MerchantProfile />);
    // The editable record has two cards: Business owners + Business.
    expect(screen.getByText("Business owners")).toBeInTheDocument();
    expect(screen.getByText("Business")).toBeInTheDocument();
    // The business identity binds to the seed record as editable input VALUES (not static text).
    expect(screen.getByDisplayValue("Northgate Provisions LLC")).toBeInTheDocument();
    expect(screen.getByDisplayValue("47-2918363")).toBeInTheDocument();
    // The seed deal carries two owners, each editable; the first owner's name binds.
    expect(screen.getByText("Owner 1")).toBeInTheDocument();
    expect(screen.getByText("Owner 2")).toBeInTheDocument();
    expect(screen.getByDisplayValue("Alvaro")).toBeInTheDocument();
    // Save affordance + add-owner control are present.
    expect(screen.getByRole("button", { name: "Save changes" })).toBeInTheDocument();
    expect(screen.getByText("+ Add owner")).toBeInTheDocument();
  });

  it("shows the sensitive identity fields as read-only and not stored (Phase 11 PII)", () => {
    renderScreen(<MerchantProfile />);
    // SSN / date of birth / home address are surfaced but read-only + empty (parser-sourced). The
    // seed deal has two owners, so each label appears once per owner block.
    expect(screen.getAllByText("SSN").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Date of birth").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Home address").length).toBeGreaterThan(0);
    // The empty sensitive fields read "Not on file"; the prior "Net new endpoint" banner is gone.
    expect(screen.getAllByText("Not on file").length).toBeGreaterThan(0);
    expect(screen.queryByText("Net new")).not.toBeInTheDocument();
  });

  it("adds and removes an owner block", () => {
    renderScreen(<MerchantProfile />);
    expect(screen.getByText("Owner 2")).toBeInTheDocument();
    expect(screen.queryByText("Owner 3")).not.toBeInTheDocument();
    fireEvent.click(screen.getByText("+ Add owner"));
    expect(screen.getByText("Owner 3")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Remove owner 3" }));
    expect(screen.queryByText("Owner 3")).not.toBeInTheDocument();
  });

  it("blocks save and reveals the error when a field is invalid (input validation)", () => {
    renderScreen(<MerchantProfile />);
    // Break the EIN, then attempt to save: the save is blocked and every error is revealed.
    const ein = screen.getByDisplayValue("47-2918363");
    fireEvent.change(ein, { target: { value: "12" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(screen.getByText("Fix the highlighted fields before saving.")).toBeInTheDocument();
    expect(screen.getByText("EIN must be 9 digits (NN-NNNNNNN).")).toBeInTheDocument();
  });

  it("clears the validation summary once the corrected field becomes valid", () => {
    renderScreen(<MerchantProfile />);
    // Break the EIN and attempt to save — the summary appears.
    fireEvent.change(screen.getByDisplayValue("47-2918363"), { target: { value: "12" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(screen.getByText("Fix the highlighted fields before saving.")).toBeInTheDocument();
    // Correct the EIN — the stale summary must clear without another save attempt.
    fireEvent.change(screen.getByDisplayValue("12"), { target: { value: "47-2918363" } });
    expect(
      screen.queryByText("Fix the highlighted fields before saving."),
    ).not.toBeInTheDocument();
  });
});

describe("NewDeal (screen 3)", () => {
  it("renders the intake form with the shared validated fields (no runtime crash)", () => {
    renderScreen(<NewDeal />);
    expect(screen.getByText("New Deal")).toBeInTheDocument();
    expect(screen.getByText("Business")).toBeInTheDocument();
    // Owner block (shared fields) + business block (shared validated fields) both render.
    expect(screen.getAllByText("First name").length).toBeGreaterThan(0);
    expect(screen.getByText("Legal name")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Begin processing" })).toBeInTheDocument();
  });

  it("adds and removes an owner block on the intake form", () => {
    renderScreen(<NewDeal />);
    expect(screen.getByText("Owner 1")).toBeInTheDocument();
    expect(screen.queryByText("Owner 2")).not.toBeInTheDocument();
    fireEvent.click(screen.getByText("+ Add owner"));
    expect(screen.getByText("Owner 2")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Remove owner 2" }));
    expect(screen.queryByText("Owner 2")).not.toBeInTheDocument();
  });
});

describe("Settings — worker health (worker-control feature)", () => {
  it("renders the Worker health card with the live-mode-only note in seed mode", () => {
    // The test runner is seed mode (VITE_SUS_DATA_SOURCE unset), so the worker-health endpoints are
    // not called; the card renders its live-mode-only note. The interactive path (status / Restart /
    // auto-restart) is exercised in-browser against the live API, not asserted here.
    renderScreen(<Settings />);
    expect(screen.getByText("Worker health")).toBeInTheDocument();
    expect(
      screen.getByText(
        /Parse-worker status and controls are available when the app runs in the full local stack/i,
      ),
    ).toBeInTheDocument();
  });
});

describe("Review and send — lender matching (folded in per the design)", () => {
  it("surfaces the matches (fit scores, plain disqualification, locked dup-guard) on Review and send", () => {
    renderScreen(<ReviewSend />);
    // qualified fit scores from the seed (92 / 87 / 81) — top + bottom of the band.
    expect(screen.getByText("92")).toBeInTheDocument();
    expect(screen.getByText("81")).toBeInTheDocument();
    // plain-English disqualification (selling state c).
    expect(screen.getByText("Restricted industry: Full-service restaurants")).toBeInTheDocument();
    // the duplicate-guard lock (selling state d).
    expect(screen.getAllByText("Locked").length).toBeGreaterThan(0);
    expect(
      screen.getByText(/Received this file 5\/22, resubmission window opens 6\/21/),
    ).toBeInTheDocument();
  });

  it("keeps a disqualified lender's per-criterion breakdown collapsed until expanded", () => {
    renderScreen(<ReviewSend />);
    // The disqualification reason is always visible beneath the lender name.
    expect(screen.getByText("Restricted state: NY")).toBeInTheDocument();
    // A required-value that lives ONLY in Gannet Point's expanded per-criterion table is absent by
    // default, so no row (qualified or disqualified) auto-expands its breakdown.
    expect(screen.queryByText("NY, NJ excluded")).not.toBeInTheDocument();
    // Expanding the rows reveals the breakdown (the toggle still works).
    screen.getAllByRole("button", { name: /Criteria \+/ }).forEach((btn) => fireEvent.click(btn));
    expect(screen.getByText("NY, NJ excluded")).toBeInTheDocument();
  });
});
