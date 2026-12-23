import { useMemo } from "react";
import { useLocation, useParams } from "react-router-dom";

import { EntityTabs, ListMark, PlusMark, type EntityTabRow, type EntityTabAnchor } from "@/components/EntityTabs";
import { useDealTabsStore, DEFAULT_SECTION } from "@/lib/selectedDeal";
import { useDataSource } from "@/lib/dataSource";
import { fetchDeals } from "@/lib/api";
import { CHIP_TONES } from "@/components/sus";
import { STATUS_CHIP_KEY } from "@/lib/format";
import type { DealRow } from "@/seed/seedData";

/*
  DealTabs — now a THIN WRAPPER that feeds the deal entity into the generic <EntityTabs> strip. The
  whole tab UX (open/close/pin/reorder/picker/overflow/context-menu) lives in EntityTabs; this only
  supplies the deal rows (with status-dot colors), the anchors (Deals list + New deal), the route
  builder, and the deal labels. A freshly opened deal lands on the Merchant profile; an already-open
  one returns to its last section (handled inside EntityTabs via firstSection / defaultSection).
*/

/** The status dot color for a deal, from the design chip tones (falls back to neutral). */
function statusDotColor(status?: string): string {
  if (!status) return "var(--stone)";
  const tone = CHIP_TONES[STATUS_CHIP_KEY[status] ?? status];
  return tone?.color ?? "var(--stone)";
}

export function DealTabs() {
  const store = useDealTabsStore();
  const location = useLocation();
  const { dealId: routeDealId } = useParams();
  const { data: deals } = useDataSource("deals", fetchDeals);
  const dealList = useMemo<DealRow[]>(() => deals ?? [], [deals]);

  const rows = useMemo<EntityTabRow[]>(
    () => dealList.map((d) => ({ id: d.id, name: d.legalName, statusColor: statusDotColor(d.status) })),
    [dealList],
  );

  const anchors: EntityTabAnchor[] = [
    { key: "list", label: "Deals", ariaLabel: "Deals list", to: "/deals", active: location.pathname === "/deals", icon: <ListMark /> },
    { key: "new", label: "New deal", to: "/deals/new", active: location.pathname === "/deals/new", icon: <PlusMark />, dividerAfter: true },
  ];

  return (
    <EntityTabs
      store={store}
      rows={rows}
      viewingId={routeDealId ?? null}
      anchors={anchors}
      buildPath={(id, section) => `/deals/${id}/${section}`}
      firstSection="profile"
      defaultSection={DEFAULT_SECTION}
      listPath="/deals"
      pickerLabel="Open a deal"
      pickerPlaceholder="Search deals by name"
      pickerEmpty="No deals match."
    />
  );
}

export default DealTabs;
