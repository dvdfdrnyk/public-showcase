import { describe, it, expect, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

import { SelectedDealProvider } from "@/lib/selectedDeal";
import { DealTabs } from "@/components/DealTabs";

// DealTabs.test.tsx (nav overhaul) — a focused render/close smoke test for the tab strip. The store
// itself is unit-tested in lib/selectedDeal.test.tsx; here we confirm the strip renders the open tabs
// (seeded via localStorage so the provider initializes with them) and that the close control removes
// one. Seed mode (VITE_SUS_DATA_SOURCE unset) supplies the deal rows for the status dots + prune.

function renderTabs() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <SelectedDealProvider>
          <DealTabs />
        </SelectedDealProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("DealTabs", () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.localStorage.setItem(
      "sus.openDeals",
      JSON.stringify([
        { id: "d01", name: "Northgate Provisions LLC" },
        { id: "d02", name: "Westbrook Auto Works Inc" },
      ]),
    );
    window.localStorage.setItem("sus.activeDealId", "d01");
  });

  it("renders a tab per open deal", () => {
    renderTabs();
    expect(screen.getByText("Northgate Provisions LLC")).toBeInTheDocument();
    expect(screen.getByText("Westbrook Auto Works Inc")).toBeInTheDocument();
  });

  it("closing a tab removes it from the strip", () => {
    renderTabs();
    fireEvent.click(screen.getByRole("button", { name: "Close Westbrook Auto Works Inc" }));
    expect(screen.queryByText("Westbrook Auto Works Inc")).not.toBeInTheDocument();
    expect(screen.getByText("Northgate Provisions LLC")).toBeInTheDocument();
  });
});
