import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import { TooltipProvider } from "@/components/ui/tooltip";
import { SelectedDealProvider } from "@/lib/selectedDeal";
import { merchantProfile as seedProfile, type DealProcessing as Snapshot } from "@/seed/seedData";

// DealProcessing.live.test.tsx — the Underwriting tab in LIVE mode must re-read its statement list
// and its scrub totals when the deal snapshot changes (the SSE push or the parse poll), not only on a
// page reload. Regression: once the last statement finished parsing, the snapshot flipped to complete
// and stopped the poll, but the file chip stayed "Validating" and the metric cards kept the totals
// from before, because the snapshot change re-invalidated only the snapshot itself.

// The SSE hook is replaced by a snapshot the test controls (the push-then-read is useDealStream's own test).
const stream = vi.hoisted(() => ({ deal: null as Snapshot | null }));
vi.mock("@/lib/useDealStream", () => ({
  dealQueryKey: (id: string | null) => ["deal", id] as const,
  useDealStream: () => ({ deal: stream.deal, isLoading: false, isError: false }),
}));

// The REST reads answer from the same server state as the snapshot.
const api = vi.hoisted(() => ({
  fetchDeal: vi.fn(),
  fetchDeals: vi.fn(),
  fetchMerchantProfile: vi.fn(),
}));
vi.mock("@/lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api")>()),
  fetchDeal: api.fetchDeal,
  fetchDeals: api.fetchDeals,
  fetchMerchantProfile: api.fetchMerchantProfile,
}));

import DealProcessing from "@/screens/DealProcessing";

const snapshot = (status: string): Snapshot => ({
  dealId: "d9",
  files: [{ id: "f3", name: "statement_03.pdf", type: "statement", status, excluded: false }],
  recon: [],
  fraudFlag: null,
});
const profileWithRevenue = (value: number) => ({
  ...seedProfile,
  dealId: "d9",
  trueMonthlyRevenueAvg: { ...seedProfile.trueMonthlyRevenueAvg, value },
});

describe("DealProcessing (live mode)", () => {
  beforeEach(() => {
    vi.stubEnv("VITE_SUS_DATA_SOURCE", "live");
    window.localStorage.clear();
    api.fetchDeal.mockImplementation(async () => stream.deal);
    api.fetchDeals.mockResolvedValue([
      {
        id: "d9",
        legalName: "Sample Merchant LLC",
        industry: "Retail",
        monthlyRevenue: 0,
        status: "Processing",
        submittedDate: "12/15",
        assignedRep: "Unassigned",
      },
    ]);
    // Two statements parsed so far: 30,000.00 a month. With the third: 45,000.00.
    api.fetchMerchantProfile.mockImplementation(async () =>
      profileWithRevenue(stream.deal?.files[0].status === "complete" ? 45_000 : 30_000),
    );
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.clearAllMocks();
  });

  it("re-reads the statement list and the scrub totals when the snapshot reports the parse done", async () => {
    stream.deal = snapshot("validating");
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    // A fresh element tree per call, so a rerender re-runs the screen (and its mocked stream hook).
    const ui = () => (
      <QueryClientProvider client={client}>
        <TooltipProvider>
          <MemoryRouter initialEntries={["/deals/d9/processing"]}>
            <SelectedDealProvider>
              <Routes>
                <Route path="/deals/:dealId/processing" element={<DealProcessing />} />
              </Routes>
            </SelectedDealProvider>
          </MemoryRouter>
        </TooltipProvider>
      </QueryClientProvider>
    );
    const view = render(ui());
    expect(await screen.findByText("Validating")).toBeInTheDocument();
    expect(await screen.findByText("$30,000.00")).toBeInTheDocument();

    // The worker finishes the third statement; the snapshot (SSE push, then GET /deals/:id) says so.
    stream.deal = snapshot("complete");
    view.rerender(ui());

    expect(await screen.findByText("Complete")).toBeInTheDocument();
    expect(await screen.findByText("$45,000.00")).toBeInTheDocument();
    expect(screen.queryByText("Validating")).not.toBeInTheDocument();
  });
});
