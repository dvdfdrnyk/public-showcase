// The lender-tabs store — a thin wrapper over the generic entity-tabs factory (lib/entityTabs.tsx),
// the lender twin of selectedDeal.tsx. Same VSCode-style tab UX (open/close/pin/reorder/last-section/
// persistence), its own localStorage keys + route param. No seed parity (no deep-linked seed lender
// screen) and no legacy migration (the tab model is new for lenders).

import { createEntityTabs, type OpenItem } from "./entityTabs";

/** The lender-file sections, as URL path slugs. */
export type LenderSection = "criteria" | "upload";
export const LENDER_SECTIONS: LenderSection[] = ["criteria", "upload"];
/** The section a freshly opened (or deep-linked-bare) lender lands on. */
export const LENDER_DEFAULT_SECTION: LenderSection = "criteria";

/** One open lender tab. */
export type OpenLender = OpenItem;

const lenderTabs = createEntityTabs({
  keys: {
    open: "sus.openLenders",
    activeId: "sus.activeLenderId",
    activeName: "sus.activeLenderName",
    lastSection: "sus.lenderLastSection",
  },
  routeParam: "lenderId",
});

export const LenderTabsProvider = lenderTabs.Provider;

/** The raw generic store for the lender entity — consumed by LenderTabs / LenderFrame / the list. */
export const useLenderTabsStore = lenderTabs.useTabs;

export interface SelectedLender {
  lenderId: string | null;
  lenderName: string | null;
  selectLender: (id: string, name?: string | null) => void;
  clear: () => void;
}

/** Read the active lender. ROUTE-AWARE: the :lenderId param wins; else the store mirror. */
export function useSelectedLender(): SelectedLender {
  const a = lenderTabs.useActiveItem();
  return { lenderId: a.id, lenderName: a.name, selectLender: a.selectItem, clear: a.clear };
}
