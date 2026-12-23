import { describe, it, expect, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";

import { SelectedDealProvider, useDealTabs, useSelectedDeal } from "./selectedDeal";
import { dealProcessing as seedProcessing } from "@/seed/seedData";

// selectedDeal.test.tsx (nav overhaul) — the deal-tabs store. The runner has VITE_SUS_DATA_SOURCE
// unset, so isLiveMode() is false (seed mode): the active default is the seed dealProcessing.dealId
// so a screen rendered with no route param resolves the seed deal unchanged. useSelectedDeal is
// route-aware (useParams), so the provider must sit under a Router; with no matched :dealId param it
// falls back to the store's activeDealId mirror.

function wrapper({ children }: { children: ReactNode }) {
  return createElement(MemoryRouter, null, createElement(SelectedDealProvider, null, children));
}

const renderStore = () => renderHook(() => useDealTabs(), { wrapper });

describe("deal-tabs store", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("defaults to no open tabs and the seed active deal (seed parity)", () => {
    const { result } = renderStore();
    expect(result.current.openDeals).toEqual([]);
    expect(result.current.activeDealId).toBe(seedProcessing.dealId);
  });

  it("openDeal adds a tab and activates it", () => {
    const { result } = renderStore();
    act(() => result.current.openDeal("a", "Alpha"));
    act(() => result.current.openDeal("b", "Beta"));
    expect(result.current.openDeals.map((d) => d.id)).toEqual(["a", "b"]);
    expect(result.current.activeDealId).toBe("b");
  });

  it("opening an already-open deal focuses it without duplicating", () => {
    const { result } = renderStore();
    act(() => result.current.openDeal("a", "Alpha"));
    act(() => result.current.openDeal("b", "Beta"));
    act(() => result.current.openDeal("a", "Alpha"));
    expect(result.current.openDeals.map((d) => d.id)).toEqual(["a", "b"]);
    expect(result.current.activeDealId).toBe("a");
  });

  it("closing the active tab activates the neighbor (right, else left)", () => {
    const { result } = renderStore();
    act(() => result.current.openDeal("a", "Alpha"));
    act(() => result.current.openDeal("b", "Beta"));
    act(() => result.current.openDeal("c", "Gamma"));
    let next: string | null = null;
    act(() => {
      next = result.current.closeDeal("c"); // last tab -> left neighbor "b"
    });
    expect(next).toBe("b");
    expect(result.current.openDeals.map((d) => d.id)).toEqual(["a", "b"]);
    expect(result.current.activeDealId).toBe("b");
  });

  it("closing a non-active tab leaves the active deal unchanged", () => {
    const { result } = renderStore();
    act(() => result.current.openDeal("a", "Alpha"));
    act(() => result.current.openDeal("b", "Beta")); // active "b"
    act(() => {
      result.current.closeDeal("a");
    });
    expect(result.current.openDeals.map((d) => d.id)).toEqual(["b"]);
    expect(result.current.activeDealId).toBe("b");
  });

  it("closing the last tab clears the active deal", () => {
    const { result } = renderStore();
    act(() => result.current.openDeal("a", "Alpha"));
    let next: string | null = "x";
    act(() => {
      next = result.current.closeDeal("a");
    });
    expect(next).toBeNull();
    expect(result.current.openDeals).toEqual([]);
    expect(result.current.activeDealId).toBeNull();
  });

  it("reorderDeals moves a tab", () => {
    const { result } = renderStore();
    act(() => result.current.openDeal("a"));
    act(() => result.current.openDeal("b"));
    act(() => result.current.openDeal("c"));
    act(() => result.current.reorderDeals(0, 2));
    expect(result.current.openDeals.map((d) => d.id)).toEqual(["b", "c", "a"]);
  });

  it("togglePin sorts pinned first and pinned tabs survive closeOthers / closeAll", () => {
    const { result } = renderStore();
    act(() => result.current.openDeal("a"));
    act(() => result.current.openDeal("b"));
    act(() => result.current.openDeal("c"));
    act(() => result.current.togglePin("c"));
    expect(result.current.openDeals.map((d) => d.id)).toEqual(["c", "a", "b"]);

    act(() => {
      result.current.closeOthers("a");
    });
    expect(result.current.openDeals.map((d) => d.id)).toEqual(["c", "a"]); // pinned c kept

    let next: string | null = null;
    act(() => {
      next = result.current.closeAll();
    });
    expect(result.current.openDeals.map((d) => d.id)).toEqual(["c"]); // pinned c survives
    expect(next).toBe("c");
  });

  it("closeToRight closes non-pinned tabs to the right of the anchor", () => {
    const { result } = renderStore();
    act(() => result.current.openDeal("a"));
    act(() => result.current.openDeal("b"));
    act(() => result.current.openDeal("c"));
    act(() => result.current.openDeal("d")); // active "d"
    let next: string | null = null;
    act(() => {
      next = result.current.closeToRight("b");
    });
    expect(result.current.openDeals.map((d) => d.id)).toEqual(["a", "b"]);
    // the active "d" was closed, so the anchor "b" becomes active
    expect(next).toBe("b");
    expect(result.current.activeDealId).toBe("b");
  });

  it("persists open tabs + active deal across a remount", () => {
    const first = renderStore();
    act(() => first.result.current.openDeal("a", "Alpha"));
    act(() => first.result.current.openDeal("b", "Beta"));
    first.unmount();

    const second = renderStore();
    expect(second.result.current.openDeals.map((d) => d.id)).toEqual(["a", "b"]);
    expect(second.result.current.activeDealId).toBe("b");
  });

  it("pruneOpenDeals drops tabs whose deal is no longer present", () => {
    const { result } = renderStore();
    act(() => result.current.openDeal("a"));
    act(() => result.current.openDeal("b"));
    act(() => result.current.openDeal("c"));
    act(() => result.current.pruneOpenDeals(["a", "c"]));
    expect(result.current.openDeals.map((d) => d.id)).toEqual(["a", "c"]);
  });
});

describe("useSelectedDeal (back-compat surface)", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("defaults to the seed deal id in seed mode", () => {
    const { result } = renderHook(() => useSelectedDeal(), { wrapper });
    expect(result.current.dealId).toBe(seedProcessing.dealId);
  });

  it("selectDeal opens + activates a deal and exposes its name", () => {
    const { result } = renderHook(() => useSelectedDeal(), { wrapper });
    act(() => result.current.selectDeal("uuid-123", "Acme LLC"));
    expect(result.current.dealId).toBe("uuid-123");
    expect(result.current.dealName).toBe("Acme LLC");
    expect(window.localStorage.getItem("sus.activeDealId")).toBe("uuid-123");
  });

  it("clear resets the selection and tabs", () => {
    const { result } = renderHook(() => useSelectedDeal(), { wrapper });
    act(() => result.current.selectDeal("uuid-123", "Acme LLC"));
    act(() => result.current.clear());
    expect(result.current.dealId).toBeNull();
    expect(result.current.dealName).toBeNull();
  });
});
