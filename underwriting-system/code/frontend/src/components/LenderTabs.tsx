import { useMemo } from "react";
import { useLocation, useParams } from "react-router-dom";

import { EntityTabs, ListMark, PlusMark, type EntityTabRow, type EntityTabAnchor } from "@/components/EntityTabs";
import { useLenderTabsStore, LENDER_DEFAULT_SECTION } from "@/lib/selectedLender";
import { useDataSource } from "@/lib/dataSource";
import { fetchLenders } from "@/lib/api";
import { CHIP_TONES } from "@/components/sus";

/*
  LenderTabs — the lender twin of DealTabs: a thin wrapper feeding the lender entity into the generic
  <EntityTabs> strip. Same open/close/pin/reorder/picker/overflow UX as deals, from one component.
*/

/** Lender status dot color, from the shared chip tones (active = positive, paused = neutral). */
function lenderDotColor(status: "active" | "paused"): string {
  return CHIP_TONES[status === "active" ? "Active" : "Paused"].color;
}

export function LenderTabs() {
  const store = useLenderTabsStore();
  const location = useLocation();
  const { lenderId } = useParams();
  const { data } = useDataSource("lenders", fetchLenders);

  const rows = useMemo<EntityTabRow[]>(
    () => (data?.lenders ?? []).map((l) => ({ id: l.id, name: l.name, statusColor: lenderDotColor(l.status) })),
    [data],
  );

  const anchors: EntityTabAnchor[] = [
    { key: "list", label: "Lenders", ariaLabel: "Lenders list", to: "/lenders", active: location.pathname === "/lenders", icon: <ListMark /> },
    { key: "new", label: "New lender", to: "/lenders/new", active: location.pathname === "/lenders/new", icon: <PlusMark />, dividerAfter: true },
  ];

  return (
    <EntityTabs
      store={store}
      rows={rows}
      viewingId={lenderId ?? null}
      anchors={anchors}
      buildPath={(id, section) => `/lenders/${id}/${section}`}
      firstSection={LENDER_DEFAULT_SECTION}
      defaultSection={LENDER_DEFAULT_SECTION}
      listPath="/lenders"
      pickerLabel="Open a lender"
      pickerPlaceholder="Search lenders by name"
      pickerEmpty="No lenders match."
    />
  );
}

export default LenderTabs;
