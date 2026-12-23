// The deal-tabs store — now a THIN WRAPPER over the generic entity-tabs factory (lib/entityTabs.tsx),
// re-exposing it under the deal-specific field names the five deal screens already consume.
//
// HISTORY: began as the single selected-deal seam (Plan 10-16), grew into the VSCode-style multi-tab
// model (nav overhaul), then the tab machinery was EXTRACTED to entityTabs.tsx so lenders (and any
// future tabbed entity) reuse the SAME open/close/pin/reorder/last-section/persistence logic. This
// module now only: (1) instantiates the store with the deal localStorage keys + seed parity,
// (2) maps the generic store to the deal-named API, (3) owns the deal section vocabulary. Behavior is
// unchanged — same keys ("sus.openDeals" / "sus.activeDealId" / ...), same seed default.

import { useMemo } from "react";

import { createEntityTabs, type OpenItem } from "./entityTabs";
import { isLiveMode } from "./dataSource";
import { dealProcessing as seedProcessing } from "@/seed/seedData";

/** The five deal-file sections, as URL path slugs. */
export type DealSection = "profile" | "processing" | "review" | "tracking" | "closing";
export const DEAL_SECTIONS: DealSection[] = [
  "profile",
  "processing",
  "review",
  "tracking",
  "closing",
];
/** The default section a freshly opened (or deep-linked-bare) deal lands on. */
export const DEFAULT_SECTION: DealSection = "processing";

/** One open deal tab. */
export type OpenDeal = OpenItem;

// The deal store: the deal localStorage keys (preserved verbatim so persisted tabs survive) + seed
// parity (seed mode resolves the seed deal so seed screens render unchanged; live mode starts null).
const dealTabs = createEntityTabs({
  keys: {
    open: "sus.openDeals",
    activeId: "sus.activeDealId",
    activeName: "sus.activeDealName",
    lastSection: "sus.lastSection",
    legacyId: "sus.selected.dealId",
    legacyName: "sus.selected.dealName",
  },
  initialActiveId: () => (isLiveMode() ? null : seedProcessing.dealId),
  routeParam: "dealId",
});

export const SelectedDealProvider = dealTabs.Provider;

/** The raw generic store for the deal entity — consumed by the EntityTabs / EntityFrame wrappers
 *  (DealTabs / DealFrame). Screens that want the deal-named API use useDealTabs() instead. */
export const useDealTabsStore = dealTabs.useTabs;

export interface DealTabsStore {
  /** Open tabs, already ordered pinned-first (display order == array order). */
  openDeals: OpenDeal[];
  /** The active deal mirror. The URL is authoritative on a deal route; this is the off-route value. */
  activeDealId: string | null;
  activeDealName: string | null;
  /** Per-deal memory of the last section visited, so a tab click returns where you left off. */
  lastSection: Record<string, DealSection>;
  openDeal: (id: string, name?: string | null) => void;
  closeDeal: (id: string) => string | null;
  setActiveDeal: (id: string, name?: string | null) => void;
  reorderDeals: (fromIndex: number, toIndex: number) => void;
  togglePin: (id: string) => void;
  closeOthers: (id: string) => string | null;
  closeAll: () => string | null;
  closeToRight: (id: string) => string | null;
  setLastSection: (id: string, section: DealSection) => void;
  pruneOpenDeals: (validIds: string[]) => void;
  selectDeal: (id: string, name?: string | null) => void;
  clear: () => void;
}

/** Read the full deal-tabs store. Must be called under a SelectedDealProvider. */
export function useDealTabs(): DealTabsStore {
  const s = dealTabs.useTabs();
  return useMemo(
    () => ({
      openDeals: s.openItems,
      activeDealId: s.activeId,
      activeDealName: s.activeName,
      lastSection: s.lastSection as Record<string, DealSection>,
      openDeal: s.open,
      closeDeal: s.close,
      setActiveDeal: s.setActive,
      reorderDeals: s.reorder,
      togglePin: s.togglePin,
      closeOthers: s.closeOthers,
      closeAll: s.closeAll,
      closeToRight: s.closeToRight,
      setLastSection: s.setLastSection as (id: string, section: DealSection) => void,
      pruneOpenDeals: s.pruneOpen,
      selectDeal: s.selectItem,
      clear: s.clear,
    }),
    [s],
  );
}

/** The back-compat shape the original detail screens consume. */
export interface SelectedDeal {
  dealId: string | null;
  dealName: string | null;
  selectDeal: (id: string, name?: string | null) => void;
  clear: () => void;
}

/**
 * Read the active deal. ROUTE-AWARE: the :dealId route param wins when present (so the deal screens
 * follow the route with no flash-of-wrong-deal race); otherwise the store's activeDealId mirror
 * applies. The name resolves from the open-tabs list first, then the active-deal mirror.
 */
export function useSelectedDeal(): SelectedDeal {
  const a = dealTabs.useActiveItem();
  return { dealId: a.id, dealName: a.name, selectDeal: a.selectItem, clear: a.clear };
}
